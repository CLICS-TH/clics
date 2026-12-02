// Interface sentences the server writes (lib/server-text.ts, lib/i18n/messages/server.ts), checked against the
// backend and rimpl source: every sentence a page draws from the dictionary is still the one the server sends,
// the governance page words every retention table, and a page given the server's real sentences shows one
// language. A sentence reworded on the server fails here until the dictionary follows.
import fs from 'fs';
import path from 'path';
import { act, render, screen, waitFor } from '@testing-library/react';
import GovernancePage from '@/app/admin/governance/page';
import { IccPanel } from '@/components/IccPanel';
import { setLang } from '@/lib/i18n/lang';
import { server } from '@/lib/i18n/messages/server';
import { hasThai } from '@/lib/i18n/thai';
import {
  SERVER_SENTENCES, iccInterpretation, interAuditorNote, kappaInterpretation, readinessDetail, retentionReason,
  spreadWhy, verdictWhy, type RuleSet,
} from '@/lib/server-text';

const apiFetch = jest.fn();
jest.mock('@/lib/api', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));

const REPO = path.join(__dirname, '..', '..');
const read = (file: string) => fs.readFileSync(path.join(REPO, file), 'utf8');

// `{ table: 'x', ... why: '...' }` rows of one array in backend/src/services/retention.js.
function retentionRows(name: string): { table: string; why: string }[] {
  const src = read('backend/src/services/retention.js');
  const from = src.indexOf(`const ${name} = [`);
  if (from < 0) throw new Error(`${name} not found in retention.js: did the declaration change shape?`);
  const block = src.slice(from, src.indexOf('\n];', from));
  return [...block.matchAll(/table: '(\w+)'[^}]*?why: '([^']*)'/g)].map((x) => ({ table: x[1], why: x[2] }));
}
const TARGETS = retentionRows('IDENTITY_TARGETS');
const EXCLUDED = retentionRows('EXCLUDED_BY_POLICY');

beforeEach(() => {
  apiFetch.mockReset();
  localStorage.clear();
  document.documentElement.removeAttribute('lang');
});

describe('the dictionary holds the sentences the server sends', () => {
  const sets: [string, RuleSet][] = Object.entries(SERVER_SENTENCES).flatMap(([group, list]) => list.map((s): [string, RuleSet] => [group, s]));

  it.each(sets)('%s: every sentence is still in its source file', (_group, set) => {
    const src = read(set.file);
    expect(src.length).toBeGreaterThan(100);
    expect(set.rules.filter((r) => !src.includes(r.from)).map((r) => r.from)).toEqual([]);
  });

  it('every retention table the backend lists has its reason, and no other table does', () => {
    expect(TARGETS.length).toBeGreaterThanOrEqual(8);
    expect(EXCLUDED.length).toBeGreaterThanOrEqual(3);
    expect(Object.keys(server.retentionTarget).sort()).toEqual(TARGETS.map((r) => r.table).sort());
    expect(Object.keys(server.retentionExcluded).sort()).toEqual(EXCLUDED.map((r) => r.table).sort());
  });

  // The reason this lookup exists: the server's own sentence for `professionals` quotes the consent form in Thai.
  it('the backend words one retention reason with Thai in it', () => {
    expect(TARGETS.filter((r) => hasThai(r.why)).map((r) => r.table)).toEqual(['professionals']);
  });
});

describe('lookups', () => {
  it('a known sentence is its dictionary entry, with the values the server put in it', () => {
    expect(iccInterpretation('Below target (< 0.75)')).toEqual({ msg: server.icc.belowTarget });
    expect(iccInterpretation('No PLE has more than one auditor yet')).toEqual({ msg: server.icc.noMultiRated });
    expect(kappaInterpretation('Substantial')).toEqual({ msg: server.kappa.substantial });
    expect(spreadWhy('too few multi-rated episodes to estimate rater error')).toEqual({ msg: server.spread.tooFew });
    expect(verdictWhy('3 pairs cannot support a confidence interval')).toEqual({ msg: server.verdict.tooFewPairs, vars: { n: '3' } });
    expect(verdictWhy('the interval spans 0.75 — more pairs are needed to decide')).toEqual({ msg: server.verdict.spans, vars: { threshold: '0.75' } });
    expect(interAuditorNote(SERVER_SENTENCES.interAuditorNote[0].rules[0].is)).toEqual({ msg: server.icc.interAuditorNote });
    expect(readinessDetail('"local" cannot serve "embed" — it serves only chat, evaluate', 'th'))
      .toEqual({ msg: server.readiness.cannotServe, vars: { provider: 'local', purpose: 'embed', serves: 'chat, evaluate' } });
  });

  it('fails closed: a sentence it does not know is never returned as sent', () => {
    for (const lookup of [iccInterpretation, kappaInterpretation, spreadWhy, verdictWhy, interAuditorNote]) {
      expect(lookup('a sentence nobody has worded ไทย')).toEqual({ msg: server.fallback.sentence });
      expect(lookup(null)).toEqual({ msg: server.fallback.sentence });
    }
    expect(retentionReason('target', 'a_new_table')).toEqual({ msg: server.fallback.retention });
    // An inherited name is not a table.
    expect(retentionReason('excluded', 'toString')).toEqual({ msg: server.fallback.retention });
  });

  it('a readiness diagnostic is shown as sent, except Thai on an English page', () => {
    expect(readinessDetail('', 'en')).toBeNull();
    expect(readinessDetail('connect ECONNREFUSED 10.0.0.5:8000', 'th')).toEqual({ raw: 'connect ECONNREFUSED 10.0.0.5:8000' });
    expect(readinessDetail('connect ECONNREFUSED 10.0.0.5:8000', 'en')).toEqual({ raw: 'connect ECONNREFUSED 10.0.0.5:8000' });
    expect(readinessDetail('เชื่อมต่อไม่ได้', 'th')).toEqual({ raw: 'เชื่อมต่อไม่ได้' });
    expect(readinessDetail('เชื่อมต่อไม่ได้', 'en')).toEqual({ msg: server.fallback.sentence });
  });
});

describe('/admin/governance with the backend’s real retention sentences', () => {
  const plan = {
    project_end_date: '2027-03-31', retention_years: 5, due_at: '2032-03-31', due: false, confirm_phrase: 'DE-IDENTIFY THE RESEARCH DATASET',
    targets: [...TARGETS.map((r) => ({ ...r, action: 'delete', rows: 3 })), { table: 'a_new_table', action: 'delete', rows: 1, why: 'เหตุผลใหม่ที่ยังไม่มีคำแปล' }],
    excluded: EXCLUDED,
  };
  const mount = async () => {
    apiFetch.mockImplementation((url: string) => Promise.resolve(url === '/admin/retention' ? plan : { reviews: [] }));
    const view = render(<GovernancePage />);
    await screen.findByText('oauth_identities');
    return view;
  };

  it('in English shows no Thai: each reason is the dictionary’s, an unknown table gets the fallback', async () => {
    setLang('en');
    const { container } = await mount();
    expect(hasThai(container.textContent ?? '')).toBe(false);
    expect(screen.getByText(server.retentionTarget.professionals.en)).toBeInTheDocument();
    expect(screen.getByText(server.retentionExcluded.audit_log.en)).toBeInTheDocument();
    expect(screen.getByText(server.fallback.retention.en)).toBeInTheDocument();
  });

  it('in Thai shows none of the server’s English sentences, and follows a switch', async () => {
    const { container } = await mount();
    for (const r of [...TARGETS, ...EXCLUDED]) expect(container.textContent).not.toContain(r.why);
    expect(screen.getByText(server.retentionTarget.oauth_identities.th)).toBeInTheDocument();
    expect(screen.getByText(server.fallback.retention.th)).toBeInTheDocument();
    act(() => setLang('en'));
    await waitFor(() => expect(screen.getByText(server.retentionTarget.oauth_identities.en)).toBeInTheDocument());
    expect(hasThai(container.textContent ?? '')).toBe(false);
  });
});

describe('IccPanel', () => {
  it('words the server’s band in the reader’s language', async () => {
    render(<IccPanel icc={0.62} lower={0.4} upper={0.8} n={12} interpretation="Below target (< 0.75)" />);
    expect(screen.getByText(server.icc.belowTarget.th)).toBeInTheDocument();
    expect(screen.queryByText('Below target (< 0.75)')).toBeNull();
    act(() => setLang('en'));
    await waitFor(() => expect(screen.getByText('Below target (< 0.75)')).toBeInTheDocument());
  });
});

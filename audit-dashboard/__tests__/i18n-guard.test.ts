// Single-language display (DESIGN.md), held in place at the source: interface wording lives only in the
// dictionary (lib/i18n/messages/**), and every dictionary entry is one language per side. The rendered pages
// are checked in a browser by scripts/conventions/checks/dashboard-language.mjs.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { DICT } from '@/lib/i18n/dictionary';

const ROOT = join(__dirname, '..');
const THAI = /[฀-๿]/;
// A stacked pair: Thai, a spaced slash, then a Latin word; or the reverse.
const STACKED = [
  /[฀-๿][^/]* \/ [^/฀-๿]*[A-Za-z]{3,}/,
  /[A-Za-z]{3,}[^/฀-๿]* \/ [^/]*[฀-๿]/,
];

// The dictionary itself, in both languages.
const MESSAGES = 'lib/i18n/messages/';
// Data, not interface wording: the PIS-7 rubric (pinned byte for byte by the mirror tests) and the manual's
// generated text. Their renderers pick a language.
const DATA = ['lib/pis7-rubric.ts', 'lib/manual-content.ts'];
// burn-down for #551: must be empty before the PR opens
const PENDING: string[] = [
  'app/admin/ai-readiness/page.tsx',
  'app/admin/booth/page.tsx',
  'app/admin/compensation/page.tsx',
  'app/admin/evaluator-lock/page.tsx',
  'app/admin/flagged/page.tsx',
  'app/admin/governance/page.tsx',
  'app/admin/icc/page.tsx',
  'app/admin/identity/page.tsx',
  'app/admin/integrity/page.tsx',
  'app/admin/invites/page.tsx',
  'app/admin/lpdp/[id]/page.tsx',
  'app/admin/overview/page.tsx',
  'app/admin/ples/[id]/page.tsx',
  'app/admin/ples/page.tsx',
  'app/admin/privacy/page.tsx',
  'app/admin/settings/page.tsx',
  'app/admin/stats/page.tsx',
  'app/admin/users/page.tsx',
  'app/analyst/page.tsx',
  'app/auditor/booth/[id]/page.tsx',
  'app/auditor/booth/page.tsx',
  'app/auditor/ples/[id]/page.tsx',
  'app/auditor/queue/page.tsx',
  'app/ethics/page.tsx',
  'components/AiProviderPanel.tsx',
  'components/AuditorChatBox.tsx',
  'components/BoothCard.tsx',
  'components/BoothFeedback.tsx',
  'components/BoothLeaderboard.tsx',
  'components/ConsistencyChip.tsx',
  'components/DomainScorer.tsx',
  'components/IccPanel.tsx',
  'components/LocalAiCapacityCard.tsx',
  'components/LpdpChart.tsx',
  'components/Markdown.tsx',
  'components/Pis7Radar.tsx',
  'components/RaterSpread.tsx',
  'components/ThreeWayIcc.tsx',
  'components/TranscriptView.tsx',
  'lib/booth.ts',
  'lib/evaluator-lock.ts',
];

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sources(p);
    return /\.(tsx?|mjs|jsx?|css)$/.test(name) ? [relative(ROOT, p).split(sep).join('/')] : [];
  });
}
const FILES = ['app', 'components', 'lib'].flatMap((d) => sources(join(ROOT, d)));
const hasThai = (file: string) => THAI.test(readFileSync(join(ROOT, file), 'utf8'));

describe('no Thai script outside the dictionary (comments included)', () => {
  it('finds the source tree', () => {
    expect(FILES.length).toBeGreaterThan(80);
    expect(FILES).toEqual(expect.arrayContaining(['app/layout.tsx', 'components/Sidebar.tsx', 'lib/labels.ts', ...DATA]));
  });

  it('every file is free of Thai, a dictionary area, data, or still pending', () => {
    const offenders = FILES.filter((f) => !f.startsWith(MESSAGES) && !DATA.includes(f) && !PENDING.includes(f) && hasThai(f));
    // Move the wording to lib/i18n/messages/<area>.ts and draw it with t(); never add a file to PENDING.
    expect(offenders).toEqual([]);
  });

  it('PENDING only shrinks: a listed file that is converted, or gone, must leave the list', () => {
    const done = PENDING.filter((f) => !FILES.includes(f) || !hasThai(f));
    expect(done).toEqual([]);
    expect(new Set(PENDING).size).toBe(PENDING.length);
  });
});

type Msg = { th: string; en: string };
const isMsg = (v: unknown): v is Msg =>
  !!v && typeof v === 'object' && typeof (v as Msg).th === 'string' && typeof (v as Msg).en === 'string';

// Every Msg in DICT with its path: area.key or area.group.key. Anything else in the tree is an error.
function entries(): { id: string; m: Msg }[] {
  const out: { id: string; m: Msg }[] = [];
  const bad: string[] = [];
  for (const [area, group] of Object.entries(DICT)) {
    for (const [key, v] of Object.entries(group as Record<string, unknown>)) {
      if (isMsg(v)) { out.push({ id: `${area}.${key}`, m: v }); continue; }
      for (const [k2, v2] of Object.entries((v ?? {}) as Record<string, unknown>)) {
        if (isMsg(v2)) out.push({ id: `${area}.${key}.${k2}`, m: v2 });
        else bad.push(`${area}.${key}.${k2}`);
      }
    }
  }
  if (bad.length) throw new Error(`not a Msg (one level of nesting only): ${bad.join(', ')}`);
  return out;
}
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((x) => x[1]).sort();

describe('the dictionary', () => {
  const all = entries();

  it('holds the areas and their entries', () => {
    expect(Object.keys(DICT)).toEqual(expect.arrayContaining(['shell', 'common', 'auth', 'home']));
    expect(all.length).toBeGreaterThan(150);
  });

  it('every entry has both sides filled', () => {
    expect(all.filter(({ m }) => !m.th.trim() || !m.en.trim()).map((e) => e.id)).toEqual([]);
  });

  it('no English side holds Thai script', () => {
    expect(all.filter(({ m }) => THAI.test(m.en)).map((e) => e.id)).toEqual([]);
  });

  it('neither side is a stacked pair', () => {
    const stacked = (s: string) => STACKED.some((re) => re.test(s));
    expect(all.filter(({ m }) => stacked(m.th) || stacked(m.en)).map((e) => e.id)).toEqual([]);
  });

  it('both sides carry the same placeholders', () => {
    expect(all.filter(({ m }) => placeholders(m.th).join() !== placeholders(m.en).join()).map((e) => e.id)).toEqual([]);
  });

  it('the stacked-pair rule catches both orders and lets one language through', () => {
    const stacked = (s: string) => STACKED.some((re) => re.test(s));
    expect(stacked('ยืนยัน / Confirm')).toBe(true);
    expect(stacked('Confirm / ยืนยัน')).toBe(true);
    expect(stacked('ไข้/ไอ')).toBe(false);
    expect(stacked('จัดการ PLEs · QA')).toBe(false);
    expect(stacked('$0.10 / $0.50')).toBe(false);
  });
});

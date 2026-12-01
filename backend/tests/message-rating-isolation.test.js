// Reply ratings stay out of everything but the physician's own GET /ples/:id (#545: "Ratings are not part of the
// transcript. The evaluator's transcript builder, the auditor routes and the exports do not read them.").
//
// The database here HOLDS ratings for every assistant message, from the physician and from someone else. Pinned:
//   - the evaluator's transcript (services/eval-transcript.js) is byte-identical with and without them, and no
//     query touched message_ratings;
//   - the transcript /end hands to screening is byte-identical too;
//   - the auditor's transcript (GET /auditor/ples/:id) carries no rating and reads no rating;
//   - in backend, rimpl, audit-dashboard and scripts/, only backend routes/ples.js names the table (and its DB test),
//     so no evaluator, export, admin or auditor code can read it.
jest.mock('../src/lib/supabase', () => require('./helpers/supabase-mock').makeSupabaseMock());
const mockFinalize = jest.fn();
jest.mock('../src/services/ple-finalize', () => ({
  finalizeScreening: (...a) => mockFinalize(...a),
  toPassCols: (crit) => Object.fromEntries(Object.entries(crit).map(([k, v]) => [`${k}_pass`, v])),
}));
const mockDeidentify = jest.fn();
jest.mock('../src/services/rimpl-client', () => ({
  ...jest.requireActual('../src/services/rimpl-client'),
  rimplDeidentify: (...a) => mockDeidentify(...a),
}));

const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');
const express = require('express');
const { __mock: m } = require('../src/lib/supabase');
const { loadTranscriptForEvaluation } = require('../src/services/eval-transcript');
const { AUDITOR, COUNCIL_A } = require('./helpers/roles');
const { clearSettingsCache } = require('../src/lib/settings');

const app = express();
app.use(express.json());
app.use('/ples', require('../src/routes/ples'));
app.use('/auditor', require('../src/routes/auditor'));

const DOC = { id: 'doc1', role: 'physician', status: 'active', consented_at: '2026-06-07T00:00:00Z', usage_limit_usd: 0.5, usage_cost_usd: 0 };
const A1 = 'a1a1a1a1-0000-4000-8000-000000000001';
const A2 = 'a1a1a1a1-0000-4000-8000-000000000002';
const longAgo = new Date(Date.now() - 1200_000).toISOString();
const MESSAGES = [
  { id: 'p1', role: 'physician', content: 'ผู้ป่วยเจ็บหน้าอก 2 ชั่วโมง', token_count: 2500, refs: [], socratic_question: null, created_at: '2026-01-01T00:00:00Z' },
  { id: A1, role: 'assistant', content: 'ตรวจ ECG (ESC, 2023)', token_count: 2500, refs: [{ source: 'ESC, 2023' }], socratic_question: null, created_at: '2026-01-01T00:00:01Z' },
  { id: 'p2', role: 'physician', content: 'ST elevation', token_count: 2500, refs: [], socratic_question: null, created_at: '2026-01-01T00:00:02Z' },
  { id: A2, role: 'assistant', content: 'activate cath lab', token_count: 2500, refs: [], socratic_question: null, created_at: '2026-01-01T00:00:03Z' },
];
const RATINGS = [
  { message_id: A1, physician_id: 'doc1', rating: 'up' },
  { message_id: A2, physician_id: 'doc1', rating: 'down' },
  { message_id: A1, physician_id: 'someone-else', rating: 'down' },
];

let rated;   // whether message_ratings holds RATINGS
beforeEach(() => {
  m.reset();
  clearSettingsCache();
  mockFinalize.mockReset().mockResolvedValue({ status: 'ple_pass' });
  mockDeidentify.mockReset().mockImplementation(async ({ messages }) => ({ messages }));
  m.state.caller = DOC;
  m.state.resolve = (table, kind) => {
    if (table === 'message_ratings') return rated ? RATINGS : [];
    if (table === 'messages') return MESSAGES;
    if (table === 'ples' && kind === 'update') return [{ id: 'ple1' }];
    if (table === 'ples') {
      return { id: 'ple1', status: m.state.caller === DOC ? 'active' : 'evaluated', physician_id: 'doc1', started_at: longAgo,
        auditor_id: AUDITOR.id, council_id: COUNCIL_A, privacy_review_status: 'passed', privacy_concern_open: false,
        chief_complaint: 'เจ็บหน้าอก', is_test: false, socratic_reason: null };
    }
    if (table === 'app_settings') return { value: 0 };   // reflection_required 0: /end screens inline
    return undefined;
  };
});
afterEach(() => jest.restoreAllMocks());

async function both(run) {
  rated = false;
  const without = await run();
  const withoutQueries = m.all('message_ratings').length;
  m.state.queries.length = 0;
  rated = true;
  const withRatings = await run();
  return { without, withRatings, ratingQueries: withoutQueries + m.all('message_ratings').length };
}

test('the evaluator\'s transcript is byte-identical with and without ratings, and never reads them', async () => {
  const r = await both(() => loadTranscriptForEvaluation('ple1'));
  expect(r.without.transcript).toHaveLength(4);
  expect(JSON.stringify(r.withRatings)).toBe(JSON.stringify(r.without));
  expect(JSON.stringify(r.withRatings)).not.toMatch(/rating/);
  expect(r.ratingQueries).toBe(0);
});

test('the transcript /end hands to screening is byte-identical, and /end never reads ratings', async () => {
  const r = await both(async () => {
    mockFinalize.mockClear();
    const res = await request(app).post('/ples/ple1/end').set('Authorization', 'Bearer t').send({ active_seconds: 900 });
    expect(mockFinalize).toHaveBeenCalledTimes(1);
    return { status: res.status, finalize: mockFinalize.mock.calls[0][0] };
  });
  expect(r.without.finalize.transcript).toHaveLength(4);
  expect(JSON.stringify(r.withRatings)).toBe(JSON.stringify(r.without));
  expect(r.ratingQueries).toBe(0);
});

test('the auditor\'s transcript carries no rating and reads none', async () => {
  m.state.caller = AUDITOR;
  jest.spyOn(console, 'error').mockImplementation(() => {});
  const r = await both(async () => {
    const res = await request(app).get('/auditor/ples/ple1').set('Authorization', 'Bearer t');
    expect(res.status).toBe(200);
    return res.body;
  });
  expect(r.withRatings.messages.filter((x) => x.role === 'assistant')).toHaveLength(2);
  for (const x of r.withRatings.messages) expect(x).not.toHaveProperty('rating');
  expect(JSON.stringify(r.withRatings)).toBe(JSON.stringify(r.without));
  expect(r.ratingQueries).toBe(0);
});

test('in the code of every layer and in scripts/, only backend routes/ples.js names message_ratings', () => {
  const root = path.join(__dirname, '..', '..');
  const hits = [];
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === '.next') continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(js|mjs|cjs|ts|tsx|json|py|sh)$/.test(e.name) && fs.readFileSync(p, 'utf8').includes('message_ratings')) hits.push(path.relative(root, p));
    }
  };
  // The evaluator (rimpl), the auditor and admin screens (audit-dashboard), the exports and every script.
  for (const d of ['backend/src', 'rimpl/src', 'audit-dashboard/app', 'audit-dashboard/components', 'audit-dashboard/lib', 'scripts']) {
    walk(path.join(root, d));
  }
  expect(hits.sort()).toEqual(['backend/src/routes/ples.js', 'scripts/db/message-ratings-test.sh']);
});

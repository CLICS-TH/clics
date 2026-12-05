// The display name and the profile photo never reach an auditor or the AI (#564, ADR 0017).
//
// Bounded by the files that hold those surfaces, and enumerated from them so a new one cannot slip past:
//   1. every route in routes/auditor.js and routes/booth-audits.js (read off each router's stack), driven
//      on its success path where it has one, by a dual-role physician (can_audit) who has set a display
//      name; no response body may carry the name, the field names or the photo;
//   2. every exported function of services/rimpl-client.js, reached through the route or service that
//      calls it in production, with global.fetch captured; no request URL, header or body may carry them.
// Every professionals row the database answers carries the display name, and profile_photos answers with
// the photo, so a route that spread an account row or joined the photo would show up here. Each drive first
// sets the name and the photo through PATCH /auth/me/profile and PUT /auth/me/avatar and checks they were stored.
jest.mock('dotenv', () => ({ config: () => ({}) }));
jest.mock('../src/lib/supabase', () => {
  const base = require('./helpers/supabase-mock').makeSupabaseMock();
  const { STORE_FN_ABSENT } = require('./helpers/supabase-mock');
  // The RPCs the driven paths call: usage reservations succeed, the chat store falls back to its two
  // inserts, and the evaluation queue hands out the one queued PLE when a test opens it.
  base.__mock.rpcClaim = [];
  base.supabase.rpc = (name) => {
    if (name === 'store_chat_turn') return Promise.resolve(STORE_FN_ABSENT);
    if (name === 'claim_ple_evaluations') return Promise.resolve({ data: base.__mock.rpcClaim.splice(0), error: null });
    return Promise.resolve({ data: true, error: null });
  };
  return base;
});
// The real client, with each export recorded as it is called, so the test can prove it reached them all.
jest.mock('../src/services/rimpl-client', () => {
  const actual = jest.requireActual('../src/services/rimpl-client');
  const called = new Set();
  const out = { __called: called };
  for (const [k, v] of Object.entries(actual)) {
    out[k] = typeof v === 'function' ? (...a) => { called.add(k); return v(...a); } : v;
  }
  return out;
});

const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const { stamped } = require('./helpers/booth-tree');
const { stepRecords } = require('../src/services/booth-dialogue');
const { snapshotOf, snapshotFile } = require('../src/booth-cases/study-snapshot');
const { __mock: m } = require('../src/lib/supabase');
const { SPECIAL, SUPERADMIN, COUNCIL_A } = require('./helpers/roles');
const { png } = require('./helpers/image-fixtures');
const rimplClient = require('../src/services/rimpl-client');

// ---- a booth case on disk, as tests/booth-audits.test.js builds it --------------------------------
const TABLE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/booth-path-score-table.json'), 'utf8'));
const KASE = { ...JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/booth-case-tree.json'), 'utf8')), path_score_table: TABLE };
const CASES_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'profile-privacy-cases-'));
fs.mkdirSync(path.join(CASES_DIR, KASE.event_code));
fs.writeFileSync(path.join(CASES_DIR, KASE.event_code, `${KASE.case_id}.json`), JSON.stringify(stamped(KASE)));
const snap = snapshotFile(CASES_DIR, KASE.event_code, KASE.case_id, KASE.version);
fs.mkdirSync(path.dirname(snap), { recursive: true });
fs.writeFileSync(snap, JSON.stringify(snapshotOf(KASE)));
process.env.BOOTH_CASES_DIR = CASES_DIR;
afterAll(() => { delete process.env.BOOTH_CASES_DIR; fs.rmSync(CASES_DIR, { recursive: true, force: true }); });
const PLAY_ID = '00000000-0000-4000-8000-0000000000b1';
const STEPS = stepRecords({
  answers: [{ choice: 'c' }, { text: 'ให้ยาปฏิชีวนะ', tier: 'B', deidentified: 'ให้ยาปฏิชีวนะ' }, { choice: 'd' }],
  replies: [{ strength: 'ดี', weigh: '', safety: '' }, { strength: 'ดี', weigh: '', safety: '' }, { strength: '', weigh: 'ลองคิด', safety: '' }],
  asks: [{ variant: 'v1', bridge: '', options: ['a', 'c', 'd'] }, { variant: 'v2', bridge: '', options: ['b', 'c', 'd'] },
    { variant: 'v1', bridge: '', options: ['a', 'c', 'd'] }],
  tierPath: 'RBW',
});
const PLAY = {
  id: PLAY_ID, event_code: KASE.event_code, tag: 917, status: 'scored', spend_usd: 0, composite: 70, d1: 1, d2: 4, d3: 2, d4: 5, d5: 0, d6: 3, d7: 1,
  created_at: '2026-11-20T03:00:00.000Z', scored_at: '2026-11-20T03:12:44.120Z', ranked: true, case_id: KASE.case_id,
  case_version: KASE.version, tier_path: 'RBW', replied_step: 3, steps: STEPS, score_source: 'table', language_look: null,
};

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost/stub';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'stub';
const app = require('../src/index');
const evalDrain = require('../src/services/eval-drain');

// ---- what must never travel -------------------------------------------------------------------------
const NAME = 'หมอนกฮูกลับ';
const PHOTO = png(64, 64);
const LEAKS = [NAME, 'display_name', 'avatar_updated_at', 'profile_photo', PHOTO.toString('base64'), PHOTO.toString('hex')];
const leaksIn = (text) => LEAKS.filter((s) => text.includes(s));

const PLE_ID = '00000000-0000-4000-8000-0000000000a1';
const OTHER_PHYSICIAN = 'phys-other';
const CALLER = { ...SPECIAL, display_name: NAME, full_name_th: 'สมชาย ใจดี', full_name_en: 'Somchai Jaidee', usage_limit_usd: 5 };
const ADMIN_CALLER = { ...SUPERADMIN, display_name: NAME };
const accountRow = (id) => ({ id, role: 'physician', status: 'active', council_id: COUNCIL_A, full_name_th: 'ใครสักคน',
  full_name_en: 'Someone', email: `${id}@test.local`, display_name: NAME, pseudonym: 'P-001' });
const SCORE = { d1: 3, d2: 3, d3: 3, d4: 3, d5: 3, d6: 3, d7: 3, composite_score: 60 };
const MESSAGES = [1, 2, 3, 4, 5].flatMap((i) => [
  { id: `m${i}p`, role: 'physician', content: `ผู้ป่วยเจ็บหน้าอก คำถามที่ ${i}`, token_count: 2500, refs: [], socratic_question: null, created_at: `2026-01-01T00:0${i}:00Z` },
  { id: `m${i}a`, role: 'assistant', content: `ตอบ ECG (AHA, 2023) ข้อ ${i}`, token_count: 2500, refs: [], socratic_question: null, created_at: `2026-01-01T00:0${i}:30Z` },
]);

let world;
function resetWorld() {
  world = { pleStatus: 'evaluated', plePhysician: OTHER_PHYSICIAN, ownScore: SCORE };
}
const pleRow = () => ({
  id: PLE_ID, status: world.pleStatus, physician_id: world.plePhysician, auditor_id: CALLER.id, council_id: COUNCIL_A,
  chief_complaint: 'เจ็บหน้าอก 2 ชั่วโมง', title: 'เจ็บหน้าอก', privacy_review_status: 'passed', privacy_concern_open: false,
  started_at: '2026-01-01T00:00:00Z', ended_at: '2026-01-01T00:30:00Z', turn_count: 5, token_count: 25000, context_tokens: 0,
  socratic_active: false, socratic_reason: null, is_test: false, ple_code: 'PLE-001', eval_attempts: 1, rescue_exchanges_before: 0,
});

function resolve(table, kind, ctx) {
  const list = kind === 'list';
  switch (table) {
    case 'professionals': return list ? [accountRow(OTHER_PHYSICIAN)] : accountRow(ctx.id() ?? OTHER_PHYSICIAN);
    case 'profile_photos': {
      const row = { id: CALLER.id, mime: 'image/png', bytes: '\\x' + PHOTO.toString('hex'), updated_at: '2026-12-01T00:00:00Z' };
      return list ? [row] : row;
    }
    case 'ples':
      if (kind === 'update') return [{ id: PLE_ID }];
      if (list && ctx.selectArgs?.[1]?.head) return { data: [], count: 0 };
      return list ? [pleRow()] : pleRow();
    case 'messages':
      if (kind === 'insert') return list ? undefined : { id: 'm-new', ...(Array.isArray(ctx.payload) ? ctx.payload[0] : ctx.payload) };
      return list ? MESSAGES : MESSAGES[0];
    case 'audit_assignments': return list ? [{ ple_id: PLE_ID }] : { ple_id: PLE_ID };
    case 'audit_scores':
      if (kind === 'insert') return undefined;
      if (list) return [{ ple_id: PLE_ID, ...SCORE }];
      return world.ownScore;
    case 'ai_evaluations': {
      const row = { ple_id: PLE_ID, d1: 4, d2: 3, d3: 3, d4: 3, d5: 3, d6: 3, d7: 3, composite_score: 64, domain_rationale: {}, evaluated_at: '2026-01-02T00:00:00Z' };
      return list ? [row] : row;
    }
    case 'ple_patient_refs': return { patient_ref: 'นายสมมุติ ทดสอบ' };
    case 'audit_discussions': return kind === 'insert' ? undefined : (list ? [] : null);
    case 'booth_plays': {
      const matches = ctx.eqs.every(([c, v]) => PLAY[c] === v);
      return list ? (matches ? [PLAY] : []) : (matches ? PLAY : null);
    }
    case 'booth_audits': return kind === 'insert' ? null : (list ? [] : null);
    case 'app_settings': return list ? [] : { value: 0 };
    default: return undefined;
  }
}

// ---- RIMPL, captured --------------------------------------------------------------------------------
let sent;
const RIMPL_REPLIES = {
  '/chat': () => ({ content: 'ลองพิจารณา troponin (AHA, 2023)', refs: [{ source: 'AHA, 2023' }], socratic_question: null,
    input_tokens: 10, output_tokens: 10, provider: 'local', model: 'm', prompt_version: 'v' }),
  '/audit-discuss': () => ({ content: 'มาคุยกันเรื่อง D1', input_tokens: 5, output_tokens: 5, provider: 'local' }),
  '/deidentify': (body) => ({ messages: body.messages.map((x) => ({ role: x.role, content: x.content })) }),
  '/evaluate': () => ({ d1: 4, d2: 3, d3: 3, d4: 3, d5: 3, d6: 3, d7: 3, composite_score: 64, domain_rationale: {},
    input_tokens: 10, output_tokens: 10, provider: 'local', provenance: {} }),
  '/evaluate-criteria': () => ({ c4: true, c5: true, c6: true, c7: true, input_tokens: 5, output_tokens: 5, provider: 'local', pii_map: null }),
  '/health/deep': () => ({ status: 'ok', service: 'rimpl', checks: {} }),
  '/health/mode': () => ({ local_only: 'off' }),
  '/health/provider/': () => ({ fit: true, name: 'local', purpose: 'chat' }),
  '/manifest': () => ({ manifest: {}, sha256: 'a'.repeat(64), claimed_sha256: 'a'.repeat(64), file: 'm.json', code_match: true, live: {}, drift: [] }),
};
function fakeFetch(url, opts = {}) {
  const u = new URL(String(url));
  const body = typeof opts.body === 'string' ? opts.body : '';
  sent.push({ path: u.pathname, url: String(url), headers: JSON.stringify(opts.headers ?? {}), body });
  const key = Object.keys(RIMPL_REPLIES).find((k) => (k.endsWith('/') ? u.pathname.startsWith(k) : u.pathname === k));
  const json = key ? RIMPL_REPLIES[key](body ? JSON.parse(body) : {}) : { error: 'not stubbed' };
  return Promise.resolve({
    ok: !!key, status: key ? 200 : 404,
    headers: { get: (h) => (h.toLowerCase() === 'content-type' ? 'application/json' : null) },
    json: async () => json,
  });
}

const realFetch = global.fetch;
beforeEach(() => {
  m.reset();
  m.rpcClaim.length = 0;
  resetWorld();
  m.state.caller = { ...CALLER };
  m.state.resolve = resolve;
  sent = [];
  rimplClient.__called.clear?.();
  global.fetch = jest.fn(fakeFetch);
  for (const level of ['error', 'warn', 'info', 'log']) jest.spyOn(console, level).mockImplementation(() => {});
});
afterEach(() => { global.fetch = realFetch; jest.restoreAllMocks(); });

const auth = (r) => r.set('Authorization', 'Bearer test');
const wire = (res) => JSON.stringify(res.body ?? null) + (res.text ?? '') + JSON.stringify(res.headers ?? {});

// Before any surface is driven, the caller sets the display name and the photo through the profile routes
// themselves, and the test proves both were stored. An absence guard alone passes wherever nothing was set; this
// makes every drive below start from a name and a photo the backend really accepted. It sends nothing to RIMPL.
async function setProfile() {
  const name = await auth(request(app).patch('/auth/me/profile')).send({ display_name: NAME });
  expect([name.status, name.body]).toEqual([200, { display_name: NAME }]);
  expect(m.all('professionals', 'update').map((u) => [u.payload, u.eqs])).toContainEqual([{ display_name: NAME }, [['id', CALLER.id]]]);
  const photo = await auth(request(app).put('/auth/me/avatar')).send({ image: PHOTO.toString('base64') });
  expect(photo.status).toBe(200);
  expect(m.find('profile_photos', 'upsert').payload).toMatchObject({ id: CALLER.id, mime: 'image/png', bytes: '\\x' + PHOTO.toString('hex') });
  const me = await auth(request(app).get('/auth/me'));
  expect(me.body.user).toMatchObject({ display_name: NAME, avatar_updated_at: '2026-12-01T00:00:00.000Z' });
  expect(sent).toEqual([]);
}

// ---- 1. auditor responses ---------------------------------------------------------------------------
// Each route, the request that drives it, the world it needs and the status its success path answers.
const AUDITOR_DRIVES = {
  'GET /auditor/queue': { go: () => auth(request(app).get('/auditor/queue')), status: 200 },
  'GET /auditor/ples/:id': { go: () => auth(request(app).get(`/auditor/ples/${PLE_ID}`)), status: 200 },
  'POST /auditor/ples/:id/score': {
    setup: () => { world.ownScore = null; },
    go: () => auth(request(app).post(`/auditor/ples/${PLE_ID}/score`)).send({
      d1: 3, d2: 3, d3: 3, d4: 3, d5: 3, d6: 3, d7: 3, notes: 'ok',
      attestations: { all_domains_scored: true, comments_recorded: true, scored_independently: true, no_identifiers_found: true, weights_provisional: true },
    }),
    status: 200,
  },
  'POST /auditor/ples/:id/privacy-concern': {
    go: () => auth(request(app).post(`/auditor/ples/${PLE_ID}/privacy-concern`)).send({ note: 'มีชื่อผู้ป่วย' }), status: 200,
  },
  'GET /auditor/icc': { go: () => auth(request(app).get('/auditor/icc')), status: 200 },
  'POST /auditor/ples/:id/discuss': {
    go: () => auth(request(app).post(`/auditor/ples/${PLE_ID}/discuss`)).send({ message: 'ทำไม D1 ได้ 4', language: 'th' }), status: 200,
  },
  'GET /auditor/ples/:id/discussion': { go: () => auth(request(app).get(`/auditor/ples/${PLE_ID}/discussion`)), status: 200 },
  'GET /auditor/calibration': { go: () => auth(request(app).get('/auditor/calibration')), status: 200 },
  'GET /auditor/booth/': { go: () => auth(request(app).get('/auditor/booth')), status: 200 },
  'GET /auditor/booth/:id': { go: () => auth(request(app).get(`/auditor/booth/${PLAY_ID}`)), status: 200 },
  'POST /auditor/booth/:id/audit': {
    go: () => auth(request(app).post(`/auditor/booth/${PLAY_ID}/audit`)).send({ d1: 3, d2: 4, d3: 2, d4: 3, d5: 4, d6: 3, d7: 2 }), status: 201,
  },
};

function routesOf(router, mount) {
  return router.stack.filter((l) => l.route).flatMap((l) =>
    Object.keys(l.route.methods).map((verb) => `${verb.toUpperCase()} ${mount}${l.route.path === '/' ? '/' : l.route.path}`));
}

describe('no auditor response carries the display name or the photo', () => {
  test('the drive list covers every route in the auditor and booth-audit route files, and only those', () => {
    const routes = [
      ...routesOf(require('../src/routes/auditor'), '/auditor'),
      ...routesOf(require('../src/routes/booth-audits'), '/auditor/booth'),
    ];
    expect(routes.length).toBeGreaterThanOrEqual(11);
    expect(Object.keys(AUDITOR_DRIVES).sort()).toEqual([...routes].sort());
  });

  test.each(Object.keys(AUDITOR_DRIVES))('%s', async (route) => {
    const drive = AUDITOR_DRIVES[route];
    await setProfile();
    drive.setup?.();
    const res = await drive.go();
    expect(res.status).toBe(drive.status);
    expect(leaksIn(wire(res))).toEqual([]);
    // And whatever it sent to RIMPL on the way (de-identify, discuss) is clean too.
    for (const s of sent) expect(leaksIn(s.url + s.headers + s.body)).toEqual([]);
  });
});

// ---- 2. requests to RIMPL ---------------------------------------------------------------------------
// Each exported function of the client, the production caller that reaches it, and what that caller needs.
const RIMPL_DRIVES = {
  rimplChat: {
    path: '/chat',
    go: async () => {
      world.pleStatus = 'active'; world.plePhysician = CALLER.id;
      return auth(request(app).post(`/ples/${PLE_ID}/message`)).send({ message: 'ผู้ป่วยชาย 60 ปี เจ็บหน้าอก ควรทำอะไรต่อ', language: 'th' });
    },
    status: 200,
  },
  rimplAuditDiscuss: {
    path: '/audit-discuss',
    go: () => auth(request(app).post(`/auditor/ples/${PLE_ID}/discuss`)).send({ message: 'ทำไม D1 ได้ 4', language: 'th' }),
    status: 200,
  },
  rimplDeidentify: { path: '/deidentify', go: () => auth(request(app).get(`/auditor/ples/${PLE_ID}`)), status: 200 },
  rimplEvaluateCriteria: {
    path: '/evaluate-criteria',
    go: () => {
      world.pleStatus = 'active'; world.plePhysician = CALLER.id;
      return auth(request(app).post(`/ples/${PLE_ID}/end`)).send({ active_seconds: 900 });
    },
    status: 200,
  },
  rimplEvaluate: {
    path: '/evaluate',
    // The evaluation drain, the only production caller: it claims the queued PLE and scores it.
    go: async () => {
      world.pleStatus = 'ple_pass'; world.plePhysician = CALLER.id;
      m.rpcClaim.push({ id: PLE_ID });
      evalDrain.start({ intervalMs: 0 });
      try {
        for (let i = 0; i < 200 && !sent.some((s) => s.path === '/evaluate'); i++) await new Promise((r) => setTimeout(r, 5));
        for (let i = 0; i < 200 && evalDrain.status().in_flight > 0; i++) await new Promise((r) => setTimeout(r, 5));
      } finally { evalDrain.stop(); }
      return null;
    },
  },
  probeRimplDeep: { path: '/health/deep', go: () => request(app).get('/health/deep') },
  fetchRimplLocalOnly: {
    path: '/health/mode',
    go: () => { m.state.caller = { ...ADMIN_CALLER }; return auth(request(app).get('/admin/ai-providers')); },
    status: 200,
  },
  probeRimplProvider: {
    path: '/health/provider/',
    go: () => { m.state.caller = { ...ADMIN_CALLER }; return auth(request(app).patch('/admin/ai-providers')).send({ purpose: 'chat', provider: 'local' }); },
  },
  fetchRimplManifest: {
    path: '/manifest',
    go: () => { m.state.caller = { ...ADMIN_CALLER }; return auth(request(app).get('/admin/evaluator-lock')); },
    status: 200,
  },
};
// Exports that send nothing: constants and a pure classifier of errors.
const NO_REQUEST = new Set(['RIMPL_URL', 'DEFAULT_PROVIDER', 'isDeterministicRimplError', '__called']);

describe('no request to RIMPL carries the display name or the photo', () => {
  test('the drive list covers every exported function of the RIMPL client', () => {
    const exported = Object.keys(jest.requireActual('../src/services/rimpl-client'));
    const uncovered = exported.filter((k) => !(k in RIMPL_DRIVES) && !NO_REQUEST.has(k));
    expect(uncovered).toEqual([]);
    expect(Object.keys(RIMPL_DRIVES).every((k) => exported.includes(k))).toBe(true);
  });

  test('the exports that send nothing really send nothing', () => {
    expect(typeof rimplClient.RIMPL_URL).toBe('string');
    expect(typeof rimplClient.DEFAULT_PROVIDER).toBe('string');
    rimplClient.isDeterministicRimplError(Object.assign(new Error('x'), { status: 502 }));
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test.each(Object.keys(RIMPL_DRIVES))('%s, through its production caller', async (fn) => {
    const drive = RIMPL_DRIVES[fn];
    await setProfile();
    const res = await drive.go();
    expect(rimplClient.__called.has(fn)).toBe(true);
    const hits = sent.filter((s) => (drive.path.endsWith('/') ? s.path.startsWith(drive.path) : s.path === drive.path));
    expect(hits.length).toBeGreaterThan(0);
    for (const s of sent) expect(leaksIn(s.url + s.headers + s.body)).toEqual([]);
    if (drive.status) expect(res.status).toBe(drive.status);
  });
});

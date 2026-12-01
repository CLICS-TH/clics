// Every refusal POST /ples/:id/message answers with an HTTP status keeps that status when the turn asks to be
// streamed and streaming is on. The event stream opens only after the checks that can refuse: the route's own
// (up to the budget reservation), then rimpl's admission of the turn's model call (its `status accepted`, or
// its first event), so none of these is ever an event-stream, however long rimpl takes to decide it.
//
// The refusals the route returned on master before #547, counted from routes/ples.js (replayKeyedTurn,
// requireConsent, requireBudget and the handler up to the reservation) — the model is never asked:
//
//   #   status  code                     where
//   1   400     (zod flatten)            MessageSchema
//   2   400     PLE not active           handler, after the ownership read
//   3   403     consent_required         requireConsent
//   4   403     budget_exceeded          requireBudget (middleware)
//   5   403     budget_exceeded          handler, the reservation refused
//   6   503     deidentify_unavailable   handler, patient_ref read failed
//   7   403     transcript_limit_reached handler, the transcript cap
//   8   500     turn_claim_failed        handler, claimTurn
//   9   202     turn_pending             replayKeyedTurn, a fresh claim held by another request
//   10  409     turn_id_reused           replayKeyedTurn, the key stored with other text
//   11  409     turn_incomplete          replayKeyedTurn, a question stored without a reply
//   12  500     turn_lookup_failed       replayKeyedTurn, the stored-turn read failed
//
// rimpl's admission refusals, which master also returned as HTTP statuses with streaming on (its stream opened
// only at rimpl's first event). rimpl answers each in plain JSON before it admits the turn's model call:
//
//   #   status  code                     cause
//   13  403     transcript_limit_reached rimpl answered 413 (transcript too large)
//   14  503     ai_unavailable           rimpl: local-only refused the provider (or an older rimpl: the tutor is down)
//   15  503     ai_busy                  rimpl: the local model's lane is full (Retry-After + retry_after_s)
//   16  502     rimpl_unavailable        rimpl unreachable, or any other rimpl failure
//
// The one exception: a failure decided once rimpl has admitted the model call (`status accepted`), before
// its first chunk (the provider down or erroring, the tutor down in local-only mode). The client has already
// been sent `status thinking` by then, which it must get before a first chunk that may be seconds away, so the
// HTTP status is spent: the failure arrives as the stream's final `done` event carrying the status and body
// master sent as plain HTTP (lib/sse.js; the Portal's readEventStream reads it). The same holds for the
// answers that come once the model has answered, failures of the save, not checks. Not asking to stream still
// gets the plain HTTP status:
//
//   17  409     ple_not_active           store_chat_turn: the session ended while the AI was answering
//   18  500     (save failed)            store_chat_turn errored on an unkeyed turn
jest.mock('../src/lib/supabase', () => require('./helpers/supabase-mock').makeSupabaseMock());
const mockRimplChat = jest.fn();
jest.mock('../src/services/rimpl-client', () => ({ rimplChat: (...a) => mockRimplChat(...a) }));

const request = require('supertest');
const express = require('express');
const { __mock: m, supabase: sb } = require('../src/lib/supabase');
const { STORE_FN_ABSENT } = require('./helpers/supabase-mock');
const { clearSettingsCache } = require('../src/lib/settings');
const turnIdem = require('../src/lib/turn-idempotency');
const rimplAdmission = require('../src/lib/rimpl-admission');

const app = express();
app.use(express.json());
app.use('/ples', require('../src/routes/ples'));

const KEY = '11111111-2222-4333-8444-555555555555';
const OLD = '2026-01-01T00:00:00Z';
const DB_ERR = { code: '57014', message: 'statement timeout' };

let ple, caller, reserveOk, over;
beforeEach(() => {
  m.reset();
  clearSettingsCache();
  turnIdem._resetLogThrottle();
  rimplAdmission._reset();   // each test starts as a freshly started backend
  mockRimplChat.mockReset();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  ple = { id: 'ple1', status: 'active', physician_id: 'doc1', turn_count: 1, token_count: 0, chief_complaint: 'cough', context_tokens: 100 };
  caller = { id: 'doc1', role: 'physician', status: 'active', consented_at: '2026-06-07T00:00:00Z', usage_limit_usd: 0.5, usage_cost_usd: 0 };
  reserveOk = true;
  over = {};
  sb.rpc = async (name) => (name === 'store_chat_turn' ? STORE_FN_ABSENT : { data: reserveOk, error: null });
  m.state.resolve = (table, kind, ctx) => {
    if (table === 'app_settings' && kind === 'maybeSingle') return { value: ctx.id('key') === 'chat_streaming' ? 1 : 0 };
    if (table === 'app_settings' && kind === 'list') return [{ key: 'ple_max_transcript_tokens', value: 1000 }];
    if (table === 'ples' && kind === 'single') return { ...ple };
    if (table === 'ple_patient_refs') return over.patientRef ?? undefined;
    if (table === 'messages' && kind === 'list') {
      if (ctx.eqs.some(([c]) => c === 'client_turn_id')) return over.keyedRows ?? [];
      return [];
    }
    if (table === 'chat_turn_claims' && kind === 'maybeSingle') return over.claim ?? undefined;
    if (table === 'chat_turn_claims' && kind === 'insert') return over.claimInsert ?? undefined;
    return undefined;
  };
});
afterEach(() => jest.restoreAllMocks());

const REFUSALS = [
  ['400 schema', 400, { error: { fieldErrors: { message: expect.any(Array) } } }, () => ({ message: '' })],
  ['400 PLE not active', 400, { error: 'PLE not active' }, () => { ple.status = 'ended'; }],
  ['403 consent_required', 403, 'consent_required', () => { caller.consented_at = null; }],
  ['403 budget_exceeded (middleware)', 403, 'budget_exceeded', () => { caller.usage_cost_usd = 0.5; }],
  ['403 budget_exceeded (reservation)', 403, 'budget_exceeded', () => { reserveOk = false; }],
  ['503 deidentify_unavailable', 503, 'deidentify_unavailable', () => { over.patientRef = { data: null, error: DB_ERR }; }],
  ['403 transcript_limit_reached', 403, 'transcript_limit_reached', () => { ple.context_tokens = 999; }],
  ['500 turn_claim_failed', 500, 'turn_claim_failed', () => { over.claimInsert = { data: null, error: DB_ERR }; return { client_turn_id: KEY }; }],
  ['202 turn_pending', 202, 'turn_pending', () => {
    over.claim = { ple_id: 'ple1', client_turn_id: KEY, claim_token: 't', status: 'in_flight', claimed_at: new Date().toISOString() };
    return { client_turn_id: KEY };
  }],
  ['409 turn_id_reused', 409, 'turn_id_reused', () => {
    over.keyedRows = [{ id: 'p1', role: 'physician', content: 'a different question', created_at: OLD, client_turn_id: KEY }];
    return { client_turn_id: KEY };
  }],
  ['409 turn_incomplete', 409, 'turn_incomplete', () => {
    ple.status = 'ended';
    over.keyedRows = [{ id: 'p1', role: 'physician', content: 'first line for CAP?', created_at: OLD, client_turn_id: KEY }];
    return { client_turn_id: KEY };
  }],
  ['500 turn_lookup_failed', 500, 'turn_lookup_failed', () => { over.keyedRows = { data: null, error: DB_ERR }; return { client_turn_id: KEY }; }],
];

test('the table counts the twelve refusals the route returned on master', () => {
  expect(REFUSALS).toHaveLength(12);
});

test.each(REFUSALS)('%s: same HTTP status with stream:true and streaming on, plain JSON, the model never asked', async (_label, status, want, arrange) => {
  const extra = arrange() || {};
  m.state.caller = caller;
  const r = await request(app).post('/ples/ple1/message').set('Authorization', 'Bearer t')
    .send({ message: 'first line for CAP?', language: 'en', stream: true, ...extra });
  expect(r.status).toBe(status);
  expect(r.headers['content-type']).toMatch(/application\/json/);
  expect(r.headers['content-type']).not.toMatch(/event-stream/);
  if (typeof want === 'string') expect(r.body.code).toBe(want);
  else expect(r.body).toMatchObject(want);
  expect(mockRimplChat).not.toHaveBeenCalled();
});

const { THINKING_FALLBACK_MS } = require('../src/routes/ples');
const rimplErr = (status, code, extra = {}) => Object.assign(new Error(`RIMPL /chat error: ${status}`), { status, code, ...extra });
// rimpl-client's own error when rimpl cannot be reached at all (undici's fetch).
const unreachable = () => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }) });
const sse = (text) => text.split('\n\n').filter(Boolean).map((b) => ({ event: /^event: (.+)$/m.exec(b)?.[1], data: JSON.parse(/^data: (.+)$/m.exec(b)?.[1]) }));
const after = (ms, settle) => new Promise((resolve, reject) => setTimeout(() => {
  const v = settle();
  return v instanceof Error ? reject(v) : resolve(v);
}, ms));

// rimpl's admission refusals (#13–#16 above), each as rimpl-client reports it: [label, status, code, error, Retry-After].
// rimpl sends no event before any of them: each is decided before it admits the model call.
const RIMPL_REFUSALS = [
  ['403 transcript_limit_reached (rimpl 413)', 403, 'transcript_limit_reached', () => rimplErr(413, 'transcript_too_large'), undefined],
  ['503 ai_unavailable (the on-prem tutor is down)', 503, 'ai_unavailable', () => rimplErr(503, 'ai_unavailable'), undefined],
  ['503 ai_unavailable (local-only refused the provider)', 503, 'ai_unavailable', () => rimplErr(503, 'local_only_refused'), undefined],
  ['503 ai_busy (rimpl queue_full)', 503, 'ai_busy', () => rimplErr(503, 'queue_full', { retryAfterMs: 20000 }), '20'],
  ['502 rimpl_unavailable (rimpl 500)', 502, 'rimpl_unavailable', () => rimplErr(500), undefined],
  ['502 rimpl_unavailable (rimpl unreachable)', 502, 'rimpl_unavailable', unreachable, undefined],
];

test("with rimpl's four admission refusal codes, the tables count the sixteen refusals the route returned on master", () => {
  expect(new Set(RIMPL_REFUSALS.map(([, , code]) => code)).size).toBe(4);
  expect(REFUSALS.length + new Set(RIMPL_REFUSALS.map(([, , code]) => code)).size).toBe(16);
});

describe.each(RIMPL_REFUSALS)('%s', (_label, status, code, error, retryAfter) => {
  const turn = (extra) => {
    mockRimplChat.mockImplementation(async () => { throw error(); });
    m.state.caller = caller;
    return request(app).post('/ples/ple1/message').set('Authorization', 'Bearer t')
      .send({ message: 'first line for CAP?', language: 'en', ...extra });
  };
  test('not streamed: the same HTTP status and code as on master', async () => {
    const r = await turn({});
    expect(r.status).toBe(status);
    expect(r.body.code).toBe(code);
    expect(r.headers['retry-after']).toBe(retryAfter);
  });
  test('stream:true with streaming on: the same HTTP status, code and Retry-After, plain JSON, no event stream', async () => {
    const r = await turn({ stream: true });
    expect(r.status).toBe(status);
    expect(r.headers['content-type']).toMatch(/application\/json/);
    expect(r.headers['content-type']).not.toMatch(/event-stream/);
    expect(r.body.code).toBe(code);
    expect(r.headers['retry-after']).toBe(retryAfter);
    if (retryAfter) expect(r.body.retry_after_s).toBe(Number(retryAfter));
    expect(mockRimplChat).toHaveBeenCalledTimes(1);
  });
});

// The same refusals decided LATE: rimpl took 800 ms to refuse (a turn that waited in its interactive lane, a slow
// settings read), well past the 300 ms after which round 1 (ca30a69d) opened the stream on a timer. Master sent
// each as its HTTP status; so does this route, because rimpl sent no admission event first.
const LATE_MS = 800;
describe.each(RIMPL_REFUSALS)('%s, decided late', (_label, status, code, error, retryAfter) => {
  test(`stream:true, refused ${LATE_MS} ms after rimpl was asked: the same HTTP status, code and Retry-After, plain JSON`, async () => {
    mockRimplChat.mockImplementation(() => after(LATE_MS, error));
    m.state.caller = caller;
    const r = await request(app).post('/ples/ple1/message').set('Authorization', 'Bearer t')
      .send({ message: 'first line for CAP?', language: 'en', stream: true });
    expect(r.status).toBe(status);
    expect(r.headers['content-type']).toMatch(/application\/json/);
    expect(r.body.code).toBe(code);
    expect(r.headers['retry-after']).toBe(retryAfter);
    if (retryAfter) expect(r.body.retry_after_s).toBe(Number(retryAfter));
  });
});

// Still true after rimpl has been seen announcing admissions: a later turn it refuses late keeps its status.
test('after a turn rimpl admitted, a later late refusal still keeps its HTTP status', async () => {
  m.state.caller = caller;
  mockRimplChat.mockImplementationOnce(async ({ onEvent }) => { onEvent('status', { phase: 'accepted' }); return REPLY; })
    .mockImplementationOnce(() => after(LATE_MS, () => rimplErr(503, 'queue_full', { retryAfterMs: 20000 })));
  const send = () => request(app).post('/ples/ple1/message').set('Authorization', 'Bearer t')
    .send({ message: 'first line for CAP?', language: 'en', stream: true });
  expect((await send()).headers['content-type']).toMatch(/text\/event-stream/);
  const r = await send();
  expect(r.status).toBe(503);
  expect(r.headers['retry-after']).toBe('20');
  expect(r.body).toMatchObject({ code: 'ai_busy', retry_after_s: 20 });
});

// THE ONE EXCEPTION: rimpl admitted the model call (`status accepted`), then the call failed before its first
// chunk. The client already holds `status thinking` (HTTP 200 is sent), so the failure arrives as `done` with the
// status and body master sent as plain HTTP.
test.each([
  ['the provider erred (502 rimpl_unavailable)', () => rimplErr(500), 502, { code: 'rimpl_unavailable' }],
  ['the on-prem tutor is down in local-only mode (503 ai_unavailable)', () => rimplErr(503, 'ai_unavailable'), 503, { code: 'ai_unavailable' }],
])('a failure after rimpl admitted the model call, before its first chunk (%s): status thinking, then `done`', async (_l, error, status, body) => {
  mockRimplChat.mockImplementation(async ({ onEvent }) => {
    onEvent('status', { phase: 'accepted' });
    return after(LATE_MS, error);
  });
  m.state.caller = caller;
  const r = await request(app).post('/ples/ple1/message').set('Authorization', 'Bearer t')
    .send({ message: 'first line for CAP?', language: 'en', stream: true });
  expect(r.status).toBe(200);
  expect(r.headers['content-type']).toMatch(/text\/event-stream/);
  const ev = sse(r.text);
  expect(ev.map((e) => e.event)).toEqual(['status', 'done']);
  expect(ev[0].data).toEqual({ phase: 'thinking' });   // `accepted` itself is never relayed
  expect(ev[1].data).toMatchObject({ status, body });
});

// An rimpl from before #547 sends no `accepted`. Once one has been seen (a streamed turn it finished without the
// event), the route also shows "thinking" after THINKING_FALLBACK_MS, so a refusal such an rimpl decides later
// than that arrives as `done`: the price of the fallback, paid only with an older rimpl.
test('with an older rimpl seen: a refusal after THINKING_FALLBACK_MS arrives as `done` with its status', async () => {
  m.state.caller = caller;
  mockRimplChat.mockImplementationOnce(async () => REPLY)
    .mockImplementationOnce(() => after(THINKING_FALLBACK_MS + 300, () => rimplErr(503, 'queue_full', { retryAfterMs: 20000 })));
  const send = () => request(app).post('/ples/ple1/message').set('Authorization', 'Bearer t')
    .send({ message: 'first line for CAP?', language: 'en', stream: true });
  await send();
  const r = await send();
  expect(r.headers['content-type']).toMatch(/text\/event-stream/);
  const ev = sse(r.text);
  expect(ev.map((e) => e.event)).toEqual(['status', 'done']);
  expect(ev[1].data).toMatchObject({ status: 503, body: { code: 'ai_busy', retry_after_s: 20 } });
});

// #17–#18: the save failing after rimpl answered.
const STORE_ERR = (error) => async (name) => (name === 'store_chat_turn' ? { data: null, error } : { data: true, error: null });
const AFTER_THE_REPLY = [
  ['409 ple_not_active (session ended mid-answer)', 409, 'ple_not_active', () => { sb.rpc = STORE_ERR({ code: 'CT409', message: 'ple_not_active' }); }],
  ['500 save failed', 500, undefined, () => { sb.rpc = STORE_ERR({ code: 'XX000', message: 'boom' }); }],
];
const REPLY = { content: 'Amoxicillin 1 g tds (BTS, 2019).', refs: [], socratic_question: null, token_count: 20, input_tokens: 10, output_tokens: 10 };

describe.each(AFTER_THE_REPLY)('%s', (_label, status, code, arrange) => {
  // rimpl admits the model call (`accepted`, when asked to stream) and answers whole `replyAfterMs` later.
  const turn = (extra, { admitted = true, replyAfterMs = 0 } = {}) => {
    mockRimplChat.mockImplementation(({ onEvent }) => {
      if (admitted) onEvent?.('status', { phase: 'accepted' });
      return after(replyAfterMs, () => REPLY);
    });
    arrange();
    m.state.caller = caller;
    return request(app).post('/ples/ple1/message').set('Authorization', 'Bearer t')
      .send({ message: 'first line for CAP?', language: 'en', ...extra });
  };
  test('not streamed: the same HTTP status and code as on master', async () => {
    const r = await turn({});
    expect(r.status).toBe(status);
    expect(r.body.code).toBe(code);
  });
  test('streamed, from an older rimpl that answered whole with no event: the same HTTP status, as on master', async () => {
    const r = await turn({ stream: true }, { admitted: false });
    expect(r.status).toBe(status);
    expect(r.headers['content-type']).toMatch(/application\/json/);
    expect(r.body.code).toBe(code);
  });
  test('streamed, rimpl admitted the model call and answered: status thinking, then `done` carrying that status and code', async () => {
    const r = await turn({ stream: true }, { replyAfterMs: 200 });
    expect(r.headers['content-type']).toMatch(/text\/event-stream/);
    const ev = sse(r.text);
    expect(ev.map((e) => e.event)).toEqual(['status', 'done']);
    expect(ev[1].data.status).toBe(status);
    expect(ev[1].data.body.code).toBe(code);
  });
});

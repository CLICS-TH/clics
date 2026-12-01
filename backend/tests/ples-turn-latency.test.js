// Latency harness for POST /ples/:id/message: the wait before the model is asked.
//
// Every database round trip (supabase read, write, rpc, auth.getUser) is delayed by a fixed D through the
// shared double's `state.delayMs`. The clock runs from the request leaving the client to the moment the route
// calls rimplChat (mocked: it notes the time and fails the turn, so nothing after the model call is timed).
// With D far above the in-process overhead, the time is the number of round trips the route waits on in
// series, times D.
//
// Round trips in series before the model call, warm caches (a session's second turn):
//                             before #547                             after
//   unkeyed  verifyJwt 2, PLE, history, patient ref, transcript   verifyJwt 2, {PLE ‖ history ‖ patient ref
//            cap, reservation, 4 settings = 11                     ‖ settings ‖ budget}, reservation = 4
// The budget limits are never cached (lib/usage.js): they ride in the parallel read, not a trip of their own.
//   keyed    + replay 3 (PLE, stored turn, claim) + claim 2 = 16  + replay 1 (in parallel) + claim 2 = 7
// The threshold is half the before figure: the code before this change fails it, the code after passes.
jest.mock('../src/lib/supabase', () => require('./helpers/supabase-mock').makeSupabaseMock());
const mockRimplChat = jest.fn();
jest.mock('../src/services/rimpl-client', () => ({ rimplChat: (...a) => mockRimplChat(...a) }));

const request = require('supertest');
const express = require('express');
const { performance } = require('node:perf_hooks');
const { __mock: m, supabase: sb } = require('../src/lib/supabase');
const { STORE_FN_ABSENT } = require('./helpers/supabase-mock');
const settings = require('../src/lib/settings');

const D = 80;   // ms per round trip
const THRESHOLD_TRIPS = { unkeyed: 11 / 2, keyed: 16 / 2 };

const app = express();
app.use(express.json());
app.use('/ples', require('../src/routes/ples'));

const PLE = { id: 'ple1', status: 'active', physician_id: 'doc1', turn_count: 2, token_count: 0, input_tokens: 0, output_tokens: 0, chief_complaint: 'cough', context_tokens: 1000 };
const results = [];
let modelAskedAt;

beforeEach(() => {
  m.reset();
  settings.clearSettingsCache();
  mockRimplChat.mockReset();
  m.state.caller = { id: 'doc1', role: 'physician', status: 'active', consented_at: '2026-06-07T00:00:00Z', usage_limit_usd: 0.5, usage_cost_usd: 0 };
  m.state.resolve = (table, kind) => {
    if (table === 'ples' && kind === 'single') return { ...PLE };
    if (table === 'messages' && kind === 'list') return [];
    if (table === 'app_settings' && kind === 'list') return [];
    return undefined;
  };
  sb.rpc = (name) => m.later(name === 'store_chat_turn' ? STORE_FN_ABSENT : { data: true, error: null });
  m.state.delayMs = D;
  // The model call: note when the route got here, then fail the turn (refund + 503, nothing stored).
  mockRimplChat.mockImplementation(async () => {
    modelAskedAt = performance.now();
    throw Object.assign(new Error('RIMPL /chat error: 503'), { status: 503, code: 'queue_full' });
  });
});

async function timeTurn(keyed) {
  modelAskedAt = null;
  const t0 = performance.now();
  const body = { message: 'first line for CAP?', language: 'en', ...(keyed ? { client_turn_id: crypto.randomUUID() } : {}) };
  const r = await request(app).post('/ples/ple1/message').set('Authorization', 'Bearer t').send(body);
  expect(r.status).toBe(503);
  expect(modelAskedAt).not.toBeNull();
  return modelAskedAt - t0;
}

describe.each(['unkeyed', 'keyed'])('%s turn: request → model call, D = 80 ms per round trip', (kind) => {
  test(`at most ${THRESHOLD_TRIPS[kind]} D once the caches are warm`, async () => {
    const cold = await timeTurn(kind === 'keyed');   // first turn: settings + usage caches cold
    const warm = await timeTurn(kind === 'keyed');   // steady state
    results.push({ kind, cold_ms: Math.round(cold), warm_ms: Math.round(warm), cold_trips: +(cold / D).toFixed(2), warm_trips: +(warm / D).toFixed(2), threshold_ms: THRESHOLD_TRIPS[kind] * D });
    expect(warm).toBeLessThanOrEqual(THRESHOLD_TRIPS[kind] * D);
  });
});

afterAll(() => {
  // The numbers the PR reports. One line per turn kind.
  // eslint-disable-next-line no-console
  console.log(`latency harness (D=${D} ms)\n` + results.map((r) => JSON.stringify(r)).join('\n'));
});

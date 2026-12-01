// Every refusal POST /ples/:id/message answers with an HTTP status keeps that status when the turn asks to be
// streamed and streaming is on. The event stream opens only after the last check that can refuse (the budget
// reservation), so none of these is ever an event-stream, and the model is never asked.
//
// The refusals the route returned on master before #547, counted from routes/ples.js (replayKeyedTurn,
// requireConsent, requireBudget and the handler up to the reservation):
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
jest.mock('../src/lib/supabase', () => require('./helpers/supabase-mock').makeSupabaseMock());
const mockRimplChat = jest.fn();
jest.mock('../src/services/rimpl-client', () => ({ rimplChat: (...a) => mockRimplChat(...a) }));

const request = require('supertest');
const express = require('express');
const { __mock: m, supabase: sb } = require('../src/lib/supabase');
const { STORE_FN_ABSENT } = require('./helpers/supabase-mock');
const { clearSettingsCache } = require('../src/lib/settings');
const usage = require('../src/lib/usage');
const turnIdem = require('../src/lib/turn-idempotency');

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
  usage._resetCaches();
  turnIdem._resetLogThrottle();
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

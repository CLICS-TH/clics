// Budget and usage reads are never cached (#547). A physician with no per-user override is held to the
// standard $ and token limits, and POST /ples/:id/message reads both fresh on every request: the next message
// after a superadmin's write through PATCH /superadmin/usage-settings is held to the new limit. Nothing here
// resets a cache between the write and the request.
jest.mock('../src/lib/supabase', () => require('./helpers/supabase-mock').makeSupabaseMock());
const mockRimplChat = jest.fn();
jest.mock('../src/services/rimpl-client', () => ({
  ...jest.requireActual('../src/services/rimpl-client'),
  rimplChat: (...a) => mockRimplChat(...a),
}));

const request = require('supertest');
const express = require('express');
const { __mock: m, supabase: sb } = require('../src/lib/supabase');
const { STORE_FN_ABSENT } = require('./helpers/supabase-mock');

const app = express();
app.use(express.json());
app.use('/ples', require('../src/routes/ples'));
app.use('/superadmin', require('../src/routes/superadmin'));

const SUPERADMIN = { id: 'sa-1', role: 'superadmin', status: 'active' };
let doc, store, reservations;
beforeEach(() => {
  m.reset();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  // No usage_limit_usd / usage_limit_tokens on the row: the standard limits decide.
  doc = { id: 'doc1', role: 'physician', status: 'active', consented_at: '2026-06-07T00:00:00Z',
    usage_cost_usd: 0.4, usage_input_tokens: 5000, usage_output_tokens: 0 };
  store = { standard_usage_limit_usd: 0.5 };
  reservations = [];
  sb.rpc = async (name, args) => {
    if (name === 'reserve_usage') reservations.push(args);
    return name === 'store_chat_turn' ? STORE_FN_ABSENT : { data: true, error: null };
  };
  m.state.resolve = (table, kind, ctx) => {
    if (table === 'app_settings') {
      if (kind === 'upsert') {
        for (const row of [].concat(ctx.payload)) store[row.key] = row.value;
        return { data: null, error: null };
      }
      const key = ctx.id('key');
      if (key !== undefined) return key in store ? { value: store[key] } : undefined;
      return [];
    }
    if (table === 'ples' && kind === 'single') {
      return { id: 'ple1', status: 'active', physician_id: 'doc1', turn_count: 1, token_count: 0, chief_complaint: 'cough', context_tokens: 100 };
    }
    if (table === 'messages' && kind === 'list') return [];
    if (table === 'messages' && kind === 'single') return { id: 'a1b2c3d4-0000-4000-8000-0000000000cc' };
    return undefined;
  };
  mockRimplChat.mockReset();
  mockRimplChat.mockResolvedValue({ content: 'Amoxicillin 1 g tds (BTS, 2019).', refs: [], socratic_question: null,
    token_count: 20, input_tokens: 10, output_tokens: 10, provider: 'local' });
});
afterEach(() => jest.restoreAllMocks());

const message = () => {
  m.state.caller = doc;
  return request(app).post('/ples/ple1/message').set('Authorization', 'Bearer t')
    .send({ message: 'first line for CAP?', language: 'en' });
};
const write = (body) => {
  m.state.caller = SUPERADMIN;
  return request(app).patch('/superadmin/usage-settings').set('Authorization', 'Bearer t').send(body);
};

test('a lowered $ limit refuses the very next message', async () => {
  const before = await message();
  expect(before.status).toBe(200);
  expect(reservations.at(-1).p_limit).toBe(0.5);
  expect((await write({ standard_limit_usd: 0.3 })).status).toBe(200);
  const after = await message();
  expect(after.status).toBe(403);
  expect(after.body).toMatchObject({ code: 'budget_exceeded', reason: 'cost' });
  expect(mockRimplChat).toHaveBeenCalledTimes(1);
});

test('a raised $ limit admits the very next message, and its reservation is sized by the new limit', async () => {
  doc.usage_cost_usd = 0.6;
  const before = await message();
  expect(before.status).toBe(403);
  expect(before.body.code).toBe('budget_exceeded');
  expect((await write({ standard_limit_usd: 1 })).status).toBe(200);
  const after = await message();
  expect(after.status).toBe(200);
  expect(reservations.at(-1).p_limit).toBe(1);
});

test('a token limit set by a superadmin refuses the very next message; raising it admits the one after', async () => {
  expect((await message()).status).toBe(200);
  expect(reservations.at(-1)).not.toHaveProperty('p_token_limit');   // no token ceiling yet
  expect((await write({ standard_limit_tokens: 4000 })).status).toBe(200);
  const capped = await message();
  expect(capped.status).toBe(403);
  expect(capped.body).toMatchObject({ code: 'budget_exceeded', reason: 'tokens' });
  expect((await write({ standard_limit_tokens: 10000 })).status).toBe(200);
  expect((await message()).status).toBe(200);
  expect(reservations.at(-1).p_token_limit).toBe(10000);
});

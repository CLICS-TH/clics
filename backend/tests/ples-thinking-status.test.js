// A streamed turn shows "thinking" as soon as it is accepted, not when the model starts to write. Accepted means
// rimpl has admitted the turn's model call: it sends `status accepted` then (rimpl/src/routes/chat.js `onStart`).
//
// Real HTTP (app.listen on 127.0.0.1), the response read as a stream, the arrival time of each SSE event noted.
// rimpl (rimplChat, mocked) admits the call at once and sends its first piece of text 2000 ms after it is asked.
// With the chat router on, rimpl itself also relays `status thinking` when its model starts reasoning: here
// that is at the first chunk, which is the latest rimpl can send it. Pinned, with the router on and off:
//   - a `status` event reaches the client before 2000 ms and before the first delta;
//   - exactly one `status` event: neither `accepted` nor rimpl's later `thinking` is relayed as a second one;
//   - the turn still ends with `done` carrying the stored reply.
// And with an rimpl from before #547, which sends no `accepted` (lib/rimpl-admission.js): once one has been
// seen, the route's fallback timer shows the same `status` before the 2000 ms first chunk.
jest.mock('../src/lib/supabase', () => {
  const base = require('./helpers/supabase-mock').makeSupabaseMock();
  base.supabase.rpc = (name) => Promise.resolve(name === 'store_chat_turn'
    ? require('./helpers/supabase-mock').STORE_FN_ABSENT : { data: true, error: null });
  return base;
});
const mockRimplChat = jest.fn();
jest.mock('../src/services/rimpl-client', () => ({ rimplChat: (...a) => mockRimplChat(...a) }));

const express = require('express');
const { performance } = require('node:perf_hooks');
const { __mock: m } = require('../src/lib/supabase');
const { clearSettingsCache } = require('../src/lib/settings');
const rimplAdmission = require('../src/lib/rimpl-admission');

const FIRST_CHUNK_MS = 2000;
const ASSISTANT_ID = 'a1b2c3d4-0000-4000-8000-0000000000bb';

const app = express();
app.use(express.json());
app.use('/ples', require('../src/routes/ples'));
let server, origin;
beforeAll(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  origin = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => new Promise((r) => server.close(r)));

let routerSetting;
let announces;   // rimpl sends `status accepted` (from #547) or not (older)
beforeEach(() => {
  announces = true;
  m.reset();
  clearSettingsCache();
  rimplAdmission._reset();
  mockRimplChat.mockReset();
  m.state.caller = { id: 'doc1', role: 'physician', status: 'active', consented_at: '2026-06-07T00:00:00Z', usage_limit_usd: 0.5, usage_cost_usd: 0 };
  m.state.resolve = (table, kind, ctx) => {
    if (table === 'app_settings' && kind === 'maybeSingle') {
      return { value: { chat_streaming: 1, chat_router_enabled: routerSetting }[ctx.id('key')] ?? 0 };
    }
    if (table === 'ples' && kind === 'single') {
      return { id: 'ple1', status: 'active', physician_id: 'doc1', turn_count: 0, token_count: 0, input_tokens: 0, output_tokens: 0, chief_complaint: 'cough' };
    }
    if (table === 'messages' && kind === 'list') return [];
    if (table === 'messages' && kind === 'single') return { id: ASSISTANT_ID };
    return undefined;
  };
  // rimpl admits the call at once; the model is silent for 2000 ms; then (router on) rimpl's own `status
  // thinking`, the text, and the reply.
  mockRimplChat.mockImplementation(async ({ onEvent, router_enabled: routerOn }) => {
    if (announces) onEvent?.('status', { phase: 'accepted' });
    await new Promise((r) => setTimeout(r, FIRST_CHUNK_MS));
    if (routerOn) onEvent?.('status', { phase: 'thinking' });
    onEvent?.('delta', { text: 'Amoxicillin 1 g tds (BTS, 2019).' });
    return { content: 'Amoxicillin 1 g tds (BTS, 2019).', refs: [], socratic_question: null, token_count: 12, input_tokens: 100, output_tokens: 12, provider: 'local' };
  });
});

// POST the turn and read the body as it arrives: [{ event, data, at }] with `at` in ms since the request left.
async function streamedTurn() {
  const t0 = performance.now();
  const res = await fetch(`${origin}/ples/ple1/message`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer t' },
    body: JSON.stringify({ message: 'first line for CAP?', language: 'en', stream: true }),
  });
  const events = [];
  let buf = '';
  const decoder = new TextDecoder();
  for await (const chunk of res.body) {
    const at = performance.now() - t0;
    buf += decoder.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      events.push({ event: /^event: (.+)$/m.exec(block)?.[1], data: JSON.parse(/^data: (.+)$/m.exec(block)?.[1] ?? 'null'), at });
    }
  }
  return { status: res.status, type: res.headers.get('content-type'), events };
}

const expectThinkingFirst = (r) => {
  expect(r.status).toBe(200);
  expect(r.type).toMatch(/text\/event-stream/);
  const firstStatus = r.events.find((e) => e.event === 'status');
  const firstDelta = r.events.find((e) => e.event === 'delta');
  expect(firstStatus).toBeDefined();
  expect(firstStatus.data).toEqual({ phase: 'thinking' });
  expect(firstStatus.at).toBeLessThan(FIRST_CHUNK_MS);
  expect(firstDelta.at).toBeGreaterThanOrEqual(FIRST_CHUNK_MS);
  expect(r.events.map((e) => e.event)).toEqual(['status', 'delta', 'done']);
  expect(r.events.at(-1).data).toMatchObject({ status: 200, body: { message_id: ASSISTANT_ID, content: 'Amoxicillin 1 g tds (BTS, 2019).' } });
};

describe.each([['on', 1], ['off', 0]])('router %s', (_label, router) => {
  test('status reaches the client before the first chunk (2000 ms), once, then delta and done', async () => {
    routerSetting = router;
    expectThinkingFirst(await streamedTurn());
  });
});

describe.each([['on', 1], ['off', 0]])('router %s, an older rimpl (no `accepted`) already seen', (_label, router) => {
  test('the fallback timer: status reaches the client before the first chunk (2000 ms), once, then delta and done', async () => {
    routerSetting = router;
    announces = false;
    mockRimplChat.mockImplementationOnce(async () => ({ content: 'Earlier reply (BTS, 2019).', refs: [], socratic_question: null, token_count: 12, input_tokens: 100, output_tokens: 12, provider: 'local' }));
    await streamedTurn();   // a streamed turn it finished without `accepted`: the route now knows it is older
    expectThinkingFirst(await streamedTurn());
  });
});

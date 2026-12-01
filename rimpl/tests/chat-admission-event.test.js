// THE ADMISSION EVENT (#547) — a streamed POST /chat sends `status {phase:'accepted'}` once the turn's
// model call is admitted to its provider's queue (providers/runtime.js run, `onStart`), right before the
// request goes out. The backend opens its own stream to the physician on it, so a refusal rimpl decides
// before it keeps its HTTP status there, whatever its latency.
//
// Pinned, through the real route, services/ai.js, the local provider and its lane scheduler:
//   * a queued turn sends nothing while it waits; once a slot frees, `accepted` goes out, THEN the model call;
//   * a turn its lane refuses (queue_full) is plain JSON 503 + Retry-After, with no event and no model call;
//   * a turn local-only mode refuses is plain JSON 503 local_only_refused, with no event;
//   * the rescue classifier's call comes before `accepted`; a streamed rescue turn gets `accepted`, then its
//     whole reply as `done`, no delta;
//   * the event carries nothing but the phase; a non-streamed request is unchanged.
//
// HERMETIC: global.fetch is the local model; RAG and Supabase are stubbed; credentials are cleared.
const mockOrder = [];
jest.mock('../src/lib/sse', () => {
  const actual = jest.requireActual('../src/lib/sse');
  return {
    sseStream: (res) => {
      const s = actual.sseStream(res);
      return {
        get open() { return s.open; },
        send: (event, data) => { mockOrder.push(event === 'status' ? `status:${data.phase}` : event); return s.send(event, data); },
        out: s.out,
      };
    },
  };
});
jest.mock('../src/services/rag', () => ({ ragLookup: jest.fn().mockResolvedValue([]) }));
jest.mock('../src/lib/supabase', () => ({
  supabase: { from: jest.fn(() => ({})), rpc: jest.fn().mockResolvedValue({ data: [], error: null }) },
}));

const request = require('supertest');
const { MAX_RESCUE_ROUNDS, RESCUE_AFTER_EXCHANGES } = require('../src/services/rescue');
const { CRITERIA_CLASSIFIER_PROMPT, chatSystemPrompt } = require('../src/lib/prompts');

const ENV = {
  AI_PROVIDER: 'local', LOCAL_AI_BASE_URL: 'http://dgx.tailnet:8000/v1', LOCAL_AI_MODEL: 'deepseek-test',
  LOCAL_MAX_CONCURRENCY: '1', LOCAL_INTERACTIVE_RESERVE: '0', LOCAL_MAX_RETRIES: '0', LOCAL_RETRY_BASE_MS: '1',
};
const CLEARED = ['CLICS_LOCAL_ONLY', 'AI_PROVIDER_CHAT', 'AI_PROVIDER_EVALUATE', 'AI_PROVIDER_CRITERIA', 'CHAT_FAILOVER_PROVIDER',
  'LOCAL_MAX_QUEUE_INTERACTIVE', 'LOCAL_AI_MAX_PROMPT_TOKENS', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'ANTHROPIC_API_KEY'];
const GOOD = 'Start amoxicillin 1 g three times daily for 5 days (BTS, 2019).';
const QUESTION = 'What would you check before choosing a dose?';
const HOLD = 'HOLD THE SLOT';

let saved, realFetch, warn, app, ai;
beforeEach(() => {
  saved = Object.fromEntries([...Object.keys(ENV), ...CLEARED].map((k) => [k, process.env[k]]));
  for (const k of CLEARED) delete process.env[k];
  Object.assign(process.env, ENV);
  mockOrder.length = 0;
  realFetch = global.fetch;
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.resetModules();   // a fresh runner per test, sized by the env above
  app = require('../src/index');
  ai = require('../src/services/ai');
});
afterEach(() => {
  global.fetch = realFetch;
  warn.mockRestore();
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
});

const enc = new TextEncoder();
const line = (obj) => `data: ${JSON.stringify(obj)}\n\n`;
// The local model's streamed answer, in the OpenAI shape the provider reads.
const streamedAnswer = (text) => ({
  ok: true, status: 200, headers: new Map(),
  body: { async *[Symbol.asyncIterator]() {
    yield enc.encode(line({ choices: [{ delta: { content: text } }] }));
    yield enc.encode(line({ choices: [{ delta: {}, finish_reason: 'stop' }] }));
    yield enc.encode(line({ choices: [], usage: { prompt_tokens: 50, completion_tokens: 10 } }));
    yield enc.encode('data: [DONE]\n\n');
  } },
});
const jsonAnswer = (content) => ({
  ok: true, status: 200, headers: new Map(),
  json: async () => ({ choices: [{ message: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: 50, completion_tokens: 10 } }),
  text: async () => '',
});
// The classifier's verdict for a session that does not qualify (rescue.js assessQualifying parses it).
const NOT_QUALIFYING = JSON.stringify({ c4: false, c5: false, c6: false, c7: false, on_topic: true });

// global.fetch as the model: logs each call in mockOrder (`model:hold`, `model:classifier`, `model:chat`)
// and answers it. The HOLD call is the background work that holds the only slot; the turn's own call is
// streamed unless it is a rescue reply (no onDelta, so the provider asks for JSON).
function model({ onHold } = {}) {
  global.fetch = jest.fn(async (_url, init) => {
    const body = JSON.parse(init.body);
    const system = body.messages[0].content;
    if (body.messages.at(-1).content === HOLD) { mockOrder.push('model:hold'); await onHold(); return jsonAnswer('{}'); }
    if (system === CRITERIA_CLASSIFIER_PROMPT) { mockOrder.push('model:classifier'); return jsonAnswer(NOT_QUALIFYING); }
    mockOrder.push('model:chat');
    if (system === chatSystemPrompt({ rescue: true })) return jsonAnswer(QUESTION);
    return body.stream ? streamedAnswer(GOOD) : jsonAnswer(GOOD);
  });
}

// Occupy the provider's one slot with background work until `release()`.
function holdSlot() {
  let release;
  const released = new Promise((r) => { release = r; });
  model({ onHold: () => released });
  const held = ai.callAI({ purpose: 'evaluate', systemPrompt: 's', messages: [{ role: 'user', content: HOLD }] }).catch(() => {});
  return { release: () => { release(); return held; } };
}

const turn = (body = {}) => request(app).post('/chat')
  .send({ ple_id: 'x', history: [], message: 'First-line for CAP?', language: 'en', stream: true, ...body });
const parseSse = (text) => text.split('\n\n').filter(Boolean).map((b) => ({
  event: /^event: (.+)$/m.exec(b)?.[1], data: JSON.parse(/^data: (.+)$/m.exec(b)?.[1] ?? 'null'),
}));
const tick = (ms = 50) => new Promise((r) => setTimeout(r, ms));

test('a queued turn sends nothing while it waits; once admitted: `status accepted`, then the model call', async () => {
  const slot = holdSlot();
  await tick();
  const pending = turn().then((r) => r);
  await tick(200);
  // Queued behind the held slot: no event, no model call for the turn.
  expect(mockOrder).toEqual(['model:hold']);
  await slot.release();
  const r = await pending;
  expect(r.status).toBe(200);
  expect(r.headers['content-type']).toMatch(/text\/event-stream/);
  expect(mockOrder).toEqual(['model:hold', 'status:accepted', 'model:chat', 'delta']);
  const ev = parseSse(r.text);
  expect(ev.map((e) => e.event)).toEqual(['status', 'delta', 'done']);
  expect(ev[0].data).toEqual({ phase: 'accepted' });   // the phase alone: nothing from the conversation
  expect(ev.at(-1).data).toMatchObject({ status: 200, body: { content: GOOD } });
});

test('a turn its lane refuses (queue_full): plain JSON 503 + Retry-After, no event, no model call', async () => {
  process.env.LOCAL_MAX_QUEUE_INTERACTIVE = '0';
  jest.resetModules();
  app = require('../src/index');
  ai = require('../src/services/ai');
  const slot = holdSlot();
  await tick();
  const r = await turn();
  await slot.release();
  expect(r.status).toBe(503);
  expect(r.headers['content-type']).toMatch(/application\/json/);
  expect(r.headers['retry-after']).toEqual(expect.any(String));
  expect(r.body.code).toBe('queue_full');
  expect(mockOrder).toEqual(['model:hold']);
});

test('a turn local-only mode refuses: plain JSON 503 local_only_refused, no event, no model call', async () => {
  process.env.CLICS_LOCAL_ONLY = '1';
  process.env.AI_PROVIDER = 'anthropic';
  model();
  const r = await turn();
  expect(r.status).toBe(503);
  expect(r.headers['content-type']).toMatch(/application\/json/);
  expect(r.body.code).toBe('local_only_refused');
  expect(mockOrder).toEqual([]);
  expect(global.fetch).not.toHaveBeenCalled();
});

test('the rescue classifier runs before `accepted`; a rescue turn then gets `accepted` and its whole reply as `done`', async () => {
  model();
  const history = Array.from({ length: RESCUE_AFTER_EXCHANGES }, (_, i) => [
    { role: 'physician', content: `question ${i}` }, { role: 'assistant', content: `answer ${i} (BTS, 2019).` },
  ]).flat();
  const r = await turn({ history });
  expect(mockOrder).toEqual(['model:classifier', 'status:accepted', 'model:chat']);
  const ev = parseSse(r.text);
  expect(ev.map((e) => e.event)).toEqual(['status', 'done']);   // no delta: the rescue reply is not streamed
  expect(ev[0].data).toEqual({ phase: 'accepted' });
  expect(ev[1].data.status).toBe(200);
  expect(ev[1].data.body.rescue).toMatchObject({ rescuing: true });
  expect(ev[1].data.body).not.toHaveProperty('superseded_draft');
});

test('a rescue turn past its round cap (no classifier) gets `accepted`, then `done`', async () => {
  model();
  const r = await turn({ socratic: true, rescue_active: true, rescue_rounds: MAX_RESCUE_ROUNDS });
  expect(mockOrder).toEqual(['status:accepted', 'model:chat']);
  expect(parseSse(r.text).map((e) => e.event)).toEqual(['status', 'done']);
});

test('not streamed: plain JSON, no event, the provider gets no onStart', async () => {
  model();
  const r = await turn({ stream: false });
  expect(r.headers['content-type']).toMatch(/application\/json/);
  expect(r.body.content).toBe(GOOD);
  expect(mockOrder).toEqual(['model:chat']);
});

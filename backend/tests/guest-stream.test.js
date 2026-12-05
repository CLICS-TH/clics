// STREAMED guest turn — POST /guest/message with `stream: true` while the `chat_streaming` setting is on
// (#562). rimpl's pieces reach the guest as server-sent events (src/lib/sse.js), whitelisted as in
// routes/ples.js; the final body, the prompt count included, is the stream's `done` event.
//
// Pinned: the setting gates it (off, or no `stream`: plain JSON as before); `status thinking` comes before the
// first piece; prompts_remaining / session_ended arrive in the final event only; a refusal before the stream
// opens keeps its HTTP status; a rimpl failure after a piece arrives as `done` with the 502 body; and the only
// database touch is the read of the setting itself (a guest turn stores nothing).
jest.mock('../src/lib/supabase', () => require('./helpers/supabase-mock').makeSupabaseMock());
const mockRimplChat = jest.fn();
jest.mock('../src/services/rimpl-client', () => ({ rimplChat: (...a) => mockRimplChat(...a) }));

const express = require('express');
const request = require('supertest');
const { __mock: m } = require('../src/lib/supabase');
const { clearSettingsCache } = require('../src/lib/settings');
const { _resetGuestBudget } = require('../src/lib/guest');

const app = express();
app.use(express.json());
app.use('/guest', require('../src/routes/guest'));

const REPLY = { content: 'Start with an ECG (ESC, 2023).', refs: [{ source: 'ESC' }], socratic_question: null, token_count: 9,
  provider: 'local', model: 'deepseek', prompt_version: 'chat-prompt-1' };
// A rimplChat double that emits events through onEvent (when streaming) and then resolves/rejects.
const streams = (events, result) => async ({ onEvent }) => {
  for (const [n, d] of events) onEvent?.(n, d);
  if (result instanceof Error) throw result;
  return result;
};
const ACCEPTED = ['status', { phase: 'accepted' }];
function parseSse(text) {
  return text.split('\n\n').filter(Boolean).map((b) => ({
    event: /^event: (.+)$/m.exec(b)?.[1],
    data: JSON.parse(/^data: (.+)$/m.exec(b)?.[1] ?? 'null'),
  }));
}
const writes = () => m.state.queries.filter((q) => q.op !== 'select');
const reads = () => m.state.queries.filter((q) => q.op === 'select').map((q) => q.table);

let streamingSetting;
beforeEach(() => {
  m.reset();
  mockRimplChat.mockReset();
  clearSettingsCache();
  _resetGuestBudget();
  streamingSetting = 1;
  m.state.resolve = (table, _kind, ctx) => (table === 'app_settings' && ctx?.id?.('key') === 'chat_streaming' ? { value: streamingSetting } : undefined);
});
async function startToken() {
  const r = await request(app).post('/guest/start');
  return r.body.token;
}
const send = (token, extra = {}) => request(app).post('/guest/message').set('Authorization', `Bearer ${token}`)
  .send({ message: 'chest pain at rest?', language: 'en', stream: true, ...extra });

describe('streamed guest turn (routes/guest.js + lib/sse.js)', () => {
  test('status thinking, then the pieces, then done with the count; nothing stored', async () => {
    mockRimplChat.mockImplementation(streams([ACCEPTED, ['delta', { text: 'Start with ' }], ['delta', { text: 'an ECG (ESC, 2023).' }]], REPLY));
    const token = await startToken();
    const r = await send(token);
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toMatch(/text\/event-stream/);
    const ev = parseSse(r.text);
    expect(ev.map((e) => e.event)).toEqual(['status', 'delta', 'delta', 'done']);
    expect(ev[0].data).toEqual({ phase: 'thinking' });
    expect(ev.slice(1, 3).map((e) => e.data.text).join('')).toBe(REPLY.content);
    for (const e of ev.slice(0, -1)) expect(e.data).not.toHaveProperty('prompts_remaining');
    const done = ev.at(-1).data;
    expect(done.status).toBe(200);
    expect(done.body).toEqual({ content: REPLY.content, refs: REPLY.refs, socratic_question: null, token_count: 9,
      prompts_used: 1, prompts_remaining: 1, session_ended: false });
    expect(mockRimplChat.mock.calls[0][0]).toMatchObject({ stream: true });
    // The second (last) prompt ends the session, in the final event.
    mockRimplChat.mockImplementation(streams([ACCEPTED, ['delta', { text: 'a' }], ['delta', { text: 'b' }]], { ...REPLY, content: 'ab' }));
    const last = parseSse((await send(token)).text).at(-1).data.body;
    expect(last).toMatchObject({ content: 'ab', prompts_used: 2, prompts_remaining: 0, session_ended: true });
    // A guest turn writes nothing: the setting read is its only database touch.
    expect(writes()).toEqual([]);
    expect(new Set(reads())).toEqual(new Set(['app_settings']));
  });

  test('only status thinking, delta and replace reach the guest, each with its known fields', async () => {
    mockRimplChat.mockImplementation(streams([
      ['status', { phase: 'routing', provider: 'local' }], ['delta', { text: 'draft', model: 'x' }], ['replace', { reason: 'citation', draft: 'draft' }],
      ['delta', { text: 'fixed' }], ['delta', { text: 42 }], ['usage', { input_tokens: 5 }],
    ], { ...REPLY, content: 'fixed' }));
    const ev = parseSse((await send(await startToken())).text);
    expect(ev.map((e) => [e.event, e.data])).toEqual([
      ['status', { phase: 'thinking' }], ['delta', { text: 'draft' }], ['replace', { reason: 'citation' }], ['delta', { text: 'fixed' }],
      ['done', expect.objectContaining({ status: 200 })],
    ]);
    for (const k of ['provider', 'model', 'prompt_version']) expect(ev.at(-1).data.body).not.toHaveProperty(k);
  });

  test('setting OFF: a stream request is answered in plain JSON, as before, and rimpl is not asked to stream', async () => {
    streamingSetting = 0;
    mockRimplChat.mockImplementation(streams([], REPLY));
    const r = await send(await startToken());
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toMatch(/application\/json/);
    expect(r.body).toMatchObject({ content: REPLY.content, prompts_remaining: 1, session_ended: false });
    expect(mockRimplChat.mock.calls[0][0]).toEqual({ ple_id: expect.any(String), history: [], message: 'chest pain at rest?', language: 'en' });
  });

  test('no `stream` in the request: plain JSON with the setting on, and the setting is never read', async () => {
    mockRimplChat.mockImplementation(streams([], REPLY));
    const r = await send(await startToken(), { stream: undefined });
    expect(r.headers['content-type']).toMatch(/application\/json/);
    expect(r.body.content).toBe(REPLY.content);
    expect(mockRimplChat.mock.calls[0][0].stream).toBeUndefined();
    expect(m.state.queries).toEqual([]);
  });

  test('a refusal before the stream opens keeps its HTTP status', async () => {
    mockRimplChat.mockImplementation(streams([ACCEPTED], REPLY));
    const token = await startToken();
    await send(token);
    await send(token);
    const third = await send(token);
    expect(third.status).toBe(403);
    expect(third.headers['content-type']).toMatch(/application\/json/);
    expect(third.body.reason).toBe('ended');
    // rimpl refusing before its first event: the 502 stays an HTTP 502.
    mockRimplChat.mockImplementation(streams([], Object.assign(new Error('boom'), { status: 503 })));
    const early = await send(await startToken());
    expect(early.status).toBe(502);
    expect(early.headers['content-type']).toMatch(/application\/json/);
    expect(early.body.error).toMatch(/^RIMPL unavailable: /);
  });

  test('rimpl failing after a piece: done carries the 502 body, and the prompt stays counted', async () => {
    mockRimplChat.mockImplementation(streams([ACCEPTED, ['delta', { text: 'half a rep' }]], new Error('stream ended without done')));
    const token = await startToken();
    const r = await send(token);
    expect(r.status).toBe(200);
    const ev = parseSse(r.text);
    expect(ev.map((e) => e.event)).toEqual(['status', 'delta', 'done']);
    expect(ev.at(-1).data).toEqual({ status: 502, body: { error: 'RIMPL unavailable: stream ended without done' } });
    mockRimplChat.mockImplementation(streams([ACCEPTED], REPLY));
    const next = parseSse((await send(token)).text).at(-1).data.body;
    expect(next).toMatchObject({ prompts_used: 2, session_ended: true });
  });
});

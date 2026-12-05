// THE CORRECTIVE RETRY STREAMS TOO (#562). Pinned here:
//   * the retry's own words go out as `delta`s after the `replace`, through the same onDelta path as the first
//     call (the marker-only evidence call excepted: only one line of it is used, so it is never streamed);
//   * when a turn ends, the text on the caller's screen (every delta since the last replace) equals the
//     `done` body's `content`, whatever the retry did: adopted, failed before or after its first word, or
//     put right by the marker placement;
//   * RECORD EQUALITY: for the same model outputs, the `done` body and the non-streamed JSON body are the
//     ones master's chat.js (bd7f1fbe) produced, field for field. The backend stores exactly these fields
//     (the turn, superseded_draft, billing and provenance), so equal bodies mean equal stored rows.
//
// Goldens: tests/fixtures/chat-retry-goldens.json, recorded against master's chat.js with
//   RECORD_CHAT_GOLDENS=1 npx jest tests/chat-stream-retry.test.js -t 'record equality'
//
// HERMETIC: callAI is mocked at the seam; RAG and Supabase are stubbed.
jest.mock('../src/services/ai', () => ({ callAI: jest.fn() }));
jest.mock('../src/services/rag', () => ({ ragLookup: jest.fn().mockResolvedValue([]) }));
jest.mock('../src/lib/supabase', () => ({
  supabase: { from: jest.fn(() => ({})), rpc: jest.fn().mockResolvedValue({ data: [], error: null }) },
}));

const fs = require('fs');
const path = require('path');
const request = require('supertest');
const app = require('../src/index');
const { callAI } = require('../src/services/ai');
const P = require('../src/lib/prompts');
const { QueueFullError } = require('../src/services/providers/runtime');
const { parseSse, screenOf } = require('./helpers/sse-events');

const GOLDENS = path.join(__dirname, 'fixtures', 'chat-retry-goldens.json');
const RECORD = process.env.RECORD_CHAT_GOLDENS === '1';

const MARK = P.evidenceLineFor('moderate');
const EN = 'Amoxicillin 1 g three times daily for 5 days is first line for low-severity CAP (BTS, 2019).';
const EN_NO_CITE = 'Amoxicillin 1 g three times daily for 5 days is first line for low-severity CAP.';
const EN_S = `${EN}\n\n${MARK}`;
const Q = '❓ How would a penicillin allergy change your choice?';
const TH = 'ผู้ป่วยปอดอักเสบชุมชนความรุนแรงต่ำควรได้รับ amoxicillin หนึ่งกรัมวันละสามครั้งเป็นเวลาห้าวัน (BTS, 2019)';
const TH_MSG = 'ผู้ป่วยปอดอักเสบชุมชนแบบผู้ป่วยนอก ควรเริ่มยาปฏิชีวนะตัวไหนก่อนครับ';
const THAI_TURN = { language: 'th', message: TH_MSG };

// Three pieces, as a provider streams a reply.
const split = (t) => {
  const n = Math.ceil(t.length / 3);
  return [t.slice(0, n), t.slice(n, 2 * n), t.slice(2 * n)].filter(Boolean);
};
const queueFull = () => new QueueFullError({ provider: 'local', lane: 'interactive', maxQueue: 4, retryAfterMs: 30000 });
const cutOff = () => Object.assign(new Error('local AI stream: the reply ended before the server finished it'), { status: 502, code: 'stream_incomplete' });

// A fake provider call: streams `pieces` through onDelta (when the route passes one), then fails with
// `fail()` or resolves with the pieces joined and the fixed token counts.
const step = ({ pieces = [], i = 10, o = 10, fail }) => async ({ onDelta }) => {
  for (const p of pieces) onDelta?.(p);
  if (fail) throw fail();
  return { text: pieces.join(''), tokenCount: i + o, inputTokens: i, outputTokens: o, provider: 'local', model: 'm' };
};
const script = (steps) => { callAI.mockReset(); for (const s of steps) callAI.mockImplementationOnce(step(s)); };

const turn = (body = {}) => request(app).post('/chat')
  .send({ ple_id: 'x', history: [], message: 'First-line for CAP?', language: 'en', ...body });
const streamedTurn = async (body = {}) => {
  const res = await turn({ stream: true, ...body });
  const events = parseSse(res.text);
  return { events, names: events.map((e) => e.event), done: events.at(-1).data };
};

let warn;
beforeEach(() => { callAI.mockReset(); warn = jest.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => warn.mockRestore());

describe('the retry streams, and the screen ends equal to the stored reply', () => {
  test('citation retry: replace, then the retry in pieces; onDelta passed to the retry', async () => {
    script([{ pieces: [EN_NO_CITE] }, { pieces: split(EN) }]);
    const { events, names, done } = await streamedTurn();
    expect(names).toEqual(['delta', 'replace', 'delta', 'delta', 'delta', 'done']);
    expect(events[1].data).toEqual({ reason: 'citation' });
    expect(typeof callAI.mock.calls[1][0].onDelta).toBe('function');
    expect(done.body).toMatchObject({ content: EN, superseded_draft: EN_NO_CITE, superseded_reason: 'citation' });
    expect(screenOf(events)).toBe(done.body.content);
  });

  test('language retry takes the same streamed path', async () => {
    script([{ pieces: [EN] }, { pieces: split(TH) }]);
    const { events, names, done } = await streamedTurn(THAI_TURN);
    expect(names).toEqual(['delta', 'replace', 'delta', 'delta', 'delta', 'done']);
    expect(events[1].data).toEqual({ reason: 'language' });
    expect(typeof callAI.mock.calls[1][0].onDelta).toBe('function');
    expect(done.body).toMatchObject({ content: TH, language_retry: true, superseded_draft: EN, superseded_reason: 'language' });
    expect(screenOf(events)).toBe(done.body.content);
  });

  test('examiner retry (❓ missing) takes the same streamed path', async () => {
    script([{ pieces: [EN] }, { pieces: split(`${EN}\n${Q}`) }]);
    const { events, names, done } = await streamedTurn({ socratic: true });
    expect(names).toEqual(['delta', 'replace', 'delta', 'delta', 'delta', 'done']);
    expect(events[1].data).toEqual({ reason: 'citation' });
    expect(typeof callAI.mock.calls[1][0].onDelta).toBe('function');
    expect(done.body).toMatchObject({ content: `${EN}\n${Q}`, socratic_question: Q.replace(/^❓\s*/, ''), superseded_draft: EN });
    expect(screenOf(events)).toBe(done.body.content);
  });

  test('evidence-only, natural: the marker call is not streamed; the line arrives as a plain suffix delta', async () => {
    script([{ pieces: [EN] }, { pieces: ['Evidence: moderate'] }]);
    const { events, names, done } = await streamedTurn({ evidence_marker: true });
    expect(callAI.mock.calls[1][0].onDelta).toBeUndefined();
    expect(names).toEqual(['delta', 'delta', 'done']);
    expect(events[1].data.text).toBe(`\n\n${MARK}`);
    expect(done.body).toMatchObject({ content: EN_S, evidence_retry: true, superseded_draft: null });
    expect(screenOf(events)).toBe(done.body.content);
  });

  test('evidence-only, examiner: the marker call is not streamed; replace with the whole spliced reply', async () => {
    const first = `${EN}\n${Q}`;
    script([{ pieces: [first] }, { pieces: ['Evidence: moderate'] }]);
    const { events, names, done } = await streamedTurn({ evidence_marker: true, socratic: true });
    expect(callAI.mock.calls[1][0].onDelta).toBeUndefined();
    expect(names).toEqual(['delta', 'replace', 'delta', 'done']);
    expect(events[1].data).toEqual({ reason: 'evidence' });
    expect(events[2].data.text).toBe(`${EN}\n\n${MARK}\n${Q}`);
    expect(done.body).toMatchObject({ superseded_draft: first, superseded_reason: 'evidence' });
    expect(screenOf(events)).toBe(done.body.content);
  });

  test('an optional retry that streams then fails: replace, and the kept first reply goes out again', async () => {
    script([{ pieces: [EN] }, { pieces: ['ผู้ป่วย', 'ปอดอักเสบ'], fail: cutOff }]);
    const { events, names, done } = await streamedTurn(THAI_TURN);
    expect(names).toEqual(['delta', 'replace', 'delta', 'delta', 'replace', 'delta', 'done']);
    expect(events[4].data).toEqual({ reason: 'language' });
    expect(events[5].data.text).toBe(EN);
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ content: EN, language_retry: false, superseded_draft: null, superseded_reason: null });
    expect(screenOf(events)).toBe(EN);
  });

  test('an optional retry that fails before any text: the kept first reply is re-sent as a delta before done', async () => {
    script([{ pieces: [EN] }, { fail: queueFull }]);
    const { events, names, done } = await streamedTurn(THAI_TURN);
    expect(names).toEqual(['delta', 'replace', 'delta', 'done']);
    expect(events[2].data.text).toBe(EN);
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ content: EN, superseded_draft: null });
    expect(screenOf(events)).toBe(EN);
  });

  test('an adopted retry whose marker placement moved a line: replace with the placed text', async () => {
    script([{ pieces: [EN_NO_CITE] }, { pieces: split(`${MARK}\n${EN}`) }]);
    const { events, names, done } = await streamedTurn({ evidence_marker: true });
    expect(names).toEqual(['delta', 'replace', 'delta', 'delta', 'delta', 'replace', 'delta', 'done']);
    expect(events[5].data).toEqual({ reason: 'evidence' });
    expect(events[6].data.text).toBe(EN_S);
    expect(done.body).toMatchObject({ content: EN_S, superseded_draft: EN_NO_CITE, superseded_reason: 'citation' });
    expect(screenOf(events)).toBe(done.body.content);
  });

  test('a mandatory citation retry that fails mid-stream still fails the turn closed', async () => {
    const err = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      script([{ pieces: [EN_NO_CITE] }, { pieces: ['Amoxicillin ', '1 g'], fail: cutOff }]);
      const { names, done } = await streamedTurn();
      expect(names).toEqual(['delta', 'replace', 'delta', 'delta', 'done']);
      expect(done.status).toBe(500);
      expect(done.body).not.toHaveProperty('content');
      expect(done.body.error).toMatch(/temporarily unavailable/);
    } finally { err.mockRestore(); }
  });
});

// RECORD EQUALITY: one fixed fake provider per scenario (fixed texts, fixed token counts).
const SCENARIOS = {
  'no retry': { body: {}, steps: [{ pieces: split(EN), i: 100, o: 40 }] },
  'citation retry': { body: {}, steps: [{ pieces: split(EN_NO_CITE), i: 100, o: 40 }, { pieces: split(EN), i: 160, o: 30 }] },
  'language retry': { body: THAI_TURN, steps: [{ pieces: split(EN), i: 120, o: 50 }, { pieces: split(TH), i: 200, o: 60 }] },
  'examiner retry': { body: { socratic: true }, steps: [{ pieces: split(EN), i: 110, o: 45 }, { pieces: split(`${EN}\n${Q}`), i: 170, o: 55 }] },
  'evidence-only natural': { body: { evidence_marker: true }, steps: [{ pieces: split(EN), i: 100, o: 40 }, { pieces: ['Evidence: moderate'], i: 160, o: 9 }] },
  'evidence-only examiner': { body: { evidence_marker: true, socratic: true }, steps: [{ pieces: split(`${EN}\n${Q}`), i: 105, o: 48 }, { pieces: ['Evidence: moderate'], i: 165, o: 8 }] },
  'placement only': { body: { evidence_marker: true }, steps: [{ pieces: split(`${MARK}\n${EN}`), i: 100, o: 50 }] },
  'failed optional retry, before any text': { body: THAI_TURN, steps: [{ pieces: split(EN), i: 120, o: 50 }, { fail: queueFull }] },
  'failed optional retry, mid-stream': { body: THAI_TURN, steps: [{ pieces: split(EN), i: 120, o: 50 }, { pieces: ['ผู้ป่วย', 'ปอดอักเสบ'], fail: cutOff }] },
  'failed optional retry + placement': { body: { ...THAI_TURN, evidence_marker: true }, steps: [{ pieces: split(`${MARK}\n${EN}`), i: 120, o: 50 }, { fail: queueFull }] },
  'adopted retry + placement': { body: { evidence_marker: true }, steps: [{ pieces: split(EN_NO_CITE), i: 100, o: 40 }, { pieces: split(`${MARK}\n${EN}`), i: 160, o: 52 }] },
};

describe('record equality with master (bd7f1fbe) for the same model outputs', () => {
  const goldens = RECORD ? {} : JSON.parse(fs.readFileSync(GOLDENS, 'utf8'));
  afterAll(() => { if (RECORD) fs.writeFileSync(GOLDENS, `${JSON.stringify(goldens, null, 2)}\n`); });

  test.each(Object.keys(SCENARIOS))('%s', async (name) => {
    const { body, steps } = SCENARIOS[name];
    script(steps);
    const { events, done } = await streamedTurn(body);
    script(steps);
    const plain = await turn(body);
    const got = { stream: { status: done.status, body: done.body }, json: { status: plain.status, body: plain.body } };
    if (RECORD) { goldens[name] = got; return; }
    expect(got).toEqual(goldens[name]);
    expect(screenOf(events)).toBe(done.body.content);
  });
});

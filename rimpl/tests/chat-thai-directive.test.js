// THAI REPLY DIRECTIVE — a turn the physician wrote substantially in Thai (the language guard's own test:
// language 'th' AND isThaiMessage(message)) closes its last user message with lib/prompts.js
// THAI_REPLY_DIRECTIVE, after the RAG guidelines block, so the last thing the model reads before answering
// asks for Thai. Every other turn (English, a 'th'-flagged English message, a booth turn) gets no Thai line. On a
// non-rescue turn the mode's CITATION_DIRECTIVE line comes just before it (chat-citation-directive.test.js covers
// that line). The directive goes only to the model: never into the response, and never into history, which the
// backend replays from what rimpl returned.
//
// HERMETIC: callAI is mocked at the seam (services/ai), RAG and Supabase are stubbed.
jest.mock('../src/services/ai', () => ({ callAI: jest.fn() }));
jest.mock('../src/services/rag', () => ({ ragLookup: jest.fn().mockResolvedValue([]) }));
jest.mock('../src/lib/supabase', () => ({
  supabase: { from: jest.fn(() => ({})), rpc: jest.fn().mockResolvedValue({ data: [], error: null }) },
}));

const request = require('supertest');
const app = require('../src/index');
const { callAI } = require('../src/services/ai');
const { ragLookup } = require('../src/services/rag');
const { THAI_REPLY_DIRECTIVE, CITATION_DIRECTIVE } = require('../src/lib/prompts');
const { MAX_RESCUE_ROUNDS } = require('../src/services/rescue');
const { parseSse } = require('./helpers/sse-events');

const TH_MSG = 'ผู้ป่วยปอดอักเสบชุมชนแบบผู้ป่วยนอก ควรเริ่มยาปฏิชีวนะตัวไหนก่อนครับ';
const TH_REPLY = 'ผู้ป่วยปอดอักเสบชุมชนความรุนแรงต่ำควรได้รับ amoxicillin หนึ่งกรัมวันละสามครั้งเป็นเวลาห้าวัน (BTS, 2019)';
const EN_REPLY = 'Amoxicillin 1 g three times daily for 5 days is first line for low-severity CAP (BTS, 2019).';
const DOCS = [{ source: 'BTS 2019', content: 'Amoxicillin is first line for low-severity community-acquired pneumonia.' }];
const GUIDELINES = `\n\nRelevant guidelines:\n[BTS 2019] ${DOCS[0].content}`;
const CC_PREFIX = 'ข้อมูลผู้ป่วยเบื้องต้น / Case (chief complaint): ';
// What closes a non-rescue natural Thai turn: the citation line, then the Thai line, last.
const TH_CLOSE = `\n\n${CITATION_DIRECTIVE.natural}\n${THAI_REPLY_DIRECTIVE}`;

const reply = (text) => ({ text, tokenCount: 20, inputTokens: 10, outputTokens: 10, provider: 'local', model: 'm' });
const send = (body) => request(app).post('/chat').send({ ple_id: 'x', history: [], ...body });
const chatCalls = () => callAI.mock.calls.map(([a]) => a).filter((a) => a.purpose === 'chat');
const lastUser = (call) => call.messages.at(-1);
const allSent = (call) => call.messages.map((m) => m.content).join('\n');

let warn;
beforeEach(() => {
  callAI.mockReset();
  ragLookup.mockReset().mockResolvedValue([]);
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => warn.mockRestore());

describe('the directive text', () => {
  test('is short, bilingual, one line, with no conversation content', () => {
    expect(THAI_REPLY_DIRECTIVE).toMatch(/ภาษาไทย/);
    expect(THAI_REPLY_DIRECTIVE).toMatch(/Reply in Thai/);
    expect(THAI_REPLY_DIRECTIVE.length).toBeLessThan(200);
    expect(THAI_REPLY_DIRECTIVE).not.toMatch(/\n/);
  });
});

describe('(a) a Thai turn closes on the directive', () => {
  test('no RAG docs: the last user message is the message, a blank line, the citation line, then the directive', async () => {
    callAI.mockResolvedValueOnce(reply(TH_REPLY));
    const res = await send({ language: 'th', message: TH_MSG });
    expect(res.status).toBe(200);
    expect(chatCalls()).toHaveLength(1);
    expect(lastUser(chatCalls()[0])).toEqual({ role: 'user', content: `${TH_MSG}${TH_CLOSE}` });
  });

  test('with RAG docs and a chief complaint: the directive comes AFTER the guidelines block, at the very end', async () => {
    ragLookup.mockResolvedValue(DOCS);
    callAI.mockResolvedValueOnce(reply(TH_REPLY));
    await send({ language: 'th', message: TH_MSG, chief_complaint: 'ไข้ ไอ สามวัน' });
    const content = lastUser(chatCalls()[0]).content;
    expect(content).toBe(`${CC_PREFIX}ไข้ ไอ สามวัน\n\n${TH_MSG}${GUIDELINES}${TH_CLOSE}`);
    expect(content.endsWith(THAI_REPLY_DIRECTIVE)).toBe(true);
    expect(content.indexOf(THAI_REPLY_DIRECTIVE)).toBeGreaterThan(content.indexOf('Relevant guidelines:'));
  });

  test('RAG embeds the de-identified message alone, never the directive', async () => {
    callAI.mockResolvedValueOnce(reply(TH_REPLY));
    await send({ language: 'th', message: TH_MSG });
    expect(ragLookup).toHaveBeenCalledWith(TH_MSG);
  });

  test('the corrective retry replays the same conversation: the directive appears once, in the physician turn', async () => {
    callAI.mockResolvedValueOnce(reply(EN_REPLY)).mockResolvedValueOnce(reply(TH_REPLY));
    const res = await send({ language: 'th', message: TH_MSG });
    expect(res.body.language_retry).toBe(true);
    const retry = chatCalls()[1];
    expect(retry.messages.at(-3).content).toBe(`${TH_MSG}${TH_CLOSE}`);
    expect(allSent(retry).split(THAI_REPLY_DIRECTIVE)).toHaveLength(2);
  });

  test('a rescue turn gets it too (its prompt also says: the language the physician wrote in)', async () => {
    callAI.mockResolvedValueOnce(reply('คุณคิดว่าเชื้อก่อโรคที่พบบ่อยที่สุดในผู้ป่วยรายนี้คืออะไร\n❓ ทำไม'));
    await send({ language: 'th', message: TH_MSG, rescue_active: true, rescue_rounds: MAX_RESCUE_ROUNDS });
    expect(lastUser(chatCalls()[0]).content.endsWith(`\n\n${THAI_REPLY_DIRECTIVE}`)).toBe(true);
  });

  test('an examiner (❓) turn gets it, and the ❓ check still retries a reply that dropped its question', async () => {
    const withQuestion = `${TH_REPLY}\n❓ ถ้าผู้ป่วยแพ้เพนิซิลลิน จะเลือกยาตัวไหนแทน`;
    callAI.mockResolvedValueOnce(reply(TH_REPLY)).mockResolvedValueOnce(reply(withQuestion));
    const res = await send({ language: 'th', message: TH_MSG, socratic: true });
    expect(res.status).toBe(200);
    const [first, retry] = chatCalls();
    expect(first.systemPrompt).toMatch(/Socratic clinical examiner/);
    expect(lastUser(first).content).toBe(`${TH_MSG}\n\n${CITATION_DIRECTIVE.examiner}\n${THAI_REPLY_DIRECTIVE}`);
    expect(retry).toBeDefined();
    expect(res.body.content).toBe(withQuestion);
    expect(res.body.socratic_question).toMatch(/แพ้เพนิซิลลิน/);
  });

  test('an examiner turn whose first reply is Thai and asks its ❓ is answered in one call', async () => {
    callAI.mockResolvedValueOnce(reply(`${TH_REPLY}\n❓ ถ้าผู้ป่วยแพ้เพนิซิลลิน จะเลือกยาตัวไหนแทน`));
    const res = await send({ language: 'th', message: TH_MSG, socratic: true });
    expect(res.status).toBe(200);
    expect(chatCalls()).toHaveLength(1);
    expect(res.body.language_retry).toBe(false);
  });
});

describe('(b) every other turn gets no Thai line (only the citation line every non-rescue turn gets)', () => {
  test('an English turn', async () => {
    ragLookup.mockResolvedValue(DOCS);
    callAI.mockResolvedValueOnce(reply(EN_REPLY));
    await send({ language: 'en', message: 'First-line for CAP?' });
    expect(lastUser(chatCalls()[0])).toEqual({ role: 'user', content: `First-line for CAP?${GUIDELINES}\n\n${CITATION_DIRECTIVE.natural}` });
  });

  test("language 'th' with a message that is not substantially Thai (one polite particle)", async () => {
    callAI.mockResolvedValueOnce(reply(EN_REPLY));
    const message = 'What is first-line for CAP? ครับ';
    await send({ language: 'th', message });
    expect(lastUser(chatCalls()[0])).toEqual({ role: 'user', content: `${message}\n\n${CITATION_DIRECTIVE.natural}` });
  });

  test("a Thai message flagged language 'en' (the post-check does not police it either)", async () => {
    callAI.mockResolvedValueOnce(reply(TH_REPLY));
    await send({ language: 'en', message: TH_MSG });
    expect(lastUser(chatCalls()[0])).toEqual({ role: 'user', content: `${TH_MSG}\n\n${CITATION_DIRECTIVE.natural}` });
  });

  test('a booth turn in Thai (booth prompts carry their own language rules)', async () => {
    callAI.mockResolvedValueOnce(reply(JSON.stringify({ strength: 'ดี', weigh: 'ดี', safety: '' })));
    await send({ language: 'th', message: TH_MSG, booth_mode: true });
    const sent = callAI.mock.calls.map(([a]) => allSent(a)).join('\n');
    expect(callAI).toHaveBeenCalled();
    expect(sent).not.toContain(THAI_REPLY_DIRECTIVE);
  });
});

describe('(c) the directive never leaves rimpl in a response, and never enters history', () => {
  test('JSON body of a Thai turn, a Thai turn with a language retry, and a streamed Thai turn', async () => {
    callAI.mockResolvedValueOnce(reply(TH_REPLY));
    const plain = await send({ language: 'th', message: TH_MSG });
    expect(JSON.stringify(plain.body)).not.toContain(THAI_REPLY_DIRECTIVE);

    callAI.mockResolvedValueOnce(reply(EN_REPLY)).mockResolvedValueOnce(reply(TH_REPLY));
    const retried = await send({ language: 'th', message: TH_MSG });
    expect(retried.body.language_retry).toBe(true);
    expect(JSON.stringify(retried.body)).not.toContain(THAI_REPLY_DIRECTIVE);

    callAI.mockImplementationOnce(async ({ onDelta }) => { onDelta?.(EN_REPLY); return reply(EN_REPLY); })
      .mockImplementationOnce(async ({ onDelta }) => { onDelta?.(TH_REPLY); return reply(TH_REPLY); });
    const streamed = await send({ language: 'th', message: TH_MSG, stream: true });
    expect(streamed.text).not.toContain(THAI_REPLY_DIRECTIVE);
    const done = parseSse(streamed.text).find((e) => e.event === 'done');
    expect(done.data.body.superseded_reason).toBe('language');
    expect(done.data.body.superseded_draft).toBe(EN_REPLY);
  });

  test('a later turn replays history without it: only the current physician turn carries the directive', async () => {
    callAI.mockResolvedValueOnce(reply(TH_REPLY));
    const history = [{ role: 'physician', content: TH_MSG }, { role: 'assistant', content: TH_REPLY }];
    await send({ language: 'th', message: 'ถ้าผู้ป่วยแพ้เพนิซิลลินจะเปลี่ยนเป็นยาอะไรครับ', history });
    const msgs = chatCalls()[0].messages;
    expect(msgs.slice(0, 2)).toEqual([{ role: 'user', content: TH_MSG }, { role: 'assistant', content: TH_REPLY }]);
    expect(allSent(chatCalls()[0]).split(THAI_REPLY_DIRECTIVE)).toHaveLength(2);
    expect(msgs.at(-1).content.endsWith(THAI_REPLY_DIRECTIVE)).toBe(true);
  });

  test('the rescue classifier reads the conversation without it', async () => {
    const history = [];
    for (let i = 0; i < 4; i += 1) history.push({ role: 'physician', content: TH_MSG }, { role: 'assistant', content: TH_REPLY });
    callAI.mockImplementation(async (a) => (a.purpose === 'criteria'
      ? reply('{"c4":true,"c5":true,"c6":true,"c7":true,"on_topic":true}')
      : reply(TH_REPLY)));
    await send({ language: 'th', message: TH_MSG, history });
    const criteria = callAI.mock.calls.map(([a]) => a).filter((a) => a.purpose === 'criteria');
    expect(criteria).toHaveLength(1);
    expect(allSent(criteria[0])).not.toContain(THAI_REPLY_DIRECTIVE);
    expect(lastUser(chatCalls()[0]).content.endsWith(THAI_REPLY_DIRECTIVE)).toBe(true);
  });
});

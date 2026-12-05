// CITATION DIRECTIVE (#572) — every non-rescue, non-booth /chat turn closes its last user message with the mode's
// lib/prompts.js CITATION_DIRECTIVE line, after the RAG guidelines block, so the first call already asks for what
// the citation post-check would otherwise retry for: an inline (Source, Year), and in examiner mode the closing ❓.
// On a Thai turn it comes BEFORE THAI_REPLY_DIRECTIVE, which stays the last line. A rescue turn gets no citation
// line (a rescue reply withholds the answer and cites nothing); a booth turn gets neither. The directive goes only
// to the model: never into the response, and never into history, which the backend replays from what rimpl
// returned. The post-check and its single retry stay as the backstop.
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
const { CITATION_DIRECTIVE, THAI_REPLY_DIRECTIVE } = require('../src/lib/prompts');
const { MAX_RESCUE_ROUNDS, RESCUE_AFTER_EXCHANGES } = require('../src/services/rescue');
const { parseSse } = require('./helpers/sse-events');

const EN_MSG = 'What is first-line treatment for low-severity community-acquired pneumonia in an outpatient?';
const TH_MSG = 'ผู้ป่วยปอดอักเสบชุมชนแบบผู้ป่วยนอก ควรเริ่มยาปฏิชีวนะตัวไหนก่อนครับ';
const EN_REPLY = 'Amoxicillin 1 g three times daily for 5 days is first line for low-severity CAP (BTS, 2019).';
const EN_UNCITED = 'Amoxicillin 1 g three times daily for 5 days is first line for low-severity CAP.';
const EN_EXAMINER = `${EN_REPLY}\n❓ What would you choose if the patient were penicillin-allergic?`;
const TH_REPLY = 'ผู้ป่วยปอดอักเสบชุมชนความรุนแรงต่ำควรได้รับ amoxicillin หนึ่งกรัมวันละสามครั้งเป็นเวลาห้าวัน (BTS, 2019)';
const TH_EXAMINER = `${TH_REPLY}\n❓ ถ้าผู้ป่วยแพ้เพนิซิลลิน จะเลือกยาตัวไหนแทน`;
const EN_RESCUE = 'What do you think is the most likely organism in this patient?';
const TH_RESCUE = 'คุณคิดว่าเชื้อก่อโรคที่พบบ่อยที่สุดในผู้ป่วยรายนี้คืออะไร';
const DOCS = [{ source: 'BTS 2019', content: 'Amoxicillin is first line for low-severity community-acquired pneumonia.' }];
const GUIDELINES = `\n\nRelevant guidelines:\n[BTS 2019] ${DOCS[0].content}`;
const CC_PREFIX = 'ข้อมูลผู้ป่วยเบื้องต้น / Case (chief complaint): ';
const ALL_DIRECTIVES = [CITATION_DIRECTIVE.natural, CITATION_DIRECTIVE.examiner, THAI_REPLY_DIRECTIVE];
// The words every citation line starts with: present in neither a reply nor a stored turn.
const CITE_MARK = 'Include at least one inline citation';

const reply = (text) => ({ text, tokenCount: 20, inputTokens: 10, outputTokens: 10, provider: 'local', model: 'm' });
const send = (body) => request(app).post('/chat').send({ ple_id: 'x', history: [], ...body });
const chatCalls = () => callAI.mock.calls.map(([a]) => a).filter((a) => a.purpose === 'chat');
const lastUser = (call) => call.messages.at(-1);
const allSent = (call) => call.messages.map((m) => m.content).join('\n');
const exchanges = (n, msg, ans) => Array.from({ length: n }, () => [{ role: 'physician', content: msg }, { role: 'assistant', content: ans }]).flat();
const criteria = (qualifying) => reply(JSON.stringify({ c4: qualifying, c5: qualifying, c6: qualifying, c7: qualifying, on_topic: true }));

let warn;
beforeEach(() => {
  callAI.mockReset();
  ragLookup.mockReset().mockResolvedValue([]);
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => warn.mockRestore());

describe('the directive text', () => {
  test('one English line per mode, asking for (Source, Year); examiner also asks for the closing ❓ line', () => {
    expect(Object.keys(CITATION_DIRECTIVE).sort()).toEqual(['examiner', 'natural']);
    expect(Object.isFrozen(CITATION_DIRECTIVE)).toBe(true);
    for (const line of Object.values(CITATION_DIRECTIVE)) {
      expect(line).toMatch(/\(Source, Year\)/);
      expect(line.startsWith(CITE_MARK)).toBe(true);
      expect(line).not.toMatch(/\n/);
      expect(line).not.toMatch(/[฀-๿]/);
      expect(line.length).toBeLessThan(200);
    }
    expect(CITATION_DIRECTIVE.natural).not.toMatch(/❓/);
    expect(CITATION_DIRECTIVE.examiner).toMatch(/❓/);
  });
});

describe('(a) a non-rescue turn closes on its mode\'s citation line', () => {
  test('natural, English, no RAG docs: the message, a blank line, then the natural line', async () => {
    callAI.mockResolvedValueOnce(reply(EN_REPLY));
    const res = await send({ language: 'en', message: EN_MSG });
    expect(res.status).toBe(200);
    expect(chatCalls()).toHaveLength(1);
    expect(lastUser(chatCalls()[0])).toEqual({ role: 'user', content: `${EN_MSG}\n\n${CITATION_DIRECTIVE.natural}` });
  });

  test('natural, with RAG docs and a chief complaint: the line comes AFTER the guidelines block, at the very end', async () => {
    ragLookup.mockResolvedValue(DOCS);
    callAI.mockResolvedValueOnce(reply(EN_REPLY));
    await send({ language: 'en', message: EN_MSG, chief_complaint: 'fever and cough for three days' });
    const content = lastUser(chatCalls()[0]).content;
    expect(content).toBe(`${CC_PREFIX}fever and cough for three days\n\n${EN_MSG}${GUIDELINES}\n\n${CITATION_DIRECTIVE.natural}`);
    expect(content.indexOf(CITE_MARK)).toBeGreaterThan(content.indexOf('Relevant guidelines:'));
  });

  test('examiner, English: the examiner line (the ❓ ask included), answered in one call', async () => {
    callAI.mockResolvedValueOnce(reply(EN_EXAMINER));
    const res = await send({ language: 'en', message: EN_MSG, socratic: true });
    expect(res.status).toBe(200);
    expect(chatCalls()).toHaveLength(1);
    expect(chatCalls()[0].systemPrompt).toMatch(/Socratic clinical examiner/);
    expect(lastUser(chatCalls()[0])).toEqual({ role: 'user', content: `${EN_MSG}\n\n${CITATION_DIRECTIVE.examiner}` });
  });

  test('Thai natural: the citation line, then the Thai line, last', async () => {
    callAI.mockResolvedValueOnce(reply(TH_REPLY));
    await send({ language: 'th', message: TH_MSG });
    expect(lastUser(chatCalls()[0]).content).toBe(`${TH_MSG}\n\n${CITATION_DIRECTIVE.natural}\n${THAI_REPLY_DIRECTIVE}`);
  });

  test('Thai examiner, with RAG docs: the guidelines, the examiner line, then the Thai line, last', async () => {
    ragLookup.mockResolvedValue(DOCS);
    callAI.mockResolvedValueOnce(reply(TH_EXAMINER));
    await send({ language: 'th', message: TH_MSG, socratic: true });
    const content = lastUser(chatCalls()[0]).content;
    expect(content).toBe(`${TH_MSG}${GUIDELINES}\n\n${CITATION_DIRECTIVE.examiner}\n${THAI_REPLY_DIRECTIVE}`);
    expect(content.endsWith(THAI_REPLY_DIRECTIVE)).toBe(true);
  });

  test('a session the classifier assessed and found qualifying is not rescued, so it gets the line', async () => {
    callAI.mockImplementation(async (a) => (a.purpose === 'criteria' ? criteria(true) : reply(EN_REPLY)));
    await send({ language: 'en', message: EN_MSG, history: exchanges(RESCUE_AFTER_EXCHANGES, EN_MSG, EN_REPLY) });
    expect(callAI.mock.calls.filter(([a]) => a.purpose === 'criteria')).toHaveLength(1);
    expect(lastUser(chatCalls()[0]).content).toBe(`${EN_MSG}\n\n${CITATION_DIRECTIVE.natural}`);
  });

  test('RAG embeds the de-identified message alone, never the directive', async () => {
    callAI.mockResolvedValueOnce(reply(EN_REPLY));
    await send({ language: 'en', message: EN_MSG });
    expect(ragLookup).toHaveBeenCalledWith(EN_MSG);
  });
});

describe('(b) a rescue turn cites nothing, so it gets no citation line', () => {
  test('the rescue round cap: an English rescue turn is the message alone', async () => {
    callAI.mockResolvedValueOnce(reply(EN_RESCUE));
    await send({ language: 'en', message: EN_MSG, rescue_active: true, rescue_rounds: MAX_RESCUE_ROUNDS });
    expect(chatCalls()[0].systemPrompt).not.toMatch(/Socratic clinical examiner/);
    expect(lastUser(chatCalls()[0])).toEqual({ role: 'user', content: EN_MSG });
  });

  test('the rescue round cap: a Thai rescue turn keeps the Thai line, and only it', async () => {
    callAI.mockResolvedValueOnce(reply(TH_RESCUE));
    await send({ language: 'th', message: TH_MSG, rescue_active: true, rescue_rounds: MAX_RESCUE_ROUNDS });
    expect(lastUser(chatCalls()[0])).toEqual({ role: 'user', content: `${TH_MSG}\n\n${THAI_REPLY_DIRECTIVE}` });
  });

  test('a rescue the classifier activates on this turn: no citation line, and the classifier never reads one', async () => {
    callAI.mockImplementation(async (a) => (a.purpose === 'criteria' ? criteria(false) : reply(EN_RESCUE)));
    const res = await send({ language: 'en', message: EN_MSG, history: exchanges(RESCUE_AFTER_EXCHANGES, EN_MSG, EN_REPLY) });
    expect(res.status).toBe(200);
    expect(res.body.rescue.activated).toBe(true);
    const [assess] = callAI.mock.calls.map(([a]) => a).filter((a) => a.purpose === 'criteria');
    expect(allSent(assess)).not.toContain(CITE_MARK);
    expect(lastUser(chatCalls()[0])).toEqual({ role: 'user', content: EN_MSG });
    for (const call of chatCalls()) expect(allSent(call)).not.toContain(CITE_MARK);
  });

  test('a Thai rescue the classifier activates keeps the Thai line, and only it', async () => {
    callAI.mockImplementation(async (a) => (a.purpose === 'criteria' ? criteria(false) : reply(TH_RESCUE)));
    await send({ language: 'th', message: TH_MSG, history: exchanges(RESCUE_AFTER_EXCHANGES, TH_MSG, TH_REPLY) });
    expect(lastUser(chatCalls()[0])).toEqual({ role: 'user', content: `${TH_MSG}\n\n${THAI_REPLY_DIRECTIVE}` });
  });
});

describe('(c) a booth turn gets neither directive', () => {
  test('in English and in Thai', async () => {
    for (const [language, message] of [['en', EN_MSG], ['th', TH_MSG]]) {
      callAI.mockReset().mockResolvedValue(reply(JSON.stringify({ strength: 'ok', weigh: 'ok', safety: '' })));
      await send({ language, message, booth_mode: true });
      expect(callAI).toHaveBeenCalled();
      const sent = callAI.mock.calls.map(([a]) => allSent(a)).join('\n');
      for (const d of ALL_DIRECTIVES) expect(sent).not.toContain(d);
    }
  });
});

describe('(d) the directive reaches the model once, and never leaves rimpl', () => {
  test('the citation retry still fires on a reply with no citation, replaying the directive once, in the physician turn', async () => {
    callAI.mockResolvedValueOnce(reply(EN_UNCITED)).mockResolvedValueOnce(reply(EN_REPLY));
    const res = await send({ language: 'en', message: EN_MSG });
    expect(res.status).toBe(200);
    expect(chatCalls()).toHaveLength(2);
    expect(res.body.content).toBe(EN_REPLY);
    const retry = chatCalls()[1];
    expect(retry.messages.at(-3).content).toBe(`${EN_MSG}\n\n${CITATION_DIRECTIVE.natural}`);
    expect(allSent(retry).split(CITATION_DIRECTIVE.natural)).toHaveLength(2);
  });

  test('the ❓ retry still fires on an examiner reply that dropped its question', async () => {
    callAI.mockResolvedValueOnce(reply(EN_REPLY)).mockResolvedValueOnce(reply(EN_EXAMINER));
    const res = await send({ language: 'en', message: EN_MSG, socratic: true });
    expect(chatCalls()).toHaveLength(2);
    expect(res.body.content).toBe(EN_EXAMINER);
    expect(allSent(chatCalls()[1]).split(CITATION_DIRECTIVE.examiner)).toHaveLength(2);
  });

  test('a later turn replays history without it: only the current physician turn carries the line', async () => {
    callAI.mockResolvedValueOnce(reply(EN_REPLY));
    const history = [{ role: 'physician', content: EN_MSG }, { role: 'assistant', content: EN_REPLY }];
    await send({ language: 'en', message: 'And if the patient is penicillin-allergic?', history });
    const msgs = chatCalls()[0].messages;
    expect(msgs.slice(0, 2)).toEqual([{ role: 'user', content: EN_MSG }, { role: 'assistant', content: EN_REPLY }]);
    expect(allSent(chatCalls()[0]).split(CITE_MARK)).toHaveLength(2);
    expect(msgs.at(-1).content.endsWith(CITATION_DIRECTIVE.natural)).toBe(true);
  });

  test('JSON body of a plain turn and a retried turn, and a streamed retried turn', async () => {
    callAI.mockResolvedValueOnce(reply(EN_REPLY));
    const plain = await send({ language: 'en', message: EN_MSG });
    expect(JSON.stringify(plain.body)).not.toContain(CITE_MARK);

    callAI.mockResolvedValueOnce(reply(EN_UNCITED)).mockResolvedValueOnce(reply(EN_REPLY));
    const retried = await send({ language: 'en', message: EN_MSG });
    expect(chatCalls()).toHaveLength(3);   // one for the plain turn, two for this one
    expect(JSON.stringify(retried.body)).not.toContain(CITE_MARK);

    callAI.mockImplementationOnce(async ({ onDelta }) => { onDelta?.(TH_REPLY.replace(' (BTS, 2019)', '')); return reply(TH_REPLY.replace(' (BTS, 2019)', '')); })
      .mockImplementationOnce(async ({ onDelta }) => { onDelta?.(TH_EXAMINER); return reply(TH_EXAMINER); });
    const streamed = await send({ language: 'th', message: TH_MSG, socratic: true, stream: true });
    for (const d of ALL_DIRECTIVES) expect(streamed.text).not.toContain(d);
    expect(streamed.text).not.toContain(CITE_MARK);
    const done = parseSse(streamed.text).find((e) => e.event === 'done');
    expect(done.data.body.content).toBe(TH_EXAMINER);
  });
});

// Guest chat (/guest-chat, signed out). Rows: docs/convention-checklist.md, ids guest-chat/*.
import { json } from '../lib/portal.mjs';
import { assertTextFloor } from '../lib/floors.mjs';
import { assertContrast, langOf } from './portal-shell.mjs';

const settle = (ms = 400) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => { throw new Error(msg); };
const COPY = {
  thinking: { th: 'กำลังคิด…', en: 'Thinking…' },
  left: (n) => ({ th: `เหลือ ${n} คำถาม`, en: n === 1 ? '1 question left' : `${n} questions left` }),
};
// The start answer offers 5 questions and every reply says 1 is left, so the pill shows a count only the
// reply's final body can have given it.
const MAX = 5;
const doneBody = (content) => ({ content, refs: [], socratic_question: null, token_count: 7, prompts_used: 1, prompts_remaining: 1, session_ended: false });

// The stub API for the guest page: POST /guest/start, then each POST /guest/message answered by `reply`.
function guestApi(portal, reply) {
  const posted = [];
  portal.setApi(async (req, res, path) => {
    if (path === '/guest/start' && req.method === 'POST') return json(res, 201, { token: 'guest-conventions', session_id: 'g1', max_prompts: MAX });
    if (path === '/guest/message' && req.method === 'POST') { posted.push(req.body); return reply(req, res); }
    return json(res, 200, {});
  });
  return posted;
}
async function openGuest(portal) {
  const page = await portal.open('/guest-chat', { signedIn: false });
  await page.locator('#sendBtn:not([disabled])').waitFor({ timeout: 5000 });
  return page;
}
async function sendGuest(page, text) {
  await page.fill('#input', text);
  await page.click('#sendBtn');
}
// The thinking line: one, in the page's language, before any content. Found by its words (three dots or an
// ellipsis), not its class, so the row judges what the guest sees.
async function thinkingUp(page, when) {
  const want = COPY.thinking[await langOf(page)];
  const lines = await page.locator('#messages .msg-assistant *').evaluateAll((els) => els
    .filter((e) => e.getClientRects().length && ![...e.children].some((c) => c.getClientRects().length))
    .map((e) => e.innerText.replace(/\s+/g, ' ').trim().replace(/\.\.\.$/, '…')).filter((t) => /^(กำลังคิด|Thinking)/.test(t)));
  if (lines.length !== 1 || lines[0] !== want) fail(`${when}: expected one "${want}" line, found ${JSON.stringify(lines)}`);
}
// The reply as drawn once the turn is over, and the pill.
async function finished(page) {
  await page.locator('#messages .msg-streaming, #messages .typing-dots').first().waitFor({ state: 'detached', timeout: 6000 });
  const reply = await page.locator('#messages .msg-assistant:not(.msg-system) .msg-body').last().innerText({ timeout: 3000 });
  return { reply: reply.replace(/\s+/g, ' ').trim(), pill: (await page.locator('#remaining').innerText()).replace(/\s+/g, ' ').trim() };
}

export default {
  // A guest's reply appears as it is written, after the thinking line; the count comes with the final event (#562).
  'guest-chat/streamed-reply': async ({ portal }) => {
    const PIECES = ['First guest piece. ', 'Second guest piece (ESC, 2023).'];
    const FINAL = PIECES.join('');
    const posted = guestApi(portal, async (req, res) => {
      if (!req.body?.stream) return json(res, 200, doneBody(FINAL));
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      const write = (name, data) => res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
      write('status', { phase: 'thinking' });
      await settle(1500);
      write('delta', { text: PIECES[0] });
      await settle(1500);
      write('delta', { text: PIECES[1] });
      await settle(300);
      write('done', { status: 200, body: doneBody(FINAL) });
      res.end();
    });
    const page = await openGuest(portal);
    const lang = await langOf(page);
    await sendGuest(page, 'Chest pain at rest: what first?');
    await settle(500);
    if (posted[0]?.stream !== true) fail(`the guest turn did not ask to be streamed: ${JSON.stringify(posted[0])}`);
    await thinkingUp(page, 'streamed turn, before any content');
    if ((await page.locator('#messages').innerText()).includes('First guest piece')) fail('streamed turn: content showed before the thinking line was seen');
    await page.locator('#messages').getByText('First guest piece.').first().waitFor({ timeout: 3000 })
      .catch(() => fail('no piece of the streamed reply reached the page while the turn was under way'));
    if ((await page.locator('#messages').innerText()).includes('Second guest piece')) fail('the whole reply was shown at once; expected the first piece before the second arrived');
    if (await page.locator('#messages .typing-thinking').count()) fail('streamed turn: the thinking line is still up after the first content');
    const end = await finished(page);
    if (end.reply !== FINAL) fail(`streamed turn: the reply reads "${end.reply}" at the end, expected the done body's "${FINAL}"`);
    if (end.pill !== COPY.left(1)[lang]) fail(`streamed turn: the pill reads "${end.pill}", expected the done body's count ("${COPY.left(1)[lang]}")`);
    if (await page.locator('#messages .msg-assistant:not(.msg-system)').count() !== 1) fail('streamed turn: expected exactly one AI reply on screen');

    // The setting off: the backend answers in plain JSON, and the page works as before.
    guestApi(portal, async (req, res) => { await settle(900); json(res, 200, doneBody('A whole guest answer.')); });
    const plain = await openGuest(portal);
    await sendGuest(plain, 'Chest pain at rest: what first?');
    await settle(300);
    await thinkingUp(plain, 'plain turn, while waiting');
    await assertTextFloor(plain.locator('#messages .typing-thinking'));
    await assertContrast(plain, `#messages .typing-thinking [data-lang="${lang}"]`, 'thinking line');
    const whole = await finished(plain);
    if (whole.reply !== 'A whole guest answer.') fail(`plain turn: the reply reads "${whole.reply}"`);
    if (whole.pill !== COPY.left(1)[lang]) fail(`plain turn: the pill reads "${whole.pill}", expected "${COPY.left(1)[lang]}"`);
  },
};

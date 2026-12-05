// Portal chat (/ple-chat). Rows: docs/convention-checklist.md, ids portal-chat/*.
import { json, stream } from '../lib/portal.mjs';
import { assertControlFloors, assertTextFloor } from '../lib/floors.mjs';
import { assertContrast } from './portal-shell.mjs';

const ID = 'conv';
const COMPLAINT = 'ผู้ป่วยชาย 60 ปี <b>ไข้สูง</b> และสับสนมา 2 วัน';
const CODE = 'if (qSOFA >= 2) {\n  lactate();\n\n  cultures(2);\n}';
const REPLY = 'Consider the time course first.\n\n```js\n' + CODE + '\n```';
const now = () => new Date().toISOString();
const ple = () => ({
  id: ID, status: 'active', title: 'Convention check', chief_complaint: COMPLAINT, turn_count: 1, token_count: 0,
  transcript: { used: 1, limit: 100, pct: 1, warn: false },
  messages: [
    { id: 'm1', role: 'physician', content: 'ผู้ป่วยชาย 60 ปี ไข้และสับสน', refs: [], socratic_question: null, created_at: now(), client_turn_id: 'k1' },
    { id: 'm2', role: 'assistant', content: REPLY, refs: [], socratic_question: null, created_at: now(), rating: null },
  ],
});
const doneBody = (content, id = 'm9') => ({ content, refs: [], socratic_question: null, ...(id ? { message_id: id } : {}), turn_count: 2, token_count: 0 });

// The stub API for one chat page: GET the PLE (`store`, kept across reloads), and POST a turn answered by
// `reply` (or a short JSON reply). `over(req, res, path)` answers anything else first when it returns true.
// Returns the turns posted, every request seen, and the store.
function chatApi(portal, reply, { store = ple(), over = null } = {}) {
  const posted = [];
  const seen = [];
  portal.setApi(async (req, res, path) => {
    seen.push({ method: req.method, path, body: req.body });
    if (over && await over(req, res, path)) return;
    if (path === `/ples/${ID}` && req.method === 'GET') return json(res, 200, store);
    if (path === `/ples/${ID}/message` && req.method === 'POST') {
      posted.push(req.body);
      return reply ? reply(req, res) : json(res, 200, doneBody('Noted.'));
    }
    return json(res, 200, {});
  });
  return Object.assign(posted, { seen, store });
}

async function openChat(portal, opts) {
  const page = await portal.open(`/ple-chat?id=${ID}`, opts);
  await page.locator('.msg-assistant').first().waitFor();
  return page;
}

// The box and Send, the two composer controls the checks name, at phone width against both floors.
// The box is measured empty (its placeholder) and holding a message, at 375px and at 320px.
async function composerFloors(portal) {
  const page = await openChat(portal, { phone: true });
  for (const width of [375, 320]) {
    if (width !== 375) {
      await page.setViewportSize({ width, height: 568 });
      await page.reload({ waitUntil: 'load' });
      await page.locator('.msg-assistant').first().waitFor();
    }
    await assertControlFloors(page.locator('#input'));
    await assertControlFloors(page.locator('#sendBtn'));
    await page.fill('#input', 'ผู้ป่วยมีไข้');
    await assertControlFloors(page.locator('#input'));
    await assertControlFloors(page.locator('#sendBtn'));
    await assertTextFloor(page.locator('#composerHint'));
    await page.fill('#input', '');
  }
}

// The chat header at one width, with the sidebar open or collapsed: every control it shows lies inside the
// header and the viewport, none is cut off by a clipping box or covered, and its text meets the floors. The
// title alone may end in an ellipsis: it is the physician's own text, shown whole as its tooltip. The phone
// layout leaves the title to the sidebar's history, as it did before the shell.
async function headerFits(page, width, collapsed) {
  await page.setViewportSize({ width, height: 800 });
  await page.evaluate((c) => localStorage.setItem('clics_sidebar_collapsed', c ? '1' : '0'), collapsed);
  await page.reload({ waitUntil: 'load' });
  await page.locator('.msg-assistant').first().waitFor();
  await page.locator('#usageBar .um-pct').waitFor();
  await settle(200);
  const where = `at ${width}px with the sidebar ${width < 768 ? 'in its drawer' : collapsed ? 'collapsed' : 'open'}`;
  const got = await page.evaluate(() => {
    const head = document.querySelector('.chat-head');
    const hr = head.getBoundingClientRect();
    const name = (n) => n.id || n.className || n.tagName;
    const bad = [];
    const seen = [];
    for (const n of head.querySelectorAll('#chatTitle, #pleEyebrow, .ch-metric, #usageBar, .um-pct, summary, a, button')) {
      if (n.closest('.sp-pop') || !n.getClientRects().length || getComputedStyle(n).visibility === 'hidden') continue;
      seen.push(name(n));
      const r = n.getBoundingClientRect();
      if (r.left < -0.5 || r.right > window.innerWidth + 0.5) bad.push(`${name(n)} spans ${Math.round(r.left)}-${Math.round(r.right)}px of a ${window.innerWidth}px viewport`);
      else if (r.left < hr.left - 0.5 || r.right > hr.right + 0.5 || r.top < hr.top - 0.5 || r.bottom > hr.bottom + 0.5) bad.push(`${name(n)} lies outside the header`);
      else {
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (!top || !(n.contains(top) || top.contains(n))) bad.push(`${name(n)} is covered or clipped at its centre by ${top ? name(top) : 'nothing'}`);
      }
      if (n.id !== 'chatTitle' && n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).overflowX !== 'visible') bad.push(`${name(n)} cuts its own label (${n.scrollWidth}px in ${n.clientWidth}px)`);
    }
    const title = document.getElementById('chatTitle');
    return { bad, seen, sideways: document.documentElement.scrollWidth - window.innerWidth, sidebar: Math.round(document.getElementById('shellSidebar').getBoundingClientRect().width),
      mobile: document.documentElement.hasAttribute('data-mobile'), titleWidth: title.getBoundingClientRect().width, tooltip: title.getAttribute('title') === title.textContent };
  });
  for (const need of [...(got.mobile ? [] : ['chatTitle']), 'pauseBtn', 'endBtn', 'um-pct']) if (!got.seen.some((n) => n.includes(need))) fail(`${where} the header does not show ${need}`);
  if (got.bad.length) fail(`${where}: ${got.bad.join('; ')}`);
  if (got.sideways > 0) fail(`${where} the page overflows sideways by ${got.sideways}px`);
  if (!got.mobile && got.sidebar !== (collapsed ? 60 : 288)) fail(`${where} the sidebar is ${got.sidebar}px wide, so the header was not measured beside it`);
  if (got.mobile !== (width < 768)) fail(`${where} the page is ${got.mobile ? '' : 'not '}in its phone layout`);
  if (!got.mobile && (got.titleWidth < 60 || !got.tooltip)) fail(`${where} the title has ${Math.round(got.titleWidth)}px and ${got.tooltip ? 'a' : 'no'} tooltip with its whole text`);
  await assertTextFloor(page.locator(`.chat-head :is(${got.mobile ? '' : '#chatTitle, '}.ch-metric, #usageBar, #pauseBtn, #endBtn)`));
  await assertTextFloor(page.locator('#composerHint'));
  await assertOneHalf(page.locator('.chat-head'), `the chat header ${where}`);
  if (got.mobile) for (const sel of ['#pauseBtn', '#endBtn']) await assertControlFloors(page.locator(sel));
}

// The interface language of the page under check. Every row here runs in Thai, and again on a device set to
// English (portal-language/portal-rows-in-english), so a row finds a control by its role, id or data hook, and
// where it must read copy it expects the wording of this language, and only this one.
const langOf = (page) => page.evaluate(() => (document.documentElement.lang === 'en' ? 'en' : 'th'));
const COPY = {
  copied: { th: 'คัดลอกแล้ว', en: 'Copied' },
  codeCopied: { th: 'คัดลอกโค้ดแล้ว', en: 'Code copied' },
  ratingFailed: { th: 'บันทึกการให้คะแนนคำตอบไม่สำเร็จ', en: 'Could not save your rating' },
  thinking: { th: 'กำลังคิด…', en: 'Thinking…' },
  refining: { th: 'กำลังปรับคำตอบ…', en: 'Refining the answer…' },
  caseLabel: { th: 'อาการสำคัญ', en: 'Chief complaint' },
  generic: { th: 'เกิดข้อผิดพลาด กรุณาลองใหม่', en: 'Something went wrong' },
  retry: { th: 'ลองใหม่', en: 'Retry' },
};
// One language at a time: in `root`, each half of a copy pair that shows is the page's language, at least one
// does, and no stacked English gloss (.bi-en) is left. Before #550 this was the gap between a Thai label and its gloss.
async function assertOneHalf(locator, what) {
  const got = await locator.evaluateAll((roots) => {
    const lang = document.documentElement.lang === 'en' ? 'en' : 'th';
    const shown = (n) => n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden';
    const halves = roots.flatMap((r) => [...r.querySelectorAll('[data-lang]')]).filter(shown);
    return {
      lang, own: halves.filter((h) => h.getAttribute('data-lang') === lang).length,
      other: halves.filter((h) => h.getAttribute('data-lang') !== lang).map((h) => h.textContent.trim().slice(0, 30)),
      gloss: roots.flatMap((r) => [...r.querySelectorAll('.bi-en')]).filter(shown).map((g) => g.textContent.trim().slice(0, 30)),
    };
  });
  if (!got.own) fail(`one language: ${what} shows no label of the page's language (${got.lang})`);
  if (got.other.length) fail(`one language: ${what} shows the other language beside its own: ${got.other.join('; ')}`);
  if (got.gloss.length) fail(`one language: ${what} still stacks an English gloss: ${got.gloss.join('; ')}`);
}

const settle = (ms = 400) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => { throw new Error(msg); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// Controls inside `root`: buttons and fields, and links other than those in a reply's own text and references
// (a reply may cite a source). A focusable scroller around a wide code block or table is not a control.
// A root that matches nothing throws: an empty list would let a forbidden-control check pass after the markup
// it names is renamed.
async function controlsIn(page, root) {
  if (!(await page.locator(root).count())) throw new Error(`controls: ${root} matches no element, so its controls cannot be listed`);
  return page.locator(root).evaluateAll((roots) => roots.flatMap((r) => [...r.querySelectorAll('button, [role=button], a[href], input, select, textarea')])
    .filter((el) => !(el.tagName === 'A' && el.closest('.msg-assistant') && !el.closest('.msg-actions')))
    .map((el) => ({ tag: el.tagName, name: (el.getAttribute('aria-label') || el.innerText || '').trim().replace(/\s+/g, ' '), inPhysician: !!el.closest('.msg-physician, .msg-user') })));
}

// The controls a reply may offer, by accessible name, exactly, in the page's language: Copy, Report, the code
// block's copy, thumbs up and thumbs down. Anything else in the conversation fails no-edit-regenerate and
// no-chat-chips.
const NAMES_IN = {
  th: { copy: 'คัดลอก', report: 'รายงานคำตอบนี้ว่าไม่ถูกต้องหรือไม่ปลอดภัย', codeCopy: 'คัดลอกโค้ด', up: 'คำตอบนี้มีประโยชน์', down: 'คำตอบนี้ไม่มีประโยชน์' },
  en: { copy: 'Copy', report: 'Report this reply as wrong or unsafe', codeCopy: 'Copy code', up: 'Good response', down: 'Bad response' },
};
const namesOf = async (page) => NAMES_IN[await langOf(page)];
const allowedReplyActions = async (page) => new Set(Object.values(await namesOf(page)));
const byName = (page, name) => page.getByRole('button', { name, exact: true });
// The composer holds the box and Send; anything else in it is reported.
const beyondBoxAndSend = (controls) => controls.filter((c) => c.tag !== 'TEXTAREA' && !/send|ส่ง/i.test(c.name));

// The same chat page in the dark theme (the stored preference is "system", so the page follows the browser).
async function openDark(portal, opts) {
  const page = await openChat(portal, opts);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload({ waitUntil: 'load' });
  await page.locator('.msg-assistant').first().waitFor();
  if (await page.evaluate(() => document.documentElement.getAttribute('data-theme')) !== 'dark') fail('the page did not take the dark theme');
  return page;
}

// A streamed turn, written event by event: [name, data, pause before it in ms].
async function sse(res, events) {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
  for (const [name, data, wait] of events) {
    if (wait) await settle(wait);
    res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
  }
  res.end();
}
// Every value #chatLive takes from here on is kept in window.__live.
const watchLive = (page) => page.evaluate(() => {
  window.__live = [];
  const n = document.getElementById('chatLive');
  new MutationObserver(() => { if (n.textContent) window.__live.push(n.textContent); }).observe(n, { childList: true, characterData: true, subtree: true });
});
const said = (page, text) => page.evaluate((t) => window.__live.filter((x) => x.includes(t)).length, text);
const send = async (page, text) => { await page.fill('#input', text); await page.click('#sendBtn'); };
const lastNotice = async (page) => ((await page.locator('#messages .msg-system').last().innerText()).replace(/\s+/g, ' ').trim());

// Every refusal POST /ples/:id/message can answer with (backend routes/ples.js: the route, replayKeyedTurn,
// requireConsent; middleware/auth.js), as the server sends it. `own` is a piece of the page's own line for the
// code, in each language (`whole`: the notice's whole sentence, compared for equality); `retry` whether the notice offers Retry; `link` where its action leads; `locks` the composer; `settles`
// = an unknown outcome, which the page reads back instead of showing a refusal (answered before a stream opens).
const SERVER = (code) => `SERVER SENTENCE FOR ${code}`;
const REFUSALS = [
  { code: 'consent_required', status: 403, own: { th: 'ต้องให้ความยินยอมเข้าร่วมโครงการก่อนจึงจะส่งข้อความได้', en: 'Informed consent is needed before you can send a message.' }, whole: true, retry: false, link: '/dashboard' },
  { code: 'budget_exceeded', status: 403, extra: { reason: 'cost' }, own: { th: 'ถึงขีดจำกัดการใช้งาน AI แล้ว', en: 'AI usage limit reached' }, retry: false },
  { code: 'transcript_limit_reached', status: 403, extra: { used: 100, limit: 100 }, own: { th: 'บทสนทนานี้ยาวถึงขีดจำกัดแล้ว', en: 'This conversation has reached its length limit' }, retry: false, locks: true },
  { code: 'ai_busy', status: 503, extra: { retry_after_s: 20 }, own: { th: 'ลองอีกครั้งใน 20 วินาที', en: 'AI is busy. Try again in 20 s.' }, retry: false },
  { code: 'ai_unavailable', status: 503, own: { th: 'ระบบ AI ไม่พร้อมใช้งานชั่วคราว เซสชันของคุณบันทึกไว้แล้ว', en: 'AI temporarily unavailable. Your session is saved.' }, retry: true },
  { code: 'deidentify_unavailable', status: 503, extra: { retry_after_s: 5 }, own: { th: 'ระบบไม่พร้อมชั่วคราว ข้อความนี้ยังไม่ถูกส่ง', en: 'The service is temporarily unavailable and this message was not sent.' }, retry: true },
  { code: 'rimpl_unavailable', status: 502, own: { th: 'เชื่อมต่อระบบ AI ไม่สำเร็จ ข้อความนี้ยังไม่ถูกบันทึก', en: 'Could not reach the AI service, so this message was not saved.' }, retry: true },
  { code: 'ple_not_active', status: 409, own: { th: 'เซสชันนี้จบแล้ว ข้อความนี้จึงไม่ถูกบันทึก', en: 'This session has ended, so this message was not saved.' }, retry: false, link: `/ple-result?id=${ID}`, locks: true },
  // The route's own answer for a PLE that is not active has no code (routes/ples.js): the same entry.
  { code: 'ple_not_active', sentence: 'PLE not active', status: 400, own: { th: 'เซสชันนี้จบแล้ว ข้อความนี้จึงไม่ถูกบันทึก', en: 'This session has ended, so this message was not saved.' }, retry: false, link: `/ple-result?id=${ID}`, locks: true },
  { code: 'turn_claim_failed', status: 500, own: { th: 'เริ่มส่งข้อความนี้ไม่สำเร็จ ยังไม่มีอะไรถูกบันทึก', en: 'Could not start sending this message, and nothing was saved.' }, retry: true },
  { code: 'turn_lookup_failed', status: 500, own: { th: 'ตรวจสอบสถานะของข้อความนี้ไม่สำเร็จ', en: 'Could not check the status of this message.' }, retry: true },
  { code: 'turn_repair_failed', status: 500, own: { th: 'บันทึกคำตอบของข้อความนี้ไม่สำเร็จ', en: 'Could not save the reply to this message.' }, retry: true },
  { code: 'turn_id_reused', status: 409, own: { th: 'ส่งข้อความนี้ไม่สำเร็จ กด "ลองใหม่" เพื่อส่งอีกครั้ง', en: 'This message could not be sent. Press Retry to send it again.' }, retry: true },
  { code: 'pending', status: 403, own: { th: 'บัญชีของคุณอยู่ระหว่างรอการอนุมัติ จึงยังส่งข้อความไม่ได้', en: 'Your account is waiting for approval, so messages cannot be sent yet.' }, retry: false },
  { code: 'deactivated', status: 403, own: { th: 'บัญชีนี้ถูกปิดการใช้งาน', en: 'This account has been deactivated' }, retry: false },
  { code: 'turn_pending', status: 202, extra: { pending: true, retry_after_s: 3 }, own: { th: 'กำลังตรวจว่าข้อความของคุณถูกบันทึกหรือไม่', en: 'Checking whether your message was saved' }, settles: true },
  { code: 'turn_incomplete', status: 409, own: { th: 'กำลังตรวจว่าข้อความของคุณถูกบันทึกหรือไม่', en: 'Checking whether your message was saved' }, settles: true },
];
// Refusals with no entry on the page: an unknown code, a sentence js/api.js has no line for and an answer with
// nothing readable show the page's generic line; a validation object shows the page's "not accepted" line; a
// sentence js/api.js does have a line for shows that line. What the server wrote (its sentence, its field
// names) is never on screen. `retry`: Retry is offered only where the same turn can succeed if sent again, so
// not after a 4xx (js/api.js serverCopy.mayRetry); there the typed text goes back in the box instead.
const GENERIC_LINE = { th: /^เกิดข้อผิดพลาด กรุณาลองใหม่$/, en: /^Something went wrong\. Please try again\.$/ };
const UNLISTED = [
  { status: 418, body: { code: 'teapot', error: 'A new refusal the page does not know.' }, want: GENERIC_LINE, retry: false },
  { status: 500, body: { error: 'บันทึกข้อความไม่สำเร็จ ลองอีกครั้ง' }, want: GENERIC_LINE, retry: true },
  { status: 400, body: { error: { formErrors: [], fieldErrors: { message: ['String must contain at most 4000 character(s)'] } } },
    want: { th: /^ข้อความที่ส่งไม่ผ่านการตรวจสอบ กรุณาลองใหม่$/, en: /^The message was not accepted\. Please try again\.$/ }, retry: false },
  { status: 500, body: { oops: true }, want: GENERIC_LINE, retry: true },
  // The route's code-less sentences (routes/ples.js), each with js/api.js's line for it.
  { status: 500, body: { error: 'Failed to save the message. Please try again.' }, retry: true,
    want: { th: /^บันทึกข้อความไม่สำเร็จ กรุณาลองใหม่$/, en: /^Could not save the message\. Please try again\.$/ } },
  { status: 404, body: { error: 'Not found' }, want: { th: /^ไม่พบรายการนี้$/, en: /^This item could not be found\.$/ }, retry: false },
  { status: 429, body: { error: 'Too many requests — slow down.' }, retry: true,
    want: { th: /^ส่งคำขอถี่เกินไป กรุณารอสักครู่แล้วลองใหม่$/, en: /^Too many requests\. Please wait a moment and try again\.$/ } },
];
// The notice's own text (.msg-notice): not its speaker label, its Retry or its clock.
const noticeText = async (page) => ((await page.locator('#messages .msg-system .msg-notice').last().innerText()).replace(/\s+/g, ' ').trim());
const RETRY = '#messages .msg-retry-btn';
const TYPED = 'What should I check next?';
// One refused turn on a fresh page: as a plain HTTP answer, or as the last event of a stream that had opened.
async function refuse(portal, { status, body }, streamed, opts) {
  const posted = chatApi(portal, (req, res) => (streamed
    ? sse(res, [['status', { phase: 'thinking' }, 0], ['done', { status, body }, 150]])
    : json(res, status, body)));
  const page = await openChat(portal, opts);
  await send(page, TYPED);
  await page.locator('#messages .msg-system').first().waitFor({ timeout: 5000 });
  await page.locator('#messages .typing-dots').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  return { page, posted };
}

// A corrected reply (#562). After `replace` the draft stays on screen, dimmed and above the 4.5:1 floor, under
// the refining note, until the retry's first piece takes its place; the note shows the seconds since `replace`
// once the slow-reply delay (AI_SLOW.afterMs, 8 s) has passed; the retry arrives in more than one piece; and the
// screen at the end holds exactly the done event's content. The stub holds the retry for 9.5 s: the one long wait.
const LIVE = '#messages .msg-streaming .msg-stream-body';
// The refining note is found by its words, not its class, so the row judges what the physician sees.
const NOTE = '#messages .msg-streaming .typing-note';
const REFINING_RE = '^(กำลังปรับคำตอบ|Refining the answer)';
const liveState = (page) => page.evaluate(([LIVE, NOTE, re]) => {
  const body = document.querySelector(LIVE);
  const note = [...document.querySelectorAll(NOTE)].find((n) => n.getClientRects().length && new RegExp(re).test(n.innerText.trim()));
  return {
    text: body ? body.innerText.replace(/\s+/g, ' ').trim() : null,
    stale: !!body && body.classList.contains('msg-stream-stale'),
    note: note ? note.innerText.replace(/\s+/g, ' ').trim() : null,
  };
}, [LIVE, NOTE, REFINING_RE]);
const noteUp = (page) => page.waitForFunction(([NOTE, re]) => [...document.querySelectorAll(NOTE)].some((n) => n.getClientRects().length && new RegExp(re).test(n.innerText.trim())), [NOTE, REFINING_RE], { timeout: 4000 });
// The finished reply's text, once the live bubble has gone.
async function finalReply(page) {
  await page.locator('#messages .msg-streaming').waitFor({ state: 'detached', timeout: 6000 });
  return (await page.locator('#messages .msg-assistant:not(.msg-system) .msg-body').last().innerText()).replace(/\s+/g, ' ').trim();
}
async function correctedReply(portal) {
  const DRAFT = ['Draft piece one. ', 'Draft piece two.'];
  const RETRY = ['Retry piece one. ', 'Retry piece two (NICE, 2023).'];
  const FINAL = RETRY.join('');
  chatApi(portal, (req, res) => sse(res, [
    ['status', { phase: 'thinking' }, 0], ['delta', { text: DRAFT[0] }, 300], ['delta', { text: DRAFT[1] }, 500],
    ['replace', { reason: 'citation' }, 500],
    ['delta', { text: RETRY[0] }, 9500], ['delta', { text: RETRY[1] }, 1500],
    ['done', { status: 200, body: doneBody(FINAL) }, 500],
  ]));
  const page = await openChat(portal);
  const lang = await langOf(page);
  const REFINING = COPY.refining[lang];
  const SECONDS = new RegExp(`^${REFINING.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} (\\d+) ${lang === 'th' ? 'วินาที' : 's'}$`);
  await send(page, 'What next?');
  await page.locator(LIVE).getByText('Draft piece two.').waitFor({ timeout: 5000 });
  await noteUp(page);
  const replacedAt = Date.now();
  const draft = DRAFT.join('').trim();
  let s = await liveState(page);
  if (s.text !== draft || !s.stale) fail(`after replace: expected the draft "${draft}" kept and dimmed, found ${JSON.stringify(s)}`);
  if (s.note !== REFINING) fail(`after replace: the note reads "${s.note}", expected "${REFINING}"`);
  await assertContrast(page, `${LIVE}.msg-stream-stale`, 'the dimmed draft', { deep: true });
  await assertTextFloor(page.locator(`${NOTE}:not(.typing-thinking):not([hidden])`));
  await page.waitForFunction(([NOTE, re]) => [...document.querySelectorAll(NOTE)].some((n) => new RegExp(re).test(n.innerText.replace(/\s+/g, ' ').trim())), [NOTE, SECONDS.source], { timeout: 10000 });
  const waited = Date.now() - replacedAt;
  s = await liveState(page);
  const secs = Number(SECONDS.exec(s.note || '')?.[1]);
  if (waited < 7000 || !(secs >= 8)) fail(`the refining note showed "${s.note}" ${waited} ms after replace; the seconds belong after 8 s`);
  if (s.text !== draft || !s.stale) fail(`${waited} ms after replace, before the retry: expected the draft kept and dimmed, found ${JSON.stringify(s)}`);
  await page.locator(LIVE).getByText('Retry piece one.').waitFor({ timeout: 4000 });
  s = await liveState(page);
  if (s.text !== RETRY[0].trim() || s.stale || s.note !== null) fail(`at the retry's first piece: expected "${RETRY[0].trim()}" alone, undimmed, the note gone; found ${JSON.stringify(s)}`);
  const shown = await finalReply(page);
  if (shown !== FINAL) fail(`the corrected reply reads "${shown}" at the end, expected the done body's "${FINAL}"`);
  if ((await page.locator('#messages').innerText()).includes('Draft piece')) fail('the replaced draft is still on screen at the end');
}
// A retry that fails part-way: rimpl sends `replace` and the kept first reply again. The failed retry's words are
// dimmed, then gone; the kept reply is what stays. In the dark theme, so the dimmed draft is measured there too.
async function keptReply(portal) {
  const KEPT = ['Kept first reply. ', 'With its citation (BTS, 2019).'];
  const FINAL = KEPT.join('');
  chatApi(portal, (req, res) => sse(res, [
    ['status', { phase: 'thinking' }, 0], ['delta', { text: KEPT[0] }, 200], ['delta', { text: KEPT[1] }, 200],
    ['replace', { reason: 'language' }, 300], ['delta', { text: 'Partial retry ' }, 1500], ['delta', { text: 'words.' }, 300],
    ['replace', { reason: 'language' }, 1200], ['delta', { text: FINAL }, 1500],
    ['done', { status: 200, body: doneBody(FINAL) }, 300],
  ]));
  const page = await openDark(portal);
  await send(page, 'What next?');
  await noteUp(page);
  let s = await liveState(page);
  if (s.text !== FINAL || !s.stale) fail(`dark, after the first replace: expected the draft kept and dimmed, found ${JSON.stringify(s)}`);
  await assertContrast(page, `${LIVE}.msg-stream-stale`, 'the dimmed draft', { deep: true });
  await page.locator(LIVE).getByText('Partial retry words.').waitFor({ timeout: 4000 });
  await page.waitForFunction((LIVE) => document.querySelector(LIVE)?.classList.contains('msg-stream-stale'), LIVE, { timeout: 4000 });
  s = await liveState(page);
  if (s.text !== 'Partial retry words.') fail(`after the failed retry's replace: expected its words dimmed until the kept reply, found ${JSON.stringify(s)}`);
  await page.waitForFunction((LIVE) => !document.querySelector(LIVE)?.classList.contains('msg-stream-stale'), LIVE, { timeout: 4000 });
  s = await liveState(page);
  if (s.text !== FINAL.trim() || s.note !== null) fail(`after the kept reply's piece: expected "${FINAL}" alone and the note gone, found ${JSON.stringify(s)}`);
  const shown = await finalReply(page);
  if (shown !== FINAL) fail(`the kept reply reads "${shown}" at the end, expected the done body's "${FINAL}"`);
  if ((await page.locator('#messages').innerText()).includes('Partial retry')) fail("the failed retry's words are still on screen at the end");
}

export default {
  // Replies arrive as they are written.
  'portal-chat/streamed-reply': async ({ portal }) => {
    chatApi(portal, (req, res) => stream(res, ['First piece of the reply. ', 'Second piece.'], doneBody('First piece of the reply. Second piece.'), 1500));
    const page = await openChat(portal);
    await page.fill('#input', 'What next?');
    await page.click('#sendBtn');
    await page.locator('#messages').getByText('First piece of the reply.').waitFor({ timeout: 1200 });
    const early = await page.locator('#messages').innerText();
    if (early.includes('Second piece')) throw new Error('the whole reply was shown at once; expected the first piece before the second arrived');
    await page.locator('#messages').getByText('Second piece').first().waitFor({ timeout: 5000 });
    await composerFloors(portal);
    await correctedReply(portal);
    await keptReply(portal);
  },

  // Desktop: Enter sends, Shift+Enter adds a line.
  'portal-chat/enter-sends-desktop': async ({ portal }) => {
    const posted = chatApi(portal);
    const page = await openChat(portal);
    await page.click('#input');
    await page.keyboard.type('line one');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('line two');
    await settle();
    if (posted.length) throw new Error('Shift+Enter sent the message');
    const value = await page.inputValue('#input');
    if (value !== 'line one\nline two') throw new Error(`Shift+Enter did not add a line: ${JSON.stringify(value)}`);
    await page.keyboard.press('Enter');
    await settle();
    if (posted.length !== 1) throw new Error(`Enter sent ${posted.length} turns, expected 1`);
    await composerFloors(portal);
  },

  // Deliberate deviation: on a phone Enter adds a line; only the Send button sends.
  'portal-chat/phone-enter-newline': async ({ portal }) => {
    const posted = chatApi(portal);
    await composerFloors(portal);
    const page = await openChat(portal, { phone: true });
    await page.tap('#input');
    await page.keyboard.type('line one');
    await page.keyboard.press('Enter');
    await settle();
    if (posted.length) throw new Error('Enter sent the message on a phone');
    if (!(await page.inputValue('#input')).includes('\n')) throw new Error('Enter did not add a line on a phone');
    await page.tap('#sendBtn');
    await settle();
    if (posted.length !== 1) throw new Error(`the Send button sent ${posted.length} turns, expected 1`);
  },

  // The message box grows with its text.
  'portal-chat/composer-grows': async ({ portal }) => {
    chatApi(portal);
    const page = await openChat(portal);
    const before = (await page.locator('#input').boundingBox()).height;
    await page.click('#input');
    for (let i = 0; i < 4; i++) { await page.keyboard.type('line ' + i); await page.keyboard.press('Shift+Enter'); }
    const after = (await page.locator('#input').boundingBox()).height;
    if (!(after > before + 20)) throw new Error(`the box did not grow: ${before}px -> ${after}px over 5 lines`);
    await composerFloors(portal);
  },

  // Deliberate deviation: no Edit and no Regenerate. Fail-closed: a reply offers only the allowed actions, a
  // physician message offers none.
  'portal-chat/no-edit-regenerate': async ({ portal }) => {
    chatApi(portal);
    const page = await openChat(portal);
    const controls = await controlsIn(page, '#messages');
    const physician = controls.filter((c) => c.inPhysician);
    if (physician.length) throw new Error(`a physician message has controls: ${physician.map((c) => c.name).join(', ')}`);
    const allowed = await allowedReplyActions(page);
    const extra = controls.filter((c) => !c.inPhysician && !allowed.has(c.name));
    if (extra.length) throw new Error(`a reply offers controls beyond Copy, Report, the code copy and the rating: ${extra.map((c) => c.name || c.tag).join(', ')}`);
    // Every allowed control is there, so the list above was not empty by accident.
    for (const name of allowed) if (!controls.some((c) => c.name === name)) throw new Error(`the stored reply does not offer "${name}"`);
  },

  // Deliberate deviation: no Stop. While a reply streams, the composer holds only the box and a disabled Send.
  'portal-chat/no-stop': async ({ portal }) => {
    chatApi(portal, (req, res) => stream(res, ['Working through it. ', 'Done.'], doneBody('Working through it. Done.'), 1500));
    const page = await openChat(portal);
    await page.fill('#input', 'And then?');
    await page.click('#sendBtn');
    await page.locator('#messages').getByText('Working through it.').waitFor({ timeout: 1200 });
    const others = beyondBoxAndSend(await controlsIn(page, '.composer-wrap'));
    if (others.length) throw new Error(`while a reply streams the composer offers: ${others.map((c) => c.name || c.tag).join(', ')}`);
    if (await page.locator('#sendBtn').isEnabled()) throw new Error('Send is enabled while a reply streams');
    const stop = await page.getByRole('button', { name: /stop|หยุด/i }).count();
    if (stop) throw new Error('a Stop control is on the page while a reply streams');
    await composerFloors(portal);
  },

  // Deliberate deviation: no attachments and no voice input. The composer is the box and Send, nothing else.
  'portal-chat/no-attachments-voice': async ({ portal }) => {
    chatApi(portal);
    const page = await openChat(portal);
    if (await page.locator('input[type=file]').count()) throw new Error('the page has a file input');
    const others = beyondBoxAndSend(await controlsIn(page, '.composer-wrap'));
    if (others.length) throw new Error(`the composer offers more than the box and Send: ${others.map((c) => c.name || c.tag).join(', ')}`);
    await composerFloors(portal);
  },

  // Deliberate deviation: no suggestion chips inside the chat. After a reply lands, the conversation holds no
  // control but a reply's own actions (allowedReplyActions).
  'portal-chat/no-chat-chips': async ({ portal }) => {
    chatApi(portal);
    const page = await openChat(portal);
    await page.fill('#input', 'Thanks');
    await page.click('#sendBtn');
    await page.locator('#messages').getByText('Noted.').waitFor();
    await settle();
    const controls = await controlsIn(page, '#messages');
    const allowed = await allowedReplyActions(page);
    const chips = controls.filter((c) => !allowed.has(c.name));
    if (chips.length) throw new Error(`the conversation offers: ${chips.map((c) => c.name || c.tag).join(', ')}`);
  },

  // One centred column, the composer aligned to it; the chief complaint is a case card above the conversation,
  // not a message, and is never sent.
  'portal-chat/centred-column': async ({ portal }) => {
    // A conversation long enough to scroll, so the column is measured with a scrollbar in the list.
    const long = ple();
    for (let i = 0; i < 8; i++) {
      long.messages.push({ id: 'p' + i, role: 'physician', content: 'คำถามต่อเนื่อง ' + 'lorem ipsum dolor sit amet '.repeat(12), refs: [], socratic_question: null, created_at: now(), client_turn_id: 'kk' + i });
      long.messages.push({ id: 'a' + i, role: 'assistant', content: 'คำตอบ ' + 'lorem ipsum dolor sit amet consectetur '.repeat(20), refs: [], socratic_question: null, created_at: now(), rating: null });
    }
    const posted = chatApi(portal, null, { store: long });
    const page = await openChat(portal);
    await page.setViewportSize({ width: 1440, height: 900 });
    await settle(300);
    const measure = () => page.evaluate(() => {
      const box = (n) => { const r = n.getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width, top: r.top, bottom: r.bottom }; };
      const list = document.getElementById('messages');
      const bubbles = [...list.querySelectorAll('.msg-physician, .msg-assistant')].map(box);
      return { vw: window.innerWidth, card: box(document.getElementById('caseCard')), composer: box(document.querySelector('.composer')), list: box(list),
        win: box(document.querySelector('.chat-window')), scrolls: list.scrollHeight > list.clientHeight + 50,
        left: Math.min(...bubbles.map((b) => b.left)), right: Math.max(...bubbles.map((b) => b.right)),
        pageScroll: document.scrollingElement.scrollHeight - window.innerHeight, sideways: document.documentElement.scrollWidth - window.innerWidth };
    });
    const wide = await measure();
    const mid = (b) => (b.left + b.right) / 2;
    if (!wide.scrolls) fail('the fixture conversation does not scroll, so the column was measured without a scrollbar');
    if (wide.card.width > 762 || wide.card.width < 700) fail(`at 1440px the column is ${wide.card.width.toFixed(1)}px wide, expected about 760px`);
    if (Math.abs(mid(wide.card) - mid(wide.win)) > 1) fail(`at 1440px the column is off centre by ${(mid(wide.card) - mid(wide.win)).toFixed(1)}px`);
    if (Math.abs(wide.card.left - wide.composer.left) > 1 || Math.abs(wide.card.right - wide.composer.right) > 1) fail(`at 1440px the composer (${wide.composer.left.toFixed(1)}-${wide.composer.right.toFixed(1)}) is not aligned to the column (${wide.card.left.toFixed(1)}-${wide.card.right.toFixed(1)})`);
    if (Math.abs(wide.left - wide.card.left) > 1 || Math.abs(wide.right - wide.card.right) > 1) fail(`at 1440px the messages span ${wide.left.toFixed(1)}-${wide.right.toFixed(1)}, the column ${wide.card.left.toFixed(1)}-${wide.card.right.toFixed(1)}`);
    if (wide.list.width < wide.win.width - 4) fail('the scrolling list is narrower than the chat card; its scrollbar must stay at the card edge');
    if (wide.pageScroll > 1 || wide.sideways > 0) fail(`at 1440px the page itself scrolls (${wide.pageScroll}px down, ${wide.sideways}px sideways)`);

    // The case card: the chief complaint as stored text, labelled, not a message.
    const card = await page.evaluate(() => {
      const c = document.getElementById('caseCard'), t = c.querySelector('[data-content]'), s = getComputedStyle(c);
      const list = document.getElementById('messages');
      return { text: t && t.textContent, tags: c.querySelectorAll('b').length, label: c.innerText.replace(t ? t.textContent : '', '').trim(),
        msg: !!c.closest('[class*="msg-"]') || !!c.querySelector('[class*="msg-"]'), controls: c.querySelectorAll('button, a, input, textarea').length,
        first: list.firstElementChild === c, radius: [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius],
        border: parseFloat(s.borderTopWidth), bg: s.backgroundColor, bubble: getComputedStyle(list.querySelector('.msg-physician')).backgroundColor, chip: c.querySelectorAll('.ai-chip').length };
    });
    if (card.text !== COMPLAINT || card.tags) fail(`the case card shows ${JSON.stringify(card.text)} (${card.tags} parsed tags), expected the chief complaint as text`);
    const caseLabel = COPY.caseLabel[await langOf(page)];
    if (card.label !== caseLabel) fail(`the case card is labelled "${card.label}", expected "${caseLabel}" alone`);
    if (card.msg || card.controls || card.chip) fail('the case card carries a message class, a speaker chip or a control');
    if (!card.first) fail('the case card is not above the conversation');
    if (new Set(card.radius).size !== 1 || card.border < 1 || card.bg === card.bubble) fail(`the case card is styled as a bubble: ${JSON.stringify(card)}`);
    // It scrolls away with the conversation, and comes back.
    const atEnd = await page.evaluate(() => { const l = document.getElementById('messages'); l.scrollTop = l.scrollHeight; return document.getElementById('caseCard').getBoundingClientRect().bottom <= l.getBoundingClientRect().top; });
    if (!atEnd) fail('the case card stays on screen at the end of a long conversation; it must scroll with it');
    // Never sent: the first turn after load carries only what the physician typed.
    await send(page, TYPED);
    await page.locator('#messages').getByText('Noted.').waitFor();
    const body = posted[0] || {};
    const { client_turn_id: key, ...rest } = body;
    if (!same(rest, { message: TYPED, language: 'en', stream: true }) || !UUID.test(key || '')) fail(`the first POST carried ${JSON.stringify(body)}`);
    const sentComplaint = posted.seen.filter((r) => r.method !== 'GET' && JSON.stringify(r.body || '').includes('ไข้สูง'));
    if (sentComplaint.length) fail(`the chief complaint was sent to ${sentComplaint[0].path}`);
    for (const p of [page, await openDark(portal)]) {
      await assertContrast(p, '#caseCard .case-card-label', 'case card label');
      await assertContrast(p, '#caseCard .case-card-text', 'case card text');
    }

    // Phone: full width, as before; the card's text against the floor; nothing scrolls but the list.
    chatApi(portal, null, { store: long });
    const phone = await openChat(portal, { phone: true });
    const narrow = await phone.evaluate(() => {
      const box = (n) => { const r = n.getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width }; };
      return { vw: window.innerWidth, card: box(document.getElementById('caseCard')), composer: box(document.querySelector('.composer')), win: box(document.querySelector('.chat-window')),
        pageScroll: document.scrollingElement.scrollHeight - window.innerHeight, sideways: document.documentElement.scrollWidth - window.innerWidth };
    });
    // 16px of list padding and 16px of composer padding on each side of the card, and its 1px border.
    if (narrow.card.width < narrow.win.width - 36 || narrow.composer.width < narrow.win.width - 36) fail(`at phone width the column is not full width: card ${narrow.card.width}px, composer ${narrow.composer.width}px in a ${narrow.win.width}px chat card`);
    if (narrow.win.width < narrow.vw - 34) fail(`at phone width the chat card is ${narrow.win.width}px in a ${narrow.vw}px screen`);
    if (narrow.pageScroll > 1 || narrow.sideways > 0) fail(`at phone width the page itself scrolls (${narrow.pageScroll}px down, ${narrow.sideways}px sideways)`);
    await assertTextFloor(phone.locator('#caseCard'));

    // The header, from 320px to 1440px, beside the open sidebar and beside the rail: nothing in it is cut off
    // (768px to about 900px with the sidebar open is where End used to fall outside the page).
    chatApi(portal, null, { over: (req, res, path) => { if (path === '/auth/me') { json(res, 200, { user: { id: 'u', role: 'physician', full_name_th: 'แพทย์ ทดสอบ', consented_at: '2026-11-01T00:00:00Z', usage_limit_effective_usd: 0.5, usage_cost_usd: 0.1 } }); return true; } } });
    const head = await openChat(portal);
    await head.emulateMedia({ reducedMotion: 'reduce' });
    for (const width of [768, 900, 320, 375, 1024, 1280, 1440]) {
      for (const collapsed of width < 768 ? [false] : [false, true]) await headerFits(head, width, collapsed);
    }
    for (const p of [head, await openDark(portal)]) {
      await p.locator('#usageBar .um-pct').waitFor();
      await assertContrast(p, '.chat-head :is(#chatTitle, #pleEyebrow, .ch-metric, .um-pct, .um-label, #pauseBtn, #endBtn), #composerHint', 'chat header and hint', { deep: true });
    }
  },

  // A thinking indicator from send until the first content, streamed or whole, announced once per turn; and
  // every refusal of a turn shows its own message.
  'portal-chat/thinking-indicator': async ({ portal }) => {
    const LINE = '#messages .typing-thinking';
    const shown = async (page) => {
      const texts = await page.locator(LINE).evaluateAll((els) => els.filter((e) => e.getClientRects().length).map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
      return { count: texts.length, text: texts[0] || '', dots: await page.locator('#messages .typing-dots').count() };
    };
    // dots: the three dots sit above the line until the reply's own bubble opens (its first piece, even a blank one).
    const up = async (page, when, dots = 1) => {
      const s = await shown(page);
      const want = COPY.thinking[await langOf(page)];
      if (s.count !== 1 || s.text !== want || s.dots !== dots) fail(`${when}: expected one visible "${want}" line and ${dots} set(s) of dots, found ${JSON.stringify(s)}`);
      if (/deeply|เชิงลึก/.test(s.text)) fail(`${when}: the line still reads "${s.text}"`);
    };
    // Streamed, one event at a time: the stub writes its next event only when the check lets it (go()).
    const gates = [];
    const held = () => new Promise((r) => gates.push(r));
    const go = async () => { while (!gates.length) await settle(20); gates.shift()(); await settle(250); };
    let n = 0;
    chatApi(portal, async (req, res) => {
      const text = `Streamed answer ${++n}.`;
      const write = (name, data) => res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      await held(); write('status', { phase: 'thinking' });
      await held(); write('delta', { text: '\n' });
      await held(); write('delta', { text: text.slice(0, 9) });
      await held(); write('delta', { text: text.slice(9) }); write('done', { status: 200, body: doneBody(text, 's' + n) });
      res.end();
    });
    const page = await openChat(portal, { phone: true });
    const lang = await langOf(page);
    const THINKING = COPY.thinking[lang];
    const HALF = `${LINE} [data-lang="${lang}"]`;   // the line's text, in the language shown
    await watchLive(page);
    for (const turn of [1, 2]) {
      await send(page, `question ${turn}`);
      await settle(300);
      await up(page, `streamed turn ${turn}, after send and before any server event`);
      if (turn === 1) { await assertTextFloor(page.locator(LINE)); await assertContrast(page, `${LINE}, ${HALF}`, 'thinking line'); }
      await go();
      await up(page, `streamed turn ${turn}, after status thinking`);
      await go();
      await up(page, `streamed turn ${turn}, after a whitespace-only piece`, 0);
      await go();
      await page.locator('#messages .msg-stream-body').getByText('Streamed').waitFor({ timeout: 3000 });
      if ((await shown(page)).count) fail(`streamed turn ${turn}: the indicator is still up after the first content`);
      await go();
      await page.locator('#messages').getByText(`Streamed answer ${turn}.`).first().waitFor();
      await page.locator('#messages .msg-streaming').waitFor({ state: 'detached' });
      await settle(300);
      if ((await shown(page)).count || await page.locator('#messages .typing-dots').count()) fail(`streamed turn ${turn}: the indicator outlived the reply`);
      if (await said(page, THINKING) !== turn) fail(`streamed turn ${turn}: "${THINKING}" was announced ${await said(page, THINKING)} time(s) over ${turn} turn(s), expected once per turn`);
    }
    // Answered whole (plain JSON) after 1.5 s: the same indicator, and the "Still working…" line still comes.
    chatApi(portal, async (req, res) => { await settle(1500); json(res, 200, doneBody('Whole answer.')); });
    const whole = await openChat(portal);
    await whole.evaluate(() => { window.AI_SLOW.afterMs = 600; });
    await watchLive(whole);
    await send(whole, 'question');
    await settle(300);
    await up(whole, 'whole turn, 300 ms after send');
    await whole.waitForFunction((l) => (document.querySelector('#messages .typing-note:not(.typing-thinking)')?.innerText || '').includes(window.AI_SLOW[l]), lang, { timeout: 2000 });
    await up(whole, 'whole turn, once the slow note is up');
    await whole.locator('#messages').getByText('Whole answer.').waitFor();
    await settle(300);
    if ((await shown(whole)).count || await whole.locator('#messages .typing-dots').count()) fail('whole turn: the indicator outlived the reply');
    if (await said(whole, THINKING) !== 1) fail(`whole turn: "${THINKING}" was announced ${await said(whole, THINKING)} time(s), expected once`);
    const dark = await openDark(portal);
    await send(dark, 'question');
    await dark.locator(LINE).waitFor();
    await assertContrast(dark, `${LINE}, ${HALF}`, 'thinking line');

    // Refusals: each code's own line, as a plain HTTP answer and as the last event of an open stream.
    const lines = new Map();
    for (const r of REFUSALS) for (const streamed of [false, true]) {
      if (r.settles && streamed) continue;   // answered before the route can open a stream
      const how = `${r.code} (${streamed ? 'streamed done event' : `HTTP ${r.status}`})`;
      const { page: p } = await refuse(portal, { status: r.status, body: r.sentence ? { error: r.sentence } : { error: SERVER(r.code), code: r.code, ...r.extra } }, streamed);
      const text = await lastNotice(p);
      const other = lang === 'en' ? 'th' : 'en';
      if (!text.includes(r.own[lang])) fail(`${how}: shown "${text}", expected its own line ("${r.own[lang]}")`);
      if (r.whole) {
        const sentence = (await p.locator('#messages .msg-system').last().locator('.msg-notice').innerText()).replace(/\s+/g, ' ').trim();
        if (sentence !== r.own[lang]) fail(`${how}: its sentence reads "${sentence}", expected exactly "${r.own[lang]}"`);
      }
      // One language: the notice is in the page's language and does not carry the other one's line.
      if (text.includes(r.own[other]) || (lang === 'en' ? /[฀-๿]/.test(text) : !/[฀-๿]/.test(text))) fail(`${how}: "${text}" is not in the page's language alone (${lang})`);
      if (text.includes(COPY.generic[lang]) || text.includes(r.sentence || SERVER(r.code))) fail(`${how}: shown the generic error or the server's sentence: "${text}"`);
      const all = await p.locator('#messages').innerText();
      if (all.includes(COPY.generic[lang])) fail(`${how}: the generic error is on the page`);
      if (!r.settles) {
        const seenAs = lines.get(text);
        if (seenAs && seenAs !== r.code) fail(`${r.code} and ${seenAs} show the same line`);
        if (r.locks && await p.locator('#sendBtn').isEnabled()) fail(`${how}: Send is still enabled`);
        lines.set(text, r.code);
        const retry = await p.locator(RETRY).count();
        if (retry !== (r.retry ? 1 : 0)) fail(`${how}: ${retry} Retry control(s), expected ${r.retry ? 1 : 0}`);
        // Refused before anything was stored: the question comes off the screen. Retry: it stays.
        const bubbles = await p.locator('#messages .msg-physician').count();
        if (bubbles !== (r.retry ? 2 : 1)) fail(`${how}: ${bubbles} physician bubbles, expected ${r.retry ? 2 : 1}`);
        const link = await p.locator('#messages .msg-system a[href]').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
        if (!same(link, r.link ? [r.link] : [])) fail(`${how}: links ${JSON.stringify(link)}, expected ${JSON.stringify(r.link ? [r.link] : [])}`);
        if (r.locks ? !(await p.locator('#input').isDisabled()) : await p.inputValue('#input') !== TYPED) fail(`${how}: the composer is ${r.locks ? 'not locked' : `left with "${await p.inputValue('#input')}"`}`);
      } else {
        if (await p.locator(RETRY).count()) fail(`${how}: Retry offered before the episode was read back`);
      }
    }
    for (const u of UNLISTED) for (const streamed of [false, true]) {
      const how = `${JSON.stringify(u.body)} (${streamed ? 'streamed done event' : `HTTP ${u.status}`})`;
      const { page: p } = await refuse(portal, u, streamed);
      const text = await noticeText(p);
      const want = u.want[lang];
      if (!want.test(text)) fail(`${how}: shown "${text}", expected ${want}`);
      const sent = typeof u.body.error === 'string' ? u.body.error : 'String must contain';
      if ((await p.locator('#messages').innerText()).includes(sent)) fail(`${how}: what the server wrote is on screen`);
      if (await p.locator('#messages .msg-system [data-content]').count()) fail(`${how}: the notice is marked data-content (stored data only)`);
      // Retry is found by its class, and named in the page's language alone. It is there only where sending the
      // same turn again can succeed; where it is not, the question is off the screen and back in the box.
      const retry = await p.locator(RETRY).evaluateAll((bs) => bs.map((b) => b.innerText.trim()));
      const wantRetry = u.retry ? [COPY.retry[lang]] : [];
      if (!same(retry, wantRetry)) fail(`${how}: Retry control(s) ${JSON.stringify(retry)}, expected ${JSON.stringify(wantRetry)}`);
      if (!u.retry && await p.inputValue('#input') !== TYPED) fail(`${how}: no Retry, and the box holds "${await p.inputValue('#input')}", expected the typed text back`);
      if (!u.retry && await p.locator('#messages .msg-physician').count() !== 1) fail(`${how}: no Retry, yet the refused question is still on screen`);
    }
    // The controls a refusal adds, at phone width: the consent link and Retry, floors and contrast.
    const consent = REFUSALS[0];
    const { page: c } = await refuse(portal, { status: consent.status, body: { error: SERVER(consent.code), code: consent.code } }, false, { phone: true });
    await assertControlFloors(c.locator('#messages .msg-system a[href="/dashboard"]'));
    await assertContrast(c, '#messages .msg-system a[href="/dashboard"]', 'consent link');
    await assertTextFloor(c.locator('#messages .msg-system').last());
    if (await c.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) fail('the consent refusal overflows sideways at phone width');
    await c.locator('#messages .msg-system a[href="/dashboard"]').click();
    await c.waitForURL(portal.origin + '/dashboard');
    const { page: f } = await refuse(portal, { status: 502, body: { error: 'x', code: 'rimpl_unavailable' } }, true, { phone: true });
    await assertControlFloors(f.locator(RETRY));
    await assertContrast(f, '#messages .msg-system .msg-act-btn span', 'Retry');
  },

  // Each code block has a copy button that copies the block's exact text.
  'portal-chat/code-copy': async ({ portal }) => {
    const SECOND = '  SELECT *\n\tFROM labs;';
    const STREAMED = 'Two blocks.\n\n```\n' + CODE + '\n```\n\nAnd:\n\n```sql\n' + SECOND + '\n```';
    chatApi(portal, (req, res) => stream(res, [STREAMED.slice(0, 40), STREAMED.slice(40)], doneBody(STREAMED), 300));
    const page = await openChat(portal);
    const clip = () => page.evaluate(() => navigator.clipboard.readText());
    await watchLive(page);
    const lang = await langOf(page);
    const NAMES = await namesOf(page);
    // The short "copied" state: the button's own mark, reading this language's word.
    const copiedState = async (p) => {
      await p.locator('.code-copy-btn.is-copied').waitFor({ timeout: 1000 });
      const text = (await p.locator('.code-copy-btn.is-copied').innerText()).trim();
      if (text !== COPY.copied[lang]) fail(`the copied state reads "${text}", expected "${COPY.copied[lang]}"`);
    };
    // Loaded history: one block, one button, by its accessible name.
    const button = byName(page, NAMES.codeCopy);
    if (await button.count() !== 1 || await page.locator('#messages pre').count() !== 1) fail(`${await button.count()} "${NAMES.codeCopy}" button(s) for ${await page.locator('#messages pre').count()} code block(s)`);
    await page.evaluate(() => navigator.clipboard.writeText('stale'));
    await button.click();
    await copiedState(page);
    if (await clip() !== CODE) fail(`the clipboard holds ${JSON.stringify(await clip())}, expected ${JSON.stringify(CODE)}`);
    await page.waitForFunction((said) => window.__live.some((t) => t.includes(said)), COPY.codeCopied[lang], { timeout: 2000 }).catch(() => fail('the copy was not announced through #chatLive'));
    await button.waitFor({ timeout: 4000 });   // the short "copied" state ends
    // A streamed reply: no button while it is written, one per block once it settles, each copying its own block.
    await send(page, 'show me');
    await page.locator('#messages .msg-streaming').waitFor();
    if (await page.locator('#messages .msg-streaming button').count()) fail('the reply being written has a button');
    await page.locator('#messages .msg-streaming').waitFor({ state: 'detached' });
    const last = page.locator('#messages .msg-assistant').last();
    if (await last.locator('pre').count() !== 2 || await last.locator('.code-copy-btn').count() !== 2) fail(`the settled reply has ${await last.locator('.code-copy-btn').count()} copy button(s) for ${await last.locator('pre').count()} blocks`);
    for (const [i, want] of [CODE, SECOND].entries()) {
      await last.locator('.code-copy-btn').nth(i).click();
      await settle(100);
      if (await clip() !== want) fail(`block ${i + 1}: the clipboard holds ${JSON.stringify(await clip())}, expected ${JSON.stringify(want)}`);
    }
    // The button is outside the part that scrolls sideways, and takes no part in the reply's Copy.
    const inside = await page.locator('#messages .code-copy-btn').evaluateAll((bs) => bs.filter((b) => b.closest('.md-scroll, pre')).length);
    if (inside) fail('a copy button sits inside the scrolling code');
    await assertContrast(page, '#messages .code-copy-btn', 'code copy');
    const dark = await openDark(portal, { phone: true });
    await assertContrast(dark, '#messages .code-copy-btn', 'code copy');
    await assertControlFloors(dark.locator('#messages .code-copy-btn'));
    await dark.locator('#messages .code-copy-btn').tap();
    await copiedState(dark);
    await assertContrast(dark, '#messages .code-copy-btn', 'code copy (copied)');
    await assertControlFloors(dark.locator('#messages .code-copy-btn'));
    if (await dark.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) fail('a code block overflows sideways at phone width');
    // A slow CDN: the markdown library is answered only once the history is on screen, so every reply is first
    // drawn as plain text. Each becomes markdown with its copy button, in place: no message twice, the rating and
    // its state kept, and the reader left where they had scrolled to.
    const PAIRS = 8;
    const late = ple();
    late.messages = Array.from({ length: PAIRS }, (_, i) => [
      { id: `q${i}`, role: 'physician', content: `คำถามที่ ${i + 1}`, refs: [], socratic_question: null, created_at: now(), client_turn_id: `k${i}` },
      { id: `a${i}`, role: 'assistant', content: REPLY, refs: [], socratic_question: null, created_at: now(), rating: i === 0 ? 'up' : null },
    ]).flat();
    chatApi(portal, null, { store: late });
    let drawnPlain = null;
    const slow = await portal.open(`/ple-chat?id=${ID}`, { holdCdn: async (url, held) => {
      if (!/\/marked\//.test(url)) return;
      await held.locator('#messages .msg-assistant').nth(PAIRS - 1).waitFor();
      drawnPlain = await held.evaluate(() => {
        const list = document.getElementById('messages');
        list.scrollTop = Math.round((list.scrollHeight - list.clientHeight) / 2);
        const top = list.getBoundingClientRect().top;
        const anchor = [...list.children].find((el) => el.getBoundingClientRect().bottom > top);
        anchor.setAttribute('data-anchor', '');
        return { pre: list.querySelectorAll('pre').length, fenced: list.querySelector('.msg-assistant').textContent.includes('```'), scrolled: list.scrollTop, offset: anchor.getBoundingClientRect().top - top };
      });
    } });
    if (!drawnPlain || drawnPlain.pre || !drawnPlain.fenced || drawnPlain.scrolled < 50) fail(`the slow-CDN control did not hold: the history was not on screen as plain text before the markdown library arrived (${JSON.stringify(drawnPlain)})`);
    const after = await slow.evaluate(() => {
      const list = document.getElementById('messages');
      const n = (sel) => list.querySelectorAll(sel).length;
      return { replies: n('.msg-assistant'), sent: n('.msg-physician'), pre: n('pre'), copy: n('.code-copy-btn'), chips: n('.ai-chip'), rows: n('.msg-actions'), thumbs: n('.msg-rate-btn'),
        fenced: [...list.querySelectorAll('.msg-assistant')].filter((b) => b.textContent.includes('```')).length,
        up: list.querySelector('.msg-assistant .msg-rate-btn[data-rating="up"]').getAttribute('aria-pressed'), pressed: n('.msg-rate-btn[aria-pressed="true"]'),
        offset: list.querySelector('[data-anchor]').getBoundingClientRect().top - list.getBoundingClientRect().top };
    });
    if (after.pre !== PAIRS || after.copy !== PAIRS || after.fenced) fail(`replies drawn before the markdown library arrived stayed plain text: ${after.pre} code block(s) and ${after.copy} copy button(s) for ${PAIRS} replies, ${after.fenced} still showing their fence`);
    if (after.replies !== PAIRS || after.sent !== PAIRS || after.chips !== PAIRS || after.rows !== PAIRS || after.thumbs !== 2 * PAIRS) fail(`the late markdown redraw changed the conversation: ${JSON.stringify(after)}`);
    if (after.up !== 'true' || after.pressed !== 1) fail(`the late markdown redraw lost a reply's rating: ${JSON.stringify(after)}`);
    if (Math.abs(after.offset - drawnPlain.offset) > 2) fail(`the late markdown redraw moved the reader: the message at the top of the list went from ${drawnPlain.offset.toFixed(1)}px to ${after.offset.toFixed(1)}px`);
    await slow.locator('#messages .code-copy-btn').first().click();
    await settle(100);
    if (await slow.evaluate(() => navigator.clipboard.readText()) !== CODE) fail('a copy button added by the late markdown redraw does not copy its block');
  },

  // Thumbs up and thumbs down under each stored reply, against a stub of the spec's contract (#545):
  //   PUT    /ples/:id/messages/:messageId/rating  { "rating": "up" | "down" }  -> 200 { "rating": … }
  //   DELETE /ples/:id/messages/:messageId/rating                               -> 204
  //   only an assistant message of that PLE, anything else 404; an invalid body 400;
  //   GET /ples/:id carries rating: "up" | "down" | null on each assistant message.
  'portal-chat/reply-rating': async ({ portal }) => {
    const store = ple();
    const calls = [];
    let failing = false;
    const contract = (req, res, path) => {
      const m = /^\/ples\/([^/]+)\/messages\/([^/]+)\/rating$/.exec(path);
      if (!m) return false;
      calls.push({ method: req.method, path, body: req.body });
      if (failing) { json(res, 500, { error: 'Database error' }); return true; }
      const msg = m[1] === ID && store.messages.find((x) => x.id === m[2] && x.role === 'assistant');
      if (!msg || !['PUT', 'DELETE'].includes(req.method)) { json(res, 404, { error: 'Not found' }); return true; }
      if (req.method === 'DELETE') { msg.rating = null; res.writeHead(204).end(); return true; }
      if (!req.body || !['up', 'down'].includes(req.body.rating) || Object.keys(req.body).length !== 1) { json(res, 400, { error: 'Invalid rating' }); return true; }
      msg.rating = req.body.rating;
      json(res, 200, { rating: msg.rating });
      return true;
    };
    const api = () => chatApi(portal, (req, res) => {
      // A new stored turn: its reply gets a message row, so it can be rated.
      store.messages.push({ id: 'm8', role: 'physician', content: req.body.message, refs: [], socratic_question: null, created_at: now(), client_turn_id: req.body.client_turn_id });
      store.messages.push({ id: 'm9', role: 'assistant', content: 'A streamed reply.', refs: [], socratic_question: null, created_at: now(), rating: null });
      return stream(res, ['A streamed ', 'reply.'], doneBody('A streamed reply.'), 200);
    }, { store, over: contract });
    const RATING = `/ples/${ID}/messages/m2/rating`;
    const pressed = (page, bubble = 0) => page.locator('#messages .msg-assistant').nth(bubble).locator('.msg-rate-btn').evaluateAll((bs) => bs.map((b) => `${b.dataset.rating}:${b.getAttribute('aria-pressed')}`).join(' '));
    const expectState = async (page, want, when, bubble) => { await settle(250); const got = await pressed(page, bubble); if (got !== want) fail(`${when}: the thumbs read "${got}", expected "${want}"`); };
    const expectCall = (want, when) => { const got = calls.splice(0); if (!same(got, want)) fail(`${when}: the page sent ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`); };
    const NONE = 'up:false down:false', UP = 'up:true down:false', DOWN = 'up:false down:true';

    api();
    let page = await openChat(portal);
    const lang = await langOf(page);
    const NAMES = await namesOf(page);
    const thumbs = page.locator('#messages .msg-assistant').first().locator('.msg-rate-btn');
    if (await thumbs.count() !== 2 || await byName(page, NAMES.up).count() !== 1 || await byName(page, NAMES.down).count() !== 1) fail('a stored reply needs one thumbs-up and one thumbs-down button, named');
    const beside = await page.locator('#messages .msg-assistant').first().locator('.msg-actions > *').evaluateAll((els) => els.map((e) => (e.getAttribute('aria-label') || e.innerText).trim()));
    if (!same(beside, [NAMES.copy, NAMES.report, NAMES.up, NAMES.down])) fail(`the reply's action row reads ${JSON.stringify(beside)}`);
    await expectState(page, NONE, 'loaded with no rating');
    // Set.
    await byName(page, NAMES.up).click();
    await expectState(page, UP, 'after thumbs up');
    expectCall([{ method: 'PUT', path: RATING, body: { rating: 'up' } }], 'set');
    // Thumbs down opens no form.
    await byName(page, NAMES.down).click();
    await expectState(page, DOWN, 'after thumbs down');
    expectCall([{ method: 'PUT', path: RATING, body: { rating: 'down' } }], 'change');
    if (await page.locator('.modal-overlay, [role=dialog], #messages form, #messages textarea').count()) fail('thumbs down opened a form');
    // Restored from the message list after a reload.
    page = await openChat(portal);
    await expectState(page, DOWN, 'after a reload');
    expectCall([], 'reload');
    // Remove: pressing the pressed thumb.
    await byName(page, NAMES.down).click();
    await expectState(page, NONE, 'after pressing the pressed thumb');
    expectCall([{ method: 'DELETE', path: RATING, body: null }], 'remove');
    page = await openChat(portal);
    await expectState(page, NONE, 'after a reload with the rating removed');
    // A failed call puts the previous state back and says so: on set, on change and on remove.
    const toastSays = async (when) => {
      const t = page.locator('.toast', { hasText: COPY.ratingFailed[lang] });
      await t.first().waitFor({ timeout: 2000 }).catch(() => fail(`${when}: no message told the physician the rating was not saved`));
      if (await t.first().getAttribute('role') !== 'alert') fail(`${when}: the failure message is not an alert`);
      await assertTextFloor(t.first());
      await assertContrast(page, '.toast', 'rating failure message', { deep: true });
      await page.evaluate(() => document.querySelectorAll('.toast').forEach((n) => n.remove()));
    };
    failing = true;
    await byName(page, NAMES.up).click();
    await toastSays('failed set');
    await expectState(page, NONE, 'after a failed set');
    expectCall([{ method: 'PUT', path: RATING, body: { rating: 'up' } }], 'failed set');
    failing = false;
    await byName(page, NAMES.up).click();
    await expectState(page, UP, 'set again');
    calls.length = 0;
    failing = true;
    await byName(page, NAMES.down).click();
    await toastSays('failed change');
    await expectState(page, UP, 'after a failed change');
    expectCall([{ method: 'PUT', path: RATING, body: { rating: 'down' } }], 'failed change');
    await byName(page, NAMES.up).click();
    await toastSays('failed remove');
    await expectState(page, UP, 'after a failed remove');
    expectCall([{ method: 'DELETE', path: RATING, body: null }], 'failed remove');
    failing = false;
    if (store.messages[1].rating !== 'up') fail(`the stub holds ${store.messages[1].rating}, expected up`);
    // A rated older reply keeps its row visible; a streamed reply gets its thumbs when `done` gives its id.
    const posted = api();
    page = await openChat(portal);
    await send(page, 'next');
    await page.locator('#messages .msg-streaming').waitFor();
    if (await page.locator('#messages .msg-streaming .msg-rate-btn').count()) fail('the reply being written already has thumbs');
    await page.locator('#messages .msg-streaming').waitFor({ state: 'detached' });
    await page.mouse.move(5, 5);
    const older = await page.locator('#messages .msg-assistant').first().locator('.msg-actions').evaluate((n) => getComputedStyle(n).opacity);
    if (older !== '1') fail(`a rated reply's action row has opacity ${older} once a newer reply arrives`);
    await page.locator('#messages .msg-assistant').last().locator('.msg-rate-btn[data-rating="down"]').click();
    await expectState(page, DOWN, 'the streamed reply, after thumbs down', 1);
    expectCall([{ method: 'PUT', path: `/ples/${ID}/messages/m9/rating`, body: { rating: 'down' } }], 'the streamed reply');
    if (Object.keys(posted[0]).sort().join() !== 'client_turn_id,language,message,stream') fail(`the turn carried ${JSON.stringify(posted[0])}`);
    // A reply with no message row cannot be rated.
    chatApi(portal, (req, res) => json(res, 200, doneBody('No row.', null)), { over: contract });
    const bare = await openChat(portal);
    await send(bare, 'next');
    await bare.locator('#messages').getByText('No row.').waitFor();
    if (await bare.locator('#messages .msg-assistant').last().locator('.msg-rate-btn').count()) fail('a reply with no message id offers thumbs');
    // Floors and contrast, pressed and not, light and dark, at phone width.
    api();
    const phone = await openChat(portal, { phone: true });
    await assertControlFloors(phone.locator('#messages .msg-rate-btn'));
    await assertContrast(phone, '#messages .msg-rate-btn', 'thumbs');
    const dark = await openDark(portal, { phone: true });
    await assertControlFloors(dark.locator('#messages .msg-rate-btn'));
    await assertContrast(dark, '#messages .msg-rate-btn', 'thumbs');
    if (await dark.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) fail('the action row overflows sideways at phone width');
    // The failure message at 375px and 320px: Thai body size, and over no text and no control of the page.
    for (const [width, height] of [[375, 667], [320, 568]]) {
      failing = false;
      store.messages[1].rating = null;
      const p = await openChat(portal, { phone: true });
      if (width !== 375) {
        await p.setViewportSize({ width, height });
        await p.reload({ waitUntil: 'load' });
        await p.locator('.msg-assistant').first().waitFor();
      }
      await p.fill('#input', 'ข้อความที่กำลังพิมพ์');
      failing = true;
      await p.locator('#messages .msg-rate-btn').first().tap();
      const t = p.locator('.toast', { hasText: COPY.ratingFailed[lang] });
      await t.waitFor({ timeout: 2000 });
      await settle(350);   // its slide-in
      await assertTextFloor(t);
      const under = await t.evaluate((toast) => {
        const tr = toast.getBoundingClientRect();
        const hit = [];
        // What of an element is on screen: its box cut by every scrolling or clipping ancestor.
        const visibleRect = (n) => {
          let r = n.getBoundingClientRect();
          let box = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
          for (let a = n.parentElement; a; a = a.parentElement) {
            if (getComputedStyle(a).overflow === 'visible') continue;
            const c = a.getBoundingClientRect();
            box = { left: Math.max(box.left, c.left), top: Math.max(box.top, c.top), right: Math.min(box.right, c.right), bottom: Math.min(box.bottom, c.bottom) };
          }
          return box;
        };
        for (const n of document.querySelectorAll('body *')) {
          if (toast.contains(n) || n.contains(toast) || n.closest('.sr-only, svg')) continue;
          const text = [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()) || /^(TEXTAREA|INPUT)$/.test(n.tagName);
          if (!text && !n.matches('button, a[href], summary')) continue;
          if (!n.getClientRects().length || !n.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || n.closest('[inert]')) continue;
          const r = visibleRect(n);
          if (r.right - r.left > 1 && r.bottom - r.top > 1 && r.left < tr.right - 1 && tr.left < r.right - 1 && r.top < tr.bottom - 1 && tr.top < r.bottom - 1) hit.push(n.id || n.className || n.tagName);
        }
        return { hit, box: [Math.round(tr.left), Math.round(tr.top), Math.round(tr.right), Math.round(tr.bottom)], vw: window.innerWidth, vh: window.innerHeight, sideways: document.documentElement.scrollWidth - window.innerWidth };
      });
      if (under.hit.length) fail(`at ${width}px the failure message (${under.box}) lies over ${[...new Set(under.hit)].slice(0, 4).join(', ')}`);
      if (under.box[0] < 0 || under.box[2] > under.vw || under.box[3] > under.vh || under.sideways > 0) fail(`at ${width}px the failure message (${under.box}) leaves the ${under.vw}x${under.vh} screen`);
      await assertControlFloors(p.locator('#input'));
      await assertControlFloors(p.locator('#sendBtn'));
    }
    failing = false;
  },

  // Each AI reply has a Copy action that copies its text; the whole action row meets the floors.
  'portal-chat/reply-copy': async ({ portal }) => {
    chatApi(portal, (req, res) => stream(res, ['Second ', 'reply.'], doneBody('Second reply.'), 150));
    const page = await openChat(portal);
    const clip = () => page.evaluate(() => navigator.clipboard.readText());
    const lang = await langOf(page);
    const NAMES = await namesOf(page);
    await page.evaluate(() => navigator.clipboard.writeText('stale'));
    await byName(page, NAMES.copy).click();
    await page.locator('.toast', { hasText: COPY.copied[lang] }).waitFor({ timeout: 2000 });
    if (await clip() !== REPLY) fail(`Copy put ${JSON.stringify(await clip())} on the clipboard, expected the reply as written`);
    // A new reply gets its own Copy, which copies that reply.
    await send(page, 'and then?');
    await page.locator('#messages .msg-assistant').nth(1).locator('.msg-actions').waitFor();   // the settled reply, not the one being written
    await page.locator('#messages').getByText('Second reply.').waitFor();
    if (await byName(page, NAMES.copy).count() !== 2) fail(`${await byName(page, NAMES.copy).count()} Copy buttons for two replies`);
    await page.locator('#messages .msg-assistant').last().getByRole('button', { name: NAMES.copy, exact: true }).click();
    await settle(150);
    if (await clip() !== 'Second reply.') fail(`the second Copy put ${JSON.stringify(await clip())} on the clipboard`);
    // The physician's own message offers nothing.
    if (await page.locator('#messages .msg-physician button, #messages .msg-physician a').count()) fail('a physician message has a control');
    // The whole row (Copy, Report, thumbs up, thumbs down) at phone width: text size, touch target, contrast.
    for (const open of [openChat, openDark]) {
      const phone = await open(portal, { phone: true });
      const row = phone.locator('#messages .msg-assistant .msg-actions .msg-act-btn');
      if (await row.count() !== 4) fail(`the action row holds ${await row.count()} controls at phone width, expected Copy, Report and two thumbs`);
      await assertControlFloors(row);
      await assertContrast(phone, '#messages .msg-assistant .msg-actions .msg-act-btn, #messages .msg-assistant .msg-actions .msg-act-btn span', 'action row');
      if (await phone.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) fail('the action row overflows sideways at phone width');
    }
  },
};

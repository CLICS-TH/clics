// Portal chat (/ple-chat). Rows: docs/convention-checklist.md, ids portal-chat/*.
import { PENDING } from '../lib/checklist.mjs';
import { json, stream } from '../lib/portal.mjs';
import { assertControlFloors } from '../lib/floors.mjs';

const ID = 'conv';
const REPLY = 'Consider the time course first.\n\n```\nqSOFA >= 2\n```';
const ple = () => ({
  id: ID, status: 'active', title: 'Convention check', turn_count: 1, token_count: 0,
  transcript: { used: 1, limit: 100, pct: 1, warn: false },
  messages: [
    { id: 'm1', role: 'physician', content: 'ผู้ป่วยชาย 60 ปี ไข้และสับสน', refs: [], socratic_question: null, created_at: new Date().toISOString(), client_turn_id: 'k1' },
    { id: 'm2', role: 'assistant', content: REPLY, refs: [], socratic_question: null, created_at: new Date().toISOString() },
  ],
});
const doneBody = (content) => ({ content, refs: [], socratic_question: null, message_id: 'm9', turn_count: 2, token_count: 0 });

// The stub API for one chat page: GET the PLE, and POST a turn answered by `reply` (or a short JSON reply).
// Returns the list of turns posted, so a check can see whether a key press sent one.
function chatApi(portal, reply) {
  const posted = [];
  portal.setApi(async (req, res, path) => {
    if (path === `/ples/${ID}` && req.method === 'GET') return json(res, 200, ple());
    if (path === `/ples/${ID}/message` && req.method === 'POST') {
      posted.push(req.body);
      return reply ? reply(req, res) : json(res, 200, doneBody('Noted.'));
    }
    return json(res, 200, {});
  });
  return posted;
}

async function openChat(portal, opts) {
  const page = await portal.open(`/ple-chat?id=${ID}`, opts);
  await page.locator('.msg-assistant').first().waitFor();
  return page;
}

// The box and Send, the two composer controls the checks name, at phone width against both floors.
async function composerFloors(portal) {
  const page = await openChat(portal, { phone: true });
  await assertControlFloors(page.locator('#input'));
  await assertControlFloors(page.locator('#sendBtn'));
}

const settle = (ms = 400) => new Promise((r) => setTimeout(r, ms));

// Controls inside `root`: buttons and fields, and links other than those in a reply's own text and references
// (a reply may cite a source). A focusable scroller around a wide code block or table is not a control.
// A root that matches nothing throws: an empty list would let a forbidden-control check pass after the markup
// it names is renamed.
async function controlsIn(page, root) {
  if (!(await page.locator(root).count())) throw new Error(`controls: ${root} matches no element, so its controls cannot be listed`);
  return page.locator(root).evaluateAll((roots) => roots.flatMap((r) => [...r.querySelectorAll('button, [role=button], a[href], input, select, textarea')])
    .filter((el) => !(el.tagName === 'A' && el.closest('.msg-assistant') && !el.closest('.msg-actions')))
    .map((el) => ({ tag: el.tagName, name: (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' '), inPhysician: !!el.closest('.msg-physician, .msg-user') })));
}

const ALLOWED_REPLY_ACTIONS = [/คัดลอก|copy/i, /รายงาน|report/i];
// The composer holds the box and Send; anything else in it is reported.
const beyondBoxAndSend = (controls) => controls.filter((c) => c.tag !== 'TEXTAREA' && !/send|ส่ง/i.test(c.name));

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
    const extra = controls.filter((c) => !c.inPhysician && !ALLOWED_REPLY_ACTIONS.some((re) => re.test(c.name)));
    if (extra.length) throw new Error(`a reply offers controls beyond Copy and Report: ${extra.map((c) => c.name || c.tag).join(', ')}`);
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
  // control but a reply's Copy and Report.
  'portal-chat/no-chat-chips': async ({ portal }) => {
    chatApi(portal);
    const page = await openChat(portal);
    await page.fill('#input', 'Thanks');
    await page.click('#sendBtn');
    await page.locator('#messages').getByText('Noted.').waitFor();
    await settle();
    const controls = await controlsIn(page, '#messages');
    const chips = controls.filter((c) => !ALLOWED_REPLY_ACTIONS.some((re) => re.test(c.name)));
    if (chips.length) throw new Error(`the conversation offers: ${chips.map((c) => c.name || c.tag).join(', ')}`);
  },

  'portal-chat/centred-column': PENDING,
  'portal-chat/thinking-indicator': PENDING,
  'portal-chat/code-copy': PENDING,
  'portal-chat/reply-rating': PENDING,
  'portal-chat/reply-copy': PENDING,
};

// Auditor AI discussion box (audit-dashboard, components/AuditorChatBox.tsx), on the auditor PLE page's reveal
// pane. Rows: docs/convention-checklist.md, ids auditor-discussion/*. It takes the Portal chat's conventions
// (checks/portal-chat.mjs); the request and the whole reply are unchanged.
import { assertControlFloors, assertTextFloor } from '../lib/floors.mjs';

const ID = 'conv';
const REPLY = 'The AI weighted the differential more heavily.\n\n- first point\n- second point';
const D = { d1: 3, d2: 3, d3: 3, d4: 3, d5: 3, d6: 3, d7: 3 };
const ple = () => ({
  messages: [
    { role: 'physician', content: 'ผู้ป่วยชาย 60 ปี ไข้และสับสน' },
    { role: 'assistant', content: 'Consider sepsis first.' },
  ],
  audit_score: { ...D, notes: '' },
  ai_evaluation: { composite_score: 72, ...D, domain_rationale: null, provenance: null },
});

function send(res, body, status = 200) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

// The stub API for the reveal pane: the PLE (submitted, AI score revealed), an earlier exchange, and a discuss
// call answered whole after `delayMs`. Returns the bodies posted to /discuss.
function discussionApi(dashboard, { delayMs = 0, history = true } = {}) {
  const posted = [];
  dashboard.setApi(async (req, res, path) => {
    if (path === `/auditor/ples/${ID}` && req.method === 'GET') return send(res, ple());
    if (path === `/auditor/ples/${ID}/discussion`) return send(res, history ? [{ role: 'auditor', content: 'ทำไม AI ให้คะแนนสูงกว่า' }, { role: 'assistant', content: REPLY }] : []);
    if (path === `/auditor/ples/${ID}/discuss` && req.method === 'POST') {
      posted.push(req.body);
      await new Promise((r) => setTimeout(r, delayMs));
      return send(res, { content: 'Noted: ' + (req.body?.message ?? '') });
    }
    return send(res, {});
  });
  return posted;
}

// Data hooks, not names: the names follow the interface language (#551).
const BOX = 'textarea[data-discussion-box]';
const SEND = 'button[data-discussion-send]';

async function openDiscussion(dashboard, opts = {}) {
  const page = await dashboard.open(`/auditor/ples/${ID}`, { role: 'auditor', ...opts });
  await page.locator(BOX).waitFor({ timeout: 15000 });
  return page;
}

// The composer's box and Send, the controls the checks name, at phone width against both floors.
async function composerFloors(dashboard) {
  const page = await openDiscussion(dashboard, { phone: true });
  await assertControlFloors(page.locator(BOX));
  await assertControlFloors(page.locator(SEND));
  await page.context().close();
}

const settle = (ms = 400) => new Promise((r) => setTimeout(r, ms));

export default {
  // The box grows with its text, up to a cap, inside one centred reading column.
  'auditor-discussion/composer-grows': async ({ dashboard }) => {
    discussionApi(dashboard);
    const page = await openDiscussion(dashboard);
    const box = page.locator(BOX);
    const before = (await box.boundingBox()).height;
    await box.click();
    for (let i = 0; i < 4; i++) { await page.keyboard.type('line ' + i); await page.keyboard.press('Shift+Enter'); }
    const after = (await box.boundingBox()).height;
    if (!(after > before + 20)) throw new Error(`the box did not grow: ${before}px -> ${after}px over 5 lines`);
    for (let i = 0; i < 12; i++) { await page.keyboard.type('more ' + i); await page.keyboard.press('Shift+Enter'); }
    const capped = (await box.boundingBox()).height;
    if (capped > 200) throw new Error(`the box grew to ${capped}px over 17 lines; it should stop at about six and scroll`);
    const column = await box.evaluate((el) => el.closest('.mx-auto')?.getBoundingClientRect().width ?? 0);
    if (!(column > 0 && column <= 780)) throw new Error(`the discussion is not one centred column of reading width (${column}px)`);
    await composerFloors(dashboard);
  },

  // Desktop Enter sends once and Shift+Enter adds a line; on a phone Enter adds a line and only Send sends. The
  // request body is exactly {message}.
  'auditor-discussion/enter-rule': async ({ dashboard }) => {
    const posted = discussionApi(dashboard);
    const page = await openDiscussion(dashboard);
    await page.locator(BOX).click();
    await page.keyboard.type('line one');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('line two');
    await settle();
    if (posted.length) throw new Error('Shift+Enter sent the question');
    const value = await page.inputValue(BOX);
    if (value !== 'line one\nline two') throw new Error(`Shift+Enter did not add a line: ${JSON.stringify(value)}`);
    await page.keyboard.press('Enter');
    await page.getByText('Noted: line one').waitFor({ timeout: 5000 });
    if (posted.length !== 1) throw new Error(`Enter sent ${posted.length} questions, expected 1`);
    if (JSON.stringify(posted[0]) !== JSON.stringify({ message: 'line one\nline two' })) throw new Error(`the request body changed: ${JSON.stringify(posted[0])}`);
    await page.context().close();

    const phone = await openDiscussion(dashboard, { phone: true });
    await phone.locator(BOX).tap();
    await phone.keyboard.type('line one');
    await phone.keyboard.press('Enter');
    await settle();
    if (posted.length !== 1) throw new Error('Enter sent the question on a phone');
    if (!(await phone.inputValue(BOX)).includes('\n')) throw new Error('Enter did not add a line on a phone');
    await assertControlFloors(phone.locator(SEND));
    await phone.locator(SEND).tap();
    await settle(800);
    if (posted.length !== 2) throw new Error(`the Send button sent ${posted.length - 1} questions, expected 1`);
  },

  // Each AI reply has a Copy control that copies that reply's text; the auditor's own messages have none.
  'auditor-discussion/reply-copy': async ({ dashboard }) => {
    discussionApi(dashboard);
    const page = await openDiscussion(dashboard, { phone: true });
    await page.evaluate(() => {
      window.__copied = [];
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__copied.push(t); } } });
    });
    const replies = page.locator('[data-msg="ai"]');
    const n = await replies.count();
    if (!n) throw new Error('no AI reply rendered');
    const copies = page.locator('[data-msg="ai"] button', { hasText: /คัดลอก|Copy/ });
    if ((await copies.count()) !== n) throw new Error(`${await copies.count()} Copy controls for ${n} AI replies`);
    if (await page.locator('[data-msg="auditor"] button').count()) throw new Error("the auditor's own message offers a control");
    await assertControlFloors(copies);
    await copies.first().tap();
    await settle();
    const copied = await page.evaluate(() => window.__copied);
    if (copied.length !== 1 || copied[0] !== REPLY) throw new Error(`Copy wrote ${JSON.stringify(copied)}, expected the reply's text`);
    if (!/คัดลอกแล้ว|Copied/.test(await copies.first().innerText())) throw new Error('Copy did not say it copied');
  },

  // From send until the (delayed, whole) reply arrives a thinking indicator shows, announced by exactly one live
  // region that exists before the send (a region created with its text is often never read).
  'auditor-discussion/thinking-indicator': async ({ dashboard }) => {
    discussionApi(dashboard, { delayMs: 1500, history: false });
    const page = await openDiscussion(dashboard);
    const regions = () => page.locator('[aria-live=polite], [aria-live=assertive], [role=status], [role=alert]')
      .evaluateAll((els) => els.filter((e) => /Thinking|กำลังคิด/.test(e.textContent)).length);
    const liveBefore = await page.locator('[data-discussion-live][aria-live=polite]').count();
    if (liveBefore !== 1) throw new Error(`expected one polite live region before sending, found ${liveBefore}`);
    await page.fill(BOX, 'Why?');
    await page.locator(SEND).click();
    const indicator = page.locator('[data-thinking]');
    await indicator.waitFor({ timeout: 1000 });
    await assertTextFloor(indicator);
    if ((await regions()) !== 1) throw new Error(`the wait is announced by ${await regions()} live regions, expected 1`);
    await settle(600);
    if (!(await indicator.count())) throw new Error('the thinking indicator left before the reply arrived');
    await page.getByText('Noted: Why?').waitFor({ timeout: 5000 });
    if (await indicator.count()) throw new Error('the thinking indicator stayed after the reply arrived');
    if (await regions()) throw new Error('a live region still announces thinking after the reply arrived');
  },
};

// Start screen (the signed-in home, /dashboard). Rows: docs/convention-checklist.md, ids start-screen/*.
import { json } from '../lib/portal.mjs';
import { assertControlFloors, assertTextFloor, assertTouchTarget } from '../lib/floors.mjs';
import { USER, shellApi, openSignedIn } from './portal-shell.mjs';

const settle = (ms = 250) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => { throw new Error(msg); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// The stub backend of the start screen. `create(req, res)` answers POST /ples (default: a new PLE); returns the
// list of bodies posted there, and every request seen.
function startApi(portal, { create, me, pilot = false } = {}) {
  const posted = [];
  const seen = shellApi(portal, { me, over: (req, res, path) => {
    if (path === '/auth/pilot-mode') { json(res, 200, { pilot_test_mode: pilot }); return true; }
    if (path === '/auth/consent' && req.method === 'POST') { json(res, 200, { ok: true, consented_at: '2026-12-01T00:00:00Z' }); return true; }
    if (path === '/ples' && req.method === 'POST') {
      posted.push(req.body);
      if (create) create(req, res); else json(res, 200, { id: 'new-1' });
      return true;
    }
  } });
  return { posted, seen };
}
async function openStart(portal, opts) {
  const page = await openSignedIn(portal, '/dashboard', opts);
  await page.locator('#complaint').waitFor();
  return page;
}
// Type past what the field's maxlength lets a keyboard do, as a paste from a script or an old browser would.
const setBox = (page, text) => page.locator('#complaint').evaluate((n, v) => { n.value = v; n.dispatchEvent(new Event('input', { bubbles: true })); }, text);
const errorText = async (page) => (await page.locator('#startError').innerText()).replace(/\s+/g, ' ').trim();
// Press Send and wait for the server's answer to be on the page.
async function sendAndWait(page, posted) {
  const before = posted.length;
  await page.click('#startBtn');
  while (posted.length === before) await settle(20);
  await page.waitForFunction(() => document.getElementById('startError').textContent.trim() && !document.getElementById('startBtn').disabled);
}

// Every refusal POST /ples can answer with (backend routes/ples.js and middleware/auth.js), as the server sends it.
const REFUSALS = [
  { code: 'consent_required', status: 403, error: 'Informed consent required before starting a session.' },
  { code: 'identity_verification_required', status: 403, error: 'Identity verification is required before starting a session.', link: '/identity' },
  { code: 'identity_check_unavailable', status: 503, error: 'Could not verify your identity right now. Please try again.' },
  { code: 'budget_exceeded', status: 403, error: 'AI usage budget exceeded.', reason: 'cost' },
  { code: 'ple_limit_reached', status: 403, error: 'You have completed all 3 PLEs for this study.', link: '/lpdp' },
  { code: 'pending', status: 403, error: 'Account pending approval' },
  { code: 'deactivated', status: 403, error: 'Account deactivated. Contact an administrator.' },
];

export default {
  // A centred greeting over one message box; sending creates the PLE and opens its chat.
  'start-screen/greeting-composer': async ({ portal }) => {
    let answer = null;
    const { posted } = startApi(portal, { create: (req, res) => (answer ? json(res, answer.status, answer.body) : json(res, 200, { id: 'new-1' })) });
    const page = await openStart(portal);
    const look = await page.evaluate(() => {
      const h = document.querySelector('main h1');
      const s = getComputedStyle(h);
      const mid = (n) => { const r = n.getBoundingClientRect(); return r.left + r.width / 2; };
      return { text: h.textContent, size: parseFloat(s.fontSize), weight: Number(s.fontWeight), align: s.textAlign, serif: /Trirong|serif/i.test(s.fontFamily),
        off: Math.abs(mid(h) - mid(document.querySelector('.composer'))), above: h.getBoundingClientRect().bottom <= document.getElementById('complaint').getBoundingClientRect().top,
        boxes: document.querySelectorAll('main textarea, main input[type=text]').length, max: document.getElementById('complaint').getAttribute('maxlength'),
        label: document.getElementById('complaint').labels.length, send: document.getElementById('startBtn').getAttribute('aria-label'), alert: document.getElementById('startError').getAttribute('role'),
        cards: document.querySelectorAll('main .stat-card, main .conv-row, main #pleList').length };
    });
    if (!look.text.includes('แพทย์ ทดสอบ')) fail(`the greeting reads "${look.text}"`);
    if (look.size < 24 || look.weight < 600 || look.align !== 'center' || look.off > 2 || !look.above) fail(`the greeting is not a centred display heading over the box: ${JSON.stringify(look)}`);
    if (look.boxes !== 1 || look.max !== '500' || !look.label) fail(`expected one labelled message box with maxlength 500: ${JSON.stringify(look)}`);
    if (!look.send || !(await page.locator('#startBtn').isVisible()) || look.alert !== 'alert') fail('Send needs a visible button with an accessible name, and refusals a role=alert region');
    if (look.cards) fail('the start screen still carries the old home page list or statistics');
    // The live counter, and a box that grows with its text.
    const h0 = (await page.locator('#complaint').boundingBox()).height;
    await page.fill('#complaint', 'abc');
    if (await page.locator('#startCount').innerText() !== '3/500') fail(`the counter reads ${await page.locator('#startCount').innerText()} after 3 characters`);
    await page.fill('#complaint', 'บรรทัด\n'.repeat(5));
    if ((await page.locator('#complaint').boundingBox()).height <= h0) fail('the box did not grow with five lines');
    // Empty, and over 500: refused on the page, nothing sent.
    for (const text of ['', '   \n ']) {
      await setBox(page, text);
      await page.click('#startBtn');
      if (!(await errorText(page))) fail('an empty box was not refused on screen');
    }
    await setBox(page, 'ก'.repeat(501));
    if (await page.locator('#startCount').innerText() !== '501/500') fail('the counter does not show 501 characters');
    await page.click('#startBtn');
    const tooLong = await errorText(page);
    if (!/500/.test(tooLong)) fail(`501 characters were refused with "${tooLong}"`);
    await settle();
    if (posted.length) fail(`an empty or over-long box sent ${posted.length} request(s)`);
    // Each refusal has its own bilingual line, and the actionable ones lead somewhere.
    const lines = new Map();
    for (const r of REFUSALS) {
      answer = { status: r.status, body: { error: r.error, code: r.code, ...(r.reason ? { reason: r.reason } : {}) } };
      await page.fill('#complaint', 'ผู้ป่วยหญิง ไข้ 3 วัน');
      await sendAndWait(page, posted);
      const said = await errorText(page);
      if (!/[฀-๿]/.test(said) || !/[A-Za-z]{4}/.test(said)) fail(`${r.code}: "${said}" is not in both languages`);
      if (said === r.error) fail(`${r.code}: the server's English sentence was shown as is`);
      if (lines.has(said)) fail(`${r.code} and ${lines.get(said)} show the same message`);
      lines.set(said, r.code);
      if (r.link && await page.locator(`#startError a[href="${r.link}"]`).count() !== 1) fail(`${r.code}: no link to ${r.link}`);
      if (r.code === 'consent_required') {
        await page.locator('#consentBtn').waitFor();
        await page.evaluate(() => document.querySelector('.modal-overlay').close());
      }
      if (new URL(page.url()).pathname !== '/dashboard') fail(`${r.code}: the page left the start screen`);
    }
    // A validation refusal (zod), an unknown code with a sentence, and one with nothing readable.
    const odd = [
      [{ status: 400, body: { error: { formErrors: [], fieldErrors: { chief_complaint: ['String must contain at most 500 character(s)'] } } } }, /chief_complaint.*at most 500/],
      [{ status: 403, body: { error: 'Folder not found' } }, /^Folder not found$/],
      [{ status: 418, body: { code: 'teapot', error: 'A new refusal the page does not know.' } }, /^A new refusal the page does not know\.$/],
      [{ status: 500, body: { oops: true } }, /ไม่สำเร็จ/],
    ];
    for (const [a, want] of odd) {
      answer = a;
      await page.fill('#complaint', 'ผู้ป่วยหญิง ไข้ 3 วัน');
      await sendAndWait(page, posted);
      const said = await errorText(page);
      if (!want.test(said)) fail(`status ${a.status}: shown "${said}", expected ${want}`);
      lines.set(said, String(a.status));
    }
    for (const said of lines.keys()) if (/\[object Object\]|undefined/.test(said)) fail(`a refusal reads "${said}"`);
    // Desktop: Shift+Enter adds a line, Enter sends the same body master sent, and the chat opens.
    answer = null;
    posted.length = 0;
    await page.fill('#complaint', '  ผู้ป่วยชาย เจ็บหน้าอก');
    await page.locator('#complaint').press('Shift+Enter');
    await settle(150);
    if (posted.length || !(await page.locator('#complaint').inputValue()).endsWith('\n')) fail('Shift+Enter must add a line and send nothing');
    await page.locator('#complaint').press('Enter');
    await page.waitForURL(portal.origin + '/ple-chat?id=new-1');
    if (!same(posted, [{ chief_complaint: 'ผู้ป่วยชาย เจ็บหน้าอก' }])) fail(`POST /ples carried ${JSON.stringify(posted)}`);
    // Pilot Test Mode on: the chosen mode goes along.
    const pilot = startApi(portal, { pilot: true });
    const p2 = await openStart(portal);
    await p2.locator('#pilotMode').waitFor();
    await p2.selectOption('#pilotMode', 'socratic');
    await p2.fill('#complaint', 'case');
    await p2.click('#startBtn');
    await p2.waitForURL(portal.origin + '/ple-chat?id=new-1');
    if (!same(pilot.posted, [{ chief_complaint: 'case', socratic: true }])) fail(`pilot mode: POST /ples carried ${JSON.stringify(pilot.posted)}`);
    // The old address lands here.
    startApi(portal);
    const old = await openSignedIn(portal, '/ple-new');
    await old.waitForURL(portal.origin + '/dashboard');
    await old.locator('#complaint').waitFor();
    // No consent on file: the dialog is up, and nothing creates a PLE until it is saved.
    const none = startApi(portal, { me: { consented_at: null } });
    const fresh = await openStart(portal, { phone: true, user: { ...USER, consented_at: null } });
    const dialog = fresh.locator('.consent-card[role="dialog"][aria-modal="true"]');
    await dialog.waitFor();
    await setBox(fresh, 'ผู้ป่วยหญิง ไข้ 3 วัน');
    await fresh.evaluate(() => document.getElementById('startForm').requestSubmit());
    await settle();
    if (none.posted.length) fail('a PLE was created before consent was saved');
    await assertTextFloor(dialog);
    await assertTouchTarget(dialog.locator('input[type=checkbox]'));
    if (await dialog.locator('input[type=checkbox]').count() !== 4 || !(await fresh.locator('#consentBtn').isDisabled())) fail('the consent dialog must hold four boxes and a disabled button until all are ticked');
    for (const box of await dialog.locator('input[type=checkbox]').all()) await box.check();
    await assertControlFloors(fresh.locator('#consentBtn'));
    await fresh.click('#consentBtn');
    await dialog.waitFor({ state: 'detached' });
    const consent = none.seen.find((r) => r.path === '/auth/consent');
    if (!consent || !same(consent.body, { context: 'physician', version: 'physician-v1', checkboxes: { voluntary: true, no_patient_data: true, research_only: true, ai_expert_review: true } })) fail(`consent was saved as ${JSON.stringify(consent && consent.body)}`);
    // Phone: Enter is a new line, only the button sends; every control and line against the floors.
    await fresh.locator('#complaint').press('Enter');
    await settle(150);
    if (none.posted.length) fail('Enter sent the box on a touch screen');
    for (const sel of ['#complaint', '#startBtn']) await assertControlFloors(fresh.locator(sel));
    for (const sel of ['#greeting', '.start-sub', '.start-label', '#startHint']) await assertTextFloor(fresh.locator(sel));
    await assertTextFloor(fresh.locator('#startCount'), { micro: true });
    await fresh.click('#startBtn');
    await fresh.waitForURL(portal.origin + '/ple-chat?id=new-1');
    if (none.posted.length !== 1) fail('after consent the button did not create the PLE');
    // A refusal's line and its link, at phone width.
    startApi(portal, { create: (req, res) => json(res, 403, { error: 'x', code: 'identity_verification_required' }) });
    const small = await openStart(portal, { phone: true });
    await small.fill('#complaint', 'case');
    await small.click('#startBtn');
    await small.locator('#startError a').waitFor();
    await assertTextFloor(small.locator('#startError'));
    await assertControlFloors(small.locator('#startError a'));
    if (await small.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) fail('the start screen overflows sideways at phone width');
  },

  // Three sentence frames: a click fills the box and puts the caret on the first blank. It never sends.
  'start-screen/example-prompts': async ({ portal }) => {
    const { posted } = startApi(portal);
    const page = await openStart(portal);
    const chips = page.locator('main .start-chip');
    const frames = await chips.allInnerTexts();
    if (frames.length !== 3) fail(`${frames.length} example prompts, expected three`);
    for (const f of frames) {
      if (!/^[฀-๿]/.test(f) || !f.includes('___')) fail(`"${f}" is not a Thai sentence frame with blanks`);
      if (/\d/.test(f)) fail(`"${f}" carries a figure; a frame holds no patient data`);
    }
    if (new Set(frames).size !== 3) fail('two example prompts are the same');
    for (const [i, f] of frames.entries()) {
      await page.fill('#complaint', 'ข้อความเดิม');
      if (i === 1) { await chips.nth(i).focus(); await page.keyboard.press('Enter'); } else await chips.nth(i).click();
      const got = await page.evaluate(() => { const b = document.getElementById('complaint'); return { value: b.value, focused: document.activeElement === b, start: b.selectionStart, end: b.selectionEnd }; });
      if (got.value !== f || !got.focused) fail(`chip ${i + 1} left the box at "${got.value}" (focused: ${got.focused})`);
      if (got.start !== f.indexOf('___') || got.end !== got.start + 3) fail(`chip ${i + 1}: the caret is at ${got.start}-${got.end}, expected the first blank at ${f.indexOf('___')}`);
      if (await page.locator('#startCount').innerText() !== `${f.length}/500`) fail(`chip ${i + 1}: the counter did not follow`);
    }
    await settle(400);
    if (posted.length || new URL(page.url()).pathname !== '/dashboard') fail(`a chip sent the box (${posted.length} request(s), now on ${page.url()})`);
    // Typing replaces the selected blank.
    await page.keyboard.type('ชาย');
    if (await page.locator('#complaint').inputValue() !== frames[2].replace('___', 'ชาย')) fail('typing after a chip did not fill the first blank');
    const phone = await openStart(portal, { phone: true });
    await assertControlFloors(phone.locator('main .start-chip'));
    await assertTextFloor(phone.locator('.start-chips-label'));
    await phone.locator('main .start-chip').first().tap();
    await settle(300);
    if (posted.length || !(await phone.locator('#complaint').inputValue()).includes('___')) fail('phone: a chip tap must fill the box and send nothing');
    if (await phone.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) fail('the chips overflow sideways at phone width');
  },
};

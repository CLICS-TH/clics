// Start screen (the signed-in home, /dashboard). Rows: docs/convention-checklist.md, ids start-screen/*.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { json, PUBLIC } from '../lib/portal.mjs';
import { assertControlFloors, assertTextFloor, assertTouchTarget } from '../lib/floors.mjs';
import { USER, shellApi, openSignedIn, assertContrast, assertOneLanguage, langOf } from './portal-shell.mjs';

const settle = (ms = 250) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => { throw new Error(msg); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// The stub backend of the start screen. `create(req, res)` answers POST /ples (default: a new PLE); returns the
// list of bodies posted there, and every request seen.
function startApi(portal, { create, me, pilot = false, acceptability = null } = {}) {
  const posted = [];
  const seen = shellApi(portal, { me, over: (req, res, path) => {
    if (path === '/auth/pilot-mode') { json(res, 200, { pilot_test_mode: pilot }); return true; }
    if (path === '/ples/acceptability' && acceptability) { json(res, 200, acceptability); return true; }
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

// The approved consent wording, one line per element, in each language: physician-ui/protected-text.json,
// written from master by scripts/conventions/protected-text.mjs (`--check` fails on any byte that differs). A
// change to any character of a line is a change to the consent itself.
const CONSENT = JSON.parse(readFileSync(join(PUBLIC, '..', 'protected-text.json'), 'utf8')).texts.find((t) => t.id === 'consent').lines;
if (CONSENT.length !== 13) throw new Error(`the protected-text list holds ${CONSENT.length} consent lines, expected 13`);

const THAI = /[\u0E00-\u0E7F]/;
// A line the page wrote is in the page's language: Thai on a Thai page; on an English page, words and no Thai.
const inLanguage = (text, lang) => (lang === 'en' ? !THAI.test(text) && /[A-Za-z]{4}/.test(text) : THAI.test(text));
// The start screen's own words a row reads, as js/dashboard.js writes them.
const COPY = {
  generic: { th: 'เริ่มบทเรียนไม่สำเร็จ กรุณาลองใหม่', en: 'Could not start the episode. Please try again.' },
  blank: { th: /ช่องว่าง/, en: /\bblank\b/i },
};

const dark = { storage: { clics_theme: 'dark' } };
const isDark = (page) => page.evaluate(() => document.documentElement.getAttribute('data-theme') === 'dark');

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
    // The shown name (#564): with no display name, the registered name in the reader's language.
    const shownName = (await langOf(page)) === 'en' ? USER.full_name_en : USER.full_name_th;
    if (!look.text.endsWith(shownName)) fail(`the greeting reads "${look.text}", expected it to end with "${shownName}"`);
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
    // Each refusal has its own line, in the page's language, and the actionable ones lead somewhere.
    const lang = await langOf(page);
    const lines = new Map();
    for (const r of REFUSALS) {
      answer = { status: r.status, body: { error: r.error, code: r.code, ...(r.reason ? { reason: r.reason } : {}) } };
      await page.fill('#complaint', 'ผู้ป่วยหญิง ไข้ 3 วัน');
      await sendAndWait(page, posted);
      const said = await errorText(page);
      if (!inLanguage(said, lang)) fail(`${r.code}: "${said}" is not in the page's language (${lang})`);
      // The page's own line, never the server's sentence: not the same words, and not marked as stored content.
      if (said === r.error || await page.locator('#startError [data-content]').count()) fail(`${r.code}: the server's English sentence was shown as is`);
      if (lines.has(said)) fail(`${r.code} and ${lines.get(said)} show the same message`);
      lines.set(said, r.code);
      if (r.link && await page.locator(`#startError a[href="${r.link}"]`).count() !== 1) fail(`${r.code}: no link to ${r.link}`);
      await assertOneLanguage(page.locator('#startError'), `the ${r.code} line`);
      await assertContrast(page, '#startError', `the ${r.code} line`, { deep: true });
      if (r.code === 'consent_required') {
        await page.locator('#consentBtn').waitFor();
        await page.evaluate(() => document.querySelector('.modal-overlay').close());
      }
      if (new URL(page.url()).pathname !== '/dashboard') fail(`${r.code}: the page left the start screen`);
    }
    // A validation refusal (zod), an unknown code with a sentence, and one with nothing readable.
    // Each shows the Portal's own line, exactly, in the page's language: never the server's sentence or field names.
    const is = (line) => ({ test: (said) => said === line[lang], source: line[lang] });
    const odd = [
      [{ status: 400, body: { error: { formErrors: [], fieldErrors: { chief_complaint: ['String must contain at most 500 character(s)'] } } } }, is({ th: 'ข้อมูลที่ส่งไม่ผ่านการตรวจสอบ', en: 'The request was not accepted.' })],
      [{ status: 403, body: { error: 'Folder not found' } }, is({ th: 'ไม่พบโฟลเดอร์นี้', en: 'That folder was not found.' })],
      [{ status: 418, body: { code: 'teapot', error: 'A new refusal the page does not know.' } }, is(COPY.generic)],
      [{ status: 500, body: { error: 'ระบบขัดข้องภายใน' } }, is(COPY.generic)],
      [{ status: 500, body: { oops: true } }, is(COPY.generic)],
    ];
    for (const [a, want] of odd) {
      answer = a;
      await page.fill('#complaint', 'ผู้ป่วยหญิง ไข้ 3 วัน');
      await sendAndWait(page, posted);
      const said = await errorText(page);
      if (!want.test(said)) fail(`status ${a.status}: shown "${said}", expected "${want.source}"`);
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
    // The limits: one character creates, and so do exactly 500 (501 was refused above).
    for (const text of ['ก', 'ก'.repeat(499) + 'ข']) {
      const edge = startApi(portal);
      const p = await openStart(portal);
      await p.fill('#complaint', text);
      if (await p.locator('#startCount').innerText() !== `${text.length}/500`) fail(`the counter reads ${await p.locator('#startCount').innerText()} at ${text.length} characters`);
      await p.click('#startBtn');
      await p.waitForURL(portal.origin + '/ple-chat?id=new-1', { timeout: 5000 }).catch(() => fail(`${text.length} character(s) did not create a PLE`));
      if (!same(edge.posted, [{ chief_complaint: text }])) fail(`${text.length} character(s): POST /ples carried ${JSON.stringify(edge.posted).slice(0, 120)}`);
    }
    // Pilot Test Mode on: the chosen mode goes along.
    const pilot = startApi(portal, { pilot: true });
    const p2 = await openStart(portal);
    await p2.locator('#pilotMode').waitFor();
    // The mode list is a field like the others: the field border, a radius, ink on the canvas, Thai body size.
    const field = await p2.evaluate(() => {
      const probe = document.createElement('div');
      probe.style.cssText = 'border:1px solid var(--field-border);background:var(--canvas);color:var(--ink)';
      document.body.append(probe);
      const want = getComputedStyle(probe), s = getComputedStyle(document.getElementById('pilotMode'));
      const got = { border: s.borderTopColor === want.borderTopColor && parseFloat(s.borderTopWidth) >= 1 && s.borderTopStyle === 'solid', radius: parseFloat(s.borderTopLeftRadius), bg: s.backgroundColor === want.backgroundColor, ink: s.color === want.color, size: parseFloat(s.fontSize) };
      probe.remove();
      return got;
    });
    if (!field.border || field.radius < 4 || !field.bg || !field.ink || field.size < 15.36) fail(`the pilot mode list is not styled as a field: ${JSON.stringify(field)}`);
    for (const p of [p2, await openStart(portal, dark)]) {
      await p.locator('#pilotMode').waitFor();
      await assertContrast(p, '#pilotMode, .start-pilot label', 'pilot mode');
    }
    const pilotPhone = await openStart(portal, { phone: true });
    await pilotPhone.locator('#pilotMode').waitFor();
    await assertControlFloors(pilotPhone.locator('#pilotMode'));
    if (await pilotPhone.locator('#pilotMode').evaluate((n) => parseFloat(getComputedStyle(n).fontSize)) < 15.36) fail('the pilot mode list is under the Thai body size at phone width');
    await assertTextFloor(pilotPhone.locator('.start-pilot label'));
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
    // No consent on file, dark theme: the dialog's contrast with its button enabled.
    startApi(portal, { me: { consented_at: null } });
    const night = await openStart(portal, { user: { ...USER, consented_at: null }, ...dark });
    if (!(await isDark(night))) fail('the start screen did not take the dark theme');
    for (const box of await night.locator('.consent-card input[type=checkbox]').all()) await box.check();
    await assertContrast(night, '.consent-card :is(p, h2, b, label, button)', 'consent dialog', { deep: true });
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
    // The approved wording, character for character, in the page's language: each element shows its line of
    // the list, in the list's order, and the dialog shows nothing else.
    const consentLang = await langOf(fresh);
    const wording = await dialog.evaluate((d) => {
      const shown = (n) => n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden';
      const part = (n) => (n.closest('.eyebrow') ? 'eyebrow' : n.closest('h2') ? 'title' : n.closest('.consent-point b') ? 'head' : n.closest('.consent-point p') ? 'body' : n.closest('label.consent-chk') ? 'check' : n.closest('#consentBtn') ? 'button' : 'elsewhere');
      return { lines: [...d.querySelectorAll('[data-protected]')].filter(shown).map((n) => ({ id: n.getAttribute('data-protected'), text: n.textContent, part: part(n) })), all: d.innerText.replace(/\s+/g, '') };
    });
    const partOf = (id) => (/-head$/.test(id) ? 'head' : /-body$/.test(id) ? 'body' : /check-/.test(id) ? 'check' : id.split('/')[1]);
    const approved = CONSENT.map((l) => ({ id: l.id, text: l[consentLang] ?? l.th, part: partOf(l.id) }));
    if (!same(wording.lines, approved)) {
      const at = approved.findIndex((l, i) => !same(l, wording.lines[i]));
      fail(`the consent dialog's line ${approved[at] ? approved[at].id : 'after the last'} reads ${JSON.stringify(wording.lines[at])}, the approved text is ${JSON.stringify(approved[at])}`);
    }
    if (wording.all !== approved.map((l) => l.text).join('').replace(/\s+/g, '')) fail(`the consent dialog shows text that is not an approved line: ${wording.all}`);
    await assertOneLanguage(dialog, 'the consent dialog');
    if (await dialog.locator('input[type=checkbox]').count() !== 4 || !(await fresh.locator('#consentBtn').isDisabled())) fail('the consent dialog must hold four boxes and a disabled button until all are ticked');
    for (const box of await dialog.locator('input[type=checkbox]').all()) await box.check();
    await assertControlFloors(fresh.locator('#consentBtn'));
    // Contrast: every line and control of the dialog, with its button enabled (the dark theme: above).
    await assertContrast(fresh, '.consent-card :is(p, h2, b, label, button)', 'consent dialog', { deep: true });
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
    await assertOneLanguage(small.locator('#startError'), 'the refusal line at phone width');
    if (await small.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) fail('the start screen overflows sideways at phone width');
    // The questionnaire prompt, when it is due: its lines and its link, at phone width and in both themes.
    const due = { eligible: true, completed_ples: 3, response: null };
    startApi(portal, { acceptability: due });
    const asked = await openStart(portal, { phone: true });
    await asked.locator('#acceptabilityPrompt a[href="/acceptability"]').waitFor();
    await assertTextFloor(asked.locator('#acceptabilityPrompt'));
    await assertControlFloors(asked.locator('#acceptabilityPrompt a'));
    await assertOneLanguage(asked.locator('#acceptabilityPrompt'), 'the questionnaire prompt');
    if (await asked.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) fail('the questionnaire prompt overflows sideways at phone width');
    // Contrast, light and dark: the whole start screen, typed and empty.
    for (const opts of [{}, dark]) {
      startApi(portal, { acceptability: due, pilot: true });
      const p = await openStart(portal, opts);
      if (await isDark(p) !== (opts === dark)) fail('the start screen did not take the theme asked for');
      await p.locator('#acceptabilityPrompt a').waitFor();
      await assertContrast(p, 'main :is(h1, p, label, textarea, select, button, a, span)', 'start screen', { deep: true });
      await p.fill('#complaint', 'ผู้ป่วยหญิง ไข้ 3 วัน');
      await assertContrast(p, '#complaint, #startBtn, #startCount', 'start screen box', { deep: true });
      await assertOneLanguage(p.locator('main'), 'the start screen');
    }
  },

  // Three sentence frames: a click fills the box and puts the caret on the first blank. It never sends.
  'start-screen/example-prompts': async ({ portal }) => {
    const { posted } = startApi(portal);
    const page = await openStart(portal);
    const chips = page.locator('main .start-chip');
    // A frame is read as it shows: the half in the page's language.
    const lang = await langOf(page);
    const frames = await chips.allInnerTexts();
    if (frames.length !== 3) fail(`${frames.length} example prompts, expected three`);
    for (const f of frames) {
      if (!(lang === 'en' ? /^[A-Za-z]/.test(f) && !THAI.test(f) : /^[฀-๿]/.test(f)) || !f.includes('___')) fail(`"${f}" is not a sentence frame with blanks in the page's language (${lang})`);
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
    // A frame with a blank left in it is refused with a line of its own, nothing is sent, and the caret goes
    // to the blank still open.
    const refusedBlank = async (when) => {
      await page.click('#startBtn');
      await settle(300);
      if (posted.length || new URL(page.url()).pathname !== '/dashboard') fail(`${when}: a frame with a blank was sent (${JSON.stringify(posted)})`);
      const said = await errorText(page);
      const at = await page.evaluate(() => { const b = document.getElementById('complaint'); return { focused: document.activeElement === b, picked: b.value.slice(b.selectionStart, b.selectionEnd), first: b.selectionStart === b.value.indexOf('___') }; });
      if (!COPY.blank[lang].test(said) || !inLanguage(said, lang) || /500|อาการสำคัญก่อน|chief complaint/i.test(said)) fail(`${when}: the refusal reads "${said}", expected a line about the blank left to fill, in the page's language (${lang})`);
      if (!at.focused || at.picked !== '___' || !at.first) fail(`${when}: the caret is not on the first blank left (${JSON.stringify(at)})`);
    };
    await refusedBlank('an untouched frame');
    // Typing replaces the selected blank.
    await page.keyboard.type('ชาย');
    if (await page.locator('#complaint').inputValue() !== frames[2].replace('___', 'ชาย')) fail('typing after a chip did not fill the first blank');
    if (frames[2].split('___').length > 2) await refusedBlank('a frame with one blank filled');
    await assertTextFloor(page.locator('#startError'));
    await assertOneLanguage(page.locator('#startError'), 'the blank-left refusal');
    // Every blank filled: it starts.
    await page.fill('#complaint', frames[2].replaceAll('___', 'ไข้'));
    await page.click('#startBtn');
    await page.waitForURL(portal.origin + '/ple-chat?id=new-1');
    if (!same(posted, [{ chief_complaint: frames[2].replaceAll('___', 'ไข้') }])) fail(`a filled frame: POST /ples carried ${JSON.stringify(posted)}`);
    posted.length = 0;
    for (const p of [await openStart(portal), await openStart(portal, dark)]) await assertContrast(p, 'main .start-chip, .start-chips-label', 'example prompts', { deep: true });
    const phone = await openStart(portal, { phone: true });
    await assertControlFloors(phone.locator('main .start-chip'));
    await assertTextFloor(phone.locator('.start-chips-label'));
    await phone.locator('main .start-chip').first().tap();
    await settle(300);
    if (posted.length || !(await phone.locator('#complaint').inputValue()).includes('___')) fail('phone: a chip tap must fill the box and send nothing');
    if (await phone.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) fail('the chips overflow sideways at phone width');
  },

  // The start screen holds no statistics; the two counts the old home page showed are on the progress page,
  // with the same meaning: Total = every PLE, Passed = status ple_pass or evaluated (backend lib/ple-status.js).
  'start-screen/counts-on-progress': async ({ portal }) => {
    // Five PLEs, two of them passed: the two numbers differ, and three statuses must not count as passed.
    const FIVE = ['evaluated', 'ple_pass', 'active', 'ple_fail', 'ended'].map((status, i) => ({ id: `c${i}`, title: `เคส ${i + 1}`, chief_complaint: 'x', folder_id: null, status, started_at: '2026-11-02T03:00:00Z' }));
    // `list: null` = GET /ples fails. `snapshots` = the scored episodes /ples/lpdp/me answers with.
    const api = ({ list = FIVE, snapshots = [] } = {}) => shellApi(portal, { data: { folders: [], ples: list || [] }, over: (req, res, path) => {
      if (path === '/ples/lpdp/me') { json(res, 200, { snapshots, held: 0 }); return true; }
      if (path === '/ples' && req.method === 'GET' && list === null) { json(res, 500, { error: 'Database error' }); return true; }
    } });
    const counts = async (page, when) => {
      await page.waitForFunction(() => { const t = document.getElementById('lpdpTotal'); return !!t && t.textContent.trim() !== '…'; }, null, { timeout: 5000 }).catch(() => fail(`${when}: /lpdp shows no Total count`));
      return page.evaluate(() => {
        const text = (id) => document.getElementById(id).textContent.trim();
        const seen = (id) => { const n = document.getElementById(id); return !!n && n.getClientRects().length > 0; };
        // Each label as it shows (the half in the page's language), and its English half whichever shows.
        return { total: text('lpdpTotal'), passed: text('lpdpPassed'), labels: [...document.querySelectorAll('#lpdpCounts .lpdp-count-label')].map((n) => n.innerText.trim()), english: [...document.querySelectorAll('#lpdpCounts .lpdp-count-label [data-lang="en"]')].map((n) => n.textContent),
          shown: seen('lpdpCounts'), note: seen('lpdpCountsNote'), noteText: document.getElementById('lpdpCountsNote').innerText.trim(), summary: seen('lpdpSummary'), empty: seen('noData'), lang: document.documentElement.lang === 'en' ? 'en' : 'th' };
      });
    };
    const fits = async (page, when) => {
      const got = await page.evaluate(() => ({ sideways: document.documentElement.scrollWidth - window.innerWidth,
        cut: [...document.querySelectorAll('#lpdpCounts .lpdp-count, #lpdpCounts p')].filter((n) => n.getClientRects().length && (n.scrollWidth > n.clientWidth + 1 || n.getBoundingClientRect().right > window.innerWidth + 0.5)).map((n) => n.id || n.className) }));
      if (got.sideways > 0 || got.cut.length) fail(`${when}: the counts overflow (page ${got.sideways}px sideways; cut: ${got.cut.join(', ') || 'none'})`);
    };
    // No scored episode yet: the counts are there all the same, beside the "no progress yet" notice.
    api();
    const first = await openSignedIn(portal, '/lpdp');
    const none = await counts(first, 'with no scored episode');
    if (!none.shown || none.total !== '5' || none.passed !== '2') fail(`with five PLEs, two passed and none scored, /lpdp shows Total ${none.total} and Passed ${none.passed} (shown: ${none.shown})`);
    if (none.note || !none.empty || none.summary) fail(`with no scored episode the page should show the counts and its "no progress yet" notice only: ${JSON.stringify(none)}`);
    // The two counts are named exactly as master named them: Total and Passed in English, their Thai labels in Thai.
    const COUNT_LABELS = { th: ['บทเรียนทั้งหมด', 'ผ่านแล้ว'], en: ['Total', 'Passed'] };
    if (!same(none.english, COUNT_LABELS.en)) fail(`the counts' English labels read ${JSON.stringify(none.english)}, expected ${JSON.stringify(COUNT_LABELS.en)}`);
    if (!same(none.labels, COUNT_LABELS[none.lang])) fail(`the count labels read ${JSON.stringify(none.labels)} in ${none.lang}, expected ${JSON.stringify(COUNT_LABELS[none.lang])}`);
    // Scored episodes: the same two numbers, above the latest score.
    api({ snapshots: [{ composite_score: 58, snapshot_at: '2026-11-02T03:00:00Z' }, { composite_score: 71, snapshot_at: '2026-11-09T03:00:00Z' }] });
    const scored = await counts(await openSignedIn(portal, '/lpdp'), 'with scored episodes');
    if (scored.total !== '5' || scored.passed !== '2' || !scored.summary || scored.note) fail(`with scored episodes /lpdp shows ${JSON.stringify(scored)}`);
    // A physician with no PLE reads 0 and 0: a real zero.
    api({ list: [] });
    const zero = await counts(await openSignedIn(portal, '/lpdp'), 'with no PLE');
    if (zero.total !== '0' || zero.passed !== '0' || zero.note) fail(`with no PLE /lpdp shows ${JSON.stringify(zero)}`);
    // The list did not load: unavailable, said in the page's language, and never a 0.
    api({ list: null });
    const down = await openSignedIn(portal, '/lpdp');
    const lost = await counts(down, 'with the PLE list failing');
    if (/\d/.test(lost.total + lost.passed) || !lost.note) fail(`with the PLE list failing /lpdp shows Total "${lost.total}" and Passed "${lost.passed}" (notice shown: ${lost.note}); a failure is unavailable, never a number`);
    if (!inLanguage(lost.noteText, lost.lang)) fail(`the unavailable notice reads "${lost.noteText}", expected the page's language (${lost.lang})`);
    // Contrast in both themes, the floors at phone width, and no sideways overflow down to 320px: loaded and failed.
    for (const list of [FIVE, null]) {
      const when = list ? 'loaded' : 'unavailable';
      for (const opts of [{}, dark]) {
        api({ list });
        const p = await openSignedIn(portal, '/lpdp', opts);
        await counts(p, when);
        if (await isDark(p) !== (opts === dark)) fail('/lpdp did not take the theme asked for');
        await assertContrast(p, '#lpdpCounts', `the counts (${when})`, { deep: true });
        await fits(p, `${when} at 1280px`);
      }
      api({ list });
      const phone = await openSignedIn(portal, '/lpdp', { phone: true });
      for (const width of [375, 320]) {
        if (width !== 375) { await phone.setViewportSize({ width, height: 568 }); await phone.reload({ waitUntil: 'load' }); }
        await counts(phone, `${when} at ${width}px`);
        await assertTextFloor(phone.locator('#lpdpCounts p:not([hidden])'));
        await assertOneLanguage(phone.locator('#lpdpCounts'), `the counts (${when}) at ${width}px`);
        await fits(phone, `${when} at ${width}px`);
      }
    }
    // The start screen itself carries none of it, and the profile console leads to the page that does.
    startApi(portal);
    const start = await openStart(portal);
    if (await start.locator('main :is(#heroStats, .stat-card, .lpdp-counts)').count()) fail('the start screen carries a statistics strip');
    if (await start.locator('#shellProfileMenu #shellLinks a[href="/lpdp"]').count() !== 1) fail('the profile console has no link to the progress page that holds the counts');
  },
};

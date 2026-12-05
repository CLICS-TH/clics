// Portal language (every Portal page but Booth). Rows: docs/convention-checklist.md, ids portal-language/*.
//
// The language is one value, `th` or `en`: <html lang> in the page, `clics_lang` on the device (js/lang.js).
// The scan below skips an element only when it is marked `data-content` (stored data, shown as stored) or
// `data-protected="<line id>"` with an id physician-ui/protected-text.json names.
import { createRequire } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { json, PORTAL_PAGES, PUBLIC } from '../lib/portal.mjs';
import { PENDING } from '../lib/checklist.mjs';
import { assertTextFloor, assertTouchTarget, FLOORS } from '../lib/floors.mjs';
import { watchContext, saveCapture, captureLines } from '../lib/capture.mjs';
import shellChecks, { USER, shellApi, openSignedIn, assertContrast } from './portal-shell.mjs';
import startChecks from './start-screen.mjs';
import chatChecks from './portal-chat.mjs';
import guestChecks from './guest-chat.mjs';

const settle = (ms = 250) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => { throw new Error(msg); };
const LANGS = ['th', 'en'];

// Paths hang off the lib's PUBLIC, not this file: the runner's self-test loads a copy of this file from a temp folder.
export const PROTECTED = JSON.parse(readFileSync(join(PUBLIC, '..', 'protected-text.json'), 'utf8'));
const LINES = new Map(PROTECTED.texts.flatMap((t) => t.lines.map((l) => [l.id, { ...l, page: t.page }])));
const SURVEY = createRequire(import.meta.url)(join(PUBLIC, '..', '..', 'backend', 'src', 'lib', 'acceptability.js'));
// The stacked-label detector, with its own unit controls (scripts/conventions/portal-language.test.mjs).
const { detector } = await import(pathToFileURL(join(PUBLIC, '..', '..', 'scripts', 'conventions', 'portal-language-detect.mjs')).href);
const DETECT = detector();
// The generator of the protected list (its digest, and the comparison with master's commit).
const PROTECTED_TEXT = await import(pathToFileURL(join(PUBLIC, '..', '..', 'scripts', 'conventions', 'protected-text.mjs')).href);
// The sha256 of what physician-ui/protected-text.json protects (protected-text.mjs digest()). The list and a
// page cannot be edited together unseen: a deliberate change to the approved wording changes this line too.
const PROTECTED_SHA256 = 'd0280c167e49eb0b254af590efff90a2b12b770edfa6356f0dbeb2db0787d18c';
const THAI_RE = /[\u0E00-\u0E7F]/;

// ---- the pages ----
// Every non-Booth page of PORTAL_PAGES, and the one page file that sits in a folder (PORTAL_PAGES lists the top
// level only). `query` opens the page on stored data; `ready` is an element the page shows once it has rendered.
const PLANS = {
  'index.html': { path: '/', ready: 'main' },
  'login.html': { ready: '#loginForm' },
  'forgot.html': { ready: 'form, .card' },
  'reset.html': { ready: '.card' },
  'invite.html': { query: '?token=t', ready: '.card' },
  'privacy.html': { ready: 'main' },
  'guest-chat.html': { ready: 'body > nav' },
  'manual.html': { ready: 'main' },
  'workshop.html': { ready: 'main' },
  'dashboard.html': { ready: '#complaint' },
  'ple-new.html': { redirects: '/dashboard' },
  'ple-chat.html': { query: '?id=p-th', ready: '.msg-assistant' },
  'ple-result.html': { query: '?id=p-eval', ready: '.score-display' },
  'ple-reflect.html': { query: '?id=p-ended', ready: '#content textarea' },
  'identity.html': { ready: 'main' },
  'payment.html': { ready: 'main' },
  'lpdp.html': { ready: '#lpdpTotal' },
  'acceptability.html': { ready: '#content input[type=radio]' },
};
const CALLBACK = { file: 'auth/callback.html', who: 'signed-out', path: '/auth/callback', ready: '.card' };

// Throws when a non-Booth page file has no plan, so a new page cannot go unscanned.
function pages() {
  const list = [];
  for (const [file, who] of Object.entries(PORTAL_PAGES)) {
    if (who === 'booth') continue;
    const plan = PLANS[file] || fail(`Portal page ${file} is not handled by scripts/conventions/checks/portal-language.mjs (PLANS)`);
    list.push({ file, who, path: (plan.path || '/' + file.replace(/\.html$/, '')) + (plan.query || ''), ...plan });
  }
  return [...list, CALLBACK];
}

// ---- stored data, as the backend would send it: Thai names, titles, complaints, messages ----
const TH_USER = { ...USER, full_name_th: 'แพทย์หญิง สมศรี ใจดี', full_name_en: 'Somsri Jaidee', email: 'somsri@conventions.test',
  specialty_name_th: 'อายุรศาสตร์', specialty_name_en: 'Internal Medicine', council_name_th: 'แพทยสภา', position: 'staff' };
const at = (day) => `2026-11-${String(day).padStart(2, '0')}T03:00:00Z`;
const UNTITLED = 'p-untitled';
const storedData = () => ({
  folders: [{ id: 'f1', name: 'หัวใจและหลอดเลือด' }, { id: 'f2', name: 'โรคติดเชื้อ' }],
  ples: [
    { id: 'p-th', title: 'ไข้สูงเฉียบพลันในผู้สูงอายุ', chief_complaint: 'ชายอายุ 72 ปี ไข้สูงและสับสนมา 2 วัน', folder_id: 'f2', status: 'active', started_at: at(2), turn_count: 2, token_count: 900 },
    { id: 'p-eval', title: 'เจ็บหน้าอกขณะออกแรง', chief_complaint: 'หญิงอายุ 58 ปี เจ็บแน่นหน้าอกเวลาเดินขึ้นบันได', folder_id: 'f1', status: 'evaluated', started_at: at(3), ended_at: at(3), composite_score: 78, turn_count: 9, token_count: 12000 },
    { id: 'p-ended', title: null, chief_complaint: 'เด็กชายอายุ 4 ปี ไอเรื้อรัง', folder_id: null, status: 'ended', started_at: at(4), ended_at: at(4), turn_count: 6, token_count: 8000 },
    { id: 'p-pass', title: 'ปวดท้องน้อยด้านขวา', chief_complaint: 'หญิงอายุ 24 ปี ปวดท้องน้อย', folder_id: null, status: 'ple_pass', started_at: at(5), ended_at: at(5), turn_count: 7, token_count: 11000 },
    // Nothing stored to name it by: the sidebar names it itself (js/shell.js untitled), which is interface text.
    { id: UNTITLED, title: null, chief_complaint: null, folder_id: null, status: 'ended', started_at: at(6), ended_at: at(6), turn_count: 3, token_count: 2000 },
  ],
});
const messages = () => [
  { id: 'm1', role: 'physician', content: 'ผู้ป่วยชายอายุ 72 ปี ไข้สูงและสับสนมา 2 วัน ควรคิดถึงอะไรก่อน', refs: [], socratic_question: null, created_at: at(2), client_turn_id: 'k1' },
  { id: 'm2', role: 'assistant', content: 'ควรเริ่มจากการประเมินภาวะติดเชื้อในกระแสเลือด\n\n- ตรวจสัญญาณชีพ\n- เพาะเชื้อจากเลือดสองขวด', refs: [], socratic_question: 'คุณจะแยกภาวะนี้จากโรคหลอดเลือดสมองอย่างไร', created_at: at(2), rating: null },
];
const EVALUATION = { composite_score: 78, d1: 4, d2: 4, d3: 3, d4: 4, d5: 3, d6: 4, d7: 4, passed: true,
  domain_rationale: Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((n) => ['d' + n, 'ตั้งคำถามทางคลินิกได้ชัดเจนและเชื่อมโยงกับบริบทของผู้ป่วย'])),
  feedback: 'การให้เหตุผลเป็นลำดับขั้นตอนดี ควรอ้างอิงหลักฐานเพิ่มเติม', strengths: ['ซักประวัติครบถ้วน'], improvements: ['ทบทวนแนวทางเวชปฏิบัติ'] };

const RICH_REPLY = 'ควรเทียบสองทางเลือกนี้\n\n| ยา | ขนาด |\n| --- | --- |\n| ก | 5 มก. |\n\n```\nCURB-65 = 2\n```';

// The stub backend of every signed-in page, answering with the stored data above. Returns the requests it saw.
export function languageApi(portal, { me = {}, over = null } = {}) {
  const data = storedData();
  return shellApi(portal, { data, me: { ...TH_USER, ...me }, over: async (req, res, path) => {
    if (over && (await over(req, res, path)) === true) return true;
    const get = req.method === 'GET';
    const ple = data.ples.find((p) => path.startsWith(`/ples/${p.id}`));
    if (get && ple && path === `/ples/${ple.id}`) { json(res, 200, { ...ple, title: ple.title || ple.chief_complaint, transcript: { used: 12, limit: 100, pct: 12, warn: false }, messages: messages() }); return true; }
    if (get && ple && path.endsWith('/evaluation')) { json(res, 200, EVALUATION); return true; }
    if (get && ple && path.endsWith('/reflection')) { json(res, 200, { status: ple.status, reflection: null }); return true; }
    if (get && path === '/ples/acceptability') { json(res, 200, { eligible: true, response: null, instrument_version: SURVEY.INSTRUMENT_VERSION, items: SURVEY.ITEMS }); return true; }
    if (get && path === '/ples/lpdp/me') { json(res, 200, { snapshots: [{ snapshot_at: at(3), composite_score: 71 }, { snapshot_at: at(5), composite_score: 78 }], held: false }); return true; }
    if (get && path === '/auth/pilot-mode') { json(res, 200, { pilot_test_mode: true }); return true; }
    if (get && path === '/auth/identity/status') { json(res, 200, { status: 'rejected', reject_reason: 'เลขใบอนุญาตไม่ตรงกับชื่อในทะเบียน', license_number: '12345' }); return true; }
    if (get && path === '/auth/payment-info') { json(res, 200, { payment_info: { account_name: 'สมศรี ใจดี', bank: 'ธนาคารกสิกรไทย', account_no: '1234567890', promptpay: '0812345678' }, updated_at: at(6) }); return true; }
    if (get && path === '/auth/request-auditor') { json(res, 200, { request: null, can_audit: false }); return true; }
    if (get && path === '/auth/invite/t') { json(res, 200, { email: 'invitee@conventions.test', role: 'physician', council: { id: 'c1', name_th: 'แพทยสภา', name_en: 'The Medical Council' } }); return true; }
    if (get && path === '/auth/councils') { json(res, 200, [{ id: 'c1', name_th: 'แพทยสภา', name_en: 'The Medical Council' }]); return true; }
    if (path === '/guest/start') { json(res, 200, { token: 'guest', max_prompts: 2 }); return true; }
    // A reply that takes long enough for the slow-wait line, and holds a table and a code block.
    if (path === '/guest/message' && req.method === 'POST') { await settle(700); json(res, 200, { content: RICH_REPLY, refs: [], socratic_question: null, prompts_remaining: 1, session_ended: false }); return true; }
    if (ple && path === `/ples/${ple.id}/message` && req.method === 'POST') { await settle(700); json(res, 200, { content: RICH_REPLY, refs: [], socratic_question: null, message_id: 'm-rich', turn_count: 3, token_count: 0 }); return true; }
    if (path === '/auth/consent' && req.method === 'POST') { json(res, 200, { ok: true, consented_at: at(7) }); return true; }
  } });
}

// A page in one language: the stored choice is set before the page loads (Thai is the absence of a choice).
// `prepare(page)` runs on the signed-out tab before the page itself loads (a route, a sessionStorage marker).
export async function openIn(portal, pg, lang, { phone = false, user = TH_USER, storage = {}, prepare = null } = {}) {
  const store = { ...(lang === 'en' ? { clics_lang: 'en' } : {}), ...storage };
  let page;
  if (pg.who === 'signed-in') page = await openSignedIn(portal, pg.path, { phone, user, storage: store });
  else {
    page = await portal.open('/favicon.svg', { phone, signedIn: false });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.evaluate((s) => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); }, store);
    if (prepare) await prepare(page);
    await page.goto(portal.origin + pg.path, { waitUntil: 'load' });
  }
  if (pg.ready) await page.locator(pg.ready).first().waitFor({ state: 'attached', timeout: 8000 });
  await settle();
  return page;
}

// ---- the scan ----
// Every string of visible interface text that is in the wrong language for `lang`, as { selector, text, why }.
// English: any Thai-script character (U+0E00-U+0E7F) in a rendered element's text, in a placeholder, aria-label,
// title or alt, in the value of an input button, or in the tab title. Thai: a second language stacked on the
// first: a rendered [data-lang="en"], a rendered .bi-en, or a stacked label as portal-language-detect.mjs
// defines one, inside one string or as two pieces of text next to each other (their parents meet within two
// levels); and a label in English only: a block of text, or one of the attributes above, that holds no Thai
// and more than the names portal-language-detect.mjs lists as written the same in both languages
// (SAME_IN_BOTH), or a part of one that is such a label, set off from the Thai beside it by "·", "|" or a dash
// (—, –, or a spaced -) (latinPart). The text of an SVG's <title> or <desc> is read too. Nothing is skipped but data-content and a
// data-protected line the list names, and data-content skips text only: an aria-label, title, placeholder or
// alt on or inside a marked element is interface text and is read, unless it repeats the element's own stored
// text (the tooltip of a title that is cut short). Returns { found, seen }: `seen` counts the pieces of
// interface text in the page's language, so a page that shows none cannot pass.
function scanInPage({ lang, ids }, D) {
  const THAI = /[฀-๿]/;
  const named = new Set(ids);
  const out = [];
  const rendered = (el) => {
    if (el.tagName === 'OPTION' || el.tagName === 'OPTGROUP') el = el.closest('select') || el;
    return el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  };
  const protectedLine = (el) => {
    const p = el.closest('[data-protected]');
    return !!p && named.has(p.getAttribute('data-protected'));
  };
  const skipped = (el) => !!el.closest('[data-content]') || protectedLine(el);
  const MINE = lang === 'en' ? /[A-Za-z]{2}/ : THAI;
  let seen = 0;
  const selector = (el) => {
    const parts = [];
    for (let n = el; n && n.nodeType === 1 && n !== document.documentElement && parts.length < 4; n = n.parentElement) {
      if (n.id) { parts.unshift('#' + n.id); break; }
      const cls = typeof n.className === 'string' && n.className.trim() ? '.' + n.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
      const same = n.parentElement ? [...n.parentElement.children].filter((c) => c.tagName === n.tagName) : [];
      parts.unshift(n.tagName.toLowerCase() + cls + (same.length > 1 ? `:nth-of-type(${same.indexOf(n) + 1})` : ''));
    }
    return parts.join(' > ');
  };
  const short = (s) => s.trim().replace(/\s+/g, ' ').slice(0, 70);
  const wrong = (s) => (lang === 'en' ? THAI.test(s) : !!D.inText(s));
  const add = (el, text, why) => out.push({ selector: el ? selector(el) : 'document', text: short(text), why });
  // Two pieces of text are one label when their parents meet within two levels.
  const near = (a, b) => {
    const up = (n) => [n, n.parentElement, n.parentElement && n.parentElement.parentElement].filter(Boolean);
    const mine = up(a);
    return up(b).some((n) => mine.includes(n));
  };

  // The block a piece of text is set in: its nearest ancestor that is not inline. An inline-block, inline-flex
  // or inline-grid element (a button or a chip inside a sentence) is a box of its own, so its text is its own
  // label and is not joined to the sentence around it. One inline-block is not a box: a phrase span (span.ph,
  // workshop.html), which only keeps a Thai phrase on one line. It is read as part of its sentence while it
  // draws nothing of its own: no padding, no border, no background.
  const phrase = (n) => {
    if (n.tagName !== 'SPAN' || !n.classList.contains('ph')) return false;
    const cs = getComputedStyle(n);
    const none = (v) => parseFloat(v) === 0;
    return ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth'].every((p) => none(cs[p]))
      && /^(transparent|rgba\(0, 0, 0, 0\))$/.test(cs.backgroundColor) && cs.backgroundImage === 'none';
  };
  const block = (el) => { let n = el; while (n.parentElement && (/^(inline|contents)$/.test(getComputedStyle(n).display) || phrase(n))) n = n.parentElement; return n; };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const pieces = [];   // each rendered piece of text, in order; null where skipped text breaks the run
  for (let node; (node = walker.nextNode());) {
    const el = node.parentElement;
    if (!el || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName) || !node.textContent.trim()) continue;
    if (!rendered(el)) continue;
    pieces.push(skipped(el) ? null : { el, text: node.textContent });
    if (!skipped(el) && MINE.test(node.textContent)) seen++;
  }
  pieces.forEach((piece, i) => {
    if (!piece) return;
    const before = pieces[i - 1];
    if (wrong(piece.text)) { add(piece.el, piece.text, lang === 'en' ? 'Thai text' : 'two languages in one string'); return; }
    if (lang !== 'th' || !before || !near(before.el, piece.el) || !D.pair(before.text, piece.text)) return;
    // Latin words inside a running Thai sentence ("เซสชันนี้เป็น <b>test session</b> ไม่นับ…", a key name in
    // <kbd>) are not a gloss: the same block goes on in Thai after them.
    const here = block(piece.el);
    let goesOn = false;
    for (let k = i + 1; pieces[k] && block(pieces[k].el) === here && !goesOn; k++) goesOn = THAI.test(pieces[k].text);
    if (goesOn) return;
    add(piece.el, before.text.trim() + ' | ' + piece.text.trim(), 'a Thai label with its English next to it');
  });
  const ONLY = 'in English only';
  if (lang === 'th') {
    // A label is the interface text of one block, so Latin terms inside a Thai line ("ดู <b>transcript</b>") pass.
    const blocks = new Map();
    for (const piece of pieces) {
      if (!piece) continue;
      const here = block(piece.el);
      blocks.set(here, [...(blocks.get(here) || []), piece.text.trim()]);
    }
    // The same holds for a part of a line that is a label of its own: one set off by "·", "|" or a dash (—, –,
    // or a spaced -) from the Thai beside it (D.latinPart). A stacked pair in the line is reported above, once.
    for (const [el, texts] of blocks) {
      const all = texts.join(' ');
      if (D.latinOnly(all)) add(el, all, `a label ${ONLY}`);
      else if (!D.inText(all) && D.latinPart(all)) add(el, all, `a label ${ONLY} ("${D.latinPart(all)}") beside a Thai one`);
    }
  }
  const only = (s) => lang === 'th' && (!!D.latinOnly(s) || (!D.inText(s) && !!D.latinPart(s)));
  for (const el of document.body.querySelectorAll('*')) {
    if (el.closest('svg') && el.tagName !== 'svg') continue;
    if (!rendered(el) || protectedLine(el)) continue;
    const stored = !!el.closest('[data-content]');
    for (const attr of ['placeholder', 'aria-label', 'title', 'alt']) {
      const v = el.getAttribute(attr);
      if (!v || (stored && v.trim() === el.textContent.trim())) continue;
      if (wrong(v)) add(el, v, `${attr}${lang === 'en' ? ' in Thai' : ' in two languages'}`);
      else if (only(v)) add(el, v, `${attr} ${ONLY}`);
    }
    if (stored) continue;
    if (el.matches('input[type=button], input[type=submit], input[type=reset]') && (wrong(el.value) || only(el.value))) add(el, el.value, 'button value');
    if (lang === 'th' && (el.matches('[data-lang="en"]') || el.classList.contains('bi-en')) && el.textContent.trim()) {
      add(el, el.textContent, el.matches('[data-lang="en"]') ? 'an English half shown in Thai' : 'a stacked English gloss (.bi-en)');
    }
  }
  for (const t of document.body.querySelectorAll('svg title, svg desc')) {
    const svg = t.closest('svg');
    if (!rendered(svg) || skipped(svg) || !t.textContent.trim()) continue;
    if (wrong(t.textContent)) add(svg, t.textContent, `the text of an SVG <${t.tagName.toLowerCase()}>${lang === 'en' ? ' in Thai' : ' in two languages'}`);
    else if (only(t.textContent)) add(svg, t.textContent, `the text of an SVG <${t.tagName.toLowerCase()}> ${ONLY}`);
  }
  if (wrong(document.title)) add(null, document.title, 'tab title');
  else if (only(document.title)) add(null, document.title, `tab title ${ONLY}`);
  return { found: out, seen };
}
// The detector's source goes to the page as an expression, so no page script policy is in its way.
export async function scanLanguage(page, lang) {
  const { found, seen } = await page.evaluate(`(${scanInPage.toString()})(${JSON.stringify({ lang, ids: [...LINES.keys()] })}, (${detector.toString()})())`);
  if (!seen) found.push({ selector: 'page', text: '', why: `no interface text in ${lang === 'en' ? 'English' : 'Thai'} is on screen: a blank page cannot pass` });
  return found;
}

// ---- the scan's own controls ----
// The scan must name what it is there to catch, on a real page. Each control is put into the Thai sign-in page
// and read back: an English-only button set inside a Thai sentence as a box of its own (inline-block,
// inline-flex, inline-grid) is a label in English only, and Latin words that run inline in a Thai sentence
// (<b>, <kbd>) are not.
const SCAN_CONTROLS = [
  ...['inline-block', 'inline-flex', 'inline-grid'].map((display) => ({
    name: `an English-only ${display} button inside a Thai paragraph`, caught: true,
    html: `<p>กรอกข้อมูลให้ครบแล้วกด <button type="button" style="display:${display}">Submit</button> เพื่อส่งคำตอบ</p>` })),
  { name: 'Latin words running inline in a Thai sentence', caught: false,
    html: '<p>เซสชันนี้เป็น <b>test session</b> ไม่นับคะแนน กด <kbd style="display:inline">Enter</kbd> เพื่อส่ง</p>' },
  // A phrase span keeps a Thai phrase on one line and draws no box; the same class on a drawn chip is a box.
  { name: 'a Latin term in a phrase span of a Thai sentence', caught: false,
    html: '<p><span class="ph" style="display:inline-block">จัดควบคู่กับ</span> <span class="ph" style="display:inline-block">Specialty</span> <span class="ph" style="display:inline-block">ของสาขาท่าน</span></p>' },
  { name: 'an English-only chip that borrows the phrase class', caught: true,
    html: '<p>กรอกข้อมูลให้ครบแล้วกด <span class="ph" style="display:inline-block;padding:2px 8px;border:1px solid #888">Submit</span> เพื่อส่งคำตอบ</p>' },
  // A label of its own that shares its block with Thai: set off by "·" (the /ple-result eyebrow at 54f6b665),
  // in one piece of text or across elements. A name written the same in both languages is not one.
  { name: 'an English-only label set off by "·" from the Thai label beside it', caught: true,
    html: '<p class="eyebrow">Professional Learning Episode · ผลการประเมิน</p>' },
  { name: 'an English-only label in an element of its own, set off by "·" from the Thai beside it', caught: true,
    html: '<p><span>Evaluation summary</span> · <span>ผลการประเมิน</span></p>' },
  { name: 'a name written the same in both languages, set off by "·" from the Thai beside it', caught: false,
    html: '<p class="eyebrow">LPDP · ความก้าวหน้า</p><p>PLE · หน่วยการเรียนรู้เชิงวิชาชีพ · 78 / 100</p>' },
  // Set off by a dash: the /ple-result subtitle at 8739a6f1, and the pilot test switch's Thai label at a719df30.
  // A Thai line with a Latin term in its Thai part, and an arm name listed in SAME_IN_BOTH, are not.
  { name: 'an English-only label set off by "—" from the Thai after it', caught: true,
    html: '<p class="sub">PIS-7 Evaluation — สรุปผลการให้เหตุผลทางคลินิกและเครดิต CPD ของ Episode นี้</p>' },
  { name: 'the pilot test switch\'s English name set off by "—" from the Thai after it', caught: true,
    html: '<label>Pilot Test Mode — โหมดสนทนา</label>' },
  { name: 'Thai set off by "—" from Thai, and a name written the same in both languages set off by "—"', caught: false,
    html: '<label>โหมดทดสอบ Pilot — โหมดสนทนา</label><p>Natural (CLE1/CLE3) — ปล่อยตามธรรมชาติ</p><p>ถึงขีดจำกัดการใช้งาน AI แล้ว — ติดต่อผู้ดูแลระบบ</p>' },
];
export async function scanControlFaults(portal) {
  const bad = [];
  const login = pages().find((p) => p.file === 'login.html');
  for (const c of SCAN_CONTROLS) {
    const page = await openIn(portal, login, 'th');
    const before = await scanLanguage(page, 'th');
    await page.evaluate((html) => { const host = document.createElement('div'); host.id = '__scanControl'; host.innerHTML = html; document.body.appendChild(host); }, c.html);
    const found = (await scanLanguage(page, 'th')).filter((o) => !before.some((b) => b.selector === o.selector && b.text === o.text));
    await page.context().close();
    if (c.caught && !found.some((o) => /in English only|its English next to it/.test(o.why))) bad.push(`the Thai scan passes ${c.name}`);
    if (!c.caught && found.length) bad.push(`the Thai scan reports ${c.name}: ${found[0].why}: "${found[0].text}"`);
  }
  return bad;
}

// ---- the /reset cards at the Thai text floor ----
// The card a dead recovery link ends on (js/reset.js showInvalid) and the loading card before it, in Thai, at
// desktop and at phone width: every Thai line on the card, and the line under the logo, is at the Thai text
// floor (DESIGN.md, Floors). An inline size on the element once set the message at 14px over .error-msg.
export async function resetCardTypeFaults(portal) {
  const pg = pages().find((p) => p.file === 'reset.html');
  const bad = [];
  const under = (page, card) => page.evaluate(({ card, floor }) => {
    const THAI = /[฀-๿]/;
    const shown = (n) => !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden';
    const box = document.getElementById(card);
    if (!shown(box)) return { missing: true };
    const lines = [];
    for (const root of [document.querySelector('.logo'), box]) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node; (node = walker.nextNode());) {
        const el = node.parentElement;
        if (!THAI.test(node.textContent) || !shown(el)) continue;
        lines.push({ text: node.textContent.trim().slice(0, 40), px: parseFloat(getComputedStyle(el).fontSize) });
      }
    }
    return { lines, small: lines.filter((l) => l.px < floor - 0.01) };
  }, { card, floor: FLOORS.thaiBody });
  const report = (got, where, card) => {
    if (got.missing) { bad.push(`${where}: #${card} is not on screen`); return; }
    // The logo's line and at least one line of the card: a card with no Thai on it measures nothing.
    if (got.lines.length < 2) bad.push(`${where}: #${card} shows no Thai line to measure`);
    for (const l of got.small) bad.push(`${where}: the Thai line "${l.text}" is ${l.px}px, under the Thai text floor of ${FLOORS.thaiBody}px`);
  };
  for (const phone of [false, true]) {
    const at = phone ? 'at phone width' : 'at desktop width';
    // The loading card: js/supabase-client.js never says whether Supabase is set up, so the page keeps waiting.
    const loading = await openIn(portal, { ...pg, ready: null }, 'th', { phone,
      prepare: (page) => page.route((u) => u.pathname === '/js/supabase-client.js', (r) => r.fulfill({ contentType: 'text/javascript', body: '' })) });
    await shown(loading, '#loadingCard');
    report(await under(loading, 'loadingCard'), `/reset [th] the loading card, ${at}`, 'loadingCard');
    await loading.context().close();
    // The dead-link card: a good link whose session is gone by the time Save is pressed.
    const dead = await openIn(portal, { ...pg, path: '/reset' + GOOD, ready: null }, 'th', { phone, prepare: supabaseDeadAtSave });
    try {
      await saveOnDeadLink(dead);
      report(await under(dead, 'invalidCard'), `/reset [th] the dead-link card, ${at}`, 'invalidCard');
    } catch (e) { bad.push(`/reset [th] the dead-link card, ${at}: ${e.message.split('\n')[0]}`); }
    await dead.context().close();
  }
  return bad;
}

// ---- the Thai half of two small labels ----
// An eyebrow (/lpdp, /ple-result) and the artifact panel's kind are small tracked capitals in English. Their Thai
// half is set at the Thai text floor (--fs-body-th) with no tracking, and the kind is not larger than the panel
// title it sits above. The Thai half of an eyebrow and the kind are measured as main.css sets them, on the Thai
// sign-in page; /manual's eyebrow, which css/guide.css restyles, is measured on /manual itself at three widths.
export async function thaiLabelTypeFaults(portal) {
  const page = await openIn(portal, pages().find((p) => p.file === 'login.html'), 'th');
  const got = await page.evaluate(() => {
    const host = document.createElement('div');
    host.innerHTML = '<p class="eyebrow"><span data-lang="th">ผลการประเมิน</span></p>'
      + '<span class="artifact-kind"><span data-lang="th">เอกสารทางคลินิก</span></span><h2 class="artifact-title">สรุปเคส</h2>'
      + '<span id="__floor" style="font-size:var(--fs-body-th)">ก</span>';
    document.body.appendChild(host);
    const cs = (sel) => getComputedStyle(host.querySelector(sel));
    const px = (sel) => parseFloat(cs(sel).fontSize);
    return { floor: px('#__floor'), eyebrow: px('.eyebrow [data-lang="th"]'), tracking: cs('.eyebrow [data-lang="th"]').letterSpacing,
      kind: px('.artifact-kind [data-lang="th"]'), kindTracking: cs('.artifact-kind [data-lang="th"]').letterSpacing, title: px('.artifact-title') };
  });
  await page.context().close();
  const tracked = (v) => v !== 'normal' && parseFloat(v) !== 0;
  const bad = [];
  if (!(got.floor > 0)) bad.push('the Thai text floor (--fs-body-th) could not be measured');
  if (got.eyebrow < got.floor - 0.01) bad.push(`a Thai eyebrow is ${got.eyebrow}px, under the Thai text floor of ${got.floor}px`);
  if (tracked(got.tracking)) bad.push(`a Thai eyebrow has ${got.tracking} of letter-spacing: Thai takes no tracking`);
  // The eyebrow that is itself the Thai half (manual.html: <p class="eyebrow" data-lang="th">), measured on /manual
  // itself, in Thai, at 320px, 375px and 1280px: css/guide.css styles it there, after main.css, and nowhere else.
  // It is at the Thai text floor and not smaller than the English eyebrow at the same width (guide.css is em-based).
  const manual = pages().find((p) => p.file === 'manual.html');
  for (const [width, phone] of [[320, true], [375, true], [1280, false]]) {
    const page = await openIn(portal, manual, 'th', { phone });
    try {
      await page.setViewportSize({ width, height: phone ? 667 : 900 });
      await page.reload({ waitUntil: 'load' });
      await page.locator('main').first().waitFor({ state: 'attached', timeout: 8000 });
      await settle();
      const m = await page.evaluate(() => {
        const floor = document.createElement('span');
        floor.style.fontSize = 'var(--fs-body-th)';
        floor.textContent = 'ก';
        document.body.appendChild(floor);
        const els = [...document.querySelectorAll('.eyebrow[data-lang="th"]')].filter((el) => el.getClientRects().length);
        // The English twin is hidden in Thai, but its computed size is what the stylesheet gives it at this width.
        const en = document.querySelector('.guide-cover .eyebrow[data-lang="en"]');
        const out = { floor: parseFloat(getComputedStyle(floor).fontSize), width: innerWidth,
          en: en ? parseFloat(getComputedStyle(en).fontSize) : null,
          eyebrows: els.map((el) => ({ text: el.textContent.trim(), px: parseFloat(getComputedStyle(el).fontSize), tracking: getComputedStyle(el).letterSpacing })) };
        floor.remove();
        return out;
      });
      const at = `/manual [th] at ${m.width}px`;
      if (m.width !== width) bad.push(`${at}: the page opened at ${m.width}px, not ${width}px`);
      if (!(m.floor > 0)) bad.push(`${at}: the Thai text floor (--fs-body-th) could not be measured`);
      // Floor: the page has its Thai eyebrow on screen, so a measurement of nothing cannot pass.
      if (!m.eyebrows.length) bad.push(`${at}: no Thai eyebrow on screen (manual.html: <p class="eyebrow" data-lang="th">)`);
      for (const e of m.eyebrows) {
        if (e.px < m.floor - 0.01) bad.push(`${at}: the Thai eyebrow "${e.text}" is ${e.px}px, under the Thai text floor of ${m.floor}px`);
        if (tracked(e.tracking)) bad.push(`${at}: the Thai eyebrow "${e.text}" has ${e.tracking} of letter-spacing: Thai takes no tracking`);
        // Not smaller than its English twin: the floor lifts the Thai half, it never shrinks it below the English.
        if (!(m.en > 0)) bad.push(`${at}: the English eyebrow (.guide-cover .eyebrow[data-lang="en"]) could not be measured`);
        else if (e.px < m.en - 0.01) bad.push(`${at}: the Thai eyebrow "${e.text}" is ${e.px}px, smaller than its English twin (${m.en}px)`);
      }
    } finally { await page.context().close(); }
  }
  if (tracked(got.kindTracking)) bad.push(`the artifact panel's Thai kind has ${got.kindTracking} of letter-spacing: Thai takes no tracking`);
  if (got.kind > got.title + 0.01) bad.push(`the artifact panel's Thai kind (${got.kind}px) is larger than the panel title under it (${got.title}px)`);
  return bad;
}

// The states of a page that hold copy of their own. Each returns after the state is on screen.
// A chat turn whose reply is slow: the slow-wait line (js/ui.js AI_SLOW, shown early here), then the reply with
// its table and code block, each a scrolling group with a name.
const slowTurn = [
  ['a slow reply', async (page) => {
    await page.evaluate(() => { window.AI_SLOW.afterMs = 60; });
    await page.fill('#input', 'ผู้ป่วยไข้สูง ควรเลือกยาอะไร');
    await page.click('#sendBtn');
    await page.locator('.typing-note').first().waitFor({ timeout: 5000 });
  }],
  ['a reply with a table and a code block', async (page) => {
    await page.waitForFunction(() => document.querySelectorAll('#messages .md-scroll').length >= 2, null, { timeout: 8000 });
    await settle();
  }],
];
const STATES = {
  'login.html': [['the empty-form refusal', async (page) => { await page.locator('#loginForm [type=submit]').click(); await page.locator('#error').waitFor(); }]],
  'dashboard.html': [['the profile menu', async (page) => { await page.click('#shellProfileBtn'); await page.locator('#shellProfileMenu').waitFor(); await settle(); }]],
  'ple-chat.html': [
    ['the report dialog', async (page) => { await page.locator('.msg-report-btn').first().click(); await page.locator('.report-card').waitFor(); }],
    ['the report dialog closed', async (page) => { await page.keyboard.press('Escape'); await page.locator('.report-card').waitFor({ state: 'detached' }); }],
    ...slowTurn,
    ['the end dialog', async (page) => { await page.click('#endBtn'); await page.locator('.modal-overlay [data-act="cancel"]').waitFor(); }],
  ],
  'guest-chat.html': [...slowTurn],
};
const NO_CONSENT = { ...TH_USER, consented_at: null };

// ---- the states a page reaches only on other data, or from another address ----
// Each is opened fresh, in each language: `api` answers before the stub backend does, `path` replaces the
// page's address, `prepare` runs before the page loads, `ready` is on screen once the state is, and `steps`
// go on from there (each scanned).
const shown = (page, selector) => page.locator(selector).first().waitFor({ state: 'visible', timeout: 8000 });
const answer = (method, path, status, body) => (req, res, p) => { if (req.method === method && p === path) { json(res, status, typeof body === 'function' ? body(req) : body); return true; } };
const first = (...fns) => async (req, res, p) => { for (const f of fns) if ((await f(req, res, p)) === true) return true; };
const pleAs = (id, over) => (req, res, p) => {
  if (req.method !== 'GET' || p !== `/ples/${id}`) return false;
  const ple = storedData().ples.find((x) => x.id === id);
  json(res, 200, { ...ple, title: ple.title || ple.chief_complaint, transcript: { used: 12, limit: 100, pct: 12, warn: false }, messages: messages(), ...over });
  return true;
};
// js/supabase-client.js as a hermetic page gets it (the real one imports from a CDN): a client whose tokens
// are good when they say so, or no client at all.
const supabase = (configured) => (page) => page.route((u) => u.pathname === '/js/supabase-client.js', (r) => r.fulfill({ contentType: 'text/javascript', body: configured
  ? `window.sbClient = { auth: {
       setSession: async (t) => ({ data: { session: t.access_token === 'good' ? { access_token: 'good' } : null }, error: null }),
       updateUser: async () => ({ error: null }), signOut: async () => ({ error: null }) } };
     window.CLICS_SUPABASE_CONFIGURED = true; window.dispatchEvent(new CustomEvent('clics:sbready', { detail: { configured: true } }));`
  : 'window.sbClient = null; window.CLICS_SUPABASE_CONFIGURED = false; window.dispatchEvent(new CustomEvent("clics:sbready", { detail: { configured: false } }));' }));
// A recovery link that is good when the page opens and dead by the time Save is pressed (it was used in another
// tab): auth-js answers the save with an AuthSessionMissingError, which carries no code (js/reset.js linkIsDead;
// scripts/conventions/portal-refusals.test.mjs runs the page on the error auth-js itself builds).
const supabaseDeadAtSave = (page) => page.route((u) => u.pathname === '/js/supabase-client.js', (r) => r.fulfill({ contentType: 'text/javascript', body:
  `window.sbClient = { auth: {
     setSession: async () => ({ data: { session: { access_token: 'good' } }, error: null }),
     updateUser: async () => ({ data: { user: null }, error: { name: 'AuthSessionMissingError', message: 'Auth session missing!', status: 400 } }),
     signOut: async () => ({ error: null }) } };
   window.CLICS_SUPABASE_CONFIGURED = true; window.dispatchEvent(new CustomEvent('clics:sbready', { detail: { configured: true } }));` }));
const saveOnDeadLink = async (page) => {
  await shown(page, '#formCard');
  await page.fill('#password', 'secret-password-1');
  await page.fill('#confirm', 'secret-password-1');
  await page.click('#saveBtn');
  await shown(page, '#invalidCard');
};
const googleReturn = async (page) => {
  await supabase(true)(page);
  await page.evaluate(() => sessionStorage.setItem('clics_oauth_flow', JSON.stringify({ kind: 'signup', id: 'f1' })));
};
const GOOD = '#access_token=good&refresh_token=r';
const reply = (id, content, refs = []) => ({ id, role: 'assistant', content, refs, socratic_question: null, created_at: at(2), rating: null });
// Three artifacts: one the AI titled, one it did not (the panel's own name for its kind), one cut short.
const WITH_ARTIFACTS = [...messages(),
  reply('m3', 'สรุปการวินิจฉัยแยกโรคไว้ดังนี้\n\n:::artifact{type="differential" title="การวินิจฉัยแยกโรคของไข้สูง"}\n- ติดเชื้อในกระแสเลือด\n- ปอดอักเสบ\n:::\n\n:::artifact{type="care_plan"}\n1. ให้สารน้ำ\n2. เพาะเชื้อจากเลือด\n:::', [{ source: 'Surviving Sepsis Campaign 2021' }]),
  reply('m4', 'ขั้นตอนถัดไป\n\n:::artifact{type="algorithm" title="ขั้นตอนการดูแล"}\n1. ประเมินสัญญาณชีพ'),
];
const openArtifact = (n) => async (page) => {
  await page.locator('.artifact-chip').nth(n).evaluate((b) => b.click());
  await page.locator('#artifactPanel.open').waitFor();
  await page.waitForFunction((n) => document.querySelectorAll('.artifact-chip')[n].classList.contains('active'), n);
  await settle(150);
};
const SURVEY_ANSWER = { eligible: true, instrument_version: SURVEY.INSTRUMENT_VERSION, items: SURVEY.ITEMS };
const CREDIT = { awarded_credits: 2, band_label: { th: 'ระดับดี', en: 'Good' } };
const VARIANTS = {
  'ple-chat.html': [
    { name: 'the artifact panel', api: pleAs('p-th', { messages: WITH_ARTIFACTS }), ready: '.artifact-chip',
      steps: [['a titled artifact', openArtifact(0)], ['an untitled artifact', openArtifact(1)], ['an artifact cut short', openArtifact(2)]] },
    { name: 'the transcript-limit notice', ready: '#transcriptNotice:not([hidden])',
      api: first(pleAs('p-th', { transcript: { used: 85, limit: 100, pct: 85, warn: true } }),
        answer('POST', '/ples/p-th/message', 403, { error: 'Transcript limit reached.', code: 'transcript_limit_reached', used: 100, limit: 100 })),
      steps: [['the limit reached', async (page) => { await page.fill('#input', 'ควรตรวจอะไรต่อ'); await page.click('#sendBtn'); await shown(page, '#messages .msg-system'); }]] },
  ],
  'invite.html': [
    { name: 'accepting by password', ready: '#acceptCard',
      api: ((req, res, p) => {
        if (req.method !== 'POST' || p !== '/auth/invite/t/accept') return false;
        if (req.body && req.body.otp) json(res, 201, { access_token: 'conventions', user: { ...TH_USER } });
        else json(res, 202, { status: 'otp_sent', email: 'invitee@conventions.test' });
        return true;
      }),
      steps: [
        ['the OTP card', async (page) => { await page.fill('#th', 'สมศรี ใจดี'); await page.fill('#en', 'Somsri Jaidee'); await page.fill('#password', 'secret-password-1'); await page.click('#passwordBtn'); await shown(page, '#otpCard'); }],
        ['an empty code', async (page) => { await page.click('#verifyBtn'); await shown(page, '#otpErr'); }],
        ['joined', async (page) => { await page.fill('#otp', '123456'); await page.click('#verifyBtn'); await shown(page, '#doneCard'); }],
      ] },
    { name: 'an expired invitation', api: answer('GET', '/auth/invite/t', 410, { error: 'This invite has expired.' }), ready: '#invalidCard' },
    { name: 'an unknown invitation', api: answer('GET', '/auth/invite/t', 404, { error: 'Invite not found.' }), ready: '#invalidCard' },
    { name: 'a link with no code', path: '/invite', ready: '#invalidCard' },
  ],
  'reset.html': [
    { name: 'reset not set up', prepare: supabase(false), ready: '#invalidCard' },
    { name: 'an invalid link', prepare: supabase(true), ready: '#invalidCard' },
    { name: 'a good link', prepare: supabase(true), path: '/reset' + GOOD, ready: '#formCard',
      steps: [
        ['a short password', async (page) => { await page.click('#saveBtn'); await shown(page, '#formErr'); }],
        ['passwords that differ', async (page) => { await page.fill('#password', 'secret-password-1'); await page.fill('#confirm', 'secret-password-2'); await page.click('#saveBtn'); await shown(page, '#formErr'); }],
        ['success', async (page) => { await page.fill('#confirm', 'secret-password-1'); await page.click('#saveBtn'); await shown(page, '#successCard'); }],
      ] },
    { name: 'a link dead by the time Save is pressed', prepare: supabaseDeadAtSave, path: '/reset' + GOOD, ready: '#formCard',
      steps: [['the link-expired card', saveOnDeadLink]] },
  ],
  'forgot.html': [
    { name: 'asking for a link', ready: '#formCard',
      steps: [
        ['no email', async (page) => { await page.click('#sendBtn'); await shown(page, '#formErr'); }],
        ['sent', async (page) => { await page.fill('#email', 'a@conventions.test'); await page.click('#sendBtn'); await shown(page, '#successCard'); }],
      ] },
  ],
  'auth/callback.html': [
    { name: 'Google not set up', prepare: supabase(false), ready: '#errorCard' },
    { name: 'the error step (not this tab\'s sign-in)', prepare: supabase(true), ready: '#errorCard' },
    { name: 'the error step (no Google session)', prepare: googleReturn, path: '/auth/callback#flow=f1', ready: '#errorCard' },
    { name: 'the error step (a refused sign-in)', prepare: googleReturn, path: '/auth/callback' + GOOD + '&flow=f1', ready: '#errorCard',
      api: answer('POST', '/auth/oauth/google/complete', 500, { error: 'Zebra.' }) },
    { name: 'the council step', prepare: googleReturn, path: '/auth/callback' + GOOD + '&flow=f1', ready: '#councilCard',
      api: first(answer('POST', '/auth/oauth/google/complete', 400, { error: 'Pick your professional council.', code: 'council_required' }),
        answer('GET', '/auth/specialties', 200, [{ id: 's1', name_th: 'อายุรศาสตร์', name_en: 'Internal Medicine' }])),
      steps: [
        ['no council chosen', async (page) => { await page.click('#councilBtn'); await shown(page, '#councilErr'); }],
        ['a medical council, no level chosen', async (page) => { await page.selectOption('#council', 'c1'); await shown(page, '#specialtyGroup'); await page.click('#councilBtn'); await shown(page, '#councilErr'); }],
      ] },
  ],
  'identity.html': [
    { name: 'never submitted', api: answer('GET', '/auth/identity/status', 200, { status: 'none' }), ready: '#idForm',
      steps: [
        ['a wrong national ID', async (page) => { await page.fill('#national_id', '1234567890123'); await page.fill('#license_number', '12345'); await page.click('#saveBtn'); await shown(page, '#formMsg'); }],
        ['no licence number', async (page) => { await page.fill('#national_id', nationalId()); await page.fill('#license_number', ' '); await page.click('#saveBtn'); await shown(page, '#formMsg'); }],
      ] },
    { name: 'waiting for review', api: answer('GET', '/auth/identity/status', 200, { status: 'pending', license_number: '12345' }), ready: '#statusCard .status-band' },
    { name: 'verified', api: answer('GET', '/auth/identity/status', 200, { status: 'verified', license_number: '12345' }), ready: '#statusCard .status-band' },
  ],
  'payment.html': [
    { name: 'nothing saved yet', ready: '#payForm',
      api: first(answer('GET', '/auth/payment-info', 200, { payment_info: null }), answer('POST', '/auth/payment-info', 200, { ok: true })),
      steps: [
        ['no account name', async (page) => { await page.fill('#account_name', ' '); await page.click('#saveBtn'); await shown(page, '#formMsg'); }],
        ['no account number', async (page) => { await page.fill('#account_name', 'สมศรี ใจดี'); await page.click('#saveBtn'); await shown(page, '#formMsg'); }],
        ['saved', async (page) => { await page.fill('#promptpay', '0812345678'); await page.click('#saveBtn'); await shown(page, '#savedNote'); }],
      ] },
  ],
  'ple-result.html': [
    { name: 'the conversation opened', ready: '.score-display', steps: [['opened', async (page) => { await page.locator('#content details > summary').first().click(); await settle(); }]] },
    { name: 'credit awarded', api: answer('GET', '/ples/p-eval/evaluation', 200, { ...EVALUATION, credit: { ...CREDIT, enabled: true } }), ready: '.score-display' },
    { name: 'credit as a preview', api: answer('GET', '/ples/p-eval/evaluation', 200, { ...EVALUATION, credit: { ...CREDIT, enabled: false } }), ready: '.score-display' },
    { name: 'passed, queued for scoring', path: '/ple-result?id=p-pass', ready: '#content .status-band',
      api: answer('GET', '/ples/p-pass/evaluation', 202, { status: 'pending', phase: 'queued', queue: { position: 2, eta_s: 120 } }) },
    { name: 'passed, being scored', path: '/ple-result?id=p-pass', ready: '#content .status-band',
      api: answer('GET', '/ples/p-pass/evaluation', 202, { status: 'pending', phase: 'scoring' }) },
    { name: 'passed, no phase sent', path: '/ple-result?id=p-pass', ready: '#content .status-band',
      api: answer('GET', '/ples/p-pass/evaluation', 202, { status: 'pending' }) },
    { name: 'being screened', path: '/ple-result?id=p-ended', ready: '#content .status-band',
      api: answer('GET', '/ples/p-ended/evaluation', 202, { status: 'pending', phase: 'screening' }) },
    { name: 'held for the calibration round', path: '/ple-result?id=p-pass', ready: '#content .status-band',
      api: answer('GET', '/ples/p-pass/evaluation', 202, { status: 'reveal_locked' }) },
    { name: 'held until the expert review', path: '/ple-result?id=p-pass', ready: '#content .status-band',
      api: answer('GET', '/ples/p-pass/evaluation', 202, { status: 'pending_review' }) },
    { name: 'under review (qualities not met)', path: '/ple-result?id=p-pass', ready: '#content .status-band',
      api: pleAs('p-pass', { status: 'ple_flag_t2', c4_pass: true, c5_pass: false, c6_pass: true, c1_pass: true, c2_pass: false, c3_pass: true }) },
    { name: 'no conversation to assess', path: '/ple-result?id=p-pass', ready: '#content .status-band',
      api: pleAs('p-pass', { status: 'ple_fail_t1' }) },
    { name: 'an unknown episode', path: '/ple-result?id=nope', ready: '#content .card' },
  ],
  'acceptability.html': [
    { name: 'answered', ready: '#saveBtn', steps: [['sent', async (page) => { await page.click('#saveBtn'); await shown(page, '#content .status-band'); }]] },
    { name: 'declined', ready: '#skipBtn', steps: [['sent', async (page) => { await page.click('#skipBtn'); await shown(page, '#content .status-band'); }]] },
    { name: 'answered before', api: answer('GET', '/ples/acceptability', 200, { ...SURVEY_ANSWER, response: { skipped: false } }), ready: '#content .status-band' },
    { name: 'not open yet', api: answer('GET', '/ples/acceptability', 200, { ...SURVEY_ANSWER, eligible: false, response: null }), ready: '#content > p.sub' },
  ],
};
// A variant's page, opened and on its state.
async function openVariant(portal, pg, v, lang) {
  languageApi(portal, { over: v.api || null });
  const page = await openIn(portal, { ...pg, path: v.path || pg.path, ready: null }, lang, { prepare: v.prepare || null });
  await shown(page, v.ready);
  await settle();
  return page;
}

// ple-new.html only redirects: with scripts on and with scripts off the reader is on /dashboard at once (which
// the scan reads as its own page), so nothing of ple-new itself is ever on screen to scan. What is checked is
// that it leaves at once either way, as master's did.
async function scanRedirect(portal, pg, lang) {
  const found = [];
  const page = await openIn(portal, { ...pg, ready: null }, lang);
  await page.waitForURL((u) => u.pathname === pg.redirects, { timeout: 8000 });
  await page.context().close();
  const html = readFileSync(join(PUBLIC, pg.file), 'utf8');
  const refresh = (/<noscript>\s*<meta http-equiv="refresh" content="([^"]*)"/.exec(html) || [])[1];
  if (refresh !== `0; url=${pg.redirects}`) found.push({ selector: 'noscript > meta', text: String(refresh), why: `with scripts off the page must leave for ${pg.redirects} at once (content="0; url=${pg.redirects}")` });
  const ctx = await portal.browser.newContext({ javaScriptEnabled: false });
  const plain = await ctx.newPage();
  await plain.goto(portal.origin + pg.path, { waitUntil: 'commit' }).catch(() => {});
  try { await plain.waitForURL((u) => u.pathname === pg.redirects, { timeout: 4000 }); } catch { found.push({ selector: 'page', text: plain.url(), why: 'with scripts off the page did not leave at once' }); }
  await ctx.close();
  return found;
}

// One page in one language, through each of its states: every offending string, each named with its state.
async function scanPage(portal, pg, lang) {
  if (pg.redirects) return scanRedirect(portal, pg, lang);
  const found = [];
  const page = await openIn(portal, pg, lang);
  for (const o of await scanLanguage(page, lang)) found.push(o);
  for (const [name, enter] of STATES[pg.file] || []) {
    await enter(page);
    for (const o of await scanLanguage(page, lang)) if (!found.some((f) => f.selector === o.selector && f.text === o.text)) found.push({ ...o, state: name });
  }
  if (await page.locator('script[src$="/js/ui.js"]').count()) for (const o of await sharedScriptCopy(page, lang)) found.push(o);
  await page.context().close();
  const more = (list, state) => { for (const o of list) if (!found.some((f) => f.selector === o.selector && f.text === o.text)) found.push({ ...o, state }); };
  for (const v of VARIANTS[pg.file] || []) {
    try {
      const at = await openVariant(portal, pg, v, lang);
      more(await scanLanguage(at, lang), v.name);
      for (const [name, enter] of v.steps || []) { await enter(at); more(await scanLanguage(at, lang), `${v.name}: ${name}`); }
    } catch (e) { found.push({ selector: 'page', text: e.message.split('\n')[0], why: 'the state could not be reached', state: v.name }); }
    for (const ctx of portal.browser.contexts()) await ctx.close();
  }
  languageApi(portal);
  if (pg.file === 'dashboard.html') {
    // The sidebar's own name for a PLE with nothing stored is interface text. Marked data-content it would be
    // skipped by the scan above, so the mark itself is read here: it is for stored data only.
    const seen = languageApi(portal);
    const named = await openIn(portal, pg, lang);
    const name = await named.evaluate((id) => {
      const el = document.getElementById('shellName-ple-' + id);
      return el && { text: el.innerText.trim(), content: !!el.closest('[data-content]') || !!el.querySelector('[data-content]') };
    }, UNTITLED);
    if (!name || !name.text) found.push({ selector: `#shellName-ple-${UNTITLED}`, text: '', why: 'the untitled PLE has no name in the sidebar', state: 'an untitled PLE' });
    else {
      if (name.content) found.push({ selector: `#shellName-ple-${UNTITLED}`, text: name.text, why: 'the sidebar\'s own name for an untitled PLE is marked data-content (stored data only), so no scan reads it', state: 'an untitled PLE' });
      if (lang === 'en' ? THAI_RE.test(name.text) : !!DETECT.latinOnly(name.text)) found.push({ selector: `#shellName-ple-${UNTITLED}`, text: name.text, why: lang === 'en' ? 'Thai text' : 'a label in English only', state: 'an untitled PLE' });
    }
    // That name is the sidebar's, not a title. The rename field opens on it; after a switch of language the field
    // still holds the name of the language it opened in. Saving it unedited stores nothing.
    try {
      const other = lang === 'en' ? 'th' : 'en';
      await named.click(`#shellOptions-ple-${UNTITLED}`);
      await named.locator('#shellMenu [data-act="rename"]').click();
      const field = named.locator('#shellHistory [data-edit="ple"]');
      await field.waitFor({ timeout: 6000 });
      const opened = await field.inputValue();
      await named.evaluate((to) => window.clicsLang.set(to), other);
      await settle(200);
      await field.press('Enter');
      await named.locator('#shellHistory [data-edit="ple"]').waitFor({ state: 'detached', timeout: 6000 });
      await settle(300);
      const stored = seen.filter((r) => r.method === 'PATCH' && r.path === `/ples/${UNTITLED}`);
      if (stored.length) found.push({ selector: `#shellName-ple-${UNTITLED}`, text: String(stored[0].body && stored[0].body.title), why: `saving the rename field unedited after a switch to ${other} stored the sidebar's own name ("${opened}") as the title`, state: 'an untitled PLE, renamed' });
    } catch (e) { found.push({ selector: `#shellName-ple-${UNTITLED}`, text: e.message.split('\n')[0], why: 'the rename field could not be driven', state: 'an untitled PLE, renamed' }); }
    await named.context().close();
    // Its date is what tells two untitled PLEs apart: at 320px, where the name is cut short, the date is whole
    // (inside the name's box and inside every box between that clips).
    const narrow = await openIn(portal, pg, lang, { phone: true });
    try {
      await narrow.setViewportSize({ width: 320, height: 667 });
      await narrow.click('#shellOpener');
      await narrow.locator(`#shellName-ple-${UNTITLED}`).waitFor({ state: 'visible', timeout: 6000 });
      await settle(350);   // the drawer's slide
      const date = await narrow.evaluate((id) => {
        const box = document.getElementById('shellName-ple-' + id);
        const shown = (n) => n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden';
        const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
        let last = null;   // the last rendered piece of text that holds a digit: the date
        for (let node; (node = walker.nextNode());) if (/\d/.test(node.textContent) && shown(node.parentElement)) last = node;
        if (!last) return null;
        const at = last.textContent.search(/\d[\d/.-]*\s*$/);
        const range = document.createRange();
        range.setStart(last, Math.max(0, at));
        range.setEnd(last, last.textContent.length);
        const r = range.getBoundingClientRect();
        let cut = 0;
        for (let n = last.parentElement; n; n = n === box ? null : n.parentElement) {
          if (getComputedStyle(n).overflowX === 'visible') continue;
          const b = n.getBoundingClientRect();
          cut = Math.max(cut, r.right - b.right, b.left - r.left);
        }
        return { text: range.toString().trim(), cut: Math.round(cut * 10) / 10, onScreen: r.width > 0 && r.left >= 0 && r.right <= window.innerWidth + 0.5 };
      }, UNTITLED);
      if (!date || !/\d/.test(date.text)) found.push({ selector: `#shellName-ple-${UNTITLED}`, text: '', why: 'the untitled PLE shows no date in the sidebar at 320px', state: 'an untitled PLE at 320px' });
      else if (date.cut > 0.5 || !date.onScreen) found.push({ selector: `#shellName-ple-${UNTITLED}`, text: date.text, why: `the untitled PLE's date is cut off in the sidebar at 320px (${date.cut}px of it lies outside its box): two untitled PLEs then read the same`, state: 'an untitled PLE at 320px' });
    } catch (e) { found.push({ selector: `#shellName-ple-${UNTITLED}`, text: e.message.split('\n')[0], why: 'the sidebar could not be read at 320px', state: 'an untitled PLE at 320px' }); }
    await narrow.context().close();
    languageApi(portal, { me: { consented_at: null } });
    const first = await openIn(portal, pg, lang, { user: NO_CONSENT });
    await first.locator('#consentBtn').waitFor();
    for (const o of await scanLanguage(first, lang)) if (!found.some((f) => f.selector === o.selector && f.text === o.text)) found.push({ ...o, state: 'the consent dialog' });
    await first.context().close();
    languageApi(portal);
  }
  return found;
}

// ---- js/ui.js on a Portal page ----
// js/ui.js is Booth's too, and its own copy is Thai followed by English. A Portal page that loads it must get
// every one of those strings in one language (js/portal-copy.js). Each function of js/ui.js that writes copy is
// called here as a page would call it, and what it wrote is read: the confirm dialog's default buttons, the
// announcer's speaker names and its cut line, the names of a table and of a code block, the slow-wait line and
// what it announces, and the AI chip.
async function sharedScriptCopy(page, lang) {
  const got = await page.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const strings = {};
    const host = document.createElement('div');
    host.id = '__uiCopy';
    document.body.appendChild(host);
    let live = document.getElementById('chatLive');
    const ownLive = !live;
    if (ownLive) { live = document.createElement('div'); live.id = 'chatLive'; host.appendChild(live); }
    strings['aiSpeakerLabel()'] = window.aiSpeakerLabel();
    strings.SYSTEM_SPEAKER = window.SYSTEM_SPEAKER;
    window.announceChat(window.SYSTEM_SPEAKER, 'a '.repeat(700));
    await wait(200);
    strings['announceChat(a long text)'] = live.textContent.slice(-80);
    const frag = window.markdownFragment('| a | b |\n| - | - |\n| 1 | 2 |\n\n```\ncode\n```');
    if (frag) { host.appendChild(frag); await wait(50); }
    [...host.querySelectorAll('.md-scroll')].forEach((w, i) => { strings[`markdownFragment() group ${i + 1} aria-label`] = w.getAttribute('aria-label') || ''; });
    strings['markdownFragment() groups'] = frag ? String(host.querySelectorAll('.md-scroll').length) : 'no markdown library on this page';
    const bubble = document.createElement('div');
    host.appendChild(bubble);
    const afterMs = window.AI_SLOW.afterMs;
    window.AI_SLOW.afterMs = 1;
    window.armSlowNote(bubble);
    await wait(250);
    window.AI_SLOW.afterMs = afterMs;
    strings['armSlowNote() announces'] = live.textContent;
    bubble.appendChild(window.aiChip());
    const shown = (n) => n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden';
    strings['armSlowNote() line'] = [...bubble.querySelectorAll('.typing-note *')].filter(shown).map((n) => n.textContent).join(' | ') || bubble.querySelector('.typing-note').textContent;
    strings['aiChip()'] = bubble.querySelector('.ai-chip').innerText;
    const glosses = bubble.querySelectorAll('.bi-en').length;
    const asked = window.confirmModal({ title: 'x', body: 'x' });
    await wait(50);
    const modal = document.querySelector('.modal-overlay:last-of-type');
    for (const act of ['cancel', 'ok']) strings[`confirmModal() ${act} button`] = modal.querySelector(`[data-act="${act}"]`).innerText.trim();
    modal.querySelector('[data-act="cancel"]').click();
    await asked;
    host.remove();
    return { strings, glosses };
  });
  const bad = [];
  if (got.glosses) bad.push({ selector: 'js/ui.js', text: `${got.glosses} .bi-en`, why: 'a stacked English gloss (.bi-en) from js/ui.js' });
  for (const [what, text] of Object.entries(got.strings)) {
    if (!text) { bad.push({ selector: 'js/ui.js', text: what, why: 'wrote nothing' }); continue; }
    if (lang === 'en' ? THAI_RE.test(text) : !!DETECT.inText(text) || / \/ [A-Za-z]/.test(text)) bad.push({ selector: 'js/ui.js', text: `${what}: ${text.trim().slice(0, 60)}`, why: lang === 'en' ? 'Thai text from js/ui.js' : 'two languages from js/ui.js' });
  }
  return bad.map((o) => ({ ...o, state: 'js/ui.js called directly' }));
}

// ---- no stacked gloss left in the source ----
// `.bi-en` was the stacked English gloss. Outside Booth's own files nothing may use it: not a page, not a
// script, not a stylesheet. js/ui.js is Booth's too (its bytes are pinned by the booth promo lock), so it is
// read by what it writes on a Portal page instead (sharedScriptCopy).
const BOOTH_FILE = /^(booth[^/]*\.html|booth-sw\.js|js\/booth-[^/]*\.js|css\/booth[^/]*\.css|booth-loop\/|booth-steps\/)/;
function glossUsers() {
  const users = [];
  const walk = (dir) => {
    for (const e of readdirSync(join(PUBLIC, dir), { withFileTypes: true })) {
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (BOOTH_FILE.test(rel + (e.isDirectory() ? '/' : '')) || rel === 'js/ui.js') continue;
      if (e.isDirectory()) { walk(rel); continue; }
      if (!/\.(html|js|css)$/.test(e.name)) continue;
      readFileSync(join(PUBLIC, rel), 'utf8').split('\n').forEach((line, i) => { if (/\bbi-en\b/.test(line)) users.push(`${rel}:${i + 1}`); });
    }
  };
  walk('');
  return users;
}

// ---- the product's own terms in English ----
// A PLE is "PLE" or "Professional Learning Episode" in English, never "learning episode"; and a control says
// what its Thai says (the chat's "จบและส่ง" ends and submits). The one exception is the approved wording of a
// protected line, which is kept byte for byte (physician-ui/protected-text.json): the sentence itself, whole,
// is taken out of a source line before the line is read.
const OLD_TERM = /(?<!Professional )[Ll]earning episode/;
const PROTECTED_OLD_TERM = [...LINES.values()].map((l) => l.en).filter((en) => en && OLD_TERM.test(en));
function termFaults() {
  const bad = [];
  for (const rel of [...readdirSync(join(PUBLIC, 'js')).map((f) => `js/${f}`), ...readdirSync(PUBLIC)]) {
    if (!/\.(js|html)$/.test(rel) || BOOTH_FILE.test(rel) || rel === 'js/ui.js' || rel === 'manual.html') continue;
    readFileSync(join(PUBLIC, rel), 'utf8').split('\n').forEach((line, i) => {
      if (/^\s*(\/\/|\*|<!--)/.test(line)) return;
      if (OLD_TERM.test(PROTECTED_OLD_TERM.reduce((rest, en) => rest.split(en).join(''), line))) bad.push(`${rel}:${i + 1}: "learning episode" for a PLE`);
    });
  }
  // A Thai line does not carry more English than its English does: where the English of a pair says "PLE", its
  // Thai does not spell "Professional Learning Episode" out (lpdp.html's "your first PLE" chip at 54f6b665). A
  // pair is two halves in markup, two data attributes, the two arguments of a copy helper, or a { th, en }.
  const FULL = 'Professional Learning Episode';
  const PAIRS = [/data-lang="th"[^>]*>([^<]*)<\/span><span data-lang="en"[^>]*>([^<]*)</g, /data-[a-z]+-th="([^"]*)" data-[a-z]+-en="([^"]*)"/g,
    /\b(?:L|pair|bi|copy|pick)\(\s*'([^']*)',\s*'([^']*)'/g, /\bth: '([^']*)', en: '([^']*)'/g];
  for (const rel of [...readdirSync(join(PUBLIC, 'js')).map((f) => `js/${f}`), ...readdirSync(PUBLIC)]) {
    if (!/\.(js|html)$/.test(rel) || BOOTH_FILE.test(rel) || rel === 'js/ui.js') continue;
    const source = readFileSync(join(PUBLIC, rel), 'utf8');
    for (const re of PAIRS) for (const m of source.matchAll(re)) {
      if (m[1].includes(FULL) && !m[2].includes(FULL)) bad.push(`${rel}:${source.slice(0, m.index).split('\n').length}: the Thai line spells "${FULL}" out in English where its English says "${m[2].slice(0, 60)}"`);
    }
  }
  const end = /id="endBtn"[^>]*>(.*?)<\/button>/s.exec(readFileSync(join(PUBLIC, 'ple-chat.html'), 'utf8'));
  const halves = end && { th: (/data-lang="th">([^<]*)</.exec(end[1]) || [])[1], en: (/data-lang="en">([^<]*)</.exec(end[1]) || [])[1] };
  if (!halves || halves.th !== 'จบและส่ง' || halves.en !== 'End and submit') bad.push(`ple-chat.html: the end button reads ${JSON.stringify(halves)}, expected "จบและส่ง" and "End and submit"`);
  return bad;
}

// ---- what the server said ----
// A sentence the backend or rimpl wrote is interface text: never shown as it came, never marked data-content.
// Each place a Portal page shows a refused request is driven three ways, in each language: the server refuses
// with a code or sentence the Portal has a line for, with an English sentence it has never seen, and with a
// Thai one. The line shown must be in the page's language, must not be the server's sentence, must not sit
// under data-content, and (unless it is a toast, which goes away) must follow a live language switch.
const UNSEEN = { en: 'Zebra quota exploded in the flux capacitor.', th: 'ม้าลายโควตาระเบิดในตัวเก็บประจุ' };
// The maintenance window (backend/src/lib/maintenance.js): a 503 with no code on every route. Wherever it
// lands, the line says so, and not the page's own guess at a cause ("wrong password", "the trial is busy").
const { MAINTENANCE_MESSAGE } = createRequire(import.meta.url)(join(PUBLIC, '..', '..', 'backend', 'src', 'lib', 'maintenance.js'));
const MAINTENANCE_LINE = { th: 'ระบบปิดปรับปรุงชั่วคราว กรุณากลับมาใหม่ภายหลัง', en: 'CLICS is closed for maintenance. Please come back later.' };
const nationalId = () => { const d = [1, 1, 0, 1, 7, 0, 0, 2, 0, 7, 0, 3]; return d.join('') + ((11 - (d.reduce((sum, n, i) => sum + n * (13 - i), 0) % 11)) % 10); };
const REFUSAL_SITES = [
  { name: 'sign in', file: 'login.html', method: 'POST', path: '/auth/login', line: '#error',
    known: { status: 403, body: { error: 'Account deactivated. Contact an administrator.', code: 'deactivated' } },
    // A refusal the page has no line for is not a wrong password, whatever its status.
    more: [400, 401].map((status) => [`an unseen sentence with a ${status}`, { status, body: { error: UNSEEN.en }, not: { th: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง', en: 'Invalid email or password.' } }]),
    act: async (page) => { await page.fill('#email', 'a@conventions.test'); await page.fill('#password', 'secret-password-1'); await page.locator('#loginForm [type=submit]').click(); } },
  // The route answers 200 whether or not the account exists; a request that did not go through must say so.
  { name: 'ask for a reset link', file: 'forgot.html', method: 'POST', path: '/auth/forgot-password', line: '#formErr',
    known: { status: 429, body: { error: 'Too many reset requests — try again later.' } },
    more: [['a 500 with no body', { status: 500, body: undefined }], ['no success card', { status: 500, body: { error: UNSEEN.en }, absent: '#successCard' }]],
    act: async (page) => { await page.fill('#email', 'a@conventions.test'); await page.click('#sendBtn'); } },
  { name: 'start a PLE', file: 'dashboard.html', method: 'POST', path: '/ples', line: '#startError',
    known: { status: 403, body: { error: 'You have completed all 3 PLEs for this study.', code: 'ple_limit_reached' } },
    act: async (page) => { await page.fill('#complaint', 'ผู้ป่วยชาย ไข้สูง 2 วัน'); await page.click('#startBtn'); } },
  { name: 'give consent', file: 'dashboard.html', method: 'POST', path: '/auth/consent', line: '#consentErr', user: NO_CONSENT,
    known: { status: 500, body: { error: 'Consent insert failed.', code: 'consent_record_failed' } },
    act: async (page) => { for (const box of await page.locator('#consentChecks input').all()) await box.check(); await page.click('#consentBtn'); } },
  { name: 'new folder', file: 'dashboard.html', method: 'POST', path: '/ples/folders', line: '#shellNotice',
    known: { status: 429, body: { error: 'Too many requests — slow down.' } },
    act: async (page) => { await page.click('#shellNewFolder'); await page.fill('#shellFolderName', 'ระบบหายใจ'); await page.keyboard.press('Enter'); } },
  { name: 'send a turn', file: 'ple-chat.html', method: 'POST', path: '/ples/p-th/message', line: '#messages .msg-system:last-of-type .msg-notice',
    known: { status: 503, body: { error: 'The AI is busy. Please try again shortly.', code: 'ai_busy', retry_after_s: 5 } },
    act: async (page) => { await page.fill('#input', 'ควรตรวจอะไรต่อ'); await page.click('#sendBtn'); } },
  { name: 'end a PLE', file: 'ple-chat.html', method: 'POST', path: '/ples/p-th/end', line: '.toast', toast: true,
    known: { status: 429, body: { error: 'Too many requests — slow down.' } },
    act: async (page) => { await page.click('#endBtn'); await page.locator('.modal-overlay [data-act="ok"]').click(); } },
  // Its 400 is about the answers sent: Submit stays off, Decline (which sends none) stays open. Each code of
  // backend/src/lib/acceptability.js, and the answer with none, has its own line. No edit on the form mends a
  // 400 (an item the questionnaire no longer holds, a value the form cannot send), so Submit is still off after
  // the reader picks an answer and types a comment (`edit`).
  { name: 'submit the questionnaire', file: 'acceptability.html', method: 'POST', path: '/ples/acceptability', line: '#formMsg',
    known: { status: 409, body: { error: 'Complete a learning episode first.', code: 'no_completed_ple' } },
    more: [
      ['invalid answers: an unknown item', { status: 400, body: { error: 'Invalid answers.', code: 'unknown_item', item: 'zz' }, line: { th: 'คำตอบไม่ถูกต้อง: มีข้อที่ไม่อยู่ในแบบสอบถาม', en: 'Invalid answers: one is for an item that is not in the questionnaire.' } }],
      ['invalid answers: outside the scale', { status: 400, body: { error: 'Invalid answers.', code: 'out_of_scale', item: 'zz' }, line: { th: 'คำตอบไม่ถูกต้อง: มีคำตอบที่อยู่นอกช่วงคะแนน', en: 'Invalid answers: one is outside the scale.' } }],
      ['invalid answers: not an object', { status: 400, body: { error: 'Invalid answers.', code: 'answers_not_an_object' }, line: { th: 'คำตอบไม่ถูกต้อง', en: 'Invalid answers.' } }],
      ['invalid answers, with no code', { status: 400, body: { error: 'Invalid answers.' }, line: { th: 'คำตอบไม่ถูกต้อง', en: 'Invalid answers.' } }],
    ],
    sends: ['#saveBtn', '#skipBtn'], pressed: '#saveBtn', openAfter400: ['#skipBtn'],
    edit: async (page) => { await page.locator('#content input[type=radio]').nth(1).check(); await page.fill('#comments', 'ขอแก้คำตอบ'); },
    act: async (page) => { await page.click('#saveBtn'); } },
  { name: 'save a reflection', file: 'ple-reflect.html', method: 'POST', path: '/ples/p-ended/reflection', line: '#formMsg',
    known: { status: 409, body: { error: 'This session is not awaiting a reflection.', code: 'not_awaiting_reflection', status: 'evaluated' }, leads: '#resultLink' },
    sends: ['#saveBtn', '#skipBtn'], pressed: '#saveBtn',
    act: async (page) => { await page.click('#saveBtn'); } },
  // The profile menu's "Request auditor role": every answer but the three the button has a state for shows a line.
  { name: 'ask for the auditor role', file: 'dashboard.html', method: 'POST', path: '/auth/request-auditor', line: '#shellAuditorMsg',
    known: { status: 403, body: { error: 'Only physicians can request auditor rights.' }, line: { th: 'เฉพาะแพทย์เท่านั้นที่ขอสิทธิ์ผู้ตรวจได้', en: 'Only physicians can request auditor rights.' } },
    more: [['asked too often', { status: 429, body: { error: 'Too many requests — slow down.' }, line: { th: 'ส่งคำขอถี่เกินไป กรุณารอสักครู่แล้วลองใหม่', en: 'Too many requests. Please wait a moment and try again.' } }],
      // A refusal the Portal has no line for and that asking again cannot mend: the button's own line with no
      // "try again" in it, which no other answer here reaches.
      ['an unseen sentence with a 404', { status: 404, body: { error: UNSEEN.en }, line: { th: 'ส่งคำขอไม่สำเร็จ', en: 'Could not send the request.' }, final: true }]],
    sends: ['#shellAuditorRequest button'], pressed: '#shellAuditorRequest button',
    act: async (page) => { await page.click('#shellProfileBtn'); await page.locator('#shellAuditorRequest button').waitFor({ state: 'visible', timeout: 6000 }); await page.click('#shellAuditorRequest button'); } },
  { name: 'save payment details', file: 'payment.html', method: 'POST', path: '/auth/payment-info', line: '#formMsg',
    known: { status: 429, body: { error: 'Too many requests — slow down.' } },
    act: async (page) => { await page.fill('#account_name', 'สมศรี ใจดี'); await page.fill('#promptpay', '0812345678'); await page.click('#saveBtn'); } },
  { name: 'submit identity', file: 'identity.html', method: 'POST', path: '/auth/identity/national-id', line: '#formMsg',
    known: { status: 409, body: { error: 'เลขนี้ถูกใช้กับบัญชีอื่นแล้ว กรุณาติดต่อผู้ดูแล / That number is already registered to another account. Please contact an administrator.', code: 'national_id_already_used' } },
    act: async (page) => { await page.fill('#national_id', nationalId()); await page.fill('#license_number', '12345'); await page.click('#saveBtn'); } },
  { name: 'accept an invitation', file: 'invite.html', method: 'POST', path: '/auth/invite/t/accept', line: '#acceptErr',
    known: { status: 409, body: { error: 'This invite has already been used.' } },
    act: async (page) => { await page.fill('#th', 'สมศรี ใจดี'); await page.fill('#en', 'Somsri Jaidee'); await page.fill('#password', 'secret-password-1'); await page.click('#passwordBtn'); } },
  { name: 'send a guest turn', file: 'guest-chat.html', method: 'POST', path: '/guest/message', line: '#messages .msg-system:last-of-type',
    known: { status: 503, body: { error: 'Guest trial is busy right now — please try again later or request an account.', reason: 'global_cap' } },
    act: async (page) => { await page.fill('#input', 'ไข้สูง ควรทำอย่างไร'); await page.click('#sendBtn'); } },
  { name: 'a guest turn after the session ended', file: 'guest-chat.html', method: 'POST', path: '/guest/message', line: '#hint', unseenStatus: 403,
    known: { status: 403, body: { error: 'Guest session ended (max 2 prompts). Request an account to continue.', reason: 'ended' } },
    act: async (page) => { await page.fill('#input', 'ไข้สูง ควรทำอย่างไร'); await page.click('#sendBtn'); } },
  { name: 'start a guest session', file: 'guest-chat.html', method: 'POST', path: '/guest/start', line: '#messages .msg-system:last-of-type',
    known: { status: 429, body: { error: 'Too many requests — slow down.' } },
    act: async () => {} },
];
const refusalCases = (site) => [
  ['a known refusal', site.known],
  ['an unseen English sentence', { status: site.unseenStatus || 500, body: { error: UNSEEN.en } }],
  ['an unseen Thai sentence', { status: site.unseenStatus || 500, body: { error: UNSEEN.th } }],
  ['a validation object', { status: site.unseenStatus || 400, body: { error: { formErrors: [], fieldErrors: { zebra_field: ['Zebra is required'] } } } }],
  // (not where the site is one status's own branch: a 503 does not reach it)
  ...(site.unseenStatus ? [] : [['the maintenance window', { status: 503, body: { error: MAINTENANCE_MESSAGE, maintenance: true }, line: MAINTENANCE_LINE }]]),
  ...(site.more || []),
];
// The line a refusal put on screen, as it shows.
const readLine = (page, selector) => page.evaluate((selector) => {
  const el = [...document.querySelectorAll(selector)].pop();
  if (!el) return null;
  const shown = el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  return { shown, text: el.innerText.trim(), content: !!el.closest('[data-content]') || !!el.querySelector('[data-content]'), all: document.body.innerText };
}, selector);
function lineFaults(got, lang, answer) {
  if (!got || !got.shown || !got.text) return ['shows no line'];
  const faults = [];
  if (got.content) faults.push('marks its line data-content (stored data only)');
  const sent = answer.body && typeof answer.body.error === 'string' ? answer.body.error : 'zebra_field';
  if (answer.not && got.text.includes(answer.not[lang])) faults.push(`its line reads "${got.text.slice(0, 60)}": a cause the server did not give`);
  // (where the Portal's own English line reads as the server's sentence does, the English page shows those
  // words as its line; the Thai page must still not)
  const ownWords = lang === 'en' && !!answer.line && answer.line.en === sent;
  if ((!ownWords && got.all.includes(sent)) || /zebra/i.test(got.all) || got.all.includes(UNSEEN.th)) faults.push(`shows what the server sent: "${got.text.slice(0, 60)}"`);
  if (lang === 'en' ? THAI_RE.test(got.text) : !THAI_RE.test(got.text) || !!DETECT.inText(got.text)) faults.push(`its line is not in the page's language (${lang}): "${got.text.slice(0, 60)}"`);
  if (answer.line && !got.text.includes(answer.line[lang])) faults.push(`its line reads "${got.text.slice(0, 60)}", expected "${answer.line[lang]}"`);
  // `final`: asking again cannot mend this refusal, so its line does not ask for another try.
  if (answer.final && /ลองใหม่|ลองอีกครั้ง|try again/i.test(got.text)) faults.push(`its line asks for another try ("${got.text.slice(0, 60)}") after a refusal that asking again cannot mend`);
  return faults;
}
// ---- no Retry where a retry cannot succeed ----
// A refusal the server decided on (a 4xx other than 408 and 429) meets the same request again the same way. A
// site that names the controls that send its request (`sends`) must then leave none of them on, and show no
// control that reads Retry, in the page's own content (#main) or in the block the control sits in. The rule is
// held here on its own, not read from js/api.js serverCopy.mayRetry. `openAfter400`: a control that sends a
// different request (Decline sends no answers) stays on after a 400, which is about what was sent. After an
// answer that may succeed if sent again (a 5xx, the maintenance window, a 429) the pressed control is on again:
// the form is not left dead. `leads`: the link a refusal must give in place of the form. The sidebar's own Retry
// (#shellRetry) belongs to another request, the history load, and is not read here.
const cannotSucceedAgain = (status) => status >= 400 && status < 500 && status !== 408 && status !== 429;
async function retryFaults(page, site, answer) {
  if (!site.sends) return [];
  const got = await page.evaluate(({ sends, pressed, leads }) => {
    const shown = (n) => !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden';
    const one = (sel) => document.querySelector(sel);
    const scope = [document.getElementById('main'), one(pressed) && one(pressed).parentElement].filter(Boolean);
    return {
      off: Object.fromEntries(sends.map((sel) => [sel, one(sel) ? one(sel).disabled === true : null])),
      retry: scope.flatMap((root) => [...root.querySelectorAll('button, a, input[type=button], input[type=submit]')]).filter(shown)
        .map((n) => (n.innerText || n.value || '').trim()).filter((t) => /retry|ลองใหม่|ลองอีกครั้ง|try again/i.test(t)),
      leads: leads ? shown(one(leads)) : null,
    };
  }, { sends: site.sends, pressed: site.pressed, leads: answer.leads || null });
  const faults = [];
  for (const [sel, off] of Object.entries(got.off)) if (off === null) faults.push(`${sel} is not on the page`);
  if (cannotSucceedAgain(answer.status)) {
    const open = answer.status === 400 ? site.openAfter400 || [] : [];
    for (const sel of site.sends) {
      if (open.includes(sel)) { if (got.off[sel] === true) faults.push(`after a ${answer.status}, ${sel} is off, though it sends a different request`); }
      else if (got.off[sel] === false) faults.push(`after a ${answer.status}, which the same request would meet again, ${sel} is on again: a Retry where a retry cannot succeed`);
    }
    if (got.retry.length) faults.push(`after a ${answer.status} a control reads "${got.retry[0]}": a Retry where a retry cannot succeed`);
  } else if (got.off[site.pressed] === true) faults.push(`after a ${answer.status}, which may succeed if sent again, ${site.pressed} stays off`);
  if (answer.leads && !got.leads) faults.push(`shows no ${answer.leads}: the refusal leaves the reader nowhere to go`);
  return faults;
}

async function scanRefusals(portal) {
  const bad = [];
  for (const site of REFUSAL_SITES) {
    const pg = pages().find((p) => p.file === site.file);
    for (const lang of LANGS) for (const [name, answer] of refusalCases(site)) {
      const where = `${pg.path} [${lang}] ${site.name}, ${name}`;
      try {
        languageApi(portal, { me: site.user ? { consented_at: null } : {}, over: (req, res, path) => {
          if (req.method === site.method && path === site.path) {
            if (answer.body === undefined) { res.writeHead(answer.status); res.end(); } else json(res, answer.status, answer.body);
            return true;
          }
        } });
        const page = await openIn(portal, pg, lang, site.user ? { user: site.user } : {});
        await site.act(page);
        await page.locator(site.line).last().waitFor({ state: 'visible', timeout: 6000 });
        await settle(150);
        for (const f of lineFaults(await readLine(page, site.line), lang, answer)) bad.push(`${where}: ${f}`);
        for (const f of await retryFaults(page, site, answer)) bad.push(`${where}: ${f}`);
        if (site.edit && answer.status === 400) {
          // What the reader does next on the form changes nothing about a 400: the controls are read again.
          await site.edit(page);
          await settle(150);
          for (const f of await retryFaults(page, site, answer)) bad.push(`${where}, then an answer picked and a comment typed: ${f}`);
        }
        if (answer.absent && await page.locator(answer.absent).isVisible()) bad.push(`${where}: ${answer.absent} is on screen, as if the request had gone through`);
        for (const o of await scanLanguage(page, lang)) bad.push(`${where}: ${o.selector}: ${o.why}: "${o.text}"`);
        if (!site.toast) {
          // The line is still on screen when the reader switches language: it must switch with the page.
          const other = lang === 'en' ? 'th' : 'en';
          await page.evaluate((to) => window.clicsLang.set(to), other);
          await settle(150);
          for (const f of lineFaults(await readLine(page, site.line), other, answer)) bad.push(`${where}, then switched to ${other}: ${f}`);
          for (const o of await scanLanguage(page, other)) bad.push(`${where}, then switched to ${other}: ${o.selector}: ${o.why}: "${o.text}"`);
        }
      } catch (e) { bad.push(`${where}: ${e.message.split('\n')[0]}`); }
      for (const ctx of portal.browser.contexts()) await ctx.close();
    }
  }
  languageApi(portal);
  return bad;
}
// The same rule, read from the source, for the places a stub cannot drive (the Google and Supabase flows): no
// Portal script hands what a response said to the page.
function serverTextUsers() {
  const users = [];
  const SHOWS = /(textContent|innerHTML|innerText|insertAdjacentHTML|toast\(|renderMessage\(|endSession\(|onError\(|setSentence|showSentence|serverText)/;
  const SAID = /(\b(res|r|data|body|sent|err|error|e|check|ple|d)\??\.(body\??\.)?(error|message)\b(?!\s*(\)|&&|\|\||\?\.code|\.code|\s*===|\s*!==))|error\.message|err\.message)/;
  for (const rel of [...readdirSync(join(PUBLIC, 'js')).map((f) => `js/${f}`), ...readdirSync(PUBLIC), 'auth/callback.html']) {
    if (!/\.(js|html)$/.test(rel) || BOOTH_FILE.test(rel) || rel === 'js/scrollcraft.js') continue;
    readFileSync(join(PUBLIC, rel), 'utf8').split('\n').forEach((line, i) => {
      if (/^\s*(\/\/|\*|<!--)/.test(line)) return;
      if (SHOWS.test(line) && SAID.test(line)) users.push(`${rel}:${i + 1}`);
    });
  }
  return users;
}

// ---- the switch ----
const switchButtons = (page, scope = '') => page.locator(`${scope} .lang-switch [data-set-lang]`);
async function switchState(page, scope = '') {
  return page.evaluate((scope) => {
    const shown = (n) => n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden';
    const buttons = [...document.querySelectorAll(`${scope} .lang-switch [data-set-lang]`)].filter(shown);
    return {
      lang: document.documentElement.lang,
      buttons: buttons.map((b) => ({ to: b.getAttribute('data-set-lang'), label: b.textContent.trim(), pressed: b.getAttribute('aria-pressed'), tag: b.tagName })),
      group: buttons[0] ? (buttons[0].closest('.lang-switch').getAttribute('aria-label') || '') : '',
      th: [...document.querySelectorAll('[data-lang="th"], .bi > [lang="th"]')].filter(shown).length,
      en: [...document.querySelectorAll('[data-lang="en"], .bi > [lang="en"]')].filter(shown).length,
      // A half of a copy pair: data-lang, or the workshop page's own `.bi > [lang]`.
      mark: window.__sameDocument === true,
    };
  }, scope);
}
// The switch as a reader meets it: two buttons TH and EN, the pressed one the page's language; EN turns the
// page English in place, TH turns it back.
async function assertSwitch(page, where, scope = '') {
  await page.evaluate(() => { window.__sameDocument = true; });
  const before = await switchState(page, scope);
  if (before.buttons.map((b) => b.to + ':' + b.label).join(' ') !== 'th:TH en:EN') fail(`${where}: the language switch must show two buttons, TH then EN; found ${JSON.stringify(before.buttons)}`);
  if (before.buttons.some((b) => b.tag !== 'BUTTON')) fail(`${where}: the language switch is not made of buttons`);
  if (before.lang !== 'th' || before.buttons[0].pressed !== 'true' || before.buttons[1].pressed !== 'false') fail(`${where}: with nothing stored the page is ${before.lang} and the switch says ${JSON.stringify(before.buttons)}`);
  if (!before.group || /[A-Za-z]{3}/.test(before.group)) fail(`${where}: in Thai the switch's group is named "${before.group}"`);
  if (before.en) fail(`${where}: ${before.en} English halves show in Thai`);
  await switchButtons(page, scope).nth(1).click();
  const en = await switchState(page, scope);
  if (!en.mark) fail(`${where}: choosing EN reloaded the page`);
  if (en.lang !== 'en' || en.buttons[1].pressed !== 'true' || en.buttons[0].pressed !== 'false') fail(`${where}: after EN the page is ${en.lang} and the switch says ${JSON.stringify(en.buttons)}`);
  if (en.th || !en.en) fail(`${where}: after EN ${en.th} Thai halves and ${en.en} English halves show`);
  if (/[฀-๿]/.test(en.group) || !en.group) fail(`${where}: in English the switch's group is named "${en.group}"`);
  if (await page.evaluate(() => localStorage.getItem('clics_lang')) !== 'en') fail(`${where}: EN was not stored under clics_lang`);
  await switchButtons(page, scope).nth(0).click();
  const th = await switchState(page, scope);
  if (th.lang !== 'th' || !th.mark || th.en) fail(`${where}: TH did not turn the page back to Thai in place`);
}
async function assertSwitchFloors(page, where, scope = '') {
  await assertTouchTarget(switchButtons(page, scope));
  await assertTextFloor(switchButtons(page, scope));
  await assertContrast(page, `${scope} .lang-switch [data-set-lang]`, `the language switch ${where}`);
}
const openProfile = async (page, phone) => {
  if (phone) await page.click('#shellOpener');
  await page.click('#shellProfileBtn');
  await page.locator('#shellProfileMenu .lang-switch').waitFor();
};

export default {
  // One language on every non-Booth page, in each language.
  'portal-language/one-language': async ({ portal }) => {
    languageApi(portal);
    const bad = [];
    for (const pg of pages()) {
      const counts = {};
      for (const lang of LANGS) {
        let found;
        try { found = await scanPage(portal, pg, lang); } catch (e) { found = [{ selector: 'page', text: e.message.split('\n')[0], why: 'the page could not be scanned' }]; }
        for (const ctx of portal.browser.contexts()) await ctx.close();
        counts[lang] = found.length;
        for (const o of found) console.log(`    ${pg.path} [${lang}] ${o.selector}${o.state ? ` (${o.state})` : ''}: ${o.why}: "${o.text}"`);
      }
      console.log(`  ${counts.en || counts.th ? 'FAIL' : 'ok  '} ${pg.path}: ${counts.en} Thai string(s) in English, ${counts.th} stacked or English-only label(s) in Thai`);
      if (counts.en || counts.th) bad.push(`${pg.path} (en ${counts.en}, th ${counts.th})`);
    }
    // No stacked gloss is left in the source, and no script hands a server's sentence to the page.
    const glosses = glossUsers();
    for (const g of glosses) console.log(`    ${g}: uses .bi-en, the stacked English gloss`);
    console.log(`  ${glosses.length ? 'FAIL' : 'ok  '} .bi-en outside Booth's files: ${glosses.length} use(s)`);
    const said = serverTextUsers();
    for (const u of said) console.log(`    ${u}: shows what a response said (its error or message) as it came`);
    console.log(`  ${said.length ? 'FAIL' : 'ok  '} a response's own sentence shown by a script: ${said.length} place(s)`);
    const terms = termFaults();
    for (const t of terms) console.log(`    ${t}`);
    console.log(`  ${terms.length ? 'FAIL' : 'ok  '} the product's terms in English: ${terms.length} fault(s)`);
    // What the server said, at each place a page shows a refusal, and after a live switch.
    const refusals = await scanRefusals(portal);
    for (const r of refusals) console.log(`    ${r}`);
    console.log(`  ${refusals.length ? 'FAIL' : 'ok  '} refusals: ${REFUSAL_SITES.length} places x ${LANGS.length} languages x 4 answers and the maintenance window, ${refusals.length} fault(s)`);
    // The scan itself, on what it is there to catch.
    const controls = await scanControlFaults(portal);
    for (const c of controls) console.log(`    ${c}`);
    console.log(`  ${controls.length ? 'FAIL' : 'ok  '} the scan's controls: ${SCAN_CONTROLS.length} case(s), ${controls.length} fault(s)`);
    const type = await thaiLabelTypeFaults(portal);
    for (const t of type) console.log(`    ${t}`);
    console.log(`  ${type.length ? 'FAIL' : 'ok  '} the Thai half of an eyebrow and of the artifact panel's kind: ${type.length} fault(s)`);
    const reset = await resetCardTypeFaults(portal);
    for (const r of reset) console.log(`    ${r}`);
    console.log(`  ${reset.length ? 'FAIL' : 'ok  '} the /reset loading and dead-link cards at the Thai text floor: ${reset.length} fault(s)`);
    const faults = [...(bad.length ? [`${bad.length} page(s) show two languages or the wrong one: ${bad.join(', ')}`] : []),
      ...(controls.length ? [`the scan misses its controls: ${controls.join('; ')}`] : []),
      ...type,
      ...reset,
      ...(glosses.length ? [`.bi-en is still used in ${glosses.join(', ')}`] : []),
      ...(said.length ? [`a response's own sentence is shown in ${said.join(', ')}`] : []),
      ...(terms.length ? [`English terms: ${terms.join('; ')}`] : []),
      ...(refusals.length ? [`${refusals.length} refusal fault(s): ${refusals[0]}`] : [])];
    if (faults.length) fail(faults.join('; '));
  },

  // The switch sits in the profile menu, and on every signed-out page.
  'portal-language/switch-in-profile': async ({ portal }) => {
    languageApi(portal);
    const dashboard = pages().find((p) => p.file === 'dashboard.html');
    const page = await openIn(portal, dashboard, 'th');
    if (await page.locator('.lang-switch').evaluateAll((els) => els.some((e) => !e.closest('#shellProfileMenu')))) fail('a signed-in page has a language switch outside the profile menu');
    await page.fill('#complaint', 'ผู้ป่วยหญิง ไข้ 3 วัน');
    await openProfile(page, false);
    await assertSwitch(page, 'the profile menu', '#shellProfileMenu');
    if (await page.inputValue('#complaint') !== 'ผู้ป่วยหญิง ไข้ 3 วัน') fail('switching the language lost the message being typed');
    await assertContrast(page, '#shellProfileMenu .lang-switch [data-set-lang]', 'the language switch in the profile menu');
    // Reached and pressed from the keyboard.
    await page.locator('#shellProfileBtn').focus();
    let reached = false;
    for (let i = 0; i < 20 && !reached; i++) {
      await page.keyboard.press('Tab');
      reached = await page.evaluate(() => document.activeElement.matches('#shellProfileMenu .lang-switch [data-set-lang="en"]'));
    }
    if (!reached) fail('Tab from the profile button never reaches the EN button');
    await page.keyboard.press('Enter');
    if (await page.evaluate(() => document.documentElement.lang) !== 'en') fail('Enter on the EN button did not switch the language');
    for (const storage of [{}, { clics_theme: 'dark' }]) {
      const phone = await openIn(portal, dashboard, 'th', { phone: true, storage });
      await openProfile(phone, true);
      await assertSwitchFloors(phone, `in the profile menu (${storage.clics_theme || 'light'})`, '#shellProfileMenu');
      await phone.context().close();
    }
    await page.context().close();
    const missing = [];
    for (const pg of pages().filter((p) => p.who === 'signed-out')) {
      const desk = await openIn(portal, pg, 'th');
      if (!(await switchButtons(desk).count()) || !(await switchButtons(desk).first().isVisible())) { missing.push(pg.path); await desk.context().close(); continue; }
      await assertSwitch(desk, pg.path);
      await desk.context().close();
      for (const storage of [{}, { clics_theme: 'dark' }]) {
        const phone = await openIn(portal, pg, 'th', { phone: true, storage });
        await assertSwitchFloors(phone, `on ${pg.path} (${storage.clics_theme || 'light'})`);
        await phone.context().close();
      }
    }
    if (missing.length) fail(`no language switch on ${missing.join(', ')}`);
  },

  // Thai with nothing stored; the choice is stored under clics_lang, survives a reload, another page and Sign out;
  // the old manual-language choice is carried over once.
  'portal-language/choice-remembered': async ({ portal }) => {
    languageApi(portal);
    const all = pages();
    const login = all.find((p) => p.file === 'login.html');
    const stored = (page) => page.evaluate(() => ({ lang: document.documentElement.lang, key: localStorage.getItem('clics_lang'), old: localStorage.getItem('clics_manual_lang'), token: localStorage.getItem('clics_token') }));
    const page = await openIn(portal, login, 'th');
    let s = await stored(page);
    if (s.lang !== 'th' || s.key !== null) fail(`with nothing stored the page is ${s.lang} and clics_lang is ${s.key}`);
    await switchButtons(page).nth(1).click();
    s = await stored(page);
    if (s.key !== 'en') fail(`after EN clics_lang is ${s.key}`);
    await page.reload({ waitUntil: 'load' });
    if ((await stored(page)).lang !== 'en') fail('a reload lost the English choice');
    for (const path of ['/forgot', '/privacy']) {
      await page.goto(portal.origin + path, { waitUntil: 'load' });
      if ((await stored(page)).lang !== 'en') fail(`${path} opened in Thai after English was chosen on /login`);
    }
    await page.context().close();
    // The old key, alone: English once, and from then on the new key.
    const old = await openIn(portal, login, 'th', { storage: { clics_manual_lang: 'en' } });
    s = await stored(old);
    if (s.lang !== 'en' || s.key !== 'en') fail(`a device holding only clics_manual_lang=en opened ${s.lang} with clics_lang ${s.key}`);
    await old.evaluate(() => localStorage.removeItem('clics_manual_lang'));
    await old.reload({ waitUntil: 'load' });
    if ((await stored(old)).lang !== 'en') fail('the carried-over choice did not hold without the old key');
    await old.context().close();
    const both = await openIn(portal, login, 'th', { storage: { clics_lang: 'th', clics_manual_lang: 'en' } });
    if ((await stored(both)).lang !== 'th') fail('the old key overrode a stored clics_lang');
    await both.context().close();
    // Sign out, by the menu and by each ?logout=1 address, keeps the choice and drops the session.
    const signedIn = await openIn(portal, all.find((p) => p.file === 'dashboard.html'), 'en');
    await openProfile(signedIn, false);
    await signedIn.click('#logoutBtn');
    await signedIn.waitForURL((u) => u.pathname === '/login');
    s = await stored(signedIn);
    if (s.token !== null || s.key !== 'en' || s.lang !== 'en') fail(`after Sign out: token ${s.token}, clics_lang ${s.key}, page ${s.lang}`);
    await signedIn.context().close();
    for (const path of ['/login?logout=1', '/?logout=1']) {
      const out = await portal.open('/favicon.svg', { signedIn: false });
      await out.evaluate(() => { localStorage.setItem('clics_token', 'conventions'); localStorage.setItem('clics_lang', 'en'); });
      await out.goto(portal.origin + path, { waitUntil: 'load' });
      await out.waitForURL((u) => u.pathname === '/login' && !u.search);
      await out.locator('#loginForm').waitFor();
      s = await stored(out);
      if (s.token !== null || s.key !== 'en' || s.lang !== 'en') fail(`after ${path}: token ${s.token}, clics_lang ${s.key}, page ${s.lang}`);
      await out.context().close();
    }
  },

  // <html lang> is the choice on every page, already when <body> starts and at DOMContentLoaded.
  'portal-language/html-lang': async ({ portal }) => {
    languageApi(portal);
    const bad = [];
    for (const pg of pages()) for (const lang of LANGS) {
      const page = await portal.open('/favicon.svg', { signedIn: false });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.evaluate(([u, signedIn, lang]) => {
        if (signedIn) { localStorage.setItem('clics_token', 'conventions'); localStorage.setItem('clics_user', JSON.stringify(u)); }
        if (lang === 'en') localStorage.setItem('clics_lang', 'en');
      }, [TH_USER, pg.who === 'signed-in', lang]);
      // Each document this tab loads notes its own lang at the two moments, where the next document can read it.
      await page.addInitScript(() => {
        const note = (when) => {
          try {
            const seen = JSON.parse(sessionStorage.getItem('__lang_seen') || '[]');
            seen.push({ path: location.pathname, when, lang: document.documentElement.getAttribute('lang') });
            sessionStorage.setItem('__lang_seen', JSON.stringify(seen));
          } catch {}
        };
        new MutationObserver((_, obs) => { if (document.body) { obs.disconnect(); note('body'); } }).observe(document, { childList: true, subtree: true });
        document.addEventListener('DOMContentLoaded', () => note('DOMContentLoaded'));
      });
      await page.goto(portal.origin + pg.path, { waitUntil: 'load' });
      if (pg.redirects) await page.waitForURL((u) => u.pathname === pg.redirects, { timeout: 8000 });
      await settle(150);
      const seen = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__lang_seen') || '[]'));
      const now = await page.evaluate(() => document.documentElement.getAttribute('lang'));
      if (!seen.some((s) => s.when === 'body')) bad.push(`${pg.path} [${lang}]: no document was observed`);
      for (const s of seen) if (s.lang !== lang) bad.push(`${pg.path} [${lang}]: lang="${s.lang}" at ${s.when} of ${s.path}`);
      if (now !== lang) bad.push(`${pg.path} [${lang}]: lang="${now}" once loaded`);
      await page.context().close();
    }
    // The tab title is the choice's too, before any other script runs: js/lang.js, synchronous in <head>, writes
    // it from <html data-title-th/-en>. Every script but js/lang.js is refused here, so nothing later can set it.
    for (const pg of pages()) {
      const html = readFileSync(join(PUBLIC, pg.file), 'utf8');
      const tag = (html.match(/<html\b[^>]*>/g) || []).find((t) => /\blang="/.test(t)) || '';
      const want = { th: (/data-title-th="([^"]*)"/.exec(tag) || [])[1], en: (/data-title-en="([^"]*)"/.exec(tag) || [])[1] };
      if (!/<title>[^<]+<\/title>/.test(html)) bad.push(`${pg.path}: the page has no <title>`);
      if (!want.th || !want.en) { bad.push(`${pg.path}: <html> lacks data-title-th or data-title-en, so the tab title cannot follow the language`); continue; }
      if (THAI_RE.test(want.en) || DETECT.inText(want.th)) bad.push(`${pg.path}: its titles are "${want.th}" (th) and "${want.en}" (en)`);
      if (pg.redirects) continue;   // it leaves before it has a tab title to read
      for (const lang of LANGS) {
        const page = await portal.open('/favicon.svg', { signedIn: false });
        await page.evaluate(([u, signedIn, lang]) => {
          if (signedIn) { localStorage.setItem('clics_token', 'conventions'); localStorage.setItem('clics_user', JSON.stringify(u)); }
          if (lang === 'en') localStorage.setItem('clics_lang', 'en');
        }, [TH_USER, pg.who === 'signed-in', lang]);
        await page.route((u) => u.pathname.endsWith('.js') && u.pathname !== '/js/lang.js', (r) => r.abort());
        await page.goto(portal.origin + pg.path, { waitUntil: 'domcontentloaded' });
        const title = await page.title();
        if (title !== want[lang]) bad.push(`${pg.path} [${lang}]: with only js/lang.js run the tab title is "${title}", expected "${want[lang]}"`);
        await page.context().close();
      }
    }
    for (const b of bad) console.log('    ' + b);
    if (bad.length) fail(`<html lang> or the tab title does not follow the choice on ${new Set(bad.map((b) => b.split(' ')[0])).size} page(s): ${bad[0]}`);
  },

  // The same message, sent with the interface in Thai and in English, is the same request: from a PLE and from
  // the guest trial.
  'portal-language/reply-language-independent': async ({ portal }) => {
    for (const [file, endpoint] of [['ple-chat.html', '/ples/p-th/message'], ['guest-chat.html', '/guest/message']]) {
      const chat = pages().find((p) => p.file === file);
      const sent = {};
      for (const lang of LANGS) {
        languageApi(portal, { over: (req, res, path) => {
          if (path === '/ples/p-th/message' && req.method === 'POST') { json(res, 200, { content: 'รับทราบ', refs: [], socratic_question: null, message_id: 'm9', turn_count: 3, token_count: 0 }); return true; }
          if (path === '/guest/message' && req.method === 'POST') { json(res, 200, { content: 'รับทราบ', refs: [], socratic_question: null, prompts_remaining: 1, session_ended: false }); return true; }
        } });
        const page = await openIn(portal, chat, lang);
        if (await page.evaluate(() => document.documentElement.lang) !== lang) fail(`${chat.path} opened in ${lang === 'en' ? 'Thai' : 'English'} when ${lang} was stored`);
        const request = page.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname.endsWith(endpoint));
        await page.locator('#input:not([disabled])').waitFor({ timeout: 8000 });
        await page.fill('#input', 'What would you check first? ผู้ป่วยมีไข้');
        await page.click('#sendBtn');
        const r = await request;
        const u = new URL(r.url());
        const body = r.postDataJSON();
        // The turn's key is random by design; that it is there is what must match.
        if (typeof body.client_turn_id === 'string') body.client_turn_id = '<key>';
        sent[lang] = { path: u.pathname, query: u.search, body, headers: await r.allHeaders() };
        await page.context().close();
      }
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      if (sent.th.path !== sent.en.path || sent.th.query !== sent.en.query) fail(`${chat.path}: the turn goes to ${sent.th.path}${sent.th.query} in Thai and ${sent.en.path}${sent.en.query} in English`);
      if (!same(sent.th.body, sent.en.body)) fail(`${chat.path}: the turn's body differs with the interface language: ${JSON.stringify(sent.th.body)} in Thai, ${JSON.stringify(sent.en.body)} in English`);
      const names = [...new Set([...Object.keys(sent.th.headers), ...Object.keys(sent.en.headers)])];
      const differ = names.filter((n) => sent.th.headers[n] !== sent.en.headers[n]);
      if (differ.length) fail(`${chat.path}: the turn's headers differ with the interface language: ${differ.join(', ')}`);
      for (const [where, text] of [['query', sent.en.query], ['headers', JSON.stringify(sent.en.headers)], ['body', JSON.stringify(Object.keys(sent.en.body))]]) {
        if (/clics_lang|interface|ui_lang|locale/i.test(text)) fail(`${chat.path}: the turn's ${where} names the interface language: ${text}`);
      }
    }
  },

  // Protected text: the list is the one generated from master (its sha256 is pinned here, and where the commit
  // is in the clone the list is generated again and compared), every marked line is a line of it, and every
  // line of it is shown, in each language, exactly as the list holds it: on the page as it opens, or in the
  // state that shows it (the questionnaire after it is sent, declined, answered before, or not yet open).
  'portal-language/protected-text': async ({ portal }) => {
    languageApi(portal);
    const bad = [];
    const sum = PROTECTED_TEXT.digest(PROTECTED);
    if (sum !== PROTECTED_SHA256) bad.push(`physician-ui/protected-text.json is not the list generated from ${PROTECTED_TEXT.MASTER} (sha256 ${sum.slice(0, 12)}, expected ${PROTECTED_SHA256.slice(0, 12)}): a line is never edited by hand, regenerate it with node scripts/conventions/protected-text.mjs`);
    if (PROTECTED_TEXT.masterHere()) {
      try { for (const d of PROTECTED_TEXT.differences(JSON.parse(PROTECTED_TEXT.generate()), PROTECTED)) bad.push(`the list against ${PROTECTED_TEXT.MASTER}: ${d}`); }
      catch (e) { bad.push(`the list could not be generated from ${PROTECTED_TEXT.MASTER}: ${e.message.split('\n')[0]}`); }
    } else console.log(`    commit ${PROTECTED_TEXT.MASTER} is not in this clone: the list was held to its pinned sha256 only`);
    const items = PROTECTED.texts.find((t) => t.id === 'acceptability').lines.filter((l) => l.id.startsWith('acceptability/item-'));
    if (items.length !== SURVEY.ITEMS.length) bad.push(`the list holds ${items.length} survey items, the backend ${SURVEY.ITEMS.length}`);
    for (const it of SURVEY.ITEMS) {
      const line = LINES.get(`acceptability/item-${it.key}`);
      if (!line) bad.push(`survey item ${it.key} is not in the list`);
      else for (const k of LANGS) if (line[k] !== it[k]) bad.push(`survey item ${it.key}: the backend's ${k} wording is not the list's`);
    }
    const read = (page) => page.evaluate(() => [...document.querySelectorAll('[data-protected]')].map((el) => ({
      id: el.getAttribute('data-protected'), half: el.getAttribute('data-lang'), text: el.textContent,
      shown: el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden',
    })));
    const pageOf = (pg) => '/' + pg.path.split('?')[0].replace(/^\//, '');
    for (const pg of pages()) {
      if (pg.redirects) continue;
      const texts = PROTECTED.texts.filter((t) => t.page === pageOf(pg));
      for (const lang of texts.length ? LANGS : ['th']) {
        const consent = texts.some((t) => t.id === 'consent');
        const seen = new Set();   // the lines shown, in any state, in this language
        // One state of the page: what is marked there is a line of this page, and reads as the list has it.
        const view = async (page, state) => {
          const where = `${pg.path} [${lang}]${state ? ' ' + state : ''}`;
          const marked = await read(page);
          for (const m of marked) {
            const line = LINES.get(m.id);
            const want = line && (lang === 'en' ? (line.en ?? line.th) : (line.th ?? line.en));
            if (!line) bad.push(`${where}: data-protected="${m.id}" is not a line of physician-ui/protected-text.json`);
            else if (line.page !== pageOf(pg)) bad.push(`${where}: line ${m.id} belongs to ${line.page}`);
            else if (m.shown && m.text !== want) bad.push(`${where}: line ${m.id} shows ${JSON.stringify(m.text)}, the list has ${JSON.stringify(want)}`);
            else if (!m.shown && m.text !== line.th && m.text !== line.en) bad.push(`${where}: the hidden half of ${m.id} is ${JSON.stringify(m.text)}, not the list's wording`);
            else if (m.shown) seen.add(m.id);
          }
        };
        try {
          if (consent) languageApi(portal, { me: { consented_at: null } });
          const page = await openIn(portal, pg, lang, consent ? { user: NO_CONSENT } : {});
          if (consent) await page.locator('#consentBtn').waitFor();
          await view(page, '');
          if (texts.some((t) => t.id === 'acceptability')) {
            // The answer labels, at the text floors in this language (master: 13.6px Thai, about 11.4px English).
            try { await assertTextFloor(page.locator('#content label:has(input[type=radio])')); } catch (e) { bad.push(`${pg.path} [${lang}]: ${e.message.split('; ')[0]}`); }
          }
          await page.context().close();
          for (const v of texts.length ? VARIANTS[pg.file] || [] : []) {
            const at = await openVariant(portal, pg, v, lang);
            await view(at, `(${v.name})`);
            for (const [name, enter] of v.steps || []) { await enter(at); await view(at, `(${v.name}: ${name})`); }
            await at.context().close();
          }
        } catch (e) { bad.push(`${pg.path} [${lang}]: ${e.message.split('\n')[0]}`); }
        for (const ctx of portal.browser.contexts()) await ctx.close();
        languageApi(portal);
        for (const t of texts) for (const line of t.lines) if (!seen.has(line.id)) bad.push(`${pg.path} [${lang}]: line ${line.id} is not shown, on the page or in any of its states`);
      }
    }
    for (const b of bad) console.log('    ' + b);
    if (bad.length) fail(`${bad.length} protected-text fault(s): ${bad[0]}`);
  },

  // Every row of the other Portal surfaces, on a device set to English.
  'portal-language/portal-rows-in-english': async ({ portal, dashboard }) => {
    const newContext = portal.browser.newContext;
    const watched = [];   // every page the row under way has opened (lib/capture.mjs)
    portal.browser.newContext = async function (...args) {
      const ctx = await newContext.apply(this, args);
      await ctx.addInitScript(() => { try { localStorage.setItem('clics_lang', 'en'); } catch {} });
      watchContext(ctx, watched);
      return ctx;
    };
    const failed = [];
    let ran = 0;
    try {
      for (const [id, check] of Object.entries({ ...shellChecks, ...startChecks, ...chatChecks, ...guestChecks })) {
        if (check === PENDING) continue;
        ran++;
        watched.length = 0;
        try { await check({ portal, dashboard }); } catch (e) {
          failed.push(id);
          // A timed-out wait says what it waited for on a later line of its message ("waiting for locator(...)"),
          // and where in the row on its stack: both are printed, so a wait that misses once names itself.
          const lines = String(e.message).split('\n');
          const waited = lines.slice(1).map((l) => l.trim().replace(/^- /, '')).find((l) => /^waiting for /.test(l));
          const at = (String(e.stack).split('\n').find((l) => /checks\/[a-z-]+\.mjs:\d+/.test(l)) || '').trim();
          console.log(`    in English ${id}: ${lines[0]}${waited ? ` (${waited})` : ''}${at ? ` ${at}` : ''}`);
          // Why it missed: what each page of the row was doing right then, saved before the pages are closed
          // (its address, console errors, failed and unanswered requests, a screenshot) and printed here.
          try { for (const l of captureLines(await saveCapture(`english-${id}`, e, watched))) console.log(`      ${l}`); }
          catch (c) { console.log(`      the capture could not be saved: ${String(c.message).split('\n')[0]}`); }
        } finally {
          for (const ctx of portal.browser.contexts()) await ctx.close();
          portal.setApi(null);
          dashboard.setApi(null);
        }
      }
    } finally {
      portal.browser.newContext = newContext;
    }
    if (failed.length) fail(`${failed.length} of ${ran} Portal rows fail in English: ${failed.join(', ')}`);
  },
};

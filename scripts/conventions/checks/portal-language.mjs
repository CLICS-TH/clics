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
import { assertTextFloor, assertTouchTarget } from '../lib/floors.mjs';
import shellChecks, { USER, shellApi, openSignedIn, assertContrast } from './portal-shell.mjs';
import startChecks from './start-screen.mjs';
import chatChecks from './portal-chat.mjs';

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
const storedData = () => ({
  folders: [{ id: 'f1', name: 'หัวใจและหลอดเลือด' }, { id: 'f2', name: 'โรคติดเชื้อ' }],
  ples: [
    { id: 'p-th', title: 'ไข้สูงเฉียบพลันในผู้สูงอายุ', chief_complaint: 'ชายอายุ 72 ปี ไข้สูงและสับสนมา 2 วัน', folder_id: 'f2', status: 'active', started_at: at(2), turn_count: 2, token_count: 900 },
    { id: 'p-eval', title: 'เจ็บหน้าอกขณะออกแรง', chief_complaint: 'หญิงอายุ 58 ปี เจ็บแน่นหน้าอกเวลาเดินขึ้นบันได', folder_id: 'f1', status: 'evaluated', started_at: at(3), ended_at: at(3), composite_score: 78, turn_count: 9, token_count: 12000 },
    { id: 'p-ended', title: null, chief_complaint: 'เด็กชายอายุ 4 ปี ไอเรื้อรัง', folder_id: null, status: 'ended', started_at: at(4), ended_at: at(4), turn_count: 6, token_count: 8000 },
    { id: 'p-pass', title: 'ปวดท้องน้อยด้านขวา', chief_complaint: 'หญิงอายุ 24 ปี ปวดท้องน้อย', folder_id: null, status: 'ple_pass', started_at: at(5), ended_at: at(5), turn_count: 7, token_count: 11000 },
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
export async function openIn(portal, pg, lang, { phone = false, user = TH_USER, storage = {} } = {}) {
  const store = { ...(lang === 'en' ? { clics_lang: 'en' } : {}), ...storage };
  let page;
  if (pg.who === 'signed-in') page = await openSignedIn(portal, pg.path, { phone, user, storage: store });
  else {
    page = await portal.open('/favicon.svg', { phone, signedIn: false });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.evaluate((s) => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); }, store);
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
// levels). Nothing is skipped but data-content and a data-protected line the list names.
function scanInPage({ lang, ids }, D) {
  const THAI = /[฀-๿]/;
  const named = new Set(ids);
  const out = [];
  const rendered = (el) => {
    if (el.tagName === 'OPTION' || el.tagName === 'OPTGROUP') el = el.closest('select') || el;
    return el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  };
  const skipped = (el) => {
    if (el.closest('[data-content]')) return true;
    const p = el.closest('[data-protected]');
    return !!p && named.has(p.getAttribute('data-protected'));
  };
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

  // The block a piece of text is set in: its nearest ancestor that is not inline.
  const block = (el) => { let n = el; while (n.parentElement && /^(inline|contents)/.test(getComputedStyle(n).display)) n = n.parentElement; return n; };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const pieces = [];   // each rendered piece of text, in order; null where skipped text breaks the run
  for (let node; (node = walker.nextNode());) {
    const el = node.parentElement;
    if (!el || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName) || !node.textContent.trim()) continue;
    if (!rendered(el)) continue;
    pieces.push(skipped(el) ? null : { el, text: node.textContent });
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
  for (const el of document.body.querySelectorAll('*')) {
    if (el.closest('svg') && el.tagName !== 'svg') continue;
    if (!rendered(el) || skipped(el)) continue;
    for (const attr of ['placeholder', 'aria-label', 'title', 'alt']) {
      const v = el.getAttribute(attr);
      if (v && wrong(v)) add(el, v, `${attr}${lang === 'en' ? ' in Thai' : ' in two languages'}`);
    }
    if (el.matches('input[type=button], input[type=submit], input[type=reset]') && wrong(el.value)) add(el, el.value, 'button value');
    if (lang === 'th' && (el.matches('[data-lang="en"]') || el.classList.contains('bi-en')) && el.textContent.trim()) {
      add(el, el.textContent, el.matches('[data-lang="en"]') ? 'an English half shown in Thai' : 'a stacked English gloss (.bi-en)');
    }
  }
  if (wrong(document.title)) add(null, document.title, 'tab title');
  return out;
}
// The detector's source goes to the page as an expression, so no page script policy is in its way.
export async function scanLanguage(page, lang) {
  return page.evaluate(`(${scanInPage.toString()})(${JSON.stringify({ lang, ids: [...LINES.keys()] })}, (${detector.toString()})())`);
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
  if (pg.file === 'dashboard.html') {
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
// what its Thai says (the chat's "จบและส่ง" ends and submits).
function termFaults() {
  const bad = [];
  for (const rel of [...readdirSync(join(PUBLIC, 'js')).map((f) => `js/${f}`), ...readdirSync(PUBLIC)]) {
    if (!/\.(js|html)$/.test(rel) || BOOTH_FILE.test(rel) || rel === 'js/ui.js' || rel === 'manual.html') continue;
    readFileSync(join(PUBLIC, rel), 'utf8').split('\n').forEach((line, i) => {
      if (/^\s*(\/\/|\*|<!--)/.test(line)) return;
      if (/(?<!Professional )[Ll]earning episode/.test(line)) bad.push(`${rel}:${i + 1}: "learning episode" for a PLE`);
    });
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
const nationalId = () => { const d = [1, 1, 0, 1, 7, 0, 0, 2, 0, 7, 0, 3]; return d.join('') + ((11 - (d.reduce((sum, n, i) => sum + n * (13 - i), 0) % 11)) % 10); };
const REFUSAL_SITES = [
  { name: 'sign in', file: 'login.html', method: 'POST', path: '/auth/login', line: '#error',
    known: { status: 403, body: { error: 'Account deactivated. Contact an administrator.', code: 'deactivated' } },
    act: async (page) => { await page.fill('#email', 'a@conventions.test'); await page.fill('#password', 'secret-password-1'); await page.locator('#loginForm [type=submit]').click(); } },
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
  { name: 'submit the questionnaire', file: 'acceptability.html', method: 'POST', path: '/ples/acceptability', line: '#formMsg',
    known: { status: 409, body: { error: 'Complete a learning episode first.', code: 'no_completed_ple' } },
    act: async (page) => { await page.click('#saveBtn'); } },
  { name: 'save a reflection', file: 'ple-reflect.html', method: 'POST', path: '/ples/p-ended/reflection', line: '#formMsg',
    known: { status: 409, body: { error: 'This session is not awaiting a reflection.', code: 'not_awaiting_reflection', status: 'evaluated' } },
    act: async (page) => { await page.click('#saveBtn'); } },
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
];
const refusalCases = (site) => [
  ['a known refusal', site.known],
  ['an unseen English sentence', { status: site.unseenStatus || 500, body: { error: UNSEEN.en } }],
  ['an unseen Thai sentence', { status: site.unseenStatus || 500, body: { error: UNSEEN.th } }],
  ['a validation object', { status: site.unseenStatus || 400, body: { error: { formErrors: [], fieldErrors: { zebra_field: ['Zebra is required'] } } } }],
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
  const sent = typeof answer.body.error === 'string' ? answer.body.error : 'zebra_field';
  if (got.all.includes(sent) || /zebra/i.test(got.all) || got.all.includes(UNSEEN.th)) faults.push(`shows what the server sent: "${got.text.slice(0, 60)}"`);
  if (lang === 'en' ? THAI_RE.test(got.text) : !THAI_RE.test(got.text) || !!DETECT.inText(got.text)) faults.push(`its line is not in the page's language (${lang}): "${got.text.slice(0, 60)}"`);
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
          if (req.method === site.method && path === site.path) { json(res, answer.status, answer.body); return true; }
        } });
        const page = await openIn(portal, pg, lang, site.user ? { user: site.user } : {});
        await site.act(page);
        await page.locator(site.line).last().waitFor({ state: 'visible', timeout: 6000 });
        await settle(150);
        for (const f of lineFaults(await readLine(page, site.line), lang, answer)) bad.push(`${where}: ${f}`);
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
      console.log(`  ${counts.en || counts.th ? 'FAIL' : 'ok  '} ${pg.path}: ${counts.en} Thai string(s) in English, ${counts.th} stacked label(s) in Thai`);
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
    console.log(`  ${refusals.length ? 'FAIL' : 'ok  '} refusals: ${REFUSAL_SITES.length} places x ${LANGS.length} languages x 4 answers, ${refusals.length} fault(s)`);
    const faults = [...(bad.length ? [`${bad.length} page(s) show two languages or the wrong one: ${bad.join(', ')}`] : []),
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

  // The same message, sent with the interface in Thai and in English, is the same request.
  'portal-language/reply-language-independent': async ({ portal }) => {
    const chat = pages().find((p) => p.file === 'ple-chat.html');
    const sent = {};
    for (const lang of LANGS) {
      languageApi(portal, { over: (req, res, path) => {
        if (path === '/ples/p-th/message' && req.method === 'POST') { json(res, 200, { content: 'รับทราบ', refs: [], socratic_question: null, message_id: 'm9', turn_count: 3, token_count: 0 }); return true; }
      } });
      const page = await openIn(portal, chat, lang);
      if (await page.evaluate(() => document.documentElement.lang) !== lang) fail(`the chat opened in ${lang === 'en' ? 'Thai' : 'English'} when ${lang} was stored`);
      const request = page.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname.endsWith('/message'));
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
    if (sent.th.path !== sent.en.path || sent.th.query !== sent.en.query) fail(`the turn goes to ${sent.th.path}${sent.th.query} in Thai and ${sent.en.path}${sent.en.query} in English`);
    if (!same(sent.th.body, sent.en.body)) fail(`the turn's body differs with the interface language: ${JSON.stringify(sent.th.body)} in Thai, ${JSON.stringify(sent.en.body)} in English`);
    const names = [...new Set([...Object.keys(sent.th.headers), ...Object.keys(sent.en.headers)])];
    const differ = names.filter((n) => sent.th.headers[n] !== sent.en.headers[n]);
    if (differ.length) fail(`the turn's headers differ with the interface language: ${differ.join(', ')}`);
    for (const [where, text] of [['query', sent.en.query], ['headers', JSON.stringify(sent.en.headers)], ['body', JSON.stringify(Object.keys(sent.en.body))]]) {
      if (/clics_lang|interface|ui_lang|locale/i.test(text)) fail(`the turn's ${where} names the interface language: ${text}`);
    }
  },

  // Protected text: marked fail-closed, and shown in each language exactly as the list holds it.
  'portal-language/protected-text': async ({ portal }) => {
    languageApi(portal);
    const bad = [];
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
        if (consent) languageApi(portal, { me: { consented_at: null } });
        let page;
        try {
          page = await openIn(portal, pg, lang, consent ? { user: NO_CONSENT } : {});
          if (consent) await page.locator('#consentBtn').waitFor();
        } catch (e) { bad.push(`${pg.path} [${lang}]: ${e.message.split('\n')[0]}`); for (const ctx of portal.browser.contexts()) await ctx.close(); continue; }
        const marked = await read(page);
        for (const m of marked) {
          const line = LINES.get(m.id);
          if (!line) bad.push(`${pg.path}: data-protected="${m.id}" is not a line of physician-ui/protected-text.json`);
          else if (line.page !== pageOf(pg)) bad.push(`${pg.path}: line ${m.id} belongs to ${line.page}`);
        }
        for (const t of texts) for (const line of t.lines) {
          const els = marked.filter((m) => m.id === line.id);
          const want = lang === 'en' ? (line.en ?? line.th) : (line.th ?? line.en);
          if (!els.length) { bad.push(`${pg.path} [${lang}]: line ${line.id} is not on the page`); continue; }
          const shown = els.filter((m) => m.shown);
          if (!shown.length) bad.push(`${pg.path} [${lang}]: line ${line.id} is not shown`);
          for (const m of shown) if (m.text !== want) bad.push(`${pg.path} [${lang}]: line ${line.id} shows ${JSON.stringify(m.text)}, the list has ${JSON.stringify(want)}`);
          for (const m of els.filter((x) => !x.shown)) if (m.text !== line.th && m.text !== line.en) bad.push(`${pg.path} [${lang}]: the hidden half of ${line.id} is ${JSON.stringify(m.text)}, not the list's wording`);
        }
        if (texts.some((t) => t.id === 'acceptability')) {
          // The answer labels, at the text floors in this language (master: 13.6px Thai, about 11.4px English).
          try { await assertTextFloor(page.locator('#content label:has(input[type=radio])')); } catch (e) { bad.push(`${pg.path} [${lang}]: ${e.message.split('; ')[0]}`); }
        }
        await page.context().close();
        if (consent) languageApi(portal);
      }
    }
    for (const b of bad) console.log('    ' + b);
    if (bad.length) fail(`${bad.length} protected-text fault(s): ${bad[0]}`);
  },

  // Every row of the other Portal surfaces, on a device set to English.
  'portal-language/portal-rows-in-english': async ({ portal, dashboard }) => {
    const newContext = portal.browser.newContext;
    portal.browser.newContext = async function (...args) {
      const ctx = await newContext.apply(this, args);
      await ctx.addInitScript(() => { try { localStorage.setItem('clics_lang', 'en'); } catch {} });
      return ctx;
    };
    const failed = [];
    let ran = 0;
    try {
      for (const [id, check] of Object.entries({ ...shellChecks, ...startChecks, ...chatChecks })) {
        if (check === PENDING) continue;
        ran++;
        try { await check({ portal, dashboard }); } catch (e) {
          failed.push(id);
          console.log(`    in English ${id}: ${e.message.split('\n')[0]}`);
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

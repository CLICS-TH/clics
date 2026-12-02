// Portal language (every Portal page but Booth). Rows: docs/convention-checklist.md, ids portal-language/*.
//
// The language is one value, `th` or `en`: <html lang> in the page, `clics_lang` on the device (js/lang.js).
// The scan below skips an element only when it is marked `data-content` (stored data, shown as stored) or
// `data-protected="<line id>"` with an id physician-ui/protected-text.json names.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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
// first: a rendered [data-lang="en"], a rendered .bi-en, or Thai followed by " / " and a Latin word (or by
// " · " and a capitalised Latin word) in one string. Nothing is skipped but data-content and a data-protected
// line the list names.
export async function scanLanguage(page, lang) {
  return page.evaluate(({ lang, ids }) => {
    const THAI = /[฀-๿]/;
    const STACKED = /[฀-๿][^\n]*?(?: \/ [A-Za-z]{2}| · [A-Z][a-z])/;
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
    const wrong = (s) => (lang === 'en' ? THAI.test(s) : STACKED.test(s));
    const add = (el, text, why) => out.push({ selector: el ? selector(el) : 'document', text: short(text), why });

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node; (node = walker.nextNode());) {
      const el = node.parentElement;
      if (!el || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName) || !node.textContent.trim()) continue;
      if (!wrong(node.textContent) || !rendered(el) || skipped(el)) continue;
      add(el, node.textContent, lang === 'en' ? 'Thai text' : 'two languages in one string');
    }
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
  }, { lang, ids: [...LINES.keys()] });
}

// The states of a page that hold copy of their own. Each returns after the state is on screen.
const STATES = {
  'login.html': [['the empty-form refusal', async (page) => { await page.locator('#loginForm [type=submit]').click(); await page.locator('#error').waitFor(); }]],
  'dashboard.html': [['the profile menu', async (page) => { await page.click('#shellProfileBtn'); await page.locator('#shellProfileMenu').waitFor(); await settle(); }]],
  'ple-chat.html': [['the report dialog', async (page) => { await page.locator('.msg-report-btn').first().click(); await page.locator('.report-card').waitFor(); }]],
};
const NO_CONSENT = { ...TH_USER, consented_at: null };

// One page in one language, through each of its states: every offending string, each named with its state.
async function scanPage(portal, pg, lang) {
  if (pg.redirects) {
    // The page leaves for another before it shows anything; with scripts off its fallback line shows, in Thai.
    const page = await openIn(portal, { ...pg, ready: null }, lang);
    await page.waitForURL((u) => u.pathname === pg.redirects, { timeout: 8000 });
    if (lang === 'en') return [];
    const ctx = await portal.browser.newContext({ javaScriptEnabled: false });
    const plain = await ctx.newPage();
    await plain.goto(portal.origin + pg.path, { waitUntil: 'load' });
    // No script runs here, so the page is read from outside it.
    const stacked = await plain.locator('[data-lang="en"], .bi-en').evaluateAll((els) => els.filter((e) => e.getClientRects().length).map((e) => e.textContent.trim()));
    await ctx.close();
    return stacked.map((text) => ({ selector: 'body (scripts off)', text, why: 'a stacked English gloss' }));
  }
  const found = [];
  const page = await openIn(portal, pg, lang);
  for (const o of await scanLanguage(page, lang)) found.push(o);
  for (const [name, enter] of STATES[pg.file] || []) {
    await enter(page);
    for (const o of await scanLanguage(page, lang)) if (!found.some((f) => f.selector === o.selector && f.text === o.text)) found.push({ ...o, state: name });
  }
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
    if (bad.length) fail(`${bad.length} page(s) show two languages or the wrong one: ${bad.join(', ')}`);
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
    for (const b of bad) console.log('    ' + b);
    if (bad.length) fail(`<html lang> does not follow the choice on ${new Set(bad.map((b) => b.split(' ')[0])).size} page(s): ${bad[0]}`);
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

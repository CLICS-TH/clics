// Portal sidebar shell (every signed-in Portal page). Rows: docs/convention-checklist.md, ids portal-shell/*.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { json, PORTAL_PAGES, PUBLIC } from '../lib/portal.mjs';
import { assertControlFloors, assertTextFloor, assertTouchTarget, FLOORS } from '../lib/floors.mjs';
import { jpegFacts } from '../fixtures/jpeg.mjs';
import { makeExifPhoto } from '../fixtures/make-exif-photo.mjs';

// The stacked-label detector portal-language uses too (its unit controls: scripts/conventions/portal-language.test.mjs).
const { stackedInText } = await import(pathToFileURL(join(PUBLIC, '..', '..', 'scripts', 'conventions', 'portal-language-detect.mjs')).href);

// The initials rule's cases, shared with the dashboard's jest test of its twin (audit-dashboard/lib/profile.ts).
const INITIALS_CASES = JSON.parse(readFileSync(new URL('../fixtures/initials-cases.json', import.meta.url), 'utf8')).cases;

// The ids of the protected lines (physician-ui/protected-text.json): a data-protected mark counts only with one.
const PROTECTED_IDS = JSON.parse(readFileSync(join(PUBLIC, '..', 'protected-text.json'), 'utf8')).texts.flatMap((t) => t.lines.map((l) => l.id));

// A refused rename: #shellNotice says the page's own line, exactly, and nothing of the server's sentence.
const RENAME_REFUSED = { th: 'เปลี่ยนชื่อไม่สำเร็จ', en: 'Could not rename the conversation' };
async function refusedLine(page) {
  const notice = page.locator('#shellNotice');
  await notice.waitFor();
  const lang = await page.evaluate(() => (document.documentElement.lang === 'en' ? 'en' : 'th'));
  const said = (await notice.innerText()).replace(/\s+/g, ' ').trim();
  if (said !== RENAME_REFUSED[lang]) throw new Error(`a refused rename reads "${said}", expected "${RENAME_REFUSED[lang]}" alone`);
}

export const USER = { id: 'u-conv', role: 'physician', full_name_th: 'แพทย์ ทดสอบ', full_name_en: 'Test Physician', consented_at: '2026-11-01T00:00:00Z', can_audit: false };

// What the history must never show: a status beyond open or ended, a score, a pass mark, a count, the study arm.
const SECRET = { status: 'evaluated', c1_pass: true, c2_pass: true, c3_pass: false, token_count: 4321, turn_count: 17, composite_score: 87.5, socratic: true, arm: 'socratic' };
const INJECT = '<img src=x onerror="window.__xss=1"> <b>bold</b>';
const fixture = () => ({
  folders: [{ id: 'f1', name: 'หัวใจและหลอดเลือด' }, { id: 'f2', name: INJECT }],
  ples: [
    { id: 'p-eval', title: 'ไข้สูงเฉียบพลัน', chief_complaint: 'ชายสูงอายุ สับสน', folder_id: 'f1', started_at: '2026-11-02T03:00:00Z', ...SECRET },
    { id: 'p-open', title: null, chief_complaint: 'Chest pain on exertion', folder_id: null, status: 'active', started_at: '2026-11-03T03:00:00Z', turn_count: 3, token_count: 900 },
    { id: 'p-html', title: INJECT, chief_complaint: 'x', folder_id: null, status: 'ended', started_at: '2026-11-04T03:00:00Z' },
  ],
});
const chatPle = (p) => ({ ...p, status: 'active', title: p.title || p.chief_complaint, transcript: { used: 1, limit: 100, pct: 1, warn: false },
  messages: [{ id: 'm1', role: 'assistant', content: 'Noted.', refs: [], socratic_question: null, created_at: new Date().toISOString() }] });

// A stub backend that keeps the folders and PLEs it is given and applies the sidebar's changes to them. Returns
// the requests it saw. `over(req, res, path)` answers first when it returns true.
export function shellApi(portal, { over, me = {}, data = fixture() } = {}) {
  const seen = [];
  portal.setApi(async (req, res, path) => {
    seen.push({ method: req.method, path, body: req.body });
    if (over && (await over(req, res, path)) === true) return;
    const id = path.split('/').pop();
    if (path === '/auth/me') return json(res, 200, { user: { ...USER, linked_providers: ['google'], usage_limit_effective_usd: 0.5, usage_cost_usd: 0.1, ...me } });
    if (path === '/ples/folders' && req.method === 'GET') return json(res, 200, data.folders);
    if (path === '/ples/folders' && req.method === 'POST') { const f = { id: 'f-new', name: req.body.name }; data.folders.push(f); return json(res, 200, f); }
    if (path.startsWith('/ples/folders/') && req.method === 'PATCH') { const f = data.folders.find((x) => x.id === id); Object.assign(f, req.body); return json(res, 200, f); }
    if (path.startsWith('/ples/folders/') && req.method === 'DELETE') { data.folders = data.folders.filter((x) => x.id !== id); data.ples.forEach((p) => { if (p.folder_id === id) p.folder_id = null; }); return json(res, 200, { ok: true }); }
    if (path === '/ples' && req.method === 'GET') return json(res, 200, data.ples);
    const ple = data.ples.find((x) => x.id === id);
    if (ple && path === `/ples/${id}` && req.method === 'GET') return json(res, 200, chatPle(ple));
    if (ple && req.method === 'PATCH') { Object.assign(ple, req.body); return json(res, 200, ple); }
    if (ple && req.method === 'DELETE') { data.ples = data.ples.filter((x) => x.id !== id); return json(res, 200, { ok: true }); }
    return json(res, 200, {});
  });
  return seen;
}

// A signed-in physician's page: the stored token and the stored user the page guards read. Set on a blank
// same-origin document first, so that signing out in a check really leaves the tab signed out.
export async function openSignedIn(portal, path, { phone = false, user = USER, storage = {} } = {}) {
  const page = await portal.open('/favicon.svg', { phone, signedIn: false });
  // No page cross-fade (css/main.css @view-transition, off under reduced motion): in headless Chromium a page
  // reached by a click never paints another frame after it, on master too, and a later click waits for one.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(([u, extra]) => {
    localStorage.setItem('clics_token', 'conventions');
    localStorage.setItem('clics_user', JSON.stringify(u));
    for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, v);
  }, [user, storage]);
  await page.goto(portal.origin + path, { waitUntil: 'load' });
  return page;
}

// Contrast floor (DESIGN.md: 4.5:1) of every element `selector` matches: its text colour over the page's
// backgrounds beneath it, composited; an empty field is measured by its placeholder's colour. `deep` takes
// containers too: of each rendered match it measures the match when it owns text, is a field or is a control
// (an icon-only button's colour is its icon's), and every element inside it that owns text. Throws under
// the floor; a selector with nothing to measure throws too. CONVENTIONS_CONTRAST=1 prints each measured pair.
export async function assertContrast(page, selector, what, { deep = false } = {}) {
  const found = await page.locator(selector).evaluateAll((els, deep) => {
    const parse = (c) => { const m = c.match(/[\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m[3] ?? 1 }; };
    const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
    const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const shown = (n) => n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden';
    const ownsText = (n) => [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
    const own = (el) => ownsText(el) || el.matches('input, textarea, select, button, a[href], summary');
    const measured = !deep ? els : [...new Set(els.filter(shown).flatMap((el) => [...(own(el) ? [el] : []), ...[...el.querySelectorAll('*')].filter((n) => !n.closest('svg') && ownsText(n) && shown(n))]))];
    return measured.map((el) => {
      const chain = [];
      for (let n = el; n; n = n.parentElement) chain.unshift(n);
      let bg = { r: 255, g: 255, b: 255, a: 1 };
      for (const n of chain) { const c = parse(getComputedStyle(n).backgroundColor); if (c.a > 0) bg = over(c, bg); }
      const empty = /^(INPUT|TEXTAREA)$/.test(el.tagName) && !el.value && el.getAttribute('placeholder');
      const fg = over(parse(getComputedStyle(el, empty ? '::placeholder' : null).color), bg);
      const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
      return { ratio: Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100, text: (el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || el.id || '').trim().replace(/\s+/g, ' ').slice(0, 30) };
    });
  }, deep);
  if (!found.length) fail(`contrast: ${selector} matches no element`);
  const theme = await page.evaluate(() => document.documentElement.getAttribute('data-theme') || 'light');
  if (process.env.CONVENTIONS_CONTRAST) console.log(`  contrast ${what} (${theme}): ${[...new Set(found.map((f) => f.ratio))].join(', ')}`);
  const low = found.filter((f) => f.ratio < 4.5);
  if (low.length) fail(`contrast: ${what} "${low[0].text}" is ${low[0].ratio}:1 in the ${theme} theme, floor 4.5:1`);
}

// The page's language: js/lang.js keeps it on <html lang>. Every row here runs in Thai and, under
// portal-language/portal-rows-in-english, in English, so a check that reads copy reads it for this language.
export const langOf = (page) => page.evaluate(() => (document.documentElement.lang === 'en' ? 'en' : 'th'));
// The shell's own words a row reads, as js/shell.js writes them.
const COPY = {
  open: { th: 'เปิดอยู่', en: 'Open' },
  ended: { th: 'สิ้นสุดแล้ว', en: 'Ended' },
  searchEmpty: { th: 'ไม่พบรายการที่ตรงกับคำค้น', en: 'No episodes match your search' },
  expand: { th: 'ขยายแถบข้าง', en: 'Expand sidebar' },
  rename: { th: 'เปลี่ยนชื่อ', en: 'Rename' },
  move: { th: 'ย้ายโฟลเดอร์', en: 'Move to folder' },
  delete: { th: 'ลบ', en: 'Delete' },
  deleteFolder: { th: 'ลบโฟลเดอร์', en: 'Delete folder' },
  uncategorized: { th: 'ไม่จัดหมวด', en: 'Uncategorized' },
};

// One language at a time. Copy is a pair, <span data-lang="th"> and <span data-lang="en">: inside `locator`
// every pair that is on screen shows the half in the page's language and not the other, the shown half is at
// the text floors (Thai 15.36px, any text 12px), no stacked gloss (.bi-en) is rendered, and no string outside
// stored data (data-content) and protected lines (data-protected with an id the list names) is in the other language: Thai script on an
// English page, or a Thai label with its English after it on a Thai one (portal-language-detect.mjs). A locator
// that shows no pair throws.
export async function assertOneLanguage(locator, what) {
  const got = await locator.evaluateAll((roots, ids) => {
    const lang = document.documentElement.lang === 'en' ? 'en' : 'th';
    const named = new Set(ids);
    const protectedLine = (el) => { const p = el.closest('[data-protected]'); return !!p && named.has(p.getAttribute('data-protected')); };
    const THAI = /[\u0E00-\u0E7F]/;
    const shown = (n) => n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden';
    const say = (n) => `"${n.textContent.trim().replace(/\s+/g, ' ').slice(0, 40)}"`;
    const bad = [];
    const thai = [];   // each string shown on a Thai page, for the stacked-label detector
    let seen = 0;
    for (const root of roots) {
      if (!shown(root)) continue;
      for (const half of root.querySelectorAll('[data-lang]')) {
        const mine = half.getAttribute('data-lang') === lang;
        if (!mine) { if (shown(half)) bad.push(`the ${half.getAttribute('data-lang')} half ${say(half)} shows on a ${lang} page`); continue; }
        // A pair inside a part that is closed (a menu, a collapsed folder) is not on screen in either language.
        if (!shown(half.parentElement)) continue;
        if (!shown(half) || !half.textContent.trim()) { bad.push(`the ${lang} half ${say(half)} of a pair is not shown`); continue; }
        seen++;
        const size = parseFloat(getComputedStyle(half).fontSize);
        const floor = THAI.test(half.textContent) ? 15.36 : 12;
        if (size < floor) bad.push(`${say(half)} is ${size}px, floor ${floor}px`);
      }
      for (const g of root.querySelectorAll('.bi-en')) if (shown(g)) bad.push(`a stacked gloss ${say(g)} is rendered`);
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node; (node = walker.nextNode());) {
        const el = node.parentElement;
        if (!el || !node.textContent.trim() || !shown(el) || el.closest('[data-content], script, style') || protectedLine(el)) continue;
        if (lang === 'th') thai.push(node.textContent);
        else if (THAI.test(node.textContent)) bad.push(`${say(el)} is not in the page's language (${lang})`);
      }
    }
    return { bad, seen, lang, thai };
  }, PROTECTED_IDS);
  for (const text of got.thai) if (stackedInText(text)) got.bad.push(`"${text.trim().replace(/\s+/g, ' ').slice(0, 40)}" is not in the page's language (th)`);
  if (!got.seen) fail(`one language: ${what} shows no line of copy to measure`);
  if (got.bad.length) fail(`one language: in ${what}, ${got.bad.join('; ')}`);
}

const SIGNED_IN = Object.entries(PORTAL_PAGES).filter(([, who]) => who === 'signed-in')
  .map(([file]) => '/' + file.replace(/\.html$/, '') + (/^ple-(chat|result|reflect)/.test(file) ? '?id=p-open' : ''));
if (!SIGNED_IN.length) throw new Error('PORTAL_PAGES lists no signed-in page');

const settle = (ms = 250) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => { throw new Error(msg); };
const pathOf = (page) => new URL(page.url()).pathname;
const focusId = (page) => page.evaluate(() => { const a = document.activeElement; return a ? (a.id || a.className || a.tagName) : ''; });
const entry = (page, id) => page.locator(`#shellHistory .shell-entry[data-id="${id}"]`);
const requests = (seen, method, re) => seen.filter((r) => r.method === method && re.test(r.path));

async function openShell(portal, path, opts) {
  const page = await openSignedIn(portal, path, opts);
  await page.locator('#shellSidebar').waitFor({ state: 'attached' });
  await page.locator('#shellHistory .shell-entry').first().waitFor({ state: 'attached' });
  return page;
}
async function openDrawer(page) {
  await page.click('#shellOpener');
  await page.locator('#shellSidebar[role="dialog"]').waitFor();
  await settle(300);   // the slide-in
}
async function openEntryMenu(page, id) {
  await entry(page, id).locator('[data-menu]').click();
  await page.locator('#shellMenu [role^="menuitem"]').first().waitFor();
}
// An item of the open entry or folder menu: by its action (COPY names its words), or by a folder's stored name.
const ACTIONS = { rename: '[data-act="rename"]', move: '[data-act="move"]', delete: '[data-act="delete"]', deleteFolder: '[data-act="delete"]', uncategorized: '[data-act="move-to"][data-folder=""]' };
const menuItem = (page, name) => (ACTIONS[name]
  ? page.locator('#shellMenu [role^="menuitem"]' + ACTIONS[name])
  : page.locator('#shellMenu [role^="menuitem"]').filter({ hasText: name }));
// The open menu's items read their words in the page's language, in this order.
async function assertMenuWords(page, names, what) {
  const lang = await langOf(page);
  const got = (await page.locator('#shellMenu [role^="menuitem"]').allInnerTexts()).map((t) => t.trim());
  const want = names.map((n) => (COPY[n] ? COPY[n][lang] : n));
  if (got.join(' | ') !== want.join(' | ')) fail(`${what} reads [${got.join(' | ')}] in ${lang}, expected [${want.join(' | ')}]`);
}

// ---- the profile console, usage ring, rail avatar and Edit profile (spec #564) ----

// The account the console rows read: an email, a specialty and a position, and the contract's new fields.
const EMAIL = 'somchai.doctor@example.test';
const PROFILE_USER = { ...USER, email: EMAIL, specialty_name_th: 'อายุรศาสตร์', position: 'resident', display_name: null, avatar_updated_at: null };
// The source photo the dialog is given: 640x480, EXIF with GPS data (scripts/conventions/fixtures/make-exif-photo.mjs),
// made once per run with the runner's browser, as a file for setInputFiles.
let exifPhoto = null;
async function photoFile(portal) {
  if (!exifPhoto) exifPhoto = await makeExifPhoto(portal.browser);
  return { name: 'portrait-with-gps.jpg', mimeType: 'image/jpeg', buffer: exifPhoto };
}
// The section links, in the console's order (spec #564 "Console order" item 5).
const LINKS = ['/lpdp', '/identity', '/payment', '/manual'];
const LINK_WORDS = { th: ['ความก้าวหน้า', 'ยืนยันตัวตน', 'การรับเงิน', 'คู่มือ', 'ตรวจประเมิน'], en: ['Progress', 'Identity', 'Payments', 'Manual', 'Auditor console'] };
// The words the ring's button says, as js/shell.js usageWords writes them.
const USAGE_WORDS = {
  ok: { th: (p) => `ใช้โควตา AI ไปแล้ว ${p}%`, en: (p) => `${p}% of AI allowance used` },
  warn: { th: (p) => `ใช้โควตา AI ไปแล้ว ${p}% ใกล้ครบแล้ว`, en: (p) => `${p}% of AI allowance used, nearly full` },
  full: { th: (p) => `ใช้โควตา AI ครบแล้ว (${p}%)`, en: (p) => `AI allowance used up (${p}%)` },
};
// The ring's colour for each state: the existing meter's, as its text tokens (css/main.css).
const RING_TOKEN = { ok: '--success-text', warn: '--warning-text', full: '--error-text' };
// Each refusal's line, as js/profile-edit.js holds it.
const REFUSAL_LINES = {
  display_name_too_long: { th: 'ชื่อที่แสดงยาวได้ไม่เกิน 60 ตัวอักษร', en: 'The display name can be at most 60 characters.' },
  display_name_invalid: { th: 'ชื่อที่แสดงต้องอยู่ในบรรทัดเดียว และไม่มีอักขระควบคุม', en: 'The display name must be one line, with no control characters.' },
  avatar_type: { th: 'รูปต้องเป็นไฟล์ JPEG, PNG หรือ WebP', en: 'The photo must be a JPEG, PNG or WebP file.' },
  avatar_too_large: { th: 'รูปที่ย่อแล้วยังใหญ่เกินไป กรุณาเลือกรูปอื่น', en: 'The resized photo is still too large. Please choose another photo.' },
  avatar_dimensions: { th: 'ขนาดภาพกว้างหรือสูงเกินกว่าที่รับได้ กรุณาเลือกรูปอื่น', en: 'The photo is too wide or too tall. Please choose another photo.' },
  avatar_exif: { th: 'รูปยังมีข้อมูลกล้องหรือตำแหน่งติดอยู่ กรุณาเลือกรูปอื่น', en: 'The photo still carries camera or location data. Please choose another photo.' },
  413: { th: 'รูปมีขนาดใหญ่เกินกว่าที่ส่งได้ กรุณาเลือกรูปอื่น', en: 'The photo is too large to send. Please choose another photo.' },
  generic: { th: 'บันทึกโปรไฟล์ไม่สำเร็จ กรุณาลองใหม่', en: 'Could not save your profile. Please try again.' },
  fileTooBig: { th: 'ไฟล์รูปต้องมีขนาดไม่เกิน 10 MB', en: 'The photo file must be 10 MB or smaller.' },
};
// A 60-code-point shown name (Thai vowels and tone marks count one each), as long as the contract allows.
const LONG_NAME = Array.from('ศาสตราจารย์ นายแพทย์ สมชาย ใจดีมีเมตตา ผู้เชี่ยวชาญด้านอายุรศาสตร์โรคหัวใจและหลอดเลือดทั่วประเทศ').slice(0, 60).join('');
if (Array.from(LONG_NAME).length !== 60) throw new Error('LONG_NAME is not 60 code points');

// The stub of the contract (spec #564 "API contract") on top of shellApi: /auth/me with the new fields, the name,
// the photo. `st.me` is what /auth/me answers and can be changed by a check; `st.seen` holds every request with
// its Authorization header; `st.uploads` the decoded bytes of each PUT /auth/me/avatar. `refuse(req, path)`
// returns { status, body } to refuse a profile request.
function profileApi(portal, { me = {}, photo = null, refuse = null, over = null } = {}) {
  const st = { me: { ...PROFILE_USER, linked_providers: ['google'], usage_limit_effective_usd: 1, usage_cost_usd: 0.2, ...me }, photo, seen: [], uploads: [] };
  shellApi(portal, {
    over: async (req, res, path) => {
      st.seen.push({ method: req.method, path, body: req.body, auth: req.headers.authorization || null });
      if (over && (await over(req, res, path)) === true) return true;
      if (path === '/auth/me' && req.method === 'GET') { json(res, 200, { user: st.me }); return true; }
      if (path === '/auth/me/profile' || path === '/auth/me/avatar') {
        const no = refuse && refuse(req, path);
        if (no && typeof no.body === 'string') { res.writeHead(no.status, { 'content-type': 'text/html' }); res.end(no.body); return true; }
        if (no) { json(res, no.status, no.body); return true; }
      }
      if (path === '/auth/me/profile' && req.method === 'PATCH') {
        const v = req.body ? req.body.display_name : null;
        st.me.display_name = typeof v === 'string' && v.trim() ? v.trim() : null;
        json(res, 200, { display_name: st.me.display_name });
        return true;
      }
      if (path === '/auth/me/avatar' && req.method === 'PUT') {
        const bytes = Buffer.from(String(req.body && req.body.image), 'base64');
        st.uploads.push(bytes);
        st.photo = bytes;
        st.me.avatar_updated_at = new Date(Date.UTC(2026, 11, 5, 0, 0, st.uploads.length)).toISOString();
        json(res, 200, { avatar_updated_at: st.me.avatar_updated_at });
        return true;
      }
      if (path === '/auth/me/avatar' && req.method === 'GET') {
        if (!st.photo) { json(res, 404, { error: 'Not found' }); return true; }
        res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'private, no-store' });
        res.end(st.photo);
        return true;
      }
      if (path === '/auth/me/avatar' && req.method === 'DELETE') { st.photo = null; st.me.avatar_updated_at = null; res.writeHead(204).end(); return true; }
      if (path === '/auth/request-auditor') { json(res, 200, { can_audit: false, request: null }); return true; }
      if (/^\/ples\/[^/]+\/message$/.test(path) && req.method === 'POST') {
        json(res, 200, { content: 'Noted.', refs: [], socratic_question: null, message_id: 'm-turn', turn_count: 2, token_count: 0 });
        return true;
      }
      return false;
    },
  });
  return st;
}
const calls = (st, method, path) => st.seen.filter((r) => r.method === method && r.path === path);

// A page in the console's account, Google sign-in as configured without its outside scripts (so Link Google
// and Request auditor rights can show), opened at 1280px, or as a phone at 320x568 with the drawer open, or in a
// window of `size` ({ width, height }) without phone emulation.
async function openProfileShell(portal, path, { phone = false, storage = {}, size = null } = {}) {
  const page = await openSignedIn(portal, '/favicon.svg', { phone, user: PROFILE_USER, storage });
  await page.addInitScript(() => { window.CLICS_SUPABASE_CONFIGURED = true; window.sbClient = {}; window.clicsGoogleSignIn = () => {}; });
  if (phone) await page.setViewportSize({ width: 320, height: 568 });
  else if (size) await page.setViewportSize({ width: size.width, height: size.height });
  await page.goto(portal.origin + path, { waitUntil: 'load' });
  await page.locator('#shellHistory .shell-entry').first().waitFor({ state: 'attached' });
  await page.waitForFunction(() => !!document.getElementById('shellProfileBtn'));
  await settle(200);
  if (phone) await openDrawer(page);
  return page;
}
async function openConsole(page, from = '#shellProfileBtn') {
  await page.click(from);
  await page.locator('#shellProfileMenu[role="dialog"]').waitFor();
}
// The accessible name of the one element `locator` matches, as the browser computes it.
async function accessibleName(locator) {
  const snap = await locator.ariaSnapshot();
  const m = /^- \w+ "((?:[^"\\]|\\.)*)"/.exec(snap.trim());
  return m ? m[1].replace(/\\"/g, '"') : '';
}
// WCAG contrast of two CSS colours (rgb()/rgba(), opaque).
function ratio(a, b) {
  const lum = (c) => { const [r, g, bl] = c.match(/[\d.]+/g).slice(0, 3).map(Number).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * bl; };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const tokenColour = (page, token) => page.evaluate((t) => { const n = document.createElement('i'); n.style.color = `var(${t})`; document.body.append(n); const c = getComputedStyle(n).color; n.remove(); return c; }, token);
const theme = (page, t) => page.evaluate((x) => document.documentElement.setAttribute('data-theme', x), t);
const visible = (page, sel) => page.locator(sel).filter({ visible: true });
// Every control of the open console at phone width, against both floors.
async function consoleFloors(page) {
  await assertControlFloors(visible(page, '#shellProfileMenu :is(a[href], button:not([disabled]))'));
  await assertTextFloor(page.locator('#shellProfileEmail'));
  await assertTextFloor(page.locator('#shellProfileMenu .shell-profile-who'));
}
// The open Edit profile dialog.
async function openEdit(page) {
  if (!(await page.locator('#shellProfileMenu').isVisible())) await openConsole(page);
  await page.click('#shellEditProfile');
  await page.locator('.profile-card[role="dialog"]').waitFor();
}
const errorLine = async (page) => (await page.locator('#profileError').innerText()).replace(/\s+/g, ' ').trim();

export default {
  // One sidebar on every signed-in page, the same on each, and no page keeps a top bar of its own.
  'portal-shell/sidebar': async ({ portal }) => {
    shellApi(portal);
    let first = null;
    for (const path of SIGNED_IN) {
      const page = await openShell(portal, path);
      const where = `${path} (landed on ${pathOf(page)})`;
      const got = await page.evaluate(() => {
        const aside = document.querySelectorAll('#shellSidebar');
        const skipInside = (n) => n.closest('#shellHistory') && n.id !== 'shellHistory';
        return {
          sidebars: aside.length,
          tag: aside[0] && aside[0].tagName,
          role: aside[0] && aside[0].getAttribute('role'),
          navs: document.querySelectorAll('nav').length,
          navRoles: document.querySelectorAll('[role="navigation"]').length,
          topBars: [...document.body.children].filter((c) => /^(HEADER|NAV)$/.test(c.tagName)).length,
          main: document.querySelectorAll('main#main').length,
          // The built markup, without the history's rows (data) and the state attributes that differ by page.
          signature: [...aside[0].querySelectorAll('*')].filter((n) => !skipInside(n) && !n.closest('svg'))
            .map((n) => n.tagName + (n.id ? '#' + n.id : '') + (n.getAttribute('href') && !n.hidden ? '@' + n.getAttribute('href') : '')).join(' '),
          text: aside[0].innerText,
          html: aside[0].outerHTML,
          xss: window.__xss || document.querySelectorAll('#shellSidebar img, #shellSidebar b:not(#shellProfileName)').length,
        };
      });
      if (got.sidebars !== 1) fail(`${where}: ${got.sidebars} #shellSidebar, expected exactly one`);
      if (got.navs) fail(`${where}: ${got.navs} <nav> element(s); the shell is the page's only navigation`);
      if (got.tag !== 'ASIDE' || got.role !== 'navigation' || got.navRoles !== 1) fail(`${where}: the sidebar is <${got.tag} role=${got.role}> among ${got.navRoles} navigation landmark(s)`);
      if (got.topBars) fail(`${where}: the page still has a top bar of its own`);
      if (got.main !== 1) fail(`${where}: ${got.main} main#main`);
      if (first === null) first = got.signature;
      else if (got.signature !== first) fail(`${where}: sidebar markup differs from ${SIGNED_IN[0]}:\n${got.signature}\n${first}`);
      // The history: a title and "open" or "ended", nothing else about the PLE.
      if (/evaluated|ประเมินแล้ว|คะแนน|score|token|socratic|ผ่าน|pass/i.test(got.text)) fail(`${where}: the sidebar shows a status, score, count or arm: ${got.text.replace(/\s+/g, ' ')}`);
      for (const leak of ['4321', '87.5', 'c1_pass', 'evaluated', 'socratic', '>17<']) if (got.html.includes(leak)) fail(`${where}: the sidebar markup carries ${leak}`);
      if (got.xss) fail(`${where}: a title or folder name was parsed as HTML`);
      // Each entry's state is read exactly, in the page's language and in no other.
      const lang = await langOf(page);
      const ended = (await entry(page, 'p-eval').innerText()).replace(/\s+/g, ' ');
      const open = (await entry(page, 'p-open').innerText()).replace(/\s+/g, ' ');
      const state = (id) => entry(page, id).locator('.shell-entry-state').innerText().then((t) => t.trim());
      if (!/ไข้สูงเฉียบพลัน/.test(ended) || await state('p-eval') !== COPY.ended[lang]) fail(`${where}: an evaluated PLE reads "${ended}", expected its title and "${COPY.ended[lang]}"`);
      if (!/Chest pain on exertion/.test(open) || await state('p-open') !== COPY.open[lang]) fail(`${where}: an active PLE reads "${open}", expected its complaint and "${COPY.open[lang]}"`);
      if (await entry(page, 'p-eval').locator('a').getAttribute('href') !== '/ple-chat?id=p-eval') fail(`${where}: the entry does not link to its chat`);
      if (!(await entry(page, 'p-html').locator('.shell-entry-title[data-content]').innerText()).includes('<img src=x')) fail(`${where}: a title is not shown as the text it is`);
      if (await page.locator('#shellHistory .shell-entry-title:not([data-content]), #shellHistory .shell-folder[data-key^="f"] .shell-folder-name:not([data-content])').count()) fail(`${where}: a title or folder name lacks data-content`);
      await page.context().close();
    }
    // The section links name the page being read.
    const id = await openShell(portal, '/identity');
    const current = await id.locator('#shellLinks a[aria-current="page"]').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    if (current.join() !== '/identity') fail(`/identity: aria-current is on [${current}]`);
    const chat = await openShell(portal, '/ple-chat?id=p-open');
    if (await entry(chat, 'p-open').locator('a[aria-current="page"]').count() !== 1) fail('/ple-chat: the open PLE is not marked as the current page');
    // The backend down: the shell still navigates and signs out, and says the history did not load.
    portal.setApi((req, res) => json(res, 200, {}));
    const down = await openSignedIn(portal, '/identity');
    await down.locator('#shellLoadError').waitFor();
    if (await down.locator('#shellLinks a[href="/lpdp"]').count() !== 1 || await down.locator('#logoutBtn').count() !== 1) fail('with the API answering {}, the sidebar lost its links');
    if (/ยังไม่มี|No episodes/.test(await down.locator('#shellHistory').innerText())) fail('a failed load reads as an empty history');
    await assertTextFloor(down.locator('#shellLoadError'));
    // Phone: every sidebar control against both floors.
    shellApi(portal);
    const phone = await openShell(portal, '/identity', { phone: true });
    await openDrawer(phone);
    for (const sel of ['.shell-logo', '#shellNewPle', '#shellSearch', '#shellNewFolder', '.shell-folder-toggle', '.shell-entry-link', '#shellHistory [data-menu]', '#shellProfileBtn']) {
      await assertControlFloors(phone.locator('#shellSidebar ' + sel));
    }
    await assertOneLanguage(phone.locator('#shellSidebar'), 'the sidebar');
    // The section links are in the profile console (#564): measured there.
    await phone.click('#shellProfileBtn');
    await assertControlFloors(phone.locator('#shellProfileMenu #shellLinks a:not([hidden])'));
    await phone.keyboard.press('Escape');
    // The failed-load line's Retry, at phone width.
    portal.setApi((req, res) => json(res, 200, {}));
    const downPhone = await openSignedIn(portal, '/identity', { phone: true });
    await downPhone.locator('#shellLoadError').waitFor({ state: 'attached' });
    await openDrawer(downPhone);
    await assertControlFloors(downPhone.locator('#shellRetry'));
    // Contrast, light and dark: every control and line of the open sidebar, the rail, and the failed load.
    for (const theme of ['light', 'dark']) {
      shellApi(portal);
      const p = await openShell(portal, '/identity', { storage: { clics_theme: theme } });
      if (await p.evaluate(() => document.documentElement.getAttribute('data-theme') || 'light') !== theme) fail(`the page did not take the ${theme} theme`);
      await assertContrast(p, '#shellSidebar :is(a, button, input, p, h2)', 'sidebar', { deep: true });
      await p.locator('.skip-link').focus();
      await assertContrast(p, '.skip-link', 'skip link', { deep: true });
      await p.locator('.skip-link').blur();
      await p.click('#shellCollapse');
      await assertContrast(p, '#shellSidebar :is(a, button)', 'sidebar rail', { deep: true });
      portal.setApi((req, res) => json(res, 200, {}));
      const d = await openSignedIn(portal, '/identity', { storage: { clics_theme: theme } });
      await d.locator('#shellLoadError').waitFor();
      await assertContrast(d, '#shellLoadError, #shellRetry', 'failed history load', { deep: true });
      const ph = await openSignedIn(portal, '/identity', { phone: true, storage: { clics_theme: theme } });
      await ph.locator('#shellOpener').waitFor();
      await assertContrast(ph, '#shellOpener', 'drawer opener');
    }
  },

  // New PLE is the first action in the sidebar, reachable from any page.
  'portal-shell/new-ple-top': async ({ portal }) => {
    shellApi(portal);
    const page = await openShell(portal, '/identity');
    const order = await page.evaluate(() => {
      const controls = [...document.querySelectorAll('#shellSidebar a[href], #shellSidebar button, #shellSidebar input')].filter((n) => n.getClientRects().length);
      const top = (sel) => document.querySelector(sel).getBoundingClientRect().top;
      return { before: controls.slice(0, controls.findIndex((n) => n.id === 'shellNewPle')).map((n) => n.id || n.className), newTop: top('#shellNewPle'), searchTop: top('#shellSearch'), historyTop: top('#shellHistory') };
    });
    if (order.before.join() !== 'shellCollapse,shell-logo') fail(`controls above New PLE: [${order.before}], expected only the collapse button and the logo`);
    if (!(order.newTop < order.searchTop && order.searchTop < order.historyTop)) fail('New PLE is not above the search and the history');
    await page.click('#shellNewPle');
    await page.waitForURL(portal.origin + '/dashboard');
    await page.locator('#complaint').waitFor();
    // Already on the start screen: no reload, the box takes focus.
    await page.evaluate(() => { window.__same = true; });
    await page.click('#shellNewPle');
    await settle(150);
    if (!(await page.evaluate(() => window.__same)) || await focusId(page) !== 'complaint') fail(`New PLE on the start screen: focus on ${await focusId(page)}, expected the box without a reload`);
    const phone = await openShell(portal, '/dashboard', { phone: true });
    await openDrawer(phone);
    await assertControlFloors(phone.locator('#shellNewPle'));
    await phone.click('#shellNewPle');
    await settle(350);
    if (await phone.locator('#shellSidebar').isVisible() || await focusId(phone) !== 'complaint') fail('phone: New PLE did not close the drawer and focus the box');
  },

  // The history is searched as it is typed, over titles and complaints, without asking the server.
  'portal-shell/history-search': async ({ portal }) => {
    const seen = shellApi(portal);
    const page = await openShell(portal, '/identity');
    const shown = () => page.locator('#shellHistory .shell-entry').evaluateAll((rows) => rows.map((r) => r.dataset.id).sort().join());
    const asked = seen.length;
    const cases = [['chest', 'p-open'], ['CHEST PAIN', 'p-open'], ['ไข้สูง', 'p-eval'], ['ชายสูงอายุ', 'p-eval'], ['<IMG', 'p-html']];
    for (const [q, want] of cases) {
      await page.fill('#shellSearch', q);
      if (await shown() !== want) fail(`search "${q}" lists [${await shown()}], expected [${want}]`);
    }
    await page.fill('#shellSearch', 'zzz-no-such-case');
    await page.locator('#shellSearchEmpty').waitFor();
    const emptyLine = (await page.locator('#shellSearchEmpty').innerText()).trim();
    if (await shown() !== '' || emptyLine !== COPY.searchEmpty[await langOf(page)]) fail(`a search with no match reads "${emptyLine}", expected the empty-result line in the page's language`);
    await page.fill('#shellSearch', '');
    if (await shown() !== 'p-eval,p-html,p-open') fail(`clearing the search lists [${await shown()}]`);
    if (seen.length !== asked) fail(`searching sent ${seen.length - asked} request(s); it filters the loaded history`);
    if (!(await page.locator('#shellSearch').getAttribute('aria-label'))) fail('the search field has no accessible name');
    const phone = await openShell(portal, '/identity', { phone: true });
    await openDrawer(phone);
    await assertControlFloors(phone.locator('#shellSearch'));
    await phone.fill('#shellSearch', 'zzz');
    await assertTextFloor(phone.locator('#shellSearchEmpty'));
  },

  // Rename, move, delete and folders, from each entry's menu.
  'portal-shell/history-manage': async ({ portal }) => {
    let refuse = false;
    const seen = shellApi(portal, { over: (req, res) => { if (refuse && req.method === 'PATCH') { json(res, 500, { error: 'ทดสอบ: บันทึกไม่ได้' }); return true; } } });
    const page = await openShell(portal, '/identity');
    // What the sidebar shows after a change is what the server kept: read back on a fresh load.
    const reloaded = async (what, ok) => {
      await page.reload({ waitUntil: 'load' });
      await page.locator('#shellHistory .shell-entry').first().waitFor({ state: 'attached' });
      await settle(150);
      if (!(await ok())) fail(`after a reload the sidebar does not show ${what}: ${(await page.locator('#shellHistory').innerText()).replace(/\s+/g, ' ')}`);
    };
    const inFolder = (key, id) => page.locator(`.shell-folder[data-key="${key}"] .shell-entry[data-id="${id}"]`).count();
    const folderName = (key) => page.locator(`.shell-folder[data-key="${key}"] .shell-folder-name`).innerText().catch(() => null);
    // The menu: announced, closed by Escape with focus back on its button, closed by a click outside.
    const trigger = entry(page, 'p-open').locator('[data-menu]');
    if (await trigger.getAttribute('aria-haspopup') !== 'menu' || await trigger.getAttribute('aria-expanded') !== 'false') fail('the entry menu button lacks aria-haspopup / aria-expanded');
    await openEntryMenu(page, 'p-open');
    await assertMenuWords(page, ['rename', 'move', 'delete'], 'the entry menu');
    if (await entry(page, 'p-open').locator('[data-menu]').getAttribute('aria-expanded') !== 'true') fail('an open entry menu is not aria-expanded');
    if (await page.locator('#shellMenu').getAttribute('role') !== 'menu') fail('the entry menu is not role=menu');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Escape');
    if (await page.locator('#shellMenu').isVisible()) fail('Escape left the entry menu open');
    if (!(await page.evaluate(() => document.activeElement.matches('.shell-entry[data-id="p-open"] [data-menu]')))) fail(`Escape left focus on ${await focusId(page)}, expected the menu's button`);
    await openEntryMenu(page, 'p-open');
    await page.mouse.click(900, 500);
    if (await page.locator('#shellMenu').isVisible()) fail('a click outside left the entry menu open');
    // Rename.
    await openEntryMenu(page, 'p-open');
    await menuItem(page, 'rename').click();
    const field = page.locator('#shellHistory input[data-edit="ple"]');
    if (await field.inputValue() !== 'Chest pain on exertion' || !(await field.evaluate((n) => n === document.activeElement))) fail('rename did not open the title in a focused field');
    await field.fill('เจ็บหน้าอกขณะออกแรง');
    await field.press('Enter');
    await entry(page, 'p-open').getByText('เจ็บหน้าอกขณะออกแรง').waitFor();
    const renamed = requests(seen, 'PATCH', /^\/ples\/p-open$/);
    if (renamed.length !== 1 || renamed[0].body.title !== 'เจ็บหน้าอกขณะออกแรง') fail(`rename sent ${JSON.stringify(renamed.map((r) => r.body))}`);
    await reloaded('the new title', async () => (await entry(page, 'p-open').innerText()).includes('เจ็บหน้าอกขณะออกแรง'));
    // Escape leaves the name as it was.
    await openEntryMenu(page, 'p-open');
    await menuItem(page, 'rename').click();
    await field.fill('ไม่บันทึก');
    await field.press('Escape');
    await entry(page, 'p-open').getByText('เจ็บหน้าอกขณะออกแรง').waitFor();
    if (requests(seen, 'PATCH', /^\/ples\/p-open$/).length !== 1) fail('Escape in the rename field still saved');
    // A rename in progress outlives a redraw of the history: the list loading again, and a switch to the phone
    // layout and back. What was typed, the caret and the focus stay, and nothing is saved.
    await openEntryMenu(page, 'p-open');
    await menuItem(page, 'rename').click();
    await field.fill('ร่างชื่อใหม่');
    await field.evaluate((n) => n.setSelectionRange(3, 5));
    const draft = () => page.evaluate(() => { const n = document.querySelector('#shellHistory input[data-edit="ple"]'); return n ? `${n.value}|${n === document.activeElement}|${n.selectionStart}-${n.selectionEnd}` : 'no field'; });
    const redraws = {
      'the history list loading again': () => page.evaluate(() => window.clicsShell.reload()),
      'a switch to the phone layout': () => page.setViewportSize({ width: 600, height: 900 }),
      'a switch back to the desktop layout': () => page.setViewportSize({ width: 1280, height: 900 }),
    };
    for (const [what, redraw] of Object.entries(redraws)) {
      await redraw();
      await settle(300);
      if (await draft() !== 'ร่างชื่อใหม่|true|3-5') fail(`${what} left the rename field at "${await draft()}", expected the draft, focused, with its caret`);
    }
    if (requests(seen, 'PATCH', /^\/ples\/p-open$/).length !== 1) fail('a redraw saved a rename that was still being typed');
    await field.press('Escape');
    // Move into a folder, and back out.
    await openEntryMenu(page, 'p-open');
    await menuItem(page, 'move').click();
    await menuItem(page, 'หัวใจและหลอดเลือด').click();
    await page.locator('.shell-folder[data-key="f1"] .shell-entry[data-id="p-open"]').waitFor();
    if (requests(seen, 'PATCH', /^\/ples\/p-open$/).pop().body.folder_id !== 'f1') fail('move did not send the folder');
    if (!(await page.evaluate(() => document.activeElement.matches('.shell-entry[data-id="p-open"] [data-menu]')))) fail(`after a move focus is on ${await focusId(page)}, expected the moved entry's menu button`);
    await reloaded('the PLE in its new folder', () => inFolder('f1', 'p-open'));
    await openEntryMenu(page, 'p-open');
    await menuItem(page, 'move').click();
    if (await menuItem(page, 'หัวใจและหลอดเลือด').getAttribute('aria-checked') !== 'true') fail('the move menu does not mark the folder the PLE is in');
    await assertMenuWords(page, ['uncategorized', 'หัวใจและหลอดเลือด', INJECT], 'the move menu');
    // A menu holds menu items only: its heading is not handed to assistive technology as a stray child.
    const stray = await page.locator('#shellMenu > *').evaluateAll((kids) => kids.filter((k) => !/^menuitem/.test(k.getAttribute('role') || '') && k.getAttribute('aria-hidden') !== 'true' && k.getAttribute('role') !== 'separator').map((k) => k.tagName + '.' + k.className));
    if (stray.length) fail(`role=menu holds children that are not menu items: ${stray.join(', ')}`);
    if (!(await page.locator('#shellMenu').getAttribute('aria-label'))) fail('the move menu has no accessible name');
    await menuItem(page, 'uncategorized').click();
    await page.locator('.shell-folder[data-key="__uncat__"] .shell-entry[data-id="p-open"]').waitFor();
    if (requests(seen, 'PATCH', /^\/ples\/p-open$/).pop().body.folder_id !== null) fail('moving out of a folder did not send folder_id null');
    await reloaded('the PLE back outside its folder', () => inFolder('__uncat__', 'p-open'));
    // A refused change is said on the page.
    refuse = true;
    await openEntryMenu(page, 'p-open');
    await menuItem(page, 'rename').click();
    await field.fill('จะถูกปฏิเสธ');
    await field.press('Enter');
    // The page's own line for it, in the page's language alone: what the server wrote is never shown.
    await refusedLine(page);
    for (const theme of ['light', 'dark']) {
      await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
      await assertContrast(page, '#shellNotice', 'refused change');
    }
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    refuse = false;
    await reloaded('the title the server kept', async () => (await entry(page, 'p-open').innerText()).includes('เจ็บหน้าอกขณะออกแรง'));
    // Delete: named in a dialog, nothing sent on Cancel.
    await openEntryMenu(page, 'p-html');
    await menuItem(page, 'delete').click();
    const dialog = page.locator('.modal-overlay');
    await dialog.waitFor();
    if (!(await dialog.innerText()).includes('<img src=x') || await dialog.locator('img').count()) fail('the delete dialog does not name the PLE as text');
    await dialog.locator('[data-act="cancel"]').click();
    if (requests(seen, 'DELETE', /./).length) fail('Cancel deleted the PLE');
    await openEntryMenu(page, 'p-html');
    await menuItem(page, 'delete').click();
    await dialog.locator('[data-act="ok"]').click();
    await entry(page, 'p-html').waitFor({ state: 'detached' });
    if (requests(seen, 'DELETE', /^\/ples\/p-html$/).length !== 1) fail('delete was not sent once');
    await reloaded('the history without the deleted PLE', async () => !(await entry(page, 'p-html').count()) && await entry(page, 'p-open').count() === 1);
    // Folders: create, rename, delete.
    const newFolder = page.locator('#shellNewFolder');
    await newFolder.click();
    if (await newFolder.getAttribute('aria-expanded') !== 'true' || await focusId(page) !== 'shellFolderName') fail('New folder did not open its form with the name focused');
    await page.fill('#shellFolderName', 'ระบบประสาท');
    await page.keyboard.press('Enter');
    await page.locator('.shell-folder[data-key="f-new"]').getByText('ระบบประสาท').waitFor();
    if (requests(seen, 'POST', /^\/ples\/folders$/)[0].body.name !== 'ระบบประสาท') fail('create folder did not send the name');
    await reloaded('the new folder', async () => await folderName('f-new') === 'ระบบประสาท');
    await page.locator('.shell-folder[data-key="f-new"] [data-menu="folder"]').click();
    await menuItem(page, 'rename').click();
    await page.locator('#shellHistory input[data-edit="folder"]').fill('ประสาทวิทยา');
    await page.keyboard.press('Enter');
    await page.locator('.shell-folder[data-key="f-new"]').getByText('ประสาทวิทยา').waitFor();
    if (requests(seen, 'PATCH', /^\/ples\/folders\/f-new$/)[0].body.name !== 'ประสาทวิทยา') fail('rename folder did not send the name');
    await reloaded("the folder's new name", async () => await folderName('f-new') === 'ประสาทวิทยา');
    await page.locator('.shell-folder[data-key="f1"] [data-menu="folder"]').click();
    await assertMenuWords(page, ['rename', 'deleteFolder'], 'the folder menu');
    await menuItem(page, 'deleteFolder').click();
    await dialog.locator('[data-act="ok"]').click();
    await page.locator('.shell-folder[data-key="f1"]').waitFor({ state: 'detached' });
    await page.locator('.shell-folder[data-key="__uncat__"] .shell-entry[data-id="p-eval"]').waitFor();
    if (requests(seen, 'DELETE', /^\/ples\/folders\/f1$/).length !== 1) fail('delete folder was not sent once');
    await reloaded('the history without the deleted folder', async () => !(await page.locator('.shell-folder[data-key="f1"]').count()) && await inFolder('__uncat__', 'p-eval') === 1);
    // Collapsing a folder is remembered.
    await page.locator('.shell-folder[data-key="f-new"] .shell-folder-toggle').click();
    if (await page.evaluate(() => localStorage.getItem('clics_folders_collapsed')) !== '["f-new"]') fail('a collapsed folder is not stored in clics_folders_collapsed');
    // Phone: each control this row adds, against both floors.
    shellApi(portal);
    const phone = await openShell(portal, '/identity', { phone: true });
    await openDrawer(phone);
    await assertControlFloors(phone.locator('#shellHistory [data-menu]'));
    await openEntryMenu(phone, 'p-open');
    await assertControlFloors(phone.locator('#shellMenu [role^="menuitem"]'));
    await menuItem(phone, 'move').click();
    await assertControlFloors(phone.locator('#shellMenu [role^="menuitem"]'));
    await phone.keyboard.press('Escape');
    await openEntryMenu(phone, 'p-open');
    await menuItem(phone, 'rename').click();
    await assertControlFloors(phone.locator('#shellHistory input[data-edit]'));
    await phone.keyboard.press('Escape');
    await phone.click('#shellNewFolder');
    await assertControlFloors(phone.locator('#shellFolderForm input, #shellFolderForm button'));
    await phone.locator('.shell-folder[data-key="f1"] [data-menu="folder"]').click();
    await assertControlFloors(phone.locator('#shellMenu [role^="menuitem"]'));
    await assertOneLanguage(phone.locator('#shellMenu'), 'the folder menu');
    await phone.keyboard.press('Escape');
    // A refused change: its line, at phone width.
    refuse = true;
    shellApi(portal, { over: (req, res) => { if (refuse && req.method === 'PATCH') { json(res, 500, { error: 'ทดสอบ: บันทึกไม่ได้' }); return true; } } });
    await openEntryMenu(phone, 'p-open');
    await menuItem(phone, 'rename').click();
    await phone.locator('#shellHistory input[data-edit]').fill('จะถูกปฏิเสธ');
    await phone.keyboard.press('Enter');
    await refusedLine(phone);
    await assertTextFloor(phone.locator('#shellNotice'));
    refuse = false;
    await openEntryMenu(phone, 'p-open');
    await menuItem(phone, 'delete').click();
    await assertControlFloors(phone.locator('.modal-overlay button'));
    await assertTextFloor(phone.locator('.modal-overlay .modal-card'));
    // Contrast, light and dark: both menus, the move list, the rename field, the folder form, the delete dialog.
    for (const theme of ['light', 'dark']) {
      shellApi(portal);
      const p = await openShell(portal, '/identity', { storage: { clics_theme: theme } });
      await p.locator('.shell-folder[data-key="f1"] [data-menu="folder"]').click();
      await assertContrast(p, '#shellMenu [role^="menuitem"]', 'folder menu', { deep: true });
      await p.keyboard.press('Escape');
      await openEntryMenu(p, 'p-open');
      await assertContrast(p, '#shellMenu [role^="menuitem"]', 'entry menu', { deep: true });
      await menuItem(p, 'move').click();
      await assertContrast(p, '#shellMenu > *', 'move menu', { deep: true });
      await p.keyboard.press('Escape');
      await openEntryMenu(p, 'p-open');
      await menuItem(p, 'rename').click();
      await assertContrast(p, '#shellHistory input[data-edit]', 'rename field');
      await p.keyboard.press('Escape');
      await p.click('#shellNewFolder');
      await assertContrast(p, '#shellFolderForm :is(input, button)', 'folder form', { deep: true });
      await openEntryMenu(p, 'p-open');
      await menuItem(p, 'delete').click();
      await assertContrast(p, '.modal-overlay .modal-card :is(h2, h3, p, div, button)', 'delete dialog', { deep: true });
    }
  },

  // The profile menu, bottom left: theme, layout view, AI usage and sign out.
  'portal-shell/profile-menu': async ({ portal }) => {
    const seen = shellApi(portal);
    const page = await openShell(portal, '/identity', { storage: { clics_sidebar_collapsed: '0', clics_theme: 'dark' } });
    const outside = [];
    page.on('request', (r) => { if (!r.url().startsWith(portal.origin)) outside.push(r.url()); });
    const btn = page.locator('#shellProfileBtn');
    const box = await btn.boundingBox();
    const size = page.viewportSize();
    if (box.x + box.width > 300 || size.height - (box.y + box.height) > 24) fail(`the profile button is at ${Math.round(box.x)},${Math.round(box.y)}, not the bottom left`);
    if (await btn.getAttribute('aria-haspopup') !== 'dialog' || await btn.getAttribute('aria-expanded') !== 'false') fail('the profile button lacks aria-haspopup="dialog" / aria-expanded');
    if (await page.locator('#shellSidebar #logoutBtn').count() !== 1 || await page.locator('#logoutBtn').isVisible()) fail('Sign out must be in the page, hidden, while the menu is closed');
    await btn.click();
    const menu = page.locator('#shellProfileMenu');
    await menu.waitFor();
    if (await btn.getAttribute('aria-expanded') !== 'true') fail('an open profile menu is not aria-expanded');
    // The button promises what opens: aria-haspopup names the popup's own role, and the popup has a name.
    const popup = await menu.evaluate((n) => ({ role: n.getAttribute('role'), name: n.getAttribute('aria-label'), controls: document.getElementById('shellProfileBtn').getAttribute('aria-controls') === n.id }));
    if (popup.role !== await btn.getAttribute('aria-haspopup') || !popup.name || !popup.controls) fail(`the profile button announces a ${await btn.getAttribute('aria-haspopup')} and opens ${JSON.stringify(popup)}`);
    await menu.locator('.usage-compact').waitFor();
    if (await menu.locator('.toggle-btn').count() !== 2) fail(`the profile menu holds ${await menu.locator('.toggle-btn').count()} display toggles, expected theme and layout view`);
    if (!/20%/.test(await menu.locator('.usage-compact').innerText())) fail('the profile menu does not show the AI usage');
    // The shown name (#564): with no display name, the registered name in the reader's language.
    const registered = (await langOf(page)) === 'en' ? USER.full_name_en : USER.full_name_th;
    if (!(await menu.innerText()).includes(registered)) fail(`the profile menu does not name the account "${registered}"`);
    if (await page.locator('#linkGoogleBtn').count() !== 1 || await page.locator('#linkGoogleBtn').isVisible()) fail('Link Google must exist and stay hidden for an account that has linked Google');
    await page.keyboard.press('Escape');
    if (await menu.isVisible() || await focusId(page) !== 'shellProfileBtn') fail('Escape did not close the profile menu and return focus to its button');
    await btn.click();
    await page.mouse.click(900, 500);
    if (await menu.isVisible()) fail('a click outside left the profile menu open');
    // Sign out: the backend revokes the session, the tab forgets it, and Supabase is never asked.
    await btn.click();
    await page.click('#logoutBtn');
    await page.waitForURL(portal.origin + '/login');
    const left = await page.evaluate(() => ({ token: localStorage.getItem('clics_token'), user: localStorage.getItem('clics_user'), theme: localStorage.getItem('clics_theme'), collapsed: localStorage.getItem('clics_sidebar_collapsed') }));
    if (left.token || left.user) fail('sign out left the session in storage');
    if (left.theme !== 'dark' || left.collapsed !== '0') fail(`sign out dropped a display preference: ${JSON.stringify(left)}`);
    if (requests(seen, 'POST', /^\/auth\/logout$/).length !== 1) fail('sign out did not revoke the session at the backend');
    // Supabase's own sign-out (gotrue /auth/v1/logout) would revoke the session the CLICS token is.
    const supabase = outside.filter((u) => /auth\/v1|\/logout/i.test(u));
    if (supabase.length) fail(`sign out called Supabase: ${supabase.join(', ')}`);
    await settle(400);
    if (pathOf(page) !== '/login') fail(`after sign out the tab moved on to ${page.url()}`);
    // With the menu never opened, a click event on the button still signs out.
    const closed = await openShell(portal, '/dashboard');
    await closed.evaluate(() => document.getElementById('logoutBtn').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
    await closed.waitForURL(portal.origin + '/login');
    // Phone: the menu's controls and lines against the floors.
    const phone = await openShell(portal, '/identity', { phone: true });
    await openDrawer(phone);
    await assertControlFloors(phone.locator('#shellProfileBtn'));
    await phone.click('#shellProfileBtn');
    await phone.locator('#shellProfileMenu .usage-compact').waitFor();
    await assertControlFloors(phone.locator('#shellProfileMenu .toggle-btn'));
    await assertControlFloors(phone.locator('#logoutBtn'));
    await assertTextFloor(phone.locator('#shellProfileMenu .shell-profile-id'));
    await assertTextFloor(phone.locator('#shellProfileMenu .usage-compact'));
    await assertOneLanguage(phone.locator('#shellProfileMenu'), 'the profile menu');
    // The account actions a physician may see there: the Auditor console link (an auditor), the request for
    // the auditor role (anyone else), and Link Google (an account that has not linked it).
    const account = async (me, opts) => {
      shellApi(portal, { me, over: (req, res, path) => { if (path === '/auth/request-auditor') { json(res, 200, { can_audit: false, request: null }); return true; } } });
      const p = await openSignedIn(portal, '/favicon.svg', opts);
      // Google sign-in as configured, without its outside scripts.
      await p.addInitScript(() => { window.CLICS_SUPABASE_CONFIGURED = true; window.sbClient = {}; window.clicsGoogleSignIn = () => {}; });
      await p.goto(portal.origin + '/identity', { waitUntil: 'load' });
      await p.locator('#shellHistory .shell-entry').first().waitFor({ state: 'attached' });
      if (opts.phone) await openDrawer(p);
      await p.click('#shellProfileBtn');
      await p.locator('#shellProfileMenu .usage-compact').waitFor();
      return p;
    };
    const auditor = await account({ can_audit: true }, { phone: true });
    await auditor.locator('#shellAuditorLink').waitFor();
    if (!/\/login$/.test(await auditor.locator('#shellAuditorLink').getAttribute('href') || '')) fail('the Auditor console link does not lead to the dashboard sign-in');
    await assertControlFloors(auditor.locator('#shellAuditorLink'));
    const plain = await account({ linked_providers: [] }, { phone: true });
    await plain.locator('#shellAuditorRequest button').waitFor();
    await plain.locator('#linkGoogleBtn').waitFor();
    await assertControlFloors(plain.locator('#shellAuditorRequest button'));
    await assertControlFloors(plain.locator('#linkGoogleBtn'));
    // Contrast, light and dark: the whole open menu, with each of those actions in it.
    for (const theme of ['light', 'dark']) {
      for (const me of [{ can_audit: true }, { linked_providers: [] }]) {
        const p = await account(me, { storage: { clics_theme: theme } });
        await p.locator(me.can_audit ? '#shellAuditorLink' : '#linkGoogleBtn').waitFor();
        if (!me.can_audit) await p.locator('#shellAuditorRequest button').waitFor();
        if (await p.evaluate(() => document.documentElement.getAttribute('data-theme') || 'light') !== theme) fail(`the page did not take the ${theme} theme`);
        await assertContrast(p, '#shellProfileMenu :is(a, button, p, span, div, b)', 'profile menu', { deep: true });
      }
    }
  },

  // Desktop: the sidebar collapses to a rail, and a reload keeps it collapsed with its space already reserved.
  'portal-shell/collapse': async ({ portal }) => {
    shellApi(portal);
    const page = await openShell(portal, '/identity');
    const measure = () => page.evaluate(() => ({
      attr: document.documentElement.getAttribute('data-shell'),
      width: Math.round(document.getElementById('shellSidebar').getBoundingClientRect().width),
      mainLeft: Math.round(document.getElementById('main').getBoundingClientRect().left),
      stored: localStorage.getItem('clics_sidebar_collapsed'),
      expanded: document.getElementById('shellCollapse').getAttribute('aria-expanded'),
      name: document.getElementById('shellCollapse').getAttribute('aria-label'),
      historyShown: document.getElementById('shellHistory').getClientRects().length > 0,
      logout: document.querySelectorAll('#logoutBtn').length,
      railAvatar: !!document.getElementById('shellRailProfile') && document.getElementById('shellRailProfile').getClientRects().length > 0,
    }));
    const open = await measure();
    if (open.attr !== 'open' || open.width !== 288 || open.mainLeft !== 288 || open.expanded !== 'true') fail(`open sidebar: ${JSON.stringify(open)}`);
    await page.click('#shellCollapse');
    const shut = await measure();
    if (shut.attr !== 'collapsed' || shut.width !== 60 || shut.mainLeft !== 60 || shut.expanded !== 'false' || shut.stored !== '1' || shut.historyShown) fail(`collapsed sidebar: ${JSON.stringify(shut)}`);
    if (shut.name !== COPY.expand[await langOf(page)] || shut.logout !== 1) fail(`the rail's expand button is named "${shut.name}", or Sign out left the page`);
    if (!shut.railAvatar || open.railAvatar) fail(`the rail's avatar button shows ${shut.railAvatar ? 'on the open sidebar too' : 'nowhere on the rail'}`);
    // Reload with the shell script withheld: the <head> alone must reserve the rail, so nothing shifts on load.
    await page.route('**/js/shell.js', (r) => r.abort());
    await page.reload({ waitUntil: 'load' });
    const early = await page.evaluate(() => ({ attr: document.documentElement.getAttribute('data-shell'), pad: getComputedStyle(document.body).paddingLeft }));
    if (early.attr !== 'collapsed' || early.pad !== '60px') fail(`before the shell script runs the page reserves ${early.pad} (data-shell=${early.attr}), expected the 60px rail`);
    await page.unroute('**/js/shell.js');
    await page.reload({ waitUntil: 'load' });
    await page.locator('#shellSidebar').waitFor();
    const again = await measure();
    if (again.attr !== 'collapsed' || again.width !== 60 || again.mainLeft !== 60) fail(`after a reload: ${JSON.stringify(again)}`);
    await page.click('#shellCollapse');
    const back = await measure();
    if (back.attr !== 'open' || back.width !== 288 || back.stored !== '0' || !back.historyShown) fail(`expanded again: ${JSON.stringify(back)}`);
    // The open width is reserved from the <head> too.
    await page.route('**/js/shell.js', (r) => r.abort());
    await page.reload({ waitUntil: 'load' });
    if (await page.evaluate(() => getComputedStyle(document.body).paddingLeft) !== '288px') fail('before the shell script runs an open sidebar has no space reserved');
  },

  // Phone: an overlay drawer that traps focus and closes on Escape and on a backdrop tap.
  'portal-shell/phone-drawer': async ({ portal }) => {
    shellApi(portal);
    const page = await openShell(portal, '/identity', { phone: true });
    const state = () => page.evaluate(() => {
      const a = document.getElementById('shellSidebar');
      return { role: a.getAttribute('role'), modal: a.getAttribute('aria-modal'), shown: getComputedStyle(a).visibility === 'visible', inert: a.inert,
        expanded: document.getElementById('shellOpener').getAttribute('aria-expanded'), lock: getComputedStyle(document.documentElement).overflowY,
        mainWidth: Math.round(document.getElementById('main').getBoundingClientRect().width), vw: window.innerWidth,
        overflow: document.documentElement.scrollWidth - window.innerWidth, inside: !!document.activeElement.closest('#shellSidebar') };
    });
    const closed = await state();
    if (closed.shown || !closed.inert || closed.role === 'dialog' || closed.expanded !== 'false') fail(`closed drawer: ${JSON.stringify(closed)}`);
    if (await page.locator('#shellOpener').evaluate((b) => b.tagName !== 'BUTTON' || !!b.closest('nav, header'))) fail('the opener must be one button, not a bar');
    await assertControlFloors(page.locator('#shellOpener'));
    await openDrawer(page);
    const open = await state();
    if (!open.shown || open.inert || open.role !== 'dialog' || open.modal !== 'true' || open.expanded !== 'true') fail(`open drawer: ${JSON.stringify(open)}`);
    if (open.lock !== 'hidden') fail('the page behind the open drawer still scrolls');
    if (open.mainWidth !== open.vw) fail(`the drawer squeezed the page to ${open.mainWidth}px of ${open.vw}px; it must overlay it`);
    if (!open.inside) fail('opening the drawer left focus outside it');
    await assertControlFloors(page.locator('#shellCollapse'));
    // Focus stays inside, forwards and backwards.
    for (const key of ['Tab', 'Shift+Tab']) {
      for (let i = 0; i < 30; i++) {
        await page.keyboard.press(key);
        if (!(await page.evaluate(() => !!document.activeElement.closest('#shellSidebar')))) fail(`${key} #${i + 1} left the open drawer for ${await focusId(page)}`);
      }
    }
    await page.keyboard.press('Escape');
    await settle(300);
    const esc = await state();
    if (esc.shown || esc.role === 'dialog' || esc.modal || esc.lock === 'hidden') fail(`after Escape: ${JSON.stringify(esc)}`);
    if (await focusId(page) !== 'shellOpener') fail(`Escape left focus on ${await focusId(page)}, expected the opener`);
    await openDrawer(page);
    await page.mouse.click(365, 400);   // the backdrop, right of the 320px drawer
    await settle(300);
    if ((await state()).shown || await focusId(page) !== 'shellOpener') fail('a backdrop tap did not close the drawer and return focus to the opener');
    // 320px: nothing overflows, closed or open.
    await page.setViewportSize({ width: 320, height: 568 });
    await page.reload({ waitUntil: 'load' });
    await page.locator('#shellHistory .shell-entry').first().waitFor({ state: 'attached' });
    if ((await state()).overflow > 0) fail('the page overflows sideways at 320px');
    await openDrawer(page);
    const narrow = await page.evaluate(() => [...document.querySelectorAll('#shellSidebar *')].filter((n) => n.getClientRects().length && n.getBoundingClientRect().right > window.innerWidth + 0.5).map((n) => n.id || n.className).slice(0, 3));
    if ((await state()).overflow > 0 || narrow.length) fail(`at 320px the open drawer overflows: ${narrow.join(', ')}`);
  },

  // A main landmark on every signed-in page, and a skip link to it as the first Tab stop.
  'portal-shell/skip-link': async ({ portal }) => {
    shellApi(portal);
    for (const path of SIGNED_IN) {
      const page = await openShell(portal, path);
      if (await page.locator('main').count() !== 1 || await page.locator('main#main[tabindex="-1"]').count() !== 1) fail(`${path}: expected exactly one <main id="main" tabindex="-1">`);
      if (await page.locator('main#main :is(h1, h2, .chat-head)').count() === 0) fail(`${path}: main does not hold the page's content`);
      await page.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
      await page.keyboard.press('Tab');
      const stop = await page.evaluate(() => { const a = document.activeElement; const r = a.getBoundingClientRect(); return { cls: a.className, href: a.getAttribute('href'), w: r.width, h: r.height, top: r.top, left: r.left, text: a.textContent }; });
      if (stop.cls !== 'skip-link' || stop.href !== '#main') fail(`${path}: the first Tab stop is ${stop.cls || stop.text}, expected the skip link`);
      if (stop.h < 44 || stop.w < 44 || stop.top < 0 || stop.left < 0) fail(`${path}: the focused skip link is ${stop.w}x${stop.h} at ${stop.left},${stop.top}`);
      await assertTextFloor(page.locator('.skip-link'));
      await page.keyboard.press('Enter');
      if (await focusId(page) !== 'main') fail(`${path}: the skip link moved focus to ${await focusId(page)}, expected main`);
      await page.context().close();
    }
    const phone = await openShell(portal, '/identity', { phone: true });
    await phone.locator('.skip-link').focus();
    await assertControlFloors(phone.locator('.skip-link'));
    await assertTouchTarget(phone.locator('.skip-link'));
  },

  // The five section links are in the profile console, not the sidebar body (#564): Progress, Identity, Payments,
  // Manual, and Audit for an account that can audit only, going where it went on master; the page being read is
  // marked.
  'portal-shell/console-links': async ({ portal }) => {
    for (const me of [{}, { can_audit: true }]) {
      profileApi(portal, { me });
      const page = await openProfileShell(portal, '/identity');
      const where = me.can_audit ? 'an auditor' : 'a physician';
      const outside = await page.evaluate((hrefs) => [...document.querySelectorAll('#shellSidebar a')]
        .filter((a) => !a.closest('#shellProfileMenu') && (hrefs.includes(a.getAttribute('href')) || a.id === 'shellAuditorLink' || /\/audit/.test(a.getAttribute('href') || '')))
        .map((a) => a.getAttribute('href') || a.id), LINKS);
      if (outside.length) fail(`${where}: the sidebar body still holds the section links [${outside}]`);
      if (await page.locator('#shellLinks').evaluate((n) => !n.closest('#shellProfileMenu'))) fail(`${where}: the section links are not inside the profile console`);
      await openConsole(page);
      const lang = await langOf(page);
      const shown = await visible(page, '#shellProfileMenu #shellLinks a').evaluateAll((as) => as.map((a) => ({ href: a.getAttribute('href'), text: a.innerText.trim(), current: a.getAttribute('aria-current') })));
      const want = me.can_audit ? [...LINKS, '/audit/login'] : LINKS;
      if (shown.map((a) => a.href).join() !== want.join()) fail(`${where}: the console's links are [${shown.map((a) => a.href)}], expected [${want}]`);
      if (shown.map((a) => a.text).join('|') !== LINK_WORDS[lang].slice(0, want.length).join('|')) fail(`${where}: the console's links read [${shown.map((a) => a.text).join(' | ')}]`);
      if (shown.filter((a) => a.current === 'page').map((a) => a.href).join() !== '/identity') fail(`${where}: aria-current marks [${shown.filter((a) => a.current).map((a) => a.href)}] on /identity`);
      if (!me.can_audit && await page.locator('#shellAuditorLink[href]').count()) fail('a physician who cannot audit is given an Audit link');
      for (const t of ['light', 'dark']) { await theme(page, t); await assertContrast(page, '#shellProfileMenu #shellLinks a:not([hidden])', `console links (${where})`, { deep: true }); }
      await theme(page, 'light');
      await assertOneLanguage(page.locator('#shellLinks'), 'the console links');
      await page.click('#shellProfileMenu a[href="/lpdp"]');
      await page.waitForURL(portal.origin + '/lpdp');
      const phone = await openProfileShell(portal, '/identity', { phone: true });
      await openConsole(phone);
      await assertControlFloors(visible(phone, '#shellProfileMenu #shellLinks a'));
      await assertOneLanguage(phone.locator('#shellLinks'), 'the console links at 320px');
    }
  },

  // The console holds the spec's items in the spec's order: email, profile header (avatar, shown name, specialty ·
  // position), Edit profile, divider, the links, divider, theme and view toggles then the language switch, the AI
  // allowance, Link Google and Request auditor rights, divider, Sign out. Nothing the menu held on master is lost.
  'portal-shell/console-order': async ({ portal }) => {
    profileApi(portal, { me: { linked_providers: [] } });
    const page = await openProfileShell(portal, '/identity');
    await openConsole(page);
    await page.locator('#shellAuditorRequest button').waitFor();
    await page.locator('#linkGoogleBtn').waitFor();
    await page.locator('#shellUsage.usage-compact').waitFor();
    const order = await page.evaluate(() => {
      const box = document.getElementById('shellProfileMenu');
      const ITEMS = [['email', '#shellProfileEmail'], ['header', '.shell-profile-id'], ['edit', '#shellEditProfile'], ['links', '#shellLinks'],
        ['toggles', '#shellToggles'], ['language', '.shell-lang'], ['allowance', '#shellUsage'], ['google', '#linkGoogleWrap'], ['auditor', '#shellAuditorRequest'], ['signout', '#logoutBtn']];
      const tag = (n) => (n.matches('hr') ? 'divider' : (ITEMS.find(([, sel]) => n.matches(sel) || n.querySelector(sel)) || [n.className || n.tagName])[0]);
      const kids = [...box.children].filter((n) => n.getClientRects().length > 0);
      const tops = kids.map((n) => n.getBoundingClientRect().top);
      return { tags: kids.map(tag), descending: tops.some((t, i) => i && t < tops[i - 1]) };
    });
    const want = ['email', 'header', 'edit', 'divider', 'links', 'divider', 'toggles', 'language', 'allowance', 'google', 'auditor', 'divider', 'signout'];
    if (order.tags.join() !== want.join()) fail(`the console reads [${order.tags.join(', ')}], expected [${want.join(', ')}]`);
    if (order.descending) fail('the console\'s items are not laid out top to bottom in that order');
    const lang = await langOf(page);
    const email = page.locator('#shellProfileEmail');
    if ((await email.innerText()).trim() !== EMAIL || await email.getAttribute('data-content') === null) fail(`the email line reads "${await email.innerText()}", or is not marked as stored data`);
    const head = await page.evaluate(() => ({ avatar: !!document.querySelector('#shellProfileMenu .shell-profile-id .shell-avatar'), name: document.getElementById('shellProfileName').innerText.trim(), line: document.getElementById('shellProfileLine').innerText.replace(/\s+/g, ' ').trim() }));
    const line = { th: 'อายุรศาสตร์ · แพทย์ประจำบ้าน', en: 'อายุรศาสตร์ · Resident' }[lang];
    if (!head.avatar || head.name !== { th: USER.full_name_th, en: USER.full_name_en }[lang] || head.line !== line) fail(`the profile header reads ${JSON.stringify(head)}, expected an avatar, the shown name and "${line}"`);
    if (await page.locator('#shellProfileMenu .toggle-btn').count() !== 2) fail('the console lost the theme and view toggles');
    if (!/20%/.test(await page.locator('#shellUsage').innerText())) fail('the console lost the AI allowance meter');
    if (await page.locator('#shellProfileMenu .lang-switch [data-set-lang]').count() !== 2) fail('the console lost the language switch');
    for (const t of ['light', 'dark']) { await theme(page, t); await assertContrast(page, '#shellProfileMenu :is(a, button, p, span, div, b)', `the console (${t})`, { deep: true }); }
    await theme(page, 'light');
    await assertOneLanguage(page.locator('#shellProfileMenu'), 'the console');
    const phone = await openProfileShell(portal, '/identity', { phone: true });
    await openConsole(phone);
    await phone.locator('#shellAuditorRequest button').waitFor();
    await consoleFloors(phone);
    await assertOneLanguage(phone.locator('#shellProfileMenu'), 'the console at 320px');
  },

  // A 60-character shown name wraps to at most two lines in the console, then an ellipsis; in the profile button
  // it is one line with an ellipsis. Both are marked as stored data and never translated; with no display name
  // the registered name follows the language, also on a live switch.
  'portal-shell/console-name': async ({ portal }) => {
    const st = profileApi(portal, { me: { display_name: LONG_NAME } });
    for (const phone of [false, true]) {
      const page = await openProfileShell(portal, '/identity', { phone });
      const at = phone ? '320px' : '1280px';
      const btn = await page.locator('#shellProfileBtnName').evaluate((n) => { const s = getComputedStyle(n); const lh = parseFloat(s.lineHeight) || parseFloat(s.fontSize) * 1.45;
        return { text: n.textContent, content: n.hasAttribute('data-content'), lines: n.getBoundingClientRect().height / lh, ellipsis: s.textOverflow === 'ellipsis' && s.whiteSpace === 'nowrap', cut: n.scrollWidth > n.clientWidth }; });
      if (btn.text !== LONG_NAME || !btn.content) fail(`${at}: the profile button shows "${btn.text}" (data-content ${btn.content}), expected the display name as stored`);
      if (btn.lines > 1.2 || !btn.ellipsis || !btn.cut) fail(`${at}: the profile button's name is ${btn.lines.toFixed(2)} lines (ellipsis ${btn.ellipsis}, cut ${btn.cut}), expected one line cut with an ellipsis`);
      await openConsole(page);
      const head = await page.locator('#shellProfileName').evaluate((n) => { const s = getComputedStyle(n); const lh = parseFloat(s.lineHeight) || parseFloat(s.fontSize) * 1.45;
        return { text: n.textContent, content: n.hasAttribute('data-content'), lines: n.getBoundingClientRect().height / lh, clamp: s.webkitLineClamp, cut: n.scrollHeight > n.clientHeight + 1 }; });
      if (head.text !== LONG_NAME || !head.content) fail(`${at}: the console shows "${head.text}" (data-content ${head.content})`);
      if (head.lines > 2.2 || String(head.clamp) !== '2' || !head.cut) fail(`${at}: the console's name is ${head.lines.toFixed(2)} lines (line clamp ${head.clamp}, cut ${head.cut}), expected two lines and an ellipsis`);
      await assertTextFloor(page.locator('#shellProfileName'));
      await assertTextFloor(page.locator('#shellProfileBtnName'));
      await page.context().close();
    }
    // No display name: the registered name in the reader's language, re-picked by a live switch.
    st.me.display_name = null;
    const page = await openProfileShell(portal, '/identity');
    const names = { th: USER.full_name_th, en: USER.full_name_en };
    const read = () => page.evaluate(() => [document.getElementById('shellProfileBtnName').textContent, document.getElementById('shellProfileName').textContent]);
    const lang = await langOf(page);
    if ((await read()).join('|') !== `${names[lang]}|${names[lang]}`) fail(`with no display name the button and console read [${await read()}] in ${lang}, expected "${names[lang]}"`);
    await openConsole(page);
    const other = lang === 'th' ? 'en' : 'th';
    await page.click(`#shellProfileMenu .lang-switch [data-set-lang="${other}"]`);
    if ((await read()).join('|') !== `${names[other]}|${names[other]}`) fail(`after a switch to ${other} the button and console read [${await read()}], expected "${names[other]}"`);
    await page.click(`#shellProfileMenu .lang-switch [data-set-lang="${lang}"]`);
  },

  // The console stays a dialog: Tab and Shift+Tab cycle inside it, Escape and an outside click close it and give
  // focus back to its button, and it scrolls when taller than a 320x568 screen, Sign out reachable.
  'portal-shell/console-dialog': async ({ portal }) => {
    profileApi(portal, { me: { linked_providers: [] } });
    const page = await openProfileShell(portal, '/identity');
    const btn = page.locator('#shellProfileBtn');
    if (await btn.getAttribute('aria-haspopup') !== 'dialog' || await btn.getAttribute('aria-controls') !== 'shellProfileMenu') fail('the profile button does not announce the console as a dialog');
    await openConsole(page);
    await page.locator('#shellAuditorRequest button').waitFor();
    const named = await page.locator('#shellProfileMenu').evaluate((n) => ({ role: n.getAttribute('role'), name: n.getAttribute('aria-label') }));
    if (named.role !== 'dialog' || !named.name) fail(`the open console is ${JSON.stringify(named)}`);
    const inside = () => page.evaluate(() => !!document.activeElement.closest('#shellProfileMenu'));
    if (!(await inside())) fail(`opening the console left focus on ${await focusId(page)}`);
    for (const key of ['Tab', 'Shift+Tab']) {
      for (let i = 0; i < 24; i++) {
        await page.keyboard.press(key);
        if (!(await inside())) fail(`${key} #${i + 1} left the open console for ${await focusId(page)}`);
      }
    }
    // From its button (focused while it is open), Tab enters it.
    await btn.focus();
    await page.keyboard.press('Tab');
    if (!(await inside())) fail('Tab from the profile button does not enter the open console');
    await page.keyboard.press('Escape');
    if (await page.locator('#shellProfileMenu').isVisible() || await focusId(page) !== 'shellProfileBtn') fail(`Escape left the console ${await page.locator('#shellProfileMenu').isVisible() ? 'open' : 'closed'} with focus on ${await focusId(page)}`);
    await openConsole(page);
    await page.mouse.click(900, 450);
    await settle(100);
    if (await page.locator('#shellProfileMenu').isVisible() || await focusId(page) !== 'shellProfileBtn') fail(`an outside click left the console ${await page.locator('#shellProfileMenu').isVisible() ? 'open' : 'closed'} with focus on ${await focusId(page)}`);
    // 1280px: wholly on screen.
    await openConsole(page);
    const box = await page.locator('#shellProfileMenu').boundingBox();
    if (box.y < 0 || box.y + box.height > 900 + 0.5 || box.x < 0) fail(`at 1280px the console sits at ${JSON.stringify(box)}, partly off screen`);
    // 320x568: taller than the screen, so it scrolls inside, on screen, and Sign out is reached by scrolling it.
    const phone = await openProfileShell(portal, '/identity', { phone: true });
    await openConsole(phone);
    await phone.locator('#shellAuditorRequest button').waitFor();
    const fit = await phone.locator('#shellProfileMenu').evaluate((n) => { const r = n.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, scrolls: n.scrollHeight > n.clientHeight + 1, overflow: getComputedStyle(n).overflowY }; });
    if (fit.top < 0 || fit.bottom > 568 + 0.5 || fit.left < 0 || fit.right > 320 + 0.5) fail(`at 320x568 the console sits off screen: ${JSON.stringify(fit)}`);
    if (!fit.scrolls || !/auto|scroll/.test(fit.overflow)) fail(`at 320x568 the console does not scroll: ${JSON.stringify(fit)}`);
    await phone.locator('#logoutBtn').scrollIntoViewIfNeeded();
    const reach = await phone.locator('#logoutBtn').evaluate((b) => { const r = b.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!hit && b.contains(hit); });
    if (!reach) fail('at 320x568 Sign out cannot be reached by scrolling the console');
    await consoleFloors(phone);
  },

  // The usage ring: inside the profile button (one tab stop), no number in it, the figure and state in the
  // button's accessible name and tooltip; the meter's figure and its green / amber / red at 0%, 79%, 80%, 100%,
  // each colour >= 3:1 on the sidebar in both themes; after a chat turn it follows without a reload, and an idle
  // page asks /auth/me no more.
  'portal-shell/usage-ring': async ({ portal }) => {
    for (const [cost, pct, level] of [[0, 0, 'ok'], [0.79, 79, 'ok'], [0.8, 80, 'warn'], [1, 100, 'full']]) {
      profileApi(portal, { me: { usage_limit_effective_usd: 1, usage_cost_usd: cost } });
      const page = await openProfileShell(portal, '/identity');
      const lang = await langOf(page);
      const ring = page.locator(`#shellProfileBtn .shell-ring[data-level="${level}"]`);
      await ring.waitFor({ timeout: 5000 }).catch(() => fail(`at ${pct}% the profile button holds no ${level} usage ring`));
      const got = await page.evaluate(() => {
        const b = document.getElementById('shellProfileBtn');
        const r = b.querySelector('.shell-ring');
        const fill = r.querySelector('.shell-ring-fill');
        const [on, len] = (fill.getAttribute('stroke-dasharray') || '0 1').split(/\s+/).map(Number);
        const box = r.getBoundingClientRect();
        return { text: r.textContent.trim(), textNodes: r.querySelectorAll('text').length, focusables: b.querySelectorAll('a[href], button, input, [tabindex]').length,
          stroke: getComputedStyle(fill).stroke, sidebar: getComputedStyle(document.getElementById('shellSidebar')).backgroundColor, share: on / len, w: box.width, h: box.height, title: b.title };
      });
      const words = USAGE_WORDS[level][lang](pct);
      if (got.text || got.textNodes) fail(`at ${pct}% the ring holds text "${got.text}"`);
      if (got.focusables) fail('the ring adds a tab stop inside the profile button');
      if (got.w < 20 || got.w > 28 || got.h < 20 || got.h > 28) fail(`the ring is ${got.w}x${got.h}px, expected about 24px`);
      if (Math.abs(got.share * 100 - pct) > 1) fail(`at ${pct}% the ring is ${(got.share * 100).toFixed(1)}% filled`);
      const name = await accessibleName(page.locator('#shellProfileBtn'));
      if (!name.includes(words)) fail(`at ${pct}% the profile button is named "${name}", expected it to say "${words}"`);
      if (!got.title.includes(words)) fail(`at ${pct}% the profile button's tooltip reads "${got.title}", expected "${words}"`);
      if (got.stroke !== await tokenColour(page, RING_TOKEN[level])) fail(`at ${pct}% the ring is ${got.stroke}, not the meter's ${level} colour (${RING_TOKEN[level]})`);
      for (const t of ['light', 'dark']) {
        await theme(page, t);
        const c = await page.evaluate(() => [getComputedStyle(document.querySelector('#shellProfileBtn .shell-ring-fill')).stroke, getComputedStyle(document.getElementById('shellSidebar')).backgroundColor]);
        if (ratio(c[0], c[1]) < 3) fail(`at ${pct}% the ring is ${ratio(c[0], c[1]).toFixed(2)}:1 on the sidebar in the ${t} theme, floor 3:1`);
        // And on the button's own hover background (the sidebar's where the hover paints nothing).
        await page.hover('#shellProfileBtn');
        await settle(350);
        const h = await page.evaluate(() => {
          const bg = getComputedStyle(document.getElementById('shellProfileBtn')).backgroundColor;
          const clear = /^rgba\(.*,\s*0\)$/.test(bg) || bg === 'transparent';
          return [getComputedStyle(document.querySelector('#shellProfileBtn .shell-ring-fill')).stroke, clear ? getComputedStyle(document.getElementById('shellSidebar')).backgroundColor : bg];
        });
        if (ratio(h[0], h[1]) < 3) fail(`at ${pct}% the ring is ${ratio(h[0], h[1]).toFixed(2)}:1 on the hovered profile button (${h[1]}) in the ${t} theme, floor 3:1`);
        await page.mouse.move(0, 0);
      }
      await theme(page, 'light');
      await openConsole(page);
      const meter = (await page.locator('#shellUsage.usage-compact').innerText()).replace(/\s+/g, ' ');
      if (!meter.includes(`${pct}%`)) fail(`at ${pct}% the console's meter reads "${meter}", the ring says ${pct}%`);
      await page.context().close();
    }
    // After a chat turn: the ring follows the new usage without a reload. The turn carries no display name.
    const st = profileApi(portal, { me: { usage_limit_effective_usd: 1, usage_cost_usd: 0.1, display_name: 'หมอโจ้ทดสอบ' } });
    const chat = await openProfileShell(portal, '/ple-chat?id=p-open');
    await chat.locator('#shellProfileBtn .shell-ring[data-level="ok"][data-pct="10"]').waitFor();
    await chat.locator('#sendBtn:not([disabled])').waitFor();
    await chat.evaluate(() => { window.__sameChat = true; });
    await settle(500);
    const meBeforeTurn = calls(st, 'GET', '/auth/me').length;
    st.me.usage_cost_usd = 0.85;
    await chat.fill('#input', 'ผู้ป่วยมีไข้สามวัน');
    await chat.click('#sendBtn');
    await chat.locator('#shellProfileBtn .shell-ring[data-level="warn"][data-pct="85"]').waitFor({ timeout: 8000 }).catch(() => fail('after a chat turn the ring did not move to 85% (amber)'));
    if (!(await chat.evaluate(() => window.__sameChat))) fail('the ring moved by a reload');
    await settle(1000);
    const turnMe = calls(st, 'GET', '/auth/me').length - meBeforeTurn;
    if (turnMe > 1) fail(`one chat turn asked /auth/me ${turnMe} times, expected at most once`);
    const posted = calls(st, 'POST', '/ples/p-open/message');
    if (posted.length !== 1) fail(`the chat turn was posted ${posted.length} time(s)`);
    // (Its `language` is the message's own script, js/ple-chat.js, not the interface language.)
    if (/หมอโจ้ทดสอบ/.test(JSON.stringify(posted[0].body)) || /"display_name"|"ui_lang"|"interface_language"/.test(JSON.stringify(posted[0].body))) fail(`the chat turn carries the display name: ${JSON.stringify(posted[0].body)}`);
    await chat.context().close();
    // Idle: no polling, on the start screen and on an open PLE's chat page.
    for (const [path, what] of [['/dashboard', 'start screen'], ['/ple-chat?id=p-open', 'chat page']]) {
      const idle = await openProfileShell(portal, path);
      await settle(1500);
      const before = calls(st, 'GET', '/auth/me').length;
      await settle(5000);
      const after = calls(st, 'GET', '/auth/me').length;
      if (after !== before) fail(`an idle ${what} asked /auth/me ${after - before} more time(s) in 5 s`);
      await idle.context().close();
    }
    // 320px: the button with its ring, against both floors.
    profileApi(portal, { me: { usage_limit_effective_usd: 1, usage_cost_usd: 0.8 } });
    const phone = await openProfileShell(portal, '/identity', { phone: true });
    await phone.locator('#shellProfileBtn .shell-ring[data-level="warn"]').waitFor();
    await assertControlFloors(phone.locator('#shellProfileBtn'));
  },

  // Collapsed, the rail keeps a 44px avatar button at its foot, the usage ring around the avatar, and it opens
  // the same console; Escape gives focus back to it. Measured wherever the Portal shows the rail: at 1280px, and
  // at 320px in the computer view (clics_view=desktop leaves data-mobile unset, so css/shell.css shows the rail
  // there too; the phone view has the drawer instead). Each width in both themes; English by portal-rows-in-english.
  'portal-shell/rail-avatar': async ({ portal }) => {
    for (const at of [{ width: 1280, height: 900 }, { width: 320, height: 568, storage: { clics_view: 'desktop' } }]) {
      const where = `at ${at.width}px`;
      profileApi(portal, { me: { usage_limit_effective_usd: 1, usage_cost_usd: 0.8 } });
      const page = await openProfileShell(portal, '/identity', { size: at, storage: { clics_sidebar_collapsed: '1', ...(at.storage || {}) } });
      const lang = await langOf(page);
      const rail = page.locator('#shellRailProfile');
      if (!(await rail.isVisible().catch(() => false))) fail(`${where}: the collapsed rail shows no avatar button`);
      const look = await rail.evaluate((b) => {
        const r = b.getBoundingClientRect(), a = b.querySelector('.shell-avatar'), g = b.querySelector('.shell-ring');
        const ar = a && a.getBoundingClientRect(), gr = g && !g.hidden && g.getBoundingClientRect();
        const side = document.getElementById('shellSidebar').getBoundingClientRect();
        return { vw: innerWidth, w: r.width, h: r.height, bottom: r.bottom, vh: innerHeight, inRail: r.left >= side.left && r.right <= side.right, avatar: !!ar, ring: !!gr, level: g && g.getAttribute('data-level'),
          around: !!(ar && gr && gr.left <= ar.left && gr.right >= ar.right && gr.top <= ar.top && gr.bottom >= ar.bottom), popup: b.getAttribute('aria-haspopup'), controls: b.getAttribute('aria-controls'),
          mobile: document.documentElement.hasAttribute('data-mobile') };
      });
      if (look.vw !== at.width || look.mobile) fail(`${where}: the page is ${look.vw}px wide${look.mobile ? ' in the phone layout' : ''}, expected the computer layout at ${at.width}px`);
      if (look.w < 44 || look.h < 44) fail(`${where}: the rail's avatar button is ${look.w}x${look.h}px, floor 44x44`);
      if (at.width <= FLOORS.phoneMaxWidth) await assertTouchTarget(rail);
      if (!look.inRail || look.vh - look.bottom > 24) fail(`${where}: the rail's avatar button is not at the foot of the rail: ${JSON.stringify(look)}`);
      if (!look.avatar || !look.ring || !look.around || look.level !== 'warn') fail(`${where}: the rail's avatar button lacks the avatar with the ring around it: ${JSON.stringify(look)}`);
      if (look.popup !== 'dialog' || look.controls !== 'shellProfileMenu') fail(`${where}: the rail's avatar button announces ${look.popup} for ${look.controls}`);
      if (!(await accessibleName(rail)).includes(USAGE_WORDS.warn[lang](80))) fail(`${where}: the rail's avatar button is named "${await accessibleName(rail)}"`);
      for (const t of ['light', 'dark']) {
        await theme(page, t);
        // The console it opens: right of the rail, inside the window, every control on screen and hit by a click there.
        await openConsole(page, '#shellRailProfile');
        const box = await page.locator('#shellProfileMenu').evaluate((n) => { const r = n.getBoundingClientRect(); return { left: r.left, top: r.top, bottom: r.bottom, right: r.right, vw: innerWidth, vh: innerHeight, links: n.querySelectorAll('#shellLinks a[href]').length }; });
        if (box.left < 60 || box.top < 0 || box.bottom > box.vh + 0.5 || box.right > box.vw + 0.5 || box.links < 4) fail(`${where} (${t}): the console opened from the rail sits at ${JSON.stringify(box)}`);
        const controls = visible(page, '#shellProfileMenu :is(a[href], button:not([disabled]))');
        const n = await controls.count();
        if (n < 6) fail(`${where} (${t}): the console opened from the rail shows ${n} controls`);
        for (let i = 0; i < n; i++) {
          const c = controls.nth(i);
          await c.scrollIntoViewIfNeeded();
          const hit = await c.evaluate((el) => {
            const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
            const top = document.elementFromPoint(x, y);
            return { ok: r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5 && !!top && (top === el || el.contains(top)), what: (el.id || el.getAttribute('href') || el.textContent.trim().slice(0, 30)), r: [r.left, r.top, r.right, r.bottom] };
          });
          if (!hit.ok) fail(`${where} (${t}): the console's "${hit.what}" cannot be reached at ${JSON.stringify(hit.r)}`);
        }
        if (at.width <= FLOORS.phoneMaxWidth) await consoleFloors(page);
        if (await rail.getAttribute('aria-expanded') !== 'true') fail(`${where}: the rail's avatar button is not aria-expanded while the console is open`);
        await page.keyboard.press('Escape');
        if (await page.locator('#shellProfileMenu').isVisible() || await focusId(page) !== 'shellRailProfile') fail(`${where}: Escape from the console left focus on ${await focusId(page)}, expected the rail's avatar button`);
        // The initials at the text floor and 4.5:1, the ring at 3:1 on the sidebar.
        await assertTextFloor(page.locator('#shellRailAvatar'));
        await assertContrast(page, '#shellRailAvatar', `${where}: the rail avatar's initials (${t})`);
        const c = await page.evaluate(() => [getComputedStyle(document.querySelector('#shellRailRing .shell-ring-fill')).stroke, getComputedStyle(document.getElementById('shellSidebar')).backgroundColor]);
        if (ratio(c[0], c[1]) < 3) fail(`${where}: the rail's ring is ${ratio(c[0], c[1]).toFixed(2)}:1 on the sidebar in the ${t} theme`);
      }
      await page.context().close();
    }
  },

  // Edit profile: a dialog over the page with the photo (Choose photo, Remove photo), the name field (the
  // registered name as placeholder, a counter x/60), Save and Cancel; focus trapped; Escape gives focus back to
  // the profile button. A saved name and photo show in the button, the console, the rail and the start screen's
  // greeting without a reload; Remove photo returns to initials; clearing the name returns to the registered name.
  'portal-shell/edit-profile': async ({ portal }) => {
    const st = profileApi(portal);
    const page = await openProfileShell(portal, '/dashboard');
    const lang = await langOf(page);
    const registered = { th: USER.full_name_th, en: USER.full_name_en }[lang];
    await openEdit(page);
    const dlg = page.locator('.profile-card');
    const form = await page.evaluate(() => ({ modal: document.querySelector('.profile-card').getAttribute('aria-modal'), named: !!document.querySelector('.profile-card').getAttribute('aria-labelledby'),
      focus: document.activeElement.id, placeholder: document.getElementById('profileName').placeholder, count: document.getElementById('profileCount').textContent.trim(),
      choose: !!document.getElementById('profileChoose'), save: !!document.getElementById('profileSave'), cancel: !!document.getElementById('profileCancel') }));
    if (form.modal !== 'true' || !form.named || form.focus !== 'profileName' || !form.choose || !form.save || !form.cancel) fail(`the Edit profile dialog: ${JSON.stringify(form)}`);
    if (form.placeholder !== registered || form.count !== '0/60') fail(`the name field's placeholder is "${form.placeholder}" and its counter "${form.count}", expected "${registered}" and 0/60`);
    await page.fill('#profileName', 'หมอโจ้');
    if ((await page.locator('#profileCount').innerText()).trim() !== `${Array.from('หมอโจ้').length}/60`) fail(`the counter reads "${await page.locator('#profileCount').innerText()}" for หมอโจ้`);
    const inside = () => page.evaluate(() => !!document.activeElement.closest('.profile-card'));
    for (const key of ['Tab', 'Shift+Tab']) for (let i = 0; i < 12; i++) { await page.keyboard.press(key); if (!(await inside())) fail(`${key} #${i + 1} left the Edit profile dialog`); }
    await page.keyboard.press('Escape');
    if (await dlg.count() || await focusId(page) !== 'shellProfileBtn') fail(`Escape left the dialog ${await dlg.count() ? 'open' : 'closed'} with focus on ${await focusId(page)}`);
    if (calls(st, 'PATCH', '/auth/me/profile').length) fail('Escape saved the name');
    // Cancel saves nothing.
    await openEdit(page);
    await page.fill('#profileName', 'ไม่บันทึก');
    await page.click('#profileCancel');
    if (await dlg.count() || calls(st, 'PATCH', '/auth/me/profile').length) fail('Cancel saved the name, or left the dialog open');
    // Save a name and a photo.
    await page.evaluate(() => { window.__sameEdit = true; });
    await openEdit(page);
    await page.fill('#profileName', '  หมอโจ้  ');
    await page.setInputFiles('#profileFile', await photoFile(portal));
    await page.locator('#profilePhoto img').waitFor();
    await page.click('#profileSave');
    await dlg.waitFor({ state: 'detached' });
    if (await focusId(page) !== 'shellProfileBtn') fail(`after Save focus is on ${await focusId(page)}, expected the profile button`);
    const named = calls(st, 'PATCH', '/auth/me/profile');
    if (named.length !== 1 || named[0].body.display_name !== 'หมอโจ้') fail(`Save sent ${JSON.stringify(named.map((r) => r.body))}, expected display_name "หมอโจ้"`);
    if (calls(st, 'PUT', '/auth/me/avatar').length !== 1) fail('Save did not upload the photo once');
    const shows = () => page.evaluate(() => ({
      button: document.getElementById('shellProfileBtnName').textContent, console: document.getElementById('shellProfileName').textContent,
      greeting: (document.querySelector('#greeting [data-content]') || {}).textContent,
      photos: ['shellProfileAvatar', 'shellRailAvatar', 'shellConsoleAvatar'].map((id) => { const i = document.querySelector('#' + id + ' img'); return i && /^blob:/.test(i.src) ? 'photo' : (document.getElementById(id).textContent || '').trim(); }),
    }));
    await page.waitForFunction(() => !!document.querySelector('#shellProfileAvatar img'), null, { timeout: 5000 }).catch(() => {});
    let now = await shows();
    if (now.button !== 'หมอโจ้' || now.console !== 'หมอโจ้' || now.greeting !== 'หมอโจ้') fail(`after Save the button, console and greeting read ${JSON.stringify(now)}, expected หมอโจ้`);
    if (now.photos.join() !== 'photo,photo,photo') fail(`after Save the avatars show [${now.photos}], expected the photo in the button, the rail and the console`);
    if (!(await page.evaluate(() => window.__sameEdit))) fail('the saved profile showed by a reload');
    // Remove photo: initials again.
    await openEdit(page);
    if (!(await page.locator('#profilePhoto img').count())) fail('the dialog does not show the current photo');
    await page.click('#profileRemove');
    await page.click('#profileSave');
    await dlg.waitFor({ state: 'detached' });
    if (calls(st, 'DELETE', '/auth/me/avatar').length !== 1) fail('Remove photo sent no DELETE');
    await page.waitForFunction(() => !document.querySelector('#shellProfileAvatar img'), null, { timeout: 5000 }).catch(() => {});
    now = await shows();
    if (now.photos.join() !== 'ห,ห,ห') fail(`after Remove photo the avatars show [${now.photos}], expected the initial ห`);
    // Clearing the name: the registered name again.
    await openEdit(page);
    if (await page.inputValue('#profileName') !== 'หมอโจ้') fail('the dialog does not hold the saved name');
    await page.fill('#profileName', '');
    await page.click('#profileSave');
    await dlg.waitFor({ state: 'detached' });
    if (calls(st, 'PATCH', '/auth/me/profile').pop().body.display_name !== null) fail('clearing the name did not send display_name null');
    now = await shows();
    if (now.button !== registered || now.console !== registered || now.greeting !== registered) fail(`after clearing the name the button, console and greeting read ${JSON.stringify(now)}, expected "${registered}"`);
    if (!(await page.evaluate(() => window.__sameEdit))) fail('a change showed by a reload');
    for (const t of ['light', 'dark']) {
      await theme(page, t);
      await openEdit(page);
      await page.fill('#profileName', 'หมอโจ้');
      await assertContrast(page, '.profile-card :is(h2, label, input, button, span, p)', `the Edit profile dialog (${t})`, { deep: true });
      await page.keyboard.press('Escape');
    }
    await theme(page, 'light');
    // 320px: full width, every control against both floors, one language.
    const phone = await openProfileShell(portal, '/dashboard', { phone: true });
    await openEdit(phone);
    const w = await phone.locator('.profile-card').evaluate((n) => n.getBoundingClientRect().width);
    if (w < 320 - 0.5) fail(`at 320px the Edit profile dialog is ${w}px wide, expected the full width`);
    await assertControlFloors(visible(phone, '.profile-card :is(button, input:not([type="file"]))'));
    await assertTextFloor(phone.locator('.profile-card :is(h2, .profile-label, .profile-hint)'));
    // The counter is digits, which the text floor measures at 12px; it sits at the body size, as the hint beside it.
    const sizes = await phone.evaluate(() => ['profileCount', 'profileHint'].map((id) => parseFloat(getComputedStyle(document.getElementById(id)).fontSize)));
    if (sizes[0] < FLOORS.thaiBody || sizes[0] !== sizes[1]) fail(`the counter is ${sizes[0]}px beside a ${sizes[1]}px hint, expected the body size (>= ${FLOORS.thaiBody}px) of the hint`);
    await assertOneLanguage(phone.locator('.profile-card'), 'the Edit profile dialog');
    await phone.keyboard.press('Escape');
    if (await focusId(phone) !== 'shellProfileBtn') fail(`at 320px Escape left focus on ${await focusId(phone)}`);
  },

  // Each refusal of the profile API shows its own line as a Thai/English pair that follows a live language
  // switch; an unmapped code reads the page's generic line. The browser refuses a file that is not JPEG, PNG or
  // WebP, or is over 10 MB, before anything is sent.
  'portal-shell/edit-refusals': async ({ portal }) => {
    let refusal = null;
    const st = profileApi(portal, { refuse: (req, path) => (refusal && refusal.path === path && req.method === refusal.method ? refusal : null) });
    const page = await openProfileShell(portal, '/identity');
    const startLang = await langOf(page);
    const cases = [
      ['display_name_too_long', 'name', 400], ['display_name_invalid', 'name', 400],
      ['avatar_type', 'photo', 400], ['avatar_too_large', 'photo', 400], ['avatar_dimensions', 'photo', 400], ['avatar_exif', 'photo', 400],
      ['413', 'photo', 413], ['413-html', 'photo', 413], ['generic', 'name', 400],
    ];
    for (const [code, what, status] of cases) {
      // 413-html: a proxy in front of the backend (nginx's client_max_body_size) answers with its own page.
      const body = code === '413' ? { error: 'request entity too large' } : code === '413-html' ? '<html><body><h1>413 Request Entity Too Large</h1></body></html>' : code === 'generic' ? { error: 'Something new', code: 'a_code_with_no_line' } : { error: 'Refused', code };
      refusal = what === 'name' ? { path: '/auth/me/profile', method: 'PATCH', status, body } : { path: '/auth/me/avatar', method: 'PUT', status, body };
      await openEdit(page);
      if (what === 'name') await page.fill('#profileName', `ชื่อทดสอบ ${code}`);
      else { await page.setInputFiles('#profileFile', await photoFile(portal)); await page.locator('#profilePhoto img').waitFor(); }
      await page.click('#profileSave');
      await page.locator('#profileError:not([hidden])').waitFor({ timeout: 5000 }).catch(() => fail(`a ${code} refusal shows no line`));
      for (const l of [startLang, startLang === 'th' ? 'en' : 'th']) {
        await page.evaluate((x) => window.clicsLang.set(x), l);
        if (await errorLine(page) !== REFUSAL_LINES[code === '413-html' ? '413' : code][l]) fail(`a ${code} refusal reads "${await errorLine(page)}" in ${l}, expected "${REFUSAL_LINES[code === '413-html' ? '413' : code][l]}"`);
      }
      await page.evaluate((x) => window.clicsLang.set(x), startLang);
      await page.keyboard.press('Escape');
      await page.locator('.profile-card').waitFor({ state: 'detached' });
    }
    refusal = null;
    // Refused before upload: a file that is not an image, and one over 10 MB.
    const puts = calls(st, 'PUT', '/auth/me/avatar').length;
    for (const [file, line] of [[{ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not a photo') }, 'avatar_type'],
      [{ name: 'huge.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(10 * 1024 * 1024 + 1, 0xff) }, 'fileTooBig']]) {
      await openEdit(page);
      await page.setInputFiles('#profileFile', file);
      await page.locator('#profileError:not([hidden])').waitFor({ timeout: 5000 }).catch(() => fail(`choosing ${file.name} shows no line`));
      const l = await langOf(page);
      if (await errorLine(page) !== REFUSAL_LINES[line][l]) fail(`choosing ${file.name} reads "${await errorLine(page)}", expected "${REFUSAL_LINES[line][l]}"`);
      if (await page.locator('#profilePhoto img').count()) fail(`choosing ${file.name} put it in the preview`);
      await page.click('#profileSave');
      await settle(300);
      if (calls(st, 'PUT', '/auth/me/avatar').length !== puts) fail(`${file.name} was uploaded`);
      await page.keyboard.press('Escape');
    }
    // Judged by content, not the declared type: a real JPEG whose MIME type is empty is taken into the preview.
    await openEdit(page);
    await page.setInputFiles('#profileFile', { ...(await photoFile(portal)), name: 'photo', mimeType: '' });
    await page.locator('#profilePhoto img').waitFor({ timeout: 5000 }).catch(() => fail('a real JPEG with an empty MIME type was not taken into the preview'));
    if (await page.locator('#profileError:not([hidden])').count()) fail(`a real JPEG with an empty MIME type reads "${await errorLine(page)}"`);
    await page.keyboard.press('Escape');
    await page.locator('.profile-card').waitFor({ state: 'detached' });
    // The line at 320px and in both themes.
    refusal = { path: '/auth/me/profile', method: 'PATCH', status: 400, body: { error: 'Refused', code: 'display_name_invalid' } };
    const phone = await openProfileShell(portal, '/identity', { phone: true });
    await openEdit(phone);
    await phone.fill('#profileName', 'ชื่อ');
    await phone.click('#profileSave');
    await phone.locator('#profileError:not([hidden])').waitFor();
    await assertTextFloor(phone.locator('#profileError'));
    await assertOneLanguage(phone.locator('#profileError'), 'a refusal');
    for (const t of ['light', 'dark']) { await theme(phone, t); await assertContrast(phone, '#profileError', `a refusal (${t})`, { deep: true }); }
  },

  // The photo is uploaded as a 256x256 JPEG re-encoded through a canvas: given a source photo with EXIF GPS data,
  // the uploaded body decodes to 256x256 and carries no EXIF (APP1) segment.
  'portal-shell/avatar-upload': async ({ portal }) => {
    const source = jpegFacts((await photoFile(portal)).buffer);
    if (!source.exif || !source.gps || source.width === source.height) fail(`the source photo fixture is not a non-square JPEG with EXIF GPS: ${JSON.stringify(source)}`);
    for (const phone of [false, true]) {
      const st = profileApi(portal);
      const page = await openProfileShell(portal, '/identity', { phone });
      await openEdit(page);
      await page.setInputFiles('#profileFile', await photoFile(portal));
      await page.locator('#profilePhoto img').waitFor();
      if (phone) await assertControlFloors(visible(page, '.profile-photo-actions button'));
      await page.click('#profileSave');
      await page.locator('.profile-card').waitFor({ state: 'detached' });
      const put = calls(st, 'PUT', '/auth/me/avatar');
      if (put.length !== 1) fail(`the photo was uploaded ${put.length} time(s)`);
      const body = put[0].body;
      if (Object.keys(body).join() !== 'image' || /^data:/.test(body.image) || JSON.stringify(body).length > 1024 * 1024) fail(`the upload body is ${JSON.stringify(Object.keys(body))}, a data: URL, or over 1 MB`);
      const got = jpegFacts(st.uploads[0]);
      if (!got.jpeg || got.width !== 256 || got.height !== 256) fail(`the uploaded photo is ${JSON.stringify({ jpeg: got.jpeg, width: got.width, height: got.height })}, expected a 256x256 JPEG`);
      if (got.markers.includes(0xe1) || got.exif || got.gps) fail(`the uploaded photo still carries an APP1/EXIF segment (markers ${got.markers.map((m) => m.toString(16)).join(' ')})`);
      await page.context().close();
    }
  },

  // The photo is fetched with the Authorization header and shown as a blob URL, fetched again only when
  // avatar_updated_at changes. With no photo, initials show in a token colour whose letters pass 4.5:1.
  'portal-shell/avatar-fetch': async ({ portal }) => {
    const photo = (await photoFile(portal)).buffer;
    let failGet = false;   // the photo's GET answers 500 while set
    const st = profileApi(portal, { me: { avatar_updated_at: '2026-12-01T00:00:00.000Z' }, photo,
      refuse: (req, path) => (failGet && req.method === 'GET' && path === '/auth/me/avatar' ? { status: 500, body: { error: 'Internal error' } } : null) });
    const page = await openProfileShell(portal, '/identity');
    await page.locator('#shellProfileAvatar img').waitFor({ timeout: 5000 }).catch(() => fail('a stored photo does not show in the profile button'));
    const img = await page.locator('#shellProfileAvatar img').evaluate((i) => ({ src: i.src, w: i.naturalWidth }));
    if (!/^blob:/.test(img.src) || !img.w) fail(`the photo is shown from ${img.src.slice(0, 40)} (decoded ${img.w}px wide), expected a blob URL`);
    const gets = () => calls(st, 'GET', '/auth/me/avatar');
    if (gets().length !== 1 || gets()[0].auth !== 'Bearer conventions') fail(`the photo was fetched ${gets().length} time(s), with ${JSON.stringify(gets().map((g) => g.auth))}`);
    // Redraws that change nothing about the photo fetch nothing.
    await openConsole(page);
    await page.keyboard.press('Escape');
    const lang = await langOf(page);
    await page.evaluate((l) => window.clicsLang.set(l === 'th' ? 'en' : 'th'), lang);
    await page.evaluate((l) => window.clicsLang.set(l), lang);
    await page.click('#shellCollapse');
    await page.click('#shellCollapse');
    await page.evaluate(() => window.clicsShell.reload());
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('clics:usage', { detail: { usage_cost_usd: 0.3 } })));
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('clics:profile', { detail: { display_name: 'หมอโจ้' } })));
    await settle(400);
    if (gets().length !== 1) fail(`redraws that do not change avatar_updated_at fetched the photo ${gets().length - 1} more time(s)`);
    // A new avatar_updated_at: fetched once more, a new blob URL.
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('clics:profile', { detail: { avatar_updated_at: '2026-12-02T00:00:00.000Z' } })));
    await page.waitForFunction((old) => { const i = document.querySelector('#shellProfileAvatar img'); return i && i.src !== old; }, img.src, { timeout: 5000 }).catch(() => fail('a new avatar_updated_at did not show a new photo'));
    if (gets().length !== 2) fail(`a new avatar_updated_at fetched the photo ${gets().length - 1} time(s), expected once`);
    // A failed fetch (500) keeps the photo shown and asks nothing more on its own; the next /auth/me-driven render
    // (a chat turn's clics:usage) asks again and shows the new photo.
    const shownSrc = () => page.evaluate(() => { const i = document.querySelector('#shellProfileAvatar img'); return i ? i.src : null; });
    const before = await shownSrc();
    failGet = true;
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('clics:profile', { detail: { avatar_updated_at: '2026-12-02T12:00:00.000Z' } })));
    await settle(600);
    if (gets().length !== 3) fail(`a new avatar_updated_at whose fetch fails was fetched ${gets().length - 2} time(s), expected once`);
    if (await shownSrc() !== before) fail(`a failed photo fetch replaced the photo shown with ${JSON.stringify(await shownSrc())}`);
    await settle(1500);
    if (gets().length !== 3) fail(`a failed photo fetch was tried again ${gets().length - 3} time(s) with no new render`);
    failGet = false;
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('clics:usage', { detail: { usage_cost_usd: 0.31 } })));
    await page.waitForFunction((old) => { const i = document.querySelector('#shellProfileAvatar img'); return i && i.src !== old; }, before, { timeout: 5000 })
      .catch(() => fail('after a failed photo fetch, the next /auth/me-driven render did not fetch and show the photo'));
    if (gets().length !== 4) fail(`the retry after a failed photo fetch fetched ${gets().length - 3} time(s), expected once`);
    // No photo: initials, the stored name's, in the token colour, never fetched.
    const initialsOf = { th: 'พ', en: 'TP' };
    for (const [me, how] of [[{ avatar_updated_at: null }, 'with no photo'], [{ avatar_updated_at: '2026-12-03T00:00:00.000Z' }, 'with a photo the server no longer has (404)']]) {
      const none = profileApi(portal, { me, photo: null });
      for (const t of ['light', 'dark']) {
        const p = await openProfileShell(portal, '/identity', { storage: { clics_theme: t } });
        await settle(300);
        const l = await langOf(p);
        const shown = await p.locator('#shellProfileAvatar').evaluate((n) => ({ text: n.textContent.trim(), img: !!n.querySelector('img'), content: n.hasAttribute('data-content') }));
        if (shown.img || shown.text !== initialsOf[l] || !shown.content) fail(`${how} the avatar shows ${JSON.stringify(shown)}, expected the initials "${initialsOf[l]}" as stored data`);
        if (!me.avatar_updated_at && calls(none, 'GET', '/auth/me/avatar').length) fail('with no photo the page still fetched one');
        await assertContrast(p, '#shellProfileAvatar', `the initials (${t})`);
        await openConsole(p);
        await assertContrast(p, '#shellConsoleAvatar', `the console's initials (${t})`);
        await assertTextFloor(p.locator('#shellProfileAvatar, #shellConsoleAvatar'));
        await p.context().close();
      }
    }
    // The initials rule, on the cases its twin in the dashboard (audit-dashboard/lib/profile.ts) is tested on.
    profileApi(portal, { me: { avatar_updated_at: null } });
    const named = await openProfileShell(portal, '/identity');
    for (const [name, want] of INITIALS_CASES) {
      await named.evaluate((n) => window.dispatchEvent(new CustomEvent('clics:profile', { detail: { display_name: n } })), name);
      const got = (await named.locator('#shellProfileAvatar').textContent()).trim();
      if (got !== want) fail(`the shown name ${JSON.stringify(name)} shows the initials ${JSON.stringify(got)}, expected ${JSON.stringify(want)} (scripts/conventions/fixtures/initials-cases.json)`);
    }
    await named.context().close();
  },
};

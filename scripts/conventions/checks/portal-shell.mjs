// Portal sidebar shell (every signed-in Portal page). Rows: docs/convention-checklist.md, ids portal-shell/*.
import { json, PORTAL_PAGES } from '../lib/portal.mjs';
import { assertControlFloors, assertTextFloor, assertTouchTarget } from '../lib/floors.mjs';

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
const menuItem = (page, name) => page.locator('#shellMenu [role^="menuitem"]').filter({ hasText: name });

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
      const ended = (await entry(page, 'p-eval').innerText()).replace(/\s+/g, ' ');
      const open = (await entry(page, 'p-open').innerText()).replace(/\s+/g, ' ');
      if (!/ไข้สูงเฉียบพลัน/.test(ended) || !/สิ้นสุดแล้ว/.test(ended) || /เปิดอยู่/.test(ended)) fail(`${where}: an evaluated PLE reads "${ended}", expected its title and "ended"`);
      if (!/Chest pain on exertion/.test(open) || !/เปิดอยู่/.test(open)) fail(`${where}: an active PLE reads "${open}", expected its complaint and "open"`);
      if (await entry(page, 'p-eval').locator('a').getAttribute('href') !== '/ple-chat?id=p-eval') fail(`${where}: the entry does not link to its chat`);
      if (!(await entry(page, 'p-html').locator('[data-content]').innerText()).includes('<img src=x')) fail(`${where}: a title is not shown as the text it is`);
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
    for (const sel of ['.shell-logo', '#shellNewPle', '#shellSearch', '#shellNewFolder', '.shell-folder-toggle', '.shell-entry-link', '#shellHistory [data-menu]', '#shellLinks a:not([hidden])', '#shellProfileBtn']) {
      await assertControlFloors(phone.locator('#shellSidebar ' + sel));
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
    if (await shown() !== '' || !/ไม่พบ/.test(await page.locator('#shellSearchEmpty').innerText())) fail('a search with no match shows no empty-result line');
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
    // The menu: announced, closed by Escape with focus back on its button, closed by a click outside.
    const trigger = entry(page, 'p-open').locator('[data-menu]');
    if (await trigger.getAttribute('aria-haspopup') !== 'menu' || await trigger.getAttribute('aria-expanded') !== 'false') fail('the entry menu button lacks aria-haspopup / aria-expanded');
    await openEntryMenu(page, 'p-open');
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
    await menuItem(page, 'เปลี่ยนชื่อ').click();
    const field = page.locator('#shellHistory input[data-edit="ple"]');
    if (await field.inputValue() !== 'Chest pain on exertion' || !(await field.evaluate((n) => n === document.activeElement))) fail('rename did not open the title in a focused field');
    await field.fill('เจ็บหน้าอกขณะออกแรง');
    await field.press('Enter');
    await entry(page, 'p-open').getByText('เจ็บหน้าอกขณะออกแรง').waitFor();
    const renamed = requests(seen, 'PATCH', /^\/ples\/p-open$/);
    if (renamed.length !== 1 || renamed[0].body.title !== 'เจ็บหน้าอกขณะออกแรง') fail(`rename sent ${JSON.stringify(renamed.map((r) => r.body))}`);
    // Escape leaves the name as it was.
    await openEntryMenu(page, 'p-open');
    await menuItem(page, 'เปลี่ยนชื่อ').click();
    await field.fill('ไม่บันทึก');
    await field.press('Escape');
    await entry(page, 'p-open').getByText('เจ็บหน้าอกขณะออกแรง').waitFor();
    if (requests(seen, 'PATCH', /^\/ples\/p-open$/).length !== 1) fail('Escape in the rename field still saved');
    // Move into a folder, and back out.
    await openEntryMenu(page, 'p-open');
    await menuItem(page, 'ย้ายโฟลเดอร์').click();
    await menuItem(page, 'หัวใจและหลอดเลือด').click();
    await page.locator('.shell-folder[data-key="f1"] .shell-entry[data-id="p-open"]').waitFor();
    if (requests(seen, 'PATCH', /^\/ples\/p-open$/).pop().body.folder_id !== 'f1') fail('move did not send the folder');
    await openEntryMenu(page, 'p-open');
    await menuItem(page, 'ย้ายโฟลเดอร์').click();
    if (await menuItem(page, 'หัวใจและหลอดเลือด').getAttribute('aria-checked') !== 'true') fail('the move menu does not mark the folder the PLE is in');
    await menuItem(page, 'ไม่จัดหมวด').click();
    await page.locator('.shell-folder[data-key="__uncat__"] .shell-entry[data-id="p-open"]').waitFor();
    if (requests(seen, 'PATCH', /^\/ples\/p-open$/).pop().body.folder_id !== null) fail('moving out of a folder did not send folder_id null');
    // A refused change is said on the page.
    refuse = true;
    await openEntryMenu(page, 'p-open');
    await menuItem(page, 'เปลี่ยนชื่อ').click();
    await field.fill('จะถูกปฏิเสธ');
    await field.press('Enter');
    await page.locator('#shellNotice').getByText('ทดสอบ: บันทึกไม่ได้').waitFor();
    refuse = false;
    // Delete: named in a dialog, nothing sent on Cancel.
    await openEntryMenu(page, 'p-html');
    await menuItem(page, 'ลบ').click();
    const dialog = page.locator('.modal-overlay');
    await dialog.waitFor();
    if (!(await dialog.innerText()).includes('<img src=x') || await dialog.locator('img').count()) fail('the delete dialog does not name the PLE as text');
    await dialog.locator('[data-act="cancel"]').click();
    if (requests(seen, 'DELETE', /./).length) fail('Cancel deleted the PLE');
    await openEntryMenu(page, 'p-html');
    await menuItem(page, 'ลบ').click();
    await dialog.locator('[data-act="ok"]').click();
    await entry(page, 'p-html').waitFor({ state: 'detached' });
    if (requests(seen, 'DELETE', /^\/ples\/p-html$/).length !== 1) fail('delete was not sent once');
    // Folders: create, rename, delete.
    const newFolder = page.locator('#shellNewFolder');
    await newFolder.click();
    if (await newFolder.getAttribute('aria-expanded') !== 'true' || await focusId(page) !== 'shellFolderName') fail('New folder did not open its form with the name focused');
    await page.fill('#shellFolderName', 'ระบบประสาท');
    await page.keyboard.press('Enter');
    await page.locator('.shell-folder[data-key="f-new"]').getByText('ระบบประสาท').waitFor();
    if (requests(seen, 'POST', /^\/ples\/folders$/)[0].body.name !== 'ระบบประสาท') fail('create folder did not send the name');
    await page.locator('.shell-folder[data-key="f-new"] [data-menu="folder"]').click();
    await menuItem(page, 'เปลี่ยนชื่อ').click();
    await page.locator('#shellHistory input[data-edit="folder"]').fill('ประสาทวิทยา');
    await page.keyboard.press('Enter');
    await page.locator('.shell-folder[data-key="f-new"]').getByText('ประสาทวิทยา').waitFor();
    if (requests(seen, 'PATCH', /^\/ples\/folders\/f-new$/)[0].body.name !== 'ประสาทวิทยา') fail('rename folder did not send the name');
    await page.locator('.shell-folder[data-key="f1"] [data-menu="folder"]').click();
    await menuItem(page, 'ลบโฟลเดอร์').click();
    await dialog.locator('[data-act="ok"]').click();
    await page.locator('.shell-folder[data-key="f1"]').waitFor({ state: 'detached' });
    await page.locator('.shell-folder[data-key="__uncat__"] .shell-entry[data-id="p-eval"]').waitFor();
    if (requests(seen, 'DELETE', /^\/ples\/folders\/f1$/).length !== 1) fail('delete folder was not sent once');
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
    await menuItem(phone, 'ย้ายโฟลเดอร์').click();
    await assertControlFloors(phone.locator('#shellMenu [role^="menuitem"]'));
    await phone.keyboard.press('Escape');
    await openEntryMenu(phone, 'p-open');
    await menuItem(phone, 'เปลี่ยนชื่อ').click();
    await assertControlFloors(phone.locator('#shellHistory input[data-edit]'));
    await phone.keyboard.press('Escape');
    await phone.click('#shellNewFolder');
    await assertControlFloors(phone.locator('#shellFolderForm input, #shellFolderForm button'));
    await openEntryMenu(phone, 'p-open');
    await menuItem(phone, 'ลบ').click();
    await assertControlFloors(phone.locator('.modal-overlay button'));
    await assertTextFloor(phone.locator('.modal-overlay .modal-card'));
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
    if (!(await btn.getAttribute('aria-haspopup')) || await btn.getAttribute('aria-expanded') !== 'false') fail('the profile button lacks aria-haspopup / aria-expanded');
    if (await page.locator('#shellSidebar #logoutBtn').count() !== 1 || await page.locator('#logoutBtn').isVisible()) fail('Sign out must be in the page, hidden, while the menu is closed');
    await btn.click();
    const menu = page.locator('#shellProfileMenu');
    await menu.waitFor();
    if (await btn.getAttribute('aria-expanded') !== 'true') fail('an open profile menu is not aria-expanded');
    await menu.locator('.usage-compact').waitFor();
    if (await menu.locator('.toggle-btn').count() !== 2) fail(`the profile menu holds ${await menu.locator('.toggle-btn').count()} display toggles, expected theme and layout view`);
    if (!/20%/.test(await menu.locator('.usage-compact').innerText())) fail('the profile menu does not show the AI usage');
    if (!(await menu.innerText()).includes('แพทย์ ทดสอบ')) fail('the profile menu does not name the account');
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
    }));
    const open = await measure();
    if (open.attr !== 'open' || open.width !== 288 || open.mainLeft !== 288 || open.expanded !== 'true') fail(`open sidebar: ${JSON.stringify(open)}`);
    await page.click('#shellCollapse');
    const shut = await measure();
    if (shut.attr !== 'collapsed' || shut.width !== 60 || shut.mainLeft !== 60 || shut.expanded !== 'false' || shut.stored !== '1' || shut.historyShown) fail(`collapsed sidebar: ${JSON.stringify(shut)}`);
    if (!/Expand|ขยาย/.test(shut.name) || shut.logout !== 1) fail('the rail lost its expand button name, or Sign out left the page');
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
};

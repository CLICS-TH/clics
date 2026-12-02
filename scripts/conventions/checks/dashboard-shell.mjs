// audit-dashboard sidebar shell (every signed-in dashboard route). Rows: docs/convention-checklist.md, ids
// dashboard-shell/*. The shell is components/AppShell.tsx + components/Sidebar.tsx; the links come from lib/nav.ts.
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, relative, sep } from 'node:path';
import { DASH_URL, DASH_USERS } from '../lib/dashboard.mjs';
import { assertControlFloors, assertTextFloor } from '../lib/floors.mjs';

const APP = fileURLToPath(new URL('../../../audit-dashboard/app/', import.meta.url));

// The shell's controls by their data hooks (components/AppShell.tsx, Sidebar.tsx, Toggles.tsx): their accessible
// names follow the interface language (#551), so no check selects by a name.
const OPEN_MENU = 'button[data-shell-open][aria-label]';
const EXPAND = 'button[data-shell-expand][aria-label]';

// Every signed-in route the app has on disk: its sample path and who opens it. A route on disk in neither this
// table nor SIGNED_OUT fails the run, so a new page cannot slip past the walk.
const SIGNED_IN = Object.freeze({
  '/home': { path: '/home', as: 'admin' },
  '/manual': { path: '/manual', as: 'auditor' },
  '/analyst': { path: '/analyst', as: 'analyst' },
  '/ethics': { path: '/ethics', as: 'ethics' },
  '/auditor/queue': { path: '/auditor/queue', as: 'auditor' },
  '/auditor/ples/[id]': { path: '/auditor/ples/conv', as: 'auditor' },
  '/auditor/booth': { path: '/auditor/booth', as: 'auditor' },
  '/auditor/booth/[id]': { path: '/auditor/booth/conv', as: 'auditor' },
  '/admin/ples': { path: '/admin/ples', as: 'admin' },
  '/admin/ples/[id]': { path: '/admin/ples/conv', as: 'admin' },
  '/admin/lpdp/[id]': { path: '/admin/lpdp/conv', as: 'admin' },
  '/admin/invites': { path: '/admin/invites', as: 'admin' },
  '/admin/users': { path: '/admin/users', as: 'admin' },
  '/admin/flagged': { path: '/admin/flagged', as: 'admin' },
  '/admin/privacy': { path: '/admin/privacy', as: 'admin' },
  '/admin/integrity': { path: '/admin/integrity', as: 'admin' },
  '/admin/identity': { path: '/admin/identity', as: 'admin' },
  '/admin/compensation': { path: '/admin/compensation', as: 'admin' },
  '/admin/stats': { path: '/admin/stats', as: 'admin' },
  '/admin/overview': { path: '/admin/overview', as: 'superadmin' },
  '/admin/icc': { path: '/admin/icc', as: 'superadmin' },
  '/admin/governance': { path: '/admin/governance', as: 'superadmin' },
  '/admin/ai-readiness': { path: '/admin/ai-readiness', as: 'superadmin' },
  '/admin/evaluator-lock': { path: '/admin/evaluator-lock', as: 'superadmin' },
  '/admin/settings': { path: '/admin/settings', as: 'superadmin' },
  '/admin/booth': { path: '/admin/booth', as: 'superadmin' },
});
// The Portal's handoff pages (/ redirects to /login); the shell never draws on them.
export const SIGNED_OUT = Object.freeze(['/', '/login', '/forgot', '/reset']);

// Master's NavBar.tsx link sets, as literals: each role must see exactly these.
const MASTER_LINKS = Object.freeze({
  admin: ['/admin/ples', '/admin/invites', '/admin/users', '/admin/flagged', '/admin/privacy', '/admin/integrity', '/admin/identity', '/admin/compensation', '/admin/stats'],
  superadmin: ['/admin/overview', '/admin/stats', '/admin/icc', '/admin/ples', '/admin/flagged', '/admin/users', '/admin/invites', '/admin/compensation', '/admin/privacy', '/admin/integrity', '/admin/identity', '/admin/governance', '/admin/ai-readiness', '/admin/evaluator-lock', '/admin/settings', '/admin/booth'],
  auditor: ['/auditor/queue', '/manual'],
  dual: ['/auditor/queue', '/manual'],
  analyst: ['/analyst'],
  ethics: ['/ethics'],
});

// Users the runner has no stored copy of (lib/dashboard.mjs DASH_USERS): stored over the auditor's after open.
const EXTRA_USERS = Object.freeze({
  analyst: { id: 'u-analyst', email: 'analyst@conventions.test', role: 'analyst', full_name_th: 'นักวิเคราะห์ ทดสอบ', full_name_en: 'Conventions Analyst' },
  ethics: { id: 'u-ethics', email: 'ethics@conventions.test', role: 'ethics', full_name_th: 'จริยธรรม ทดสอบ', full_name_en: 'Conventions Ethics' },
  dual: { id: 'u-dual', email: 'dual@conventions.test', role: 'physician', can_audit: true, full_name_th: 'แพทย์ ผู้ตรวจ', full_name_en: 'Conventions Dual', specialty_name_th: 'อายุรศาสตร์', position: 'gp' },
});

// The stub API for the walk: a body each page can render from, {} for the rest. A bare {} crashes the pages
// listed here into their error boundary (they read fields without a guard, as they may against the real API); the
// booth endpoints answer with an error envelope, which those components show as a failed load.
export const SHAPES = Object.freeze({
  '/oversight/stats': { counts: {}, total: 0 },
  '/oversight/icc': { overall: null },
  '/oversight/rater-spread': { ok: true, empty: true },
  '/oversight/audit-log': { events: [], total: 0 },
  '/admin/invites': [],
  '/admin/specialties': [],
  '/admin/councils': [],
  '/admin/payouts': null,
  '/admin/compensation': { rate_thb_per_cle: 500, cap_cles: 3, n: 0, total_thb: 0, recipients: [] },
  '/admin/retention': { project_end_date: null, retention_years: 5, due_at: null, due: false, targets: [], excluded: [], confirm_phrase: 'x' },
  '/admin/security-reviews': { reviews: [] },
  '/admin/ples/conv/transcript': { error: 'not found' },
  '/admin/booth': { error: 'stub' },
  '/admin/booth/standings': { error: 'stub' },
  '/admin/booth/feedback': { error: 'stub' },
});
export function shellApi(dashboard) {
  dashboard.setApi((req, res, path) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(path in SHAPES ? SHAPES[path] : {}));
  });
}

async function routesOnDisk(dir = APP) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await routesOnDisk(p)));
    else if (e.name === 'page.tsx') out.push('/' + relative(APP, dir).split(sep).filter(Boolean).join('/'));
  }
  return out.sort();
}

export async function routeTable() {
  const disk = await routesOnDisk();
  const missing = disk.filter((r) => !(r in SIGNED_IN) && !SIGNED_OUT.includes(r));
  if (missing.length) throw new Error(`route(s) on disk in neither the signed-in table nor the signed-out list (checks/dashboard-shell.mjs): ${missing.join(', ')}`);
  const stale = [...Object.keys(SIGNED_IN), ...SIGNED_OUT].filter((r) => !disk.includes(r));
  if (stale.length) throw new Error(`route(s) listed in checks/dashboard-shell.mjs but not on disk: ${stale.join(', ')}`);
  return Object.entries(SIGNED_IN);
}

// A dashboard page signed in as `as`. analyst, ethics and the dual-role physician are stored over the auditor:
// init scripts run in order, so the one added here wins, and the reload applies it.
export async function openAs(dashboard, path, { as = 'auditor', phone = false } = {}) {
  const page = await dashboard.open(path, { role: DASH_USERS[as] ? as : 'auditor', phone });
  if (!DASH_USERS[as]) {
    await page.context().addInitScript((u) => { try { localStorage.setItem('clics_user', JSON.stringify(u)); } catch {} }, EXTRA_USERS[as]);
    await page.reload({ waitUntil: 'load' });
  }
  const shell = phone ? OPEN_MENU : `[data-sidebar], ${EXPAND}`;
  await page.locator(shell).first().waitFor({ timeout: 10000 })
    .catch(() => { throw new Error(`${path} as ${as}: no sidebar shell drawn (landed on ${new URL(page.url()).pathname})`); });
  return page;
}

const sidebarLinks = (page, root = '[data-sidebar]') =>
  page.locator(`${root} a[href]`).evaluateAll((as) => as.map((a) => new URL(a.href).pathname.replace(/^\/audit/, '')).filter((h) => h !== '/home'));

const sameSet = (a, b) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

// One sidebar, no other navigation outside it and the page, exactly one main landmark.
async function assertShell(page, route) {
  const s = await page.evaluate(() => ({
    sidebars: document.querySelectorAll('[data-sidebar]').length,
    mains: document.querySelectorAll('main, [role=main]').length,
    // The admin and auditor route error boundaries (app/*/error.tsx) draw inside the shell: a page that crashed.
    crashed: !!document.querySelector('main [data-route-error]'),
    topBars: [...document.querySelectorAll('nav, [role=navigation]')].filter((n) => !n.closest('[data-sidebar]') && !n.closest('main')).length,
  }));
  if (s.sidebars !== 1) throw new Error(`${route}: ${s.sidebars} sidebars, expected 1`);
  if (s.topBars) throw new Error(`${route}: ${s.topBars} navigation bar(s) outside the sidebar and the page`);
  if (s.mains !== 1) throw new Error(`${route}: ${s.mains} main landmarks, expected 1`);
  if (s.crashed) throw new Error(`${route}: the page crashed into its error boundary`);
}

const settle = (ms = 300) => new Promise((r) => setTimeout(r, ms));
const focused = (page) => page.evaluate(() => {
  const el = document.activeElement;
  return { tag: el?.tagName, id: el?.id, href: el?.getAttribute('href'), opensMenu: !!el?.hasAttribute('data-shell-open'), text: (el?.getAttribute('aria-label') || el?.textContent || '').trim().slice(0, 60), inDialog: !!el?.closest('[role=dialog]') };
});

// Sign out from the profile menu: the Portal's /login?logout=1 with clics_token gone, and no Supabase logout.
async function assertSignOut(page, who) {
  const supabase = [];
  page.on('request', (r) => { if (/\/auth\/v1\/logout/.test(r.url())) supabase.push(r.url()); });
  // The runner's init script stores clics_token again on every document, so the token is read as the page
  // leaves (pagehide) and carried across in sessionStorage, which survives a same-origin navigation.
  await page.evaluate(() => addEventListener('pagehide', () => sessionStorage.setItem('conv_token_at_exit', String(localStorage.getItem('clics_token')))));
  await page.locator('[data-profile-menu] button[aria-expanded]').click();
  await Promise.all([
    page.waitForURL((u) => u.pathname === '/login' && u.searchParams.get('logout') === '1', { timeout: 10000 }),
    page.locator('[data-profile-menu] [data-sign-out]').click(),
  ]);
  const token = await page.evaluate(() => sessionStorage.getItem('conv_token_at_exit'));
  if (token !== 'null') throw new Error(`${who}: clics_token was still stored when sign out left the page (${token})`);
  if (supabase.length) throw new Error(`${who}: sign out called the Supabase logout: ${supabase[0]}`);
  if (new URL(page.url()).origin !== new URL(DASH_URL).origin) throw new Error(`${who}: sign out left for ${page.url()}, not the Portal on this origin`);
}

export default {
  // Every signed-in route: one sidebar, no top bar, one main; each role sees exactly master's links.
  'dashboard-shell/sidebar': async ({ dashboard }) => {
    shellApi(dashboard);
    // Every route is opened before failing, so one run names every route that broke.
    const broken = [];
    for (const [route, { path, as }] of await routeTable()) {
      const page = await openAs(dashboard, path, { as }).catch((e) => { broken.push(e.message); return null; });
      if (!page) continue;
      await settle(500);
      await assertShell(page, route).catch((e) => broken.push(e.message));
      await page.context().close();
    }
    if (broken.length) throw new Error(broken.join('; '));
    for (const [as, want] of Object.entries(MASTER_LINKS)) {
      const page = await openAs(dashboard, '/home', { as });
      const got = await sidebarLinks(page);
      if (!sameSet(got, want)) throw new Error(`${as} sees ${got.join(' ')}; master shows ${want.join(' ')}`);
      const groups = await page.locator('[data-sidebar] [role=group][aria-labelledby]').count();
      if (!groups) throw new Error(`${as}: the links are not grouped under named headings`);
      await assertTextFloor(page.locator('[data-sidebar] a[href]'));
      await page.context().close();
    }
    for (const path of ['/manual']) {
      const page = await dashboard.open(path, { signedIn: false });
      await settle(800);
      if (await page.locator('[data-sidebar]').count()) throw new Error(`${path} signed out shows the sidebar`);
      await page.context().close();
    }
    // At phone width the links are in the drawer, each at the touch floor.
    const page = await openAs(dashboard, '/home', { as: 'superadmin', phone: true });
    await page.locator(OPEN_MENU).tap();
    await assertControlFloors(page.locator('[role=dialog] [data-sidebar] a[href]'));
  },

  // The profile menu sits at the bottom left, holds theme and sign out; sign out works for every role.
  'dashboard-shell/profile-menu': async ({ dashboard }) => {
    shellApi(dashboard);
    const page = await openAs(dashboard, '/admin/ples', { as: 'admin' });
    const btn = page.locator('[data-profile-menu] button[aria-expanded]');
    const box = await btn.boundingBox();
    const vp = page.viewportSize();
    if (!(box && box.x < vp.width * 0.25 && box.y + box.height > vp.height - 160)) throw new Error(`the profile menu button is not at the bottom left: ${JSON.stringify(box)} in ${vp.width}x${vp.height}`);
    await btn.click();
    const theme = page.locator('[data-profile-menu] button[data-theme-toggle][aria-label]');
    if (!(await theme.count())) throw new Error('the profile menu holds no theme control');
    if (!(await page.locator('[data-profile-menu] button[data-sign-out]').count())) throw new Error('the profile menu holds no sign out');
    await assertTextFloor(page.locator('[data-profile-menu] button'));
    await page.context().close();

    for (const as of ['admin', 'analyst', 'ethics', 'dual']) {
      const p = await openAs(dashboard, as === 'analyst' ? '/analyst' : as === 'ethics' ? '/ethics' : '/home', { as });
      await assertSignOut(p, as);
      await p.context().close();
    }

    const phone = await openAs(dashboard, '/home', { as: 'dual', phone: true });
    await phone.locator(OPEN_MENU).tap();
    await phone.locator('[role=dialog] [data-profile-menu] button[aria-expanded]').tap();
    await assertControlFloors(phone.locator('[role=dialog] [data-profile-menu] button'));
  },

  // Collapse hides the sidebar, an expand button stays, and a reload keeps it collapsed.
  'dashboard-shell/collapse': async ({ dashboard }) => {
    shellApi(dashboard);
    const page = await openAs(dashboard, '/admin/ples', { as: 'admin' });
    const collapse = page.locator('[data-sidebar] button[data-sidebar-toggle][aria-label]');
    await assertTextFloor(collapse);
    await collapse.click();
    await settle();
    if (await page.locator('[data-sidebar]').count()) throw new Error('Collapse left the sidebar on the page');
    const expand = page.locator(EXPAND);
    if (!(await expand.count())) throw new Error('no Expand control after collapsing');
    await page.reload({ waitUntil: 'load' });
    await expand.waitFor({ timeout: 10000 }).catch(() => { throw new Error('after a reload the sidebar is expanded again; the collapsed state was not remembered'); });
    await settle(500);
    if (await page.locator('[data-sidebar]').count()) throw new Error('the sidebar came back after a reload');
    if ((await page.locator('main').count()) !== 1) throw new Error('collapsed: the page lost its one main landmark');
    await assertTextFloor(expand);
    if ((await expand.getAttribute('aria-expanded')) !== 'false') throw new Error('the Expand control does not say the sidebar is collapsed (aria-expanded)');
    await expand.click();
    await page.locator('[data-sidebar]').waitFor({ timeout: 5000 });
    await page.reload({ waitUntil: 'load' });
    await page.locator('[data-sidebar]').waitFor({ timeout: 10000 });
  },

  // At phone width the sidebar is a modal drawer: focus in, Tab trapped, Escape and a backdrop tap close it, and
  // focus returns to the menu button each time.
  'dashboard-shell/phone-drawer': async ({ dashboard }) => {
    shellApi(dashboard);
    const page = await openAs(dashboard, '/admin/ples', { as: 'superadmin', phone: true });
    if (await page.locator('[data-sidebar]').count()) throw new Error('the sidebar is on the page at phone width before the menu is opened');
    const menu = page.locator(OPEN_MENU);
    if (await menu.evaluate((b) => !!b.closest('nav'))) throw new Error('the phone menu button sits in a navigation bar');
    await assertControlFloors(menu);
    await menu.tap();
    const dialog = page.locator('[role=dialog][aria-modal=true]');
    await dialog.locator('[data-sidebar]').waitFor({ timeout: 5000 });
    if (!(await focused(page)).inDialog) throw new Error('opening the drawer did not move focus into it');
    await assertControlFloors(dialog.locator('button[data-sidebar-toggle][aria-label]'));
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press(i % 7 === 6 ? 'Shift+Tab' : 'Tab');
      const f = await focused(page);
      if (!f.inDialog) throw new Error(`Tab left the drawer after ${i + 1} presses, to <${f.tag}> "${f.text}"`);
    }
    await page.keyboard.press('Escape');
    await settle();
    if (await dialog.count()) throw new Error('Escape did not close the drawer');
    if (!(await focused(page)).opensMenu) throw new Error(`after Escape focus is on "${(await focused(page)).text}", not the menu button`);
    await menu.tap();
    await dialog.waitFor();
    const vp = page.viewportSize();
    await page.touchscreen.tap(vp.width - 12, vp.height / 2);
    await settle();
    if (await dialog.count()) throw new Error('a backdrop tap did not close the drawer');
    if (!(await focused(page)).opensMenu) throw new Error(`after a backdrop tap focus is on "${(await focused(page)).text}", not the menu button`);
  },

  // Every signed-in route: the first Tab reaches the skip link, and following it puts focus on the main landmark.
  'dashboard-shell/skip-link': async ({ dashboard }) => {
    shellApi(dashboard);
    for (const [route, { path, as }] of await routeTable()) {
      const page = await openAs(dashboard, path, { as });
      await page.evaluate(() => document.activeElement?.blur());
      await page.keyboard.press('Tab');
      const f = await focused(page);
      if (f.tag !== 'A' || f.href !== '#main' || !f.text) throw new Error(`${route}: the first Tab reaches <${f.tag}> "${f.text}", not the skip link`);
      await assertTextFloor(page.locator('a[href="#main"]'));
      await page.keyboard.press('Enter');
      const g = await focused(page);
      if (g.tag !== 'MAIN' || g.id !== 'main') throw new Error(`${route}: the skip link put focus on <${g.tag}#${g.id}>, not main`);
      await page.context().close();
    }
  },
};

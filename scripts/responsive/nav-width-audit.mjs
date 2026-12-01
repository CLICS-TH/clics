#!/usr/bin/env node
/*
 * The dashboard navigation audit: the sidebar shell (audit-dashboard/components/AppShell.tsx + Sidebar.tsx) at
 * every width, for every persona.
 *
 * WHY IT IS SEPARATE FROM responsive-smoke.mjs. That gate stops at 1280px. The dashboard's navigation used to be a
 * top row that collapsed to a hamburger below a threshold derived from its link count, and its failures (a row
 * wider than the viewport, a wrapped Thai label) showed only on WIDE viewports, so this audit samples up to
 * 3400px. The row is gone (#549): the links live in a left sidebar, a drawer at phone width. The failure classes
 * it guards are the same, and none is loosened:
 *
 *   PAGE overflow  documentElement.scrollWidth > clientWidth: the page scrolls sideways (WCAG 1.4.10). FAILS.
 *   WRAP           a link or button in the sidebar laid out on more than one line ("ออกจาก/ระบบ"). FAILS. Its
 *                  controls are whitespace-nowrap, so a squeeze shows as overflow; this is the backstop for the
 *                  next control added without it. The profile button stacks name, specialty and role chip on
 *                  purpose, so each of its text lines is checked on its own instead.
 *   CUT            the sidebar's own content wider than the sidebar (a label cut off at its edge). FAILS.
 *   UNREACHABLE    a link of the persona's roster missing, or not visible and clickable once scrolled to. FAILS.
 *
 * WHERE IT LOOKS. Every persona at a fixed list of widths, 320 to 3400px, in Thai and in English. Below 768px (and in forced-mobile) the
 * sidebar is a drawer, which the audit opens; at every width it also opens the profile menu, so its rows
 * (theme, view, Return to Physician, Sign out) are measured too. Text is measured after the webfonts load.
 *
 * Needs a BUILT dashboard on DASH_URL (default http://127.0.0.1:3002/audit, the base path included), built the
 * default way: NEXT_PUBLIC_API_URL unset, so its API is the relative /api on its own origin, basePath /audit:
 *     cd audit-dashboard && npm run build && npx next start -p 3002
 *     node scripts/responsive/nav-width-audit.mjs
 * Calls to DASH_URL's origin /api and to http://localhost:3001 are both answered from fixtures
 * (scripts/lib/gate-api.mjs). A build made with NEXT_PUBLIC_API_URL set needs that same value exported here.
 * Every backend call is fulfilled from a fixture, so this needs no credentials and no live data.
 */
import { chromium } from 'playwright';
import { gateApiBases, isGateApiCall } from '../lib/gate-api.mjs';

const DASH = process.env.DASH_URL || 'http://127.0.0.1:3002/audit';
const PATH = process.env.NAV_AUDIT_PATH || '/home';
// Both languages are measured: the Thai labels and the English ones differ in width. NAV_AUDIT_LANG=th or =en
// narrows the run to one.
const ALL_LANGS = ['th', 'en'];
if (process.env.NAV_AUDIT_LANG && !ALL_LANGS.includes(process.env.NAV_AUDIT_LANG)) {
  console.error(`NAV_AUDIT_LANG must be th or en, not "${process.env.NAV_AUDIT_LANG}"`);
  process.exit(2);
}
const LANGS = process.env.NAV_AUDIT_LANG ? [process.env.NAV_AUDIT_LANG] : ALL_LANGS;
const API = gateApiBases({ dashUrl: DASH, apiUrl: process.env.NEXT_PUBLIC_API_URL });
const C = { r: '\x1b[31m', g: '\x1b[32m', y: '\x1b[33m', d: '\x1b[2m', x: '\x1b[0m' };

// Every persona the sidebar draws for, with the links it must reach: master's NavBar.tsx sets (lib/nav.ts groups
// them; audit-dashboard/__tests__/Sidebar.test.tsx pins the same sets).
const AUDITOR = ['/auditor/queue', '/manual'];
const PERSONAS = [
  { key: 'auditor', user: { role: 'auditor' }, links: AUDITOR },
  { key: 'dual-role', user: { role: 'physician', can_audit: true }, links: AUDITOR },
  { key: 'analyst', user: { role: 'analyst' }, links: ['/analyst'] },
  { key: 'ethics', user: { role: 'ethics' }, links: ['/ethics'] },
  { key: 'admin', user: { role: 'admin' }, links: ['/admin/ples', '/admin/invites', '/admin/users', '/admin/flagged', '/admin/privacy', '/admin/integrity', '/admin/identity', '/admin/compensation', '/admin/stats'] },
  { key: 'superadmin', user: { role: 'superadmin' }, links: ['/admin/overview', '/admin/stats', '/admin/icc', '/admin/ples', '/admin/flagged', '/admin/users', '/admin/invites', '/admin/compensation', '/admin/privacy', '/admin/integrity', '/admin/identity', '/admin/governance', '/admin/ai-readiness', '/admin/evaluator-lock', '/admin/settings', '/admin/booth'] },
];

const WIDTHS = [320, 390, 767, 768, 1024, 1279, 1280, 1536, 1600, 1920, 2240, 2560, 3100, 3400];

async function measure(browser, persona, width, lang) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  // The widest identity the shell shows: a long Thai name, a specialty and a position.
  const u = { id: 'a1', email: 'a@b.c', ...persona.user, council_id: 'c1',
    full_name_th: 'ผู้ดูแลระบบทดสอบ', full_name_en: 'Test Admin', specialty_name_th: 'อายุรศาสตร์', position: 'fellowship' };
  await ctx.route('**/*', (r) => {
    const url = r.request().url();
    if (isGateApiCall(url, API)) {
      return r.fulfill({ status: 200, contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ user: u }) });
    }
    return r.continue();
  });
  await ctx.addInitScript(([user, lang]) => {
    try {
      localStorage.setItem('clics_token', 'nav-audit');
      localStorage.setItem('clics_user', JSON.stringify(user));
      localStorage.setItem('clics_lang', lang);
    } catch { /* storage unavailable */ }
  }, [u, lang]);
  const page = await ctx.newPage();
  try {
    await page.goto(DASH + PATH, { waitUntil: 'networkidle', timeout: 45000 });
    // Thai renders at a different width once the webfont lands; measuring before it does measures the fallback.
    await page.evaluate(() => document.fonts.ready);
    const drawer = width < 768;
    if (drawer) await page.locator('[data-shell-open]').click({ timeout: 15000 });
    const root = drawer ? '[role=dialog] [data-sidebar]' : '[data-sidebar]';
    await page.locator(root).waitFor({ timeout: 15000 });
    await page.locator(`${root} [data-profile-menu] button[aria-expanded]`).click();
    await page.locator(`${root} [data-profile-menu] > [id]`).waitFor();

    const m = await page.evaluate((root) => {
      const nav = document.querySelector(root);
      // Line boxes of an element's text: rects that overlap vertically are one line, so a Thai label beside its
      // smaller English gloss is not miscounted as a wrap.
      const lines = (el) => {
        const rects = [];
        const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let t = w.nextNode(); t; t = w.nextNode()) {
          if (!t.textContent.trim()) continue;
          const r = document.createRange(); r.selectNodeContents(t);
          for (const b of r.getClientRects()) if (b.width > 1 && b.height > 1) rects.push(b);
        }
        rects.sort((a, b) => a.top - b.top);
        let n = 0, bottom = -Infinity;
        for (const b of rects) { if ((b.top + b.bottom) / 2 > bottom) { n++; bottom = b.bottom; } else bottom = Math.max(bottom, b.bottom); }
        return n;
      };
      const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
      const label = (el) => el.textContent.trim().replace(/\s+/g, ' ').slice(0, 28);
      const wrapped = [];
      for (const el of [...nav.querySelectorAll('a, button')].filter(shown)) {
        if (el.matches('[data-profile-menu] > button[aria-expanded]')) {
          for (const line of el.querySelectorAll('span.block, span.inline-block')) if (lines(line) > 1) wrapped.push(label(line));
        } else if (lines(el) > 1) wrapped.push(label(el));
      }
      const cut = [nav, ...nav.querySelectorAll('div')].filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'visible')
        .map((el) => `${el.className.split(' ')[0] || el.tagName}+${el.scrollWidth - el.clientWidth}`);
      // A nowrap control squeezed past its box or past the sidebar's edge (the profile menu floats, so its rows
      // are not caught by a scroll container above).
      const edge = nav.getBoundingClientRect().right;
      for (const el of [...nav.querySelectorAll('a, button')].filter(shown)) {
        const over = Math.max(el.scrollWidth - el.clientWidth, el.getBoundingClientRect().right - edge);
        if (over > 1) cut.push(`${label(el)}+${Math.round(over)}`);
      }
      return {
        page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        wrapped,
        cut,
        hrefs: [...nav.querySelectorAll('a[href]')].map((a) => new URL(a.href).pathname.replace(/^\/audit/, '')),
      };
    }, root);

    // The open profile menu sits over the lowest links by design; close it (Escape) before testing reach.
    await page.keyboard.press('Escape');
    await page.locator(`${root} [data-profile-menu] > [id]`).waitFor({ state: 'detached' });
    // Every link of the roster: present, and once scrolled into view, visible and the element a click lands on.
    const unreachable = [];
    for (const href of persona.links) {
      const a = page.locator(`${root} a[href$="${href}"]`).first();
      if (!(await a.count())) { unreachable.push(href); continue; }
      await a.scrollIntoViewIfNeeded();
      const ok = await a.evaluate((el) => {
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1 || r.top < 0 || r.left < 0 || r.bottom > innerHeight || r.right > innerWidth) return false;
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !!hit && el.contains(hit);
      });
      if (!ok) unreachable.push(href);
    }
    const extra = m.hrefs.filter((h) => h !== '/home' && !persona.links.includes(h));
    return { ...m, unreachable: [...unreachable, ...extra.map((h) => `extra ${h}`)], drawer };
  } finally {
    await ctx.close();
  }
}

const browser = await chromium.launch();
let failures = 0;
let renders = 0;
for (const lang of LANGS) for (const p of PERSONAS) {
  const cells = [];
  for (const w of WIDTHS) {
    const m = await measure(browser, p, w, lang);
    renders++;
    const bad = m.page > 0 || m.wrapped.length || m.cut.length || m.unreachable.length;
    if (bad) failures++;
    cells.push(m.page > 0 ? `${C.r}${w}:PAGE+${m.page}${C.x}`
      : m.wrapped.length ? `${C.r}${w}:WRAP(${m.wrapped.join(' | ')})${C.x}`
      : m.cut.length ? `${C.r}${w}:CUT(${m.cut.join(' ')})${C.x}`
      : m.unreachable.length ? `${C.r}${w}:UNREACHABLE(${m.unreachable.join(' ')})${C.x}`
      : `${w}:${m.drawer ? '≡' : '▌'}`);
  }
  console.log(`${lang} ${p.key.padEnd(11)}${String(p.links.length).padStart(2)} links  ` + cells.join(' '));
}
console.log(failures
  ? `\n${C.r}✗ ${failures} failure(s): a page overflow, a wrapped sidebar control, a label cut at the sidebar's edge, or a link not reachable.${C.x}\n`
  : `\n${C.g}✓${C.x} no page overflow, no wrapped or cut sidebar control, every link reachable: ${LANGS.join(' + ')}, ${PERSONAS.length} personas,`
    + ` ${renders} renders (${WIDTHS[0]}–${WIDTHS[WIDTHS.length - 1]}px), profile menu open in each`
    + `\n  ${C.d}≡ drawer (phone width)  ▌ sidebar beside the page${C.x}\n`);
await browser.close();
process.exit(failures ? 1 : 0);

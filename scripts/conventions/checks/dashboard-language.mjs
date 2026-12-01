// audit-dashboard language (every dashboard route). Rows: docs/convention-checklist.md, ids dashboard-language/*.
// The interface is audit-dashboard/lib/i18n (the store on <html lang>, the dictionary) and the switch in the
// profile menu (components/Toggles.tsx LanguageToggle). The walk uses dashboard-shell's route table, so a route
// on disk that the table lacks fails here too.
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { PENDING } from '../lib/checklist.mjs';
import { routeTable, openAs, shellApi, SIGNED_OUT } from './dashboard-shell.mjs';

// ---------------------------------------------------------------------------------------------------------
// #551 SWITCH. false while the page workers convert the remaining routes: the three rows stay `pending #551`
// in docs/convention-checklist.md and the runner skips them. Set to true in the same change that marks those
// rows `active`; the runner refuses one without the other.
const READY = false;
// ---------------------------------------------------------------------------------------------------------

// What counts as Thai script is the dashboard's own rule (audit-dashboard/lib/i18n/thai.ts), read from its
// source so the scan, the jest guard and lib/server-message.ts cannot drift apart.
const THAI_RANGE = (() => {
  const src = readFileSync(new URL('../../../audit-dashboard/lib/i18n/thai.ts', import.meta.url), 'utf8');
  const m = /export const THAI_RANGE = '([^']+)';/.exec(src);
  if (!m) throw new Error('audit-dashboard/lib/i18n/thai.ts exports no one-line THAI_RANGE string');
  return m[1].replace(/\\\\/g, '\\');
})();
const THAI = new RegExp(`[${THAI_RANGE}]`);

const LANG_KEY = 'clics_lang';
const LEGACY_KEY = 'clics_manual_lang';
const SHELL = '[data-sidebar], button[data-shell-expand]';
const settle = (ms = 500) => new Promise((r) => setTimeout(r, ms));

// How each signed-out page is opened for the walk. `/` only redirects to /login. /login without a session
// leaves for the Portal at once, so it is read in the state that stays: a stored token the API does not accept
// (the stub answers /auth/me with {}), which draws the page's sign-in error. /manual is public as well.
const SIGNED_OUT_VIEW = Object.freeze({
  '/': null,
  '/login': { path: '/login', signedIn: true },
  '/forgot': { path: '/forgot', signedIn: false },
  '/reset': { path: '/reset', signedIn: false },
});
const PUBLIC_EXTRA = Object.freeze([{ route: '/manual (signed out)', path: '/manual', signedIn: false }]);

// Every page of the walk: the signed-in table, then the signed-out pages. A signed-out route with no entry in
// SIGNED_OUT_VIEW fails the run.
async function pages() {
  const signedIn = (await routeTable()).map(([route, { path, as }]) => ({ route, path, as, signedIn: true, shell: true }));
  const unknown = SIGNED_OUT.filter((r) => !(r in SIGNED_OUT_VIEW));
  if (unknown.length) throw new Error(`signed-out route(s) with no view in checks/dashboard-language.mjs: ${unknown.join(', ')}`);
  const signedOut = SIGNED_OUT.filter((r) => SIGNED_OUT_VIEW[r]).map((route) => ({ route, ...SIGNED_OUT_VIEW[route], shell: false }));
  return [...signedIn, ...signedOut, ...PUBLIC_EXTRA.map((p) => ({ ...p, shell: false }))];
}

// Runs in the page before any of its scripts, on every document of the context: the stored language (null
// leaves storage alone), then a recorder that reads the page before each frame is painted and keeps every
// piece of visible Thai outside [data-content]. A hidden page (data-lang-pending) has no visible text.
function initScript({ lang, key, record, range }) {
  try { if (lang) localStorage.setItem(key, lang); } catch { /* storage off: the page stays Thai */ }
  if (!record) return;
  const THAI = new RegExp(`[${range}]`);
  const rec = (window.__langRec = { frames: 0, thai: [], stop: false });
  const seen = new Set();
  const shown = (el) => el.checkVisibility({ checkVisibilityCSS: true, visibilityProperty: true });
  const tick = () => {
    if (rec.stop) return;
    if (document.body) {
      rec.frames++;
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        const s = n.nodeValue;
        if (!THAI.test(s) || seen.has(s)) continue;
        const el = n.parentElement;
        if (!el || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName) || el.closest('[data-content]') || !shown(el)) continue;
        seen.add(s);
        rec.thai.push(`frame ${rec.frames}: ${s.trim().slice(0, 60)}`);
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// Runs in the page: what a reader of the other language would meet. mode 'en' reports any Thai-script character;
// mode 'th' reports a stacked pair (`<Thai> / <Latin word>` or `<Latin word> / <Thai>`). It reads visible text
// nodes and the aria-label, title, placeholder and alt of visible elements, and skips stored content: anything
// inside an element carrying data-content.
function scanPage(mode, range) {
  const THAI = new RegExp(`[${range}]`);
  const PAIR = [new RegExp(`[${range}][^/]* / [^/${range}]*[A-Za-z]{3,}`), new RegExp(`[A-Za-z]{3,}[^/${range}]* / [^/]*[${range}]`)];
  const bad = mode === 'en' ? (s) => THAI.test(s) : (s) => PAIR.some((re) => re.test(s));
  const shown = (el) => el.checkVisibility({ checkVisibilityCSS: true, visibilityProperty: true });
  const skip = (el) => !el || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName) || !!el.closest('[data-content]') || !shown(el);
  const out = new Set();
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const s = n.nodeValue.trim();
    if (s && bad(s) && !skip(n.parentElement)) out.add(s.replace(/\s+/g, ' ').slice(0, 80));
  }
  for (const attr of ['aria-label', 'title', 'placeholder', 'alt']) {
    for (const el of document.querySelectorAll(`[${attr}]`)) {
      const s = (el.getAttribute(attr) || '').trim();
      if (s && bad(s) && !skip(el)) out.add(`[${attr}] ${s.replace(/\s+/g, ' ').slice(0, 80)}`);
    }
  }
  return [...out];
}

// The scanner proves itself on the page it is about to read, so a scan that sees nothing cannot pass: an
// unmarked probe must be reported, as text and as an attribute, and the same probe inside data-content must not.
async function scanProven(page, mode, route) {
  const probe = mode === 'en' ? 'ทดสอบภาษา' : 'ทดสอบ / Probe';
  const seen = await page.evaluate(([fn, mode, probe, range]) => {
    // eslint-disable-next-line no-new-func
    const scan = new Function(`return (${fn})`)();
    const holder = document.createElement('div');
    holder.innerHTML = `<span>${probe} plain</span><span data-content>${probe} stored</span><i aria-label="${probe} attr">x</i><b data-content aria-label="${probe} stored-attr">x</b>`;
    document.body.appendChild(holder);
    const found = scan(mode, range);
    holder.remove();
    return { found, clean: scan(mode, range) };
  }, [scanPage.toString(), mode, probe, THAI_RANGE]);
  const has = (s) => seen.found.some((f) => f.includes(s));
  if (!has(`${probe} plain`) || !has(`${probe} attr`)) throw new Error(`${route}: the scanner missed an unmarked ${mode === 'en' ? 'Thai' : 'stacked'} probe (fail-closed self-test)`);
  if (has('stored')) throw new Error(`${route}: the scanner reported a probe inside [data-content] (fail-closed self-test)`);
  return seen.clean;
}

// One page of the walk, in `lang` (null: nothing stored), settled. `record` installs the frame recorder.
async function openPage(dashboard, p, { lang = null, record = false } = {}) {
  const page = p.shell
    ? await openAs(dashboard, p.path, { as: p.as })
    : await dashboard.open(p.path, { signedIn: p.signedIn });
  if (lang || record) {
    await page.context().addInitScript(initScript, { lang, key: LANG_KEY, record, range: THAI_RANGE });
    await page.reload({ waitUntil: 'load' });
    if (p.shell) await page.locator(SHELL).first().waitFor({ timeout: 10000 });
  }
  return page;
}

const htmlLang = (page) => page.evaluate(() => document.documentElement.getAttribute('lang'));
const stored = (page, key) => page.evaluate((k) => localStorage.getItem(k), key);
const HYDRATION = /hydrat|Minified React error #(418|423|425)|react\.dev\/errors\/(418|423|425)/i;

function watchConsole(page) {
  const hits = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && HYDRATION.test(m.text())) hits.push(m.text().slice(0, 160)); });
  page.on('pageerror', (e) => { if (HYDRATION.test(String(e))) hits.push(String(e).slice(0, 160)); });
  return hits;
}

// Shell wording a check can tell the language by, without naming it: the sidebar's links and the sign-out row.
const shellHasThai = async (page) => THAI.test(await page.evaluate(() =>
  [...document.querySelectorAll('[data-sidebar] a[href], [data-sidebar] [role=group] p')].map((e) => e.textContent).join(' ')));

const fmt = (offenders) => offenders.map(([route, texts]) => `${route} (${texts.length}): ${texts.slice(0, 4).map((t) => `"${t}"`).join(', ')}${texts.length > 4 ? ', …' : ''}`).join('; ');

export const checks = {
  // Every page, both ways: read in English it holds no Thai outside stored content; read in Thai no label is
  // a stacked pair. Every page is opened before failing, so one run names every offender.
  'dashboard-language/one-language': async ({ dashboard }) => {
    shellApi(dashboard);
    const offenders = [];
    for (const p of await pages()) {
      for (const [mode, lang] of [['en', 'en'], ['th', null]]) {
        let found;
        try {
          const page = await openPage(dashboard, p, { lang });
          await settle();
          found = await scanProven(page, mode, p.route);
          await page.context().close();
        } catch (e) { found = [`could not be read: ${e.message.split('\n')[0]}`]; }
        if (found.length) offenders.push([`${p.route} [${mode === 'en' ? 'English shows Thai' : 'Thai shows a stacked pair'}]`, found]);
      }
    }
    if (offenders.length) throw new Error(`${offenders.length} page view(s) show two languages: ${fmt(offenders)}`);
  },

  // One stored choice, shared with the Portal: clics_lang.
  'dashboard-language/shared-choice': async ({ dashboard }) => {
    shellApi(dashboard);
    // Both apps name the same key in their own source.
    const root = new URL('../../../', import.meta.url);
    const portalSrc = await readFile(new URL('physician-ui/public/js/lang.js', root), 'utf8');
    const dashSrc = await readFile(new URL('audit-dashboard/lib/i18n/lang.ts', root), 'utf8');
    if (!/LANG_KEY = 'clics_lang'/.test(portalSrc)) throw new Error('the Portal (physician-ui/public/js/lang.js) does not store its language under clics_lang');
    if (!/LANG_KEY = 'clics_lang'/.test(dashSrc)) throw new Error('the dashboard (lib/i18n/lang.ts) does not store its language under clics_lang');

    const home = { path: '/home', as: 'admin', shell: true };
    // Nothing stored: Thai.
    const page = await openPage(dashboard, home);
    if ((await stored(page, LANG_KEY)) !== null) throw new Error(`a first visit already has ${LANG_KEY} stored`);
    if ((await htmlLang(page)) !== 'th' || !(await shellHasThai(page))) throw new Error('with nothing stored the dashboard does not open in Thai');

    // Stored as the Portal stores it: English. Set once, not on every document, so the switch below is real.
    await page.evaluate((k) => localStorage.setItem(k, 'en'), LANG_KEY);
    await page.reload({ waitUntil: 'load' });
    await page.locator(SHELL).first().waitFor({ timeout: 10000 });
    await settle();
    if ((await htmlLang(page)) !== 'en' || (await shellHasThai(page))) throw new Error(`${LANG_KEY}=en stored, but the dashboard did not open in English`);

    // Switch to Thai in the profile menu: stored, no URL change, and it survives a reload.
    const url = page.url();
    await page.locator('[data-profile-menu] button[aria-expanded]').click();
    const sw = page.locator('[data-profile-menu] button[data-lang-switch]');
    if ((await sw.count()) !== 1) throw new Error('the profile menu holds no language switch');
    const name = await sw.getAttribute('aria-label');
    if (!name || THAI.test(name)) throw new Error(`in English the switch's accessible name is "${name}"`);
    const box = await sw.boundingBox();
    if (!box || box.height < 44) throw new Error(`the language switch is ${box?.height}px tall, under the 44px target`);
    await sw.click();
    await page.waitForFunction(() => document.documentElement.getAttribute('lang') === 'th', null, { timeout: 5000 })
      .catch(() => { throw new Error('the switch did not change the page to Thai'); });
    await settle(300);
    if ((await stored(page, LANG_KEY)) !== 'th') throw new Error(`after switching to Thai ${LANG_KEY} holds ${await stored(page, LANG_KEY)}`);
    if (page.url() !== url) throw new Error(`switching the language changed the URL: ${url} -> ${page.url()}`);
    if (!(await shellHasThai(page))) throw new Error('after the switch the sidebar is not in Thai');
    await page.reload({ waitUntil: 'load' });
    await page.locator(SHELL).first().waitFor({ timeout: 10000 });
    await settle();
    if ((await htmlLang(page)) !== 'th' || !(await shellHasThai(page))) throw new Error('the switch to Thai did not survive a reload');

    // Only the manual-era key stored: carried over to clics_lang, once.
    await page.evaluate(([k, old]) => { localStorage.removeItem(k); localStorage.setItem(old, 'en'); }, [LANG_KEY, LEGACY_KEY]);
    await page.reload({ waitUntil: 'load' });
    await page.locator(SHELL).first().waitFor({ timeout: 10000 });
    await settle();
    if ((await stored(page, LANG_KEY)) !== 'en') throw new Error(`${LEGACY_KEY}=en alone was not carried over to ${LANG_KEY}`);
    if ((await htmlLang(page)) !== 'en' || (await shellHasThai(page))) throw new Error(`${LEGACY_KEY}=en alone did not open the dashboard in English`);
    // Once: the new key now decides, whatever the old one says.
    await page.evaluate(([k, old]) => { localStorage.setItem(k, 'th'); localStorage.setItem(old, 'en'); }, [LANG_KEY, LEGACY_KEY]);
    await page.reload({ waitUntil: 'load' });
    await page.locator(SHELL).first().waitFor({ timeout: 10000 });
    if ((await htmlLang(page)) !== 'th') throw new Error(`${LEGACY_KEY} overrode a stored ${LANG_KEY}`);
  },

  // <html lang> is the chosen language on load and after a switch; an English reader's page hydrates with no
  // warning and never shows Thai on the way, on every page; a Thai reader's hydrates clean too.
  'dashboard-language/html-lang': async ({ dashboard }) => {
    shellApi(dashboard);
    const all = await pages();
    const broken = [];
    for (const p of all) {
      try {
        // English on load: recorded from the first frame to load + 1 s.
        const page = await openPage(dashboard, p);
        const hits = watchConsole(page);
        await page.context().addInitScript(initScript, { lang: 'en', key: LANG_KEY, record: true, range: THAI_RANGE });
        await page.reload({ waitUntil: 'load' });
        await settle(1000);
        const s = await page.evaluate(() => {
          const rec = window.__langRec;
          rec.stop = true;
          return { lang: document.documentElement.getAttribute('lang'), frames: rec.frames, thai: rec.thai, pending: document.documentElement.hasAttribute('data-lang-pending'), bodyShown: getComputedStyle(document.body).visibility !== 'hidden' };
        });
        if (s.lang !== 'en') broken.push(`${p.route}: stored English, <html lang="${s.lang}">`);
        if (s.frames < 5) broken.push(`${p.route}: the frame recorder saw ${s.frames} frame(s); it cannot vouch for the load`);
        if (s.pending || !s.bodyShown) broken.push(`${p.route}: the page is still hidden 1 s after load (data-lang-pending)`);
        if (s.thai.length) broken.push(`${p.route}: Thai was on screen while loading in English (${s.thai.length}): ${s.thai.slice(0, 3).map((t) => `"${t}"`).join(', ')}`);
        if (hits.length) broken.push(`${p.route}: hydration warning in English: ${hits[0]}`);
        await page.context().close();
      } catch (e) { broken.push(`${p.route}: ${e.message.split('\n')[0]}`); }
    }

    // Thai on load, and a switch each way, on a signed-in page and a signed-out one.
    for (const p of [all.find((x) => x.route === '/home'), all.find((x) => x.route === '/manual (signed out)')]) {
      const page = await openPage(dashboard, p);
      const hits = watchConsole(page);
      await page.reload({ waitUntil: 'load' });
      await settle(800);
      if ((await htmlLang(page)) !== 'th') broken.push(`${p.route}: nothing stored, <html lang="${await htmlLang(page)}">`);
      if (hits.length) broken.push(`${p.route}: hydration warning in Thai: ${hits[0]}`);
      if (p.shell) await page.locator('[data-profile-menu] button[aria-expanded]').click();
      // The signed-in page switches in the profile menu, the manual with its own language buttons: one store.
      const toEn = p.shell ? '[data-profile-menu] button[data-lang-switch]' : 'button[data-set-lang="en"]';
      const toTh = p.shell ? '[data-profile-menu] button[data-lang-switch]' : 'button[data-set-lang="th"]';
      await page.locator(toEn).click();
      await settle(300);
      if ((await htmlLang(page)) !== 'en') broken.push(`${p.route}: after switching to English, <html lang="${await htmlLang(page)}">`);
      await page.locator(toTh).click();
      await settle(300);
      if ((await htmlLang(page)) !== 'th') broken.push(`${p.route}: after switching back to Thai, <html lang="${await htmlLang(page)}">`);
      await page.context().close();
    }
    if (broken.length) throw new Error(`${broken.length} finding(s): ${broken.join('; ')}`);
  },
};

export default READY ? checks : Object.fromEntries(Object.keys(checks).map((id) => [id, PENDING]));

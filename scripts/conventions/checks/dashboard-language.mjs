// audit-dashboard language (every dashboard route). Rows: docs/convention-checklist.md, ids dashboard-language/*.
// The interface is audit-dashboard/lib/i18n (the store on <html lang>, the dictionary) and the switch in the
// profile menu (components/Toggles.tsx LanguageToggle). The walk uses dashboard-shell's route table, so a route
// on disk that the table lacks fails here too. It reads each page with no data and with the populated bodies
// of fixtures/dashboard.mjs, whose stored values are Thai.
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { FLOORS } from '../lib/floors.mjs';
import { routeTable, openAs, shellApi, SHAPES, SIGNED_OUT } from './dashboard-shell.mjs';
import { FIXTURES, FIXTURE_HEADERS, SCORED_FIXTURES } from '../fixtures/dashboard.mjs';

// What counts as Thai script is the dashboard's own rule (audit-dashboard/lib/i18n/thai.ts), read from its
// source so the scan, the jest guard and lib/server-message.ts cannot drift apart. Read on first use.
let range = null;
export function thaiRange() {
  if (range) return range;
  const src = readFileSync(new URL('../../../audit-dashboard/lib/i18n/thai.ts', import.meta.url), 'utf8');
  const m = /export const THAI_RANGE = '([^']+)';/.exec(src);
  if (!m) throw new Error('audit-dashboard/lib/i18n/thai.ts exports no one-line THAI_RANGE string');
  return (range = m[1].replace(/\\\\/g, '\\'));
}
const hasThai = (s) => new RegExp(`[${thaiRange()}]`).test(s);

// The sentences the server writes into the fixture bodies (serverWritten, below).
const SERVER_WRITTEN = serverWritten([FIXTURES, SCORED_FIXTURES]);
const LANG_KEY = 'clics_lang';
const LEGACY_KEY = 'clics_manual_lang';
const SHELL = '[data-sidebar], button[data-shell-expand]';
const settle = (ms = 500) => new Promise((r) => setTimeout(r, ms));

// How each signed-out page is opened for the walk. `/` only redirects to /login. /login without a session
// leaves for the Portal at once, so it is read in the state that stays: a stored token the API does not accept
// (the stub answers /auth/me with {}), which draws the page's sign-in error. /manual is public as well.
const SCORED_ROUTES = Object.freeze(['/auditor/ples/[id]', '/auditor/booth/[id]']);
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
  // The two scoring pages once the score is in: the comparison, the peer average and the discussion.
  const scored = signedIn.filter((p) => SCORED_ROUTES.includes(p.route)).map((p) => ({ ...p, route: `${p.route} (scored)`, data: 'scored' }));
  if (scored.length !== SCORED_ROUTES.length) throw new Error(`a scored route is missing from the route table: ${SCORED_ROUTES.join(', ')}`);
  return [...signedIn, ...scored, ...signedOut, ...PUBLIC_EXTRA.map((p) => ({ ...p, shell: false }))];
}

// The stub for the walk. `state.data` picks the bodies: 'empty' is the shell walk's (a page with no rows),
// 'rows' the populated fixtures, 'scored' those with the two scoring pages after their score.
function walkApi(dashboard, state) {
  dashboard.setApi((req, res, path) => {
    const rows = state.data !== 'empty';
    const body = state.data === 'scored' && path in SCORED_FIXTURES ? SCORED_FIXTURES[path]
      : rows && path in FIXTURES ? FIXTURES[path]
      : path in SHAPES ? SHAPES[path] : {};
    res.writeHead(200, { 'content-type': 'application/json', ...(rows ? FIXTURE_HEADERS[path] : null) });
    res.end(JSON.stringify(body));
  });
}

// `work` over every item, `size` at a time.
// A page that still polls has a request in flight when its view closes; the harness's route handler would then
// throw outside any check and end the whole run. Dropping the routes first lets that request fail quietly.
async function closeView(page) {
  await page.context().unrouteAll({ behavior: 'ignoreErrors' });
  await page.context().close();
}

async function pool(items, work, size = 6) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(size, queue.length) }, async () => {
    for (let item = queue.shift(); item; item = queue.shift()) await work(item);
  }));
}

// Resolves once the page has had no API request in flight for `idle` ms: its data is in and drawn. A request
// cut off by a reload reports nothing, so a navigation starts the count again.
function watchRequests(page) {
  const open = new Set();
  let last = Date.now();
  const done = (r) => { open.delete(r); last = Date.now(); };
  page.on('request', (r) => { if (/^(fetch|xhr)$/.test(r.resourceType())) { open.add(r); last = Date.now(); } });
  page.on('requestfinished', done);
  page.on('requestfailed', done);
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) { open.clear(); last = Date.now(); } });
  return async (idle = 250, timeout = 8000) => {
    for (const t0 = Date.now(); (open.size > 0 || Date.now() - last < idle) && Date.now() - t0 < timeout;) await settle(40);
  };
}

// Runs in the page at 320px: what a longer label breaks. The document must not scroll sideways, no button's
// or sidebar link's label may take two lines, and no text may be under the micro floor. A label is the one
// run of text a boxed control holds: a row that lists several values, a link drawn as plain text and stored
// content (data-content) may wrap like the text they are. `within` limits the label rule to one part of the page.
function layoutPage({ floors, within = 'body' }) {
  const shown = (el) => el.checkVisibility({ checkVisibilityCSS: true, visibilityProperty: true });
  const name = (el) => `<${el.tagName.toLowerCase()}> "${(el.textContent || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`;
  const out = [];
  const vw = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > vw + 1) {
    // The widest things that are not inside their own scroll box.
    const scrolls = (el) => { for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) { if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(a).overflowX)) return true; } return false; };
    const wide = [...document.body.querySelectorAll('*')].filter((el) => shown(el) && el.getBoundingClientRect().right > vw + 1 && !scrolls(el)).slice(0, 3).map(name);
    out.push(`the page scrolls sideways (${document.documentElement.scrollWidth}px in ${vw}px): ${wide.join(', ')}`);
  }
  const lines = (node) => {
    const r = document.createRange();
    r.selectNodeContents(node);
    return new Set([...r.getClientRects()].filter((b) => b.width > 1).map((b) => Math.round(b.top / 4))).size;
  };
  const boxed = (el) => { const c = getComputedStyle(el); return parseFloat(c.borderTopWidth) > 0 || !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(c.backgroundColor); };
  for (const el of document.querySelector(within)?.querySelectorAll('button, [role=button], a[data-slot=button], [data-sidebar] a[href]') ?? []) {
    if (!shown(el)) continue;
    const runs = [];
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) if (n.nodeValue.trim() && shown(n.parentElement)) runs.push(n);
    if (runs.length !== 1 || runs[0].parentElement.closest('[data-content]')) continue;
    if (!el.matches('[data-sidebar] a[href]') && !boxed(el)) continue;
    if (lines(runs[0]) > 1) out.push(`label wraps to ${lines(runs[0])} lines: ${name(el)}`);
  }
  const small = new Set();
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const el = n.parentElement;
    if (!n.nodeValue.trim() || !el || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|OPTION)$/.test(el.tagName) || !shown(el)) continue;
    const size = parseFloat(getComputedStyle(el).fontSize);
    if (size < floors.micro) small.add(`text under ${floors.micro}px (${size}px): "${n.nodeValue.trim().slice(0, 30)}"`);
  }
  return [...out, ...small];
}

// The language controls at 320px, each a 44px target: the profile menu's switch (in the drawer) and the
// manual's own pair. With the drawer open its links are measured for wrapping too. Returns what fails.
async function switchTargets(page, p, floors) {
  const out = [];
  const sel = p.shell ? '[role=dialog] [data-profile-menu] button[data-lang-switch]' : 'button[data-set-lang]';
  if (p.shell) {
    await page.locator('button[data-shell-open]').click();
    await page.locator('[role=dialog] [data-profile-menu] button[aria-expanded]').click();
    await page.locator(sel).waitFor({ timeout: 5000 });
    out.push(...(await page.evaluate(layoutPage, { floors, within: '[role=dialog]' })).filter((f) => /wraps/.test(f)).map((f) => `sidebar open: ${f}`));
  }
  const boxes = await page.locator(sel).evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
  if (p.shell && boxes.length !== 1) out.push(`${boxes.length} language switches in the open profile menu`);
  for (const [w, h] of boxes) if (w < floors.touch || h < floors.touch) out.push(`language control is ${w}x${h}px, under the ${floors.touch}px target`);
  return out;
}


// Runs in the page before any of its scripts, on every document of the context: the stored language (null
// leaves storage alone), then a recorder that reads the page before each frame is painted and keeps every
// piece of visible Thai outside [data-content]. A hidden page (data-lang-pending) has no visible text.
function initScript({ lang, key, record, range }) {
  try { if (lang) localStorage.setItem(key, lang); } catch { /* storage off: the page stays Thai */ }
  if (!record) return;
  const THAI = new RegExp(`[${range}]`);
  const rec = (window.__langRec = { frames: 0, thai: [], titles: [], stop: false });
  const seen = new Set();
  const shown = (el) => el.checkVisibility({ checkVisibilityCSS: true, visibilityProperty: true });
  // Every title the tab has had, from the first one the parser saw: read on each change to the document, so a
  // title that is right only once scripts have run is recorded as it was before.
  const title = () => { const t = document.title; if (t && rec.titles[rec.titles.length - 1] !== t) rec.titles.push(t); };
  new MutationObserver(title).observe(document, { childList: true, subtree: true, characterData: true });
  const tick = () => {
    if (rec.stop) return;
    title();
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

// The tab title and the page description of a reader of `lang`. `titles` is every title the tab has had since
// the document began, `descriptions` the content of each meta[name=description] once the page has settled. An
// English reader's title is never Thai, not even before scripts run; a Thai reader's is Thai; and the page
// has exactly one description, in that language. Returns what fails.
export function metaFindings(lang, { titles, descriptions }) {
  const out = [];
  const wrong = (s) => (lang === 'en' ? hasThai(s) : !hasThai(s));
  if (!titles.length) out.push('the tab has no title');
  const bad = titles.filter(wrong);
  if (bad.length) out.push(`the tab title was "${bad[0]}" while loading in ${lang === 'en' ? 'English' : 'Thai'} (titles in order: ${titles.map((t) => `"${t}"`).join(' -> ')})`);
  if (descriptions.length !== 1) out.push(`${descriptions.length} meta[name=description] tags, not one: ${descriptions.map((d) => `"${d}"`).join(', ')}`);
  else if (wrong(descriptions[0])) out.push(`the description is not in ${lang === 'en' ? 'English' : 'Thai'}: "${descriptions[0]}"`);
  return out;
}
const readDescriptions = () => [...document.querySelectorAll('meta[name="description"]')].map((m) => m.getAttribute('content') || '');

// Text the server writes, as the fixtures carry it: every `warning`, `error`, `why`, `interpretation` and
// `inter_auditor_note` string of a body, and an embedding probe's `reason`. It is interface text.
export function serverWritten(body, out = new Set(), key = '') {
  if (Array.isArray(body)) for (const v of body) serverWritten(v, out, key);
  else if (body && typeof body === 'object') {
    for (const [k, v] of Object.entries(body)) {
      if (typeof v === 'string' && v.trim().length >= 12 && (/^(warning|error|why|interpretation|inter_auditor_note)$/.test(k) || (k === 'reason' && key === 'embedding'))) out.add(v.trim());
      else serverWritten(v, out, k);
    }
  }
  return [...out];
}

// Runs in the page: the content marker (data-content) on text the server wrote. The marker is what the scans
// below skip, so it belongs on stored content only (a name, a note someone typed). Reports each marked element
// that holds one of `sentences`, or a part of one long enough to be its wording.
export function markedServerText(sentences) {
  const out = new Set();
  for (const el of document.querySelectorAll('[data-content]')) {
    const text = (el.textContent || '').trim().replace(/\s+/g, ' ');
    if (!text) continue;
    for (const s of sentences) {
      const flat = s.replace(/\s+/g, ' ');
      if (text.includes(flat) || (text.length >= 12 && flat.includes(text))) out.add(text.slice(0, 80));
    }
  }
  return [...out];
}

// Runs in the page: what a reader of the other language would meet. mode 'en' reports any Thai-script character;
// mode 'th' reports a stacked pair: both languages of one label drawn together. It reads visible text nodes, the
// aria-label, title, placeholder and alt of visible elements, the value of visible text fields, and every option
// of a visible select (a closed select draws no box for its options, so an option is as visible as its select).
// Stored content is skipped: anything inside an element carrying data-content. On a form field the marker covers
// the field's value only, so its label and placeholder are still read.
//
// A stacked pair has three shapes, each one the dashboard drew before it had one language at a time:
//   - one string, `<Thai> / <Latin word>` or the reverse;
//   - text nodes of one element, one in Thai and the next in Latin words alone (or the reverse), with only
//     a "/" or "·" node between them: what React draws for `{a.th} · {a.en}`;
//   - a Thai text node followed at once by a child element that holds Latin words alone: `{th}<span>{en}</span>`,
//     the old BiLabel and the old DomainScorer note.
// The Thai side is any text that holds Thai script, Latin terms and all ("หลักฐานใน transcript ของ PLE นี้").
// A single string around " · " is not read as a pair: one Thai sentence lists values that way ("8 รอบ · 5200
// tokens"), and nothing in the string tells the two apart.
export function scanPage(mode, range) {
  const THAI = new RegExp(`[${range}]`);
  const WORD = /[A-Za-z]{3,}/;
  const PAIR = [new RegExp(`[${range}][^/]* / [^/${range}]*[A-Za-z]{3,}`), new RegExp(`[A-Za-z]{3,}[^/${range}]* / [^/]*[${range}]`)];
  const bad = mode === 'en' ? (s) => THAI.test(s) : (s) => PAIR.some((re) => re.test(s));
  const shown = (el) => el.checkVisibility({ checkVisibilityCSS: true, visibilityProperty: true });
  const boxOf = (el) => (/^(OPTION|OPTGROUP)$/.test(el.tagName) ? el.closest('select') ?? el : el);
  const dead = (el) => !el || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName) || !shown(boxOf(el));
  const stored = (el) => !!el.closest('[data-content]');
  const field = (el) => /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
  const cut = (s) => s.replace(/\s+/g, ' ').slice(0, 80);
  const out = new Set();
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const s = n.nodeValue.trim();
    const el = n.parentElement;
    // A textarea's text node is its first value; the field loop below reads the value it holds now.
    if (s && bad(s) && !dead(el) && el.tagName !== 'TEXTAREA' && !stored(el)) out.add(cut(s));
  }
  // What a select shows closed: its chosen option, read from the select so an option the tree no longer holds
  // as text (a label attribute) is read as well.
  for (const el of document.querySelectorAll('select')) {
    for (const o of el.options) {
      const s = (o.label || o.text || '').trim();
      if (s && bad(s) && !dead(el) && !stored(o)) out.add(`[option] ${cut(s)}`);
    }
  }
  if (mode === 'th') {
    // Which language a piece of text is. Thai is anything that holds Thai script: a Thai sentence names Latin
    // terms (transcript, PLE, PIS-7) and is Thai all the same. English is Latin words with no Thai at all.
    const oneLang = (s) => (THAI.test(s) ? 'th' : WORD.test(s) ? 'en' : null);
    for (const el of document.body.querySelectorAll('*')) {
      if (dead(el) || stored(el) || el.tagName === 'TEXTAREA') continue;
      const kids = [...el.childNodes].filter((n) => n.nodeType !== Node.COMMENT_NODE && !(n.nodeType === Node.TEXT_NODE && !n.nodeValue.trim()));
      const isText = (n) => n?.nodeType === Node.TEXT_NODE;
      for (let i = 0; i + 1 < kids.length; i++) {
        const a = kids[i];
        if (!isText(a)) continue;
        const la = oneLang(a.nodeValue);
        if (!la) continue;
        // The pair split over text nodes, and nothing else in the element: this node, a separator node, then a
        // node in the other language alone. A longer run is a list of values ("role · type:id"), not a pair.
        const [sep, c] = [kids[i + 1], kids[i + 2]];
        if (kids.length === 3 && isText(sep) && /^[/·]$/.test(sep.nodeValue.trim()) && isText(c) && oneLang(c.nodeValue) && oneLang(c.nodeValue) !== la) {
          out.add(cut(`${a.nodeValue.trim()} ${sep.nodeValue.trim()} ${c.nodeValue.trim()}`));
        }
        // Thai that runs straight into a child element holding Latin words alone. With a space between them (its
        // own text node, in what React draws) the Thai is a sentence that goes on to name a value
        // ("สำหรับ <span>local</span>"), which is one language.
        let b = a.nextSibling;
        while (b?.nodeType === Node.COMMENT_NODE) b = b.nextSibling;
        if (la !== 'th' || b?.nodeType !== Node.ELEMENT_NODE || dead(b) || b.hasAttribute('data-content')) continue;
        if (oneLang(b.textContent || '') === 'en' && !/[\s:：(\[=]$/.test(a.nodeValue)) out.add(cut(`${a.nodeValue.trim()} + <${b.tagName.toLowerCase()}> ${(b.textContent || '').trim()}`));
      }
    }
  }
  for (const attr of ['aria-label', 'title', 'placeholder', 'alt']) {
    for (const el of document.querySelectorAll(`[${attr}]`)) {
      const s = (el.getAttribute(attr) || '').trim();
      const skipped = field(el) ? !!el.parentElement?.closest('[data-content]') : stored(el);
      if (s && bad(s) && !dead(el) && !skipped) out.add(`[${attr}] ${cut(s)}`);
    }
  }
  for (const el of document.querySelectorAll('textarea, input:not([type]), input[type=text], input[type=search], input[type=email], input[type=url], input[type=tel]')) {
    const s = (el.value || '').trim();
    if (s && bad(s) && !dead(el) && !stored(el)) out.add(`[value] ${cut(s)}`);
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
    holder.innerHTML = `<span>${probe} plain</span><span data-content>${probe} stored</span><i aria-label="${probe} attr">x</i><b data-content aria-label="${probe} stored-attr">x</b>`
      + `<input value="${probe} typed"><input data-content value="${probe} stored-value" placeholder="${probe} hint">`
      // A closed select: the option that is not chosen is read too. The marked select's options are its values.
      + `<select><option>first</option><option>${probe} option</option></select><select data-content><option>${probe} stored-option</option></select>`
      // The two stacked shapes that are not one string: the old BiLabel, and a pair split over text nodes.
      + '<span>ทดสอบ<span>Probe nested</span></span><span data-content>ทดสอบ<span>Probe stored-nested</span></span><span id="probe-split"></span>';
    holder.querySelector('#probe-split').append('ทดสอบ', ' · ', 'Probe split');
    document.body.appendChild(holder);
    const found = scan(mode, range);
    holder.remove();
    return { found, clean: scan(mode, range) };
  }, [scanPage.toString(), mode, probe, thaiRange()]);
  const has = (s) => seen.found.some((f) => f.includes(s));
  const shapes = mode === 'th' ? ['Probe nested', 'Probe split'] : [];
  if (![`${probe} plain`, `${probe} attr`, `${probe} typed`, `${probe} hint`, `${probe} option`, ...shapes].every(has)) throw new Error(`${route}: the scanner missed an unmarked ${mode === 'en' ? 'Thai' : 'stacked'} probe (fail-closed self-test)`);
  if (has('stored')) throw new Error(`${route}: the scanner reported a probe inside [data-content] (fail-closed self-test)`);
  return seen.clean;
}

// One page of the walk, in `lang` (null: nothing stored), settled. `record` installs the frame recorder.
async function openPage(dashboard, p, { lang = null, record = false } = {}) {
  const page = p.shell
    ? await openAs(dashboard, p.path, { as: p.as })
    : await dashboard.open(p.path, { signedIn: p.signedIn });
  if (lang || record) {
    await page.context().addInitScript(initScript, { lang, key: LANG_KEY, record, range: thaiRange() });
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
const shellHasThai = async (page) => hasThai(await page.evaluate(() =>
  [...document.querySelectorAll('[data-sidebar] a[href], [data-sidebar] [role=group] p')].map((e) => e.textContent).join(' ')));

const fmt = (offenders) => offenders.map(([route, texts]) => `${route} (${texts.length}): ${texts.slice(0, 4).map((t) => `"${t}"`).join(', ')}${texts.length > 4 ? ', …' : ''}`).join('; ');

export const checks = {
  // Every page, both ways: read in English it holds no Thai outside stored content; read in Thai no label is
  // a stacked pair. Each page is read with no data and with populated data at 1280px, and with populated data
  // at 320px, where the longer language must also fit: no sideways scroll, no wrapped button or sidebar label.
  // Every view is opened before failing, so one run names every offender.
  'dashboard-language/one-language': async ({ dashboard }) => {
    const state = { data: 'empty' };
    walkApi(dashboard, state);
    const all = await pages();
    const offenders = [];
    if (SERVER_WRITTEN.length < 20) throw new Error(`the fixtures hold ${SERVER_WRITTEN.length} server-written sentence(s): the content-marker read has too little to look for`);
    // The stub answers one kind of body at a time, so the walk goes kind by kind, several pages at once.
    const passes = [
      ['empty', all.filter((p) => !p.data), [1280]],
      ['rows', all.filter((p) => p.shell && !p.data), [1280, 320]],
      ['scored', all.filter((p) => p.data === 'scored'), [1280, 320]],
      // A page with no API data of its own is read at 320px once.
      ['empty', all.filter((p) => !p.shell), [320]],
    ];
    for (const [data, list, widths] of passes) {
      state.data = data;
      await pool(list, async (p) => {
        let page;
        try {
          page = p.shell ? await openAs(dashboard, p.path, { as: p.as }) : await dashboard.open(p.path, { signedIn: p.signedIn });
        } catch (e) { offenders.push([`${p.route} [${data}]`, [`could not be opened: ${e.message.split('\n')[0]}`]]); return; }
        page.setDefaultTimeout(5000);
        const quiet = watchRequests(page);
        for (const width of widths) {
          for (const lang of ['en', 'th']) {
            const view = `${p.route} [${lang}, ${data === 'empty' ? 'no data' : data}, ${width}px]`;
            let found;
            try {
              await page.setViewportSize({ width, height: 900 });
              // Thai is read with nothing stored: the default.
              await page.evaluate(([k, l]) => (l === 'en' ? localStorage.setItem(k, l) : localStorage.removeItem(k)), [LANG_KEY, lang]);
              await page.reload({ waitUntil: 'load' });
              if (p.shell) await page.locator(width < 768 ? 'button[data-shell-open]' : SHELL).first().waitFor({ timeout: 10000 });
              await quiet();
              const at = await page.evaluate(() => ({ path: location.pathname, lang: document.documentElement.getAttribute('lang'), crashed: !!document.querySelector('[data-route-error]') }));
              found = (await scanProven(page, lang, view)).map((t) => (lang === 'en' ? `Thai: ${t}` : `stacked pair: ${t}`));
              // Server-written text is interface text: marked as stored content, the scan above would skip it.
              if (data !== 'empty') found.push(...(await page.evaluate(markedServerText, SERVER_WRITTEN)).map((t) => `content marker on server-written text: ${t}`));
              if (p.shell && !at.path.endsWith(p.path)) found.push(`landed on ${at.path}`);
              if (at.lang !== lang) found.push(`<html lang="${at.lang}">`);
              if (at.crashed) found.push('the page crashed into its error boundary');
              if (width === 320) {
                await page.evaluate(() => document.fonts.ready);
                found.push(...(await page.evaluate(layoutPage, { floors: FLOORS })));
                if (p.shell || p.path === '/manual') found.push(...(await switchTargets(page, p, FLOORS)));
              }
            } catch (e) { found = [`could not be read: ${e.message.split('\n')[0]}`]; }
            if (found.length) offenders.push([view, found]);
          }
        }
        await closeView(page);
      });
    }
    offenders.sort(([a], [b]) => a.localeCompare(b));
    if (offenders.length) throw new Error(`${offenders.length} page view(s) break single-language display: ${fmt(offenders)}`);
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
    if (!name || hasThai(name)) throw new Error(`in English the switch's accessible name is "${name}"`);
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
    // With populated data: stored Thai is on screen and marked, so the recorder also proves no unmarked Thai
    // is drawn on the way.
    walkApi(dashboard, { data: 'rows' });
    const all = (await pages()).filter((p) => !p.data);
    const broken = [];
    await pool(all, async (p) => {
      try {
        // English on load: recorded from the first frame to load + 1 s.
        const page = await openPage(dashboard, p);
        const hits = watchConsole(page);
        await page.context().addInitScript(initScript, { lang: 'en', key: LANG_KEY, record: true, range: thaiRange() });
        await page.reload({ waitUntil: 'load' });
        await settle(1000);
        const s = await page.evaluate(() => {
          const rec = window.__langRec;
          rec.stop = true;
          return { lang: document.documentElement.getAttribute('lang'), frames: rec.frames, thai: rec.thai, titles: rec.titles, pending: document.documentElement.hasAttribute('data-lang-pending'), bodyShown: getComputedStyle(document.body).visibility !== 'hidden' };
        });
        // The tab title from the first one the document had, and the description: English, and one of it.
        for (const f of metaFindings('en', { titles: s.titles, descriptions: await page.evaluate(readDescriptions) })) broken.push(`${p.route}: ${f}`);
        if (s.lang !== 'en') broken.push(`${p.route}: stored English, <html lang="${s.lang}">`);
        if (s.frames < 5) broken.push(`${p.route}: the frame recorder saw ${s.frames} frame(s); it cannot vouch for the load`);
        if (s.pending || !s.bodyShown) broken.push(`${p.route}: the page is still hidden 1 s after load (data-lang-pending)`);
        if (s.thai.length) broken.push(`${p.route}: Thai was on screen while loading in English (${s.thai.length}): ${s.thai.slice(0, 3).map((t) => `"${t}"`).join(', ')}`);
        if (hits.length) broken.push(`${p.route}: hydration warning in English: ${hits[0]}`);
        await closeView(page);
      } catch (e) { broken.push(`${p.route}: ${e.message.split('\n')[0]}`); }
    });
    broken.sort();

    // Thai on load, and a switch each way, on a signed-in page and a signed-out one.
    for (const p of [all.find((x) => x.route === '/home'), all.find((x) => x.route === '/manual (signed out)')]) {
      const page = await openPage(dashboard, p);
      const hits = watchConsole(page);
      await page.context().addInitScript(initScript, { lang: null, key: LANG_KEY, record: true, range: thaiRange() });
      await page.reload({ waitUntil: 'load' });
      await settle(800);
      if ((await htmlLang(page)) !== 'th') broken.push(`${p.route}: nothing stored, <html lang="${await htmlLang(page)}">`);
      const meta = await page.evaluate(() => ({ titles: window.__langRec.titles, descriptions: [...document.querySelectorAll('meta[name="description"]')].map((m) => m.getAttribute('content') || '') }));
      for (const f of metaFindings('th', meta)) broken.push(`${p.route}: ${f}`);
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
      await closeView(page);
    }
    if (broken.length) throw new Error(`${broken.length} finding(s): ${broken.join('; ')}`);
  },
};

export default checks;

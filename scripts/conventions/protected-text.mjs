#!/usr/bin/env node
/*
 * Protected text (#550): the wording a participant agrees to or answers, in each language, exactly as master
 * showed it before spec #545 (commit MASTER). Writes physician-ui/protected-text.json from `git show`, so the
 * list is never typed by hand; the Portal may show a protected line only in wording this file holds.
 *
 *   node scripts/conventions/protected-text.mjs            write the list
 *   node scripts/conventions/protected-text.mjs --check    regenerate from git and fail on any byte that differs
 *                                                          from the committed list, naming the line
 *
 * Needs MASTER in the local history (a shallow clone must fetch it first).
 *
 * A line is { id, th, en }: the text of one rendered element (its textContent) in each language. `en: null`
 * means master had no English, so the Thai shows in both languages; `th: null` means master had only English.
 * How master wrote a pair, and how each form is split:
 *   "ไทย / English"                      one string: split at its single " / " (the consent eyebrow at " · ")
 *   ไทย<span class="bi-en">English</span> the text before the gloss, and the gloss
 *   { th, en }                           a table in a script: read as data
 *   <span data-lang="th">…</span><span data-lang="en">…</span>   the two spans
 *   ไทย <span style="…">/ English</span>   a page heading: the text before the span, and the span's after its "/"
 *
 * checks/portal-language.mjs pins digest() of the list, so the list and a page cannot be edited together
 * unseen: a deliberate change to the approved wording changes that constant too.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

export const MASTER = '19b35bac';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const LIST = fileURLToPath(new URL('../../physician-ui/protected-text.json', import.meta.url));

const show = (path) => execFileSync('git', ['show', `${MASTER}:${path}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const die = (msg) => { throw new Error('protected-text: ' + msg); };

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' };
// An element's textContent: tags dropped, entities decoded. A bare "&" is text, as the browser reads it.
function text(html) {
  return html.replace(/<[^>]*>/g, '').replace(/&(#?[a-zA-Z0-9]+);/g, (m, name) => {
    if (name in ENTITIES) return ENTITIES[name];
    if (/^#\d+$/.test(name)) return String.fromCodePoint(Number(name.slice(1)));
    return die(`unknown entity ${m}`);
  });
}
function one(source, re, what) {
  const all = [...source.matchAll(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'))];
  if (all.length !== 1) die(`${what}: expected one match, found ${all.length}`);
  return all[0];
}
function splitAt(string, sep, what) {
  const parts = string.split(sep);
  if (parts.length !== 2 || !parts[0].trim() || !parts[1].trim()) die(`${what}: expected one "${sep}" in "${string}"`);
  return { th: parts[0].trim(), en: parts[1].trim() };
}
function splitGloss(html, what) {
  const m = /^([\s\S]*?)<span class="bi-en"[^>]*>([\s\S]*?)<\/span>\s*$/.exec(html);
  if (!m) die(`${what}: no .bi-en gloss in "${html}"`);
  return { th: text(m[1]).trim(), en: text(m[2]).trim() };
}
// A page's eyebrow ("ไทย · English") and its heading (ไทย <span>/ English</span>), in its <header class="page-intro">.
function pageHead(page, id, what) {
  const head = one(page, /<header class="page-intro">([\s\S]*?)<\/header>/, `${what} header`)[1];
  const h1 = one(head, /<h1>([^<]*)<span[^>]*>\/ ([^<]*)<\/span><\/h1>/, `${what} heading`);
  return [
    { id: `${id}/eyebrow`, ...splitAt(text(one(head, /<p class="eyebrow">(.*?)<\/p>/, `${what} eyebrow`)[1]), ' · ', `${what} eyebrow`) },
    { id: `${id}/heading`, th: text(h1[1]).trim(), en: text(h1[2]).trim() },
  ];
}
// A button's label, ไทย<span class="bi-en">English</span>.
const button = (page, id, what) => splitGloss(one(page, new RegExp(`<button [^>]*id="${id}"[^>]*>(.*?)</button>`), what)[1], what);

// A `const NAME = [ ... ];` table of plain literals, read as data.
function table(source, name) {
  const m = one(source, new RegExp(`const ${name} = (\\[[\\s\\S]*?\\n\\s*\\]);`), `table ${name}`);
  return vm.runInNewContext(`(${m[1]})`, {}, { timeout: 1000 });
}
// The inner HTML of the element whose opening tag ends at `from`, nested same-name tags counted.
function inner(html, from, tag) {
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'g');
  re.lastIndex = from;
  let depth = 1;
  for (let m; (m = re.exec(html));) {
    depth += m[1] ? -1 : 1;
    if (!depth) return { html: html.slice(from, m.index), end: re.lastIndex };
  }
  return die(`unclosed <${tag}>`);
}

function consent() {
  const src = show('physician-ui/public/js/dashboard.js');
  const card = one(src, /ov\.innerHTML = `([\s\S]*?)`;/, 'consent dialog')[1];
  const lines = [];
  lines.push({ id: 'consent/eyebrow', ...splitAt(text(one(card, /<p class="eyebrow">(.*?)<\/p>/, 'consent eyebrow')[1]), ' · ', 'consent eyebrow') });
  lines.push({ id: 'consent/title', ...splitGloss(one(card, /<h2[^>]*>(.*)<\/h2>/, 'consent title')[1], 'consent title') });
  const points = [...card.matchAll(/<div class="consent-point">\$\{icon\('\w+', 22\)\}<div><b>(.*?)<\/b><p>(.*?)<\/p><\/div><\/div>/g)];
  if (points.length !== 3) die(`consent: expected 3 points, found ${points.length}`);
  points.forEach((p, i) => {
    lines.push({ id: `consent/point-${i + 1}-head`, ...splitGloss(p[1], `consent point ${i + 1}`) });
    lines.push({ id: `consent/point-${i + 1}-body`, ...splitAt(text(p[2]), ' / ', `consent point ${i + 1}`) });
  });
  const checks = [...card.matchAll(/<label class="consent-chk"><input type="checkbox" data-k="(\w+)">(.*?)<\/label>/g)];
  if (checks.length !== 4) die(`consent: expected 4 acknowledgements, found ${checks.length}`);
  for (const c of checks) lines.push({ id: `consent/check-${c[1]}`, ...splitAt(text(c[2]), ' / ', `consent check ${c[1]}`) });
  lines.push({ id: 'consent/button', ...splitGloss(one(card, /<button id="consentBtn"[^>]*>(.*?)<\/button>/, 'consent button')[1], 'consent button') });
  return { id: 'consent', page: '/dashboard', source: 'physician-ui/public/js/dashboard.js', lines };
}

// Every data-lang pair inside <main>, numbered within its section. Text in <main> that sits outside a pair
// (a service's name in a <dt>) is one line with no Thai.
function privacy() {
  const src = show('physician-ui/public/privacy.html');
  const open = one(src, /<main\b[^>]*>/, 'privacy <main>');
  const main = inner(src, open.index + open[0].length, 'main').html;
  const sections = [...main.matchAll(/<header class="policy-head">|<section aria-labelledby="([a-z-]+)-h">/g)].map((m) => ({ at: m.index, name: m[1] || 'head' }));
  const count = {};
  const lines = [];
  const add = (at, th, en) => {
    const sec = sections.filter((s) => s.at <= at).pop() || die('privacy: text before the first section');
    count[sec.name] = (count[sec.name] || 0) + 1;
    lines.push({ id: `privacy/${sec.name}-${String(count[sec.name]).padStart(2, '0')}`, th, en });
  };
  // Text between two pairs that belongs to no pair, at its place in <main>.
  const gap = (from, to) => {
    for (const m of main.slice(from, to).matchAll(/>([^<]*[^\s<][^<]*)</g)) add(from + m.index, null, text(m[1]).trim());
  };
  let pos = 0;
  let pairs = 0;
  const span = /<span data-lang="(th|en)">/g;
  for (let m; (m = span.exec(main));) {
    if (m[1] !== 'th') die(`privacy: an English span with no Thai before it at ${m.index}`);
    const th = inner(main, m.index + m[0].length, 'span');
    const next = /^<span data-lang="en">/.exec(main.slice(th.end)) || die(`privacy: no English span after "${text(th.html).slice(0, 30)}"`);
    const en = inner(main, th.end + next[0].length, 'span');
    if (/data-lang=/.test(th.html + en.html)) die('privacy: a pair inside a pair');
    gap(pos, m.index + 1);
    add(m.index, text(th.html), text(en.html));
    pairs++;
    pos = en.end - 1;
    span.lastIndex = en.end;
  }
  gap(pos, main.length);
  if (pairs < 50) die(`privacy: only ${pairs} pairs found`);
  return { id: 'privacy', page: '/privacy', source: 'physician-ui/public/privacy.html', lines };
}

function acceptability() {
  const page = show('physician-ui/public/acceptability.html');
  const lib = show('backend/src/lib/acceptability.js');
  const lines = pageHead(page, 'acceptability', 'survey');
  lines.push({ id: 'acceptability/intro', ...splitAt(text(one(page, /<header class="page-intro">[\s\S]*?<p class="sub">(.*?)<\/p>/, 'survey intro')[1]), ' / ', 'survey intro') });
  for (const it of table(lib, 'ITEMS')) lines.push({ id: `acceptability/item-${it.key}`, th: it.th, en: it.en });
  for (const a of table(page, 'ANCHORS')) lines.push({ id: `acceptability/anchor-${a.v}`, th: a.th, en: a.en });
  lines.push({ id: 'acceptability/comments', ...splitGloss(one(page, /<label for="comments">(.*?)<\/label>/, 'survey comments label')[1], 'survey comments label') });
  lines.push({ id: 'acceptability/submit', ...button(page, 'saveBtn', 'survey submit button') });
  lines.push({ id: 'acceptability/decline', ...button(page, 'skipBtn', 'survey decline button') });
  lines.push({ id: 'acceptability/note', ...splitAt(text(one(page, /<p class="note"[^>]*>(.*?)<\/p>/, 'survey note')[1]), ' / ', 'survey note') });
  // What the page says once the survey is answered or declined, was answered before, or is not open yet.
  const bands = [...page.matchAll(/<div class="status-band is-pass"[^>]*>\$\{icon\('checkCircle', 24\)\}<span>(.*?<span class="bi-en">.*?<\/span>)<\/span><\/div>/g)];
  if (bands.length !== 2) die(`survey: expected 2 status bands, found ${bands.length}`);
  lines.push({ id: 'acceptability/thanks', ...splitGloss(bands[0][1], 'survey thank-you') });
  const recorded = one(page, /\$\{skipped \? '([^']*)' : '([^']*)'\}/, 'survey recorded lines');
  lines.push({ id: 'acceptability/recorded-declined', ...splitAt(recorded[1], ' / ', 'survey declined line') });
  lines.push({ id: 'acceptability/recorded-answered', ...splitAt(recorded[2], ' / ', 'survey answered line') });
  lines.push({ id: 'acceptability/already-answered', ...splitGloss(bands[1][1], 'survey already-answered') });
  lines.push({ id: 'acceptability/eligibility', ...splitAt(text(one(page, /if \(!d\.eligible\) \{\s*content\.innerHTML =\s*`<p class="sub" style="margin:0">(.*?)<\/p>`/, 'survey eligibility line')[1]), ' / ', 'survey eligibility line') });
  return { id: 'acceptability', page: '/acceptability', source: 'physician-ui/public/acceptability.html, backend/src/lib/acceptability.js', lines };
}

function reflection() {
  const page = show('physician-ui/public/ple-reflect.html');
  const lines = pageHead(page, 'reflection', 'reflection');
  lines.push({ id: 'reflection/intro', ...splitAt(text(one(page, /<header class="page-intro">[\s\S]*?<p class="sub">(.*?)<\/p>/, 'reflection intro')[1]), ' / ', 'reflection intro') });
  for (const p of table(page, 'PROMPTS')) lines.push({ id: `reflection/${p.key}`, th: p.th, en: p.en });
  lines.push({ id: 'reflection/save', ...button(page, 'saveBtn', 'reflection save button') });
  lines.push({ id: 'reflection/skip', ...button(page, 'skipBtn', 'reflection skip button') });
  lines.push({ id: 'reflection/note', ...splitAt(text(one(page, /<p class="note"[^>]*>(.*?)<\/p>/, 'reflection note')[1]), ' / ', 'reflection note') });
  return { id: 'reflection', page: '/ple-reflect', source: 'physician-ui/public/ple-reflect.html', lines };
}

export function generate() {
  const texts = [consent(), privacy(), acceptability(), reflection()];
  const ids = texts.flatMap((t) => t.lines.map((l) => l.id));
  const twice = ids.find((id, i) => ids.indexOf(id) !== i);
  if (twice) die(`line id ${twice} used twice`);
  for (const t of texts) for (const l of t.lines) {
    if (l.th == null && l.en == null) die(`${l.id}: no text`);
    for (const k of ['th', 'en']) if (l[k] != null && (typeof l[k] !== 'string' || !l[k].trim())) die(`${l.id}: empty ${k}`);
  }
  return JSON.stringify({ master: MASTER, texts }, null, 2) + '\n';
}

// The sha256 of what a list protects: its commit, and each text's id, page and lines (id, th, en), in order.
// Spacing and key order of the file are not part of it.
export function digest(list) {
  const content = [list.master, (list.texts || []).map((t) => [t.id, t.page, (t.lines || []).map((l) => [l.id, l.th ?? null, l.en ?? null])])];
  return createHash('sha256').update(JSON.stringify(content)).digest('hex');
}

// Is MASTER in the local history? (A shallow clone may not hold it.)
export function masterHere() {
  try { execFileSync('git', ['cat-file', '-e', `${MASTER}^{commit}`], { cwd: ROOT, stdio: 'ignore' }); return true; } catch { return false; }
}

// Where two lists differ, by line id.
export function differences(want, have) {
  const flat = (list) => new Map((list.texts || []).flatMap((t) => (t.lines || []).map((l) => [l.id, { ...l, page: t.page }])));
  const out = [];
  const [w, h] = [flat(want), flat(have)];
  for (const [id, l] of w) {
    const got = h.get(id);
    if (!got) { out.push(`${id}: missing from the committed list`); continue; }
    for (const k of ['th', 'en', 'page']) if (l[k] !== got[k]) out.push(`${id}: ${k} is ${JSON.stringify(got[k])}, master has ${JSON.stringify(l[k])}`);
  }
  for (const id of h.keys()) if (!w.has(id)) out.push(`${id}: not a line of master`);
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const fresh = generate();
  if (process.argv.includes('--check')) {
    let committed = '';
    try { committed = readFileSync(LIST, 'utf8'); } catch { /* reported below */ }
    if (committed === fresh) { console.log(`protected-text: ${LIST} matches ${MASTER}`); process.exit(0); }
    let diff = [];
    try { diff = differences(JSON.parse(fresh), JSON.parse(committed)); } catch (e) { diff = [`the committed list is not readable: ${e.message}`]; }
    if (!diff.length) diff = ['the file differs from the generated one outside its lines (key order, spacing or a field)'];
    for (const d of diff) console.log('FAIL ' + d);
    console.log(`\nprotected-text: ${diff.length} difference(s) from ${MASTER}; regenerate with node scripts/conventions/protected-text.mjs`);
    process.exit(1);
  }
  writeFileSync(LIST, fresh);
  const list = JSON.parse(fresh);
  console.log(`protected-text: wrote ${list.texts.map((t) => `${t.id} ${t.lines.length}`).join(', ')} lines`);
  console.log(`protected-text: sha256 ${digest(list)} (PROTECTED_SHA256 in scripts/conventions/checks/portal-language.mjs)`);
}

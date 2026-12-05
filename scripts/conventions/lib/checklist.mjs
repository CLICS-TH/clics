// The convention checklist (docs/convention-checklist.md) as data, and the rules that keep it and the check
// files in step. Pure: no browser, no file system beyond the reads the caller asks for.
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';

// A check file marks a row whose interface a later ticket builds. The row's State column names that ticket.
export const PENDING = Symbol('pending');

export const CHECKLIST = fileURLToPath(new URL('../../../docs/convention-checklist.md', import.meta.url));
export const CHECKS_DIR = fileURLToPath(new URL('../checks/', import.meta.url));

// One check file per surface, so tickets that build different surfaces never edit the same file.
export const SURFACES = ['portal-shell', 'start-screen', 'portal-chat', 'guest-chat', 'portal-language', 'dashboard-shell', 'auditor-discussion', 'dashboard-language'];

const STANCES = ['follow', 'deliberate deviation'];
const COLUMNS = ['Check', 'Convention', 'Stance', 'Reason', 'Surfaces', 'Source', 'State'];

// Rows are the lines of the one table whose header starts with `| Check |`. Cells hold no `|`.
export function parseChecklist(markdown) {
  const lines = markdown.split('\n');
  const head = lines.findIndex((l) => /^\|\s*Check\s*\|/.test(l));
  if (head < 0) throw new Error('checklist: no table whose first column is "Check"');
  const header = cells(lines[head]);
  if (header.join('|') !== COLUMNS.join('|')) throw new Error(`checklist: columns must be ${COLUMNS.join(', ')}; found ${header.join(', ')}`);
  const rows = [];
  for (let i = head + 2; i < lines.length && lines[i].startsWith('|'); i++) {
    const c = cells(lines[i]);
    if (c.length !== COLUMNS.length) throw new Error(`checklist line ${i + 1}: ${c.length} cells, expected ${COLUMNS.length} (a "|" inside a cell splits it)`);
    const row = Object.fromEntries(COLUMNS.map((k, j) => [k.toLowerCase(), (c[j] ?? '').replace(/^—$/, '')]));
    row.check = row.check.replace(/`/g, '');
    row.line = i + 1;
    rows.push(row);
  }
  return rows;
}

function cells(line) {
  return line.replace(/^\|/, '').replace(/\|\s*$/, '').split('|').map((s) => s.trim());
}

// `pending #548` -> { pending: true, ticket: '#548' }; `active` -> { pending: false }.
export function parseState(state) {
  const m = /^pending(?:\s+(#\d+))?\b/.exec(state);
  if (m) return { pending: true, ticket: m[1] || null };
  if (state === 'active') return { pending: false };
  return null;
}

// Every way the checklist and the check files can disagree, as one list of messages. Empty means in step.
// `registry` maps a check id (`<surface>/<name>`) to a function or PENDING.
export function validate(rows, registry) {
  const errors = [];
  const at = (r) => `checklist line ${r.line} (${r.check || 'no id'})`;
  const seen = new Set();
  for (const r of rows) {
    if (!r.check) { errors.push(`${at(r)}: no check id`); continue; }
    if (seen.has(r.check)) errors.push(`${at(r)}: check id used by two rows`);
    seen.add(r.check);
    if (!r.convention) errors.push(`${at(r)}: no convention`);
    if (!STANCES.includes(r.stance)) errors.push(`${at(r)}: stance must be "follow" or "deliberate deviation", found "${r.stance}"`);
    if (!r.reason) errors.push(`${at(r)}: no reason`);
    if (!r.surfaces) errors.push(`${at(r)}: no surfaces`);
    if (!r.source) errors.push(`${at(r)}: no source`);
    const surface = r.check.split('/')[0];
    if (!SURFACES.includes(surface)) errors.push(`${at(r)}: check id must start with a surface (${SURFACES.join(', ')})`);
    const state = parseState(r.state);
    if (!state) errors.push(`${at(r)}: state must be "active" or "pending #<ticket>", found "${r.state}"`);
    else if (state.pending && !state.ticket) errors.push(`${at(r)}: pending row names no ticket`);
    if (!(r.check in registry)) { errors.push(`${at(r)}: row has no check in scripts/conventions/checks/${surface}.mjs`); continue; }
    if (state && state.pending !== (registry[r.check] === PENDING)) {
      errors.push(`${at(r)}: row is ${state.pending ? 'pending' : 'active'} but its check is ${registry[r.check] === PENDING ? 'PENDING' : 'implemented'}`);
    }
  }
  for (const id of Object.keys(registry)) if (!seen.has(id)) errors.push(`check ${id} has no checklist row`);
  return errors;
}

// Reads every check file. A check file exports a default object { '<surface>/<name>': fn | PENDING }; an id
// whose surface is not the file's own is an error, so a check can never hide in another surface's file.
export async function loadRegistry(dir = CHECKS_DIR) {
  const registry = {};
  const errors = [];
  const files = (await readdir(dir)).filter((f) => f.endsWith('.mjs')).sort();
  for (const s of SURFACES) if (!files.includes(`${s}.mjs`)) errors.push(`no check file for surface ${s}`);
  for (const f of files) {
    const surface = f.replace(/\.mjs$/, '');
    if (!SURFACES.includes(surface)) { errors.push(`check file ${f} is not a surface`); continue; }
    const mod = await import(pathToFileURL(join(dir, f)).href);
    for (const [id, check] of Object.entries(mod.default || {})) {
      if (!id.startsWith(surface + '/')) errors.push(`check ${id} sits in ${f}, not its own surface's file`);
      else if (check !== PENDING && typeof check !== 'function') errors.push(`check ${id} is neither a function nor PENDING`);
      registry[id] = check;
    }
  }
  return { registry, errors };
}

export async function readChecklist(path = CHECKLIST) {
  return parseChecklist(await readFile(path, 'utf8'));
}

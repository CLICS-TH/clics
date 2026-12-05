// Every refusal the server sends is shown with its own message (#545, #550).
//
// The Portal never shows a sentence the backend wrote: js/api.js holds a line for it, in Thai and in English
// (serverCopy.line). This test reads, from the backend source, every literal `error:` sentence and `code:` the
// routes the Portal calls can send, and fails when one has no line. A new refusal in a route, or a line
// dropped from js/api.js, fails here.
//
//   node --test scripts/conventions/portal-refusals.test.mjs
//   node scripts/conventions/portal-refusals.test.mjs --portal-public <dir>   (or PORTAL_PUBLIC=<dir>)
//       another copy of physician-ui/public: js/api.js, js/reset.js, js/ple-chat.js, reset.html
//
// What is read:
//   - the routers js/api.js calls (their mount in backend/src/index.js), whole: every `error:` whose value
//     holds a string literal, with the `code:` of the same object. `${…}` in a template reads as "x".
//   - backend/src/middleware/auth.js and backend/src/index.js (the 404, the error handler, the rate limiters)
//   - sentences a route relays from a library (`prov.error`: lib/provisioning.js provisionProfessional, and
//     through it lib/accounts.js assertSlotAvailable), the table and the local constant a route reads its
//     sentence from (IDENTITY_ERRORS; `msg` in routes/guest.js)
//   - a `code:` a route relays (`check.code`: lib/acceptability.js validateAnswers; `out.code`:
//     services/identity.js submitNationalIdLicense): every code of the function it comes from
//   - GOTRUE below: what Supabase Auth can answer the pages that talk to it
// What sends no sentence: `err.message` and a zod object, which keep the page's generic or validation line.
// Any other form of `error:` or `code:` is not skipped: it fails the run by file and line (answersIn, `unread`).
// That no line is marked as stored data (data-content), and that each is shown in the page's language and
// follows a live switch, is the browser check's (checks/portal-language.mjs scanRefusals).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const BACKEND = join(ROOT, 'backend', 'src');
const flag = process.argv.indexOf('--portal-public');
const PUBLIC = (flag > 0 && process.argv[flag + 1]) || process.env.PORTAL_PUBLIC || join(ROOT, 'physician-ui', 'public');
const THAI = /[฀-๿]/;

// A code with no line of its own, and why: the sentence sent with it decides the line.
const SENTENCE_DECIDES = {
  pending: 'two refusals share it: "Account pending approval" (middleware/auth.js) and "Your request is already pending." (routes/auth.js)',
};

// Supabase Auth (GoTrue) answers the Portal can receive, which no backend file holds.
//   reset:  error_code values of PUT /auth/v1/user with a new password, the one call js/reset.js makes with
//           what the reader typed (auth/internal/api/errorcodes.go), that auth-js hands on as `error.code`.
//           A failed setSession on the link is the page's "invalid or expired link" card, whatever the code.
//   deadLink: the codes that mean the recovery session is gone. auth-js does not hand `session_not_found` on
//           as a code: it raises AuthSessionMissingError, whose `code` is empty (lib/fetch.js handleError), so
//           the page is driven below with the error auth-js really builds, never with a hand-built { code }.
//           The two refresh-token codes are what GoTrue answers when auth-js renews the session before the
//           save and the link's refresh token is gone or was already used; auth-js hands those on as codes.
//   signIn: the two messages POST /auth/login relays that have a line of their own (backend routes/auth.js
//           sends GoTrue's `error.message` with 401). GoTrue can send others there (a rate limit, a captcha
//           refusal, a provider that is switched off): none is listed, each reads as the sign-in page's
//           neutral "Could not sign you in" line (checks/portal-language.mjs, the sign-in site), never as a
//           wrong password.
//   forgot: none. POST /auth/forgot-password answers 200 { ok: true } whatever Supabase said.
const GOTRUE = {
  reset: ['same_password', 'weak_password', 'over_request_rate_limit'],
  deadLink: ['session_not_found', 'session_expired', 'refresh_token_not_found', 'refresh_token_already_used'],
  signIn: ['Invalid login credentials', 'Email not confirmed'],
};

// ---- the Portal's tables ----
function loadServerCopy() {
  const window = {};
  vm.runInNewContext(readFileSync(join(PUBLIC, 'js', 'api.js'), 'utf8'), { window, document: {}, localStorage: {}, sessionStorage: {}, location: {}, fetch() {}, AbortSignal, TextDecoder, setTimeout });
  return window.serverCopy;
}
const serverCopy = loadServerCopy();
const GENERIC = { th: 'ทั่วไป', en: 'generic' };

// ---- the backend's answers ----
// The source with comments blanked (same length, same lines), so a sentence quoted in a comment is not read.
function withoutComments(src) {
  let out = '';
  let quote = null;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      out += c;
      if (c === '\\') { out += src[++i] ?? ''; continue; }
      if (c === quote || (c === '\n' && quote !== '`')) quote = null;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') { out += ' '; i++; } out += '\n'; continue; }
    if (c === '/' && src[i + 1] === '*') { const end = src.indexOf('*/', i + 2); const stop = end < 0 ? src.length : end + 2; out += src.slice(i, stop).replace(/[^\n]/g, ' '); i = stop - 1; continue; }
    if (c === "'" || c === '"' || c === '`') quote = c;
    out += c;
  }
  return out;
}
// One expression, from `from` to the `,`, `;` or closing bracket that ends it. Returns { text, end }.
function expressionAt(src, from) {
  let depth = 0;
  let quote = null;
  let i = from;
  for (; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === '\\') { i++; continue; }
      if (quote === '`' && c === '$' && src[i + 1] === '{') { let d = 1; i += 2; while (i < src.length && d) { if (src[i] === '{') d++; else if (src[i] === '}') d--; i++; } i--; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') { quote = c; continue; }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') { if (!depth) break; depth--; }
    else if ((c === ',' || c === ';') && !depth) break;
  }
  return { text: src.slice(from, i), end: i };
}
// The string literals of an expression, as sentences: `${…}` reads as "x"; an operand of === or !== is a value
// being compared, not a sentence.
function sentencesIn(expr) {
  const found = [];
  for (let i = 0; i < expr.length; i++) {
    const q = expr[i];
    if (q !== "'" && q !== '"' && q !== '`') continue;
    let s = '';
    let j = i + 1;
    for (; j < expr.length && expr[j] !== q; j++) {
      if (expr[j] === '\\') { s += expr[++j]; continue; }
      if (q === '`' && expr[j] === '$' && expr[j + 1] === '{') { let d = 1; j += 2; while (j < expr.length && d) { if (expr[j] === '{') d++; else if (expr[j] === '}') d--; j++; } j--; s += 'x'; continue; }
      s += expr[j];
    }
    const compared = /[!=]==\s*$/.test(expr.slice(0, i)) || /^\s*[!=]==/.test(expr.slice(j + 1));
    if (!compared && s.trim()) found.push(s);
    i = j;
  }
  return found;
}
// ---- every form an `error:` or a `code:` is written in ----
// Nothing is skipped in silence. An `error:` or `code:` whose value is no string literal is one of the forms
// below, each read to its end; any other form lands in `unread` with its file and line, and fails the run:
//   error: null                      no answer
//   error: x.error.flatten()         a validation object: the page's validation line
//   error: x.message                 an upstream message (Supabase, a thrown Error): the page's generic line
//   { …, error: name } = …           a destructuring pattern, which binds a name and sends nothing
//   error: name                      a local constant: its literals (`const msg = cond ? '…' : '…'`)
//   error: x.error                   relayed from a function this file requires or declares: the `error:`
//                                    values of that function's body, read the same way (lib/provisioning.js
//                                    provisionProfessional, and through it lib/accounts.js assertSlotAvailable)
//   error: TABLE[x.code] ?? '…'      the literal, and the table through `tables` below
//   code: x.code                     relayed the same way: every `code: '…'` of that function's body
//                                    (services/identity.js submitNationalIdLicense, lib/acceptability.js
//                                    validateAnswers)
const TABLES_READ = new Set(['IDENTITY_ERRORS']);   // a table of sentences collect() reads line by line
const backendFile = (rel) => withoutComments(readFileSync(join(BACKEND, rel), 'utf8'));
const braceEnd = (src, open, a = '{', b = '}') => { let i = open; for (let depth = 0; i < src.length; i++) { if (src[i] === a) depth++; else if (src[i] === b && !--depth) break; } return i; };
// The names a file gets from its own tree: { name: { file, fn } }; `fn` null when the name is the whole module.
function requiresOf(rel, src) {
  const names = {};
  const fileOf = (spec) => posix.join(posix.dirname(rel), spec) + (spec.endsWith('.js') ? '' : '.js');
  for (const m of src.matchAll(/(?:const|let|var)\s+(\{[^}]*\}|[\w$]+)\s*=\s*require\('(\.{1,2}\/[^']+)'\)/g)) {
    if (m[1][0] !== '{') { names[m[1]] = { file: fileOf(m[2]), fn: null }; continue; }
    for (const part of m[1].slice(1, -1).split(',')) {
      const [from, to] = part.split(':').map((s) => s.trim());
      if (from) names[to || from] = { file: fileOf(m[2]), fn: from };
    }
  }
  return names;
}
// The body of `function name(…) { … }` in a source: { from, to }, or null.
function functionBody(src, name) {
  const m = new RegExp(`(?<![\\w$.])function\\s+${name.replace(/\$/g, '\\$')}\\s*\\(`).exec(src);
  if (!m) return null;
  const params = braceEnd(src, m.index + m[0].length - 1, '(', ')');
  const open = src.indexOf('{', params);
  return open < 0 ? null : { from: open, to: braceEnd(src, open) };
}
// Where the object `name` (as in `name.error`, `name.code`) comes from: the first call, in its declaration,
// of a function this file requires or declares. Returns { rel, src, body } of that function, or null.
function sourceOf(rel, src, name, before, read) {
  const decl = [...src.slice(0, before).matchAll(new RegExp(`(?:const|let|var)\\s+${name.replace(/\$/g, '\\$')}\\s*=`, 'g'))].pop();
  if (!decl) return null;
  const expr = expressionAt(src, decl.index + decl[0].length).text;
  const names = requiresOf(rel, src);
  for (const call of expr.matchAll(/(?<![\w$.])([\w$]+)(?:\.([\w$]+))?\s*\(/g)) {
    const [, head, member] = call;
    const hit = names[head];
    if (hit && (member ? hit.fn === null : hit.fn !== null)) {
      let other;
      try { other = read(hit.file); } catch { return null; }
      const body = functionBody(other, member || hit.fn);
      if (body) return { rel: hit.file, src: other, body };
    } else if (!member && !hit) {
      const body = functionBody(src, head);
      if (body) return { rel, src, body };
    }
  }
  return null;
}
// Every answer a region of a file can send: { at, error, code }. `unread` takes each form that cannot be read.
function answersIn(rel, src, { from = 0, to = src.length, read = backendFile, unread, seen = new Set() } = {}) {
  const lineOf = (i) => src.slice(0, i).split('\n').length;
  const at = (i) => `backend/src/${rel}:${lineOf(i)}`;
  const out = [];
  // The sentences a relayed `x.error` can hold: the `error:` values of the function x came from.
  const relayed = (name, index) => {
    const origin = sourceOf(rel, src, name, index, read);
    if (!origin) return null;
    const key = `${origin.rel}#${origin.body.from}`;
    if (seen.has(key)) return [];
    return answersIn(origin.rel, origin.src, { from: origin.body.from, to: origin.body.to, read, unread, seen: new Set([...seen, key]) }).map((a) => a.error);
  };
  for (const m of src.slice(0, to).matchAll(/(?<![\w.$])error:\s*/g)) {
    if (m.index < from) continue;
    const start = m.index + m[0].length;
    const { text, end } = expressionAt(src, start);
    const value = text.trim();
    // The object this `error:` sits in: from its opening brace to its closing one.
    let open = m.index;
    for (let depth = 0; open >= 0; open--) { if (src[open] === '}') depth++; else if (src[open] === '{') { if (!depth) break; depth--; } }
    let close = end;
    for (let depth = 0; close < src.length; close++) { if (src[close] === '{') depth++; else if (src[close] === '}') { if (!depth) break; depth--; } }
    let sentences = sentencesIn(text);
    const table = /^([A-Z][A-Z0-9_]*)\s*\[/.exec(value);
    if (table && !TABLES_READ.has(table[1])) unread.push(`${at(m.index)}: error: ${value} (a table this test does not read)`);
    if (!sentences.length) {
      if (value === 'null' || /\.flatten\(\)$/.test(value) || /^[\w$]+\??\.message$/.test(value)) continue;
      const relay = /^([\w$]+)\??\.error$/.exec(value);
      if (/^[A-Za-z_$][\w$]*$/.test(value)) {
        // A destructuring pattern ({ data, error: name } = …, also inside an array pattern) sends nothing.
        if (/^[\s\w,[\]{}:$]*=(?![=>])/.test(src.slice(close + 1))) continue;
        const decl = src.lastIndexOf(`const ${value} =`, m.index);
        if (decl >= 0) sentences = sentencesIn(expressionAt(src, src.indexOf('=', decl) + 1).text);
        if (!sentences.length) { unread.push(`${at(m.index)}: error: ${value} (a name with no literal behind it)`); continue; }
      } else if (relay) {
        const got = relayed(relay[1], m.index);
        if (!got) { unread.push(`${at(m.index)}: error: ${value} (relayed from a function this test cannot find)`); continue; }
        sentences = got;
      } else { unread.push(`${at(m.index)}: error: ${value}`); continue; }
    }
    // The `code:` of the same object: a literal, or relayed from the function its object came from.
    const object = src.slice(Math.max(open, 0), close + 1);
    let codes = [null];
    const coded = /(?<![\w.$])code:\s*/.exec(object);
    if (coded) {
      const expr = expressionAt(object, coded.index + coded[0].length).text.trim();
      const literal = /^'([a-z_0-9]+)'$/.exec(expr);
      const relay = /^([\w$]+)\??\.code$/.exec(expr);
      const origin = relay && sourceOf(rel, src, relay[1], m.index, read);
      if (literal) codes = [literal[1]];
      else if (origin) {
        codes = [...origin.src.slice(origin.body.from, origin.body.to).matchAll(/(?<![\w.$])code:\s*([^,}\s]+)/g)].map((c) => {
          const lit = /^'([a-z_0-9]+)'$/.exec(c[1]);
          if (!lit) unread.push(`backend/src/${origin.rel}: code: ${c[1]} (relayed to ${at(m.index)})`);
          return lit && lit[1];
        }).filter(Boolean);
        if (!codes.length) { unread.push(`${at(m.index)}: code: ${expr} (the function it comes from holds no code)`); codes = [null]; }
      } else unread.push(`${at(m.index)}: code: ${expr}`);
    } else if (/[{,]\s*code\s*[,}]/.test(object)) unread.push(`${at(m.index)}: a shorthand \`code\` beside this error`);
    for (const error of sentences) for (const code of codes) out.push({ at: at(m.index), error, code });
  }
  return out;
}
const unread = [];
const answersOf = (rel) => answersIn(rel, backendFile(rel), { unread });

// The routers the Portal calls: the first segments of the paths in js/api.js, through the mounts of index.js.
function portalRouters() {
  const api = readFileSync(join(PUBLIC, 'js', 'api.js'), 'utf8');
  const index = readFileSync(join(BACKEND, 'index.js'), 'utf8');
  const mounts = [...index.matchAll(/app\.use\('(\/[^']+)',\s*require\('\.\/routes\/([\w-]+)'\)/g)].map((m) => ({ prefix: m[1], file: `routes/${m[2]}.js` }));
  const paths = [...api.matchAll(/(?:apiFetch|publicFetch)\(\s*[`'](\/[^`'?$]*)/g)].map((m) => m[1]);
  const files = new Set();
  for (const p of paths) {
    const hit = mounts.filter((m) => p === m.prefix || p.startsWith(m.prefix + '/') || p.startsWith(m.prefix)).sort((a, b) => b.prefix.length - a.prefix.length);
    assert.ok(hit.length, `js/api.js calls ${p}, which backend/src/index.js mounts nowhere`);
    // A path under /ples may be the folders router or the PLE router: both are read.
    for (const m of mounts) if (p.startsWith(m.prefix) || m.prefix.startsWith(p.replace(/\/$/, ''))) files.add(m.file);
  }
  return [...files].sort();
}

function collect() {
  const routers = portalRouters();
  const answers = [];
  for (const rel of [...routers, 'middleware/auth.js', 'index.js', 'lib/accounts.js']) answers.push(...answersOf(rel));
  // The rate limiters' sentences (index.js: limit(windowMs, max, 'sentence')).
  const index = withoutComments(readFileSync(join(BACKEND, 'index.js'), 'utf8'));
  for (const m of index.matchAll(/\blimit\([^()]*?,\s*'([^']+)'\s*\)/g)) answers.push({ at: `backend/src/index.js:${index.slice(0, m.index).split('\n').length}`, error: m[1], code: null });
  // POST /auth/identity/national-id: a code and its sentence from one table.
  const auth = withoutComments(readFileSync(join(BACKEND, 'routes', 'auth.js'), 'utf8'));
  const table = /const IDENTITY_ERRORS = \{([\s\S]*?)\n\};/.exec(auth);
  assert.ok(table, 'backend/src/routes/auth.js no longer holds IDENTITY_ERRORS: update this test to where the identity refusals are written');
  const identity = [...table[1].matchAll(/^\s*([a-z_]+):\s*'([^']+)'/gm)];
  assert.ok(identity.length, 'IDENTITY_ERRORS reads as empty');
  for (const m of identity) answers.push({ at: 'backend/src/routes/auth.js IDENTITY_ERRORS', error: m[2], code: m[1] });
  // (POST /ples/acceptability sends "Invalid answers." with `check.code`, and POST /auth/identity/national-id
  // sends `out.code`: answersIn follows both to the function the code comes from.)
  return { routers, answers };
}
const { routers, answers } = collect();

const lineFor = (res) => serverCopy.line(res, GENERIC);
const wellFormed = (line) => line.known === true && typeof line.th === 'string' && THAI.test(line.th) && typeof line.en === 'string' && !!line.en.trim() && !THAI.test(line.en);

test('the backend was read: the routers the Portal calls, and refusals of every kind', () => {
  for (const file of ['routes/auth.js', 'routes/ples.js', 'routes/folders.js', 'routes/guest.js']) assert.ok(routers.includes(file), `${file} is not among the routers read (${routers.join(', ')})`);
  assert.ok(!routers.some((f) => /booth|admin|auditor|oversight|health/.test(f)), `a router the Portal does not call was read: ${routers.join(', ')}`);
  const has = (error, code = null) => answers.some((a) => a.error === error && a.code === code);
  // one of each way a sentence is written in the source
  assert.ok(has('PLE not active'), 'a plain sentence with no code');
  assert.ok(has('This session is not awaiting a reflection.', 'not_awaiting_reflection'), 'a sentence with its code');
  assert.ok(has('This conversation has reached its length limit. Please end the session to submit it.', 'transcript_limit_reached'), 'a code on the next line of the object');
  assert.ok(has('AI usage limit reached (x tokens). Contact an administrator.', 'budget_exceeded'), 'a template in a ternary');
  assert.ok(has('Requires role: x'), 'a template');
  assert.ok(has('Role "x" is full for this council (x/x slots used). Increase capacity or deactivate a member first.'), 'a sentence a route relays from lib/accounts.js');
  assert.ok(has('Guest session ended (max x prompts). Request an account to continue.'), 'a sentence held in a local constant');
  assert.ok(has('Too many login attempts — wait a minute.'), 'a rate limiter\'s sentence');
  assert.ok(has('Invalid answers.', 'out_of_scale'), 'a code relayed from lib/acceptability.js (code: check.code)');
  assert.ok(has('Could not submit.', 'submit_failed'), 'a code relayed from services/identity.js (code: out.code)');
  assert.ok(!answers.some((a) => a.code === 'decide_failed' || a.code === 'bad_decision'), 'a code of services/identity.js that only an admin route sends was read');
  assert.ok(!answers.some((a) => a.code === 'slot_full'), 'a library\'s own code, which the route does not send, was read as an answer\'s');
  assert.ok(has('Internal server error'), 'a literal inside the error handler\'s ternary');
  assert.ok(!answers.some((a) => a.error === 'tokens' || a.error === ' or '), 'a compared value or a join separator was read as a sentence');
  assert.ok(answers.length >= 120, `only ${answers.length} answers were read`);
});

test('no `error:` or `code:` of the files read is in a form this test cannot read', () => {
  assert.deepEqual(unread, [], `${unread.length} answer(s) are written in a form this test does not read, so their sentence or code went unchecked. Teach answersIn the form, or write a literal:\n  ${unread.join('\n  ')}\n`);
});

// The reader on sources of its own: what it reads through, and what it refuses to skip.
test('a relayed sentence or code is followed to its function; an unreadable form is named, not skipped', () => {
  const files = {
    'routes/x.js': `
      const { make } = require('../lib/maker');
      const svc = require('../services/svc');
      router.post('/a', async (req, res) => {
        const made = await make(req.body);
        if (!made.ok) return res.status(409).json({ error: made.error });
        const out = await svc.submit(req.body);
        if (!out.ok) return res.status(400).json({ error: 'Could not do it.', code: out.code });
        const { data, error: dbErr } = await db.read();
        const [{ data: a }, { data: b, error: bErr }, c] = await Promise.all([]);
        if (dbErr) return res.status(500).json({ error: dbErr.message });
        res.status(400).json({ error: buildMessage(req), code: 'built' });
        res.status(400).json({ error: 'Plain.', code: pickCode(req) });
        res.status(400).json({ error: OTHER_TABLE[x] ?? 'Fallback.' });
        res.status(400).json({ error: gone.error });
      });`,
    'lib/maker.js': `
      const { inner } = require('./inner');
      async function make(body) {
        const slot = await inner(body);
        if (!slot.ok) return { ok: false, code: 'private_code', error: slot.error };
        if (body.bad) return { ok: false, error: \`Made \${body.n} too many.\` };
        return { ok: true };
      }
      async function unused() { return { ok: false, error: 'Never relayed.' }; }
      module.exports = { make, unused };`,
    'lib/inner.js': `
      async function inner() { return { ok: false, error: 'Inner sentence.' }; }
      module.exports = { inner };`,
    'services/svc.js': `
      async function submit() { if (a) return { ok: false, code: 'first_code' }; return { ok: false, code: 'second_code' }; }
      async function other() { return { ok: false, code: 'not_this_one' }; }
      module.exports = { submit, other };`,
  };
  const read = (rel) => { if (!(rel in files)) throw new Error(`no file ${rel}`); return withoutComments(files[rel]); };
  const missed = [];
  const got = answersIn('routes/x.js', read('routes/x.js'), { read, unread: missed }).map((a) => `${a.error}|${a.code || ''}`).sort();
  assert.deepEqual(got, ['Could not do it.|first_code', 'Could not do it.|second_code', 'Fallback.|', 'Inner sentence.|', 'Made x too many.|', 'Plain.|'].sort());
  assert.equal(missed.length, 4, missed.join('\n'));
  assert.match(missed[0], /routes\/x\.js:\d+: error: buildMessage\(req\)/);
  assert.match(missed[1], /routes\/x\.js:\d+: code: pickCode\(req\)/);
  assert.match(missed[2], /routes\/x\.js:\d+: error: OTHER_TABLE\[x\] \?\? 'Fallback\.' \(a table this test does not read\)/);
  assert.match(missed[3], /routes\/x\.js:\d+: error: gone\.error \(relayed from a function this test cannot find\)/);
});

test('every sentence and code a Portal-called route sends has a Thai and an English line in js/api.js', () => {
  const missing = [];
  for (const a of answers) {
    if (!wellFormed(lineFor({ error: a.error, code: a.code || undefined }))) missing.push(`${a.at}: ${JSON.stringify(a.error)}${a.code ? ` (code ${a.code})` : ''}`);
  }
  assert.deepEqual(missing, [], `${missing.length} answer(s) of the server have no Portal line:\n  ${missing.join('\n  ')}\n`);
});

test('every code has a line of its own, whatever sentence comes with it', () => {
  const codes = [...new Set(answers.map((a) => a.code).filter(Boolean))].sort();
  const missing = codes.filter((code) => !(code in SENTENCE_DECIDES) && !wellFormed(lineFor({ error: 'A sentence this Portal has never seen.', code })));
  assert.deepEqual(missing, [], `code(s) with no line in js/api.js SERVER_CODES: ${missing.join(', ')}`);
  for (const code of Object.keys(SENTENCE_DECIDES)) {
    assert.ok(codes.includes(code), `SENTENCE_DECIDES names ${code}, which no route sends any more`);
    assert.equal(lineFor({ error: 'A sentence this Portal has never seen.', code }).known, false, `${code} now has a line by code: drop it from SENTENCE_DECIDES`);
  }
});

test('a line is copy, not the server\'s sentence handed on: an unknown answer falls to the generic line', () => {
  for (const res of [{ error: 'Zebra quota exploded.' }, { error: 'ม้าลายระเบิด' }, { error: 'x', code: 'zebra' }, null, {}]) {
    const line = lineFor(res);
    assert.equal(line.known, false, JSON.stringify(res));
    assert.equal(line.th, GENERIC.th);
  }
});

test('a refusal that cannot succeed if sent again offers no Retry; the code-less "PLE not active" is ple_not_active', () => {
  assert.equal(typeof serverCopy.mayRetry, 'function', 'js/api.js has no serverCopy.mayRetry');
  const withStatus = (status) => Object.defineProperty({ error: 'x' }, 'httpStatus', { value: status });
  for (const status of [400, 401, 403, 404, 409, 413, 418, 422]) assert.equal(serverCopy.mayRetry(withStatus(status)), false, `HTTP ${status} offers Retry`);
  for (const status of [408, 429, 500, 502, 503, 504]) assert.equal(serverCopy.mayRetry(withStatus(status)), true, `HTTP ${status} offers no Retry`);
  assert.equal(serverCopy.mayRetry({ error: 'network_error', code: 'network_error' }), true, 'an answer that never came offers no Retry');
  assert.equal(typeof serverCopy.codeOf, 'function', 'js/api.js has no serverCopy.codeOf');
  assert.equal(serverCopy.codeOf({ error: 'PLE not active' }), 'ple_not_active');
  assert.equal(serverCopy.codeOf({ error: 'PLE not active', code: 'other' }), 'other');
  assert.equal(serverCopy.codeOf({ error: 'Zebra.' }), null);
  // The chat page gives a turn refused with no entry of its own Retry by that rule, and locks on ple_not_active.
  const chat = readFileSync(join(PUBLIC, 'js', 'ple-chat.js'), 'utf8');
  assert.match(chat, /retry: window\.serverCopy\.mayRetry\(res\)/, 'js/ple-chat.js refusalFor does not ask serverCopy.mayRetry');
  const entry = /\n  ple_not_active: \{([\s\S]*?)\n  \},/.exec(chat);
  assert.ok(entry && /\block: true\b/.test(entry[1]), 'js/ple-chat.js REFUSALS.ple_not_active does not lock the composer');
});

// A proxy's own HTML page (not JSON) in front of the backend: only a 413 keeps its status (the photo is "too large
// to send", js/profile-edit.js); any other such answer stays status-less, so the page still offers Retry.
test('a non-JSON answer keeps its status only for a 413, so Retry stays offered on any other proxy page', async () => {
  const answerWith = async (status) => {
    const window = {};
    const fetch = async () => ({ status, ok: false, headers: { get: () => 'text/html' }, json: async () => { throw new SyntaxError('Unexpected token <'); } });
    vm.runInNewContext(readFileSync(join(PUBLIC, 'js', 'api.js'), 'utf8'), { window, document: {}, localStorage: { getItem: () => null }, sessionStorage: {}, location: {}, fetch, AbortSignal, TextDecoder, setTimeout });
    return { res: await window.api.me(), copy: window.serverCopy };
  };
  for (const status of [400, 403, 404, 502]) {
    const { res, copy } = await answerWith(status);
    assert.equal(res.code, 'bad_response');
    assert.equal(res.httpStatus, undefined, `a proxy's HTML ${status} carries httpStatus ${res.httpStatus}`);
    assert.equal(copy.mayRetry(res), true, `a proxy's HTML ${status} offers no Retry`);
  }
  const { res } = await answerWith(413);
  assert.equal(res.code, 'bad_response');
  assert.equal(res.httpStatus, 413, 'a proxy\'s HTML 413 lost its status');
});

test('what Supabase Auth can answer the reset and sign-in pages has a line', () => {
  const reset = readFileSync(join(PUBLIC, 'js', 'reset.js'), 'utf8');
  const from = reset.indexOf('const LINK_EXPIRED');
  const table = /const GOTRUE_REFUSALS = \{[\s\S]*?\n\};/.exec(reset);
  assert.ok(table && from >= 0 && from < table.index, 'js/reset.js has no GOTRUE_REFUSALS table');
  // The table is two data literals of the repo's own script, read in an empty context.
  const own = vm.runInNewContext(`${reset.slice(from, table.index + table[0].length)}; GOTRUE_REFUSALS;`, {});
  const missing = GOTRUE.reset.filter((code) => !wellFormed(serverCopy.line({ code }, GENERIC, { own })));
  assert.deepEqual(missing, [], `GoTrue error_code(s) with no line in js/reset.js GOTRUE_REFUSALS: ${missing.join(', ')}`);
  assert.match(reset, /serverCopy\.into\(formErr, \{ code: error\.code \}, [^;]*own: GOTRUE_REFUSALS/, 'js/reset.js does not show a refused save through serverCopy with GOTRUE_REFUSALS');
  assert.match(readFileSync(join(PUBLIC, 'reset.html'), 'utf8'), /<script src="\/js\/api\.js"><\/script>[\s\S]*<script src="\/js\/reset\.js"><\/script>/, 'reset.html does not load js/api.js before js/reset.js');
  const unsaid = GOTRUE.signIn.filter((error) => !wellFormed(lineFor({ error })));
  assert.deepEqual(unsaid, [], `GoTrue sign-in message(s) with no line in js/api.js: ${unsaid.join(', ')}`);
});

// ---- the reset page, run on the errors auth-js really raises ----
// js/reset.js and js/api.js run here as the page runs them, on a stand-in document. The save is refused with
// the error object supabase-js gives the page: built by auth-js's own handleError (the version the page pins,
// from node_modules) out of the HTTP answer GoTrue sends. Nothing here is a hand-built { code }.
const requireHere = createRequire(import.meta.url);
const authFetch = requireHere('@supabase/auth-js/dist/main/lib/fetch.js');
const authErrors = requireHere('@supabase/auth-js/dist/main/lib/errors.js');
// What `sbClient.auth.updateUser()` resolves its `error` to for an HTTP answer of GoTrue (auth-js _request
// passes a failed answer to handleError, and updateUser returns what that throws).
async function authJsError(status, body) {
  const response = new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'X-Supabase-Api-Version': '2024-01-01' } });
  try { await authFetch.handleError(response); } catch (e) { return e; }
  throw new Error('auth-js handleError did not raise');
}
// The page after the reader pressed Save and Supabase answered `error`: which card shows, and what it says.
async function resetPageAfter(error) {
  const elements = {};
  const element = (id) => (elements[id] ||= {
    id, style: {}, value: '', disabled: false, text: '', listeners: {},
    addEventListener(type, fn) { this.listeners[type] = fn; },
    removeAttribute() {}, setAttribute() {}, focus() {},
    set innerHTML(html) { this.text = String(html); }, get innerHTML() { return this.text; },
    replaceChildren(fragment) { this.text = fragment.children.map((c) => `[${c.lang}]${c.textContent}`).join(''); },
  });
  const sandbox = {
    document: {
      getElementById: element,
      createDocumentFragment: () => ({ children: [], appendChild(c) { this.children.push(c); } }),
      createElement: () => ({ lang: '', textContent: '', setAttribute(name, v) { if (name === 'data-lang') this.lang = v; } }),
    },
    localStorage: { removeItem() {}, getItem() { return null; } }, sessionStorage: {}, location: {},
    fetch() {}, AbortSignal, TextDecoder, URLSearchParams, setTimeout, console,
    clicsLang: { pair: (th, en) => `[th]${th}[en]${en}` },
    CLICS_SUPABASE_CONFIGURED: true,
    CLICS_RECOVERY_HASH: 'access_token=a&refresh_token=b&type=recovery',
    sbClient: { auth: {
      setSession: async () => ({ data: { session: { access_token: 'a' } }, error: null }),
      updateUser: async () => ({ data: { user: null }, error }),
      signOut: async () => ({ error: null }),
    } },
    addEventListener() {},
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(readFileSync(join(PUBLIC, 'js', 'api.js'), 'utf8'), sandbox);
  vm.runInContext(readFileSync(join(PUBLIC, 'js', 'reset.js'), 'utf8'), sandbox);
  await new Promise((r) => setImmediate(r));   // the link's setSession, then the form
  assert.equal(element('formCard').style.display, 'block', 'the stand-in page never reached its form');
  element('password').value = element('confirm').value = 'Abcdefghij12';
  await element('saveBtn').listeners.click();
  const shown = (id) => element(id).style.display === 'block';
  return { invalidCard: shown('invalidCard') ? element('invalidMsg').text : null, formErr: shown('formCard') && shown('formErr') ? element('formErr').text : null, successCard: shown('successCard') };
}
const LINK_EXPIRED_LINE = /\[th\]ลิงก์ตั้งรหัสผ่านหมดอายุแล้ว กรุณาขอลิงก์ใหม่\[en\]This reset link has expired\. Please request a new one\./;

test('a dead recovery link at Save says the link has expired, on the error auth-js really raises', async () => {
  // GoTrue's answer when the session behind the recovery token is gone (the link was used in another tab).
  const gone = await authJsError(403, { code: 'session_not_found', msg: 'Session from session_id claim in JWT does not exist' });
  assert.equal(gone.name, 'AuthSessionMissingError', 'auth-js no longer raises AuthSessionMissingError for a 403 session_not_found: read lib/fetch.js handleError again');
  assert.ok(gone.code === undefined || gone.code === null, `auth-js now hands a code on (${gone.code}): the page can key on it`);
  // auth-js raises the same error when it holds no session at all, before any request.
  for (const [what, error] of [['a 403 session_not_found', gone], ['no local session', new authErrors.AuthSessionMissingError()]]) {
    const page = await resetPageAfter(error);
    assert.equal(page.formErr, null, `${what}: the form stays, with "${page.formErr}": a save from this page cannot succeed, so no line may ask for another try`);
    assert.ok(page.invalidCard, `${what}: the "request a new link" card is not shown`);
    assert.match(page.invalidCard, LINK_EXPIRED_LINE, what);
    assert.equal(page.successCard, false);
  }
  // Should a later auth-js hand the code on instead, the page reads it the same way.
  for (const code of GOTRUE.deadLink) assert.match((await resetPageAfter({ name: 'AuthApiError', code, status: 403, message: 'x' })).invalidCard || '', LINK_EXPIRED_LINE, code);
});

test('control: a refusal about the password keeps the form and shows its own line', async () => {
  const same = await authJsError(422, { code: 'same_password', error_code: 'same_password', msg: 'New password should be different from the old password.' });
  assert.equal(same.code, 'same_password');
  const page = await resetPageAfter(same);
  assert.equal(page.invalidCard, null);
  assert.equal(page.formErr, '[th]รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสผ่านเดิม[en]The new password must be different from the old one.');
  // A refusal with no line of its own keeps the form too, with the page's generic line.
  const unknown = await resetPageAfter(await authJsError(500, { code: 'unexpected_failure', msg: 'Zebra.' }));
  assert.equal(unknown.invalidCard, null);
  assert.equal(unknown.formErr, '[th]ไม่สามารถบันทึกได้ กรุณาลองใหม่[en]Could not save. Please try again.');
  assert.equal((await resetPageAfter(null)).successCard, true);
});

// ---- one wording for one thing ----
test('a line gives no cause the server did not give, and one refusal has one Thai line', () => {
  const read = (rel) => readFileSync(join(PUBLIC, rel), 'utf8');
  const own = (code) => serverCopy.line({ code }, GENERIC);
  const faults = [];
  // GoTrue sends weak_password for a short password and a missing character class too, not only a guessable one.
  const weak = /weak_password: \{ th: '([^']*)', en: '([^']*)' \}/.exec(read('js/reset.js'));
  if (!weak) faults.push('js/reset.js has no weak_password line');
  else if (/เดา/.test(weak[1]) || /guess/i.test(weak[2])) faults.push(`weak_password reads "${weak[1]}" / "${weak[2]}": it names one cause (easy to guess) of the several GoTrue sends the code for`);
  // POST /auth/google with no token: the server says only that the token is missing.
  const noToken = lineFor({ error: 'access_token is required.' });
  if (!wellFormed(noToken)) faults.push('"access_token is required." has no line');
  else if (/หมดอายุ|expired/i.test(`${noToken.th} ${noToken.en}`)) faults.push(`"access_token is required." reads "${noToken.en}": the server named no expiry`);
  // A Google token the server could not use: it says the session is not valid, and names no expiry and no link.
  const badSession = lineFor({ error: 'Invalid Google session.' });
  if (!wellFormed(badSession)) faults.push('"Invalid Google session." has no line');
  else if (/หมดอายุ|ลิงก์|expired|link/i.test(`${badSession.th} ${badSession.en}`)) faults.push(`"Invalid Google session." reads "${badSession.en}": the server named no expiry and no link`);
  // A line that says how long to wait says the same wait in both languages: minutes in one are minutes in the other.
  for (const a of answers) {
    const line = lineFor({ error: a.error, code: a.code || undefined });
    if (wellFormed(line) && /minute/i.test(line.en) !== /นาที/.test(line.th)) faults.push(`${a.code || JSON.stringify(a.error)}: the wait differs between "${line.th}" and "${line.en}"`);
  }
  // A code the page also has a line for says the same thing in Thai there.
  for (const [code, rel] of [['report_rate_limited', 'js/ple-chat.js'], ['identity_check_unavailable', 'js/dashboard.js']]) {
    const line = own(code);
    // (the first quoted string after the code's name in that file: its Thai line)
    const theirs = new RegExp(`\\b${code}: [^']{0,80}'([^']*)'`).exec(read(rel));
    if (!wellFormed(line)) faults.push(`${code} has no line in js/api.js`);
    else if (!theirs || !THAI.test(theirs[1])) faults.push(`${rel} has no Thai line of its own for ${code} any more: drop it from this test`);
    else if (theirs[1] !== line.th) faults.push(`${code} has two Thai lines: "${theirs[1]}" (${rel}) and "${line.th}" (js/api.js)`);
  }
  if (/ไม่สำเร็จชั่วคราว/.test(own('identity_check_unavailable').th || '')) faults.push('identity_check_unavailable, Thai: "ไม่สำเร็จชั่วคราว" is not how Thai says "unavailable right now"');
  // The usage meter's label and its tooltip name one thing.
  if (/Token Usage/.test(read('js/usage.js'))) faults.push('js/usage.js: the meter\'s English label is "Token Usage" while its Thai (โควตา AI) and its tooltip say "AI allowance"');
  assert.deepEqual(faults, [], `${faults.length} wording fault(s):\n  ${faults.join('\n  ')}\n`);
});

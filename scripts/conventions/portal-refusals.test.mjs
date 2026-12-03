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
//   - sentences a route relays from a library (backend/src/lib/accounts.js through lib/provisioning.js), the
//     table and the local constant a route reads its sentence from (IDENTITY_ERRORS; `msg` in routes/guest.js)
//   - the codes of backend/src/lib/acceptability.js, which POST /ples/acceptability sends with "Invalid answers."
//   - GOTRUE below: what Supabase Auth can answer the pages that talk to it
// What is not: a value that is no literal (`err.message`, a zod object), which keeps the page's generic line.
// That no line is marked as stored data (data-content), and that each is shown in the page's language and
// follows a live switch, is the browser check's (checks/portal-language.mjs scanRefusals).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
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
//           what the reader typed (auth/internal/api/errorcodes.go). A failed setSession on the link is the
//           page's "invalid or expired link" card, whatever the code.
//   signIn: messages POST /auth/login relays (backend routes/auth.js sends GoTrue's `error.message` with 401).
//   forgot: none. POST /auth/forgot-password answers 200 { ok: true } whatever Supabase said.
const GOTRUE = {
  reset: ['same_password', 'weak_password', 'session_not_found', 'session_expired', 'over_request_rate_limit'],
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
// Every answer a file can send: { at, error, code }.
function answersOf(rel) {
  const raw = readFileSync(join(BACKEND, rel), 'utf8');
  const src = withoutComments(raw);
  const lineOf = (i) => src.slice(0, i).split('\n').length;
  const out = [];
  for (const m of src.matchAll(/(?<![\w.$])error:\s*/g)) {
    const from = m.index + m[0].length;
    let { text, end } = expressionAt(src, from);
    let sentences = sentencesIn(text);
    // A local constant that holds the sentence (`const msg = cond ? '…' : '…'`).
    if (!sentences.length && /^[A-Za-z_$][\w$]*$/.test(text.trim())) {
      const decl = src.lastIndexOf(`const ${text.trim()} =`, m.index);
      if (decl >= 0) sentences = sentencesIn(expressionAt(src, src.indexOf('=', decl) + 1).text);
    }
    if (!sentences.length) continue;
    // The `code:` of the same object: from its opening brace to its closing one.
    let open = m.index;
    for (let depth = 0; open >= 0; open--) { if (src[open] === '}') depth++; else if (src[open] === '{') { if (!depth) break; depth--; } }
    let close = end;
    for (let depth = 0; close < src.length; close++) { if (src[close] === '{') depth++; else if (src[close] === '}') { if (!depth) break; depth--; } }
    const code = (/(?<![\w.$])code:\s*'([a-z_0-9]+)'/.exec(src.slice(Math.max(open, 0), close)) || [])[1] || null;
    for (const error of sentences) out.push({ at: `backend/src/${rel}:${lineOf(m.index)}`, error, code });
  }
  return out;
}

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
  // POST /ples/acceptability: "Invalid answers." with a code of lib/acceptability.js.
  const ples = withoutComments(readFileSync(join(BACKEND, 'routes', 'ples.js'), 'utf8'));
  assert.match(ples, /error: 'Invalid answers\.', code: check\.code/, 'backend/src/routes/ples.js no longer sends "Invalid answers." with check.code: update this test');
  const survey = withoutComments(readFileSync(join(BACKEND, 'lib', 'acceptability.js'), 'utf8'));
  const codes = [...survey.matchAll(/(?<![\w.$])code:\s*'([a-z_0-9]+)'/g)].map((m) => m[1]);
  assert.ok(codes.length, 'backend/src/lib/acceptability.js holds no code');
  for (const code of codes) answers.push({ at: 'backend/src/lib/acceptability.js', error: 'Invalid answers.', code });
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
  assert.ok(has('Invalid answers.', 'out_of_scale'), 'a code of lib/acceptability.js');
  assert.ok(has('Internal server error'), 'a literal inside the error handler\'s ternary');
  assert.ok(!answers.some((a) => a.error === 'tokens' || a.error === ' or '), 'a compared value or a join separator was read as a sentence');
  assert.ok(answers.length >= 120, `only ${answers.length} answers were read`);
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

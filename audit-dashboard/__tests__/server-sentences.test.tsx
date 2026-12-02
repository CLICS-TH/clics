// One guard for the whole class: every sentence rimpl or the backend writes into a field /admin/ai-readiness
// shows is drawn from the dictionary, and no server-written text is ever marked as stored content.
//
// The sentences are not listed here. They are COLLECTED from the source files that write them (parsed with the
// TypeScript compiler), so a sentence added there fails this file until lib/server-text.ts has a rule for it and
// lib/i18n/messages/server.ts words it in both languages. server-text.test.tsx checks the other direction: every
// rule still names text its source file holds.
//
// What reaches the page (backend/src/routes/superadmin.js GET /admin/ai-readiness):
//   checks[*].warning|error   rimpl routes/health.js: services/ai.js readiness(), every provider's ready(),
//                             services/manifest.js health(), the Supabase probe
//   embedding.reason          rimpl services/ai.js probeProvider(), a provider's embed(), or the backend's own
//                             probe error (services/rimpl-client.js)
//   error, model_lock.error   an exception's text, or lib/db-helpers.js publicDbMessage()
//
// A sentence may carry text inside it: `... is invalid (${loaded.error})`, `API key rejected (401) — ${message}`.
// What it carries is not traced through the code. Every collected sentence is put into every such slot instead,
// and none may come out as sent: that covers rimpl/src/lib/manifest.js, whose readManifest() findings and
// TypeErrors reach the `manifest` warning's parentheses. Only text nobody here worded (a library's, a provider's,
// the OS's own) is shown as sent.
import fs from 'fs';
import path from 'path';
import * as ts from 'typescript';
import { act, render, screen, waitFor } from '@testing-library/react';
import AiReadinessPage from '@/app/admin/ai-readiness/page';
import { setLang } from '@/lib/i18n/lang';
import { server } from '@/lib/i18n/messages/server';
import { hasThai } from '@/lib/i18n/thai';
import * as serverText from '@/lib/server-text';

const apiFetch = jest.fn();
jest.mock('@/lib/api', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));

const REPO = path.join(__dirname, '..', '..');
const DASH = path.join(__dirname, '..');
const PROVIDERS_DIR = 'rimpl/src/services/providers';
const MANIFEST_LIB = 'rimpl/src/lib/manifest.js';

// ---- where the sentences are written -------------------------------------------------------------------------
// `fns`: the named functions to read (absent: the whole file). `route`: the handler of `router.get('<route>')`.
// What is read inside them, by `kinds`:
//   prop    the value of an `error`, `warning` or `reason` property
//   error   the argument of `new Error(...)`, `new TypeError(...)` or any other `new <Name>Error(...)`
//   return  what a `return` statement returns
type Kind = 'prop' | 'error' | 'return';
interface Source { file: string; fns?: string[]; route?: string; kinds: Kind[] }

const providerFiles = fs.readdirSync(path.join(REPO, PROVIDERS_DIR)).filter((f) => f.endsWith('.js')).map((f) => `${PROVIDERS_DIR}/${f}`);

const SOURCES: Source[] = [
  { file: 'rimpl/src/services/ai.js', fns: ['readiness', 'probeProvider'], kinds: ['prop'] },
  { file: 'rimpl/src/services/manifest.js', fns: ['health'], kinds: ['prop'] },
  // What health() puts in its parentheses (`${loaded.error}`, `${codeError}`): readManifest()'s `error` values
  // and every TypeError the file throws.
  { file: MANIFEST_LIB, kinds: ['prop', 'error'] },
  { file: 'rimpl/src/routes/health.js', kinds: ['prop', 'error'] },
  // Every provider file, so a new provider is read without being listed: each check its ready() reports, and
  // what its embed() and its HTTP helper throw (the embedding probe passes that text on as `reason`).
  ...providerFiles.map((file): Source => ({ file, kinds: ['prop'] })),
  ...providerFiles.map((file): Source => ({ file, fns: ['embed', 'httpJson'], kinds: ['error'] })),
  { file: 'backend/src/routes/superadmin.js', route: '/ai-readiness', kinds: ['prop'] },
  { file: 'backend/src/services/rimpl-client.js', fns: ['probeRimplDeep', 'probeRimplProvider'], kinds: ['error'] },
  { file: 'backend/src/lib/db-helpers.js', fns: ['publicDbMessage'], kinds: ['return'] },
];
// Functions a provider file may lack (anthropic has no embed, only local-factory has the HTTP helper). Every
// other name above must be found, or the collection fails: a renamed function is not a silent pass.
const OPTIONAL_FNS = new Set(['embed', 'httpJson']);

// ---- the collector -------------------------------------------------------------------------------------------
type Text = ts.StringLiteral | ts.NoSubstitutionTemplateLiteral | ts.TemplateExpression;

const parsed = new Map<string, ts.SourceFile>();
function parse(file: string): ts.SourceFile {
  let sf = parsed.get(file);
  if (!sf) {
    sf = ts.createSourceFile(file, fs.readFileSync(path.join(REPO, file), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    parsed.set(file, sf);
  }
  return sf;
}

function walk(node: ts.Node, visit: (n: ts.Node) => void): void {
  visit(node);
  node.forEachChild((child) => walk(child, visit));
}

// The pieces of text an expression can evaluate to: through `a ? b : c`, `a || b`, `a ?? b` and parentheses.
function textsOf(expr: ts.Expression | undefined): Text[] {
  if (!expr) return [];
  if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr) || ts.isTemplateExpression(expr)) return [expr];
  if (ts.isParenthesizedExpression(expr)) return textsOf(expr.expression);
  if (ts.isConditionalExpression(expr)) return [...textsOf(expr.whenTrue), ...textsOf(expr.whenFalse)];
  if (ts.isBinaryExpression(expr) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(expr.operatorToken.kind)) {
    return [...textsOf(expr.left), ...textsOf(expr.right)];
  }
  return [];
}

const isFn = (n: ts.Node): n is ts.FunctionLikeDeclaration => ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n);
function scopesOf(node: ts.Node): ts.Node[] {
  const out: ts.Node[] = [];
  for (let p = node.parent; p; p = p.parent) if (isFn(p) || ts.isSourceFile(p)) out.push(p);
  return out;
}

// A value that stands for "whatever is here at run time": a name, a number, an exception's text.
const ANY = '7';

// What a `${...}` of a template can be. Wording the source chooses between is followed; a run-time value is ANY.
//   `${cond ? 'embedding ' : ''}`   both branches
//   `${reasons.join('; ')}`         each sentence pushed onto `reasons`, alone, and all of them joined
//   `${reason}`                     where `const reason = fn(...)`: every string `fn` returns
//   `${label}`                      a parameter with a default: that default
function variantsOf(expr: ts.Expression): string[] {
  const direct = textsOf(expr);
  if (direct.length) return direct.flatMap(samplesOf);
  if (ts.isCallExpression(expr) && ts.isPropertyAccessExpression(expr.expression) && expr.expression.name.text === 'join' && ts.isIdentifier(expr.expression.expression)) {
    const list = expr.expression.expression.text;
    const sep = expr.arguments[0] && ts.isStringLiteral(expr.arguments[0]) ? expr.arguments[0].text : ',';
    const pushed: string[] = [];
    for (const scope of scopesOf(expr)) {
      walk(scope, (n) => {
        if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'push'
          && ts.isIdentifier(n.expression.expression) && n.expression.expression.text === list) {
          pushed.push(...n.arguments.flatMap((a) => textsOf(a)).map((t) => samplesOf(t)[0]));
        }
      });
      if (pushed.length) return [...pushed, pushed.join(sep)];
    }
    return [ANY];
  }
  if (ts.isIdentifier(expr)) {
    for (const scope of scopesOf(expr)) {
      let found: string[] | null = null;
      walk(scope, (n) => {
        if (found) return;
        if ((ts.isParameter(n) || ts.isBindingElement(n)) && ts.isIdentifier(n.name) && n.name.text === expr.text && n.initializer && ts.isStringLiteral(n.initializer)) {
          found = [n.initializer.text];
        }
        if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === expr.text && n.initializer
          && ts.isCallExpression(n.initializer) && ts.isIdentifier(n.initializer.expression)) {
          const returns = returnsOf(expr.getSourceFile(), n.initializer.expression.text);
          if (returns.length) found = returns;
        }
      });
      if (found) return found;
    }
  }
  return [ANY];
}

function returnsOf(sf: ts.SourceFile, name: string): string[] {
  const out: string[] = [];
  walk(sf, (n) => {
    if (ts.isFunctionDeclaration(n) && n.name?.text === name) {
      walk(n, (r) => { if (ts.isReturnStatement(r)) out.push(...textsOf(r.expression).flatMap(samplesOf)); });
    }
  });
  return out;
}

// The sentences one piece of source text can produce.
function samplesOf(text: Text): string[] {
  if (!ts.isTemplateExpression(text)) return [text.text];
  let out = [text.head.text];
  for (const span of text.templateSpans) {
    const variants = variantsOf(span.expression);
    out = out.flatMap((prefix) => variants.map((v) => `${prefix}${v}${span.literal.text}`));
  }
  return out;
}

interface Sentence { at: string; text: string }

function rootsOf(sf: ts.SourceFile, src: Source): ts.Node[] {
  if (!src.fns && !src.route) return [sf];
  const roots: ts.Node[] = [];
  const missing = new Set(src.fns ?? []);
  walk(sf, (n) => {
    if (ts.isFunctionDeclaration(n) && n.name && src.fns?.includes(n.name.text)) { roots.push(n); missing.delete(n.name.text); }
    if (src.route && ts.isCallExpression(n) && n.arguments[0] && ts.isStringLiteral(n.arguments[0]) && n.arguments[0].text === src.route) roots.push(n);
  });
  for (const name of missing) if (!OPTIONAL_FNS.has(name)) throw new Error(`${src.file}: function ${name}() not found. Did it move? Update SOURCES.`);
  if (src.route && !roots.length) throw new Error(`${src.file}: no handler for ${src.route}. Did it move? Update SOURCES.`);
  return roots;
}

function collect(): Sentence[] {
  const out = new Map<string, Sentence>();
  for (const src of SOURCES) {
    const sf = parse(src.file);
    for (const root of rootsOf(sf, src)) {
      walk(root, (n) => {
        let texts: Text[] = [];
        if (src.kinds.includes('prop') && ts.isPropertyAssignment(n) && /^(error|warning|reason)$/.test(n.name.getText(sf))) texts = textsOf(n.initializer);
        if (src.kinds.includes('error') && ts.isNewExpression(n) && /Error$/.test(n.expression.getText(sf))) texts = textsOf(n.arguments?.[0]);
        if (src.kinds.includes('return') && ts.isReturnStatement(n)) texts = textsOf(n.expression);
        for (const t of texts) {
          const at = `${src.file}:${sf.getLineAndCharacterOfPosition(t.getStart(sf)).line + 1}`;
          for (const text of samplesOf(t)) out.set(`${at} ${text}`, { at, text });
        }
      });
    }
  }
  return [...out.values()];
}

const SENTENCES = collect();
const fallback = server.fallback as Record<string, unknown>;

// What the page would draw for `text`. Covered: every line is a dictionary sentence, the first one is not the
// label that stands in front of text shown as sent, and nothing is shown as sent but a run-time value (ANY).
function linesFor(text: string): { msg?: unknown; detail?: string }[] {
  const out = (serverText.readinessDetail as (raw: string, lang: 'th') => unknown)(text, 'th');
  return Array.isArray(out) ? out : out ? [out] : [];
}
const sentAsIs = (text: string): string[] => linesFor(text).flatMap((l) => (l.detail === undefined || l.detail === ANY ? [] : [l.detail]));
function covered(text: string): boolean {
  const lines = linesFor(text);
  return lines.length > 0 && lines[0].msg !== undefined && lines[0].msg !== fallback.diagnostic
    && lines.every((l) => l.msg !== undefined && l.msg !== fallback.sentence) && sentAsIs(text).length === 0;
}

// ---- text a sentence carries inside it ------------------------------------------------------------------------
// A slot: a run-time value of a sentence that the page shows as sent (`detail`). Found by putting a marker where
// each ANY stands and looking for it in what the page would draw.
interface Slot { at: string; text: string; fill: (inner: string) => string }
const MARKER = 'zq-exception-zq';
const SLOTS: Slot[] = SENTENCES.flatMap((s) => [...s.text].flatMap((ch, i): Slot[] => {
  if (ch !== ANY) return [];
  const fill = (inner: string) => `${s.text.slice(0, i)}${inner}${s.text.slice(i + 1)}`;
  return linesFor(fill(MARKER)).some((l) => l.detail === MARKER) ? [{ at: s.at, text: s.text, fill }] : [];
}));
// What may ride in a slot: every collected sentence. A whole multi-part `manifest` warning is left out, since it
// is the outermost string of its check and is never carried by another.
const { MANIFEST_WARNING } = serverText;
const CARRIED = SENTENCES.filter((s) => !(s.text.startsWith(MANIFEST_WARNING.prefix) && s.text.includes(MANIFEST_WARNING.sep)));

beforeEach(() => {
  apiFetch.mockReset();
  localStorage.clear();
  document.documentElement.removeAttribute('lang');
});

describe('the sentences rimpl and the backend write for /admin/ai-readiness', () => {
  it('are collected from every source that writes one', () => {
    expect(providerFiles.length).toBeGreaterThanOrEqual(5);
    const files = new Set(SENTENCES.map((s) => s.at.split(':')[0]));
    for (const file of [
      'rimpl/src/services/ai.js', 'rimpl/src/services/manifest.js', MANIFEST_LIB, 'rimpl/src/routes/health.js',
      `${PROVIDERS_DIR}/local-factory.js`, `${PROVIDERS_DIR}/anthropic.js`, `${PROVIDERS_DIR}/openai-embed.js`,
      'backend/src/services/rimpl-client.js', 'backend/src/lib/db-helpers.js',
    ]) expect(files).toContain(file);
    expect(SENTENCES.length).toBeGreaterThanOrEqual(40);
    // The collector reads through a template's choices: a list joined into one warning, a reason a helper
    // returns, a default label, a word chosen by a condition.
    const texts = SENTENCES.map((s) => s.text);
    for (const text of [
      `provider "${ANY}" returns ${ANY} dimensions; the document corpus is ${ANY}. Re-embed the corpus before switching, or set RAG_EMBED_DIM.`,
      `local-only mode (CLICS_LOCAL_ONLY) refuses "${ANY}": only the on-prem models may serve`,
      `"${ANY}" is not a known embedding provider`,
      `"${ANY}" is not a known provider`,
      `model manifest: ${ANY} live value(s) differ from the manifest (declared target or code defaults) — see manifest.drift`,
      `model manifest: could not be evaluated (${ANY})`,
      `served context ${ANY} is below the required minimum ${ANY} — a creditable PLE transcript (C3 >= 10,000 tokens) cannot be evaluated at this size`,
      `model "${ANY}" not served (available: ${ANY})`,
      `API key rejected (401) — ${ANY}`,
      'Anthropic client not constructible',
      'OPENAI_API_KEY not set (RAG retrieval disabled)',
      `local AI ${ANY} ${ANY}: ${ANY}`,
      `RIMPL provider probe returned ${ANY}`,
      'Internal server error',
      // rimpl/src/lib/manifest.js: readManifest()'s findings and the TypeErrors, whatever constructor throws them.
      'not JSON',
      'its sha256 is not the hash of its content',
      // (`at` is read as its default, the root path `$`.)
      `$: ${ANY} is not a finite number`,
      `$: a ${ANY} is not JSON`,
      'declared: must be an object',
      `declared: unknown key "${ANY}" (allowed: ${ANY})`,
      `declared.providers: "${ANY}" is not a purpose (${ANY})`,
      `declared.providers.${ANY}: "${ANY}" is not a provider (${ANY})`,
      `declared.providers.${ANY}: "${ANY}" may not serve ${ANY}`,
      `declared.${ANY}: unknown key "${ANY}" (allowed: ${ANY})`,
      `$: looks like an address or a key — declared values appear in the drift report on the unauthenticated /health/deep, so it may carry neither`,
    ]) expect(texts).toContain(text);
    // Every `new <Name>Error(` of that file with text in it is read, not only `new Error(`.
    const thrown = fs.readFileSync(path.join(REPO, MANIFEST_LIB), 'utf8').split('\n').filter((l) => /new \w*Error\(['`]/.test(l)).length;
    expect(thrown).toBeGreaterThanOrEqual(9);
    expect(new Set(SENTENCES.filter((s) => s.at.startsWith(`${MANIFEST_LIB}:`)).map((s) => s.at)).size).toBeGreaterThanOrEqual(thrown + 2);
    // All five manifest findings at once, as rimpl joins them.
    expect(texts.some((t) => t.startsWith('model manifest: rimpl/src/model-manifest.json is missing from this build; ') && t.endsWith('see manifest.drift'))).toBe(true);
  });

  it('each have a dictionary entry: none is shown as sent', () => {
    expect(SENTENCES.filter((s) => !covered(s.text)).map((s) => `${s.at}  ${s.text}`)).toEqual([]);
  });

  it('none is shown as sent inside a sentence that carries it', () => {
    // The slots this page has today: an SDK's message, a response body, and the `manifest` warning's parentheses.
    const carriers = new Set(SLOTS.map((s) => s.text));
    for (const text of [
      `API key rejected (401) — ${ANY}`,
      `local AI ${ANY} ${ANY}: ${ANY}`,
      `model manifest: rimpl/src/model-manifest.json is invalid (${ANY})`,
      `model manifest: this build could not compute its own manifest (${ANY})`,
      `model manifest: could not be evaluated (${ANY})`,
    ]) expect(carriers).toContain(text);
    expect(CARRIED.length).toBeGreaterThanOrEqual(50);
    const shown = SLOTS.flatMap((slot) => CARRIED.flatMap((inner) => {
      const text = slot.fill(inner.text);
      const sent = sentAsIs(text);
      const unworded = linesFor(text).some((l) => l.msg === fallback.sentence);
      return sent.length || unworded ? [`${slot.at} carrying ${inner.at}  ${text}  ->  shown as sent: ${JSON.stringify(sent)}`] : [];
    }));
    expect(shown).toEqual([]);
  });

  it('a sentence that carries nothing (an empty body, an empty message) is still its dictionary line', () => {
    // Twice: as rimpl writes it (the separator, then nothing) and as a proxy or a log may trim it.
    const empty = SLOTS.flatMap((slot) => [slot.fill(''), slot.fill('').trim()].flatMap((text) =>
      (covered(text) && linesFor(text).length === linesFor(slot.text).length - 1 ? [] : [`${slot.at}  ${JSON.stringify(text)}`])));
    expect(empty).toEqual([]);
  });

  it('are worded in both languages, with their values', () => {
    const { readinessDetail, MANIFEST_WARNING } = serverText;
    expect(readinessDetail('provider "local" returns 1024 dimensions; the document corpus is 1536. Re-embed the corpus before switching, or set RAG_EMBED_DIM.', 'th'))
      .toEqual([{ msg: server.readiness.dimMismatch, vars: { provider: 'local', got: '1024', want: '1536' } }]);
    // A sentence that carries an exception's text: the sentence, then the text behind the diagnostic label.
    expect(readinessDetail('API key rejected (401) — invalid x-api-key', 'en'))
      .toEqual([{ msg: server.readiness.keyRejected }, { msg: server.fallback.diagnostic, detail: 'invalid x-api-key' }]);
    expect(readinessDetail('local tutor AI 503 Service Unavailable: {"detail":"loading"}', 'th'))
      .toEqual([{ msg: server.readiness.httpStatus, vars: { label: 'local tutor AI', status: '503', statusText: 'Service Unavailable' } }, { msg: server.fallback.diagnostic, detail: '{"detail":"loading"}' }]);
    // The manifest warning is several sentences in one string; an exception's text may hold the separator.
    expect(readinessDetail(`${MANIFEST_WARNING.prefix}rimpl/src/model-manifest.json is invalid (bad json; line 3); 4 live value(s) differ from the manifest (declared target or code defaults) — see manifest.drift`, 'th'))
      .toEqual([
        { msg: server.readiness.manifestInvalid }, { msg: server.fallback.diagnostic, detail: 'bad json; line 3' },
        { msg: server.readiness.manifestDrift, vars: { n: '4' } },
      ]);
    // A part rimpl does not word: the whole warning is a diagnostic, never half of it.
    expect(readinessDetail(`${MANIFEST_WARNING.prefix}something new; 4 live value(s) differ from the manifest (declared target or code defaults) — see manifest.drift`, 'th'))
      .toEqual([{ msg: server.fallback.diagnostic, detail: `${MANIFEST_WARNING.prefix}something new; 4 live value(s) differ from the manifest (declared target or code defaults) — see manifest.drift` }]);
    expect(fs.readFileSync(path.join(REPO, MANIFEST_WARNING.file), 'utf8')).toContain(MANIFEST_WARNING.from);
    // What the parentheses hold when rimpl worded it (lib/manifest.js): a dictionary line in either language,
    // its values kept as values.
    const invalid = (inner: string) => `${MANIFEST_WARNING.prefix}rimpl/src/model-manifest.json is invalid (${inner})`;
    for (const lang of ['th', 'en'] as const) {
      expect(readinessDetail(invalid('its sha256 is not the hash of its content'), lang)).toEqual([{ msg: server.readiness.manifestInvalid }, { msg: server.readiness.manifestShaMismatch }]);
      expect(readinessDetail(invalid('not JSON'), lang)).toEqual([{ msg: server.readiness.manifestInvalid }, { msg: server.readiness.manifestNotJson }]);
      expect(readinessDetail(invalid('$.expected.code.decoding.chat.temperature: NaN is not a finite number'), lang))
        .toEqual([{ msg: server.readiness.manifestInvalid }, { msg: server.readiness.manifestNotFinite, vars: { at: '$.expected.code.decoding.chat.temperature', value: 'NaN' } }]);
      expect(readinessDetail(`${MANIFEST_WARNING.prefix}this build could not compute its own manifest (declared: unknown key "x" (allowed: notes, target, providers)); 2 live value(s) differ from the manifest (declared target or code defaults) — see manifest.drift`, lang))
        .toEqual([
          { msg: server.readiness.manifestNoCode },
          { msg: server.readiness.declaredUnknownKey, vars: { at: 'declared', key: 'x', allowed: 'notes, target, providers' } },
          { msg: server.readiness.manifestDrift, vars: { n: '2' } },
        ]);
      expect(readinessDetail(`${MANIFEST_WARNING.prefix}could not be evaluated (declared.providers.embed: "local" may not serve embed)`, lang))
        .toEqual([{ msg: server.readiness.manifestNotEvaluated }, { msg: server.readiness.declaredMayNotServe, vars: { purpose: 'embed', provider: 'local' } }]);
      // The control: the OS's own text is still shown as sent, behind the label.
      expect(readinessDetail(invalid("ENOENT: no such file or directory, open 'x'"), lang))
        .toEqual([{ msg: server.readiness.manifestInvalid }, { msg: server.fallback.diagnostic, detail: "ENOENT: no such file or directory, open 'x'" }]);
      // Nothing after the separator: the sentence alone.
      expect(readinessDetail('local AI 502 Bad Gateway: ', lang)).toEqual([{ msg: server.readiness.httpStatus, vars: { label: 'local AI', status: '502', statusText: 'Bad Gateway' } }]);
      expect(readinessDetail('API key rejected (401) — ', lang)).toEqual([{ msg: server.readiness.keyRejected }]);
      expect(readinessDetail(invalid(''), lang)).toEqual([{ msg: server.readiness.manifestInvalid }]);
    }
    for (const m of Object.values(server.readiness)) {
      expect(hasThai(m.th)).toBe(true);
      expect(hasThai(m.en)).toBe(false);
    }
  });

  it('an exception’s own text is shown as sent behind the label, cut to the reader’s language', () => {
    const { readinessDetail } = serverText;
    expect(readinessDetail('', 'en')).toBeNull();
    expect(readinessDetail(null, 'th')).toBeNull();
    for (const lang of ['th', 'en'] as const) {
      expect(readinessDetail('connect ECONNREFUSED 10.0.0.5:8000', lang)).toEqual([{ msg: server.fallback.diagnostic, detail: 'connect ECONNREFUSED 10.0.0.5:8000' }]);
    }
    expect(readinessDetail('เชื่อมต่อไม่ได้', 'th')).toEqual([{ msg: server.fallback.diagnostic, detail: 'เชื่อมต่อไม่ได้' }]);
    // Thai never reaches an English page: a stacked message is cut, Thai alone becomes the fallback line.
    expect(readinessDetail('เชื่อมต่อไม่ได้ / Cannot connect', 'en')).toEqual([{ msg: server.fallback.diagnostic, detail: 'Cannot connect' }]);
    expect(readinessDetail('เชื่อมต่อไม่ได้', 'en')).toEqual([{ msg: server.fallback.sentence }]);
    expect(readinessDetail('API key rejected (401) — กุญแจไม่ถูกต้อง', 'en')).toEqual([{ msg: server.readiness.keyRejected }, { msg: server.fallback.sentence }]);
  });
});

describe('/admin/ai-readiness given every collected sentence', () => {
  const EXCEPTION = 'connect ECONNREFUSED 10.0.0.5:8000';
  // Each sentence in each field the page draws: a check's error and warning, the embedding reason.
  const body = () => ({
    reachable: true,
    checks: Object.fromEntries([
      ...SENTENCES.map((s, i): [string, unknown] => [`e${i}`, { status: 'down', error: s.text }]),
      ...SENTENCES.map((s, i): [string, unknown] => [`w${i}`, { status: 'warn', warning: s.text }]),
      ['thrown', { status: 'down', error: EXCEPTION }],
    ]),
    models: null, routing: null,
    embedding: { provider: 'local', model: 'bge-m3', fit: false, dimension: null, required: null, reason: SENTENCES[0].text },
    model_lock: { status: 'unknown', error: 'Internal server error' },
  });
  const mount = async () => {
    apiFetch.mockResolvedValue(body());
    const view = render(<AiReadinessPage />);
    await screen.findByText('thrown');
    return view;
  };
  // Long enough to be a sentence rimpl worded, not a value the page shows anyway.
  const worded = SENTENCES.map((s) => s.text).filter((t) => t.split(' ').length >= 4);

  it('in Thai shows none of them as sent, and marks nothing as stored content', async () => {
    const { container } = await mount();
    expect(worded.length).toBeGreaterThanOrEqual(25);
    expect(worded.filter((t) => (container.textContent ?? '').includes(t))).toEqual([]);
    expect(container.querySelectorAll('[data-content]')).toHaveLength(0);
    // The exception is there as sent, in its own element, behind the dictionary's label.
    const sent = [...container.querySelectorAll('[data-server-detail]')].filter((el) => el.textContent === EXCEPTION);
    expect(sent).toHaveLength(1);
    expect(sent[0].closest('[data-content]')).toBeNull();
    expect(sent[0].parentElement?.textContent).toBe(`${server.fallback.diagnostic.th} ${EXCEPTION}`);
  });

  it('in English shows no Thai, marks nothing as stored content, and follows a switch', async () => {
    setLang('en');
    const { container } = await mount();
    expect(hasThai(container.textContent ?? '')).toBe(false);
    expect(container.querySelectorAll('[data-content]')).toHaveLength(0);
    expect(screen.getAllByText(server.readiness.internalError.en).length).toBeGreaterThan(0);
    act(() => setLang('th'));
    await waitFor(() => expect(screen.getAllByText(server.readiness.internalError.th).length).toBeGreaterThan(0));
    expect(worded.filter((t) => (container.textContent ?? '').includes(t))).toEqual([]);
  });
});

// ---- the browser gates' stand-in bodies ------------------------------------------------------------------------
// scripts/readability and scripts/conventions draw the dashboard with stub bodies. A made-up sentence there is
// one the dictionary does not know, so the gate would measure the fallback line instead of the page.
describe('the stand-in bodies of the browser gates carry the server’s own sentences', () => {
  const retention = fs.readFileSync(path.join(REPO, 'backend/src/services/retention.js'), 'utf8');
  const { iccInterpretation, kappaInterpretation, verdictWhy, spreadWhy, interAuditorNote } = serverText;
  const knownTo = (lookups: ((raw: string) => { msg: unknown })[], text: string) => lookups.some((l) => l(text).msg !== fallback.sentence);
  const KNOWN: Record<string, (text: string) => boolean> = {
    interpretation: (text) => knownTo([iccInterpretation, kappaInterpretation], text),
    // A verdict's or the spread gate's reason, or a retention row's, which the page words by its table.
    why: (text) => knownTo([verdictWhy, spreadWhy], text) || retention.includes(`why: '${text}'`),
    inter_auditor_note: (text) => knownTo([interAuditorNote], text),
  };

  it.each(['scripts/readability/fixtures.mjs', 'scripts/conventions/fixtures/dashboard.mjs'])('%s', (file) => {
    const sf = parse(file);
    const seen: string[] = [];
    const unknown: string[] = [];
    walk(sf, (n) => {
      if (!ts.isPropertyAssignment(n)) return;
      const known = KNOWN[n.name.getText(sf)];
      if (!known) return;
      for (const t of textsOf(n.initializer).flatMap(samplesOf)) {
        seen.push(t);
        if (!known(t)) unknown.push(`${file}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}  ${t}`);
      }
    });
    expect(seen.length).toBeGreaterThanOrEqual(10);
    expect(unknown).toEqual([]);
  });
});

// ---- the content marker is for stored content only ------------------------------------------------------------
// `data-content` (lib/i18n/content.ts contentProps) tells the language scans to skip an element. Text the server
// writes is interface text, so marking it hides it from the very check that reads the interface. Read from the
// source of every page and component: no contentProps() call and no data-content attribute may name a field
// the server writes a sentence into, or a value the same file hands to a lib/server-text.ts lookup.
describe('the content marker is never put on server-written text', () => {
  const SERVER_FIELD = /\.(error|warning|why|interpretation|inter_auditor_note|detail|raw|message)\b|\bembedding\??\.reason\b/;
  const LOOKUPS = new Set(Object.entries(serverText).filter(([, v]) => typeof v === 'function').map(([k]) => k));

  function sources(dir: string, out: string[] = []): string[] {
    for (const e of fs.readdirSync(path.join(DASH, dir), { withFileTypes: true })) {
      if (e.isDirectory()) sources(path.join(dir, e.name), out);
      else if (/\.tsx?$/.test(e.name)) out.push(path.join(dir, e.name));
    }
    return out;
  }

  // What `src` marks: [where, the expression marked].
  function marked(file: string, src: string): [string, string][] {
    const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const at = (n: ts.Node) => `${file}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`;
    const looked = new Set<string>();
    const out: [string, string][] = [];
    walk(sf, (n) => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && LOOKUPS.has(n.expression.text) && n.arguments[0]) looked.add(n.arguments[0].getText(sf));
    });
    walk(sf, (n) => {
      if (ts.isCallExpression(n) && n.expression.getText(sf) === 'contentProps' && n.arguments[0]) out.push([at(n), n.arguments[0].getText(sf)]);
      // A bare attribute marks the element it is on: what that element draws.
      if (ts.isJsxAttribute(n) && n.name.getText(sf) === 'data-content') {
        const tag = n.parent.parent;
        out.push([at(n), (ts.isJsxOpeningElement(tag) ? tag.parent : tag).getText(sf)]);
      }
    });
    return out.filter(([, expr]) => SERVER_FIELD.test(expr) || looked.has(expr));
  }

  const files = [...sources('app'), ...sources('components')];

  it('in any page or component', () => {
    expect(files.length).toBeGreaterThan(60);
    const all = files.map((f) => fs.readFileSync(path.join(DASH, f), 'utf8'));
    // The scan sees the marker where it is used today.
    expect(all.filter((src) => src.includes('contentProps(')).length).toBeGreaterThan(10);
    expect(files.flatMap((f, i) => marked(f, all[i])).map(([where, expr]) => `${where}  ${expr}`)).toEqual([]);
  });

  it('and the scan reports the shapes it is there to catch', () => {
    const page = (jsx: string) => `import { contentProps } from '@/lib/i18n/content';\nexport function P({ d, c, lang }) { return ${jsx}; }\n`;
    // The readiness page as it was: an unknown server sentence drawn as sent and marked.
    expect(marked('x.tsx', page('<p {...contentProps(d.raw, lang)}>{d.raw}</p>'))).toEqual([['x.tsx:2', 'd.raw']]);
    expect(marked('x.tsx', page('<p {...contentProps(c.warning, lang)}>{c.warning}</p>'))).toHaveLength(1);
    expect(marked('x.tsx', page('<p {...contentProps(data.embedding.reason, lang)}>{data.embedding.reason}</p>'))).toHaveLength(1);
    expect(marked('x.tsx', page('<p data-content>{c.error}</p>'))).toHaveLength(1);
    // A value the file also hands to a lookup is server-written, whatever it is called.
    expect(marked('x.tsx', page('<p {...contentProps(note, lang)}>{t(verdictWhy(note).msg)}</p>'))).toEqual([['x.tsx:2', 'note']]);
    // Stored content stays marked.
    expect(marked('x.tsx', page('<p {...contentProps(d.full_name_th, lang)}>{d.full_name_th}</p>'))).toEqual([]);
    expect(marked('x.tsx', page('<input data-content value={d.full_name_th} />'))).toEqual([]);
  });
});

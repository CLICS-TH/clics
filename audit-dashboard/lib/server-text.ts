// Interface sentences the server writes (lib/i18n/messages/server.ts), found again on the page.
//
// A page never prints such a sentence as sent: the server words it in one language, and one of them quotes the
// Thai consent form. Each lookup here returns a dictionary entry (a `Msg` and its values) that the page draws
// with t(), so it follows a language switch like any other label.
//
// Fail closed: a sentence this file does not know is not shown. The reader gets a line that says the page has
// no wording for it, in their language. The one exception is the readiness page's diagnostics (an exception's
// own text, from a library or a provider): see readinessDetail. __tests__/server-sentences.test.tsx collects
// every sentence rimpl and the backend write into those fields and fails when one has no rule here, or when one
// would be shown as sent inside another.
import { server } from './i18n/messages/server';
import { hasThai } from './i18n/thai';
import { localizeServerMessage } from './server-message';
import type { Vars } from './i18n/format';
import type { Lang, Msg } from './i18n/types';

/**
 * One line to draw: `t(line.msg, line.vars)`. `detail` is an exception's own text (a library's, a provider's or
 * the OS's, never a sentence rimpl or the backend words), shown as sent after the line (which is then the label
 * for it), in its own element and never marked as stored content.
 */
export interface ServerLine { msg: Msg; vars?: Vars; detail?: string }

// How a sentence is recognised: `is` is the whole sentence; `re` matches a sentence the server builds around
// values, whose groups are named, in order, by `names`. `from` is the piece of source text the sentence is
// built from, which __tests__/server-text.test.tsx looks for in `file`. `detail` marks the group after the named
// ones as text the sentence carries inside it (`${loaded.error}`, `${lastError.message}`, a response body). It is
// looked up like any sentence (readinessDetail), and only text nobody here worded is shown as sent, behind a
// label. The group may be empty: the sentence then stands alone.
interface Rule { is?: string; re?: RegExp; names?: readonly string[]; detail?: true; msg: Msg; from: string }
export interface RuleSet { file: string; rules: readonly Rule[] }

const ICC_JS = 'backend/src/services/icc.js';
const SUPERADMIN_JS = 'backend/src/routes/superadmin.js';
const AI_JS = 'rimpl/src/services/ai.js';
const MANIFEST_JS = 'rimpl/src/services/manifest.js';
const MANIFEST_LIB_JS = 'rimpl/src/lib/manifest.js';
const HEALTH_JS = 'rimpl/src/routes/health.js';
const LOCAL_JS = 'rimpl/src/services/providers/local-factory.js';
const ANTHROPIC_JS = 'rimpl/src/services/providers/anthropic.js';
const OPENAI_EMBED_JS = 'rimpl/src/services/providers/openai-embed.js';

// rimpl's `manifest` warning is one string: this prefix, then one or more of the manifestParts sentences joined
// by `sep` (services/manifest.js health(), routes/health.js).
export const MANIFEST_WARNING = {
  file: MANIFEST_JS,
  prefix: 'model manifest: ',
  sep: '; ',
  from: "warning: `model manifest: ${reasons.join('; ')}`",
} as const;

export const SERVER_SENTENCES = {
  icc: [
    {
      file: ICC_JS,
      rules: [
        { is: 'Excellent', msg: server.icc.excellent, from: "'Excellent'" },
        { is: 'Very Good', msg: server.icc.veryGood, from: "'Very Good'" },
        { is: 'Good', msg: server.icc.good, from: "'Good'" },
        { is: 'Below target (< 0.75)', msg: server.icc.belowTarget, from: "'Below target (< 0.75)'" },
        { is: 'Insufficient variance (identical scores)', msg: server.icc.insufficientVariance, from: "'Insufficient variance (identical scores)'" },
      ],
    },
    {
      file: SUPERADMIN_JS,
      rules: [
        { is: 'Only 1 PLE has more than one auditor — inter-auditor agreement is not estimable yet', msg: server.icc.oneMultiRated, from: "'Only 1 PLE has more than one auditor — inter-auditor agreement is not estimable yet'" },
        { is: 'No PLE has more than one auditor yet', msg: server.icc.noMultiRated, from: "'No PLE has more than one auditor yet'" },
      ],
    },
  ],
  interAuditorNote: [
    {
      file: SUPERADMIN_JS,
      rules: [
        {
          is: 'ICC(1,1) assumes auditors are drawn per PLE (rater nested in subject) and is the conservative reading. ICC(A,k) assumes a fixed panel scoring every PLE. Report the one matching how assignment actually ran, and say which.',
          msg: server.icc.interAuditorNote,
          from: "inter_auditor_note: 'ICC(1,1) assumes auditors are drawn per PLE (rater nested in subject) and is the conservative reading. ICC(A,k) assumes a fixed panel scoring every PLE. Report the one matching how assignment actually ran, and say which.'",
        },
      ],
    },
  ],
  verdict: [
    {
      file: ICC_JS,
      rules: [
        { is: 'no estimate — too few pairs, or no variance between them', msg: server.verdict.noEstimate, from: "why: 'no estimate — too few pairs, or no variance between them'" },
        { re: /^(\d+) pairs cannot support a confidence interval$/, names: ['n'], msg: server.verdict.tooFewPairs, from: 'why: `${n} pairs cannot support a confidence interval`' },
        { re: /^the whole interval is at or above (-?[\d.]+)$/, names: ['threshold'], msg: server.verdict.wholeAbove, from: 'why: `the whole interval is at or above ${threshold}`' },
        { re: /^the whole interval is below (-?[\d.]+)$/, names: ['threshold'], msg: server.verdict.wholeBelow, from: 'why: `the whole interval is below ${threshold}`' },
        { re: /^the interval spans (-?[\d.]+) — more pairs are needed to decide$/, names: ['threshold'], msg: server.verdict.spans, from: 'why: `the interval spans ${threshold} — more pairs are needed to decide`' },
      ],
    },
  ],
  kappa: [
    {
      file: 'backend/src/services/kappa.js',
      rules: [
        { is: 'Almost perfect', msg: server.kappa.almostPerfect, from: "'Almost perfect'" },
        { is: 'Substantial', msg: server.kappa.substantial, from: "'Substantial'" },
        { is: 'Moderate', msg: server.kappa.moderate, from: "'Moderate'" },
        { is: 'Fair', msg: server.kappa.fair, from: "'Fair'" },
        { is: 'Slight', msg: server.kappa.slight, from: "'Slight'" },
        { is: 'Worse than chance', msg: server.kappa.worseThanChance, from: "'Worse than chance'" },
        { is: 'Undefined (all ratings in one category — no chance-corrected signal)', msg: server.kappa.oneCategory, from: "interpretation: 'Undefined (all ratings in one category — no chance-corrected signal)'" },
      ],
    },
  ],
  spread: [
    {
      file: 'backend/src/services/rater-spread.js',
      rules: [
        { is: 'no episode has two or more raters, so single-rating error cannot be measured from this corpus', msg: server.spread.noMultiRated, from: "'no episode has two or more raters, so single-rating error cannot be measured from this corpus'" },
        { is: 'too few multi-rated episodes to estimate rater error', msg: server.spread.tooFew, from: "'too few multi-rated episodes to estimate rater error'" },
        { is: 'raters of the same episode agree exactly — error variance is 0, so no spread requirement follows', msg: server.spread.exactAgreement, from: "why: 'raters of the same episode agree exactly — error variance is 0, so no spread requirement follows'" },
      ],
    },
  ],
  // Every sentence that reaches /admin/ai-readiness: a check's `warning` or `error`, the embedding probe's
  // `reason`, the request's own `error` and the lock verdict's `error`.
  readiness: [
    {
      file: AI_JS,
      rules: [
        // readiness(): the findings and refusals it words itself.
        { re: /^CHAT_FAILOVER_PROVIDER="([^"]*)" is refused by local-only mode: chat never fails over to it$/, names: ['provider'], msg: server.readiness.failoverRefused, from: 'warning: `CHAT_FAILOVER_PROVIDER="${failover}" is refused by local-only mode: chat never fails over to it`' },
        { re: /^local-only mode refuses "([^"]*)" for embed: retrieval is skipped on every turn$/, names: ['provider'], msg: server.readiness.embedRefused, from: 'warning: `local-only mode refuses "${embedProviderName()}" for embed: retrieval is skipped on every turn`' },
        {
          is: 'local-tutor is configured to the same endpoint and model as local (the evaluator): LOCAL_TUTOR_AI_BASE_URL + LOCAL_TUTOR_AI_MODEL equal LOCAL_AI_BASE_URL + LOCAL_AI_MODEL, so the tutor and the evaluator are one model artifact (CCME R3 requires two)',
          msg: server.readiness.sameArtifact,
          from: "warning: 'local-tutor is configured to the same endpoint and model as local (the evaluator): LOCAL_TUTOR_AI_BASE_URL + LOCAL_TUTOR_AI_MODEL equal LOCAL_AI_BASE_URL + LOCAL_AI_MODEL, so the tutor and the evaluator are one model artifact (CCME R3 requires two)'",
        },
        { re: /^"([^"]*)" cannot serve "([^"]*)" — it serves only (.*)$/, names: ['provider', 'purpose', 'serves'], msg: server.readiness.cannotServe, from: "error: `\"${name}\" cannot serve \"${purpose}\" — it serves only ${PROVIDER_PURPOSES[name].join(', ')}`" },
        { re: /^local-only mode refuses "([^"]*)" for "([^"]*)"$/, names: ['provider', 'purpose'], msg: server.readiness.localOnlyRefuses, from: 'error: `local-only mode refuses "${name}" for "${purpose}"`' },
        { is: 'local-only mode: app_settings has not been readable since start, so every purpose refuses', msg: server.readiness.settingsCold, from: "error: 'local-only mode: app_settings has not been readable since start, so every purpose refuses'" },
        { re: /^unknown provider "([^"]*)"$/, names: ['provider'], msg: server.readiness.unknownProvider, from: 'error: `unknown provider "${name}"`' },
        // probeProvider(): the verdict's `reason` (the embedding probe on this page).
        { re: /^"([^"]*)" is not a known provider$/, names: ['provider'], msg: server.readiness.notKnownProvider, from: "reason: `\"${name}\" is not a known ${purpose === EMBED_PURPOSE ? 'embedding ' : ''}provider`" },
        { re: /^"([^"]*)" is not a known embedding provider$/, names: ['provider'], msg: server.readiness.notKnownEmbedProvider, from: "reason: `\"${name}\" is not a known ${purpose === EMBED_PURPOSE ? 'embedding ' : ''}provider`" },
        { re: /^local-only mode \(CLICS_LOCAL_ONLY\) refuses "([^"]*)": only the on-prem models may serve$/, names: ['provider'], msg: server.readiness.localOnlyProbe, from: 'reason: `local-only mode (CLICS_LOCAL_ONLY) refuses "${name}": only the on-prem models may serve`' },
        { is: 'provider reported not ready', msg: server.readiness.notReady, from: "reason: c?.error || 'provider reported not ready'" },
        { re: /^provider "([^"]*)" cannot embed$/, names: ['provider'], msg: server.readiness.cannotEmbed, from: 'reason: `provider "${name}" cannot embed`' },
        {
          re: /^provider "([^"]*)" returns (\S+) dimensions; the document corpus is (\S+)\. Re-embed the corpus before switching, or set RAG_EMBED_DIM\.$/,
          names: ['provider', 'got', 'want'],
          msg: server.readiness.dimMismatch,
          from: 'reason: `provider "${name}" returns ${got} dimensions; the document corpus is ${want}. Re-embed the corpus before switching, or set RAG_EMBED_DIM.`',
        },
      ],
    },
    {
      file: HEALTH_JS,
      rules: [
        { re: /^timeout after (\d+)ms$/, names: ['ms'], msg: server.readiness.timeoutAfter, from: 'new Error(`timeout after ${ms}ms`)' },
      ],
    },
    {
      file: ANTHROPIC_JS,
      rules: [
        { is: 'Anthropic client not constructible', msg: server.readiness.anthropicClient, from: "error: keyPresent ? 'Anthropic client not constructible' : 'ANTHROPIC_API_KEY not set'" },
        // servingCheck(): `${reason} — ${lastError.message}`, the reason one of cannotServe()'s four. The SDK's
        // message may be empty.
        { re: /^API key rejected \(401\) —\s*([\s\S]*)$/, detail: true, msg: server.readiness.keyRejected, from: "return 'API key rejected (401)'" },
        { re: /^API key forbidden \(403\) —\s*([\s\S]*)$/, detail: true, msg: server.readiness.keyForbidden, from: "return 'API key forbidden (403)'" },
        { re: /^payment required \(402\) —\s*([\s\S]*)$/, detail: true, msg: server.readiness.paymentRequired, from: "return 'payment required (402)'" },
        { re: /^account cannot pay for requests \(400\) —\s*([\s\S]*)$/, detail: true, msg: server.readiness.cannotPay, from: "return 'account cannot pay for requests (400)'" },
      ],
    },
    {
      file: OPENAI_EMBED_JS,
      rules: [
        { is: 'OPENAI_API_KEY not set (RAG retrieval disabled)', msg: server.readiness.openaiKeyNotSet, from: "error: 'OPENAI_API_KEY not set (RAG retrieval disabled)'" },
        { re: /^Embedding failed \((\d+)\)$/, names: ['status'], msg: server.readiness.embeddingFailed, from: '`Embedding failed (${res.status})`' },
        { is: 'Embedding response carried no vector', msg: server.readiness.embedNoVector, from: "new Error('Embedding response carried no vector')" },
      ],
    },
    {
      file: LOCAL_JS,
      rules: [
        // Also the cloud providers' `<NAME>_API_KEY not set`.
        { re: /^([A-Z0-9][A-Z0-9_]*) not set$/, names: ['name'], msg: server.readiness.envNotSet, from: 'error: !baseUrl ? `${envPrefix}BASE_URL not set` : `${envPrefix}MODEL not set`' },
        { is: '/models returned 200 but enumerated no models', msg: server.readiness.noModels, from: "error: '/models returned 200 but enumerated no models'" },
        { re: /^model "([^"]*)" not served \(available: ([\s\S]*)\)$/, names: ['model', 'available'], msg: server.readiness.modelNotServed, from: "error: `model \"${model}\" not served (available: ${served.slice(0, 5).join(', ')})`" },
        {
          re: /^served context (\S+) is below the required minimum (\S+) — a creditable PLE transcript \(C3 >= 10,000 tokens\) cannot be evaluated at this size$/,
          names: ['ctx', 'min'],
          msg: server.readiness.contextTooSmall,
          from: 'error: `served context ${ctx} is below the required minimum ${minContext} — a creditable PLE transcript (C3 >= 10,000 tokens) cannot be evaluated at this size`',
        },
        { re: /^([A-Z0-9][A-Z0-9_]*) is not set \(embed provider "([^"]*)" requires it\)$/, names: ['name', 'provider'], msg: server.readiness.embedEnvNotSet, from: 'new Error(`${envPrefix}BASE_URL is not set (embed provider "${name}" requires it)`)' },
        {
          re: /^([A-Z0-9][A-Z0-9_]*) is not set \(embed provider "([^"]*)" requires it — the chat model is usually not an embedding model\)$/,
          names: ['name', 'provider'],
          msg: server.readiness.embedModelNotSet,
          from: 'new Error(`${envPrefix}EMBED_MODEL is not set (embed provider "${name}" requires it — the chat model is usually not an embedding model)`)',
        },
        { re: /^(\S+) embeddings response carried no vector$/, names: ['provider'], msg: server.readiness.providerNoVector, from: 'new Error(`${name} embeddings response carried no vector`)' },
        // httpJson(): the server answered with an error status; what follows the colon is its own body, which
        // a proxy may leave empty.
        {
          re: /^(local(?: [a-z]+)? AI) (\d+) ([^:]*):\s*([\s\S]*)$/,
          names: ['label', 'status', 'statusText'],
          detail: true,
          msg: server.readiness.httpStatus,
          from: 'new Error(`${label} ${res.status} ${res.statusText}: ${detail.slice(0, 300)}`)',
        },
      ],
    },
    // lib/manifest.js: what rimpl puts in the parentheses of a `manifest` warning. readManifest()'s own two
    // findings, and the TypeErrors sortKeys() and validateDeclared() throw. `at` is a path into the file.
    {
      file: MANIFEST_LIB_JS,
      rules: [
        { is: 'not JSON', msg: server.readiness.manifestNotJson, from: "error: 'not JSON'" },
        { is: 'its sha256 is not the hash of its content', msg: server.readiness.manifestShaMismatch, from: "error: 'its sha256 is not the hash of its content'" },
        { re: /^([\s\S]+?): (\S+) is not a finite number$/, names: ['at', 'value'], msg: server.readiness.manifestNotFinite, from: 'new TypeError(`${at}: ${value} is not a finite number`)' },
        { re: /^([\s\S]+?): a (\S+) is not JSON$/, names: ['at', 'type'], msg: server.readiness.manifestNotJsonType, from: 'new TypeError(`${at}: a ${typeof value} is not JSON`)' },
        { is: 'declared: must be an object', msg: server.readiness.declaredNotObject, from: "new TypeError('declared: must be an object')" },
        {
          re: /^(declared): unknown key "([^"]*)" \(allowed: ([\s\S]*)\)$/,
          names: ['at', 'key', 'allowed'],
          msg: server.readiness.declaredUnknownKey,
          from: "new TypeError(`declared: unknown key \"${k}\" (allowed: ${DECLARED_KEYS.join(', ')})`)",
        },
        {
          re: /^(declared\.[^:]+): unknown key "([^"]*)" \(allowed: ([\s\S]*)\)$/,
          names: ['at', 'key', 'allowed'],
          msg: server.readiness.declaredUnknownKey,
          from: "new TypeError(`declared.${name}: unknown key \"${k}\" (allowed: ${INSTANCE_KEYS.join(', ')})`)",
        },
        {
          re: /^declared\.providers: "([^"]*)" is not a purpose \(([\s\S]*)\)$/,
          names: ['purpose', 'purposes'],
          msg: server.readiness.declaredNotPurpose,
          from: "new TypeError(`declared.providers: \"${purpose}\" is not a purpose (${POLICY.PURPOSES.join(', ')})`)",
        },
        {
          re: /^declared\.providers\.([^:]+): "([^"]*)" is not a provider \(([\s\S]*)\)$/,
          names: ['purpose', 'provider', 'providers'],
          msg: server.readiness.declaredNotProvider,
          from: "new TypeError(`declared.providers.${purpose}: \"${name}\" is not a provider (${POLICY.PROVIDER_NAMES.join(', ')})`)",
        },
        {
          re: /^declared\.providers\.([^:]+): "([^"]*)" may not serve \1$/,
          names: ['purpose', 'provider'],
          msg: server.readiness.declaredMayNotServe,
          from: 'new TypeError(`declared.providers.${purpose}: "${name}" may not serve ${purpose}`)',
        },
        {
          re: /^([\s\S]+?): looks like an address or a key — declared values appear in the drift report on the unauthenticated \/health\/deep, so it may carry neither$/,
          names: ['at'],
          msg: server.readiness.declaredUnsafe,
          from: 'new TypeError(`${at}: looks like an address or a key — declared values appear in the drift report on the unauthenticated /health/deep, so it may carry neither`)',
        },
      ],
    },
    {
      file: 'backend/src/services/rimpl-client.js',
      rules: [
        { re: /^RIMPL provider probe returned (\d+)$/, names: ['status'], msg: server.readiness.probeReturned, from: 'new Error(`RIMPL provider probe returned ${res.status}`)' },
      ],
    },
    {
      file: 'backend/src/lib/db-helpers.js',
      rules: [
        { is: 'Internal server error', msg: server.readiness.internalError, from: "return IS_PROD ? 'Internal server error' : msg;" },
      ],
    },
  ],
  // The sentences inside rimpl's `manifest` warning, after MANIFEST_WARNING.prefix. What three of them carry in
  // parentheses is a lib/manifest.js sentence (the readiness rules above) or a real exception's text.
  manifestParts: [
    {
      file: MANIFEST_JS,
      rules: [
        { is: 'rimpl/src/model-manifest.json is missing from this build', msg: server.readiness.manifestMissing, from: "reasons.push('rimpl/src/model-manifest.json is missing from this build')" },
        { re: /^rimpl\/src\/model-manifest\.json is invalid \(([\s\S]*)\)$/, detail: true, msg: server.readiness.manifestInvalid, from: 'reasons.push(`rimpl/src/model-manifest.json is invalid (${loaded.error})`)' },
        { re: /^this build could not compute its own manifest \(([\s\S]*)\)$/, detail: true, msg: server.readiness.manifestNoCode, from: 'reasons.push(`this build could not compute its own manifest (${codeError})`)' },
        {
          is: "the committed manifest is not what this build's code generates — regenerate it (node scripts/manifest/build.mjs)",
          msg: server.readiness.manifestStale,
          from: "reasons.push('the committed manifest is not what this build\\'s code generates — regenerate it (node scripts/manifest/build.mjs)')",
        },
        {
          re: /^(\d+) live value\(s\) differ from the manifest \(declared target or code defaults\) — see manifest\.drift$/,
          names: ['n'],
          msg: server.readiness.manifestDrift,
          from: 'reasons.push(`${r.drift.length} live value(s) differ from the manifest (declared target or code defaults) — see manifest.drift`)',
        },
      ],
    },
    {
      file: HEALTH_JS,
      rules: [
        { re: /^could not be evaluated \(([\s\S]*)\)$/, detail: true, msg: server.readiness.manifestNotEvaluated, from: 'warning: `model manifest: could not be evaluated (${e?.message || e})`' },
      ],
    },
  ],
} as const satisfies Record<string, readonly RuleSet[]>;

function find(raw: string | null | undefined, sets: readonly RuleSet[]): ServerLine | null {
  const s = (raw ?? '').trim();
  if (!s) return null;
  for (const set of sets) {
    for (const rule of set.rules as readonly Rule[]) {
      if (rule.is !== undefined) {
        if (rule.is === s) return { msg: rule.msg };
        continue;
      }
      const hit = rule.re?.exec(s);
      if (!hit) continue;
      const names = rule.names ?? [];
      const line: ServerLine = { msg: rule.msg };
      if (names.length) line.vars = Object.fromEntries(names.map((name, i) => [name, hit[i + 1]]));
      if (rule.detail && hit[names.length + 1]) line.detail = hit[names.length + 1];
      return line;
    }
  }
  return null;
}

const UNKNOWN: ServerLine = { msg: server.fallback.sentence };
const known = (raw: string | null | undefined, sets: readonly RuleSet[]): ServerLine => find(raw, sets) ?? UNKNOWN;

/** An ICC result's `interpretation`: a band, or why there is no estimate. */
export const iccInterpretation = (raw: string | null | undefined): ServerLine => known(raw, SERVER_SENTENCES.icc);
/** `inter_auditor_note` of GET /admin/icc. */
export const interAuditorNote = (raw: string | null | undefined): ServerLine => known(raw, SERVER_SENTENCES.interAuditorNote);
/** An ICC verdict's `why` (the three-way arms, the Model Lock gate). */
export const verdictWhy = (raw: string | null | undefined): ServerLine => known(raw, SERVER_SENTENCES.verdict);
/** A weighted kappa's `interpretation`. */
export const kappaInterpretation = (raw: string | null | undefined): ServerLine => known(raw, SERVER_SENTENCES.kappa);
/** The rater-spread gate's `why` when it cannot be measured. */
export const spreadWhy = (raw: string | null | undefined): ServerLine => known(raw, SERVER_SENTENCES.spread);

/** Why a retention target is cleared, or why a table is left alone, by the row's `table`. */
export function retentionReason(kind: 'target' | 'excluded', table: string): ServerLine {
  const group: Record<string, Msg> = kind === 'target' ? server.retentionTarget : server.retentionExcluded;
  return { msg: Object.hasOwn(group, table) ? group[table] : server.fallback.retention };
}

// The sentences of a `manifest` warning, in order. Each part is tried alone first, then with the parts after
// it: the text one part carries may hold the separator. Null when a part is not one rimpl words.
function manifestLines(rest: string): ServerLine[] | null {
  const parts = rest.split(MANIFEST_WARNING.sep);
  const lines: ServerLine[] = [];
  for (let i = 0; i < parts.length;) {
    let hit: ServerLine | null = null;
    let end = i;
    while (!hit && end < parts.length) hit = find(parts.slice(i, ++end).join(MANIFEST_WARNING.sep), SERVER_SENTENCES.manifestParts);
    if (!hit) return null;
    lines.push(hit);
    i = end;
  }
  return lines;
}

// The lines for one piece of text: the sentences it is, each followed by the lines for what it carries. Text
// nobody here worded is the diagnostic line, cut to the reader's language.
function linesOf(text: string, lang: Lang): ServerLine[] {
  const s = text.trim();
  const one = find(s, SERVER_SENTENCES.readiness);
  const found = one ? [one] : s.startsWith(MANIFEST_WARNING.prefix) ? manifestLines(s.slice(MANIFEST_WARNING.prefix.length)) : null;
  if (!found) {
    const sent = localizeServerMessage(s, lang).trim();
    return sent ? [lang === 'en' && hasThai(sent) ? UNKNOWN : { msg: server.fallback.diagnostic, detail: sent }] : [];
  }
  return found.flatMap((line) => [
    line.vars ? { msg: line.msg, vars: line.vars } : { msg: line.msg },
    ...(line.detail === undefined ? [] : linesOf(line.detail, lang)),
  ]);
}

/**
 * What the readiness page draws for a check's `warning` or `error`, the embedding probe's `reason`, or the
 * request's own `error`: one line per sentence. A sentence rimpl or the backend words is a dictionary line,
 * on its own or carried inside another ("... is invalid (its sha256 is not the hash of its content)").
 *
 * An exception's own text (a library's, a provider's, the OS's) is the one thing shown as sent. It rides on
 * `detail` of the diagnostic label's line, after the sentence that carried it ("API key rejected (401)") when
 * there is one. A stacked "Thai / English" message is cut to the reader's half first, and text that would still
 * put Thai on an English page is replaced by the fallback line.
 */
export function readinessDetail(raw: string | null | undefined, lang: Lang): ServerLine[] | null {
  const s = (raw ?? '').trim();
  return s ? linesOf(s, lang) : null;
}

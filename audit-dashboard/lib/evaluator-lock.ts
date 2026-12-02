// The Model Lock declaration form's logic, kept out of the page so it is plain functions: what the form
// holds, how it is validated, what it sends, and what the manifest pre-fills.
//
// The request shape is backend/src/routes/superadmin.js ModelLockSchema (pinned field-for-field by
// __tests__/backend-mirrors.test.ts). Client validation repeats the server's rules — a 64-hex digest,
// integer max_tokens and seed — so the form never offers a submit the API would answer with a 400; the
// server stays the authority and its 400 `details` are shown per field too.
import type {
  EvaluatorLockBlocker,
  EvaluatorLockPostResult,
  EvaluatorLockManifest,
  ManifestDecodingValue,
  ManifestExpectedForCandidate,
} from './types';
import { ai } from './i18n/messages/ai';
import { dateLocale, format } from './i18n/format';
import type { Lang, Msg } from './i18n/types';

const F = ai.lockField;
const H = ai.lockFieldHint;
export const TEXT_FIELDS = [
  { key: 'weights_sha256', label: F.weights_sha256, hint: H.weights_sha256, required: true, mono: true },
  { key: 'inference_engine', label: F.inference_engine, hint: H.inference_engine, required: true, mono: false },
  { key: 'quantization', label: F.quantization, hint: H.quantization, required: false, mono: false },
  { key: 'system_prompt_version', label: F.system_prompt_version, hint: H.system_prompt_version, required: true, mono: true },
  { key: 'evaluator_prompt_version', label: F.evaluator_prompt_version, hint: H.evaluator_prompt_version, required: true, mono: true },
  { key: 'rubric_version', label: F.rubric_version, hint: H.rubric_version, required: true, mono: true },
] as const;
export type TextKey = (typeof TEXT_FIELDS)[number]['key'];

export const DECODING_FIELDS = [
  { key: 'temperature', label: F.temperature, int: false },
  { key: 'top_p', label: F.top_p, int: false },
  { key: 'max_tokens', label: F.max_tokens, int: true },
  { key: 'seed', label: F.seed, int: true },
] as const;
export type DecodingKey = (typeof DECODING_FIELDS)[number]['key'];

// The server's own limits (ModelLockSchema): 200 for each text field, 4000 for the note.
const TEXT_MAX = 200;
export const NOTE_MAX = 4000;

/**
 * Would the server refuse this value as a manifest mismatch (services/model-lock.js manifestDiff)? It
 * compares the declared evaluator_prompt_version and rubric_version, and each declared decoding value
 * the manifest states — numerically, so "0.0" and 0 agree. A blank field is not compared. The engine
 * is pre-filled from the manifest but never compared.
 */
export function differsFromManifest(field: string, raw: string, expected: string | null): boolean {
  const v = raw.trim();
  if (expected == null || !v) return false;
  if (field.startsWith('decoding.')) return Number(v) !== Number(expected);
  if (field === 'evaluator_prompt_version' || field === 'rubric_version') return v !== expected;
  return false;
}

export interface EnvRow { id: number; key: string; value: string }
export interface LockForm {
  text: Record<TextKey, string>;
  decoding: Record<DecodingKey, string>;
  // A STATED "no seed" (sent as seed: null), distinct from leaving the seed undeclared (omitted).
  noSeed: boolean;
  env: EnvRow[];
  note: string;
  // Field ids the operator has edited. The manifest pre-fill never overwrites one of these.
  touched: string[];
}

export function emptyForm(): LockForm {
  return {
    text: { weights_sha256: '', inference_engine: '', quantization: '', system_prompt_version: '', evaluator_prompt_version: '', rubric_version: '' },
    decoding: { temperature: '', top_p: '', max_tokens: '', seed: '' },
    noSeed: false,
    env: [{ id: 1, key: '', value: '' }],
    note: '',
    touched: [],
  };
}

const SHA256 = /^[0-9a-fA-F]{64}$/;
const DECIMAL = /^-?(?:\d+\.?\d*|\.\d+)$/;
const INTEGER = /^-?\d+$/;

// The comparable form of a manifest decoding value: a number, or the `default` of { default, env, min }
// (the same reading as services/model-lock.js decodingValue).
export function decodingValue(v: ManifestDecodingValue | undefined): number | null {
  if (v && typeof v === 'object') return typeof v.default === 'number' ? v.default : null;
  return typeof v === 'number' ? v : null;
}

const expectedOf = (m: EvaluatorLockManifest | null | undefined): ManifestExpectedForCandidate | null =>
  (m && m.ok ? m.expected_for_candidate : null);

/**
 * What the manifest says for one form field, as the string the field would hold — or null where the
 * manifest states nothing for it. Field ids: a TextKey, or `decoding.<key>`.
 */
export function manifestValue(m: EvaluatorLockManifest | null | undefined, field: string): string | null {
  const e = expectedOf(m);
  if (!e) return null;
  if (field === 'evaluator_prompt_version') return e.prompt_version ?? null;
  if (field === 'rubric_version') return e.rubric_version ?? null;
  if (field === 'inference_engine') return e.declared?.engine ?? null;
  if (field.startsWith('decoding.')) {
    const k = field.slice('decoding.'.length);
    if (!e.decoding || !(k in e.decoding)) return null;
    const v = decodingValue(e.decoding[k]);
    return v == null ? null : String(v);
  }
  return null;
}

/** Fill every field the manifest states that is still empty and that the operator has not touched. */
export function applyPrefill(form: LockForm, m: EvaluatorLockManifest | null | undefined): LockForm {
  const text = { ...form.text };
  const decoding = { ...form.decoding };
  for (const k of ['evaluator_prompt_version', 'rubric_version', 'inference_engine'] as const) {
    const v = manifestValue(m, k);
    if (v != null && !text[k] && !form.touched.includes(k)) text[k] = v;
  }
  for (const k of ['temperature', 'top_p', 'max_tokens', 'seed'] as const) {
    const id = `decoding.${k}`;
    const v = manifestValue(m, id);
    if (v != null && !decoding[k] && !form.touched.includes(id)) decoding[k] = v;
  }
  return { ...form, text, decoding };
}

export interface Validation {
  // Keyed by field id: a TextKey, `decoding.<key>`, `env.<rowId>.key`, `note`.
  errors: Record<string, string>;
  // Required text fields still empty.
  missing: TextKey[];
}

const E = ai.lockError;

function numberError(raw: string, key: DecodingKey, int: boolean): Msg | null {
  if (!(int ? INTEGER : DECIMAL).test(raw)) return int ? E.wholeNumber : E.number;
  const n = Number(raw);
  if (int && !Number.isSafeInteger(n)) return E.tooLarge;
  if (key === 'max_tokens' && n < 1) return E.atLeastOne;
  if (key === 'top_p' && (n < 0 || n > 1)) return E.zeroToOne;
  if (key === 'temperature' && n < 0) return E.notNegative;
  return null;
}

/** The form's errors, worded in `lang` (the caller reads it from useT()). */
export function validate(form: LockForm, lang: Lang): Validation {
  const errors: Record<string, string> = {};
  const missing: TextKey[] = [];
  for (const f of TEXT_FIELDS) {
    const v = form.text[f.key].trim();
    if (!v) { if (f.required) missing.push(f.key); continue; }
    if (v.length > TEXT_MAX) errors[f.key] = format(E.tooLong, lang, { max: TEXT_MAX });
  }
  const sha = form.text.weights_sha256.trim();
  if (sha && !SHA256.test(sha)) {
    errors.weights_sha256 = /^[0-9a-fA-F]*$/.test(sha) ? format(E.shaLength, lang, { n: sha.length }) : format(E.shaHex, lang);
  }
  for (const f of DECODING_FIELDS) {
    if (f.key === 'seed' && form.noSeed) continue;
    const raw = form.decoding[f.key].trim();
    if (!raw) continue;
    const e = numberError(raw, f.key, f.int);
    if (e) errors[`decoding.${f.key}`] = format(e, lang);
  }
  const seen = new Set<string>();
  for (const r of form.env) {
    const k = r.key.trim();
    if (!k && !r.value.trim()) continue;
    if (!k) { errors[`env.${r.id}.key`] = format(E.envName, lang); continue; }
    if (seen.has(k)) errors[`env.${r.id}.key`] = format(E.envDuplicate, lang);
    seen.add(k);
  }
  if (form.note.length > NOTE_MAX) errors.note = format(E.tooLong, lang, { max: NOTE_MAX.toLocaleString() });
  return { errors, missing };
}

/** The POST body. Blank optional values are omitted, never sent as empty strings or zeros. */
export function buildBody(form: LockForm, confirmRelock?: string | null): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const f of TEXT_FIELDS) {
    const v = form.text[f.key].trim();
    if (v) body[f.key] = v;
  }
  const decoding: Record<string, number | null> = {};
  for (const f of DECODING_FIELDS) {
    const raw = form.decoding[f.key].trim();
    if (raw) decoding[f.key] = Number(raw);
  }
  if (form.noSeed) decoding.seed = null;
  if (Object.keys(decoding).length) body.decoding = decoding;
  const env: Record<string, string> = {};
  for (const r of form.env) if (r.key.trim()) env[r.key.trim()] = r.value.trim();
  if (Object.keys(env).length) body.environment = env;
  if (form.note.trim()) body.note = form.note.trim();
  if (confirmRelock) body.confirm_relock = confirmRelock;
  return body;
}

// ---- copy ------------------------------------------------------------------------------------------

// One reason per blocker, in both languages. Pinned to the backend's vocabulary by backend-mirrors.test.ts: a
// blocker the backend can send and this map cannot name would render as a bare key.
export const BLOCKER_COPY: Record<EvaluatorLockBlocker, Msg> = ai.blocker;

// The words for a blocker, or null for one this screen does not know (a backend newer than the
// dashboard): the page then names it by its key rather than dropping it.
export function blockerCopy(b: string): Msg | null {
  return BLOCKER_COPY[b as EvaluatorLockBlocker] ?? null;
}

// ---- what a POST answer says about whether the lock was written ------------------------------------
//
//   success   { ok: true }
//   session   apiFetch resolved undefined: a 401, refused by auth before the handler ran
//   refused   the backend's own answer: a `code`, or a JSON 4xx/500 body. It says what happened.
//   unknown   nothing readable came back — a dropped connection, a timeout, a 502/503/504, a proxy's
//             HTML page, a 200 that is not { ok: true }. The handler may have finished and written the
//             lock; "not applied, try again" would invite a second lock on top of the first.
export type PostOutcome = 'success' | 'session' | 'refused' | 'unknown';
// lib/api.ts REQUEST_TIMEOUT_CODE, restated so this module stays free of api.ts (test files mock it).
// EvaluatorLockPage.test.tsx pins the two together.
export const TIMEOUT_CODE = 'timeout';
export function postOutcome(res: EvaluatorLockPostResult | undefined): PostOutcome {
  if (res === undefined) return 'session';
  if (res.ok === true && !res.error) return 'success';
  if (res.code && res.code !== TIMEOUT_CODE) return 'refused';
  if (res.httpStatus != null && res.httpStatus < 502 && !res.unreadableBody) return 'refused';
  return 'unknown';
}

// Titles for a refused POST. The body's own `error` is shown beneath as the detail.
export const POST_ERROR_TITLE: Record<string, Msg> = ai.postError;
export const POST_ERROR_FALLBACK: Msg = ai.lockResult.fallbackTitle;
export const OUTCOME_UNKNOWN: Msg = ai.lockResult.outcomeUnknown;

// ---- live drift, by what it means for the instrument ------------------------------------------------
//
// rimpl reports which live values differ from the manifest (lib/manifest.js driftOf). Which of them are
// part of the scoring instrument is the BACKEND's call (services/model-lock.js isEvaluatorDriftKey, sent
// as manifest.evaluator_drift_keys): the rule depends on the provider (num_ctx counts for an on-prem
// evaluator, consistency only where it governs that provider), and a second copy of it here would drift
// from the one that decides whether a lock may be taken. This module only splits the REST for display:
//   evaluator  exactly evaluator_drift_keys. Never "expected".
//   expected   any other declared.* key: the manifest declares the on-prem target, and production runs
//              every purpose on Claude until CCME R1/R3 close.
//   other      everything else.
// When the backend sends no list (an older backend, or one that could not compute it), nothing is
// classified and nothing is called expected: the keys are listed as they are, under a warning.
export type DriftView =
  | { classified: true; evaluator: string[]; expected: string[]; other: string[] }
  | { classified: false; all: string[] };

export function classifyDrift(keys: readonly string[], evaluatorKeys: readonly string[] | null | undefined): DriftView {
  if (!Array.isArray(evaluatorKeys)) return { classified: false, all: [...keys] };
  const inScope = new Set(evaluatorKeys);
  const rest = keys.filter((k) => !inScope.has(k));
  return {
    classified: true,
    evaluator: [...evaluatorKeys],
    expected: rest.filter((k) => k.startsWith('declared.')),
    other: rest.filter((k) => !k.startsWith('declared.')),
  };
}

// The drift wording, a dictionary group: draw one with t(DRIFT_COPY.evaluatorTitle).
export const DRIFT_COPY = ai.drift;

// ---- formatting ------------------------------------------------------------------------------------

export const shortSha = (s: string | null | undefined, n = 12): string => (s ? `${s.slice(0, n)}…` : '—');

/** Date and time in the reader's language. An unparseable value is shown as sent. */
export function fmtDate(s: string | null | undefined, lang: Lang): string {
  if (!s) return '—';
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toLocaleString(dateLocale(lang));
}

/** A diff value: null is "none" (worded in `lang`), an array is its items, anything else its text. */
export function fmtValue(v: unknown, lang: Lang): string {
  const none = format(ai.lock.valueNone, lang);
  if (v == null) return none;
  if (Array.isArray(v)) return v.length ? v.map((x) => (x == null ? 'null' : String(x))).join(', ') : none;
  return String(v);
}

export const fmtNum = (v: number | null | undefined, digits = 3): string =>
  (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(digits) : '—');

// ---- the lock as other screens report it --------------------------------------------------------

// Why the lock check reads Down, in words (services/model-lock.js modelLockCheck). A reason this map
// does not know is shown by its key rather than dropped. Pinned to services/model-lock.js by
// backend-mirrors.test.ts. Used by /admin/ai-readiness.
export const LOCK_REASON: Record<string, Msg> = ai.lockReason;
export const LOCK_NOTE: Record<string, Msg> = ai.lockNote;

// Why a lock in force is not bound to the model manifest, by what /admin/ai-providers says is behind
// it (services/model-lock.js lockInForce). Each is its own sentence: "unreadable" is not "missing".
// Used by AiProviderPanel.
export const UNBOUND_COPY: Record<string, Msg> = ai.unbound;

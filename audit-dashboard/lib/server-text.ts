// Interface sentences the server writes (lib/i18n/messages/server.ts), found again on the page.
//
// A page never prints such a sentence as sent: the server words it in one language, and one of them quotes the
// Thai consent form. Each lookup here returns a dictionary entry (a `Msg` and its values) that the page draws
// with t(), so it follows a language switch like any other label.
//
// Fail closed: a sentence this file does not know is not shown. The reader gets a line that says the page has
// no wording for it, in their language. A diagnostic (an exception's own text) is the one exception, and only
// where it holds no Thai on an English page: see readinessDetail.
import { server } from './i18n/messages/server';
import { hasThai } from './i18n/thai';
import type { Vars } from './i18n/format';
import type { Lang, Msg } from './i18n/types';

/** One line to draw: `t(line.msg, line.vars)`. */
export interface ServerLine { msg: Msg; vars?: Vars }

// How a sentence is recognised: `is` is the whole sentence; `re` matches a sentence the server builds around
// values, whose groups are named, in order, by `names`. `from` is the piece of source text the sentence is
// built from, which __tests__/server-text.test.ts looks for in `file`.
interface Rule { is?: string; re?: RegExp; names?: readonly string[]; msg: Msg; from: string }
export interface RuleSet { file: string; rules: readonly Rule[] }

const ICC_JS = 'backend/src/services/icc.js';
const SUPERADMIN_JS = 'backend/src/routes/superadmin.js';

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
  readiness: [
    {
      file: 'rimpl/src/services/ai.js',
      rules: [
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
      ],
    },
  ],
} as const satisfies Record<string, readonly RuleSet[]>;

function find(raw: string | null | undefined, sets: readonly RuleSet[]): ServerLine | null {
  const s = (raw ?? '').trim();
  if (!s) return null;
  for (const set of sets) {
    for (const rule of set.rules) {
      if (rule.is !== undefined) {
        if (rule.is === s) return { msg: rule.msg };
        continue;
      }
      const hit = rule.re?.exec(s);
      if (hit) return { msg: rule.msg, vars: Object.fromEntries((rule.names ?? []).map((name, i) => [name, hit[i + 1]])) };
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

/**
 * A readiness check's `warning` or `error` (rimpl services/ai.js). A sentence rimpl words itself is a
 * dictionary line. Anything else is a diagnostic (a provider's own exception text): `raw` carries it, to be
 * shown as sent inside a data-content element, unless it holds Thai on an English page, where the reader gets
 * the fallback line instead.
 */
export function readinessDetail(raw: string | null | undefined, lang: Lang): ServerLine | { raw: string } | null {
  const s = (raw ?? '').trim();
  if (!s) return null;
  const line = find(s, SERVER_SENTENCES.readiness);
  if (line) return line;
  return lang === 'en' && hasThai(s) ? UNKNOWN : { raw: s };
}

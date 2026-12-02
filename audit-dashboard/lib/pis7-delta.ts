// Deterministic, free conclusion under the PIS-7 radar — narrates where the auditor's scores sit
// relative to the AI's, per domain. No AI call (the chat box handles open-ended discussion). Works
// for whole numbers (a single PLE) and means (the home aggregate). One line, in the reader's language.
import { format } from './i18n/format';
import { common } from './i18n/messages/common';
import type { Lang, Msg } from './i18n/types';
import { PIS7_RUBRIC } from './pis7-rubric';

type ScoreMap = Record<string, unknown> | null | undefined;

// Signed, compact: integers show as "+2", means as "+1.3".
function fmt(n: number): string {
  const r = Math.round(n * 10) / 10;
  const s = Number.isInteger(r) ? String(r) : r.toFixed(1);
  return r > 0 ? `+${s}` : s;
}

const M = common.pis7;

// `lang` comes from the caller's useT(). The reference defaults to the AI; pass a Msg to compare against
// something else (e.g. the auditor cohort average) so the same narrator serves the vs-AI and vs-peer cards.
export function pis7Conclusion(ref: ScoreMap, human: ScoreMap, lang: Lang, refLabel: Msg = M.refAi): string {
  const who = refLabel[lang];
  const deltas = PIS7_RUBRIC.map(d => ({
    domain: d[lang],
    diff: Number(human?.[d.key] ?? 0) - Number(ref?.[d.key] ?? 0),
  }));

  // "Agree" = within a quarter point (handles fractional means; exact for integer single-PLE).
  const diverging = deltas.filter(x => Math.abs(x.diff) >= 0.25);
  if (diverging.length === 0) return format(M.aligned, lang, { ref: who });

  const above = [...deltas].filter(x => x.diff > 0).sort((a, b) => b.diff - a.diff)[0];
  const below = [...deltas].filter(x => x.diff < 0).sort((a, b) => a.diff - b.diff)[0];
  const closest = [...deltas].sort((a, b) => Math.abs(a.diff) - Math.abs(b.diff))[0];

  const parts: string[] = [];
  if (above) parts.push(format(M.above, lang, { ref: who, domain: above.domain, diff: fmt(above.diff) }));
  if (below) parts.push(format(M.below, lang, { domain: below.domain, diff: fmt(below.diff) }));
  parts.push(format(M.closest, lang, { domain: closest.domain }));

  return format(M.summary, lang, { parts: parts.join(lang === 'en' ? ', ' : ' ') });
}

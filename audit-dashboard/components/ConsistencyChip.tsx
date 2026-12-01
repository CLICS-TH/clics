'use client';
// Repeat-scoring metadata for one AI evaluation: "scored 2× · first-of-agreeing-pair".
//
// RIMPL MAY attach `provenance.consistency` to an evaluation in future (absent today). When it is
// there, this chip says how many evaluator calls produced the score and which rule picked it; when it
// is not, the chip renders NOTHING — no placeholder, no "1×", because a single call is not a
// consistency method and pretending otherwise would misdescribe the older scores.
//
// DISPLAY ONLY. The values are never read anywhere else: not by the radar, not by pis7Conclusion, not
// by any ICC figure. The score the auditor is comparing against is the same score with or without
// this chip beside it.
import { auditor as m } from '@/lib/i18n/messages/auditor';
import type { Msg } from '@/lib/i18n/types';
import { useT } from '@/lib/i18n/use-t';
import type { EvaluationProvenance } from '@/lib/types';

// The rule names RIMPL records, each with wording in both languages. A name that is not here is shown as stored.
const RULES: Record<string, Msg> = m.chipRule;

export function ConsistencyChip({ provenance }: { provenance?: EvaluationProvenance | null }) {
  const { t } = useT();
  const c = provenance?.consistency;
  if (!c || typeof c !== 'object') return null;
  const calls = Number(c.calls);
  if (!Number.isInteger(calls) || calls < 1) return null;
  const rule = typeof c.rule === 'string' && c.rule.trim() ? c.rule.trim() : null;
  const ruleName = rule && Object.hasOwn(RULES, rule) ? t(RULES[rule]) : rule;
  const hasDelta = Number.isFinite(Number(c.max_delta)) && c.max_delta != null;
  return (
    <span
      className="inline-flex items-center rounded-full border border-border bg-muted px-2 py-0.5 text-xs text-foreground tabular-nums"
      title={hasDelta ? t(m.chip.titleDelta, { delta: Number(c.max_delta) }) : t(m.chip.title)}
    >
      {ruleName ? t(m.chip.scoredRule, { calls, rule: ruleName }) : t(m.chip.scored, { calls })}
    </span>
  );
}

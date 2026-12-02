"use client";

// Rubric-anchored PIS-7 scorer (#11 — protect ICC at the source). Replaces the 0–5 slider whose only
// labels were the endpoints: every level is a tappable chip carrying the shared scale anchor, and a
// descriptor panel shows the domain criterion + the selected level — so every rater scores against the
// SAME definition the AI uses. An unset domain stays visibly "to score" (no silent 0 default).
import { PIS7_RUBRIC, PIS7_SCALE, PIS7_EVIDENCE_NOTE, PIS7_PRINCIPLE, COMMENT_EXPECTED_LEVELS } from "@/lib/pis7-rubric";
import { WEIGHTS } from "@/lib/labels";
import { auditor as m } from "@/lib/i18n/messages/auditor";
import { useT } from "@/lib/i18n/use-t";
import { cn } from "@/lib/utils";
import { radioKeys } from "@/lib/radio-keys";

// How clear this domain's behavioural anchor was for THIS transcript. The approved assessment form
// asks it per domain, and the calibration workshop's stated output is a map of exactly this — where
// raters disagree and which anchors are ambiguous. The rubric may only be refined after the primary
// analysis, so if the judgement is not captured while it is being made it cannot be recovered later.
//
// MIRRORS backend/src/lib/schemas.js ANCHOR_CLARITY, which is also mirrored a THIRD time as the
// CHECK constraints in db/migration-auditor-assessment-form.sql. All three are checked against each
// other by __tests__/backend-mirrors.test.ts — a value that drifts here is accepted by the form and
// refused by the API, or accepted by the API and refused by the column. Each option's `th` and `en` come from
// the dictionary (auditor.clarity).
export const ANCHOR_CLARITY = [
  { value: "clear", ...m.clarity.clear },
  { value: "moderate", ...m.clarity.moderate },
  { value: "ambiguous", ...m.clarity.ambiguous },
] as const;

const ANCHOR_VALUES = ANCHOR_CLARITY.map((a) => a.value);
const LEVELS = PIS7_SCALE.map((s) => s.level);

interface Props {
  scores: Record<string, number | null>;
  onChange: (key: string, value: number) => void;
  /** Per-domain anchor clarity, keyed `d1_anchor`…`d7_anchor`. */
  anchors?: Record<string, string | undefined>;
  onAnchorChange?: (key: string, value: string) => void;
  disabled?: boolean;
}

// The rubric is data in two languages (lib/pis7-rubric.ts): the scale, the principle, the domain names and the
// anchors are shown in the reader's language, as written there. `criterion`, `floor` and the evidence note exist
// in one language and are shown as they are.
export function DomainScorer({ scores, onChange, anchors, onAnchorChange, disabled }: Props) {
  const { lang, t } = useT();
  const short = lang === "en" ? "shortEn" : "shortTh";
  return (
    <div className="space-y-5">
      {/* The governing principle, stated once where it cannot be missed. It is the difference
          between rating an episode and rating a physician. */}
      <p className="rounded-lg border border-dashed p-3 text-sm leading-relaxed text-muted-foreground">
        {PIS7_PRINCIPLE[lang]}
      </p>
      {PIS7_RUBRIC.map((d) => {
        const val = scores[d.key];
        const picked = typeof val === "number";
        const anchor = picked ? PIS7_SCALE[val] : null;
        return (
          <div key={d.key} className={cn("rounded-lg border p-4", !picked && !disabled && "border-dashed")}>
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <span className="text-sm font-medium">{d[lang]}</span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {Math.round(WEIGHTS[d.key] * 100)}%
                {picked ? <> · <strong className="text-foreground tabular-nums">{val}/5</strong></> : <> · <span className="text-coral-on-tint">{t(m.scorer.notScored)}</span></>}
              </span>
            </div>
            <div
              className="grid grid-cols-3 gap-1.5 sm:grid-cols-6"
              role="radiogroup"
              aria-label={`${d[lang]} (0–5)`}
              onKeyDown={radioKeys(LEVELS, picked ? val : null, (lv) => { if (!disabled) onChange(d.key, lv); })}
            >
              {PIS7_SCALE.map((s) => (
                <button
                  key={s.level}
                  type="button"
                  role="radio"
                  aria-checked={val === s.level}
                  aria-label={`${s.level} — ${s[lang]}`}
                  // Roving tab stop: ONE stop for the whole group, on the selection (or the first
                  // option when nothing is chosen). Six stops per domain — 42 on this page — is what
                  // made keyboard use impractical.
                  tabIndex={val === s.level || (!picked && s.level === 0) ? 0 : -1}
                  disabled={disabled}
                  onClick={() => onChange(d.key, s.level)}
                  className={cn(
                    "rounded-md border py-2 text-sm font-semibold tabular-nums transition-colors disabled:opacity-60",
                    val === s.level
                      ? "border-coral-active bg-coral-active text-white"
                      : "border-border bg-background hover:bg-muted"
                  )}
                >
                  {s.level}
                </button>
              ))}
            </div>
            <div className="mt-1.5 flex justify-between px-0.5 text-xs text-muted-foreground">
              <span>{PIS7_SCALE[0][short]}</span>
              <span>{PIS7_SCALE[5][short]}</span>
            </div>
            <div className="mt-3 rounded-md bg-muted/60 p-3 text-xs leading-relaxed">
              {/* The CREC-approved 0→3→5 anchors for THIS domain, always visible — a rater choosing
                  a 4 needs to see what a 3 and a 5 look like, not only what they picked. */}
              <div className="mb-2 grid gap-1 @min-[520px]:grid-cols-3">
                {([0, 3, 5] as const).map((lv, i) => (
                  <p key={lv} className={cn("rounded px-1.5 py-1", val === lv ? "bg-background text-foreground" : "text-muted-foreground")}>
                    <strong className="tabular-nums">{lv}</strong> {d.anchors[lang][i]}
                  </p>
                ))}
              </div>
              <p className="text-foreground">{d.criterion}</p>
              <p className="mt-1 text-muted-foreground">{d.floor}</p>
              {picked && anchor && (
                <p className="mt-2 border-l-2 border-coral-active pl-2 text-sm text-foreground">
                  <strong>{anchor.level} · {anchor[short]}</strong> — {anchor[lang]}
                  {anchor.level >= 4 ? ` ${PIS7_EVIDENCE_NOTE}` : ""}
                </p>
              )}
              {/* The approved document asks for a comment at the extremes, on a borderline call, or when
                  the anchor is unclear (lib/pis7-rubric.ts COMMENT_EXPECTED_LEVELS). Prompted, never enforced: a rater
                  blocked from submitting will write "n/a" and the record is worse than silence. */}
              {picked && COMMENT_EXPECTED_LEVELS.includes(val) && (
                <p className="mt-2 text-sm text-coral-on-tint">
                  {t(m.scorer.commentExpected)}
                </p>
              )}
            </div>
            {/* Never required. A missing judgement here is a missing judgement; making it mandatory
                would let a field that only informs later rubric work block an assessment entirely. */}
            {onAnchorChange && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted-foreground">{t(m.scorer.anchorClarity)}</span>
                <div
                  className="flex flex-wrap gap-1.5"
                  role="radiogroup"
                  aria-label={t(m.scorer.anchorGroupAria, { domain: d[lang] })}
                  onKeyDown={radioKeys(
                    ANCHOR_VALUES,
                    anchors?.[`${d.key}_anchor`] ?? null,
                    (v) => { if (!disabled) onAnchorChange(`${d.key}_anchor`, v); },
                  )}
                >
                  {ANCHOR_CLARITY.map((a) => {
                    const on = anchors?.[`${d.key}_anchor`] === a.value;
                    return (
                      <button
                        key={a.value}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        aria-label={t(m.scorer.anchorOptionAria, { domain: d[lang], clarity: a[lang] })}
                        tabIndex={on || (!anchors?.[`${d.key}_anchor`] && a.value === ANCHOR_VALUES[0]) ? 0 : -1}
                        disabled={disabled}
                        onClick={() => onAnchorChange(`${d.key}_anchor`, a.value)}
                        className={cn(
                          "rounded-md border px-2.5 py-1 text-xs transition-colors disabled:opacity-60",
                          on ? "border-coral-active bg-coral-active text-white" : "border-border bg-background hover:bg-muted"
                        )}
                      >
                        {a[lang]}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

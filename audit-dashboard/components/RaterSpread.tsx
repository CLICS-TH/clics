'use client';
// Can the raters discriminate at all? — the reading that has to be understood before an ICC means
// anything.
//
// The 2026-08-28 baseline was ICC = −0.315, and the screen showing it said only that. The cause was
// six points of human range against the AI's twenty on the same episodes: restriction of range, not
// disagreement. Read as a bare ICC that looks like "the AI is wrong about our episodes", which calls
// for the opposite work from what is needed. This panel is the sentence the ICC cannot say.
import type { RaterSpread } from '@/lib/types';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useT } from '@/lib/i18n/use-t';
import { oversight } from '@/lib/i18n/messages/oversight';
import { contentProps } from '@/lib/i18n/content';
import { spreadWhy } from '@/lib/server-text';

const m = oversight.spread;

// ICC = var_between / (var_between + var_error), so 0.75 needs var_between ≥ 3 × var_error. Stated in
// score points because that is what an instruction can use.
function GateReading({ gate }: { gate: RaterSpread['gate'] }) {
  const { t } = useT();
  if (!gate.measurable) {
    return (
      <p className="text-sm text-muted-foreground">
        {t(m.notMeasurable)} — {t(spreadWhy(gate.why).msg)}
      </p>
    );
  }
  const short = !gate.meets;
  return (
    <div className="space-y-2">
      <div className="grid gap-3 @min-[560px]:grid-cols-3">
        <Figure label={t(m.ratersDiffer)} value={gate.sd_error} unit={t(m.sd)} />
        <Figure label={t(m.episodesDiffer)} value={gate.sd_between_observed} unit={t(m.sd)} tone={short ? 'bad' : 'ok'} />
        <Figure label={t(m.needed)} value={gate.sd_between_required} unit={t(m.sd)} />
      </div>
      {short && gate.sd_between_observed != null && gate.sd_error != null
        && gate.sd_between_observed < gate.sd_error && (
        // The clearest statement of the problem, and the one nobody reads off an ICC.
        <p className="text-sm text-danger">{t(m.diagnosis)}</p>
      )}
    </div>
  );
}

const dash = (v: number | null | undefined) => (v == null ? '—' : v);

function Figure({ label, value, unit, tone }: { label: string; value: number | null | undefined; unit?: string; tone?: 'ok' | 'bad' }) {
  return (
    <div className="rounded-xl border border-border p-4">
      <p className={`text-2xl font-bold tabular-nums ${tone === 'bad' ? 'text-danger' : tone === 'ok' ? 'text-ok' : ''}`}>
        {value == null ? '—' : value}
        {value != null && unit ? <span className="ml-1 text-xs font-normal text-muted-foreground">{unit}</span> : null}
      </p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  );
}

export function RaterSpreadPanel({ data }: { data: RaterSpread | null }) {
  const { t, lang } = useT();
  if (!data) return null;
  if (data.empty) {
    return (
      <div className="border rounded-xl p-5">
        <h2 className="text-lg font-semibold">{t(m.title)}</h2>
        <p className="mt-2 text-sm text-muted-foreground">{t(m.empty)}</p>
      </div>
    );
  }

  const c = data.comparison_on_shared;
  const domains = Object.entries(data.per_domain);

  return (
    <div className="border rounded-xl p-5 space-y-5">
      <div>
        <h2 className="text-lg font-semibold">
          {t(m.title)}
          <span className="ml-2 text-sm font-normal text-muted-foreground">
            {t(m.counts, { scores: data.n_scores, episodes: data.n_episodes, auditors: data.n_auditors })}
          </span>
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{t(m.intro)}</p>
      </div>

      <GateReading gate={data.gate} />

      {/* Same episodes, both raters. A wide AI spread against a narrow human one is the signature of
          restriction of range rather than of the two disagreeing about which episode is better. */}
      {c.n > 0 && (
        <div>
          <h3 className="text-base font-medium">{t(m.rangeTitle, { n: c.n })}</h3>
          <div className="mt-2 grid gap-3 @min-[560px]:grid-cols-2">
            <Figure label={t(m.humanRange)} value={c.human_range} unit={t(m.pts)} />
            <Figure label={t(m.aiRange)} value={c.ai_range} unit={t(m.pts)} />
          </div>
          {data.scale_use && (
            <p className="mt-2 text-xs text-muted-foreground">
              {t(m.scaleUse, { pct: dash(data.scale_use.span_pct_of_scale), min: dash(data.scale_use.min), max: dash(data.scale_use.max) })}
            </p>
          )}
        </div>
      )}

      {/* Two different problems with two different fixes, deliberately not merged: a domain everyone
          scores IDENTICALLY is a discrimination problem; a domain everyone calls AMBIGUOUS is a
          rubric problem. */}
      <div>
        <h3 className="text-base font-medium mb-2">{t(m.perDomain)}</h3>
        <Table label={t(m.perDomain)}>
          <TableHeader>
            <TableRow className="border-border text-left">
              <TableHead className="h-auto py-2 pr-4 pl-0">{t(m.colDomain)}</TableHead>
              <TableHead className="h-auto py-2 pr-4 pl-0">{t(m.sd)}</TableHead>
              <TableHead className="h-auto py-2 pr-4 pl-0">{t(m.colModal)}</TableHead>
              <TableHead className="h-auto py-2 pl-0">{t(m.colAmbiguous)}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {domains.map(([d, v]) => {
              const anchor = data.anchor_clarity?.[d];
              const collapsed = v.distinct <= 1 && v.n > 1;
              return (
                <TableRow key={d} className="border-border/50">
                  <TableHead scope="row" className="h-auto py-2 pr-4 pl-0 uppercase">{d}</TableHead>
                  <TableCell className={`py-2 pr-4 pl-0 tabular-nums ${collapsed ? 'text-danger' : ''}`}>{v.sd ?? '—'}</TableCell>
                  <TableCell className="py-2 pr-4 pl-0 tabular-nums">
                    {v.modal_value ?? '—'}
                    {v.modal_share != null && (
                      <span className="ml-1 text-xs text-muted-foreground">{Math.round(v.modal_share * 100)}%</span>
                    )}
                  </TableCell>
                  <TableCell className="py-2 pl-0 tabular-nums">
                    {anchor == null || anchor.answered === 0
                      ? <span className="text-muted-foreground">{t(m.notAsked)}</span>
                      : `${anchor.ambiguous}/${anchor.answered}`}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {/* Per auditor, so one rater flattening the scale is distinguishable from everyone doing it. */}
      <div>
        <h3 className="text-base font-medium mb-2">{t(m.perAuditor)}</h3>
        <Table label={t(m.perAuditor)}>
          <TableHeader>
            <TableRow className="border-border text-left">
              <TableHead className="h-auto py-2 pr-4 pl-0">{t(m.colAuditor)}</TableHead>
              <TableHead className="h-auto py-2 pr-4 pl-0">{t(m.colN)}</TableHead>
              <TableHead className="h-auto py-2 pr-4 pl-0">{t(m.colMean)}</TableHead>
              <TableHead className="h-auto py-2 pr-4 pl-0">{t(m.sd)}</TableHead>
              <TableHead className="h-auto py-2 pl-0">{t(m.colRange)}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.per_auditor.map((a) => (
              <TableRow key={a.auditor_id} className="border-border/50">
                {/* The rater's code is stored content. */}
                <TableHead scope="row" className="h-auto py-2 pr-4 pl-0 font-mono text-xs" {...contentProps(a.auditor_id.slice(0, 8), lang)}>{a.auditor_id.slice(0, 8)}</TableHead>
                <TableCell className="py-2 pr-4 pl-0 tabular-nums">{a.n}</TableCell>
                <TableCell className="py-2 pr-4 pl-0 tabular-nums">{a.mean ?? '—'}</TableCell>
                {/* SD 0 across more than one episode is one rater giving everything the same score. */}
                <TableCell className={`py-2 pr-4 pl-0 tabular-nums ${a.sd === 0 && a.n > 1 ? 'text-danger' : ''}`}>{a.sd ?? '—'}</TableCell>
                <TableCell className="py-2 pl-0 tabular-nums">{a.min ?? '—'}–{a.max ?? '—'}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <p className="text-sm text-muted-foreground">{t(m.descriptive)}</p>
    </div>
  );
}

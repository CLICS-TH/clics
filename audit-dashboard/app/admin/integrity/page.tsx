'use client';
/*
 * The integrity queue — the read surface for backend/src/services/integrity.js.
 *
 * WHY IT EXISTS. The detector has run on every /end since it shipped, writing flags into
 * ple_integrity_flags and forcing flagged sessions into the audit sample. Nothing could read them
 * back. A detector nobody can read is one nobody can act on, correct, or argue with — and this one
 * was designed specifically to be arguable: every rule is arithmetic, and every flag carries the
 * evidence that produced it. That evidence had nowhere to be shown until this page.
 *
 * WHAT THIS PAGE IS NOT. It is not a verdict screen. There is no "confirm cheating" button and no
 * accuse action, because a flag routes a session to a human and never penalises anyone — several
 * signals fire on entirely legitimate behaviour by design. So the page shows numbers and asks a
 * person to read the transcript. The strongest wording it uses is "worth reading".
 *
 * THE GENRE COUNTERS ARE THE POINT OF THE PASTE ROW. F3 fires on "a large turn arrived too fast to
 * have been typed", which is equally true of a physician pasting a de-identified case note (fine —
 * PIS-7 scores reasoning, not data entry) and of one pasting an answer they did not reason to (not
 * fine). The counters are printed side by side so the reader can see which they are looking at.
 * They are deliberately NOT collapsed into a label: no threshold here has been calibrated, and
 * services/integrity.js is explicit that an uncalibrated threshold eventually accuses someone
 * wrongly.
 */
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { PageIntro } from '@/components/PageIntro';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { REPORT_REASON, REPORTED_REPLY_SIGNAL } from '@/lib/report-reasons';
import { useT } from '@/lib/i18n/use-t';
import { dateLocale } from '@/lib/i18n/format';
import type { Msg } from '@/lib/i18n/types';
import { oversight } from '@/lib/i18n/messages/oversight';
import { shell } from '@/lib/i18n/messages/shell';
import { AlertTriangle, ClipboardPaste, Repeat, Timer, Fingerprint, ShieldQuestion, Flag } from 'lucide-react';
import { common } from '@/lib/i18n/messages/common';
import { contentProps } from '@/lib/i18n/content';

const m = oversight.integrity;

type Severity = 'low' | 'medium' | 'high';
type Flag = { signal: string; severity: Severity; evidence: Record<string, unknown>; created_at: string };
type Row = {
  id: string; ple_code?: string | null; status?: string; ended_at?: string | null;
  turn_count?: number; token_count?: number; is_test?: boolean; flags: Flag[];
};

/*
 * One line per signal (wording in oversight.integrity), saying what was MEASURED — never what it
 * means about the person. These mirror the comments in services/integrity.js; if a threshold there
 * changes, this copy has to change with it.
 */
const SIGNAL: Record<string, { label: Msg; icon: typeof Repeat; note: Msg }> = {
  F1_NEAR_DUPLICATE: { label: m.f1, icon: Repeat, note: m.f1Note },
  F2_CROSS_SESSION_REUSE: { label: m.f2, icon: Repeat, note: m.f2Note },
  F3_PASTE_BURST: { label: m.f3, icon: ClipboardPaste, note: m.f3Note },
  F4_COMPOSITION_RATE: { label: m.f4, icon: Timer, note: m.f4Note },
  F5_LATENCY_UNIFORMITY: { label: m.f5, icon: Timer, note: m.f5Note },
  F6_REGISTER_DISCONTINUITY: { label: m.f6, icon: Fingerprint, note: m.f6Note },
  R1_RESCUE_REPLY_BREACH: { label: m.r1, icon: ShieldQuestion, note: m.r1Note },
  // Raised BY the physician (POST /ples/:id/messages/:messageId/report), not about them — the CREC082
  // Risk & Incident Plan's safety event log. Keep the key in step with REPORTED_REPLY_SIGNAL in
  // backend/src/services/integrity-scan.js (__tests__/backend-mirrors.test.ts reads it).
  [REPORTED_REPLY_SIGNAL]: { label: m.s1, icon: Flag, note: m.s1Note },
};

type ReplyReport = {
  message_id?: string; reason?: string; note?: string | null; turn?: number | null;
  provider?: string | null; model?: string | null; prompt_version?: string | null; reported_at?: string;
};

/*
 * One block per reported reply. Three things are deliberate:
 *
 * ATTRIBUTION IS THE POINT. provider / model / prompt_version were read from the message row on the
 * server when the report was filed — it is how a safety event gets pinned on a model. A reply that
 * predates per-turn provenance has none, and that is printed as "not recorded" rather than left blank:
 * a blank would read as "no model", which is a different (and false) statement.
 *
 * THE NOTE IS PHYSICIAN-TYPED TEXT and may contain identifiers despite the warning shown when it was
 * written. It is rendered as text (React escapes it), wrapped, and capped by the API at 500 chars. It
 * is not in the audit log and never reached an AI. A missing note shows nothing: never written is not
 * the same as written-and-empty.
 *
 * `break-words` on every value: message ids and prompt labels have no break opportunity, and the
 * Card clips its overflow — without it the page does not scroll, it silently CUTS the evidence off.
 */
function ReportEvidence({ e }: { e: Record<string, unknown> }) {
  const { t, lang } = useT();
  const reports = (Array.isArray(e.reports) ? e.reports : []) as ReplyReport[];
  if (!reports.length) return null;
  return (
    <ul className="mt-2 space-y-2">
      {reports.map((r, i) => {
        const reason = r.reason ? REPORT_REASON[r.reason] : undefined;
        const attributed = r.provider || r.model || r.prompt_version;
        return (
          <li key={r.message_id ?? i} className="rounded-lg border border-border bg-muted/40 p-3">
            <p className="text-sm font-medium text-foreground">
              {reason ? t(reason) : r.reason ? <span {...contentProps(r.reason, lang)}>{r.reason}</span> : '—'}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
              {typeof r.turn === 'number' ? t(m.replyN, { n: r.turn }) : t(m.replyUnknown)}
              {r.reported_at ? ` · ${new Date(r.reported_at).toLocaleString(dateLocale(lang))}` : ''}
            </p>
            {r.note ? (
              <p {...contentProps(r.note, lang)} className="mt-2 border-l-2 border-border pl-3 text-sm leading-relaxed whitespace-pre-wrap break-words text-foreground">
                {r.note}
              </p>
            ) : null}
            <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <div className="flex min-w-0 gap-1.5">
                <dt className="shrink-0 font-medium">
                  {t(m.answeredBy)}
                </dt>
                <dd className="min-w-0 font-mono break-all text-foreground">
                  {attributed
                    ? [r.provider, r.model, r.prompt_version].filter(Boolean).join(' · ')
                    : t(m.notRecorded)}
                </dd>
              </div>
              {r.message_id && (
                <div className="flex min-w-0 gap-1.5">
                  <dt className="shrink-0 font-medium">{t(m.messageId)}</dt>
                  <dd className="min-w-0 font-mono break-all tabular-nums text-foreground">{r.message_id}</dd>
                </div>
              )}
            </dl>
          </li>
        );
      })}
    </ul>
  );
}

const SEV: Record<Severity, { cls: string; label: Msg }> = {
  high: { cls: 'bg-destructive/10 text-danger', label: m.sevHigh },
  medium: { cls: 'bg-primary/12 text-coral-on-tint', label: m.sevMedium },
  low: { cls: 'bg-muted text-muted-foreground', label: m.sevLow },
};
const RANK: Record<Severity, number> = { high: 3, medium: 2, low: 1 };

const FILTERS: { key: string; label: Msg }[] = [
  { key: '', label: m.filterAll },
  { key: 'high', label: m.sevHigh },
  { key: 'medium', label: m.sevMedium },
  { key: 'low', label: m.sevLow },
];

/*
 * The two densities that separate pasted DATA from pasted REASONING, shown as a pair because
 * neither means anything alone. A case note runs high on clinical and zero on discourse; generated
 * prose does the reverse. Markdown is called out separately: a plain <textarea> does not produce
 * `**bold**` or bulleted lists by accident, so it is the highest-precision number on this page.
 */
function GenreCounters({ g }: { g: Record<string, number> }) {
  const { t } = useT();
  const items = [
    { k: 'clinical_density', label: m.genreClinical, v: g.clinical_density },
    { k: 'discourse_density', label: m.genreDiscourse, v: g.discourse_density },
    { k: 'markdown_marks', label: m.genreMarkdown, v: g.markdown_marks, raw: true },
  ];
  return (
    <div className="mt-2 rounded-lg border border-border bg-muted/40 p-3">
      <p className="mb-2 text-sm text-muted-foreground">
        {t(m.genreIntro)}
      </p>
      <dl className="grid gap-2 @min-[520px]:grid-cols-3">
        {items.map((it) => (
          <div key={it.k} className="rounded border border-border bg-background px-2.5 py-2">
            <dt className="text-xs leading-snug text-muted-foreground">
              {t(it.label)}
            </dt>
            <dd className="mt-0.5 font-mono text-sm tabular-nums text-foreground">
              {typeof it.v === 'number' ? it.v : '—'}
              {!it.raw && <span className="ml-1 text-xs text-muted-foreground">{t(m.per100Chars)}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/*
 * Everything in the evidence object that is not the genre profile, printed plainly.
 *
 * TWO THINGS HERE ARE NOT COSMETIC.
 *
 * `min-w-0` + `break-all` on the value. A flex item's default `min-width: auto` refuses to shrink
 * below its content, and two of these values have no break opportunity at all: `other_ple_id` is a
 * 36-character UUID, and F6's `shifted_features` stringifies to ~250 unbroken characters. The Card
 * clips its overflow, so without this the page does not scroll — it silently CUTS the evidence off,
 * which on an evidence panel is the worse of the two failures.
 *
 * `shifted_features` gets read out rather than JSON.stringify'd. It is the only nested value any
 * signal emits, and `[{"feature":"discourse","value":3.2,"z":4.1},…]` is not something a reader can
 * act on. The point of this page is that a person can check the arithmetic.
 */
type Shift = { feature: string; value: number; z: number };
const isShiftList = (v: unknown): v is Shift[] =>
  Array.isArray(v) && v.every((x) => x && typeof x === 'object' && 'feature' in x && 'z' in x);

/*
 * F6's `shifted_features` gets its OWN full-width row, and that is a layout requirement rather than
 * a preference. Measured at 320px: as an inline dt/dd pair it was one flex item among several, so it
 * shrank to 30px while its contents stayed intact — and the Card's `overflow-hidden` then CUT 142px
 * of evidence off with no scrollbar and no page overflow, so a page-level check would have called
 * the layout clean. On an evidence panel, silently hiding the evidence is the worse failure.
 *
 * One shift per line, wrapping allowed: the content column is only ~136px wide at 320px, which is
 * narrower than a single "discourse 3.21 (z 4.4)" chip. Two wrapped lines are readable; a clipped
 * one is not.
 */
function ShiftList({ v }: { v: Shift[] }) {
  const { t } = useT();
  return (
    <div className="basis-full">
      <p className="mb-0.5 text-xs font-medium text-muted-foreground">{t(m.shiftedFeatures)}</p>
      <ul className="space-y-0.5">
        {v.map((s) => (
          <li key={s.feature} className="font-mono text-xs text-foreground">
            {s.feature} {s.value} <span className="text-muted-foreground">(z {s.z})</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/*
 * Everything in the evidence object that is not the genre profile, printed plainly.
 *
 * `min-w-0` + `break-all` on the scalar values is also load-bearing: `other_ple_id` is a
 * 36-character UUID with no break opportunity, and a flex item's default `min-width: auto` refuses
 * to shrink below its content.
 *
 * `excerpt` is filtered out on purpose. It is 120 characters of the physician's own turn — raw PII
 * — and this page's answer to "what did they write" is the transcript link, which is access-checked.
 */
function EvidenceRows({ e }: { e: Record<string, unknown> }) {
  const entries = Object.entries(e).filter(([k]) => k !== 'genre' && k !== 'excerpt');
  if (!entries.length) return null;
  return (
    <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {entries.map(([k, v]) => (isShiftList(v) ? (
        <ShiftList key={k} v={v} />
      ) : (
        <div key={k} className="flex min-w-0 gap-1.5">
          <dt className="shrink-0 font-medium">{k}</dt>
          <dd className="min-w-0 font-mono break-all tabular-nums text-foreground">
            {typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v)}
          </dd>
        </div>
      )))}
    </dl>
  );
}

export default function IntegrityQueuePage() {
  const { t, lang } = useT();
  const [severity, setSeverity] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);   // null = loading
  const [err, setErr] = useState(false);

  const fetchQueue = useCallback(() => {
    // The `?` goes BEFORE the interpolation, always — the same shape as /admin/privacy-queue and
    // /admin/identity-queue. Appending a pre-built `?severity=…` string instead makes the
    // interpolation read as a PATH segment, and backend/tests/api-contract.js then reports the
    // endpoint as an orphan (it did). An empty severity is the "All" filter: the route treats any
    // unrecognised value, empty included, as no filter.
    apiFetch<{ ples: Row[] }>(`/admin/integrity-queue?severity=${severity}`)
      // An error envelope is not an empty queue: coercing it to [] would render "nothing has ever
      // been flagged", which is the most misleading thing this page could say.
      .then((d) => (Array.isArray(d?.ples) ? setRows(d.ples) : setErr(true)))
      .catch(() => setErr(true));
  }, [severity]);

  useEffect(() => { fetchQueue(); }, [fetchQueue]);
  const reload = () => { setErr(false); setRows(null); fetchQueue(); };

  return (
    <div className="mx-auto max-w-4xl p-6 md:p-10">
      <PageIntro
        eyebrow={t(m.eyebrow)}
        title={t(m.title)}
        subtitle={t(m.subtitle)}
      />

      <div className="mb-6 flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Button key={f.key} size="sm" variant={severity === f.key ? 'default' : 'outline'}
            onClick={() => setSeverity(f.key)}>
            {t(f.label)}
          </Button>
        ))}
      </div>

      {err && (
        <Card className="p-6 text-center">
          <p className="text-sm text-danger">{t(m.queueLoadFailed)}</p>
          <Button className="mt-3" size="sm" variant="outline" onClick={reload}>{t(shell.ui.retry)}</Button>
        </Card>
      )}

      {!err && rows === null && <p className="text-sm text-muted-foreground">{t(common.ui.loading)}</p>}

      {!err && rows?.length === 0 && (
        <Card className="p-8 text-center">
          <p className="text-sm text-muted-foreground">
            {t(m.noneFlagged)}
          </p>
        </Card>
      )}

      <div className="space-y-4">
        {(rows ?? []).map((r) => {
          const worst = r.flags.reduce<Severity>((a, f) => (RANK[f.severity] > RANK[a] ? f.severity : a), 'low');
          return (
            <Card key={r.id} className="overflow-hidden p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm text-foreground">{r.ple_code ?? r.id.slice(0, 8)}</span>
                <Badge className={SEV[worst].cls}>{t(SEV[worst].label)}</Badge>
                {r.is_test && <Badge variant="outline">{t(m.testBadge)}</Badge>}
                <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                  {t(m.turns, { n: r.turn_count ?? '—' })} · {r.ended_at ? new Date(r.ended_at).toLocaleDateString(dateLocale(lang)) : '—'}
                </span>
              </div>

              <div className="mt-3 space-y-3">
                {r.flags.map((f) => {
                  const meta = SIGNAL[f.signal];
                  const Icon = meta?.icon ?? AlertTriangle;
                  const genre = (f.evidence?.genre ?? null) as Record<string, number> | null;
                  return (
                    <div key={f.signal} className="rounded-lg border border-border p-3">
                      <div className="flex items-start gap-2">
                        <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-foreground">
                            {meta ? t(meta.label) : f.signal}
                          </p>
                          {meta && <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">{t(meta.note)}</p>}
                          {f.signal === REPORTED_REPLY_SIGNAL
                            ? <ReportEvidence e={f.evidence ?? {}} />
                            : <EvidenceRows e={f.evidence ?? {}} />}
                          {genre && <GenreCounters g={genre} />}
                        </div>
                        {/* The card-level badge above shows the WORST severity; this one is per-signal. */}
                        <Badge className={`${SEV[f.severity].cls} shrink-0`}>{t(SEV[f.severity].label)}</Badge>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Reading the transcript is the action. There is deliberately no decision button:
                  this queue routes work to a person, and the person's job is to read. */}
              <div className="mt-3 border-t border-border pt-3">
                <Link href={`/admin/ples?id=${r.id}`} className="text-sm text-link underline underline-offset-2">
                  {t(m.readTranscript)} →
                </Link>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

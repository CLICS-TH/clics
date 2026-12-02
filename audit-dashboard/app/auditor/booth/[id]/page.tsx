'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Check } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { DomainScorer } from '@/components/DomainScorer';
import { contentProps } from '@/lib/i18n/content';
import { TranscriptView } from '@/components/TranscriptView';
import { PageIntro } from '@/components/PageIntro';
import { Pis7Radar } from '@/components/Pis7Radar';
import { toast } from '@/components/Overlays';
import { Button } from '@/components/ui/button';
import { StateMessage } from '@/components/ui/state-message';
import { computeComposite } from '@/lib/labels';
import { PIS7_RUBRIC } from '@/lib/pis7-rubric';
import { pis7Conclusion } from '@/lib/pis7-delta';
import { pickStored } from '@/lib/i18n/format';
import { booth as m } from '@/lib/i18n/messages/booth';
import { lt, useT, type Text } from '@/lib/i18n/use-t';
import { type ApiError, type BoothStudy, formatApiError } from '@/lib/types';
import { common } from '@/lib/i18n/messages/common';

const EMPTY_SCORES: Record<string, number | null> = { d1: null, d2: null, d3: null, d4: null, d5: null, d6: null, d7: null };

type Failure = { error?: ApiError; httpStatus?: number };
type View =
  | { kind: 'loading' }
  | { kind: 'not_found' }
  | { kind: 'failed'; detail: Text }
  | { kind: 'study'; study: BoothStudy };

function asStudy(r: unknown): BoothStudy | null {
  if (!r || typeof r !== 'object' || !Array.isArray((r as { messages?: unknown }).messages)) return null;
  const s = r as BoothStudy;
  if (s.state === 'blind') return s;
  if (s.state === 'revealed' && s.audit && s.demo) return s;
  return null;
}

const pis7Of = (m: Record<string, unknown>) => Object.fromEntries(PIS7_RUBRIC.map((d) => [d.key, Number(m[d.key])]));
const signed = (n: number) => { const r = Math.round(n * 10) / 10; return r > 0 ? `+${r.toFixed(1)}` : r.toFixed(1); };

export default function BoothStudyPage() {
  const { lang, t, show } = useT();
  const { id } = useParams<{ id: string }>();
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [scores, setScores] = useState<Record<string, number | null>>({ ...EMPTY_SCORES });
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(() => apiFetch<unknown>(`/auditor/booth/${id}`).then((r) => {
    const study = asStudy(r);
    if (study) { setView({ kind: 'study', study }); return; }
    const f = (r ?? {}) as Failure;
    setView(f.httpStatus === 404
      ? { kind: 'not_found' }
      : { kind: 'failed', detail: formatApiError(f.error, lt(m.study.loadFailedShort)) });
  }), [id]);

  useEffect(() => { load(); }, [load]);
  const retry = () => { setView({ kind: 'loading' }); void load(); };

  const allSet = PIS7_RUBRIC.every((d) => typeof scores[d.key] === 'number');

  async function submit() {
    if (!allSet || submitting) return;
    setSubmitting(true);
    try {
      const body = Object.fromEntries(PIS7_RUBRIC.map((d) => [d.key, scores[d.key]]));
      const r = await apiFetch<unknown>(`/auditor/booth/${id}/audit`, { method: 'POST', body: JSON.stringify(body) });
      const study = asStudy(r);
      if (study?.state === 'revealed') { setView({ kind: 'study', study }); return; }
      const f = (r ?? {}) as Failure;
      if (f.httpStatus === 409) {
        toast(lt(m.study.alreadyScored), 'info');
        await load();
        return;
      }
      toast(formatApiError(f.error, lt(m.study.submitFailed)), 'error');
    } finally {
      setSubmitting(false);
    }
  }

  const backToList = (
    <Link href="/auditor/booth" className="text-sm font-medium text-link underline underline-offset-2">{t(common.ui.back)}</Link>
  );

  if (view.kind === 'loading') {
    return <div className="mx-auto max-w-3xl p-6 md:p-10"><StateMessage kind="loading" center title={t(common.ui.loading)} /></div>;
  }
  if (view.kind === 'not_found') {
    return (
      <div className="mx-auto max-w-3xl p-6 md:p-10">
        <StateMessage kind="error" center title={t(m.study.notFound)}>
          <div className="mt-3">{backToList}</div>
        </StateMessage>
      </div>
    );
  }
  if (view.kind === 'failed') {
    return (
      <div className="mx-auto max-w-3xl p-6 md:p-10">
        <StateMessage kind="error" onRetry={retry} title={t(m.study.loadFailed)}>
          <p className="text-base">{t(m.study.detail)} {show(view.detail)}</p>
          <div className="mt-3">{backToList}</div>
        </StateMessage>
      </div>
    );
  }

  const { study } = view;
  const revealed = study.state === 'revealed';
  const shown = revealed ? pis7Of(study.audit) : scores;
  const total = revealed ? study.audit.composite : allSet ? computeComposite(scores as Record<string, number>) : null;

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6 md:p-10">
      <PageIntro
        eyebrow={t(m.study.eyebrow)}
        title={t(m.study.title)}
        subtitle={t(m.study.subtitle)}
        action={backToList}
      />
      {/* grid-cols-1, not bare `grid`: a shrinkable column on mobile, so a long transcript line cannot
          widen the page past the viewport. */}
      <div className="grid grid-cols-1 gap-6 @min-[1024px]:grid-cols-2 lg:items-start">
        <div className="space-y-3 lg:sticky lg:top-6">
          {/* The teaser is the case file's own text: stored content, in the reader's language. */}
          <p {...contentProps(pickStored(lang, study.play.case.teaser.th, study.play.case.teaser.en), lang)} className="font-medium text-foreground [overflow-wrap:anywhere]">
            {pickStored(lang, study.play.case.teaser.th, study.play.case.teaser.en)}
          </p>
          <TranscriptView messages={study.messages} />
        </div>
        <div className="space-y-6">
          <div className="rounded-xl border p-5">
            <h2 className="mb-1 font-sans text-xl font-semibold">{t(m.study.scoringHeading)}</h2>
            <p className="mb-4 text-sm text-muted-foreground">{t(m.study.tapHint)}</p>
            <DomainScorer scores={shown} onChange={(k, v) => setScores((s) => ({ ...s, [k]: v }))} disabled={revealed} />
            <div className="mt-4 flex items-baseline justify-end gap-2">
              <span className="text-sm text-muted-foreground">{t(m.study.total)}</span>
              <span className="text-3xl font-semibold tabular-nums text-primary">{total != null ? total.toFixed(1) : '—'}</span>
              <span className="text-sm text-muted-foreground">/ 100</span>
            </div>
            {revealed
              ? <p className="mt-3 flex items-center justify-center gap-1.5 font-medium text-[var(--ok)]"><Check className="size-4" /> {t(m.study.submitted)}</p>
              : <Button className="mt-3 w-full" onClick={submit} disabled={submitting || !allSet}>
                  {t(submitting ? common.ui.saving : !allSet ? m.study.scoreAll : m.study.submit)}
                </Button>}
          </div>
          {study.state === 'revealed' && (
            <div className="space-y-3 rounded-xl border bg-secondary p-5">
              <h3 className="font-sans text-base font-medium">{t(m.study.compareHeading)}</h3>
              <p className="text-sm tabular-nums text-foreground">
                {t(m.study.totalsLine, {
                  you: study.audit.composite.toFixed(1),
                  demo: study.demo.composite.toFixed(1),
                  diff: signed(study.audit.composite - study.demo.composite),
                })}
              </p>
              <Pis7Radar ai={study.demo} human={study.audit} label={t(m.study.demoLabel)} />
              <p className="text-sm leading-relaxed text-muted-foreground">{pis7Conclusion(study.demo, study.audit, lang, m.study.demoRef)}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

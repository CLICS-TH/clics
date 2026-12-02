'use client';
import { lt, tNow, useT } from '@/lib/i18n/use-t';
import { said } from '@/lib/i18n/text';
import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { apiFetch } from '@/lib/api';
import { DomainScorer } from '@/components/DomainScorer';
import { TranscriptView } from '@/components/TranscriptView';
import { Button } from '@/components/ui/button';
import { PageIntro } from '@/components/PageIntro';
import { Textarea, Checkbox } from '@/components/ui/input';
import { StateMessage, RETRY_LABEL } from '@/components/ui/state-message';
import { AiOutput } from '@/components/ui/ai-output';
import { Modal } from '@/components/ui/modal';
import { AI_LABEL } from '@/lib/ai-label';
import { computeComposite } from '@/lib/labels';
import { PIS7_RUBRIC, ATTESTATIONS } from '@/lib/pis7-rubric';
import { Pis7Radar } from '@/components/Pis7Radar';
import { pis7Conclusion } from '@/lib/pis7-delta';
import { AuditorChatBox } from '@/components/AuditorChatBox';
import { ConsistencyChip } from '@/components/ConsistencyChip';
import { confirmDialog, toast } from '@/components/Overlays';
import type { AuditorPle, ApiResult } from '@/lib/types';
import { Check } from 'lucide-react';
import { auditor } from '@/lib/i18n/messages/auditor';
import { shell } from '@/lib/i18n/messages/shell';
import { common } from '@/lib/i18n/messages/common';

const m = auditor.score;
const toastMsg = auditor.scoreToast;
const consent = auditor.consent;

const EMPTY_SCORES: Record<string, number | null> = { d1:null,d2:null,d3:null,d4:null,d5:null,d6:null,d7:null };

// Why the load failed decides what the auditor is told. Every failure used to render as "not found or
// not assigned", so a de-identification outage — the route FAILS CLOSED with a 503 and no transcript
// when RIMPL cannot mask it — read as a lost assignment. Only a 404/403 means "not yours"; a 503 (or
// the code, whichever arrives) is a temporary outage; anything else is a load failure worth retrying.
// The bare-string form is what backend/src/routes/auditor.js sent before the code field was added.
const DEIDENTIFY_UNAVAILABLE = 'deidentify_unavailable';
type LoadFailure = 'outage' | 'not_found' | 'failed';
function loadFailure(d: AuditorPle): LoadFailure {
  if (d.httpStatus === 503 || d.code === DEIDENTIFY_UNAVAILABLE || d.error === DEIDENTIFY_UNAVAILABLE) return 'outage';
  if (d.httpStatus === 404 || d.httpStatus === 403) return 'not_found';
  return 'failed';
}

export default function AuditorScorePage() {
  const { lang, t, show } = useT();
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [data, setData] = useState<AuditorPle | null>(null);
  const [scores, setScores] = useState<Record<string,number|null>>({ ...EMPTY_SCORES });
  const [notes, setNotes] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // Auditor confidentiality + COI consent (Appendix 04/15) — required once before scoring. Surfaced
  // reactively when the backend returns auditor_consent_required.
  const [needsConsent, setNeedsConsent] = useState(false);
  const [coiNone, setCoiNone] = useState(false);
  const [conf, setConf] = useState(false);
  const [calib, setCalib] = useState(false);
  // Per-assessment confirmations from the approved form — distinct from the one-time
  // confidentiality/COI consent above, which is recorded once per account.
  const [attest, setAttest] = useState<Record<string, boolean>>({});
  const [anchors, setAnchors] = useState<Record<string, string | undefined>>({});
  const [reporting, setReporting] = useState(false);
  const [concern, setConcern] = useState('');
  const consentReady = coiNone && conf && calib;

  const loadData = useCallback(() => apiFetch<AuditorPle>(`/auditor/ples/${id}`).then(d => {
    setData(d);
    if (d?.audit_score) {
      const { d1,d2,d3,d4,d5,d6,d7, notes: n } = d.audit_score;
      setScores({ d1,d2,d3,d4,d5,d6,d7 }); setNotes(n ?? ''); setSubmitted(true);
      // Restore the anchor choices too. Without this a submitted assessment reopens with every
      // anchor radio blank, which reads as "the rater never answered" rather than "here is what
      // they answered" — and the answers are the input to the rubric-refinement analysis.
      setAnchors(Object.fromEntries(
        PIS7_RUBRIC.map((dd) => [`${dd.key}_anchor`, d.audit_score?.[`${dd.key}_anchor` as 'd1_anchor'] ?? undefined])
      ));
    }
  }).catch(() => setData({ error: said(lt(m.loadError)) })), [id]);

  useEffect(() => { loadData(); }, [loadData]);

  const allSet = PIS7_RUBRIC.every((d) => typeof scores[d.key] === 'number');
  const attestAll = ATTESTATIONS.every((a) => attest[a.key]);

  async function submit() {
    // Every domain must be explicitly picked (no silent 0 default) — this is what protects ICC.
    if (!allSet) { toast(lt(toastMsg.needAllDomains), 'error'); return; }
    // An intentional all-zeros score is still extreme + irreversible — confirm it.
    const composite = computeComposite(scores as Record<string, number>);
    if (composite === 0) {
      const ok = await confirmDialog({
        title: tNow(toastMsg.zeroTitle),
        body: tNow(toastMsg.zeroBody),
        danger: true, confirmLabel: tNow(shell.overlay.confirm),
      });
      if (!ok) return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<ApiResult<unknown>>(`/auditor/ples/${id}/score`, {
        method: 'POST', body: JSON.stringify({ ...scores, ...anchors, notes, attestations: attest }),
      });
      if (res?.error) {
        // Confidentiality + COI consent not yet recorded — open the one-time consent gate.
        if ((res as { code?: string }).code === 'auditor_consent_required') { setNeedsConsent(true); return; }
        // Already scored (409, e.g. a concurrent double-submit): localize and flip to read-only with
        // the existing score, instead of a raw English alert on an editable-but-locked form.
        if (/already scored/i.test(String(res.error))) {
          toast(lt(toastMsg.alreadyScored), 'error');
          setSubmitted(true); loadData(); return;
        }
        toast(lt(toastMsg.submitFailed, { error: String(res.error) }), 'error');
        return;
      }
      setSubmitted(true);
      loadData();
    } catch {
      toast(lt(toastMsg.failed), 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function reportConcern() {
    setSubmitting(true);
    try {
      const res = await apiFetch<ApiResult<unknown>>(`/auditor/ples/${id}/privacy-concern`, {
        method: 'POST', body: JSON.stringify({ note: concern.trim() }),
      });
      if (res?.error) { toast(lt(toastMsg.reportFailed, { error: String(res.error) }), 'error'); return; }
      toast(lt(toastMsg.reported), 'success');
      router.push('/auditor/queue');
    } catch {
      toast(lt(toastMsg.failed), 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function recordConsent() {
    const r = await apiFetch<ApiResult<unknown>>('/auth/consent', {
      method: 'POST',
      body: JSON.stringify({
        context: 'auditor', version: 'auditor-v1',
        checkboxes: { confidentiality: conf, calibration_ack: calib },
        coi: { none: coiNone },
      }),
    });
    if (r && !(r as { error?: string }).error) { setNeedsConsent(false); submit(); }
    else toast(lt(toastMsg.consentFailed), 'error');
  }

  // Re-fetch in place (no page reload): back to the loading state, then whatever the server says now.
  function retryLoad() { setData(null); void loadData(); }

  if (!data) return <div className="mx-auto max-w-3xl p-6 md:p-10"><StateMessage kind="loading" center title={t(common.ui.loading)} /></div>;

  // A failed load resolves with the JSON error body — explain it instead of rendering an empty
  // scoring UI the auditor could submit against. Which explanation depends on WHY (loadFailure).
  if (data.error) {
    const failure = loadFailure(data);
    const backToQueue = (
      <Button variant="outline" onClick={() => router.push('/auditor/queue')}>{t(m.backToQueue)}</Button>
    );
    if (failure === 'not_found') return (
      <div className="max-w-3xl mx-auto p-6 md:p-10">
        <StateMessage kind="error" center title={t(m.notFoundTitle)}>
          ({show(String(data.error))})
          <div className="mt-3">{backToQueue}</div>
        </StateMessage>
      </div>
    );
    return (
      <div className="max-w-3xl mx-auto p-6 md:p-10">
        <StateMessage kind="error"
          title={failure === 'outage'
            ? t(m.outageTitle)
            : t(m.failedTitle)}>
          {/* text-base, not the primitive's text-sm: this is body copy and must clear the Thai floor. */}
          {failure === 'outage' ? (
            <div className="space-y-2 text-base">
              {/* The closing phrase stays whole: at 320px the Thai one otherwise splits inside a word. Thai
                  joins it to the sentence with no space; English needs one. */}
              <p>{t(m.outageBody)}{lang === 'en' ? ' ' : ''}<span className="whitespace-nowrap">{t(m.outageSoon)}</span></p>
            </div>
          ) : (
            <div className="space-y-1 text-base">
              <p>{t(m.failedBody)}</p>
              <p>{t(m.failedDetail)} {show(String(data.error))}</p>
            </div>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button onClick={retryLoad}>{t(RETRY_LABEL)}</Button>
            {backToQueue}
          </div>
        </StateMessage>
      </div>
    );
  }

  const composite = allSet ? computeComposite(scores as Record<string, number>) : null;
  // Peer card wording: peer_avg excludes self, so peer_n === 1 means a SINGLE other auditor — call it
  // "the other auditor", not an "average" (which only reads true once ≥2 peers have scored).
  const onePeer = (data.peer_n ?? 0) === 1;

  return (
    <div className="max-w-6xl mx-auto p-6 md:p-10 space-y-6">
      <PageIntro
        eyebrow={t(m.eyebrow)}
        title={t(m.title)}
        subtitle={t(m.subtitle)}
        action={<Button variant="outline" onClick={() => router.push('/auditor/queue')}>{t(common.ui.back)}</Button>}
      />
      {/* Two-pane: the transcript stays sticky beside the scorer so raters don't scroll up to re-read.
          grid-cols-1 (not bare `grid`) gives a shrinkable minmax(0,1fr) column on mobile so a wide
          transcript can't blow the column out and overflow the viewport (the w-full textarea inherits it). */}
      <div className="grid grid-cols-1 gap-6 @min-[1024px]:grid-cols-2 lg:items-start">
        <div className="lg:sticky lg:top-6">
          <TranscriptView messages={data.messages ?? []} />
        </div>
        <div className="space-y-6">
          <div className="border rounded-xl p-5">
            <h2 className="font-sans text-xl font-semibold mb-1">{t(m.scoringTitle)}</h2>
            <p className="text-sm text-muted-foreground mb-4">{t(m.scoringHint)}</p>
            <DomainScorer
              scores={scores} onChange={(k,v) => setScores(s => ({...s,[k]:v}))}
              anchors={anchors} onAnchorChange={(k,v) => setAnchors(a => ({...a,[k]:v}))}
              disabled={submitted} />
            <div className="mt-4 flex items-baseline justify-end gap-2">
              <span className="text-sm text-muted-foreground">{t(m.total)}</span>
              <span className="text-3xl font-semibold text-primary tabular-nums">{composite != null ? composite.toFixed(1) : '—'}</span>
              <span className="text-sm text-muted-foreground">/ 100</span>
            </div>
            {/* After a submit the note is the stored one: the marker covers the value, not the label. */}
            <Textarea className="mt-3 p-3" rows={3} data-content
              aria-label={t(m.notesAria)}
              placeholder={t(m.notesPlaceholder)} value={notes}
              onChange={e => setNotes(e.target.value)} disabled={submitted} />
            {!submitted && (
              <fieldset className="mt-4 rounded-lg border p-3">
                <legend className="px-1 text-xs font-medium">{t(m.attestLegend)}</legend>
                <div className="space-y-2">
                  {ATTESTATIONS.map((a) => (
                    <label key={a.key} className="flex gap-2 text-sm">
                      <Checkbox className="mt-0.5" checked={!!attest[a.key]}
                        onChange={e => setAttest(s => ({ ...s, [a.key]: e.target.checked }))} />
                      <span>{a[lang]}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            {!submitted
              ? <Button className="w-full mt-3" onClick={submit} disabled={submitting || !allSet || !attestAll}>
                  {t(submitting ? common.ui.saving : !allSet ? m.needAllDomains : !attestAll ? m.needAttest : m.submit)}
                </Button>
              : <p className="text-[var(--ok)] font-medium mt-3 flex items-center justify-center gap-1.5"><Check className="size-4" /> {t(m.submitted)}</p>
            }
            {/* The approved form tells a rater who sees possible patient data to stop and notify the
                research team. Without this the only options were to score it anyway or say nothing. */}
            {!submitted && (
              <div className="mt-4 border-t pt-3">
                {!reporting ? (
                  <button type="button" onClick={() => setReporting(true)}
                    className="text-sm text-danger underline underline-offset-2">
                    {t(m.reportLink)}
                  </button>
                ) : (
                  <div className="space-y-2">
                    <label htmlFor="concern" className="block text-sm font-medium">
                      {t(m.concernLabel)}
                    </label>
                    <Textarea id="concern" rows={3} value={concern} onChange={e => setConcern(e.target.value)}
                      className="p-3"
                      placeholder={t(m.concernPlaceholder)} />
                    <p className="text-sm text-muted-foreground">
                      {t(m.concernNote)}
                    </p>
                    <div className="flex gap-2">
                      <Button variant="destructive" disabled={!concern.trim() || submitting} onClick={reportConcern}>
                        {t(m.sendReport)}
                      </Button>
                      <Button variant="outline" onClick={() => { setReporting(false); setConcern(''); }}>
                        {t(shell.overlay.cancel)}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
          {/* Locked for a calibration round: say so where the reveal would have been. Placed before the
              reveal block because when the lock is on the server sends no ai_evaluation at all, so
              nothing below would render and the rater would be left guessing. */}
          {submitted && data.reveal_locked && (
            <StateMessage kind="locked" heading="h2" aria-describedby="reveal-lock-why"
              title={t(m.revealLockedTitle)}>
              <p id="reveal-lock-why" className="text-muted-foreground">
                {t(m.revealLockedBody)}
              </p>
            </StateMessage>
          )}
          {submitted && data.ai_evaluation && (
            <div className="border rounded-xl p-5 bg-secondary space-y-4">
              <div>
                {/* Colour law: coral = the human (your Total above), slate-blue = the AI. The AI number was
                    coral, which made the two totals look like the same kind of thing. The label text is
                    AI_LABEL (approved by the product owner 2026-10-03). */}
                <AiOutput label={t(AI_LABEL.score)}>
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <p className="text-3xl font-semibold tabular-nums">{Number(data.ai_evaluation.composite_score).toFixed(1)} <span className="text-base">/ 100</span></p>
                    {/* Repeat-scoring metadata, when RIMPL recorded it. Renders nothing otherwise; display only. */}
                    <ConsistencyChip provenance={data.ai_evaluation.provenance} />
                  </div>
                  <p className="mt-1 text-xs">{t(m.revealedAfter)}</p>
                </AiOutput>
                <p className="mt-2 text-sm text-muted-foreground">{t(m.yours, { score: composite != null ? composite.toFixed(1) : '—' })}</p>
              </div>
              {/* Per-domain comparison: where you scored above/below the AI across the 7 PIS-7 axes. */}
              <div>
                <h3 className="font-sans text-base font-medium mb-1">{t(m.vsAiTitle)}</h3>
                <Pis7Radar ai={data.ai_evaluation} human={scores} />
                <p className="text-sm text-muted-foreground mt-2 leading-relaxed">{pis7Conclusion(data.ai_evaluation, scores, lang)}</p>
              </div>
              {/* Peer calibration (toggle): your scores vs the average of the OTHER auditors who scored
                  this PLE. Shown once ≥1 other auditor has submitted (backend gates peer_avg/peer_n). */}
              {data.peer_avg && (data.peer_n ?? 0) >= 1 && (
                <div>
                  <h3 className="font-sans text-base font-medium mb-1">{onePeer
                    ? t(m.vsOtherTitle)
                    : <>{t(m.vsPeersTitle)} <span className="font-normal text-muted-foreground">· n={data.peer_n}</span></>}</h3>
                  <Pis7Radar peer={data.peer_avg} human={scores} label={onePeer ? t(m.otherSeries) : undefined} />
                  <p className="text-sm text-muted-foreground mt-2 leading-relaxed">{pis7Conclusion(data.peer_avg, scores, lang, onePeer ? m.refOther : m.refPeers)}</p>
                </div>
              )}
              {/* Discuss the evaluation with an AI tutor — metered against the auditor's own pool. */}
              <AuditorChatBox pleId={id} />
            </div>
          )}
        </div>
      </div>

      {needsConsent && (
        <Modal title={t(consent.title)} onClose={() => setNeedsConsent(false)}>
          <p className="text-sm text-muted-foreground">{t(consent.intro)}</p>
          <label className="flex gap-2 text-sm"><Checkbox className="mt-0.5" checked={conf} onChange={e => setConf(e.target.checked)} /> {t(consent.confidentiality)}</label>
          <label className="flex gap-2 text-sm"><Checkbox className="mt-0.5" checked={calib} onChange={e => setCalib(e.target.checked)} /> {t(consent.calibration)}</label>
          <label className="flex gap-2 text-sm"><Checkbox className="mt-0.5" checked={coiNone} onChange={e => setCoiNone(e.target.checked)} /> {t(consent.coiNone)}</label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setNeedsConsent(false)}>{t(shell.overlay.cancel)}</Button>
            <Button disabled={!consentReady} onClick={recordConsent}>{t(consent.submit)}</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

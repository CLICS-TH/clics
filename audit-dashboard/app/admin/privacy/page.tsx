'use client';
// The human half of the privacy gate (CREC082 ICF §5-6, Declaration "Privacy gate").
//
// The protocol promises a person reads every transcript before an expert rater sees it. That means
// the reviewer's job here is READING, not triaging a list — so the transcript opens inline rather
// than behind a link to another page, and the decision buttons sit under it. A queue that made it
// easy to clear a session without opening it would satisfy the schema and not the promise.
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { PageIntro } from '@/components/PageIntro';
import { TranscriptView } from '@/components/TranscriptView';
import { toast } from '@/components/Overlays';
import type { CleRow, ApiResult } from '@/lib/types';
import { lt, useT } from '@/lib/i18n/use-t';
import { dateLocale } from '@/lib/i18n/format';
import type { Msg } from '@/lib/i18n/types';
import { oversight } from '@/lib/i18n/messages/oversight';
import { shell } from '@/lib/i18n/messages/shell';
import { ShieldCheck, EyeOff, Scissors, Ban, ChevronDown } from 'lucide-react';
import { common } from '@/lib/i18n/messages/common';
import { contentProps } from '@/lib/i18n/content';

type Decision = 'passed' | 'redacted' | 'quarantined' | 'excluded';
type Message = { role: string; content: string; refs?: { source: string; title?: string }[]; socratic_question?: string };

const m = oversight.privacy;

// Ordered least → most restrictive, which is the order a reviewer works through them.
const DECISIONS: { key: Decision; label: Msg; icon: typeof ShieldCheck; variant?: 'destructive' | 'outline'; needsNote: boolean }[] = [
  { key: 'passed',      label: m.decidePass,       icon: ShieldCheck, needsNote: false },
  { key: 'redacted',    label: m.decideRedacted,   icon: Scissors,    variant: 'outline', needsNote: true },
  { key: 'quarantined', label: m.decideQuarantine, icon: EyeOff,      variant: 'outline', needsNote: true },
  { key: 'excluded',    label: m.decideExclude,    icon: Ban,         variant: 'destructive', needsNote: true },
];

const FILTERS: { key: string; label: Msg }[] = [
  { key: 'pending',     label: m.filterPending },
  { key: 'quarantined', label: m.filterQuarantined },
  { key: 'excluded',    label: m.filterExcluded },
  { key: 'redacted',    label: m.filterRedacted },
  { key: 'passed',      label: m.filterPassed },
];

export default function PrivacyReviewPage() {
  const { t, lang } = useT();
  const locale = dateLocale(lang);
  const [filter, setFilter] = useState('pending');
  const [ples, setPles] = useState<CleRow[] | null>(null);
  const [err, setErr] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<Message[] | null>(null);
  const [transcriptError, setTranscriptError] = useState(false);
  const [note, setNote] = useState('');
  const [acting, setActing] = useState(false);

  const fetchQueue = useCallback(() => {
    apiFetch<{ ples: CleRow[] }>(`/admin/privacy-queue?status=${filter}&limit=100`)
      .then(d => setPles(Array.isArray(d?.ples) ? d.ples : []))
      .catch(() => setErr(true));
  }, [filter]);
  const load = () => { setErr(false); fetchQueue(); };
  useEffect(() => { fetchQueue(); }, [fetchQueue]);

  async function open(id: string) {
    if (openId === id) { setOpenId(null); return; }
    setOpenId(id); setTranscript(null); setTranscriptError(false); setNote('');
    try {
      const d = await apiFetch<{ messages: Message[] }>(`/admin/ples/${id}/transcript`);
      setTranscript(Array.isArray(d?.messages) ? d.messages : []);
    } catch {
      toast(lt(m.transcriptLoadFailed), 'error');
      setTranscriptError(true);
    }
  }

  async function decide(id: string, decision: Decision) {
    const spec = DECISIONS.find(d => d.key === decision)!;
    if (spec.needsNote && !note.trim()) {
      // Mirrors the server rule. A quarantine with no stated reason is unreviewable later, and the
      // ethics committee is entitled to ask why any given session was withheld.
      toast(lt(m.reasonRequired), 'error');
      return;
    }
    setActing(true);
    try {
      const res = await apiFetch<ApiResult<unknown>>(`/admin/ples/${id}/privacy-review`, {
        method: 'POST', body: JSON.stringify({ decision, note: note.trim() || undefined }),
      });
      if (res?.error) { toast(lt(common.ui.failed, { error: String(res.error) }), 'error'); return; }
      toast(lt(m.recorded), 'success');
      setOpenId(null); setNote(''); load();
    } catch { toast(lt(m.saveError), 'error'); }
    finally { setActing(false); }
  }

  return (
    <div className="max-w-4xl mx-auto p-6 md:p-10">
      <PageIntro
        eyebrow={t(m.eyebrow)}
        title={t(m.title)}
        subtitle={t(m.subtitle)}
      />

      <div className="flex flex-wrap gap-2 mb-5">
        {FILTERS.map(f => (
          <button
            key={f.key}
            onClick={() => { setFilter(f.key); setOpenId(null); }}
            aria-pressed={filter === f.key}
            className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
              filter === f.key ? 'bg-coral-active text-primary-foreground border-coral-active' : 'text-muted-foreground hover:bg-secondary'}`}
          >
            {t(f.label)}
          </button>
        ))}
      </div>

      {err ? (
        <div className="text-center py-10">
          <p className="text-muted-foreground mb-3">{t(m.queueLoadFailed)}</p>
          <button className="text-sm text-link underline" onClick={load}>{t(shell.ui.retry)}</button>
        </div>
      ) : ples === null ? (
        <p className="text-muted-foreground text-center py-10">{t(common.ui.loading)}</p>
      ) : ples.length === 0 ? (
        <p className="text-muted-foreground text-center py-10">
          {filter === 'pending'
            ? t(m.allReviewed)
            : t(m.noneInState)}
        </p>
      ) : ples.map(p => (
        <div key={p.id} className="border rounded-xl p-5 mb-3">
          <button
            onClick={() => open(p.id)}
            aria-expanded={openId === p.id}
            className="flex w-full items-start justify-between gap-3 text-left"
          >
            <div className="min-w-0">
              <p className="font-semibold break-words">{p.ple_code ?? p.id.slice(0, 8)}</p>
              <p className="text-xs text-muted-foreground">
                {t(m.turnsTokens, { turns: p.turn_count ?? 0, tokens: p.token_count ?? 0 })}
                {p.is_test ? ` · ${t(m.testMark)}` : ''}
                {p.ended_at ? ` · ${new Date(p.ended_at).toLocaleDateString(locale)}` : ''}
              </p>
              {/* A rater's report is shown FIRST and marked as one. It is why this session is back in
                  the queue, and it is not the reviewer's note. */}
              {p.privacy_concern_open ? (
                <p className="mt-1 flex flex-wrap items-baseline gap-x-2 text-xs">
                  <span className="font-medium text-danger">{t(m.reportedByRater)}</span>
                  {p.privacy_concern_at ? (
                    <span className="text-muted-foreground">{new Date(p.privacy_concern_at).toLocaleDateString(locale)}</span>
                  ) : null}
                </p>
              ) : null}
              {p.privacy_concern_note ? (
                <p className="mt-1 text-sm text-muted-foreground italic break-words">“<span {...contentProps(p.privacy_concern_note, lang)}>{p.privacy_concern_note}</span>”</p>
              ) : null}
              {p.privacy_review_note ? (
                <p className="mt-1 text-sm text-muted-foreground italic break-words">“<span {...contentProps(p.privacy_review_note, lang)}>{p.privacy_review_note}</span>”</p>
              ) : null}
            </div>
            <ChevronDown className={`size-5 shrink-0 text-muted-foreground transition-transform ${openId === p.id ? 'rotate-180' : ''}`} />
          </button>

          {openId === p.id && (
            <div className="mt-4">
              {transcriptError
                ? <p role="alert" className="text-danger text-sm py-6 text-center">{t(m.transcriptLoadFailedRetry)}</p>
                : transcript === null
                ? <p className="text-muted-foreground text-sm py-6 text-center">{t(m.loadingTranscript)}</p>
                : <TranscriptView messages={transcript} />}

              <label className="mt-4 block text-sm font-medium" htmlFor={`note-${p.id}`}>
                {t(m.reasonLabel)} <span className="text-muted-foreground font-normal">— {t(m.reasonHint)}</span>
              </label>
              <textarea
                id={`note-${p.id}`}
                value={note}
                onChange={e => setNote(e.target.value)}
                rows={2}
                maxLength={2000}
                placeholder={t(m.reasonPlaceholder)}
                className="mt-1.5 w-full rounded-lg border bg-background p-2.5 text-sm"
              />

              <div className="mt-3 flex flex-wrap gap-2">
                {DECISIONS.map(d => (
                  <Button key={d.key} size="sm" variant={d.variant} disabled={acting || transcript === null || transcriptError}
                          onClick={() => decide(p.id, d.key)}>
                    <d.icon className="size-4" /> {t(d.label)}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

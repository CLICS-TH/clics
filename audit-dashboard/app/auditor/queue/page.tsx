'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { apiFetch } from '@/lib/api';
import { getUser, canAudit } from '@/lib/auth';
import { Badge } from '@/components/ui/badge';
import { Check } from 'lucide-react';
import { PageIntro } from '@/components/PageIntro';
import { Input } from '@/components/ui/input';
import { StateMessage } from '@/components/ui/state-message';
import { auditor } from '@/lib/i18n/messages/auditor';
import { useT } from '@/lib/i18n/use-t';
import { dateLocale } from '@/lib/i18n/format';
import { common } from '@/lib/i18n/messages/common';

const m = auditor.queue;

interface CleItem {
  id: string; ended_at: string; turn_count: number; token_count: number; scored?: boolean;
  // Optional case/pseudonym fields — included in the client-side filter when the API sends them.
  pseudonym?: string | null; title?: string | null; chief_complaint?: string | null;
}

export default function AuditorQueue() {
  const [ples, setPlEs] = useState<CleItem[] | null>(null); // null = still loading
  const [err, setErr] = useState(false);
  const [filter, setFilter] = useState(''); // client-side only — the queue is small
  const router = useRouter();
  const { lang, t } = useT();
  // Thai dates in the Buddhist era, as on every other dashboard page; English dates day-first.
  const day = (iso: string) => new Date(iso).toLocaleDateString(dateLocale(lang));
  const meta = (p: CleItem) => t(m.rowMeta, { turns: p.turn_count, tokens: p.token_count });
  const [remainingBefore, remainingAfter] = t(m.remaining).split('{n}');

  // Fetch only sets state in its async callbacks — keeping the synchronous loading-reset out of the
  // mount effect (react-hooks/set-state-in-effect). apiFetch NEVER rejects: a 500 or a network failure
  // resolves with a non-array {error} body. That used to be read as an empty queue ("No PLEs assigned
  // yet"), so a failed load told the rater they had nothing to do and the Retry state was unreachable.
  // Anything that is not an array is now an error; .catch stays as a belt for a thrown render error.
  const fetchQueue = useCallback(() => {
    apiFetch<CleItem[]>('/auditor/queue')
      .then(d => {
        if (Array.isArray(d)) setPlEs([...d].sort((a, b) => Number(!!a.scored) - Number(!!b.scored)));
        else setErr(true);
      })
      .catch(() => setErr(true));
  }, []);

  // Retry is a user event (setState here is fine): reset to the loading state, then refetch.
  const retry = () => { setErr(false); setPlEs(null); fetchQueue(); };

  useEffect(() => {
    if (!canAudit(getUser())) { router.push('/login'); return; }
    fetchQueue();
  }, [fetchQueue, router]);

  const list = ples ?? [];
  const toScore = list.filter(p => !p.scored).length;

  // Narrow the visible rows by pseudonym / case text (plus the row's visible date/counts).
  const needle = filter.trim().toLowerCase();
  const visible = needle
    ? list.filter(p =>
        [p.pseudonym, p.title, p.chief_complaint, p.id, day(p.ended_at), meta(p)]
          .filter(Boolean).join(' ').toLowerCase().includes(needle))
    : list;

  return (
    <>
      <div className="max-w-2xl mx-auto p-6 md:p-10">
      <PageIntro
        eyebrow={t(m.eyebrow)}
        title={t(m.title)}
        subtitle={t(m.subtitle)}
      />
      <Link href="/auditor/booth"
        className="mb-6 block rounded-xl border border-dashed p-4 hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
        <p className="font-medium text-foreground">{t(m.boothTitle)}</p>
        <p className="text-sm text-muted-foreground">{t(m.boothBody)}</p>
      </Link>
      {list.length > 0 && (
        <>
          <p className="text-sm text-muted-foreground mb-4">
            {remainingBefore}<span className="font-semibold text-foreground">{toScore}</span>{remainingAfter}
            {toScore === 0 && ` — ${t(m.allScored)}`}
          </p>
          <Input
            className="mb-4 max-w-sm"
            placeholder={t(m.filterPlaceholder)}
            aria-label={t(m.filterAria)}
            value={filter} onChange={e => setFilter(e.target.value)} />
        </>
      )}
      {err
        ? <StateMessage kind="error" center onRetry={retry} title={t(m.loadFailedTitle)}>
            {t(m.loadFailedBody)}
          </StateMessage>
        : ples === null
        ? <StateMessage kind="loading" center title={t(common.ui.loading)} />
        : list.length === 0
        ? <StateMessage kind="empty" center title={t(m.empty)} />
        : visible.length === 0
        ? <StateMessage kind="empty" center title={t(m.noMatch)} />
        : visible.map(p => (
          // role + tabIndex + keydown: a bare <div onClick> is not in the tab order, so an auditor
          // could not open a queued PLE without a pointer. Mirrors the fix already in the physician
          // portal (physician-ui/public/js/dashboard.js:308 and its keydown handler).
          <div key={p.id} role="button" tabIndex={0}
            aria-label={t(m.openAria, { date: day(p.ended_at) })}
            className={`border rounded-xl p-5 mb-3 cursor-pointer transition-all hover:-translate-y-0.5 hover:border-primary hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transform-none motion-reduce:transition-none ${p.scored ? 'bg-muted/50' : ''}`}
            onClick={() => router.push(`/auditor/ples/${p.id}`)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); router.push(`/auditor/ples/${p.id}`); }
            }}>
            <div className="flex justify-between items-center">
              <div>
                <p className="font-semibold">{t(m.rowTitle, { date: day(p.ended_at) })}</p>
                <p className="text-xs text-muted-foreground">{meta(p)}</p>
              </div>
              {p.scored
                ? <Badge variant="default"><Check className="size-3.5" /> {t(m.scored)}</Badge>
                : <Badge variant="outline">{t(m.toScore)}</Badge>}
            </div>
          </div>
        ))
      }
    </div>
    </>
  );
}

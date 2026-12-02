'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { apiFetchPaged } from '@/lib/api';
import { PageIntro } from '@/components/PageIntro';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { StateMessage } from '@/components/ui/state-message';
import { bangkokDate } from '@/lib/booth';
import { pickStored } from '@/lib/i18n/format';
import { booth as m } from '@/lib/i18n/messages/booth';
import { useT } from '@/lib/i18n/use-t';
import type { BoothQueueItem } from '@/lib/types';
import { common } from '@/lib/i18n/messages/common';
import { contentProps } from '@/lib/i18n/content';

// The backend serves the queue 50 plays a page.
const PER_PAGE = 50;

export default function BoothQueuePage() {
  const { lang, t } = useT();
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [queue, setQueue] = useState<{ plays: BoothQueueItem[]; total: number } | null>(null);
  const [err, setErr] = useState(false);
  const [turning, setTurning] = useState(false);
  const countLine = useRef<HTMLParagraphElement>(null);
  const shownPage = useRef(1);

  useEffect(() => {
    let live = true;
    apiFetchPaged<BoothQueueItem>(`/auditor/booth?page=${page}`).then(({ items, total, failed }) => {
      if (!live) return;
      if (failed) setErr(true); else setQueue({ plays: items, total });
      setTurning(false);
    });
    return () => { live = false; };
  }, [page, attempt]);
  // The list stays mounted while the next page loads; once it lands, focus moves to the count line, which names the
  // page, so a keyboard user is not dropped back at the top of the document.
  const go = (n: number) => { setTurning(true); setPage(n); };
  useEffect(() => {
    if (!turning && queue && page !== shownPage.current) { shownPage.current = page; countLine.current?.focus(); }
  }, [turning, queue, page]);
  const retry = () => { setErr(false); setQueue(null); setAttempt((a) => a + 1); };
  const pages = queue ? Math.max(1, Math.ceil(queue.total / PER_PAGE)) : 1;
  const pageOf = t(m.queue.pageOf, { page, pages });

  return (
    <div className="mx-auto max-w-2xl p-6 md:p-10">
      <PageIntro
        eyebrow={t(m.queue.eyebrow)}
        title={t(m.queue.title)}
        subtitle={t(m.queue.subtitle)}
        action={<Link href="/auditor/queue" className="text-sm font-medium text-link underline underline-offset-2">{t(m.queue.back)}</Link>}
      />
      {err
        ? <StateMessage kind="error" center onRetry={retry} title={t(m.queue.loadFailed)} />
        : queue === null
        ? <StateMessage kind="loading" center title={t(common.ui.loading)} />
        : queue.total === 0
        ? <StateMessage kind="empty" center title={t(m.queue.empty)} />
        : (
          <>
            <p ref={countLine} tabIndex={-1} aria-live="polite" className="mb-3 text-sm text-muted-foreground tabular-nums focus-visible:outline-none">
              {t(queue.total === 1 ? m.queue.playsOne : m.queue.plays, { n: queue.total })}{pages > 1 ? ` · ${pageOf}` : ''}
            </p>
            <ul className="space-y-3" aria-busy={turning}>
              {queue.plays.map((p) => (
                <li key={p.id}>
                  <Link href={`/auditor/booth/${p.id}`}
                    className={`block rounded-xl border p-5 hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${p.audited ? 'bg-muted/50' : ''}`}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-[1_1_14rem] space-y-1">
                        {/* The teaser is the case file's own text: stored content, in the reader's language. */}
                        <p className="font-medium text-foreground [overflow-wrap:anywhere]" {...contentProps(pickStored(lang, p.case.teaser.th, p.case.teaser.en), lang)}>{pickStored(lang, p.case.teaser.th, p.case.teaser.en)}</p>
                        <p className="text-sm text-muted-foreground tabular-nums">{t(m.queue.playedOn, { date: bangkokDate(p.played_on, lang) })}</p>
                      </div>
                      {p.audited
                        ? <Badge variant="default" className="shrink-0"><Check className="size-3.5" /> {t(m.queue.scored)}</Badge>
                        : <Badge variant="outline" className="shrink-0">{t(m.queue.toScore)}</Badge>}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
            {pages > 1 && (
              <nav aria-label={t(m.queue.pages)} className="mt-6 flex items-center justify-center gap-3">
                <Button variant="outline" size="icon" aria-label={t(m.queue.previousPage)} disabled={turning || page <= 1} onClick={() => go(page - 1)}>
                  <ChevronLeft />
                </Button>
                <span className="min-w-0 text-center text-sm text-muted-foreground tabular-nums">
                  {pageOf}
                </span>
                <Button variant="outline" size="icon" aria-label={t(m.queue.nextPage)} disabled={turning || page >= pages} onClick={() => go(page + 1)}>
                  <ChevronRight />
                </Button>
              </nav>
            )}
          </>
        )}
    </div>
  );
}

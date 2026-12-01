'use client';
import { useT } from '@/lib/i18n/use-t';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { apiFetch } from '@/lib/api';
import { PageIntro } from '@/components/PageIntro';
import { TranscriptView } from '@/components/TranscriptView';
import { Button } from '@/components/ui/button';
import { STATUS_MAP } from '@/lib/labels';
import type { CleTranscript } from '@/lib/types';
import { pickStored } from '@/lib/i18n/format';
import { oversight } from '@/lib/i18n/messages/oversight';
import { common } from '@/lib/i18n/messages/common';
import { contentProps } from '@/lib/i18n/content';

const m = oversight.pleDetail;

export default function AdminTranscriptPage() {
  const { lang, t } = useT();
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<CleTranscript | null>(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    // .catch a network/non-JSON failure too — without it the page hangs on "Loading…" forever.
    apiFetch<CleTranscript>(`/admin/ples/${id}/transcript`).then(d => {
      if (d?.error) setNotFound(true); else setData(d);
    }).catch(() => setNotFound(true));
  }, [id]);

  if (notFound) return (
    <div className="max-w-3xl mx-auto p-6 md:p-10">
      <p className="text-muted-foreground">{t(m.notFound)}</p>
      <Button variant="outline" className="mt-4" onClick={() => history.back()}>{t(common.ui.back)}</Button>
    </div>
  );
  if (!data) return (
    <div className="max-w-3xl mx-auto p-6 md:p-10"><p className="text-muted-foreground">{t(common.ui.loading)}</p></div>
  );

  const { ple, messages = [] } = data;
  const physician = ple.professionals;
  // Stored content, shown as stored: the PLE's title or chief complaint, the physician and the specialty.
  const stored = ple.title || ple.chief_complaint;
  const who = [
    pickStored(lang, physician?.full_name_th, physician?.full_name_en),
    physician?.pseudonym,
    pickStored(lang, ple.specialties?.name_th, ple.specialties?.name_en),
  ].filter(Boolean).join(' · ');

  return (
    <div className="max-w-3xl mx-auto p-6 md:p-10">
      <PageIntro
        eyebrow={t(m.eyebrow)}
        title={stored ? <span {...contentProps(stored, lang)}>{stored}</span> : t(m.sessionFallback)}
        subtitle={<><span {...contentProps(who, lang)}>{who}</span> — {STATUS_MAP[ple.status] ? t(STATUS_MAP[ple.status]) : ple.status} · {t(m.turns, { n: ple.turn_count ?? 0 })}</>}
      />
      <div className="mb-4">
        <Button variant="outline" size="sm" onClick={() => history.back()}>{t(common.ui.back)}</Button>
      </div>
      {messages.length === 0
        ? <p className="text-muted-foreground text-sm py-8 text-center">{t(m.noMessages)}</p>
        : <TranscriptView messages={messages} />}
    </div>
  );
}

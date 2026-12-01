'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch } from '@/lib/api';
import { getUser } from '@/lib/auth';
import { PageIntro } from '@/components/PageIntro';
import { Skeleton } from '@/components/Skeleton';
import { useIsMobile } from '@/components/ViewportProvider';
import { oversight } from '@/lib/i18n/messages/oversight';
import { useT } from '@/lib/i18n/use-t';
import { dateLocale } from '@/lib/i18n/format';
import { contentProps } from '@/lib/i18n/content';
import { ROLE_LABELS } from '@/lib/labels';

const m = oversight.ethics;

// Tier-4 ethics committee: read-only audit trail (access/scoring/provisioning events). No transcripts.
type Ev = {
  id: string; created_at: string; actor_role?: string | null; action: string;
  target_type?: string | null; target_id?: string | null;
};
type LogResp = { events: Ev[]; total: number };

export default function EthicsPage() {
  const router = useRouter();
  const mobile = useIsMobile();
  const { t, lang } = useT();
  // A known role reads as its label. A value the dashboard has no label for is shown as recorded and marked.
  const roleOf = (r?: string | null) => (!r ? '—' : ROLE_LABELS[r] ? t(ROLE_LABELS[r]) : <span {...contentProps(r, lang)}>{r}</span>);
  // The action and the target's type are the log's own codes, the same in either language; the id is stored.
  const targetOf = (e: Ev) => (e.target_type ? <>{e.target_type}:<span {...contentProps(e.target_id ?? '', lang)}>{e.target_id ?? ''}</span></> : null);
  const [log, setLog] = useState<LogResp | null>(null);
  useEffect(() => {
    const role = getUser()?.role;
    if (role !== 'ethics' && role !== 'superadmin') { router.push('/home'); return; }
    apiFetch<LogResp>('/oversight/audit-log').then(setLog).catch(() => setLog({ events: [], total: 0 }));
  }, [router]);

  return (
    <div className="max-w-4xl mx-auto p-6 md:p-10 space-y-6">
      <PageIntro
        eyebrow={t(m.eyebrow)}
        title={t(m.title)}
        subtitle={t(m.subtitle)}
      />
      {!log ? <Skeleton className="h-64 w-full" /> : log.events.length === 0 ? (
        <div className="text-muted-foreground">{t(m.empty)}</div>
      ) : mobile ? (
        /* Phone: stacked cards (the 4-col table would force horizontal scroll). */
        <div className="space-y-3">
          {log.events.map((e) => (
            <div key={e.id} className="rounded-xl border border-border p-4 space-y-1">
              <p className="font-mono text-sm break-all">{e.action}</p>
              <p className="text-xs tabular-nums text-muted-foreground">{new Date(e.created_at).toLocaleString(dateLocale(lang))}</p>
              <p className="text-xs text-muted-foreground">
                {roleOf(e.actor_role)}{e.target_type ? <> · {targetOf(e)}</> : null}
              </p>
            </div>
          ))}
          <p className="text-xs text-muted-foreground">{t(m.count, { shown: log.events.length, total: log.total })}</p>
        </div>
      ) : (
        <div className="border rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-secondary text-left">
              <tr>
                <th className="p-3 font-medium">{t(m.colTime)}</th>
                <th className="p-3 font-medium">{t(m.colRole)}</th>
                <th className="p-3 font-medium">{t(m.colAction)}</th>
                <th className="p-3 font-medium">{t(m.colTarget)}</th>
              </tr>
            </thead>
            <tbody>
              {log.events.map((e) => (
                <tr key={e.id} className="border-t">
                  <td className="p-3 tabular-nums text-muted-foreground whitespace-nowrap">{new Date(e.created_at).toLocaleString(dateLocale(lang))}</td>
                  <td className="p-3">{roleOf(e.actor_role)}</td>
                  <td className="p-3 font-mono">{e.action}</td>
                  <td className="p-3 text-muted-foreground">{targetOf(e) ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="p-3 text-xs text-muted-foreground">{t(m.count, { shown: log.events.length, total: log.total })}</p>
        </div>
      )}
    </div>
  );
}

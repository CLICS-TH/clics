'use client';
import { useT } from '@/lib/i18n/use-t';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { apiFetch } from '@/lib/api';
import { getUser } from '@/lib/auth';
import { LpdpChart } from '@/components/LpdpChart';
import { PageIntro } from '@/components/PageIntro';
import { Button } from '@/components/ui/button';
import { STATUS_MAP, caseCategory } from '@/lib/labels';
import type { PhysicianProfile, ProfileSession } from '@/lib/types';
import { dateLocale, pickStored } from '@/lib/i18n/format';
import { oversight } from '@/lib/i18n/messages/oversight';
import { common } from '@/lib/i18n/messages/common';
import { contentProps } from '@/lib/i18n/content';

const m = oversight.lpdp;

type GroupBy = 'status' | 'case' | 'folder';
const round = (x: number) => Math.round(x);

export default function PhysicianProfilePage() {
  const { lang, t } = useT();
  const { id } = useParams<{ id: string }>();
  const [profile, setProfile] = useState<PhysicianProfile | null>(null);
  const [group, setGroup] = useState<GroupBy>('status');

  useEffect(() => {
    // On 404/403 apiFetch resolves with the JSON error body (no .physician) — keep it so the
    // error card below renders; a rejected fetch gets an empty object for the same reason.
    apiFetch<PhysicianProfile>(`/admin/physicians/${id}/profile`).then(setProfile).catch(() => setProfile({}));
  }, [id]);

  if (!profile) return (
    <div className="max-w-3xl mx-auto p-6 md:p-10"><p className="text-muted-foreground">{t(common.ui.loading)}</p></div>
  );

  if (!profile.physician) return (
    <div className="max-w-3xl mx-auto p-6 md:p-10">
      <div className="border rounded-xl p-5 text-sm text-muted-foreground">
        {t(m.loadError)}
      </div>
    </div>
  );

  const { physician, sessions = [], lpdp = [] } = profile;
  const chartData = lpdp.map((s, i: number) => ({ label: t(m.chartPoint, { n: i + 1 }), composite_score: Number(s.composite_score) }));

  const keyFor = (s: ProfileSession) =>
    group === 'status' ? (STATUS_MAP[s.status] ? t(STATUS_MAP[s.status]) : s.status)
    : group === 'case' ? t(caseCategory(s.chief_complaint))
    : (s.folder_name || t(m.uncategorized));

  // A folder's name is stored content; a status, a case type and the no-folder heading are interface text.
  const folderNames = new Set(group === 'folder' ? sessions.map((s) => s.folder_name).filter(Boolean) : []);
  const groups: Record<string, ProfileSession[]> = {};
  sessions.forEach((s) => { (groups[keyFor(s)] ??= []).push(s); });

  const tabs: [GroupBy, string][] = [
    ['status', t(m.tabStatus)], ['case', t(m.tabCase)], ['folder', t(m.tabFolder)],
  ];

  return (
    <div className="max-w-3xl mx-auto p-6 md:p-10">
      <PageIntro
        eyebrow={t(getUser()?.role === 'superadmin' ? m.eyebrowSuperadmin : m.eyebrowAdmin)}
        title={<span {...contentProps(pickStored(lang, physician.full_name_th, physician.full_name_en), lang)}>{pickStored(lang, physician.full_name_th, physician.full_name_en)}{physician.pseudonym ? ` · ${physician.pseudonym}` : ''}</span>}
        subtitle={<>{physician.specialty ? <><span {...contentProps(physician.specialty, lang)}>{physician.specialty}</span> — </> : null}{t(m.subtitle)}</>}
      />

      {chartData.length > 0 && <div className="mb-6"><LpdpChart data={chartData} /></div>}

      <div className="flex gap-2 mb-4">
        {tabs.map(([g, l]) => (
          <Button key={g} size="sm" variant={group === g ? 'default' : 'outline'} onClick={() => setGroup(g)}>{l}</Button>
        ))}
      </div>

      {sessions.length === 0 ? (
        <p className="text-muted-foreground text-sm py-8 text-center">{t(m.noSessions)}</p>
      ) : Object.entries(groups).map(([label, items]) => (
        <div key={label} className="mb-5">
          <h3 className="text-base font-semibold text-link mb-2">{folderNames.has(label) ? <span {...contentProps(label, lang)}>{label}</span> : label} <span className="text-muted-foreground font-normal">({items.length})</span></h3>
          <div className="space-y-2">
            {items.map((s) => {
              const humanAvg = s.audits?.length
                ? round(s.audits.reduce((a: number, x) => a + Number(x.composite_score), 0) / s.audits.length)
                : null;
              return (
                // The whole card links to the session transcript so an admin can explore the chat history.
                <Link key={s.id} href={`/admin/ples/${s.id}`}
                  className="block border rounded-xl p-4 transition-colors hover:border-primary hover:shadow-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate" {...contentProps(s.chief_complaint || '—', lang)}>{s.chief_complaint || '—'}</p>
                      <p className="text-xs text-muted-foreground">
                        {new Date(s.started_at).toLocaleDateString(dateLocale(lang))} · {t(m.turns, { n: s.turn_count ?? 0 })} · {STATUS_MAP[s.status] ? t(STATUS_MAP[s.status]) : s.status}
                      </p>
                    </div>
                    <div className="text-right whitespace-nowrap text-sm">
                      <p>{t(m.aiScore)} <span className="font-semibold">{s.ai ? round(Number(s.ai.composite_score)) : '—'}</span></p>
                      <p className="text-muted-foreground">{t(m.auditorScore)} {humanAvg != null ? t(m.scoreN, { score: humanAvg, n: s.audits?.length ?? 0 }) : '—'}</p>
                    </div>
                  </div>
                  {/* WHO scored it — traceability of each evaluation. */}
                  {(s.audits?.length ?? 0) > 0 && (
                    <p className="mt-2 border-t border-border/60 pt-2 text-xs text-muted-foreground">
                      {t(m.scoredBy)}{' '}
                      {(s.audits ?? []).map((a, i) => (
                        <span key={i}>
                          {i > 0 ? ' · ' : ''}
                          {a.auditor_name ? <span {...contentProps(a.auditor_name, lang)}>{a.auditor_name}</span> : t(common.ui.unknownName)} ({round(Number(a.composite_score))})
                        </span>
                      ))}
                    </p>
                  )}
                  <p className="mt-2 text-xs text-link">{t(m.viewChat)}</p>
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

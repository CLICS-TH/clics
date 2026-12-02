'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { PageIntro } from '@/components/PageIntro';
import { RoleBadge } from '@/components/RoleBadge';
import { RoleHero, type HeroAction } from '@/components/RoleHero';
import { CardGridSkeleton } from '@/components/Skeleton';
import { apiFetch } from '@/lib/api';
import { canAudit } from '@/lib/auth';
import { useAuthUser } from '@/lib/client-store';
import { pleStatusCards } from '@/lib/labels';
import { Pis7Radar } from '@/components/Pis7Radar';
import { pis7Conclusion } from '@/lib/pis7-delta';
import type { Stat } from '@/components/StatStrip';
import type { CleStats, AuditorCalibration } from '@/lib/types';
import { StateMessage } from '@/components/ui/state-message';
import { pickStored } from '@/lib/i18n/format';
import { home as m } from '@/lib/i18n/messages/home';
import { useT } from '@/lib/i18n/use-t';
import { common } from '@/lib/i18n/messages/common';
import { contentProps } from '@/lib/i18n/content';

type IccResp = { icc: number | null; n: number; locked?: boolean };
type QueueItem = { id: string; scored?: boolean };

// /home is the role-aware hero landing for Admin (B) and Auditor (D). Superadmin (A) lands on
// /admin/overview; Physician (C) lives in the separate portal. Each role gets a greeting + a strip
// of their key numbers (from existing endpoints) + their primary action.
export default function HomePage() {
  const user = useAuthUser();
  const router = useRouter();
  const { lang, t } = useT();
  const [adminStats, setAdminStats] = useState<CleStats | null>(null);
  const [queue, setQueue] = useState<QueueItem[] | null>(null);
  const [icc, setIcc] = useState<IccResp | null>(null);
  const [calib, setCalib] = useState<AuditorCalibration | null>(null);

  const role = user?.role;
  const isAdmin = role === 'admin';
  const isAuditor = canAudit(user);

  // Fetch only sets state in async callbacks (keeps the synchronous reset out of the effect so the
  // blocking react-hooks/set-state-in-effect lint passes — mirrors auditor/queue/page.tsx).
  const load = useCallback(() => {
    if (isAdmin) {
      apiFetch<CleStats>('/admin/stats').then(d => setAdminStats(d ?? {})).catch(() => setAdminStats({}));
    }
    if (isAuditor) {
      apiFetch<QueueItem[]>('/auditor/queue').then(d => setQueue(Array.isArray(d) ? d : [])).catch(() => setQueue([]));
      apiFetch<IccResp>('/auditor/icc').then(d => setIcc(d ?? { icc: null, n: 0 })).catch(() => setIcc({ icc: null, n: 0 }));
      apiFetch<AuditorCalibration>('/auditor/calibration').then(d => setCalib(d ?? { n: 0, auditor: null, ai: null })).catch(() => setCalib({ n: 0, auditor: null, ai: null }));
    }
  }, [isAdmin, isAuditor]);

  useEffect(() => {
    if (role === 'superadmin') { router.replace('/admin/overview'); return; } // exec overview is their hero
    load();
  }, [role, router, load]);

  // The name is stored content: shown as stored, marked data-content.
  const greeting = <>{t(common.ui.greeting)} <span {...contentProps(user ? pickStored(lang, user.full_name_th, user.full_name_en) : '', lang)}>{user ? pickStored(lang, user.full_name_th, user.full_name_en) : ''}</span></>;

  function body() {
    if (!user || role === 'superadmin') return <CardGridSkeleton cards={5} />; // first render / redirecting

    if (isAdmin) {
      if (!adminStats) {
        return (
          <>
            <PageIntro eyebrow={t(m.admin.eyebrow)} title={greeting} action={<RoleBadge />} />
            <CardGridSkeleton cards={5} />
          </>
        );
      }
      const stats: Stat[] = pleStatusCards(adminStats).map(c => ({
        value: c.value,
        label: t(c.label),
        href: `/admin/ples${c.key ? `?status=${c.key}` : ''}`,
      }));
      const actions: HeroAction[] = [
        { label: t(m.admin.managePles), href: '/admin/ples' },
        { label: t(m.admin.qaQueue), href: '/admin/flagged', variant: 'outline' },
        { label: t(m.admin.invites), href: '/admin/invites', variant: 'outline' },
      ];
      return (
        <RoleHero
          eyebrow={t(m.admin.eyebrow)}
          greeting={greeting}
          subtitle={t(m.admin.subtitle)}
          badge={<RoleBadge />}
          stats={stats}
          statsClassName="grid grid-cols-2 gap-4 @min-[480px]:grid-cols-3 @min-[768px]:grid-cols-5"
          actions={actions}
        />
      );
    }

    if (isAuditor) {
      if (!queue || !icc) {
        return (
          <>
            <PageIntro eyebrow={t(m.auditor.eyebrow)} title={greeting} action={<RoleBadge />} />
            <CardGridSkeleton cards={4} />
          </>
        );
      }
      const toScore = queue.filter(q => !q.scored).length;
      const scored = queue.filter(q => q.scored).length;
      const stats: Stat[] = [
        { value: toScore, label: t(m.auditor.toScore), tone: toScore > 0 ? 'warn' : 'default', href: '/auditor/queue' },
        { value: scored, label: t(m.auditor.scored), tone: 'pass', href: '/auditor/queue' },
        { value: queue.length, label: t(m.auditor.assigned), href: '/auditor/queue' },
        // During a calibration round this is withheld, not absent. A bare '—' is what a rater who has
        // never scored anything sees, so without the label the console reads as having lost their work.
        // Text, not an emoji and never a bare '—': withheld must not look like empty.
        { value: icc.locked ? t(m.auditor.iccLockedValue) : icc.icc != null ? icc.icc.toFixed(2) : '—',
          label: icc.locked ? t(m.auditor.myIccLocked) : icc.n ? t(m.auditor.myIccN, { n: icc.n }) : t(m.auditor.myIcc) },
      ];
      const actions: HeroAction[] = [{ label: t(m.auditor.startScoring), href: '/auditor/queue' }];
      return (
        <div className="space-y-8">
          <RoleHero
            eyebrow={t(m.auditor.eyebrow)}
            greeting={greeting}
            subtitle={t(m.auditor.subtitle)}
            badge={<RoleBadge />}
            stats={stats}
            actions={actions}
          />
          {/* Withheld for the round, and said so. Both radars below are gated on n > 0, so with the
              lock on they simply vanish — indistinguishable from having scored nothing. Wording
              mirrors the score page's locked banner so the same round explains itself the same way. */}
          {calib?.locked && (
            <StateMessage kind="locked" heading="h2" title={t(m.calibration.lockedTitle)}>
              <p className="text-muted-foreground">{t(m.calibration.lockedBody)}</p>
            </StateMessage>
          )}
          {/* Aggregate calibration radar: your mean PIS-7 vs the AI's across everything you've scored.
              Only meaningful once at least one scored PLE has an AI evaluation to pair with (n>0). */}
          {calib && calib.n > 0 && calib.auditor && calib.ai && (
            <div className="rounded-xl border p-5">
              <h2 className="font-sans text-lg font-semibold mb-1">{t(m.calibration.aiTitle)} <span className="text-sm font-normal text-muted-foreground">· n={calib.n}</span></h2>
              <p className="text-sm text-muted-foreground mb-3">{t(m.calibration.aiBody)}</p>
              <Pis7Radar ai={calib.ai} human={calib.auditor} />
              <p className="text-sm text-muted-foreground mt-2 leading-relaxed">{pis7Conclusion(calib.ai, calib.auditor, lang)}</p>
            </div>
          )}
          {/* Peer calibration (toggle): your mean vs the auditor-cohort mean across the same PLEs. */}
          {calib && calib.n > 0 && calib.auditor && calib.peer && (
            <div className="rounded-xl border p-5">
              <h2 className="font-sans text-lg font-semibold mb-1">{t(m.calibration.peerTitle)} <span className="text-sm font-normal text-muted-foreground">· n={calib.n}</span></h2>
              <p className="text-sm text-muted-foreground mb-3">{t(m.calibration.peerBody)}</p>
              <Pis7Radar peer={calib.peer} human={calib.auditor} />
              <p className="text-sm text-muted-foreground mt-2 leading-relaxed">{pis7Conclusion(calib.peer, calib.auditor, lang, m.calibration.peerRef)}</p>
            </div>
          )}
        </div>
      );
    }

    // Defensive fallback (a physician without can_audit shouldn't reach /home — they use the portal).
    return (
      <PageIntro
        eyebrow={t(m.fallback.eyebrow)}
        title={greeting}
        subtitle={t(m.fallback.subtitle)}
      />
    );
  }

  return <div className="mx-auto w-full max-w-5xl p-8 md:p-12">{body()}</div>;
}

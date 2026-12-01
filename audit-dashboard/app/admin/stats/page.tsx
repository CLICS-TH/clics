'use client';
import { useT } from '@/lib/i18n/use-t';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { getUser } from '@/lib/auth';
import { pleStatusCards } from '@/lib/labels';
import { PageIntro } from '@/components/PageIntro';
import { StateMessage } from '@/components/ui/state-message';
import { CardGridSkeleton } from '@/components/Skeleton';
import type { CleStats, IccData } from '@/lib/types';

export default function StatsPage() {
  const { t } = useT();
  const [stats, setStats] = useState<CleStats | null>(null);
  const [icc, setIcc] = useState<IccData | null>(null);
  const [statsErr, setStatsErr] = useState(false);
  useEffect(() => {
    // .catch so a failed load shows an error instead of hanging on the skeleton forever.
    // apiFetch never rejects — a failed load is an {error} body, which is not a stats object.
    apiFetch<CleStats>('/admin/stats').then(d => { if (d && !(d as { error?: unknown }).error) setStats(d); else setStatsErr(true); }).catch(() => setStatsErr(true));
    // /admin/icc is superadmin-only — for admins it 403s and the section silently hides,
    // so don't fire the request at all unless the viewer is a superadmin.
    if (getUser()?.role === 'superadmin') apiFetch<IccData>('/admin/icc').then(setIcc).catch(() => {});
  }, []);
  if (statsErr) return (
    <div className="mx-auto max-w-4xl p-6 md:p-8">
      <StateMessage kind="error" center onRetry={() => location.reload()} title="โหลดสถิติไม่สำเร็จ / Could not load stats." />
    </div>
  );
  if (!stats) return (
    <>
      <div className="mx-auto max-w-4xl space-y-8 p-6 md:p-8">
        <div className="h-7 w-72 animate-pulse rounded bg-muted" />
        <CardGridSkeleton />
      </div>
    </>
  );
  // Shared card set (lib/labels.ts) — every status covered so the cards reconcile to the total.
  // Each card drills into /admin/ples filtered by that category (key '' = all).
  const cards = pleStatusCards(stats);
  return (
    <>
      <div className="max-w-4xl mx-auto p-6 md:p-10">
      <PageIntro
        eyebrow="Admin · Pilot Statistics"
        title="สถิติ Pilot Study"
        subtitle="Pilot Study Statistics — ภาพรวมความคืบหน้าและคุณภาพ"
      />
      <div className="grid grid-cols-2 @min-[768px]:grid-cols-5 gap-4 mb-2">
        {cards.map(c => (
          <Link key={c.key} href={`/admin/ples${c.key ? `?status=${c.key}` : ''}`}
            className="border rounded-xl p-4 text-center block hover:bg-secondary hover:border-primary/40 transition-colors cursor-pointer"
            title="คลิกเพื่อดูรายชื่อในหมวดนี้ / Click to explore this category">
            <p className="text-3xl font-bold text-primary">{c.value}</p>
            <p className="text-xs text-muted-foreground mt-1">{t(c.label)}</p>
          </Link>
        ))}
      </div>
      <p className="text-sm text-muted-foreground mb-8">
        คลิกการ์ดเพื่อดูรายการในหมวดนั้น · Click a card to explore its sessions · ประเมินแล้ว + รอ QA + ไม่ผ่านเกณฑ์ + กำลังดำเนินการ = ทั้งหมด
      </p>
      {icc?.overall && (
        <div className="border rounded-xl p-5">
          <h2 className="text-lg font-semibold mb-2">ICC ปัจจุบัน (AI vs Auditor)</h2>
          <p className="text-3xl font-bold text-primary">{icc.overall.icc}</p>
          <p className="text-sm text-muted-foreground">95% CI: [{icc.overall.lower}, {icc.overall.upper}] · n={icc.overall.n}</p>
          <p className={`text-sm font-medium mt-1 ${(icc.overall.icc ?? 0) >= 0.75 ? 'text-[var(--ok)]' : 'text-danger'}`}>
            {icc.overall.interpretation}
          </p>
        </div>
      )}
    </div>
    </>
  );
}

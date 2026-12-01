'use client';
import { useT } from '@/lib/i18n/use-t';
import Link from 'next/link';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { apiFetch, apiFetchPaged } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { PageIntro } from '@/components/PageIntro';
import { useIsMobile } from '@/components/ViewportProvider';
import { STATUS_MAP } from '@/lib/labels';
import { BiLabel } from '@/components/BiLabel';
import { dateLocale, pickStored } from '@/lib/i18n/format';
import { oversight } from '@/lib/i18n/messages/oversight';
import { tNow } from '@/lib/i18n/use-t';
import { toast } from '@/components/Overlays';
import type { CleRow, Auditor, Council, ApiResult } from '@/lib/types';
import { Check } from 'lucide-react';
import { common } from '@/lib/i18n/messages/common';
import { contentProps } from '@/lib/i18n/content';

const m = oversight.ples;
const PAGE_SIZE = 50;

// Color-code status so admins can triage at a glance. The tones are Badge variants on the shared
// --notice/--error/--chart-pass tokens (this table used to carry amber-100 / destructive-10, and the
// "did not pass" badge measured 4.02:1 light and 2.69:1 dark). The status TEXT is always shown, so
// colour is never the only signal. ple_pass and evaluated share the "passing" tone.
const STATUS_TONE: Record<string, 'ok' | 'notice' | 'error'> = {
  ple_pass: 'ok',
  evaluated: 'ok',
  ple_flag_t2: 'notice',
  ple_fail_t1: 'error',
};
function StatusBadge({ status }: { status: string }) {
  const { t } = useT();
  return <Badge variant={STATUS_TONE[status] ?? 'outline'}>{STATUS_MAP[status] ? t(STATUS_MAP[status]) : status}</Badge>;
}

function AdminClesContent() {
  const { lang, t } = useT();
  // The ?status= drill-down (from the Stats cards) seeds the initial filter. useSearchParams is
  // SSR-consistent, so this avoids a setState-in-effect and the hydration mismatch a window read
  // would cause — the component is wrapped in <Suspense> below (Next requires it for useSearchParams).
  const searchParams = useSearchParams();
  const [ples, setPlEs] = useState<CleRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [filter, setFilter] = useState(searchParams.get('status') || '');
  const [auditors, setAuditors] = useState<Auditor[]>([]);
  const [councils, setCouncils] = useState<Record<string, Council>>({});
  const [peerOn, setPeerOn] = useState(false);   // peer_calibration toggle → allow multi-auditor assign
  const mobile = useIsMobile();

  // Fetch one page (newest-first), filtered SERVER-side by the active status, then append (offset>0)
  // or replace (offset 0). The backend maps the 'in_progress' bucket to its three live statuses, so
  // a Stats drill-down stays correct across pages (not just over already-loaded rows).
  // Monotonic request token: a fast filter change (or Load-more mid-change) fires overlapping GETs;
  // only the most recently-issued one may apply, so a slow stale response can't overwrite the list.
  const reqSeq = useRef(0);
  async function loadPage(offset: number) {
    const my = ++reqSeq.current;
    const qs = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
    if (filter) qs.set('status', filter);
    const { items, total } = await apiFetchPaged<CleRow>(`/admin/ples?${qs.toString()}`);
    if (my !== reqSeq.current) return; // superseded by a newer filter/page — drop this response
    setTotal(total);
    setPlEs(prev => (offset === 0 ? items : [...prev, ...items]));
  }

  async function loadMore() {
    setLoadingMore(true);
    try { await loadPage(ples.length); }
    finally { setLoadingMore(false); }
  }

  // Auditors + councils once (the ?status= drill-down seeds the initial filter via useSearchParams above).
  useEffect(() => {
    apiFetch<Auditor[]>('/admin/auditors').then(d => setAuditors(Array.isArray(d) ? d : []));
    apiFetch<Council[]>('/admin/councils').then(d =>
      setCouncils(Object.fromEntries((Array.isArray(d) ? d : []).map((c: Council) => [c.id, c]))));
    // peer_calibration flag (readable by any authed user): when on, a PLE may take several auditors.
    apiFetch<{ peer_calibration?: boolean }>('/auth/pilot-mode').then(d => setPeerOn(d?.peer_calibration === true)).catch(() => {});
  }, []);

  // (Re)load page 0 whenever the status filter changes (incl. on mount).
  useEffect(() => { loadPage(0); /* eslint-disable-line react-hooks/exhaustive-deps */ }, [filter]);

  // Stored content: the council's name in the reader's language, and dates in that language's format.
  const councilName = (p: CleRow) => {
    const c = p.council_id ? councils[p.council_id] : null;
    return c ? <span {...contentProps(pickStored(lang, c.name_th, c.name_en), lang)}>{pickStored(lang, c.name_th, c.name_en)}</span> : '—';
  };
  const dateOf = (iso: string) => new Date(iso).toLocaleDateString(dateLocale(lang));
  // The id lets the row's assign control point at the name (aria-describedby) and keep its own label interface-only.
  const whoId = (p: CleRow) => `ple-who-${p.id}`;
  const physicianName = (p: CleRow) => (p.professionals?.full_name_th ? <span id={whoId(p)} {...contentProps(p.professionals.full_name_th, lang)}>{p.professionals.full_name_th}</span> : '—');
  const testMark = <span className="ml-2 text-xs uppercase tracking-wide text-muted-foreground border border-border rounded px-1">{t(m.testMark)}</span>;

  // Filter chips mirror the Stats page categories so the drill-down highlights the right one.
  const FILTERS: { key: string; label: string }[] = [
    { key: '', label: t(m.filterAll) },
    { key: 'in_progress', label: t(m.filterInProgress) },
    { key: 'evaluated', label: t(STATUS_MAP.evaluated) },
    { key: 'ple_flag_t2', label: t(STATUS_MAP.ple_flag_t2) },
    { key: 'ple_fail_t1', label: t(STATUS_MAP.ple_fail_t1) },
  ];

  // Shared assign control (used by both the desktop table and the mobile card list). When peer
  // calibration is ON, a PLE can take several auditors — keep offering the dropdown after the first
  // assignment and show the running count. When OFF, the original single-assignee behavior holds.
  const assignControl = (p: CleRow) => {
    if (p.status !== 'evaluated') return <span className="text-xs text-muted-foreground">—</span>;
    const assigned = p.assignment_count ?? (p.auditor_id ? 1 : 0);
    const showPicker = peerOn || !p.auditor_id;
    return (
      <div className="flex flex-col items-start gap-1">
        {assigned > 0 && (
          <span className="inline-flex items-center gap-1 text-xs text-[var(--ok)]">
            <Check className="size-3.5" /> {peerOn ? t(m.assignedCount, { n: assigned }) : t(m.assigned)}
          </span>
        )}
        {showPicker && (
          <Select className="max-w-[200px] px-2 py-1.5 text-xs"
            aria-label={t(m.assignAria)} aria-describedby={p.professionals?.full_name_th ? whoId(p) : undefined}
            value=""
            onChange={e => e.target.value && assign(p.id, e.target.value)}>
            <option value="">{assigned > 0 ? t(m.addAuditor) : t(m.pickAuditor)}</option>
            {auditors.map((a: Auditor) => <option key={a.id} value={a.id} {...contentProps(a.full_name_th, lang)}>{a.full_name_th}</option>)}
          </Select>
        )}
      </div>
    );
  };

  async function assign(pleId: string, auditorId: string) {
    try {
      const res = await apiFetch<ApiResult<unknown>>(`/admin/ples/${pleId}/assign`, { method: 'POST', body: JSON.stringify({ auditor_id: auditorId }) });
      if (res?.error) { toast(tNow(common.ui.failed, { error: String(res.error) }), 'error'); return; }
      // Re-fetch the currently-loaded range (newest-first, same filter) to reflect the assignment.
      const lim = Math.min(Math.max(ples.length, PAGE_SIZE), 200);
      const qs = new URLSearchParams({ limit: String(lim), offset: '0' });
      if (filter) qs.set('status', filter);
      const { items, total } = await apiFetchPaged<CleRow>(`/admin/ples?${qs.toString()}`);
      setTotal(total);
      setPlEs(items);
    } catch { toast(tNow(m.assignError), 'error'); }
  }

  return (
    <>
      <div className="max-w-5xl mx-auto p-6 md:p-10">
      <PageIntro
        eyebrow={t(m.eyebrow)}
        title={t(m.title)}
        subtitle={t(m.subtitle)}
      />
      <div className="flex gap-2 mb-3 flex-wrap">
        {FILTERS.map(f => (
          <Button key={f.key} variant={filter===f.key?'default':'outline'} size="sm" onClick={() => setFilter(f.key)}>
            {f.label}
          </Button>
        ))}
      </div>

      {/* Loaded-vs-total for the active (server-side) filter. */}
      <p className="mb-5 text-xs text-muted-foreground">
        {t(common.ui.showing, { shown: ples.length, total })}
      </p>

      {mobile ? (
        /* Mobile: stacked cards (full text, no squeezed columns) */
        <div className="space-y-3">
          {ples.map(p => (
            <div key={p.id} className="rounded-xl border border-border p-4">
              <div className="flex items-start justify-between gap-3">
                <p className="font-medium">{physicianName(p)}{p.is_test && testMark}</p>
                <StatusBadge status={p.status} />
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{dateOf(p.started_at)} · {councilName(p)}</p>
              <p className="mt-3 text-xs text-muted-foreground">{t(m.assignLabel)}</p>
              <div className="mt-1 flex items-center justify-between gap-2">
                {assignControl(p)}
                <Link href={`/admin/ples/${p.id}`} className="text-xs underline text-link">{t(m.viewChat)}</Link>
              </div>
            </div>
          ))}
        </div>
      ) : (
        /* Desktop: table */
        <Table label={t(m.tableLabel)} containerClassName="rounded-xl border">
          <TableHeader className="bg-secondary">
            <TableRow className="hover:bg-transparent">
              <TableHead className="h-auto px-4 py-3"><BiLabel m={m.colPhysician} /></TableHead>
              <TableHead className="h-auto px-4 py-3"><BiLabel m={m.colCouncil} /></TableHead>
              <TableHead className="h-auto px-4 py-3"><BiLabel m={m.colDate} /></TableHead>
              <TableHead className="h-auto px-4 py-3"><BiLabel m={m.colStatus} /></TableHead>
              <TableHead className="h-auto px-4 py-3"><BiLabel m={m.colAssign} /></TableHead>
              <TableHead className="h-auto px-4 py-3"><BiLabel m={m.colSession} /></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>{ples.map(p => (
            <TableRow key={p.id} className="hover:bg-secondary">
              <TableCell className="px-4 py-3">{physicianName(p)}{p.is_test && testMark}</TableCell>
              <TableCell className="px-4 py-3 text-muted-foreground">{councilName(p)}</TableCell>
              <TableCell className="px-4 py-3">{dateOf(p.started_at)}</TableCell>
              <TableCell className="px-4 py-3"><StatusBadge status={p.status} /></TableCell>
              <TableCell className="px-4 py-3">{assignControl(p)}</TableCell>
              <TableCell className="px-4 py-3"><Link href={`/admin/ples/${p.id}`} className="text-xs underline text-link">{t(m.view)}</Link></TableCell>
            </TableRow>
          ))}</TableBody>
        </Table>
      )}

      {ples.length < total && (
        <div className="mt-5 flex justify-center">
          <Button variant="outline" onClick={loadMore} disabled={loadingMore}>
            {loadingMore ? t(common.ui.loading) : t(common.ui.loadMore)}
          </Button>
        </div>
      )}
    </div>
    </>
  );
}

export default function AdminClesPage() {
  // useSearchParams (in AdminClesContent) requires a Suspense boundary in the App Router.
  return (
    <Suspense>
      <AdminClesContent />
    </Suspense>
  );
}

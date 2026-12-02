'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch, apiDownload } from '@/lib/api';
import { useAuthUser } from '@/lib/client-store';
import { PageIntro } from '@/components/PageIntro';
import { Skeleton } from '@/components/Skeleton';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { StateMessage } from '@/components/ui/state-message';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useIsMobile } from '@/components/ViewportProvider';
import { toast } from '@/components/Overlays';
import type { PayoutReport, PayoutRecipient, ApiResult } from '@/lib/types';
import { people } from '@/lib/i18n/messages/people';
import { shell } from '@/lib/i18n/messages/shell';
import { lt, useT, type T } from '@/lib/i18n/use-t';
import { common } from '@/lib/i18n/messages/common';
import { contentProps } from '@/lib/i18n/content';

const m = people.comp;

// Compensation payout pipeline (CLICS §12): baht/PLE rate + cap are superadmin-configurable. The superadmin
// sees real names + masked account, marks each physician paid (a reference), and exports a payout file.
// Admins (council-scoped) see the pseudonymized report only.
type Recipient = { physician: string | null; completed_cles: number; amount_thb: number };
type Report = { rate_thb_per_cle: number; cap_cles: number; n: number; total_thb: number; recipients: Recipient[] };
type Settings = { comp_rate_thb: number; comp_cap_cles: number };

// An amount in baht, written in the reader's language.
const bahtText = (t: T, n: number) => t(m.baht, { n: n.toLocaleString() });

export default function CompensationPage() {
  const router = useRouter();
  const { t, lang } = useT();
  const baht = (n: number) => bahtText(t, n);
  const mobile = useIsMobile();
  const user = useAuthUser();
  const role = user?.role;
  const [report, setReport] = useState<Report | null>(null);          // admin (pseudonymized)
  const [payouts, setPayouts] = useState<PayoutReport | null>(null);  // superadmin (real names)
  const [settings, setSettings] = useState<Settings | null>(null);
  const [rateInput, setRateInput] = useState('');
  const [capInput, setCapInput] = useState('');
  const [payingId, setPayingId] = useState<string | null>(null);

  const isSuper = role === 'superadmin';

  const loadSuper = useCallback(() => {
    apiFetch<PayoutReport>('/admin/payouts').then(d => setPayouts(d ?? null)).catch(() => setPayouts(null));
  }, []);

  useEffect(() => {
    if (!role) return; // wait for the auth store to hydrate
    if (role !== 'admin' && role !== 'superadmin') { router.push('/home'); return; }
    if (role === 'superadmin') {
      loadSuper();
      apiFetch<Settings>('/admin/usage-settings').then(s => {
        if (s) { setSettings(s); setRateInput(String(s.comp_rate_thb)); setCapInput(String(s.comp_cap_cles)); }
      }).catch(() => {});
    } else {
      apiFetch<Report>('/admin/compensation').then(setReport).catch(() => setReport({ rate_thb_per_cle: 500, cap_cles: 3, n: 0, total_thb: 0, recipients: [] }));
    }
  }, [role, router, loadSuper]);

  async function saveSettings() {
    const rate = Number(rateInput), cap = Number(capInput);
    if (!Number.isFinite(rate) || rate < 0 || !Number.isInteger(cap) || cap < 0) {
      toast(lt(m.errNumbers), 'error'); return;
    }
    const res = await apiFetch<ApiResult<Settings>>('/admin/usage-settings', {
      method: 'PATCH', body: JSON.stringify({ comp_rate_thb: rate, comp_cap_cles: cap }),
    });
    if ((res as { error?: unknown })?.error) { toast(lt(people.shared.saveFailed), 'error'); return; }
    setSettings({ comp_rate_thb: rate, comp_cap_cles: cap });
    toast(lt(m.settingsSaved), 'success');
    loadSuper();
  }

  async function markPaid(r: PayoutRecipient, amount: number, ref: string) {
    if (!Number.isFinite(amount) || amount <= 0) { toast(lt(m.errAmount), 'error'); return; }
    const res = await apiFetch<ApiResult<unknown>>(`/admin/payouts/${r.physician_id}/pay`, {
      method: 'POST', body: JSON.stringify({ amount_thb: amount, paid_ref: ref }),
    });
    if ((res as { error?: unknown })?.error) { toast(lt(m.payFailed), 'error'); return; }
    toast(lt(m.payRecorded, { amount: lt(m.baht, { n: amount.toLocaleString() }) }), 'success');
    setPayingId(null);
    loadSuper();
  }

  async function exportPayouts() {
    const res = await apiDownload('/admin/payouts/export', 'clics-payouts.csv');
    if (res.error) toast(res.error, 'error');
  }

  // ---- Admin (pseudonymized report) ----
  function downloadReportCsv() {
    if (!report) return;
    const head = 'physician,completed_cles,amount_thb';
    const lines = report.recipients.map((r) => `${r.physician ?? ''},${r.completed_cles},${r.amount_thb}`);
    const blob = new Blob(['﻿' + [head, ...lines].join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'clics-compensation.csv'; a.click();
    URL.revokeObjectURL(url);
  }

  if (role && !isSuper) {
    return (
      <div className="max-w-3xl mx-auto p-6 md:p-10 space-y-6">
        <PageIntro
          eyebrow={t(m.adminEyebrow)}
          title={t(m.title)}
          subtitle={t(m.adminSubtitle)}
          action={<Button variant="outline" onClick={downloadReportCsv} disabled={!report || report.n === 0}>{t(m.csv)}</Button>}
        />
        {!report ? <Skeleton className="h-64 w-full" /> : (
          <>
            <div className="grid grid-cols-2 gap-3 @min-[640px]:grid-cols-3">
              <Stat value={String(report.n)} label={t(m.recipients)} />
              <Stat value={baht(report.total_thb)} label={t(m.total)} />
              <Stat value={baht(report.rate_thb_per_cle)} label={t(m.perPle)} />
            </div>
            {report.recipients.length === 0 ? (
              <Empty />
            ) : mobile ? (
              <div className="space-y-3">
                {report.recipients.map((r, i) => (
                  <div key={r.physician ?? i} className="flex items-center justify-between gap-3 rounded-xl border border-border p-4">
                    <div className="min-w-0">
                      <p className="truncate font-mono text-sm" {...contentProps(r.physician ?? '—', lang)}>{r.physician ?? '—'}</p>
                      <p className="text-sm tabular-nums text-muted-foreground">{t(m.pleCount, { done: r.completed_cles, cap: report.cap_cles || '∞' })}</p>
                    </div>
                    <p className="shrink-0 font-semibold tabular-nums">{baht(r.amount_thb)}</p>
                  </div>
                ))}
              </div>
            ) : (
              <Table label={t(m.tableLabel)} containerClassName="rounded-xl border">
                <TableHeader className="bg-secondary">
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="h-auto p-3">{t(m.colPhysician)}</TableHead>
                    <TableHead className="h-auto p-3">{t(m.colPle)}</TableHead>
                    <TableHead num className="h-auto p-3">{t(m.colAmount)}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {report.recipients.map((r, i) => (
                    <TableRow key={r.physician ?? i} className="border-b-0 border-t">
                      <TableCell className="p-3 font-mono" {...contentProps(r.physician ?? '—', lang)}>{r.physician ?? '—'}</TableCell>
                      <TableCell className="p-3 tabular-nums">{r.completed_cles}/{report.cap_cles || '∞'}</TableCell>
                      <TableCell num className="p-3">{baht(r.amount_thb)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </>
        )}
      </div>
    );
  }

  // ---- Superadmin (payout pipeline) ----
  const recipients = payouts?.recipients ?? [];
  const totalOutstanding = recipients.reduce((a, r) => a + r.outstanding_thb, 0);
  const totalPaid = recipients.reduce((a, r) => a + r.paid_thb, 0);

  return (
    <div className="max-w-4xl mx-auto p-6 md:p-10 space-y-6">
      <PageIntro
        eyebrow={t(m.superEyebrow)}
        title={t(m.title)}
        subtitle={t(m.superSubtitle)}
        action={<Button variant="outline" onClick={exportPayouts} disabled={!payouts || payouts.n === 0}>{t(m.payoutFile)}</Button>}
      />

      {/* Rate + cap (superadmin-configurable). Cap 0 = no cap. */}
      <div className="rounded-xl border p-5 space-y-3">
        <h2 className="font-sans text-base font-semibold">{t(m.rateHeading)}</h2>
        <div className="flex flex-wrap items-end gap-4">
          <label className="text-sm">
            <span className="block text-muted-foreground mb-1">{t(m.ratePerPle)}</span>
            <Input type="number" min={0} className="w-32 tabular-nums"
              value={rateInput} onChange={e => setRateInput(e.target.value)} />
          </label>
          <label className="text-sm">
            <span className="block text-muted-foreground mb-1">{t(m.capLabel)}</span>
            <Input type="number" min={0} step={1} className="w-32 tabular-nums"
              value={capInput} onChange={e => setCapInput(e.target.value)} />
          </label>
          <Button onClick={saveSettings} disabled={!settings}>{t(common.ui.save)}</Button>
        </div>
      </div>

      {!payouts ? <Skeleton className="h-64 w-full" /> : (
        <>
          <div className="grid grid-cols-2 gap-3 @min-[640px]:grid-cols-4">
            <Stat value={String(payouts.n)} label={t(m.recipients)} />
            <Stat value={baht(totalOutstanding)} label={t(m.outstanding)} tone="warn" />
            <Stat value={baht(totalPaid)} label={t(m.paid)} />
            <Stat value={baht(payouts.rate_thb_per_cle)} label={payouts.cap_cles ? t(m.perPleCap, { cap: payouts.cap_cles }) : t(m.perPle)} />
          </div>

          {recipients.length === 0 ? <Empty /> : (
            <div className="space-y-3">
              {recipients.map((r) => (
                // Key includes outstanding so a row remounts after a payment → the inline amount field
                // re-initializes to the new outstanding (no setState-in-effect needed).
                <PayoutRow key={`${r.physician_id}:${r.outstanding_thb}`} r={r} expanded={payingId === r.physician_id}
                  onToggle={() => setPayingId(payingId === r.physician_id ? null : r.physician_id)}
                  onPay={(amt, ref) => markPaid(r, amt, ref)} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Stat({ value, label, tone }: { value: string; label: string; tone?: 'warn' }) {
  return (
    <div className="rounded-xl border p-4">
      <p className={`text-2xl font-bold tabular-nums ${tone === 'warn' ? 'text-warn' : ''}`}>{value}</p>
      <p className="text-sm text-muted-foreground">{label}</p>
    </div>
  );
}

function Empty() {
  const { t } = useT();
  return <StateMessage kind="empty" className="py-6" title={t(m.empty)} />;
}

// One physician row with an inline "mark paid" editor (amount prefilled to outstanding + a reference).
function PayoutRow({ r, expanded, onToggle, onPay }: {
  r: PayoutRecipient; expanded: boolean; onToggle: () => void; onPay: (amount: number, ref: string) => void;
}) {
  const [amount, setAmount] = useState(String(r.outstanding_thb));
  const [ref, setRef] = useState('');
  const { t, lang } = useT();
  const baht = (n: number) => bahtText(t, n);

  return (
    <div className="rounded-xl border border-border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium" {...contentProps(r.name ?? r.pseudonym ?? '—', lang)}>{r.name ?? r.pseudonym ?? '—'}</p>
          <p className="text-sm text-muted-foreground tabular-nums">
            {t(m.rowSummary, { n: r.completed_cles, outstanding: baht(r.outstanding_thb), paid: baht(r.paid_thb) })}
          </p>
          <p className="text-sm mt-0.5">
            {r.has_payment_info
              ? (r.account_masked
                ? <span className="text-muted-foreground" {...contentProps(r.account_masked, lang)}>{r.account_masked}</span>
                : <span className="text-muted-foreground">{t(m.hasPaymentInfo)}</span>)
              : <span className="text-warn">{t(m.noPaymentInfo)}</span>}
          </p>
        </div>
        <Button variant={expanded ? 'outline' : 'default'} size="sm" onClick={onToggle} disabled={r.outstanding_thb <= 0}>
          {t(r.outstanding_thb <= 0 ? m.settled : expanded ? shell.overlay.cancel : m.markPaid)}
        </Button>
      </div>
      {expanded && (
        <div className="mt-3 flex flex-wrap items-end gap-3 border-t pt-3">
          <label className="text-sm">
            <span className="block text-muted-foreground mb-1">{t(m.amount)}</span>
            <Input type="number" min={0} className="w-32 tabular-nums"
              value={amount} onChange={e => setAmount(e.target.value)} />
          </label>
          <label className="text-sm flex-1 min-w-[180px]">
            <span className="block text-muted-foreground mb-1">{t(m.reference)}</span>
            <Input placeholder={t(m.refPlaceholder)} value={ref} onChange={e => setRef(e.target.value)} />
          </label>
          <Button size="sm" onClick={() => onPay(Number(amount), ref)}>{t(shell.overlay.confirm)}</Button>
        </div>
      )}
    </div>
  );
}

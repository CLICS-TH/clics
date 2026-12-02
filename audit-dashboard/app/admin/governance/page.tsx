'use client';
// Governance: data retention and the monthly security review (CREC082 DMP §8, ICF §11,
// Infrastructure Statement "Security review"). Superadmin only — the endpoints 403 for admins.
//
// The retention half is deliberately hard to fire. It clears the identity vault, the national IDs,
// the PII maps and the patient references, and it cannot be undone. So this screen leads with what
// WOULD happen and what is explicitly excluded, and the button stays disabled until the deadline has
// passed and the confirmation phrase has been typed exactly.
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { PageIntro } from '@/components/PageIntro';
import { toast } from '@/components/Overlays';
import type { ApiResult } from '@/lib/types';
import { lt, useT } from '@/lib/i18n/use-t';
import { oversight } from '@/lib/i18n/messages/oversight';
import { ShieldAlert, CalendarClock, Lock } from 'lucide-react';
import { common } from '@/lib/i18n/messages/common';
import { contentProps } from '@/lib/i18n/content';
import { retentionReason, type ServerLine } from '@/lib/server-text';

// `why` is the server's sentence for the row. It is never printed: the page words the reason itself, by `table`.
interface Target { table: string; action: 'delete' | 'nullify'; columns?: string[]; why?: string; rows: number | null }
interface Excluded { table: string; why?: string }
interface Plan {
  project_end_date: string | null; retention_years: number; due_at: string | null; due: boolean;
  targets: Target[]; excluded: Excluded[]; confirm_phrase: string;
}
interface Review {
  id: string; period_month: string; reviewed_at: string;
  access_review?: string | null; audit_review?: string | null; incident_review?: string | null;
  incidents_found: boolean; notes?: string | null;
}

const m = oversight.governance;

// The three parts of the monthly review, each with what it covers.
const REVIEW_PARTS = [
  ['access_review', m.accessReview, m.accessHint],
  ['audit_review', m.auditReview, m.auditHint],
  ['incident_review', m.incidentReview, m.incidentHint],
] as const;

const thisMonth = () => new Date().toISOString().slice(0, 7);

export default function GovernancePage() {
  const { t, lang } = useT();
  const line = (l: ServerLine) => t(l.msg, l.vars);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [endDate, setEndDate] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ period_month: thisMonth(), access_review: '', audit_review: '', incident_review: '', incidents_found: false, notes: '' });

  const load = useCallback(() => {
    apiFetch<Plan>('/admin/retention').then(d => { setPlan(d); setEndDate(d?.project_end_date ?? ''); }).catch(() => {});
    apiFetch<{ reviews: Review[] }>('/admin/security-reviews?limit=24')
      .then(d => setReviews(Array.isArray(d?.reviews) ? d.reviews : [])).catch(() => setReviews([]));
  }, []);
  useEffect(() => { load(); }, [load]);

  async function savePolicy() {
    setBusy(true);
    try {
      const res = await apiFetch<ApiResult<unknown>>('/admin/retention', {
        method: 'PATCH', body: JSON.stringify({ project_end_date: endDate || null }),
      });
      if (res?.error) { toast(String(res.error), 'error'); return; }
      toast(lt(common.ui.saved), 'success'); load();
    } finally { setBusy(false); }
  }

  async function runDeidentify() {
    setBusy(true);
    try {
      const res = await apiFetch<ApiResult<unknown>>('/admin/retention/deidentify', {
        method: 'POST', body: JSON.stringify({ confirm }),
      });
      if (res?.error) { toast(String(res.error), 'error'); return; }
      toast(lt(m.completed), 'success'); setConfirm(''); load();
    } finally { setBusy(false); }
  }

  async function saveReview() {
    if (!form.access_review && !form.audit_review && !form.incident_review) {
      toast(lt(m.needOnePart), 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<ApiResult<unknown>>('/admin/security-reviews', { method: 'POST', body: JSON.stringify(form) });
      if (res?.error) { toast(String(res.error), 'error'); return; }
      toast(lt(m.recorded), 'success');
      setForm({ period_month: thisMonth(), access_review: '', audit_review: '', incident_review: '', incidents_found: false, notes: '' });
      load();
    } finally { setBusy(false); }
  }

  const armed = !!plan?.due && confirm === plan.confirm_phrase;
  const field = 'mt-1.5 w-full rounded-lg border bg-background p-2.5 text-sm';

  return (
    <div className="max-w-3xl mx-auto p-6 md:p-10">
      <PageIntro eyebrow={t(m.eyebrow)} title={t(m.title)} subtitle={t(m.subtitle)} />

      {/* ---- Retention ---------------------------------------------------------------------- */}
      <section className="border rounded-xl p-5 mb-6">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><CalendarClock className="size-4" /> {t(m.retentionHeading)}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {t(m.retentionBody, { years: plan?.retention_years ?? 5 })}
        </p>

        <label className="mt-4 block text-sm font-medium" htmlFor="endDate">{t(m.endDate)}</label>
        <div className="mt-1.5 flex flex-wrap gap-2">
          <input id="endDate" type="date" value={endDate} onChange={e => setEndDate(e.target.value)}
            className="rounded-lg border bg-background p-2.5 text-sm" />
          {/* h-auto lets the row's default stretch match the field's height (size sm is a fixed h-7).
              When the row wraps there is no field to match, so a fine pointer keeps sm's 28px; it is
              pointer-fine only, because a bare min-h-7 utility would beat the 44px touch floor in
              globals.css and shrink the touch target to 28px. */}
          <Button size="sm" variant="outline" className="h-auto pointer-fine:min-h-7" disabled={busy} onClick={savePolicy}>{t(common.ui.save)}</Button>
        </div>
        <p className="mt-2 text-sm">
          {plan?.due_at
            ? <>{t(m.due)} <b className="tabular-nums">{plan.due_at}</b>{plan.due ? ` — ${t(m.dueNow)}` : ''}</>
            : <span className="text-muted-foreground">{t(m.noEndDate)}</span>}
        </p>

        {plan && (
          <>
            <h3 className="mt-5 text-base font-medium">{t(m.whatCleared)}</h3>
            <ul className="mt-1.5 space-y-1.5">
              {plan.targets.map(tg => (
                <li key={tg.table} className="text-sm">
                  <span className="font-mono">{tg.table}</span>{' '}
                  <span className={tg.action === 'delete' ? 'text-danger' : 'text-muted-foreground'}>
                    {tg.action === 'delete' ? t(m.actionDelete) : t(m.actionClear, { columns: tg.columns?.join(', ') ?? '' })}
                  </span>{' '}
                  <span className="text-muted-foreground tabular-nums">{t(m.rows, { rows: tg.rows ?? '?' })}</span>
                  {/* The reason, from the dictionary by table: the server's own sentence is English and quotes Thai. */}
                  <p className="text-muted-foreground">{line(retentionReason('target', tg.table))}</p>
                </li>
              ))}
            </ul>

            <h3 className="mt-4 flex items-center gap-1.5 text-base font-medium"><Lock className="size-3.5" /> {t(m.excluded)}</h3>
            <ul className="mt-1.5 space-y-1">
              {plan.excluded.map(e => (
                <li key={e.table} className="text-sm">
                  <span className="font-mono">{e.table}</span>
                  <p className="text-muted-foreground">{line(retentionReason('excluded', e.table))}</p>
                </li>
              ))}
            </ul>

            <div className="mt-5 rounded-lg border border-destructive/40 p-4">
              <p className="flex items-center gap-2 text-sm font-medium text-danger">
                <ShieldAlert className="size-4 shrink-0" /> {t(m.cannotUndo)}
              </p>
              <label className="mt-3 block text-xs text-muted-foreground" htmlFor="confirmPhrase">
                {t(m.typePhrase)}
                <code className="ml-1 select-all font-mono text-foreground">{plan.confirm_phrase}</code>
              </label>
              <input id="confirmPhrase" value={confirm} onChange={e => setConfirm(e.target.value)}
                autoComplete="off" spellCheck={false} className={field} />
              <Button size="sm" variant="destructive" className="mt-3" disabled={!armed || busy} onClick={runDeidentify}>
                {t(m.runDeidentify)}
              </Button>
              {!plan.due && <p className="mt-2 text-sm text-muted-foreground">{t(m.notDue)}</p>}
            </div>
          </>
        )}
      </section>

      {/* ---- Monthly security review -------------------------------------------------------- */}
      <section className="border rounded-xl p-5">
        <h2 className="text-lg font-semibold">{t(m.monthlyHeading)}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {t(m.monthlyBody)}
        </p>

        <label className="mt-4 block text-sm font-medium" htmlFor="pm">{t(m.month)}</label>
        <input id="pm" type="month" value={form.period_month} onChange={e => setForm(f => ({ ...f, period_month: e.target.value }))}
          className="mt-1.5 rounded-lg border bg-background p-2.5 text-sm" />

        {REVIEW_PARTS.map(([key, label, hint]) => (
          <div key={key}>
            <label className="mt-3 block text-sm font-medium" htmlFor={key}>{t(label)}<span className="block text-xs font-normal text-muted-foreground">{t(hint)}</span></label>
            <textarea id={key} rows={2} maxLength={4000} value={form[key]}
              onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))} className={field} />
          </div>
        ))}

        <label className="mt-3 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.incidents_found} onChange={e => setForm(f => ({ ...f, incidents_found: e.target.checked }))} />
          {t(m.incidentsFound)}
        </label>

        <Button size="sm" className="mt-4" disabled={busy} onClick={saveReview}>{t(m.recordReview)}</Button>

        <h3 className="mt-6 text-base font-medium">{t(m.history)}</h3>
        {reviews === null ? <p className="mt-2 text-sm text-muted-foreground">{t(common.ui.loading)}</p>
          : reviews.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">{t(m.noReviews)}</p>
          : (
            <ul className="mt-2 space-y-2">
              {reviews.map(r => (
                <li key={r.id} className="rounded-lg border p-3 text-sm">
                  <span className="font-medium tabular-nums">{r.period_month.slice(0, 7)}</span>
                  {r.incidents_found
                    ? <span className="ml-2 rounded-full bg-destructive/10 px-2 py-0.5 text-danger">{t(m.incidentsBadge)}</span>
                    : <span className="ml-2 text-muted-foreground">{t(m.noneFound)}</span>}
                  {r.access_review && <p className="mt-1 text-muted-foreground">{t(m.histAccess)} <span {...contentProps(r.access_review, lang)}>{r.access_review}</span></p>}
                  {r.audit_review && <p className="text-muted-foreground">{t(m.histAudit)} <span {...contentProps(r.audit_review, lang)}>{r.audit_review}</span></p>}
                  {r.incident_review && <p className="text-muted-foreground">{t(m.histIncidents)} <span {...contentProps(r.incident_review, lang)}>{r.incident_review}</span></p>}
                </li>
              ))}
            </ul>
          )}
      </section>
    </div>
  );
}

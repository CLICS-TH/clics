'use client';
// Identity verification queue (CREC082 ICF §4).
//
// The licence lookup attached to each submission is EVIDENCE, not a verdict: it can show that a
// licence exists and that the name on it matches, never that the person who typed it is that
// person. So this screen asks a human to decide, and shows the lookup result as one input to that
// decision rather than as an answer.
//
// Note what is NOT on this page: the national ID. Only its last four digits appear, which is enough
// to confirm you are looking at the right record and not enough to be the identifier. The backend
// does not expose the rest, encrypted or otherwise.
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { PageIntro } from '@/components/PageIntro';
import { toast } from '@/components/Overlays';
import type { ApiResult } from '@/lib/types';
import { BadgeCheck, XCircle, ShieldQuestion } from 'lucide-react';
import { dateLocale, pickStored } from '@/lib/i18n/format';
import { people } from '@/lib/i18n/messages/people';
import { shell } from '@/lib/i18n/messages/shell';
import { lt, useT } from '@/lib/i18n/use-t';
import type { Msg } from '@/lib/i18n/types';
import { common } from '@/lib/i18n/messages/common';
import { contentProps } from '@/lib/i18n/content';

const m = people.identity;

interface Verification {
  id: string;
  professional_id: string;
  method: 'national_id_license' | 'thaid';
  status: 'pending' | 'verified' | 'rejected';
  national_id_last4?: string | null;
  license_number?: string | null;
  license_check_status?: string | null;
  license_check_source?: string | null;
  submitted_at: string;
  decided_at?: string | null;
  reject_reason?: string | null;
  professionals?: { full_name_th?: string | null; full_name_en?: string | null; pseudonym?: string | null } | null;
}

// How much weight the lookup deserves, said plainly. 'verified' is the only encouraging one, and
// even that is not a decision — hence the neutral wording rather than a green tick.
const CHECK_VIEW: Record<string, { label: Msg; tone: string }> = {
  verified:      { label: m.checkVerified, tone: 'text-ok' },
  name_mismatch: { label: m.checkNameMismatch, tone: 'text-danger' },
  not_found:     { label: m.checkNotFound, tone: 'text-danger' },
  unavailable:   { label: m.checkUnavailable, tone: 'text-muted-foreground' },
};

const FILTERS: { key: string; label: Msg }[] = [
  { key: 'pending',  label: m.filterPending },
  { key: 'verified', label: m.filterVerified },
  { key: 'rejected', label: m.filterRejected },
];

export default function IdentityQueuePage() {
  const { lang, t } = useT();
  const [filter, setFilter] = useState('pending');
  const [rows, setRows] = useState<Verification[] | null>(null);
  const [err, setErr] = useState(false);
  const [reason, setReason] = useState<Record<string, string>>({});
  const [acting, setActing] = useState<string | null>(null);

  const fetchQueue = useCallback(() => {
    apiFetch<{ verifications: Verification[] }>(`/admin/identity-queue?status=${filter}&limit=100`)
      .then(d => setRows(Array.isArray(d?.verifications) ? d.verifications : []))
      .catch(() => setErr(true));
  }, [filter]);
  const load = () => { setErr(false); fetchQueue(); };
  useEffect(() => { fetchQueue(); }, [fetchQueue]);

  async function decide(id: string, decision: 'verified' | 'rejected') {
    const why = (reason[id] ?? '').trim();
    if (decision === 'rejected' && !why) {
      // Mirrors the server rule. A rejection with no reason sends the physician back to resubmit the
      // same thing, which is a loop rather than a decision.
      toast(lt(m.errReasonRequired), 'error');
      return;
    }
    setActing(id);
    try {
      const res = await apiFetch<ApiResult<unknown>>(`/admin/identity/${id}/decide`, {
        method: 'POST', body: JSON.stringify({ decision, reason: why || undefined }),
      });
      if (res?.error) { toast(lt(common.ui.failed, { error: String(res.error) }), 'error'); return; }
      toast(lt(m.recorded), 'success');
      setReason(r => ({ ...r, [id]: '' }));
      load();
    } catch { toast(lt(m.errSaving), 'error'); }
    finally { setActing(null); }
  }

  return (
    <div className="max-w-3xl mx-auto p-6 md:p-10">
      <PageIntro
        eyebrow={t(m.eyebrow)}
        title={t(m.title)}
        subtitle={t(m.subtitle)}
      />

      <div className="flex flex-wrap gap-2 mb-5">
        {FILTERS.map(f => (
          <button key={f.key} onClick={() => setFilter(f.key)} aria-pressed={filter === f.key}
            className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
              filter === f.key ? 'bg-coral-active text-primary-foreground border-coral-active' : 'text-muted-foreground hover:bg-secondary'}`}>
            {t(f.label)}
          </button>
        ))}
      </div>

      {err ? (
        <div className="text-center py-10">
          <p className="text-muted-foreground mb-3">{t(m.loadFailed)}</p>
          <button className="text-sm text-link underline" onClick={load}>{t(shell.ui.retry)}</button>
        </div>
      ) : rows === null ? (
        <p className="text-muted-foreground text-center py-10">{t(common.ui.loading)}</p>
      ) : rows.length === 0 ? (
        <p className="text-muted-foreground text-center py-10">
          {t(filter === 'pending' ? m.emptyPending : m.emptyOther)}
        </p>
      ) : rows.map(v => {
        const check = CHECK_VIEW[v.license_check_status ?? ''] ?? CHECK_VIEW.unavailable;
        return (
          <div key={v.id} className="border rounded-xl p-5 mb-3">
            <p className="font-semibold break-words" {...contentProps(pickStored(lang, v.professionals?.full_name_th, v.professionals?.full_name_en), lang)}>
              {pickStored(lang, v.professionals?.full_name_th, v.professionals?.full_name_en) || v.professionals?.pseudonym || v.professional_id.slice(0, 8)}
            </p>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
              <dt className="text-muted-foreground">{t(m.nationalId)}</dt>
              <dd className="tabular-nums">•••• •••• • {v.national_id_last4 ?? '—'}</dd>
              <dt className="text-muted-foreground">{t(m.licence)}</dt>
              <dd className="break-words" {...contentProps(v.license_number ?? '—', lang)}>{v.license_number ?? '—'}</dd>
              <dt className="text-muted-foreground">{t(m.submitted)}</dt>
              <dd>{new Date(v.submitted_at).toLocaleString(dateLocale(lang))}</dd>
            </dl>

            <p className={`mt-3 inline-flex items-center gap-1.5 text-xs ${check.tone}`}>
              <ShieldQuestion className="size-3.5 shrink-0" /> {t(check.label)}
            </p>
            {/* WHERE the claim came from. The backend has always sent license_check_source and this
                card has always dropped it, so "Licence found, name matches" appeared in green with
                nothing to say whether a registry was actually consulted. A source of `stub` is a
                deterministic answer derived from the licence number, and an administrator has to be
                able to see that before deciding. Rendered for every source, not only the bad one:
                a warning that appears only when something is wrong teaches people to read its
                absence as a guarantee. */}
            <p className="mt-0.5 text-sm text-muted-foreground">
              {t(m.source)} <span className="font-mono">{v.license_check_source || t(m.sourceNone)}</span>
              {v.license_check_source === 'stub' && (
                <span className="text-danger"> — {t(m.sourceStub)}</span>
              )}
              {v.license_check_source === 'manual' && (
                <span> — {t(m.sourceManual)}</span>
              )}
            </p>
            {/* text-sm, not the text-xs used for metadata elsewhere: this line is the reason the
                screen exists, and 12px Thai sits below the legibility floor where the loop detail closes. */}
            <p className="mt-1 text-sm text-muted-foreground">
              {t(m.evidenceNote)}
            </p>

            {v.status === 'pending' ? (
              <>
                <label className="mt-4 block text-sm font-medium" htmlFor={`why-${v.id}`}>
                  {t(m.reason)} <span className="font-normal text-muted-foreground">— {t(m.reasonHint)}</span>
                </label>
                <input id={`why-${v.id}`} value={reason[v.id] ?? ''} maxLength={500}
                  onChange={e => setReason(r => ({ ...r, [v.id]: e.target.value }))}
                  placeholder={t(m.reasonPlaceholder)}
                  className="mt-1.5 w-full rounded-lg border bg-background p-2.5 text-sm" />
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" disabled={acting !== null} onClick={() => decide(v.id, 'verified')}>
                    <BadgeCheck className="size-4" /> {t(m.verify)}
                  </Button>
                  <Button size="sm" variant="destructive" disabled={acting !== null} onClick={() => decide(v.id, 'rejected')}>
                    <XCircle className="size-4" /> {t(m.reject)}
                  </Button>
                </div>
              </>
            ) : (
              <p className="mt-3 text-sm text-muted-foreground">
                {t(v.status === 'verified' ? m.filterVerified : m.filterRejected)}
                {v.decided_at ? ` · ${new Date(v.decided_at).toLocaleString(dateLocale(lang))}` : ''}
                {v.reject_reason ? <> · <span {...contentProps(v.reject_reason, lang)}>{v.reject_reason}</span></> : ''}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

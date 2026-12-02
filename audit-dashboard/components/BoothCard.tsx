'use client';
// Superadmin card for the Booth Mode event (#214): the switch, the window, the per-play ceiling, the
// event's plays, scored plays and spend, and a switch per admitted case (#249). It reads and writes
// GET/PATCH /admin/booth, and after every write it shows the server's echo, not the draft.
//
// Times are Bangkok wall-clock in the inputs and travel with an explicit +07:00 offset. The backend refuses
// a bare local time because the server runs in UTC, which would put the window seven hours off.
import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { BiLabel } from '@/components/BiLabel';
import { Skeleton } from '@/components/Skeleton';
import { toast } from '@/components/Overlays';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { pickStored } from '@/lib/i18n/format';
import { booth as m } from '@/lib/i18n/messages/booth';
import type { Msg } from '@/lib/i18n/types';
import { lt, useT, type Text } from '@/lib/i18n/use-t';
import { DOMAIN_LABELS } from '@/lib/labels';
import { PIS7_RUBRIC } from '@/lib/pis7-rubric';
import { type ApiResult, type BoothAuditSummary, type BoothSettings, type BoothState, formatApiError } from '@/lib/types';
import { common } from '@/lib/i18n/messages/common';
import { contentProps } from '@/lib/i18n/content';

// Thailand has no daylight saving, so a fixed offset is exact.
const BANGKOK_OFFSET = '+07:00';
const BANGKOK_MS = 7 * 3_600_000;
// Mirrors BoothSettingsPatch in backend/src/services/booth.js.
const CEILING_MAX_USD = 20;

/** Stored offset time -> the Bangkok wall-clock a datetime-local input shows. */
export function toBangkokInput(text: string | null): string {
  const ms = text ? Date.parse(text) : NaN;
  return Number.isNaN(ms) ? '' : new Date(ms + BANGKOK_MS).toISOString().slice(0, 16);
}

/** A datetime-local value (Bangkok wall-clock) -> the offset time the backend stores. '' clears it. */
export function fromBangkokInput(value: string): string | null {
  return value ? `${value}:00${BANGKOK_OFFSET}` : null;
}

const STATE_LABEL: Record<BoothState, { label: Msg; variant: 'ok' | 'secondary' | 'notice' | 'error' }> = {
  open: { label: m.state.open, variant: 'ok' },
  off: { label: m.state.off, variant: 'secondary' },
  not_yet: { label: m.state.not_yet, variant: 'notice' },
  ended: { label: m.state.ended, variant: 'secondary' },
  misconfigured: { label: m.state.misconfigured, variant: 'error' },
};

const count = (n: number | null) => (n == null ? '—' : n.toLocaleString('en-US'));
const money = (n: number | null) => (n == null ? '—' : `$${n.toFixed(2)}`);

type Draft = { opens?: string; closes?: string; ceiling?: string };

export function signedGap(n: number): string {
  const r = Math.round(n * 100) / 100 || 0;
  return r > 0 ? `+${r}` : String(r);
}

function GapList({ gap }: { gap: Record<string, number> }) {
  const { lang } = useT();
  return (
    <dl className="grid grid-cols-2 gap-2 @min-[640px]:grid-cols-7">
      {PIS7_RUBRIC.map((d, i) => (
        <div key={d.key} className="rounded-lg border p-2">
          <dt className="text-xs text-muted-foreground" title={d[lang]}>{DOMAIN_LABELS[i]}</dt>
          <dd className="mt-1 text-base font-bold tabular-nums text-foreground">{signedGap(gap[d.key])}</dd>
        </div>
      ))}
    </dl>
  );
}

function BoothAudits({ audits }: { audits: BoothAuditSummary | null }) {
  const { t } = useT();
  return (
    <div role="group" aria-label={t(m.card.audits)} className="space-y-2">
      <h3 className="text-sm font-medium"><BiLabel m={m.card.auditsHeading} /></h3>
      {!audits ? <p className="text-sm text-muted-foreground">—</p> : (
        <>
          <p className="text-sm text-muted-foreground tabular-nums" data-testid="booth-audit-counts">
            {t(m.card.auditCounts, { audits: count(audits.audits), auditors: count(audits.auditors), plays: count(audits.plays) })}
          </p>
          {!audits.mean_gap ? (
            <p className="text-sm text-muted-foreground">{t(m.card.noAudits)}</p>
          ) : (
            <>
              <GapList gap={audits.mean_gap} />
              <p className="text-sm text-muted-foreground">{t(m.card.gapNote)}</p>
            </>
          )}
        </>
      )}
    </div>
  );
}

export function BoothCard() {
  const { lang, t, show } = useT();
  const [booth, setBooth] = useState<BoothSettings | null>(null);
  const [loadError, setLoadError] = useState<Text>('');
  const [draft, setDraft] = useState<Draft>({});
  const [switching, setSwitching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<Text>('');

  useEffect(() => {
    apiFetch<ApiResult<BoothSettings>>('/admin/booth').then((r) => {
      if (!r || r.error) setLoadError(formatApiError(r?.error, lt(m.card.loadFailed)));
      else setBooth(r as BoothSettings);
    });
  }, []);

  async function patch(body: Partial<Record<'enabled' | 'opens_at' | 'closes_at' | 'ceiling_usd' | 'cases', unknown>>) {
    const r = await apiFetch<ApiResult<BoothSettings>>('/admin/booth', { method: 'PATCH', body: JSON.stringify(body) });
    if (!r || r.error || typeof r.enabled !== 'boolean') {
      return formatApiError(r?.error, lt(m.card.saveFailed));
    }
    setBooth(r as BoothSettings);
    return '';
  }

  // One write at a time. A save's echo is read before a toggle that overlaps it, so letting both fly could land the
  // older echo last: the switch would then show a state the server no longer holds, and the next click would ask
  // for the state the booth is already in.
  const busy = switching || saving;

  async function toggle(body: { enabled: boolean } | { cases: Record<string, boolean> }) {
    if (!booth || busy) return;
    setSwitching(true);
    try {
      const err = await patch(body);
      if (err) toast(err, 'error');
    } finally {
      setSwitching(false);
    }
  }

  const opensShown = draft.opens ?? toBangkokInput(booth?.opens_at ?? null);
  const closesShown = draft.closes ?? toBangkokInput(booth?.closes_at ?? null);
  const ceilingShown = draft.ceiling ?? (booth?.ceiling_usd != null ? String(booth.ceiling_usd) : '');
  const dirty = Object.keys(draft).length > 0;

  async function save() {
    if (!booth || busy) return;
    const body: Record<string, unknown> = {};
    if (draft.opens !== undefined) body.opens_at = fromBangkokInput(draft.opens);
    if (draft.closes !== undefined) body.closes_at = fromBangkokInput(draft.closes);
    if (draft.ceiling !== undefined) {
      const c = Number(draft.ceiling);
      if (!draft.ceiling || !Number.isFinite(c) || c <= 0 || c > CEILING_MAX_USD) {
        setFormError(lt(m.card.ceilingRange, { max: CEILING_MAX_USD }));
        return;
      }
      body.ceiling_usd = c;
    }
    // A half-deleted datetime-local reads as '' and would clear the window, which shuts a running booth.
    if (booth.enabled && (body.opens_at === null || body.closes_at === null)) {
      setFormError(lt(m.card.clearWindow));
      return;
    }
    if (opensShown && closesShown && opensShown >= closesShown) {
      setFormError(lt(m.card.closesAfterOpens));
      return;
    }
    setFormError('');
    setSaving(true);
    try {
      const err = await patch(body);
      if (err) setFormError(err);
      else setDraft({});
    } finally {
      setSaving(false);
    }
  }

  const state = booth ? STATE_LABEL[booth.state] : null;

  return (
    <section className="space-y-3">
      <h2 className="font-heading text-2xl font-semibold text-foreground">
        {/* nowrap: a phone otherwise breaks the code at its hyphen (HA- / 2026). */}
        <BiLabel m={m.card.heading} />
        {booth?.event_code ? <>{' '}<span className="whitespace-nowrap">· {booth.event_code}</span></> : null}
      </h2>
      <div className="space-y-5 rounded-xl border p-5">
        {loadError ? <p className="text-sm text-danger">{show(loadError)}</p> : !booth ? <Skeleton className="h-40 w-full" /> : (
          <>
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-medium">{t(m.card.switchLabel)}</p>
                <p className="text-sm text-muted-foreground">{t(m.card.switchHint)}</p>
                {state && (
                  <Badge variant={state.variant} className="mt-2 h-auto px-2.5" data-testid="booth-state">
                    {t(state.label)}
                  </Badge>
                )}
              </div>
              <Switch
                checked={booth.enabled}
                onCheckedChange={(enabled) => toggle({ enabled })}
                busy={busy}
                aria-label={t(m.card.switchLabel)}
              />
            </div>

            <div className="grid gap-4 @min-[640px]:grid-cols-3">
              <div className="space-y-1">
                <label htmlFor="booth-opens" className="block text-sm font-medium"><BiLabel m={m.card.opensAt} /></label>
                <Input id="booth-opens" type="datetime-local"
                  className="tabular-nums"
                  value={opensShown} onChange={(e) => setDraft((d) => ({ ...d, opens: e.target.value }))} />
              </div>
              <div className="space-y-1">
                <label htmlFor="booth-closes" className="block text-sm font-medium"><BiLabel m={m.card.closesAt} /></label>
                <Input id="booth-closes" type="datetime-local"
                  className="tabular-nums"
                  value={closesShown} onChange={(e) => setDraft((d) => ({ ...d, closes: e.target.value }))} />
              </div>
              <div className="space-y-1">
                <label htmlFor="booth-ceiling" className="block text-sm font-medium"><BiLabel m={m.card.ceiling} /></label>
                <Input id="booth-ceiling" type="number" inputMode="decimal" min={0.01} max={CEILING_MAX_USD} step={0.01}
                  className="tabular-nums"
                  value={ceilingShown} onChange={(e) => setDraft((d) => ({ ...d, ceiling: e.target.value }))} />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <p className="min-w-0 flex-[1_1_20rem] text-sm text-muted-foreground">{t(m.card.timeHint)}</p>
              <button type="button" onClick={save} disabled={!dirty || busy}
                className="shrink-0 rounded-md border border-field px-3 py-1.5 text-sm font-medium text-foreground hover:bg-secondary disabled:opacity-50">
                {t(saving ? common.ui.saving : common.ui.save)}
              </button>
            </div>
            {formError && <p role="alert" className="text-sm text-danger">{show(formError)}</p>}

            <div role="group" aria-label={t(m.card.totals)}>
              <dl className="grid grid-cols-1 gap-3 @min-[480px]:grid-cols-3">
                {([[m.card.plays, count(booth.plays)], [m.card.scored, count(booth.scored)], [m.card.spend, money(booth.spend_usd)]] as const)
                  .map(([label, value]) => (
                    <div key={label.en} className="rounded-lg border p-3">
                      <dt className="text-xs text-muted-foreground"><BiLabel m={label} /></dt>
                      <dd className="mt-1 text-xl font-bold tabular-nums text-foreground">{value}</dd>
                    </div>
                  ))}
              </dl>
            </div>

            <BoothAudits audits={booth.audits} />

            <div role="group" aria-label={t(m.card.casePool)} className="space-y-2">
              <h3 className="text-sm font-medium"><BiLabel m={m.card.casePool} /></h3>
              <p className="text-sm text-muted-foreground">{t(m.card.casePoolHint)}</p>
              {booth.cases.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t(m.card.noCase)}</p>
              ) : (
                <ul className="grid grid-cols-1 gap-2">
                  {booth.cases.map((c) => (
                    <li key={c.case_id} className="flex items-start justify-between gap-3 rounded-lg border p-3">
                      <div className="min-w-0 space-y-1">
                        {/* The teaser is the case file's own text: stored content, in the reader's language. */}
                        <p className="text-sm font-medium text-foreground [overflow-wrap:anywhere]" {...contentProps(pickStored(lang, c.teaser.th, c.teaser.en), lang)}>{pickStored(lang, c.teaser.th, c.teaser.en)}</p>
                        <p className="flex flex-wrap gap-x-3 text-sm text-muted-foreground tabular-nums">
                          <span className="[overflow-wrap:anywhere]">{c.case_id} · {c.version}</span>
                          {/* nowrap on the date: a phone otherwise breaks it at a hyphen (2026-10- / 28). */}
                          <span><BiLabel m={m.card.admitted} /> <span className="whitespace-nowrap">{c.admitted_on}</span></span>
                          <span><BiLabel m={m.card.casePlays} /> {count(c.plays)}</span>
                        </p>
                      </div>
                      {/* -mt-2.5 sets the 28px track level with the teaser's first line; the 44px target overhangs. */}
                      <Switch
                        checked={c.on}
                        onCheckedChange={(on) => toggle({ cases: { [c.case_id]: on } })}
                        busy={busy}
                        aria-label={t(m.card.caseSwitch, { id: c.case_id })}
                        className="-mt-2.5"
                      />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

'use client';
// Superadmin card for the on-prem evaluator's capacity settings plus a read-only glance at the
// evaluation queue. Sits on /admin/settings in the AI section, under the provider switch. The $ budget pool
// is read on /admin/overview.
//
// WHAT IT CONTROLS. The local model is priced at $0, so the $ ceilings never throttle it; tokens are
// the honest unit (the two ceilings). A transcript that outgrows the served context cannot be scored
// at all (the cap + warn %). The DGX serves ~2 evaluations at once and takes ~70 s each, so a burst of
// submissions must queue (the drain concurrency + the p50 behind the ETA). And while a laptop stack
// scores one council on the local model, this backend must leave that council's queue alone (the
// exclude-councils partition).
//
// HOW IT SAVES. Each field PATCHes /admin/usage-settings on its own — the endpoint the switches on the
// same page use — with the backend's zod bounds mirrored here so a typo is refused before it travels.
// The PATCH response echoes every key the GET returns except the spend totals (total_used_usd and the
// other *_used_usd, superadmin.js), so after a save the card re-reads GET /admin/usage-settings and hands
// the whole object up via onChange: handing up the echo alone would drop those totals. The re-read also
// shows what the server actually stored (council codes come back upper-cased) rather than the raw draft.
//
// Drafts are a sparse map keyed by field: an input shows the draft if the operator has typed, else the
// server value. No effect seeds inputs when `usage` arrives, and a saved field simply drops its draft.
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { BiLabel } from '@/components/BiLabel';
import { Skeleton } from '@/components/Skeleton';
import { fmtTokens } from '@/lib/labels';
import { ai } from '@/lib/i18n/messages/ai';
import { lt, useT, type Text } from '@/lib/i18n/use-t';
import { dateLocale } from '@/lib/i18n/format';
import { langSnapshot } from '@/lib/i18n/lang';
import type { Msg } from '@/lib/i18n/types';
import { type ApiResult, type EvalQueueStatus, type HealthDeep, type UsageSettings, formatApiError } from '@/lib/types';
import { common } from '@/lib/i18n/messages/common';

type NumericKey =
  | 'standard_limit_tokens' | 'auditor_standard_limit_tokens'
  | 'ple_max_transcript_tokens' | 'ple_transcript_warn_pct'
  | 'eval_drain_concurrency' | 'eval_p50_seconds';
type FieldKey = NumericKey | 'eval_drain_exclude_councils';
const CODES_KEY: FieldKey = 'eval_drain_exclude_councils';

// Bounds mirror UsageSettingsSchema in backend/src/routes/superadmin.js. `noCap` fields read 0 as
// "no ceiling" (usage.js standardTokenLimit), so the current value is shown in words, not as 0.
// The label and the note of each field are ai.capacityField[key] and ai.capacityNote[key].
const NUMERIC: { key: NumericKey; min: number; max: number; noCap?: boolean }[] = [
  { key: 'standard_limit_tokens', min: 0, max: 50_000_000, noCap: true },
  { key: 'auditor_standard_limit_tokens', min: 0, max: 50_000_000, noCap: true },
  { key: 'ple_max_transcript_tokens', min: 8000, max: 200_000 },
  { key: 'ple_transcript_warn_pct', min: 50, max: 95 },
  { key: 'eval_drain_concurrency', min: 1, max: 8 },
  { key: 'eval_p50_seconds', min: 10, max: 1800 },
];
const m = ai.capacity;
const shared = ai.confirm;

// Same character class the backend regex accepts; the normalisation matches its upper-case/trim step.
const CODES_RE = /^[A-Za-z0-9_,\s-]*$/;
const normaliseCodes = (raw: string) => raw.split(',').map((c) => c.trim().toUpperCase()).filter(Boolean).join(',');

const num = (v: number | undefined) => (v == null || !Number.isFinite(v) ? '—' : String(v));
// m:ss — the oldest unclaimed evaluation's wait. Minutes are not wrapped into hours on purpose: a
// queue that has waited 75:00 should look like the outage it is, not like "1:15".
const fmtWait = (s: number | undefined) => {
  if (s == null || !Number.isFinite(s)) return '—';
  const total = Math.max(0, Math.round(s));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

// self-stretch here and on the input beside it: one shared height. The text-sm input grew past this
// text-xs button below 1280px, and on touch the 44px floor grows the button past the input.
function SaveButton({ field, busy, disabled, onClick }: { field: Msg; busy: boolean; disabled: boolean; onClick: () => void }) {
  const { t } = useT();
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={t(m.saveAria, { field: t(field) })}
      className="shrink-0 self-stretch rounded-md border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-secondary disabled:opacity-50"
    >
      {t(busy ? common.ui.saving : common.ui.save)}
    </button>
  );
}

// Read-only glance at the evaluation queue, from the public /health/deep probe on the same API base.
// apiFetch parses the JSON even on the 503 the probe returns when degraded, and resolves an {error}
// envelope (no `checks`) on a network failure; a rejection is caught too, though the contract says it
// cannot happen. Fail-soft throughout: whatever is missing renders as "—", never as a crash.
// aria-busy stays true until the first read settles (success or not), so a reader — or a test — can
// tell "not read yet" from "read, and there is nothing there".
function QueueNow() {
  const { t } = useT();
  // undefined = not read yet, null = the probe was unreachable or had no eval_queue block.
  const [queue, setQueue] = useState<EvalQueueStatus | null | undefined>(undefined);
  const [queueAt, setQueueAt] = useState('');

  // Promise-chain form on purpose: react-hooks/set-state-in-effect does not treat `await` as deferring,
  // so an async function that sets state after awaiting is flagged when an effect calls it; setState
  // inside .then callbacks is the shape the rule (and the rest of the dashboard) accepts.
  const loadQueue = useCallback(() => apiFetch<HealthDeep>('/health/deep')
    .then(
      (d): EvalQueueStatus | null => {
        const eq = d && typeof d === 'object' && d.checks && typeof d.checks === 'object' ? d.checks.eval_queue : undefined;
        return eq && typeof eq === 'object' ? eq : null;
      },
      // A rejection. apiFetch resolves envelopes by contract, but the row must not depend on that.
      (): EvalQueueStatus | null => null,
    )
    .then((q) => {
      setQueue(q);
      setQueueAt(new Date().toLocaleTimeString(dateLocale(langSnapshot()), { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    }), []);
  useEffect(() => { void loadQueue(); }, [loadQueue]);

  const running = queue?.drain?.running;
  const lastError = queue?.drain?.last_error || queue?.error || null;
  // One unrecognised council code in the exclude field above resolves the drain's scope to nothing.
  // Every evaluation then stops while the drain still reports itself as running and raises no error
  // — the failure is invisible unless this row says so. It gets its own full-width line.
  const failedClosed = queue?.drain?.scope?.failed_closed || null;
  const stuck = queue?.stuck === true;

  return (
    <div
      role="group"
      aria-label={t(m.queueNow)}
      aria-busy={queue === undefined}
      className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t pt-3 text-xs tabular-nums"
    >
      <span className="font-medium text-foreground"><BiLabel m={m.queueNow} /></span>
      <span className="text-muted-foreground">{t(m.queued)} <span className="text-foreground">{num(queue?.queued)}</span></span>
      <span className="text-muted-foreground">{t(m.scoring)} <span className="text-foreground">{num(queue?.scoring)}</span></span>
      <span className="text-muted-foreground">{t(m.oldestWait)} <span className="text-foreground">{fmtWait(queue?.oldest_wait_s)}</span></span>
      <span className="text-muted-foreground">
        {t(m.drain)}{' '}
        <span className={running === true ? 'text-ok' : running === false ? 'text-danger' : 'text-foreground'}>
          {running == null ? '—' : t(running ? m.running : m.stopped)}
        </span>
      </span>
      {lastError && <span className="break-all text-danger">{t(m.lastError)} {lastError}</span>}
      {queue === null && <span className="text-muted-foreground">{t(m.queueUnavailable)}</span>}
      {failedClosed && (
        <p role="alert" className="w-full text-sm font-medium text-danger">
          {t(m.failedClosed)}
          {' ('}<span className="break-all font-mono">{failedClosed}</span>{')'}
        </p>
      )}
      {stuck && !failedClosed && (
        <p role="alert" className="w-full text-sm font-medium text-danger">
          {t(m.stuck)}
        </p>
      )}
      <button
        type="button"
        onClick={() => void loadQueue()}
        className="ml-auto rounded-md border px-2 py-1 text-xs text-foreground hover:bg-secondary"
      >
        {t(m.refresh)}{queueAt && <span className="ml-1 text-muted-foreground">· {queueAt}</span>}
      </button>
    </div>
  );
}

export function LocalAiCapacityCard({ usage, onChange }: { usage: UsageSettings | null; onChange: (next: UsageSettings) => void }) {
  const { t, show } = useT();
  const [drafts, setDrafts] = useState<Partial<Record<FieldKey, string>>>({});
  const [saving, setSaving] = useState<FieldKey | null>(null);
  const [savedKey, setSavedKey] = useState<FieldKey | null>(null);
  const [err, setErr] = useState<Text>('');

  const serverValue = (current: UsageSettings, key: FieldKey): string => {
    const v = current[key];
    return v == null ? '' : String(v);
  };
  const edit = (key: FieldKey, v: string) => { setDrafts((d) => ({ ...d, [key]: v })); setSavedKey(null); };

  // `current` is the loaded settings object — the fields (and so their Save buttons) only exist once
  // it does, which is why this takes it as an argument instead of re-checking the prop for null.
  async function save(current: UsageSettings, key: FieldKey) {
    setErr(''); setSavedKey(null);
    // No draft = the operator pressed Save without typing: re-send the value on screen as-is.
    const raw = (drafts[key] ?? serverValue(current, key)).trim();
    let value: number | string;
    if (key === CODES_KEY) {
      if (raw.length > 200 || !CODES_RE.test(raw)) {
        setErr(lt(m.codesInvalid));
        return;
      }
      value = normaliseCodes(raw);
    } else {
      const f = NUMERIC.find((x) => x.key === key)!;
      const n = Number(raw);
      if (raw === '' || !Number.isInteger(n) || n < f.min || n > f.max) {
        setErr(lt(m.numberInvalid, { field: lt(ai.capacityField[f.key]), min: fmtTokens(f.min), max: fmtTokens(f.max) }));
        return;
      }
      value = n;
    }
    setSaving(key);
    const res = await apiFetch<ApiResult<UsageSettings>>('/admin/usage-settings', { method: 'PATCH', body: JSON.stringify({ [key]: value }) });
    if (!res || res.error) {
      setErr(formatApiError(res?.error, lt(shared.saveFailed)));
      setSaving(null);
      return;
    }
    // The PATCH echo does not carry these keys — re-read so the card shows what was actually stored.
    const fresh = await apiFetch<ApiResult<UsageSettings>>('/admin/usage-settings');
    onChange(fresh && !fresh.error ? (fresh as UsageSettings) : { ...current, [key]: value });
    setDrafts((d) => { const n = { ...d }; delete n[key]; return n; });
    setSavedKey(key);
    setSaving(null);
  }

  const renderFields = (current: UsageSettings) => {
    const shown = (key: FieldKey) => drafts[key] ?? serverValue(current, key);
    return (
      <>
        <div className="grid grid-cols-1 gap-4 @min-[640px]:grid-cols-2">
          {NUMERIC.map((f) => {
            const value = current[f.key];
            const currentText = f.noCap && (value == null || Number(value) <= 0) ? t(m.noCap) : fmtTokens(value);
            const id = `lac-${f.key}`;
            return (
              <div key={f.key} className="rounded-lg border border-border p-3">
                <label htmlFor={id} className="block text-sm font-medium"><BiLabel m={ai.capacityField[f.key]} /></label>
                <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                  {t(shared.current)}: <span className="text-foreground">{currentText}</span>
                  {savedKey === f.key && <span className="ml-2 text-ok">{t(common.ui.saved)}</span>}
                </p>
                <div className="mt-2 flex items-center gap-2">
                  <input
                    id={id}
                    type="number"
                    inputMode="numeric"
                    min={f.min}
                    max={f.max}
                    step={1}
                    className="w-full min-w-0 flex-1 self-stretch rounded-md border bg-background px-2 py-1.5 text-sm tabular-nums"
                    value={shown(f.key)}
                    onChange={(e) => edit(f.key, e.target.value)}
                  />
                  <SaveButton field={ai.capacityField[f.key]} busy={saving === f.key} disabled={saving !== null} onClick={() => void save(current, f.key)} />
                </div>
                <p className="mt-1.5 text-sm text-muted-foreground">{t(ai.capacityNote[f.key])}</p>
              </div>
            );
          })}

          {/* Council-code partition — full width, since the explanation is the important part. */}
          <div className="rounded-lg border border-border p-3 @min-[640px]:col-span-2">
            <label htmlFor="lac-eval_drain_exclude_councils" className="block text-sm font-medium">
              <BiLabel m={m.codesLabel} />
            </label>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t(shared.current)}: <span className="font-mono text-foreground">{current.eval_drain_exclude_councils || t(m.none)}</span>
              {savedKey === CODES_KEY && <span className="ml-2 text-ok">{t(common.ui.saved)}</span>}
            </p>
            <div className="mt-2 flex items-center gap-2">
              <input
                id="lac-eval_drain_exclude_councils"
                type="text"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={200}
                placeholder={t(m.codesPlaceholder)}
                className="w-full min-w-0 flex-1 self-stretch rounded-md border bg-background px-2 py-1.5 font-mono text-sm uppercase"
                value={shown(CODES_KEY)}
                onChange={(e) => edit(CODES_KEY, e.target.value)}
              />
              <SaveButton field={m.codesShort} busy={saving === CODES_KEY} disabled={saving !== null} onClick={() => void save(current, CODES_KEY)} />
            </div>
            <p className="mt-1.5 text-sm text-muted-foreground">{t(m.codesNote)}</p>
          </div>
        </div>
        <QueueNow />
      </>
    );
  };

  return (
    <section className="space-y-3">
      <h3 className="font-heading text-xl text-foreground">{t(m.heading)}</h3>
      <div className="space-y-4 rounded-xl border p-5">
        <p className="text-sm text-muted-foreground">{t(m.intro)}</p>

        {err && (
          <p role="alert" className="rounded-lg border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-foreground">
            {show(err)}
          </p>
        )}

        {usage ? renderFields(usage) : <Skeleton className="h-40 w-full" />}
      </div>
    </section>
  );
}

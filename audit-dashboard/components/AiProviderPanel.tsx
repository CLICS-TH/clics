'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Lock } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import type { ProviderEvaluatorLock } from '@/lib/types';
import { UNBOUND_COPY, fmtDate } from '@/lib/evaluator-lock';
import { ai } from '@/lib/i18n/messages/ai';
import { shell } from '@/lib/i18n/messages/shell';
import { lt, useT, type Text } from '@/lib/i18n/use-t';
import type { Msg } from '@/lib/i18n/types';

// Superadmin control for WHICH model serves each AI purpose — Claude in the cloud, or the on-prem
// model on the DGX. Reads and writes /admin/ai-providers; RIMPL layers those values over its env
// (app_settings.ai_provider_<purpose> → AI_PROVIDER_<PURPOSE> → AI_PROVIDER → 'anthropic'), so a
// cutover is a toggle here plus the next request — no redeploy, no restart.
//
// `evaluate` is deliberately in its own card. The other purposes are preferences; the evaluator is
// the measuring instrument that every PIS-7 score and the ICC ≥ 0.75 credit gate are defined
// against. Putting it in the same list as "which model writes the chat reply" would make the two
// look like the same kind of decision.
//
// LOCKING IS NOT DONE HERE. This panel used to PATCH { evaluator_locked: true }: a flag with no record,
// no weights digest, no agreement verdict and no manifest behind it. The backend now refuses that with
// 409 use_model_lock; the lock is declared on /admin/evaluator-lock, which records all four together.
// This panel links there, and keeps only the (typed) unlock.

type Purpose = 'chat' | 'evaluate' | 'criteria' | 'discuss' | 'embed';
type Providers = Record<Purpose, string>;
type ApiShape = {
  providers: Providers;
  choices: Record<Purpose, string[]>;
  evaluator_locked_at: string | null;
  // Absent from a backend older than the Model Lock binding (6b): then nothing is said about it.
  evaluator_lock?: ProviderEvaluatorLock;
  confirm_phrases: { change_evaluator: string; unlock_evaluator: string };
  error?: string;
  code?: string;
  confirm_phrase?: string;
};


// What each purpose actually is, in the operator's terms — not the internal key. Someone deciding
// whether to move a purpose on-prem needs to know what breaks if the box is slow, not what the
// route is called.
const m = ai.provider;
const PURPOSE_ICON: Record<Purpose, string> = { chat: '💬', criteria: '🔍', discuss: '🎓', embed: '📚', evaluate: '⚖️' };

// A provider option: its name, and where the data goes. The second is the one that must never be faded.
const PROVIDER_NAME: Record<string, Msg> = ai.providerName;
const PROVIDER_WHERE: Record<string, Msg> = ai.providerWhere;

const OPERATIONAL: Purpose[] = ['chat', 'criteria', 'discuss', 'embed'];

export function AiProviderPanel() {
  const { t, lang, show } = useT();
  const [data, setData] = useState<ApiShape | null>(null);
  const [saving, setSaving] = useState<Purpose | 'lock' | null>(null);
  const [err, setErr] = useState<Text>('');
  // The purpose whose change is waiting on a typed confirmation, plus what it is waiting to become.
  const [pending, setPending] = useState<{ purpose: Purpose; provider: string; phrase: string } | null>(null);
  const [typed, setTyped] = useState('');

  useEffect(() => {
    apiFetch<ApiShape>('/admin/ai-providers')
      .then(d => { if (d && d.providers) setData(d); else setErr(d?.error || lt(m.loadFailed)); })
      .catch(() => setErr(lt(m.loadFailed)));
  }, []);

  const locked = !!data?.evaluator_locked_at;

  async function send(body: Record<string, unknown>, busy: Purpose | 'lock') {
    setSaving(busy); setErr('');
    const next = await apiFetch<ApiShape>('/admin/ai-providers', { method: 'PATCH', body: JSON.stringify(body) });
    setSaving(null);
    if (next?.providers) { setData(next); setPending(null); setTyped(''); return true; }
    setErr(next?.error || lt(ai.confirm.saveFailed));
    return false;
  }

  function choose(purpose: Purpose, provider: string) {
    // A locked evaluator's buttons are disabled; the `locked` term is belt and braces behind them.
    if (!data || provider === data.providers[purpose] || (purpose === 'evaluate' && locked)) return;
    if (purpose === 'evaluate') {
      setErr('');
      setPending({ purpose, provider, phrase: data.confirm_phrases.change_evaluator });
      setTyped('');
      return;
    }
    void send({ purpose, provider }, purpose);
  }

  const rows = (purposes: Purpose[], disabled: boolean) => purposes.map(p => {
    const current = data!.providers[p];
    // While this purpose saves, its options are aria-disabled rather than `disabled`: disabling the
    // option a keyboard user just pressed blurs it and drops their focus to <body>, so they would
    // have to Tab back from the top of the page. The click guard below does what `disabled` did.
    const busy = saving === p;
    const providerName = (name: string) => (PROVIDER_NAME[name] ? t(PROVIDER_NAME[name]) : name);
    const providerWhere = (name: string) => (PROVIDER_WHERE[name] ? t(PROVIDER_WHERE[name]) : '');
    // Layout is intrinsic, not breakpoint-tuned, because the choice count differs per purpose (chat
    // and discuss offer three since the on-prem tutor, the rest two) and the panel can be mounted at
    // any width:
    //   · The description has a 28rem flex-basis. If it cannot keep that much room beside the
    //     choices, the choices wrap onto their own line below it. It used to be `flex-1` (basis 0)
    //     beside a `shrink-0` group; with three choices that squeezed the description to ~30px at
    //     768px (Thai broken into one word per line) and pushed the group 300–370px past the card
    //     edge on phones.
    //   · The radiogroup wraps its options and may shrink to its widest option, so at 320px they
    //     stack instead of overflowing. Separate bordered options rather than one joined segment:
    //     a joined segment cannot wrap cleanly, and its overflow-hidden clipped the focus ring.
    //   · Each option is two nowrap lines, provider over location. A label is never split, and the
    //     longest one (the on-prem tutor model, in either language) still fits a 320px phone.
    return (
      <div key={p} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-t py-4 first:border-t-0 first:pt-0">
        <div className="min-w-0 flex-[1_1_28rem]">
          <p className="text-sm font-medium">
            {PURPOSE_ICON[p]} {t(ai.purpose[p])}
          </p>
          <p className="mt-0.5 text-sm text-muted-foreground">{t(ai.purposeNote[p])}</p>
        </div>
        <div role="radiogroup" aria-label={t(m.radiogroup, { purpose: t(ai.purpose[p]) })} className="flex flex-wrap gap-2">
          {data!.choices[p].map(name => {
            const on = name === current;
            return (
              <button
                key={name}
                role="radio"
                aria-checked={on}
                disabled={disabled}
                aria-disabled={busy || undefined}
                onClick={() => { if (!busy) choose(p, name); }}
                title={t(m.optionTitle, { label: providerName(name), where: providerWhere(name) || name })}
                // Selected state is a TINT + an inset ring, not solid --primary. White on #cc785c
                // measures 3.28:1, which fails WCAG body text at this 13px size (the large-text
                // exemption starts at 18.66px bold). The tint keeps --foreground on the label at
                // ~16:1 while the ring carries the selection just as unambiguously. The border stays
                // 1px in both states (only its colour changes) so selecting never shifts the layout.
                className={`flex-auto rounded-lg border px-3 py-2 text-left text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-wait aria-disabled:opacity-60
                  ${on
                    ? 'border-primary bg-primary/15 font-semibold text-foreground ring-2 ring-inset ring-primary'
                    : 'border-field text-muted-foreground hover:bg-muted hover:text-foreground'}`}
              >
                <span className="block whitespace-nowrap">{providerName(name)}</span>{' '}
                {/* No opacity on this: dimming 13px text pushed it to ~3.5:1. Where the data goes
                    is the single most important thing on this control — it does not get faded. */}
                <span className="block whitespace-nowrap">{providerWhere(name)}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  });

  return (
    // id: the Model Lock page links here (#ai-provider) when the candidate is not the serving evaluator.
    <section id="ai-provider" className="scroll-mt-20 space-y-3">
      <h3 className="font-heading text-xl text-foreground">{t(m.heading)}</h3>

      {err && (
        <p role="alert" className="rounded-lg border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-foreground">
          {show(err)}
        </p>
      )}

      {!data ? (
        <div className="h-40 w-full animate-pulse rounded-xl bg-muted" />
      ) : (
        <>
          <div className="rounded-xl border p-5">
            <p className="mb-1 text-sm font-medium">{t(m.operational)}</p>
            <p className="mb-3 text-sm text-muted-foreground">{t(m.operationalBody)}</p>
            {rows(OPERATIONAL, false)}
          </div>

          {/* The evaluator: same control, deliberately different framing and different guards. */}
          <div className="rounded-xl border-2 border-primary/30 p-5">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <p className="text-sm font-medium">{t(m.instrument)}</p>
              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${locked ? 'bg-primary/20 text-foreground ring-1 ring-primary' : 'bg-muted text-foreground'}`}>
                {t(locked ? m.locked : m.unlocked)}
              </span>
            </div>

            {rows(['evaluate'], locked)}

            {locked ? (
              <div className="mt-3 border-l-4 border-l-chart-warn bg-muted px-4 py-3">
                <p className="text-sm text-foreground">
                  {t(m.lockedSinceBefore)} <span className="font-mono">{fmtDate(data.evaluator_locked_at, lang)}</span>{' '}
                  {t(m.lockedSinceAfter)}
                </p>
                {/* A lock the health check cannot tie to the instrument that is scoring. `=== false`, not
                    falsy: null (unlocked) and absent (an older backend) say nothing either way. */}
                {data.evaluator_lock?.manifest_bound === false && (
                  <div role="status" className="mt-3 flex gap-2 text-sm text-foreground">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="font-medium">{t(m.notBound)}</p>
                      <p className="mt-0.5 text-sm">{t(UNBOUND_COPY[data.evaluator_lock.record ?? ''] ?? UNBOUND_COPY.unreadable)}</p>
                      <Link href="/admin/evaluator-lock" className="mt-1 inline-block text-xs text-foreground underline underline-offset-2">
                        {t(m.replaceOnLock)}
                      </Link>
                    </div>
                  </div>
                )}
                <button
                  onClick={() => setPending({ purpose: 'evaluate', provider: '', phrase: data.confirm_phrases.unlock_evaluator })}
                  disabled={saving === 'lock'}
                  className="mt-3 rounded-lg border px-3 py-1.5 text-xs text-foreground hover:bg-background disabled:opacity-50"
                >
                  {t(m.unlock)}
                </button>
              </div>
            ) : (
              <div className="mt-3">
                {/* A link, styled as the control it replaces — not a Button nested in an <a>. One nowrap
                    line in the reader's language; max-w-full keeps it inside the card whatever the width. */}
                <Link
                  href="/admin/evaluator-lock"
                  className="inline-flex max-w-full items-center gap-2 rounded-lg border-2 border-primary bg-primary/15 px-3 py-2 text-left text-xs font-semibold text-foreground hover:bg-primary/25 pointer-coarse:min-h-11"
                >
                  <Lock className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 whitespace-nowrap">{t(m.lockEvaluator)}</span>
                </Link>
                <p className="mt-1.5 text-sm text-muted-foreground">{t(m.lockEvaluatorBody)}</p>
              </div>
            )}
          </div>
        </>
      )}

      {/* Typed confirmation. Not theatre — a checkbox is too easy to hit on the way somewhere else,
          and both of these actions change what the study is measuring with. */}
      {pending && data && (
        <div className="rounded-xl border-2 border-destructive/50 p-5">
          <p className="text-sm font-medium text-foreground">
            {pending.provider
              ? t(m.confirmChange, { provider: PROVIDER_NAME[pending.provider] ? t(PROVIDER_NAME[pending.provider]) : pending.provider })
              : t(m.confirmUnlock)}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {t(pending.provider ? m.confirmChangeBody : m.confirmUnlockBody)}
          </p>
          <label className="mt-3 block text-xs text-muted-foreground" htmlFor="ai-provider-confirm">
            {t(ai.confirm.typeBefore)} <span className="font-mono font-semibold text-foreground">{pending.phrase}</span> {t(ai.confirm.typeAfter)}
          </label>
          <input
            id="ai-provider-confirm"
            value={typed}
            onChange={e => setTyped(e.target.value)}
            autoComplete="off"
            className="mt-1 w-full max-w-xs rounded-lg border bg-background px-3 py-2 font-mono text-sm text-foreground"
          />
          <div className="mt-3 flex gap-2">
            <button
              disabled={typed !== pending.phrase || saving !== null}
              onClick={() => send(
                pending.provider
                  ? { purpose: pending.purpose, provider: pending.provider, confirm: typed }
                  : { evaluator_locked: false, confirm: typed },
                pending.provider ? pending.purpose : 'lock',
              )}
              className="rounded-lg bg-destructive px-3 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-40"
            >
              {t(shell.overlay.confirm)}
            </button>
            <button
              onClick={() => { setPending(null); setTyped(''); setErr(''); }}
              className="rounded-lg border px-3 py-2 text-xs text-foreground hover:bg-muted"
            >
              {t(shell.overlay.cancel)}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

'use client';
// The Primary Evaluator Model Lock — freezing the configuration every score is measured against, bound
// to the model manifest (CCME R2, GitHub #75). Backend: GET/POST /admin/evaluator-lock
// (backend/src/routes/superadmin.js, services/model-lock.js).
//
// Scores already carry a configuration fingerprint. What this screen collects is the DECLARATION: the
// parts a running system cannot read for itself. A weights checksum is not obtainable over an inference
// API; neither is the container image, the library set, or the quantization the operator chose. Those
// have to be stated by a person with access to the machine.
//
// The form is CLOSED while the backend lists any blocker, and each blocker is shown as its own reason.
// A load failure is an ERROR state, never "gate not passed": a lock state the server could not read is
// not a lock state, and showing it as one would be a guess.
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, CircleAlert, HelpCircle, Lock, ShieldCheck, XCircle } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { PageIntro } from '@/components/PageIntro';
import { BiLabel } from '@/components/BiLabel';
import { toast } from '@/components/Overlays';
import { Button } from '@/components/ui/button';
import { Checkbox, Input, Textarea } from '@/components/ui/input';
import { StateMessage } from '@/components/ui/state-message';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { DriftKeyList } from '@/components/DriftKeyList';
import { formatApiError } from '@/lib/types';
import { ai } from '@/lib/i18n/messages/ai';
import { lt, useT, type T, type Text } from '@/lib/i18n/use-t';
import type { Msg } from '@/lib/i18n/types';
import type {
  ApiError, EvaluatorLockPostResult, EvaluatorLockRecord, EvaluatorLockState, ManifestDiffRow,
} from '@/lib/types';
import {
  DECODING_FIELDS, DRIFT_COPY, NOTE_MAX, OUTCOME_UNKNOWN, POST_ERROR_FALLBACK, POST_ERROR_TITLE, TEXT_FIELDS,
  applyPrefill, blockerCopy, buildBody, classifyDrift, differsFromManifest, emptyForm, fmtDate, fmtNum, fmtValue, manifestValue,
  postOutcome, shortSha, validate, TIMEOUT_CODE,
  type DecodingKey, type DriftView, type LockForm, type TextKey,
} from '@/lib/evaluator-lock';
import { common } from '@/lib/i18n/messages/common';
import { contentProps } from '@/lib/i18n/content';
import { verdictWhy } from '@/lib/server-text';

type LoadBody = EvaluatorLockState & { error?: ApiError; code?: string; httpStatus?: number; detail?: string };
type Load =
  | { kind: 'loading' }
  | { kind: 'error'; title: Msg; message: Text; detail?: string }
  | { kind: 'ready'; state: EvaluatorLockState };
// `res` undefined is a 401: apiFetch is already navigating to sign-in, and nothing was locked.
// `unknown` is a POST that came back with nothing readable (lib/evaluator-lock.ts postOutcome): the lock
// may have been written. Its phase is what re-reading the state found.
type UnknownPhase = 'checking' | 'new_lock' | 'no_change' | 'unreadable';
type Submit =
  | { kind: 'idle' }
  | { kind: 'error'; res: EvaluatorLockPostResult | undefined }
  | { kind: 'success'; res: EvaluatorLockPostResult }
  | { kind: 'unknown'; res: EvaluatorLockPostResult; phase: UnknownPhase; lockedAt?: string | null };

const m = ai.lock;
const b = ai.lockBanner;
const p = ai.lockPanel;
const res_ = ai.lockResult;
const c = ai.confirm;

// Called when a response lands, outside render. Nothing is worded here: the title is a Msg and the message a
// Text, so an error still on screen follows a language switch. `detail` is the server's own addition.
function loadError(d: LoadBody | undefined): { title: Msg; message: Text; detail?: string } | null {
  if (d === undefined) return { title: m.sessionExpired, message: lt(m.toSignIn) };
  if (!d.error && Array.isArray(d.blockers)) return null;
  const message = formatApiError(d.error, lt(m.unreadableShape));
  const s = d.httpStatus;
  const title = s === 503 || d.code === 'lock_state_unreadable'
    ? m.stateUnreadable
    : s === 403 ? m.superadminOnly
      : s && s >= 500 ? m.lockUnreadable
        : m.loadFailed;
  return { title, message, ...(d.detail ? { detail: d.detail } : {}) };
}

export default function EvaluatorLockPage() {
  const { lang, t, show } = useT();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [form, setForm] = useState<LockForm>(emptyForm);
  const [busy, setBusy] = useState(false);
  const [submit, setSubmit] = useState<Submit>({ kind: 'idle' });
  // The phrase a 409 confirmation_required asked for (a lock landed after this page loaded).
  const [phrase409, setPhrase409] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const resultRef = useRef<HTMLDivElement>(null);
  const nextEnvId = useRef(2);

  // Every setState lands in a promise callback (react-hooks/set-state-in-effect).
  // Resolves with the state it read, or null when it could not read one.
  const fetchState = useCallback((): Promise<EvaluatorLockState | null> => (
    apiFetch<LoadBody | undefined>('/admin/evaluator-lock')
      .then((d) => {
        const err = loadError(d);
        if (err) { setLoad({ kind: 'error', ...err }); return null; }
        const state = d as EvaluatorLockState;
        setLoad({ kind: 'ready', state });
        setForm((f) => applyPrefill(f, state.manifest));
        return state;
      })
      .catch(() => { setLoad({ kind: 'error', title: m.loadFailed, message: lt(m.networkError) }); return null; })
  ), []);
  useEffect(() => { fetchState(); }, [fetchState]);
  const retry = () => { setLoad({ kind: 'loading' }); fetchState(); };

  // A refusal or a success is announced (role=alert / status) AND receives focus, so it is where the
  // reader lands after pressing submit, whatever happened to the form beneath it.
  useEffect(() => { if (submit.kind !== 'idle') resultRef.current?.focus(); }, [submit]);

  // Where focus goes once an environment row is added or removed. Removing the focused row's button
  // would otherwise drop a keyboard user on <body>, at the top of the page.
  const focusAfter = useRef<string | null>(null);
  useEffect(() => {
    const id = focusAfter.current;
    if (!id) return;
    focusAfter.current = null;
    document.getElementById(id)?.focus();
  }, [form.env]);

  const result = submit.kind === 'idle' ? null : (
    <div ref={resultRef} tabIndex={-1} className="outline-none">
      {submit.kind === 'success' ? <SubmitSuccess res={submit.res} />
        : submit.kind === 'unknown' ? <SubmitUnknown res={submit.res} phase={submit.phase} lockedAt={submit.lockedAt} />
          : <SubmitError res={submit.res} />}
    </div>
  );

  if (load.kind === 'loading') {
    return <Shell><StateMessage kind="loading" title={t(m.loading)} /></Shell>;
  }
  if (load.kind === 'error') {
    return (
      <Shell>
        {result}
        <StateMessage kind="error" title={t(load.title)} onRetry={retry}>
          <p className="break-words">{[show(load.message), show(load.detail)].filter(Boolean).join(' — ')}</p>
          <p className="mt-1">{t(m.unreadableIsNotUnlocked)}</p>
        </StateMessage>
      </Shell>
    );
  }

  const state = load.state;
  const { errors, missing } = validate(form, lang);
  const relockPhrase = phrase409 ?? (state.locked_at ? state.confirm_phrases?.replace_lock ?? null : null);
  const relockOk = !relockPhrase || typed === relockPhrase;
  const problems = missing.length + Object.keys(errors).length;
  const canSubmit = !busy && problems === 0 && relockOk;
  const serverField = (submit.kind === 'error' && submit.res?.details?.fieldErrors) || {};
  const problemNames = [...new Set([...missing, ...Object.keys(errors)].map((id) => t(fieldName(id))))];

  const touch = (f: LockForm, id: string) => (f.touched.includes(id) ? f.touched : [...f.touched, id]);
  const setText = (key: TextKey, v: string) => setForm((f) => ({ ...f, text: { ...f.text, [key]: v }, touched: touch(f, key) }));
  const setDecoding = (key: DecodingKey, v: string) =>
    setForm((f) => ({ ...f, decoding: { ...f.decoding, [key]: v }, touched: touch(f, `decoding.${key}`) }));
  const setEnv = (id: number, part: 'key' | 'value', v: string) =>
    setForm((f) => ({ ...f, env: f.env.map((r) => (r.id === id ? { ...r, [part]: v } : r)) }));
  const addEnv = () => {
    const id = nextEnvId.current++;
    focusAfter.current = `lock-env-${id}-key`;
    setForm((f) => ({ ...f, env: [...f.env, { id, key: '', value: '' }] }));
  };
  // Focus lands on the previous row's Remove, or the row that moved into this one's place, or — with no
  // rows left — on "Add an entry".
  const removeEnv = (id: number) => {
    const i = form.env.findIndex((r) => r.id === id);
    const rest = form.env.filter((r) => r.id !== id);
    const next = rest[i - 1] ?? rest[i];
    focusAfter.current = next ? `lock-env-${next.id}-remove` : 'lock-env-add';
    setForm((f) => ({ ...f, env: f.env.filter((r) => r.id !== id) }));
  };
  // Only a verified manifest has drift to show; the provider rides along for the evaluator warning.
  const drift = state.manifest?.ok
    ? { ...classifyDrift(state.manifest.drift_keys, state.manifest.evaluator_drift_keys), provider: state.manifest.evaluator_provider }
    : null;

  async function declare(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    const lockedBefore = state.locked_at;
    setBusy(true);
    const res = await apiFetch<EvaluatorLockPostResult | undefined>('/admin/evaluator-lock', {
      method: 'POST', body: JSON.stringify(buildBody(form, relockPhrase ? typed : null)),
    });
    setBusy(false);
    const outcome = postOutcome(res);
    if (outcome === 'success') {
      setSubmit({ kind: 'success', res: res! });
      toast(lt(m.toastFrozen), 'success');
      setForm(emptyForm());
      setTyped('');
      setPhrase409(null);
      fetchState();
      return;
    }
    if (outcome !== 'unknown') {
      setSubmit({ kind: 'error', res });
      if (res?.code === 'confirmation_required') {
        setPhrase409(res.confirm_phrase ?? state.confirm_phrases?.replace_lock ?? null);
        setTyped('');
      }
      // The refusal may reflect a state that moved since this page loaded (a new verdict, a redeploy, a
      // lock someone else took): re-read it so the blockers say why. The form keeps what was typed.
      if (res && res.code !== 'invalid_declaration') fetchState();
      return;
    }
    // Nothing readable came back, so the lock may have been written. Never "not applied, try again":
    // re-read the state and say what it shows.
    setSubmit({ kind: 'unknown', res: res!, phase: 'checking' });
    const after = await fetchState();
    if (!after) { setSubmit({ kind: 'unknown', res: res!, phase: 'unreadable' }); return; }
    if (after.locked_at && after.locked_at !== lockedBefore) {
      // A lock appeared, and it may be this one. Clear what was typed so it cannot be re-sent on top.
      setSubmit({ kind: 'unknown', res: res!, phase: 'new_lock', lockedAt: after.locked_at });
      setForm(applyPrefill(emptyForm(), after.manifest));
      setTyped('');
      setPhrase409(null);
      return;
    }
    setSubmit({ kind: 'unknown', res: res!, phase: 'no_change' });
  }

  return (
    <Shell>
      <LockBanner state={state} />
      <CandidatePanel state={state} />
      {state.manifest?.ok && <ManifestPanel state={state} drift={drift!} />}
      {state.blockers.length > 0 && <Blockers state={state} />}
      {drift?.classified && drift.evaluator.length > 0 && !state.blockers.includes('evaluator_live_drift') && (
        <EvaluatorDrift keys={drift.evaluator} provider={drift.provider} />
      )}
      {drift && !drift.classified && drift.all.length > 0 && <UnclassifiedDrift keys={drift.all} />}

      {result}

      {!state.can_declare ? (
        <p className="rounded-lg border border-dashed border-field p-4 text-sm text-muted-foreground">
          {t(m.formClosed)}
        </p>
      ) : (
        <form noValidate onSubmit={declare} aria-labelledby="lock-form-h" className="space-y-5 rounded-lg border border-border p-4">
          <div>
            <h2 id="lock-form-h" className="font-sans text-base font-medium text-foreground">
              {t(m.formHeading)}
            </h2>
            {state.candidate?.provider && (
              <p className="mt-1 text-xs text-muted-foreground">
                {t(m.forCandidate)} <span className="font-mono break-all text-foreground">{state.candidate.provider} {state.candidate.model_version ?? ''}</span>
              </p>
            )}
          </div>

          {TEXT_FIELDS.map((f) => {
            const id = `lock-${f.key}`;
            const mv = manifestValue(state.manifest, f.key);
            const value = form.text[f.key];
            const differs = differsFromManifest(f.key, value, mv);
            return (
              <Field key={f.key} id={id} label={f.label} required={f.required}
                hints={[{ text: t(f.hint) }, ...(mv != null ? [manifestHint(t, mv, value, differs)] : [])]}
                error={errors[f.key] ?? serverField[f.key]?.join(' ')}
              >
                {(describedBy, invalid) => (
                  <Input id={id} value={value} onChange={(e) => setText(f.key, e.target.value)}
                    required={f.required} aria-required={f.required} aria-invalid={invalid || undefined} aria-describedby={describedBy}
                    autoComplete="off" spellCheck={false} className={f.mono ? 'font-mono' : undefined} />
                )}
              </Field>
            );
          })}

          <fieldset className="min-w-0 space-y-3 rounded-lg border border-border p-3" aria-describedby="lock-decoding-hint">
            <legend className="px-1 text-sm font-medium text-foreground"><BiLabel m={m.decoding} /></legend>
            <p id="lock-decoding-hint" className="text-sm text-muted-foreground">
              {t(m.decodingHint)}
            </p>
            {serverField.decoding && <p className="text-sm text-danger">{serverField.decoding.join(' ')}</p>}
            <div className="grid grid-cols-1 gap-3 @min-[640px]:grid-cols-2">
              {DECODING_FIELDS.map((f) => {
                const fid = `decoding.${f.key}`;
                const id = `lock-decoding-${f.key}`;
                const mv = manifestValue(state.manifest, fid);
                const disabled = f.key === 'seed' && form.noSeed;
                const value = disabled ? '' : form.decoding[f.key];
                const differs = differsFromManifest(fid, value, mv);
                return (
                  <Field key={f.key} id={id} label={f.label} required={false} marker={false}
                    hints={[
                      { text: t(f.int ? m.hintInt : m.hintNumber) },
                      ...(mv != null ? [manifestHint(t, mv, value, differs)] : []),
                    ]}
                    error={errors[fid]}
                  >
                    {(describedBy, invalid) => (
                      <Input id={id} value={value} onChange={(e) => setDecoding(f.key, e.target.value)} disabled={disabled}
                        inputMode={f.int ? 'numeric' : 'decimal'} aria-invalid={invalid || undefined} aria-describedby={describedBy}
                        autoComplete="off" className="font-mono tabular-nums" />
                    )}
                  </Field>
                );
              })}
            </div>
            <label className="flex items-start gap-2 text-sm text-foreground">
              <Checkbox className="mt-0.5" checked={form.noSeed} onChange={(e) => { const on = e.target.checked; setForm((f) => ({ ...f, noSeed: on, touched: touch(f, 'decoding.seed') })); }} />
              <span>{t(m.noSeed)}</span>
            </label>
          </fieldset>

          <fieldset className="min-w-0 space-y-3 rounded-lg border border-border p-3" aria-describedby="lock-env-hint">
            <legend className="px-1 text-sm font-medium text-foreground"><BiLabel m={m.environment} /></legend>
            <p id="lock-env-hint" className="text-sm text-muted-foreground">
              {t(m.environmentHint)}
            </p>
            {serverField.environment && <p className="text-sm text-danger">{serverField.environment.join(' ')}</p>}
            {form.env.map((r, i) => {
              const keyErr = errors[`env.${r.id}.key`];
              return (
                <div key={r.id} className="grid grid-cols-1 gap-2 @min-[640px]:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] @min-[640px]:items-end">
                  <div className="min-w-0 space-y-1">
                    <label htmlFor={`lock-env-${r.id}-key`} className="block text-xs text-muted-foreground">{t(m.envName, { n: i + 1 })}</label>
                    <Input id={`lock-env-${r.id}-key`} value={r.key} onChange={(e) => setEnv(r.id, 'key', e.target.value)} autoComplete="off" spellCheck={false}
                      aria-invalid={keyErr ? true : undefined} aria-describedby={keyErr ? `lock-env-${r.id}-error` : undefined} className="font-mono" />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <label htmlFor={`lock-env-${r.id}-value`} className="block text-xs text-muted-foreground">{t(m.envValue, { n: i + 1 })}</label>
                    <Input id={`lock-env-${r.id}-value`} value={r.value} onChange={(e) => setEnv(r.id, 'value', e.target.value)} autoComplete="off" spellCheck={false} className="font-mono" />
                  </div>
                  <button type="button" id={`lock-env-${r.id}-remove`} onClick={() => removeEnv(r.id)} aria-label={t(m.envRemoveN, { n: i + 1 })} className="justify-self-start rounded-lg border border-field px-3 py-2 text-sm whitespace-nowrap text-foreground hover:bg-muted">
                    {t(m.envRemove)}
                  </button>
                  {keyErr && <p id={`lock-env-${r.id}-error`} className="text-sm text-danger @min-[640px]:col-span-3">{keyErr}</p>}
                </div>
              );
            })}
            <button type="button" id="lock-env-add" onClick={addEnv} className="rounded-lg border border-field px-3 py-2 text-sm whitespace-nowrap text-foreground hover:bg-muted">
              {t(m.envAdd)}
            </button>
          </fieldset>

          <Field id="lock-note" label={m.note} required={false}
            hints={[{ text: t(m.noteHint, { used: form.note.length.toLocaleString(), max: NOTE_MAX.toLocaleString() }) }]}
            error={errors.note ?? serverField.note?.join(' ')}
          >
            {(describedBy, invalid) => (
              <Textarea id="lock-note" rows={4} value={form.note} onChange={(e) => { const v = e.target.value; setForm((f) => ({ ...f, note: v })); }}
                aria-invalid={invalid || undefined} aria-describedby={describedBy} />
            )}
          </Field>

          {/* Typed confirmation, as AiProviderPanel does it: a re-declaration changes the study's
              instrument mid-pilot, so it must not be one more press of the same button. */}
          {relockPhrase && (
            <div className="rounded-lg border-2 border-destructive/50 p-4">
              <p className="text-sm font-medium text-foreground">{t(m.relockTitle)}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {t(m.relockBody)}
              </p>
              <label className="mt-3 block text-xs text-muted-foreground" htmlFor="lock-relock-confirm">
                {t(c.typeBefore)} <span className="font-mono font-semibold text-foreground">{relockPhrase}</span> {t(c.typeAfter)}
              </label>
              <Input id="lock-relock-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false}
                required aria-required className="mt-1 max-w-xs font-mono" />
            </div>
          )}

          <div className="space-y-2">
            <Button type="submit" disabled={!canSubmit} aria-describedby="lock-submit-hint">
              <Lock className="size-4" aria-hidden="true" />
              {t(busy ? common.ui.saving : relockPhrase ? m.submitReplace : m.submitFreeze)}
            </Button>
            <p id="lock-submit-hint" className="text-sm break-words text-muted-foreground">
              {problems > 0
                ? t(m.hintProblems, { n: problems, names: problemNames.join(', ') })
                : t(!relockOk ? m.hintPhrase : m.hintReady)}
            </p>
          </div>
        </form>
      )}
    </Shell>
  );
}

// The name of a form field id, for the submit hint: a TextKey, `decoding.<key>`, `env.<id>.key`, `note`.
function fieldName(id: string): Msg {
  if (id.startsWith('decoding.')) return DECODING_FIELDS.find((f) => `decoding.${f.key}` === id)!.label;
  if (id.startsWith('env.')) return m.environment;
  if (id === 'note') return m.note;
  return TEXT_FIELDS.find((f) => f.key === id)!.label;
}

type Hint = { text: string; warn?: boolean; chip?: boolean };

// The manifest's value for a field, under the input. It is the "from manifest" marker too: a chip while
// the field still holds that value (pre-filled, or typed to match), a warning once a compared value
// differs, and a plain note otherwise. Kept out of the label so every label in a row is one line and the
// inputs beside each other line up.
function manifestHint(t: T, mv: string, value: string, differs: boolean): Hint {
  if (differs) return { text: t(m.differsFromManifest, { value: mv }), warn: true };
  if (value.trim() !== '' && (value.trim() === mv || Number(value) === Number(mv))) return { text: mv, chip: true };
  return { text: t(m.fromManifest, { value: mv }) };
}

function Shell({ children }: { children: React.ReactNode }) {
  const { t } = useT();
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 @min-[640px]:p-6">
      <PageIntro
        eyebrow={t(m.eyebrow)}
        title={t(m.title)}
        subtitle={t(m.subtitle)}
      />
      {children}
    </div>
  );
}

// One labelled field: <label htmlFor>, its hints and its error wired through aria-describedby.
function Field({ id, label, required, marker = true, hints, error, children }: {
  id: string; label: Msg; required: boolean; marker?: boolean;
  hints: Hint[];
  error?: string;
  children: (describedBy: string, invalid: boolean) => React.ReactNode;
}) {
  const { t } = useT();
  const ids = [...hints.map((_, i) => `${id}-hint-${i}`), ...(error ? [`${id}-error`] : [])].join(' ');
  return (
    <div className="min-w-0 space-y-1">
      <label htmlFor={id} className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm font-medium text-foreground">
        <BiLabel m={label} />
        {marker && <span className="text-xs font-normal text-muted-foreground">{t(required ? m.required : m.optional)}</span>}
      </label>
      {children(ids, !!error)}
      {hints.map((h, i) => (
        <p key={i} id={`${id}-hint-${i}`} className={`text-sm break-words ${h.warn ? 'text-warn' : 'text-muted-foreground'}`}>
          {h.chip && <span className="mr-1.5 rounded bg-muted px-1.5 py-0.5 text-foreground">{t(m.fromManifestChip)}</span>}
          {h.text}
        </p>
      ))}
      {error && <p id={`${id}-error`} className="text-sm text-danger">{error}</p>}
    </div>
  );
}

// ---- the lock in force -----------------------------------------------------------------------------

function decodingText(t: T, d: EvaluatorLockRecord['decoding']): string {
  const parts = Object.entries(d ?? {}).filter(([, v]) => v !== undefined)
    .map(([k, v]) => (v === null ? `${k} ${t(m.notSet)}` : `${k} ${v}`));
  return parts.length ? parts.join(' · ') : t(m.notDeclared);
}

type Row = [string, React.ReactNode];
const mono = (v: string | null | undefined) => <span className="font-mono text-xs break-all">{v ?? '—'}</span>;
const sha = (v: string | null | undefined) => <span className="font-mono text-xs" title={v ?? undefined}>{shortSha(v)}</span>;

function LockBanner({ state }: { state: EvaluatorLockState }) {
  const { t, lang } = useT();
  const { locked_at, current, in_force } = state;
  if (in_force && current) {
    const env = Object.entries(current.environment ?? {});
    const rows: Row[] = [
      [t(b.provider), current.provider ?? '—'],
      [t(b.modelVersion), mono(current.model_version)],
      [t(b.manifestSha), sha(current.manifest_sha256)],
      [t(b.evaluatorSha), sha(current.evaluator_sha256)],
      [t(b.weightsSha), sha(current.weights_sha256)],
      [t(b.engine), current.inference_engine ?? '—'],
      ...(current.quantization ? [[t(b.quantization), current.quantization] as Row] : []),
      [t(b.evaluatorPrompt), mono(current.evaluator_prompt_version)],
      [t(b.rubric), mono(current.rubric_version)],
      [t(b.systemPrompt), mono(current.system_prompt_version)],
      [t(b.decoding), <span key="d" className="font-mono text-xs break-words">{decodingText(t, current.decoding)}</span>],
      [t(b.environment), env.length
        ? <ul key="env" className="space-y-0.5 font-mono text-xs break-all">{env.map(([k, v]) => <li key={k}>{k} = {v}</li>)}</ul>
        : t(m.notDeclared)],
      // The operator's own note: stored content, shown as written.
      ...(current.note ? [[t(m.note), <span key="n" className="block whitespace-pre-wrap break-words" {...contentProps(current.note, lang)}>{current.note}</span>] as Row] : []),
    ];
    return (
      <section aria-labelledby="lock-banner-h" className="rounded-lg border border-ok/40 p-4">
        <h2 id="lock-banner-h" className="flex items-center gap-2 font-sans text-base font-medium text-ok">
          <Lock className="size-4 shrink-0" aria-hidden="true" />
          {t(b.lockedSince, { date: fmtDate(current.locked_at, lang) })}
        </h2>
        <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-1 text-sm @min-[640px]:grid-cols-[max-content_minmax(0,1fr)]">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="min-w-0 pb-1 text-foreground @min-[640px]:pb-0">{v}</dd>
            </div>
          ))}
        </dl>
        {!current.evaluator_sha256 && (
          <p className="mt-3 flex gap-2 text-sm text-warn">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{t(b.notBound)}</span>
          </p>
        )}
        <p className="mt-3 text-sm text-muted-foreground">{t(b.changeAfter)}</p>
      </section>
    );
  }
  if (locked_at) {
    // The flag is set and no record carries its timestamp: the retired quick-lock switch, or a hand edit.
    return (
      <section role="status" className="rounded-lg border-l-4 border-l-chart-warn bg-muted px-4 py-3">
        <p className="flex gap-2 text-sm font-medium text-foreground">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden="true" />
          <span>{t(b.noRecordTitle)}</span>
        </p>
        <p className="mt-1 text-sm text-foreground">{t(b.noRecordBody, { date: fmtDate(locked_at, lang) })}</p>
        {current && (
          <p className="mt-1 text-sm text-foreground">{t(b.latestNotInForce, { date: fmtDate(current.locked_at, lang) })}</p>
        )}
      </section>
    );
  }
  return (
    <p role="status" className="flex gap-2 text-sm text-muted-foreground">
      <HelpCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>
        {current
          ? t(b.unlockedWithRecord, { date: fmtDate(current.locked_at, lang) })
          : t(b.unlocked)}
      </span>
    </p>
  );
}

// ---- the candidate, the serving evaluator and the gate ---------------------------------------------

const GATE_LABEL: Record<string, Msg> = { pass: p.gatePass, fail: p.gateFail, insufficient: p.gateInsufficient };
// A gate state this screen does not know is shown by its name.
const gateLabel = (t: T, state: string) => (GATE_LABEL[state] ? t(GATE_LABEL[state]) : state);

function CandidatePanel({ state }: { state: EvaluatorLockState }) {
  const { lang, t } = useT();
  const c = state.candidate;
  const gate = state.gate;
  const serving = state.serving_provider;
  const groups = gate?.groups ?? [];
  const tone = gate?.state === 'pass' ? 'ok' : gate?.state === 'fail' ? 'fail' : 'open';
  return (
    <section aria-labelledby="lock-candidate-h" className="space-y-3 rounded-lg border border-border p-4">
      <h2 id="lock-candidate-h" className="font-sans text-base font-medium text-foreground">{t(p.candidateHeading)}</h2>
      <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-sm @min-[640px]:grid-cols-[max-content_minmax(0,1fr)]">
        <dt className="text-muted-foreground">{t(p.candidate)}</dt>
        <dd className="min-w-0 pb-1 font-mono text-xs break-all text-foreground @min-[640px]:pb-0">
          {c ? `${c.provider ?? '—'} · ${c.model_version ?? '—'}` : t(p.noneYet)}
        </dd>
        {c && (
          <>
            <dt className="text-muted-foreground">{t(p.promptVersion)}</dt>
            <dd className="min-w-0 pb-1 font-mono text-xs break-all text-foreground @min-[640px]:pb-0">{c.prompt_version ?? '—'}</dd>
            <dt className="text-muted-foreground">{t(p.rubric)}</dt>
            <dd className="min-w-0 pb-1 font-mono text-xs break-all text-foreground @min-[640px]:pb-0">{fmtValue(c.rubric_versions, lang)}</dd>
          </>
        )}
        <dt className="text-muted-foreground">{t(p.servingEvaluate)}</dt>
        <dd className="flex min-w-0 flex-wrap items-center gap-x-2 text-foreground">
          <span className="font-mono text-xs">{serving ?? '—'}</span>
          {c?.provider && (c.provider === serving
            ? <span className="inline-flex items-center gap-1 text-xs text-ok"><CheckCircle2 className="size-4" aria-hidden="true" />{t(p.sameAsCandidate)}</span>
            : <span className="inline-flex items-center gap-1 text-xs text-danger"><XCircle className="size-4" aria-hidden="true" />{t(p.notCandidate)}</span>)}
        </dd>
      </dl>

      {gate && (
        <div data-gate={gate.state} className={`rounded-lg border p-3 ${tone === 'ok' ? 'border-ok/40' : tone === 'fail' ? 'border-danger/40' : 'border-field'}`}>
          <p className={`flex items-center gap-2 text-sm font-medium ${tone === 'ok' ? 'text-ok' : tone === 'fail' ? 'text-danger' : 'text-foreground'}`}>
            {tone === 'ok' ? <ShieldCheck className="size-4 shrink-0" aria-hidden="true" /> : <HelpCircle className="size-4 shrink-0" aria-hidden="true" />}
            {gateLabel(t, gate.state)} (≥ {gate.threshold})
          </p>
          <p className="mt-1 text-sm text-muted-foreground">{t(verdictWhy(gate.why).msg, verdictWhy(gate.why).vars)}</p>
          <p className="mt-1 text-sm tabular-nums text-muted-foreground">
            ICC {fmtNum(gate.icc)} · 95% CI [{fmtNum(gate.lower)}, {fmtNum(gate.upper)}] · n = {gate.n}
          </p>
          {groups.length > 0 && (
            <details className="mt-2 text-sm">
              <summary className="cursor-pointer text-foreground">{t(p.groups, { n: groups.length })}</summary>
              <p className="mt-1 text-sm text-muted-foreground">{t(p.groupsNote)}</p>
              <ul className="mt-1 space-y-1">
                {groups.map((g) => (
                  <li key={`${g.provider}|${g.model_version}|${g.prompt_version}`} className="font-mono text-xs break-all text-foreground">
                    {g.provider ?? '—'} · {g.model_version ?? '—'} · {g.prompt_version ?? '—'} · {t(p.rows, { n: g.rows })}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </section>
  );
}

function ManifestPanel({ state, drift }: { state: EvaluatorLockState; drift: DriftView }) {
  const { t } = useT();
  const mf = state.manifest as Extract<NonNullable<EvaluatorLockState['manifest']>, { ok: true }>;
  const exp = mf.expected_for_candidate;
  return (
    <section aria-labelledby="lock-manifest-h" className="space-y-2 rounded-lg border border-border p-4 text-sm">
      <h2 id="lock-manifest-h" className="font-sans text-base font-medium text-foreground">{t(p.manifestHeading)}</h2>
      <dl className="grid grid-cols-1 gap-x-4 gap-y-1 @min-[640px]:grid-cols-[max-content_minmax(0,1fr)]">
        <dt className="text-muted-foreground">sha256</dt>
        <dd className="min-w-0 pb-1 text-foreground @min-[640px]:pb-0">{sha(mf.sha256)}</dd>
        <dt className="text-muted-foreground">{t(p.file)}</dt>
        <dd className="flex min-w-0 flex-wrap items-center gap-x-2 pb-1 text-foreground @min-[640px]:pb-0">
          <span className="font-mono text-xs">{mf.file}</span>
          <span className="inline-flex items-center gap-1 text-xs text-ok"><CheckCircle2 className="size-4" aria-hidden="true" />{t(p.matchesCode)}</span>
        </dd>
        {exp && (
          <>
            <dt className="text-muted-foreground">{t(p.wouldFreeze)}</dt>
            <dd className="min-w-0 pb-1 text-foreground @min-[640px]:pb-0"><span className="font-mono text-xs">evaluator </span>{sha(exp.evaluator_sha256)}</dd>
            <dt className="text-muted-foreground">{t(p.expectsModel)}</dt>
            <dd className="min-w-0 pb-1 text-foreground @min-[640px]:pb-0">{mono(exp.model_version)}</dd>
          </>
        )}
      </dl>
      {/* Live drift, by kind. Only the deployment-target kind is "expected"; evaluator-scope keys (and
          unclassified ones) are a warning of their own before the form. */}
      {!drift.classified && drift.all.length > 0 && (
        <p className="flex gap-1.5 text-warn">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{t(DRIFT_COPY.unclassifiedCount, { n: drift.all.length })}</span>
        </p>
      )}
      {drift.classified && drift.evaluator.length > 0 && (
        <p className="flex gap-1.5 text-warn">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{t(DRIFT_COPY.evaluatorCount, { n: drift.evaluator.length })}</span>
        </p>
      )}
      {drift.classified && drift.expected.length > 0 && (
        <div className="space-y-1">
          <p className="text-muted-foreground">{t(DRIFT_COPY.expectedCount, { n: drift.expected.length })}:</p>
          <DriftKeyList keys={drift.expected} label={t(DRIFT_COPY.expectedList)} />
          <p className="text-muted-foreground">{t(DRIFT_COPY.expected)}</p>
        </div>
      )}
      {drift.classified && drift.other.length > 0 && (
        <div className="space-y-1">
          <p className="text-muted-foreground">{t(DRIFT_COPY.otherCount, { n: drift.other.length })}:</p>
          <DriftKeyList keys={drift.other} label={t(DRIFT_COPY.otherList)} />
          <p className="text-muted-foreground">{t(DRIFT_COPY.other)}</p>
        </div>
      )}
    </section>
  );
}

// Evaluator-scope live drift with no blocker carrying it, before the form and never as "expected". The
// backend refuses a lock on it (the evaluator_live_drift blocker, and POST's 409) only for an evaluator
// candidate; with no candidate, or a tutor one, the drift is still real and is shown here. When the
// blocker is listed it names the same keys, and this box is not rendered.
function EvaluatorDrift({ keys, provider }: { keys: string[]; provider?: string }) {
  const { t } = useT();
  return (
    <section aria-labelledby="lock-drift-h" className="space-y-2 rounded-lg border border-warn/50 p-4">
      <h2 id="lock-drift-h" className="flex gap-2 font-sans text-base font-medium text-warn">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>{t(DRIFT_COPY.evaluatorTitle)}</span>
      </h2>
      {provider && <p className="text-xs text-muted-foreground">{t(c.evaluator)}: <span className="font-mono text-foreground">{provider}</span></p>}
      <DriftKeyList keys={keys} label={t(DRIFT_COPY.evaluatorList)} />
      <p className="text-sm text-foreground">{t(DRIFT_COPY.evaluatorBody)}</p>
      <p className="text-sm text-foreground">{t(DRIFT_COPY.resolveFirst)}</p>
    </section>
  );
}

// The backend sent no evaluator-scope list, so no key is known to be harmless: all of them, as they are,
// under a warning. Never "expected".
function UnclassifiedDrift({ keys }: { keys: string[] }) {
  const { t } = useT();
  return (
    <section aria-labelledby="lock-drift-h" className="space-y-2 rounded-lg border border-warn/50 p-4">
      <h2 id="lock-drift-h" className="flex gap-2 font-sans text-base font-medium text-warn">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>{t(DRIFT_COPY.unclassifiedTitle)}</span>
      </h2>
      <DriftKeyList keys={keys} label={t(DRIFT_COPY.unclassifiedList)} />
      <p className="text-sm text-foreground">{t(DRIFT_COPY.unclassifiedBody)}</p>
    </section>
  );
}

// ---- why the form is closed ------------------------------------------------------------------------

function Blockers({ state }: { state: EvaluatorLockState }) {
  const { t } = useT();
  return (
    <section aria-labelledby="lock-blockers-h" className="space-y-3">
      <h2 id="lock-blockers-h" className="font-sans text-base font-medium text-foreground">
        {t(p.blockersHeading, { n: state.blockers.length })}
      </h2>
      <ul className="space-y-3">
        {state.blockers.map((blocker) => {
          const copy = blockerCopy(blocker);
          return (
            <li key={blocker} data-blocker={blocker} className="min-w-0 rounded-lg border border-danger/40 p-3">
              <p className="flex gap-2 text-sm font-medium text-foreground">
                <XCircle className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden="true" />
                <span>{copy ? t(copy) : <>{t(p.unknownBlocker)} <span className="font-mono">{blocker}</span></>}</span>
              </p>
              <div className="mt-2 space-y-2 text-sm text-muted-foreground">
                <BlockerDetail blocker={blocker} state={state} />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// A blocker's or a refusal's backend detail: a sentence, or a list of keys (evaluator_live_drift).
// Anything else is not guessed at.
function Detail({ detail, label = p.items }: { detail: string | readonly string[] | undefined; label?: Msg }) {
  const { t } = useT();
  if (typeof detail === 'string') return detail ? <p className="break-words">{detail}</p> : null;
  if (Array.isArray(detail) && detail.length) return <DriftKeyList keys={detail} label={t(label)} />;
  return null;
}

function BlockerDetail({ blocker, state }: { blocker: string; state: EvaluatorLockState }) {
  const { t } = useT();
  const detail = state.blocker_detail?.[blocker];
  const g = state.gate;
  const mf = state.manifest && !state.manifest.ok ? state.manifest : null;
  switch (blocker) {
    case 'gate_not_passed':
      return g ? <p>{gateLabel(t, g.state)}: {t(verdictWhy(g.why).msg, verdictWhy(g.why).vars)} (ICC {fmtNum(g.icc)}, 95% CI [{fmtNum(g.lower)}, {fmtNum(g.upper)}], n = {g.n})</p> : null;
    case 'candidate_not_evaluator':
      return (
        <p>
          {t(p.candidateProvider)}: <span className="font-mono text-foreground">{state.candidate?.provider ?? '—'}</span>.
          {' '}{t(p.tutorNever)}
        </p>
      );
    case 'candidate_not_serving':
      return (
        <>
          <p>
            {t(p.candidate)} <span className="font-mono text-foreground">{state.candidate?.provider ?? '—'}</span>
            {' '}· {t(p.serving)} <span className="font-mono text-foreground">{state.serving_provider ?? '—'}</span>.
            {' '}{t(p.switchFirst)}
          </p>
          <p>
            <Link href="/admin/settings#ai-provider" className="text-link underline underline-offset-2">{t(p.openSwitch)}</Link>
          </p>
        </>
      );
    case 'manifest_unavailable':
      return mf ? (
        <>
          {mf.error && <p className="break-words">{mf.error}</p>}
          <p className="font-mono text-xs break-all">reason: {mf.reason ?? '—'} · file: {mf.file ?? '—'}</p>
        </>
      ) : null;
    case 'manifest_mismatch':
      return state.manifest_diff?.length ? <DiffTable rows={state.manifest_diff} /> : null;
    case 'migration_required':
      return state.migrations_pending?.length ? (
        <>
          <p>{t(p.applyInOrder)}</p>
          <ol className="list-decimal space-y-0.5 pl-5">
            {state.migrations_pending.map((f) => <li key={f} className="font-mono text-xs break-all text-foreground">{f}</li>)}
          </ol>
        </>
      ) : null;
    case 'evaluator_live_drift': {
      // The blocker's own key list when it sends one; else the manifest's evaluator-scope keys.
      const fallback = state.manifest?.ok ? state.manifest.evaluator_drift_keys : undefined;
      return (
        <>
          <Detail detail={detail ?? fallback} label={DRIFT_COPY.evaluatorList} />
          <p>{t(DRIFT_COPY.evaluatorBody)}</p>
        </>
      );
    }
    default:
      return <Detail detail={detail} />;
  }
}

const SOURCE_LABEL: Record<string, Msg> = { candidate: p.sourceCandidate, declaration: p.sourceDeclaration };

// A table where there is room for four columns; below 640px of container width, one card per row. Four
// columns at 320px broke every field name into four-letter fragments.
function DiffTable({ rows }: { rows: ManifestDiffRow[] }) {
  const { lang, t } = useT();
  const label = t(p.diffLabel);
  // A source this screen does not know is shown by its key.
  const source = (s: string) => (SOURCE_LABEL[s] ? t(SOURCE_LABEL[s]) : s);
  return (
    <>
      <Table label={label} containerClassName="hidden @min-[640px]:block" className="text-xs">
        <TableHeader>
          <TableRow>
            <TableHead>{t(p.diffField)}</TableHead>
            <TableHead>{t(p.diffValue)}</TableHead>
            <TableHead>{t(p.diffExpected)}</TableHead>
            <TableHead>{t(p.diffSource)}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={`${r.field}|${r.source}`} className="align-top">
              <TableCell className="font-mono break-all text-foreground">{r.field}</TableCell>
              <TableCell className="font-mono break-all text-foreground">{fmtValue(r.value, lang)}</TableCell>
              <TableCell className="text-foreground">
                <span className="block font-mono break-all">{fmtValue(r.expected, lang)}</span>
                <span className="mt-0.5 block font-mono break-all text-muted-foreground">{r.manifest_path}</span>
              </TableCell>
              <TableCell className="text-foreground">{source(r.source)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <ul aria-label={label} data-diff-cards className="space-y-2 @min-[640px]:hidden">
        {rows.map((r) => (
          <li key={`${r.field}|${r.source}`} className="rounded-md border border-border p-2 text-xs">
            <p className="text-foreground">
              <span className="font-mono font-medium break-all">{r.field}</span>
              <span className="text-muted-foreground"> · {source(r.source)}</span>
            </p>
            <dl className="mt-1 space-y-0.5">
              <dt className="text-muted-foreground">{t(p.diffValue)}</dt>
              <dd className="font-mono break-all text-foreground">{fmtValue(r.value, lang)}</dd>
              <dt className="text-muted-foreground">{t(p.diffExpected)}</dt>
              <dd className="font-mono break-all text-foreground">{fmtValue(r.expected, lang)}</dd>
              <dd className="font-mono break-all text-muted-foreground">{r.manifest_path}</dd>
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}

// ---- the result of a submit ------------------------------------------------------------------------

function SubmitSuccess({ res }: { res: EvaluatorLockPostResult }) {
  const { t, lang } = useT();
  return (
    <StateMessage kind="notice" title={t(res_.lockedAt, { date: fmtDate(res.locked_at, lang) })}>
      <p className="font-mono text-xs">manifest {shortSha(res.manifest_sha256)} · evaluator {shortSha(res.evaluator_sha256)}</p>
    </StateMessage>
  );
}

// Nothing readable came back. Amber, not red, and never "try again": the lock may already be written.
// What came back, named — not apiFetch's own envelope text, which ends "please try again".
function unknownCause(t: T, res: EvaluatorLockPostResult): string {
  if (res.code === TIMEOUT_CODE) return t(res_.causeTimeout);
  if (res.unreadableBody) return res.httpStatus ? t(res_.causeNotJsonHttp, { status: res.httpStatus }) : t(res_.causeNotJson);
  if (res.httpStatus) return t(res_.causeNoCode, { status: res.httpStatus });
  if (res.error) return t(res_.causeNetwork);
  return t(res_.causeUnconfirmed);
}

function SubmitUnknown({ res, phase, lockedAt }: { res: EvaluatorLockPostResult; phase: UnknownPhase; lockedAt?: string | null }) {
  const { t, lang } = useT();
  const why = unknownCause(t, res);
  return (
    <StateMessage kind="notice" role="alert" title={t(OUTCOME_UNKNOWN)}>
      <p className="break-words">{t(res_.unknownBody)}</p>
      <p className="mt-1 text-xs break-words">{why}</p>
      {phase === 'checking' && <p className="mt-2">{t(res_.checking)}</p>}
      {phase === 'new_lock' && (
        <>
          <p className="mt-2 font-medium">{t(res_.newLock, { date: fmtDate(lockedAt, lang) })}</p>
          <p className="mt-1">{t(res_.formCleared)}</p>
        </>
      )}
      {phase === 'no_change' && <p className="mt-2">{t(res_.noChange)}</p>}
      {phase === 'unreadable' && <p className="mt-2">{t(res_.unreadable)}</p>}
    </StateMessage>
  );
}

function SubmitError({ res }: { res: EvaluatorLockPostResult | undefined }) {
  const { t } = useT();
  if (!res) {
    return (
      <StateMessage kind="error" title={t(res_.sessionTitle)}>
        <p>{t(res_.sessionBody)}</p>
      </StateMessage>
    );
  }
  const title = t((res.code && POST_ERROR_TITLE[res.code]) || POST_ERROR_FALLBACK);
  const fieldErrors = Object.entries(res.details?.fieldErrors ?? {}).filter(([, v]) => v?.length);
  const formErrors = res.details?.formErrors ?? [];
  return (
    <StateMessage kind="error" title={title}>
      <p className="break-words">{formatApiError(res.error, t(res_.noReason))}</p>
      {fieldErrors.length > 0 && (
        <ul className="mt-2 list-disc space-y-0.5 pl-5">
          {fieldErrors.map(([k, v]) => <li key={k}><span className="font-mono">{k}</span>: {v!.join(' ')}</li>)}
        </ul>
      )}
      {formErrors.length > 0 && <p className="mt-2">{formErrors.join(' ')}</p>}
      {res.code === 'manifest_mismatch' && res.diff?.length ? <div className="mt-3 rounded-lg bg-background p-2 text-foreground"><DiffTable rows={res.diff} /></div> : null}
      {res.code === 'migration_required' && res.migrations?.length ? (
        <ol className="mt-2 list-decimal space-y-0.5 pl-5">{res.migrations.map((f) => <li key={f} className="font-mono text-xs break-all">{f}</li>)}</ol>
      ) : null}
      {res.code === 'manifest_unavailable' && res.reason ? <p className="mt-2 font-mono text-xs">reason: {res.reason}</p> : null}
      {/* The evaluator-scope keys whose live value differs from the manifest, listed as the GET blocker
          lists them. The server's `error` above names them inline; the list reads one key per chip. */}
      {res.code === 'evaluator_live_drift' && res.keys?.length ? (
        <div className="mt-3 space-y-1.5">
          {res.provider && <p className="text-xs">{t(c.evaluator)}: <span className="font-mono">{res.provider}</span></p>}
          <Detail detail={res.keys} label={DRIFT_COPY.evaluatorList} />
        </div>
      ) : null}
      {res.code === 'rollback_incomplete' && res.inconsistent?.length ? (
        <ul className="mt-2 list-disc space-y-1 pl-5">
          {res.inconsistent.map((x) => <li key={`${x.step}|${x.left}`}><span className="font-mono">{x.step}</span>: {x.left}</li>)}
        </ul>
      ) : null}
      {res.code === 'lock_record_unconfirmed' && res.locked_at ? <p className="mt-2 font-mono text-xs">locked_at = {res.locked_at}</p> : null}
      {res.detail ? <p className="mt-2 break-words">{res.detail}</p> : null}
      {res.code === 'confirmation_required' && (
        <p className="mt-2 flex gap-2">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{t(res_.typePhrase)}</span>
        </p>
      )}
    </StateMessage>
  );
}

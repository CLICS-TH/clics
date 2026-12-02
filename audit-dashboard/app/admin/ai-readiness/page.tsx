'use client';
// AI readiness — what each provider can actually do right now, beside the switch that points traffic
// at it.
//
// These numbers already existed on RIMPL's deep health route, and that is exactly why they were
// useless: nobody curls a JSON endpoint before flipping a switch. The failure that motivated this
// screen was measured on the real box — an inference server left on a 4,096-token context accepts
// the switch happily and then fails EVERY evaluation, because a creditable transcript runs past
// 10,000 tokens. The switch endpoint now refuses that outright; this is where you see it coming.
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { PageIntro } from '@/components/PageIntro';
import { Button } from '@/components/ui/button';
import type { ReadinessManifest, ReadinessModelLock } from '@/lib/types';
import { DRIFT_COPY, LOCK_NOTE, LOCK_REASON, classifyDrift, fmtDate } from '@/lib/evaluator-lock';
import { DriftKeyList } from '@/components/DriftKeyList';
import { ai } from '@/lib/i18n/messages/ai';
import { useT, type T } from '@/lib/i18n/use-t';
import type { Msg } from '@/lib/i18n/types';
import { readinessDetail } from '@/lib/server-text';
import { AlertTriangle, CheckCircle2, XCircle, HelpCircle, RefreshCw } from 'lucide-react';

// `warning` rides on a `warn` check, `error` on a `down` one (rimpl services/ai.js readiness()).
interface Check { status: string; model?: string | null; context_length?: number | string | null; min_context?: number | null; error?: string | null; warning?: string | null }
// Measured by embedding a probe string, because no endpoint reports a vector width. `dimension` is
// null when the probe could not run — which is a distinct answer from a mismatch, and is rendered
// as one.
interface Embedding {
  provider: string;
  model: string | null;
  fit: boolean;
  dimension: number | null;
  required: number | null;
  reason: string | null;
}
interface Readiness {
  reachable: boolean;
  error?: string;
  // Set by this page when the request itself failed: its own wording, kept as a dictionary entry so it follows
  // a language switch while it is on screen.
  failed?: Msg;
  checks: Record<string, Check>;
  models: Record<string, { provider: string; model: string | null }> | null;
  routing: { source?: string; evaluator_locked_at?: string | null } | null;
  embedding: Embedding | null;
  // rimpl's public manifest block and the backend's verdict on the lock (services/model-lock.js
  // modelLockCheck). Absent from a backend that predates the Model Lock binding.
  manifest?: ReadinessManifest | null;
  model_lock?: ReadinessModelLock | null;
}

const m = ai.readiness;
const shared = ai.confirm;

const short = (s: string | null | undefined) => (s ? `${s.slice(0, 12)}…` : null);


// The same verdict rimpl's /health/deep reaches (routes/health.js): `up` and `warn` both SERVE — a
// warning is a finding about the configuration, e.g. r3_distinct_models (tutor and evaluator are one
// model artifact, CCME R3) — and every other value is not. That includes a status this screen
// predates, and none at all: the endpoint already counted those as not serving and answered 503, so
// the screen says Down too rather than inventing a fourth meaning. Before `warn` existed here, a
// serving box with one config finding read as red "Down" — the opposite of what it was.
type Status = 'up' | 'warn' | 'down';
function statusOf(c: Check): Status {
  return c.status === 'up' || c.status === 'warn' ? c.status : 'down';
}

// Not colour alone: each state has its own icon and its own words.
const STATUS_VIEW: Record<Status, { tone: string; Icon: typeof CheckCircle2; label: Msg }> = {
  up: { tone: 'text-ok', Icon: CheckCircle2, label: m.up },
  warn: { tone: 'text-warn', Icon: AlertTriangle, label: m.warn },
  down: { tone: 'text-danger', Icon: XCircle, label: m.down },
};

// 'unknown' is its own state, never folded into either of the other two. A context we could not read
// is not a context we read and approved — that distinction is the whole point of the screen.
// 'none' is a warning that names no context at all: r3_distinct_models is a comparison, not a model,
// so "unknown" would claim there was a window to read, and red would claim it failed.
function contextState(c: Check, status: Status): 'ok' | 'bad' | 'unknown' | 'none' {
  if (status === 'down') return 'bad';
  if (typeof c.context_length === 'number') return 'ok';
  if (status === 'warn' && c.context_length == null) return 'none';
  return 'unknown';
}

// What the server sent: a check's warning or error, the embedding probe's reason. Every sentence rimpl or the
// backend words is drawn from the dictionary (lib/server-text.ts). An exception's own text is shown as sent, in
// its own element behind the dictionary's label for it. It is interface text, not stored content: it never
// carries the content marker, so the language scans read it.
function ServerDetail({ text, className }: { text: string | null | undefined; className: string }) {
  const { t, lang } = useT();
  const lines = readinessDetail(text, lang);
  if (!lines) return null;
  return (
    <>
      {lines.map((line, i) => (
        <p key={i} className={className}>
          {t(line.msg, line.vars)}
          {line.detail !== undefined && <> <span data-server-detail className="font-mono break-words">{line.detail}</span></>}
        </p>
      ))}
    </>
  );
}

export default function AiReadinessPage() {
  const { t } = useT();
  const [data, setData] = useState<Readiness | null>(null);
  const [busy, setBusy] = useState(true);

  // `load` sets no state synchronously — every setState here lands in a promise callback. That keeps
  // the effect below clean under the react-hooks/set-state-in-effect gate; the button's own handler
  // is where the pending state is raised.
  const load = useCallback(() => (
    apiFetch<Readiness>('/admin/ai-readiness')
      .then(setData)
      .catch(() => setData({ reachable: false, failed: m.probeFailed, checks: {}, models: null, routing: null, embedding: null }))
      .finally(() => setBusy(false))
  ), []);
  useEffect(() => { load(); }, [load]);
  const refresh = () => { setBusy(true); load(); };

  // A null or non-object entry renders as a check with no status (Down, "no status reported") rather
  // than throwing on `.status` and blanking the whole table — the rows beside it are still the answer.
  const entries = Object.entries(data?.checks ?? {}).map(([name, c]): [string, Check] =>
    [name, c && typeof c === 'object' ? c : { status: '' }]);

  return (
    <div className="mx-auto max-w-3xl p-6 space-y-6">
      <PageIntro
        eyebrow={t(m.eyebrow)}
        title={t(m.title)}
        subtitle={t(m.subtitle)}
      />

      <div className="flex justify-end">
        <Button onClick={refresh} disabled={busy}>
          <RefreshCw className="size-4" aria-hidden="true" />
          {t(busy ? m.checking : m.recheck)}
        </Button>
      </div>

      {data && !data.reachable && (
        <div className="rounded-lg border border-danger/40 bg-card p-4">
          <p className="text-danger font-medium">{t(m.unreachableTitle)}</p>
          {data.failed
            ? <p className="mt-1 text-sm text-muted-foreground">{t(data.failed)}</p>
            : <ServerDetail text={data.error} className="mt-1 text-sm text-muted-foreground" />}
          <p className="mt-2 text-sm text-muted-foreground">{t(m.unreachableBody)}</p>
        </div>
      )}

      {entries.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left">
                <th className="py-2 pr-4 font-medium">{t(m.colProvider)}</th>
                <th className="py-2 pr-4 font-medium">{t(m.colStatus)}</th>
                <th className="py-2 pr-4 font-medium">{t(m.colModel)}</th>
                <th className="py-2 font-medium">{t(m.colContext)}</th>
              </tr>
            </thead>
            <tbody>
              {entries.map(([name, c]) => {
                const status = statusOf(c);
                const state = contextState(c, status);
                const view = STATUS_VIEW[status];
                // Down for a reason the screen cannot name: say what arrived, so "Down" is not
                // mistaken for a dependency that answered `down`.
                const unrecognised = status === 'down' && c.status !== 'down';
                const raw = typeof c.status === 'string' ? c.status : '';
                return (
                  <tr key={name} className="border-b border-border/50 align-top">
                    <td className="py-3 pr-4 font-medium">{name}</td>
                    <td className="py-3 pr-4">
                      <span className={`inline-flex items-center gap-1.5 ${view.tone}`}>
                        <view.Icon className="size-4 shrink-0" aria-hidden="true" />
                        {t(view.label)}
                      </span>
                      {status === 'warn' && <ServerDetail text={c.warning} className="mt-1 max-w-xs text-xs text-muted-foreground break-words" />}
                      {unrecognised && (
                        <p className="mt-1 max-w-xs text-xs text-muted-foreground break-words">
                          {raw
                            ? <>{t(m.unrecognised)} <span className="font-mono">{raw}</span></>
                            : t(m.noStatus)}
                        </p>
                      )}
                      <ServerDetail text={c.error} className="mt-1 max-w-xs text-xs text-muted-foreground" />
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs">{c.model ?? '—'}</td>
                    <td className="py-3 tabular-nums">
                      {state === 'ok' && (
                        <>
                          <span className="text-ok">{Number(c.context_length).toLocaleString()}</span>
                          {/* The floor the switch refuses against. Without it the number above is
                              only readable by someone who already knows what it has to beat. */}
                          {typeof c.min_context === 'number' && (
                            <span className="ml-1 text-xs text-muted-foreground">
                              {t(m.needs, { n: c.min_context.toLocaleString() })}
                            </span>
                          )}
                        </>
                      )}
                      {state === 'unknown' && (
                        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                          <HelpCircle className="size-4" aria-hidden="true" />
                          {t(shared.unknown)}
                        </span>
                      )}
                      {state === 'bad' && <span className="text-danger">—</span>}
                      {state === 'none' && <span className="text-muted-foreground">—</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {data?.embedding && (
        <section className="space-y-2">
          <h2 className="font-sans text-base font-medium">{t(m.embeddingHeading)}</h2>
          <div className="rounded-lg border border-border bg-card p-4 text-sm">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-medium">{data.embedding.provider}</span>
              <span className="font-mono text-xs text-muted-foreground">{data.embedding.model ?? '—'}</span>
              {data.embedding.dimension == null ? (
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <HelpCircle className="size-4" aria-hidden="true" />
                  {t(m.notMeasurable)}
                </span>
              ) : (
                <span className={`inline-flex items-center gap-1.5 tabular-nums ${data.embedding.fit ? 'text-ok' : 'text-danger'}`}>
                  {data.embedding.fit
                    ? <CheckCircle2 className="size-4" aria-hidden="true" />
                    : <XCircle className="size-4" aria-hidden="true" />}
                  {data.embedding.dimension.toLocaleString()}
                  {data.embedding.required != null && (
                    <span className="text-muted-foreground">{t(m.corpus, { n: data.embedding.required.toLocaleString() })}</span>
                  )}
                </span>
              )}
            </div>
            <ServerDetail text={data.embedding.reason} className="mt-2 text-sm text-muted-foreground" />
            <p className="mt-2 text-sm text-muted-foreground">{t(m.embeddingNote)}</p>
          </div>
        </section>
      )}

      {data?.models && (
        <section className="space-y-2">
          <h2 className="font-sans text-base font-medium">{t(m.purposesHeading)}</h2>
          <ul className="space-y-1 text-sm text-muted-foreground">
            {Object.entries(data.models).map(([purpose, m]) => (
              <li key={purpose} className="flex flex-wrap gap-x-2">
                <span className="font-medium text-foreground">{purpose}</span>
                <span>{m.provider}</span>
                <span className="font-mono text-xs">{m.model ?? '—'}</span>
              </li>
            ))}
          </ul>
          {data.routing?.evaluator_locked_at && (
            <p className="text-sm text-muted-foreground">{t(m.evaluatorLockedAt, { date: data.routing.evaluator_locked_at })}</p>
          )}
        </section>
      )}

      {data?.manifest && <ManifestBlock m={data.manifest} />}
      {data?.model_lock && <ModelLockBlock l={data.model_lock} />}
    </div>
  );
}

// The KEYS of the drift only. rimpl already hashes free-text live values on this public block, but the
// values are still not this screen's business: which settings differ is the finding. Which keys are the
// evaluator's is the backend's answer (manifest.evaluator_drift_keys); without it nothing is classified
// and nothing is called expected (lib/evaluator-lock.ts classifyDrift).
function ManifestBlock({ m: mf }: { m: ReadinessManifest }) {
  const { t } = useT();
  const keys = (mf.drift ?? []).map((d) => d?.key).filter((k): k is string => typeof k === 'string');
  const drift = classifyDrift(keys, mf.evaluator_drift_keys);
  const none = keys.length === 0 && (!drift.classified || drift.evaluator.length === 0);
  const sha = short(mf.sha256);
  return (
    <section className="space-y-2">
      <h2 className="font-sans text-base font-medium">{t(m.manifestHeading)}</h2>
      <div className="space-y-2 rounded-lg border border-border bg-card p-4 text-sm">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-mono text-xs" title={mf.sha256 ?? undefined}>
            {sha ?? <span className="text-danger">{t(m.shaNotVerified)}</span>}
          </span>
          <span className="text-muted-foreground">{t(m.file)} <span className="font-mono text-xs text-foreground">{mf.file ?? '—'}</span></span>
          {mf.code_match === true ? (
            <span className="inline-flex items-center gap-1.5 text-ok"><CheckCircle2 className="size-4" aria-hidden="true" />{t(m.matchesCode)}</span>
          ) : mf.code_match === false ? (
            <span className="inline-flex items-center gap-1.5 text-danger"><XCircle className="size-4" aria-hidden="true" />{t(m.differsFromCode)}</span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-muted-foreground"><HelpCircle className="size-4" aria-hidden="true" />{t(m.codeMatchUnknown)}</span>
          )}
        </div>
        {none && <p className="text-muted-foreground">{t(DRIFT_COPY.noDrift)}</p>}
        {!drift.classified && drift.all.length > 0 && (
          <div className="space-y-1.5">
            <p className="flex gap-1.5 text-warn">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{t(DRIFT_COPY.unclassifiedTitle)} ({drift.all.length})</span>
            </p>
            <DriftKeyList keys={drift.all} label={t(DRIFT_COPY.unclassifiedList)} />
            <p className="text-sm text-foreground">{t(DRIFT_COPY.unclassifiedBody)}</p>
          </div>
        )}
        {drift.classified && drift.evaluator.length > 0 && (
          <div className="space-y-1.5">
            <p className="flex gap-1.5 text-warn">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{t(DRIFT_COPY.evaluatorTitle)} ({drift.evaluator.length})</span>
            </p>
            {mf.evaluator_provider && (
              <p className="text-xs text-muted-foreground">{t(shared.evaluator)}: <span className="font-mono text-foreground">{mf.evaluator_provider}</span></p>
            )}
            <DriftKeyList keys={drift.evaluator} label={t(DRIFT_COPY.evaluatorList)} />
            <p className="text-sm text-foreground">{t(DRIFT_COPY.evaluatorBody)}</p>
          </div>
        )}
        {drift.classified && drift.expected.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-muted-foreground">{t(DRIFT_COPY.expectedCount, { n: drift.expected.length })}</p>
            <DriftKeyList keys={drift.expected} label={t(DRIFT_COPY.expectedList)} />
            <p className="text-sm text-muted-foreground">{t(DRIFT_COPY.expected)}</p>
          </div>
        )}
        {drift.classified && drift.other.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-muted-foreground">{t(DRIFT_COPY.otherCount, { n: drift.other.length })}</p>
            <DriftKeyList keys={drift.other} label={t(DRIFT_COPY.otherList)} />
            <p className="text-sm text-muted-foreground">{t(DRIFT_COPY.other)}</p>
          </div>
        )}
      </div>
    </section>
  );
}

// `match` compares the live evaluator DIGEST with the frozen one, and nothing else. With live drift the
// digest still matches while the running rimpl overrides an evaluator value, so a bare "match" beside
// Down would contradict the reason under it: the comparison is named for what it compared.
// No live digest means no comparison was made: modelLockCheck stops before reading the live manifest
// (lock_record_unmigrated, lock_record_unreadable, lock_not_bound_to_manifest, live_manifest_unknown)
// yet still sends `match: false`. So `match` is read only beside a live digest; otherwise it is "—".
function evaluatorMatch(t: T, l: ReadinessModelLock, drifted: boolean): string {
  const live = drifted ? t(m.matchDrifted) : '';
  if (typeof l.live_evaluator_sha256 !== 'string') return `${t(m.matchNone)}${live}`;
  if (l.match === true) return drifted ? `${t(m.matchDigest)}${live}` : t(m.matchYes);
  if (l.match === false) return `${t(m.matchNo)}${live}`;
  return `${t(m.matchNone)}${live}`;
}

function ModelLockBlock({ l }: { l: ReadinessModelLock }) {
  const { t, lang } = useT();
  const status: Status | 'unknown' = l.status === 'up' ? 'up' : l.status === 'unknown' ? 'unknown' : 'down';
  const view = status === 'unknown'
    ? { tone: 'text-muted-foreground', Icon: HelpCircle, label: shared.unknown }
    : STATUS_VIEW[status];
  // Keys only, as the backend sends them (services/model-lock.js modelLockCheck). The reason alone also
  // counts as drift, so a body that lost its list still never reads as a plain match.
  const driftKeys = (Array.isArray(l.drift_keys) ? l.drift_keys : []).filter((k): k is string => typeof k === 'string');
  const drifted = driftKeys.length > 0 || l.reason === 'evaluator_live_drift';
  return (
    <section className="space-y-2">
      <h2 className="font-sans text-base font-medium">{t(m.lockHeading)}</h2>
      <div className="space-y-1.5 rounded-lg border border-border bg-card p-4 text-sm">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className={`inline-flex items-center gap-1.5 ${view.tone}`}>
            <view.Icon className="size-4 shrink-0" aria-hidden="true" />
            {t(view.label)}
          </span>
          <span className="text-foreground">
            {l.locked === true
              ? t(m.lockedSince, { date: fmtDate(l.locked_at, lang) })
              : t(l.locked === false ? m.notLocked : m.lockUnreadable)}
          </span>
        </div>
        {l.locked === true && (
          <p className="font-mono text-xs break-words text-muted-foreground">
            {t(m.frozenLine, {
              provider: l.provider ?? '—', frozen: short(l.manifest_sha256) ?? '—', live: short(l.live_sha256) ?? '—',
              match: evaluatorMatch(t, l, drifted),
            })}
          </p>
        )}
        {l.reason && <p className="break-words text-foreground">{LOCK_REASON[l.reason] ? t(LOCK_REASON[l.reason]) : <span className="font-mono">{l.reason}</span>}</p>}
        {driftKeys.length > 0 && (
          <div className="space-y-1">
            <p className="text-sm text-muted-foreground">{t(DRIFT_COPY.rimplCount, { n: driftKeys.length })}</p>
            <DriftKeyList keys={driftKeys} label={t(DRIFT_COPY.evaluatorList)} />
          </div>
        )}
        {l.live_manifest && <p className="font-mono text-xs break-words text-muted-foreground">{t(m.liveManifest, { value: l.live_manifest })}</p>}
        {l.note && <p className="break-words text-muted-foreground">{LOCK_NOTE[l.note] ? t(LOCK_NOTE[l.note]) : <span className="font-mono">{l.note}</span>}</p>}
        <ServerDetail text={l.error} className="break-words text-muted-foreground" />
      </div>
    </section>
  );
}

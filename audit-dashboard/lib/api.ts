import { clearSession } from '@/lib/auth';
import { common } from '@/lib/i18n/messages/common';
import { langNow } from '@/lib/i18n/lang';
import { lt, remember, said } from '@/lib/i18n/text';
import type { Vars } from '@/lib/i18n/format';
import type { Msg } from '@/lib/i18n/types';
import { localizeServerMessage } from '@/lib/server-message';
import { stripBasePath } from '@/lib/base-path';
import { PORTAL } from '@/lib/portal';

// The backend sits on this origin under /api (vm1's nginx, or scripts/dev/one-origin.mjs locally).
const BASE = process.env.NEXT_PUBLIC_API_URL || '/api';

// Errors this client words itself, in the language on screen when the call fails. The envelope carries a plain
// string, so each is remembered (lib/i18n/text.ts): a page that still shows it after a language switch draws
// it with show(), which words it again.
const E = common.apiError;
const tNow = (msg: Msg, vars?: Vars) => said(lt(msg, vars));

// The backend's own error text, which may be one stacked "Thai / English" string: the half on screen now,
// remembered with the whole pair so show() can pick the other half later.
const serverMessage = (text: string) => remember(localizeServerMessage(text, langNow()), (lang) => localizeServerMessage(text, lang));

export function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('clics_token');
}

// Session expiry → the Portal's sign-in. Remember where we were FIRST, in sessionStorage (survives the
// Portal round-trip and the session wipe below), so the login gate can return the user to the exact page
// after they sign back in. Stored without the base path: the gate hands it to router.push, which adds it.
function redirectToLogin(): void {
  if (typeof window === 'undefined') return;
  try { sessionStorage.setItem('clics_reauth_next', stripBasePath(window.location.pathname) + window.location.search); } catch {}
  clearSession();
  window.location.href = PORTAL.login;
}

// Best-effort server-side revoke on Sign out. keepalive lets it finish after the page navigates
// away, and every failure is swallowed: a slow or broken backend must never keep the session.
export function revokeSession(token: string | null): void {
  if (!token) return;
  try {
    fetch(`${BASE}/auth/logout`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, keepalive: true })
      .catch(() => {});
  } catch {}
}

// `timeoutMs` is opt-in (most calls are short). When set, the request is aborted at that point and
// resolves with { error, code: 'timeout' } — still an envelope, never a rejection. An abort does NOT
// mean the server stopped: the backend may finish and store the work after the client gave up, so a
// caller must never re-send automatically on a timeout.
export const REQUEST_TIMEOUT_CODE = 'timeout';

export async function apiFetch<T>(path: string, options: RequestInit & { timeoutMs?: number } = {}): Promise<T> {
  const token = getToken();
  const { timeoutMs, ...init } = options;
  const ctrl = timeoutMs ? new AbortController() : null;
  let timedOut = false;
  const timer = ctrl ? setTimeout(() => { timedOut = true; ctrl.abort(); }, timeoutMs) : null;
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      ...init,
      ...(ctrl ? { signal: ctrl.signal } : {}),
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.headers ?? {}),
      },
    });
  } catch {
    if (timedOut) {
      return { error: tNow(E.timeout), code: REQUEST_TIMEOUT_CODE } as unknown as T;
    }
    // Never REJECT on a network failure — callers check `.error`, so an envelope keeps action buttons
    // (Approve/Reject/Create…) from stranding disabled. Mirrors apiFetchPaged's non-throwing contract.
    return { error: tNow(E.network) } as unknown as T;
  } finally {
    // Headers are in (or the call failed): the timeout guards a stalled upstream, not the body read.
    if (timer) clearTimeout(timer);
  }
  if (res.status === 401 && typeof window !== 'undefined') {
    redirectToLogin();
    return undefined as unknown as T; // stop here — the page is navigating away
  }
  // Resolve an {error} envelope instead of THROWING when the body isn't JSON (a Railway proxy 502/504
  // returns an HTML page). An unguarded res.json() reject left action buttons (e.g. invite Create)
  // stranded disabled forever; callers check `.error`, so an envelope re-enables them cleanly.
  const body = await res.json().catch(() => null);
  // An error response also carries its HTTP status as `httpStatus`, so a caller can tell "not yours"
  // (404/403) from "down for a moment" (503) without parsing message text. Additive and error-only:
  // a success body comes back untouched, and the name cannot collide with a body's own `status`.
  // `status >= 400`, not `res.ok`, so a minimal Response stand-in (tests) without `ok` reads as success.
  const httpStatus = res.status >= 400 ? res.status : undefined;
  // `unreadableBody` says the answer was not the backend's JSON (a proxy's HTML page, an empty body): a
  // caller that must know whether a WRITE happened cannot read anything from the status code alone.
  if (body == null) {
    return {
      error: tNow(E.noResponse),
      ...(httpStatus ? { httpStatus } : {}),
      unreadableBody: true,
    } as unknown as T;
  }
  if (httpStatus && typeof body === 'object' && !Array.isArray(body)) {
    return { ...body, ...(typeof body.error === 'string' ? { error: serverMessage(body.error) } : {}), httpStatus } as T;
  }
  return body as T;
}

// Authed file download: fetch a binary/text endpoint with the bearer token and trigger a browser
// "Save as". Used for the payout CSV + the multi-sheet XLSX export (both behind superadmin auth).
export async function apiDownload(path: string, filename: string): Promise<{ error?: string }> {
  const token = getToken();
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  } catch {
    return { error: tNow(E.network) };
  }
  if (res.status === 401 && typeof window !== 'undefined') { redirectToLogin(); return {}; }
  if (!res.ok) {
    // The backend's own {error} says why (the booth export's 503: the audit-log row could not be written).
    const reason = await res.json().then((b) => (typeof b?.error === 'string' ? b.error : ''), () => '');
    return { error: serverMessage(reason) || tNow(E.downloadFailed, { status: res.status }) };
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
  return {};
}

// The signed-in user's own profile photo (spec #564: `GET /auth/me/avatar`, 200 bytes or 404). A plain <img src>
// cannot carry the bearer token, so the bytes come back as a Blob for a blob URL. null for no photo or any
// failure: the caller shows initials, and a photo is never worth a sign-out redirect, so a 401 is not acted on.
export async function fetchAvatar(): Promise<Blob | null> {
  const token = getToken();
  try {
    const res = await fetch(`${BASE}/auth/me/avatar`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) }, cache: 'no-store' });
    return res.status === 200 ? await res.blob() : null;
  } catch {
    return null;
  }
}

// Paged fetch: returns the JSON array body plus the total row count from the
// 'X-Total-Count' response header (see backend pagination contract). Falls back
// to the page length when the header is missing/unparseable so callers can
// still render. Mirrors apiFetch's 401 handling. `failed` marks the empty page a
// failure returns, so a caller can tell "could not load" from "nothing there".
export async function apiFetchPaged<T>(
  path: string,
  options: RequestInit = {},
): Promise<{ items: T[]; total: number; failed?: true }> {
  const token = getToken();
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers ?? {}),
      },
    });
  } catch {
    // Non-throwing contract (matches apiFetch): a network failure yields an empty page, not a reject
    // that strands the awaiting effect as an unhandled rejection.
    return { items: [], total: 0, failed: true };
  }
  if (res.status === 401 && typeof window !== 'undefined') {
    redirectToLogin();
    return { items: [], total: 0 };
  }
  const body = await res.json().catch(() => null);
  // A non-ok response carries a JSON error object, not the page array — if it leaked
  // through as `items`, list pages would crash on .map. Log it and return an empty page.
  if (!res.ok || !Array.isArray(body)) {
    console.error(`apiFetchPaged ${path} failed (status ${res.status})`, body);
    return { items: [], total: 0, failed: true };
  }
  const items = body as T[];
  const header = res.headers.get('X-Total-Count');
  const parsed = header == null ? NaN : Number(header);
  const total = Number.isFinite(parsed) ? parsed : items.length;
  return { items, total };
}

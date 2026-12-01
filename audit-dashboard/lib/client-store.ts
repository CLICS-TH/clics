'use client';
// Client-only state read the React-19 way: useSyncExternalStore instead of "mirror into useState in
// a mount effect" (which the react-hooks/set-state-in-effect lint rightly flags as a cascading
// render). getServerSnapshot makes SSR + first-client render agree, so no manual `mounted` gate and
// no hydration mismatch — React swaps to the live value after hydration.
import { useSyncExternalStore } from 'react';
import { getUser, type ClicsUser } from '@/lib/auth';

// --- auth (clics_user in localStorage) ---------------------------------------
// getUser() re-parses localStorage into a NEW object each call; useSyncExternalStore requires a
// STABLE snapshot reference when the value is unchanged, so cache by the raw string.
let authRaw: string | null = null;
let authVal: ClicsUser | null = null;
function authSnapshot(): ClicsUser | null {
  const raw = typeof window === 'undefined' ? null : localStorage.getItem('clics_user');
  if (raw === authRaw) return authVal;
  authRaw = raw;
  authVal = getUser();
  return authVal;
}
function authSubscribe(cb: () => void) {
  // Auth only changes across tabs (login/logout); same-tab logout navigates away. 'storage' covers it.
  window.addEventListener('storage', cb);
  return () => window.removeEventListener('storage', cb);
}
/** The signed-in user, or null on the server / first render / when logged out. */
export function useAuthUser(): ClicsUser | null {
  return useSyncExternalStore(authSubscribe, authSnapshot, () => null);
}

// --- viewport media query ----------------------------------------------------
const NARROW_MQ = '(max-width: 767px)';
function narrowSubscribe(cb: () => void) {
  const mq = window.matchMedia(NARROW_MQ);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
}
function narrowSnapshot(): boolean {
  return window.matchMedia(NARROW_MQ).matches;
}
/** True when the real viewport is ≤767px. false on the server / first render. */
export function useIsNarrow(): boolean {
  return useSyncExternalStore(narrowSubscribe, narrowSnapshot, () => false);
}

// The admin users list is the densest table (8 bilingual columns); its card fallback must extend up
// through iPad portrait/landscape (768/812/1024), not just phones — otherwise tablets side-scroll it.
// Deliberately separate from the 767px breakpoint above (which still governs every other table↔card).
const TABLE_NARROW_MQ = '(max-width: 1024px)';
function tableNarrowSubscribe(cb: () => void) {
  const mq = window.matchMedia(TABLE_NARROW_MQ);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
}
function tableNarrowSnapshot(): boolean {
  return window.matchMedia(TABLE_NARROW_MQ).matches;
}
/** True when the viewport is ≤1024px (the densest tables should use the card fallback). false on the server. */
export function useIsTableNarrow(): boolean {
  return useSyncExternalStore(tableNarrowSubscribe, tableNarrowSnapshot, () => false);
}

// --- sidebar collapsed (clics_dash_sidebar in localStorage) ---------------------
// The desktop sidebar's collapsed state, remembered on the device. Read like clics_view: expanded on the server
// and the first client render (no hydration mismatch), the stored value after. A display preference, so
// clearSession (lib/auth.ts) keeps it across sign-out.
export const SIDEBAR_KEY = 'clics_dash_sidebar';
let sidebarMem: boolean | undefined;
const sidebarListeners = new Set<() => void>();
function sidebarSnapshot(): boolean {
  if (sidebarMem === undefined) {
    try { sidebarMem = localStorage.getItem(SIDEBAR_KEY) === 'collapsed'; } catch { sidebarMem = false; }
  }
  return sidebarMem;
}
function sidebarSubscribe(cb: () => void) {
  sidebarListeners.add(cb);
  return () => { sidebarListeners.delete(cb); };
}
export function setSidebarCollapsed(collapsed: boolean): void {
  sidebarMem = collapsed;
  try {
    if (collapsed) localStorage.setItem(SIDEBAR_KEY, 'collapsed');
    else localStorage.removeItem(SIDEBAR_KEY);
  } catch {}
  sidebarListeners.forEach((l) => l());
}
/** Whether the desktop sidebar is collapsed. false on the server / first render. */
export function useSidebarCollapsed(): boolean {
  return useSyncExternalStore(sidebarSubscribe, sidebarSnapshot, () => false);
}
/** Test hook: forget the cached value so the next read comes from localStorage. */
export function resetSidebarCache(): void { sidebarMem = undefined; }

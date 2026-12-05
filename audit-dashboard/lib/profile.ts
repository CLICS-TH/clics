'use client';
// Who the profile button says is signed in (spec #564 "audit-dashboard"): the shown name, its initials, and the
// profile photo as a blob URL. Staff without a physician account have no display name or photo, so they keep
// their registered name and initials.
import { useEffect, useSyncExternalStore } from 'react';
import { fetchAvatar } from './api';
import type { ClicsUser } from './auth';
import { pickStored } from './i18n/format';
import { hasThai } from './i18n/thai';
import type { Lang } from './i18n/types';

/** The display name if one is set, else the registered name in the reader's language (the other as fallback). */
export function shownName(user: Pick<ClicsUser, 'display_name' | 'full_name_th' | 'full_name_en'>, lang: Lang): string {
  return user.display_name?.trim() || pickStored(lang, user.full_name_th, user.full_name_en);
}

// Initials, one rule in two places: this and physician-ui/public/js/shell.js `initials` are twins, checked on the
// same cases (scripts/conventions/fixtures/initials-cases.json). A word's letter is its first letter (\p{L}) that
// is neither a Thai prepositive vowel (U+0E40-U+0E44, written before the consonant it follows in speech) nor a
// combining mark; digits do not count.
const SKIP = /[\u0E40-\u0E44\p{M}]/u;
const LETTER = /\p{L}/u;

const firstLetter = (word: string) => Array.from(word).find((c) => LETTER.test(c) && !SKIP.test(c)) ?? '';

/** First letter of the first and last word; one letter for a single word or a Thai name. Upper-cased. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  const first = firstLetter(words[0]);
  if (words.length === 1 || hasThai(name)) return first.toUpperCase();
  return (first + firstLetter(words[words.length - 1])).toUpperCase();
}

// --- the photo ---------------------------------------------------------------------------------------------------
// One held photo for the page, keyed by avatar_updated_at: the sidebar remounts (collapse, the phone drawer)
// without refetching, a new avatar_updated_at fetches again, and the URL it replaces is revoked.
let held: { at: string; url: string | null } | null = null;
let pendingAt: string | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function drop() {
  if (held?.url) URL.revokeObjectURL(held.url);
  held = null;
  pendingAt = null;
}

function load(at: string) {
  if (held?.at === at || pendingAt === at) return;
  pendingAt = at;
  fetchAvatar().then((blob) => {
    if (pendingAt !== at) return;            // a newer photo, or none, was asked for meanwhile
    pendingAt = null;
    if (held?.url) URL.revokeObjectURL(held.url);
    held = { at, url: blob ? URL.createObjectURL(blob) : null };
    emit();
  });
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

/** The photo's blob URL for this avatar_updated_at, or null (no photo, a 404, still loading): show initials. */
export function useAvatarUrl(updatedAt: string | null | undefined): string | null {
  const url = useSyncExternalStore(subscribe, () => (updatedAt && held?.at === updatedAt ? held.url : null), () => null);
  useEffect(() => {
    if (updatedAt) load(updatedAt);
    else if (held || pendingAt) { drop(); emit(); }
  }, [updatedAt]);
  return url;
}

/** Forget the held photo and revoke its URL: on sign-out (components/Sidebar.tsx), and between tests. */
export function forgetAvatar() {
  drop();
  emit();
}

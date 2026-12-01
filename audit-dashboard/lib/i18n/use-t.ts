'use client';
// Reading the dictionary. In a component: `const { t, lang } = useT()`. Outside React, at event time only
// (a thrown API error, a toast): `tNow(msg)`. Never call tNow during render: it skips the server snapshot.
import { useCallback, useSyncExternalStore } from 'react';
import { format, type Vars } from './format';
import { langSnapshot, serverLangSnapshot, subscribeLang } from './lang';
import type { Lang, Msg } from './types';

export type T = (msg: Msg, vars?: Vars) => string;

export function useLang(): Lang {
  return useSyncExternalStore(subscribeLang, langSnapshot, serverLangSnapshot);
}

export function useT(): { lang: Lang; t: T } {
  const lang = useLang();
  const t = useCallback<T>((msg, vars) => format(msg, lang, vars), [lang]);
  return { lang, t };
}

export const tNow: T = (msg, vars) => format(msg, typeof document === 'undefined' ? 'th' : langSnapshot(), vars);

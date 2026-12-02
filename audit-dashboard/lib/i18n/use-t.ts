'use client';
// Reading the dictionary. In a component: `const { t, lang } = useT()`. Outside React, at event time only
// (a thrown API error, a toast): `tNow(msg)`. Never call tNow during render: it skips the server snapshot.
//
// A message that is KEPT (state, a toast) is never the string t() or tNow() returned: it would stay in the
// language it was made in. Keep `lt(msg, vars)` (lib/i18n/text.ts) and draw it with `show(text)`.
import { useCallback, useSyncExternalStore } from 'react';
import { format, type Vars } from './format';
import { langNow, langSnapshot, serverLangSnapshot, subscribeLang } from './lang';
import { showText, type Text } from './text';
import type { Lang, Msg } from './types';

export { lt, type Text } from './text';
export type T = (msg: Msg, vars?: Vars) => string;
export type Show = (text: Text | null | undefined) => string;

export function useLang(): Lang {
  return useSyncExternalStore(subscribeLang, langSnapshot, serverLangSnapshot);
}

export function useT(): { lang: Lang; t: T; show: Show } {
  const lang = useLang();
  const t = useCallback<T>((msg, vars) => format(msg, lang, vars), [lang]);
  const show = useCallback<Show>((text) => showText(text, lang), [lang]);
  return { lang, t, show };
}

export const tNow: T = (msg, vars) => format(msg, langNow(), vars);

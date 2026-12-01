// Picking one side of a Msg. No hooks and no DOM, so a pure lib (lib/pis7-delta.ts) can use it with a `lang`
// its caller read from useT().
import type { Lang, Msg } from './types';

export type Vars = Record<string, string | number>;

/** `msg` in `lang`, with each `{name}` replaced from `vars`. A placeholder with no value stays as written. */
export function format(msg: Msg, lang: Lang, vars?: Vars): string {
  const s = msg[lang];
  return vars ? s.replace(/\{(\w+)\}/g, (whole, k: string) => (k in vars ? String(vars[k]) : whole)) : s;
}

/** A stored value kept in both languages (a name, a specialty): the reader's language, else the other. */
export function pickStored(lang: Lang, th?: string | null, en?: string | null): string {
  return (lang === 'en' ? en || th : th || en) || '';
}

/** The locale dates and times are printed in: Thai counts the Buddhist year, English reads day-month-year. */
export function dateLocale(lang: Lang): 'th-TH' | 'en-GB' {
  return lang === 'en' ? 'en-GB' : 'th-TH';
}

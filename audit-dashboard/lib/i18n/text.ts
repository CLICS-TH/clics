// A message that is kept (in state, in a toast) and may still be on screen when the reader switches language.
//
// Keeping the translated string would freeze it in the language it was made in. So what is kept is a `Text`:
// the dictionary entry and its values (`lt(msg, vars)`, the same arguments as t()), worded only when drawn,
// with `show(text)` from useT(). A plain string is text this app did not word: the backend's error, a stored
// value. It is drawn as it is, with one exception below.
//
// The exception: lib/api.ts hands every caller its errors as plain strings (its envelope is `{ error: string }`),
// both the ones it words itself and the half of a stacked "Thai / English" backend message it picked for the
// language on screen. It tells this module how each such string was made (`said`, `remember`), and show()
// words a remembered string again in the language being drawn.
import { format } from './format';
import { langNow } from './lang';
import type { Lang, Msg } from './types';

export interface LocalText { readonly msg: Msg; readonly vars?: Readonly<Record<string, string | number | LocalText>> }
export type Text = string | LocalText;

/** A dictionary entry and its values, to be worded when it is drawn. Same arguments as t(). */
export function lt(msg: Msg, vars?: LocalText['vars']): LocalText {
  return vars ? { msg, vars } : { msg };
}

// How a plain string handed out by lib/api.ts was made. Bounded: the oldest entry goes first.
const MADE = new Map<string, (lang: Lang) => string>();
const KEEP = 300;

/** Record that `shown` is `again(lang)` in the language it was made in, so show() can word it in the other. */
export function remember(shown: string, again: (lang: Lang) => string): string {
  if (!shown) return shown;
  MADE.delete(shown);
  MADE.set(shown, again);
  if (MADE.size > KEEP) MADE.delete(MADE.keys().next().value as string);
  return shown;
}

/** `text` in `lang`: a dictionary entry is formatted, a remembered string is worded again, any other string is itself. */
export function showText(text: Text | null | undefined, lang: Lang): string {
  if (text == null) return '';
  if (typeof text === 'string') return MADE.get(text)?.(lang) ?? text;
  if (!text.vars) return format(text.msg, lang);
  const vars: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(text.vars)) vars[k] = typeof v === 'number' ? v : showText(v, lang);
  return format(text.msg, lang, vars);
}

/** For a caller whose contract is a plain string (lib/api.ts): `text` in the language on screen now, remembered. */
export function said(text: LocalText): string {
  return remember(showText(text, langNow()), (lang) => showText(text, lang));
}

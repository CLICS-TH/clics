// The interface language, as an external store.
//
// `<html lang>` is the one DOM source of truth, like the theme's `.dark` class, read through
// useSyncExternalStore (lib/i18n/use-t.ts) and never mirrored into component state. The stored choice is
// `clics_lang`, the key the Portal reads and writes too (physician-ui/public/js/lang.js), so staff choose once.
import { shell } from './messages/shell';
import type { Lang } from './types';

export const LANG_KEY = 'clics_lang';
/** The manual-era key. Carried over once when `clics_lang` is absent, then never read again. */
export const LEGACY_LANG_KEY = 'clics_manual_lang';
/** Set by LANG_BOOT for an English reader until React has re-rendered in English (app/globals.css hides the body). */
export const PENDING_ATTR = 'data-lang-pending';

// The pre-paint snippet, inlined by app/layout.tsx and run before first paint. Kept here so a test can execute
// the real string. The server always renders Thai, so for an English reader it sets `lang` and hides the body
// until components/LangReady.tsx sees the English render; the timeout shows the page anyway if the bundle fails.
//
// It also writes the tab title and the one description, in the reader's language. The server sends neither
// (app/layout.tsx): a title in the HTML is Thai until scripts run, and one React owns is put back to Thai when
// it hydrates, with a second description beside the rewritten one. Written here, both are right before the
// first paint and nothing else writes them; components/DocumentMeta.tsx follows a later switch. A browser
// that refuses storage still gets the Thai pair.
const META = JSON.stringify({ th: [shell.metaTitle.th, shell.metaDescription.th], en: [shell.metaTitle.en, shell.metaDescription.en] });
export const LANG_BOOT =
  `var h=document.documentElement,l=null;` +
  `try{l=localStorage.getItem('${LANG_KEY}');` +
  `if(l!=='th'&&l!=='en'){var o=localStorage.getItem('${LEGACY_LANG_KEY}');` +
  `if(o==='th'||o==='en'){l=o;localStorage.setItem('${LANG_KEY}',o);}}}catch(e){}` +
  `try{if(l==='en'){h.setAttribute('lang','en');h.setAttribute('${PENDING_ATTR}','');` +
  `setTimeout(function(){h.removeAttribute('${PENDING_ATTR}');},4000);}` +
  `var m=${META}[l==='en'?'en':'th'],d=document.querySelector('meta[name="description"]');` +
  `document.title=m[0];` +
  `if(!d){d=document.createElement('meta');d.setAttribute('name','description');document.head.appendChild(d);}` +
  `d.setAttribute('content',m[1]);}catch(e){}`;

export function subscribeLang(onChange: () => void): () => void {
  const obs = new MutationObserver(onChange);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  return () => obs.disconnect();
}

/** Thai unless the attribute says English: an absent or unknown value means Thai. */
export function langSnapshot(): Lang {
  return document.documentElement.getAttribute('lang') === 'en' ? 'en' : 'th';
}

/** The language on screen at event time, outside React: Thai where there is no document. Never during render. */
export function langNow(): Lang {
  return typeof document === 'undefined' ? 'th' : langSnapshot();
}

/** What the server renders, and so the first client render: Thai. LANG_BOOT covers the English reader. */
export function serverLangSnapshot(): Lang {
  return 'th';
}

/** Choose a language: the attribute (subscribers re-read it) and the stored choice. A refused write is swallowed. */
export function setLang(lang: Lang): void {
  document.documentElement.setAttribute('lang', lang === 'en' ? 'en' : 'th');
  try { localStorage.setItem(LANG_KEY, lang === 'en' ? 'en' : 'th'); } catch { /* private mode: this page view only */ }
}

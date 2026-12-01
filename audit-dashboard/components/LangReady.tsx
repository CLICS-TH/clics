'use client';
// Shows the page to an English reader once React has drawn it in English. The server renders Thai and the first
// hydration render must match it, so LANG_BOOT (lib/i18n/lang.ts) hides the body before paint; this effect
// lifts that only when the page reads in the stored language. A Thai reader never has the attribute.
//
// The shell re-rendering in English is not enough: the routes under a loading.tsx boundary (/admin, /auditor)
// hydrate after it, and until they do they still show the server's Thai. The shell can also hydrate before the
// rest of the document has arrived, or while a streamed part still waits, undisplayed, to be swapped in. So the
// page stays hidden until the document is parsed and no interface text in it is Thai, displayed or not, checked
// once per frame. Stored content (data-content) is Thai in either language.
import { useEffect } from 'react';
import { PENDING_ATTR, langSnapshot } from '@/lib/i18n/lang';
import { hasThai } from '@/lib/i18n/thai';
import { useLang } from '@/lib/i18n/use-t';

// Elements whose text is never interface wording.
const NOT_TEXT = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|TEXTAREA)$/;

function holdsThaiInterfaceText(): boolean {
  if (document.readyState === 'loading') return true;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el || !hasThai(n.nodeValue ?? '') || NOT_TEXT.test(el.tagName)) continue;
    if (el.closest('[data-content]')) continue;
    return true;
  }
  return false;
}

export function LangReady() {
  const lang = useLang();
  useEffect(() => {
    if (lang !== langSnapshot()) return;
    const root = document.documentElement;
    if (!root.hasAttribute(PENDING_ATTR)) return;
    let frame = 0;
    const lift = () => {
      // LANG_BOOT's 4 s fallback already showed the page: nothing left to lift, so stop scanning.
      if (!root.hasAttribute(PENDING_ATTR)) return;
      if (lang === 'en' && holdsThaiInterfaceText()) frame = requestAnimationFrame(lift);
      else root.removeAttribute(PENDING_ATTR);
    };
    lift();
    return () => cancelAnimationFrame(frame);
  }, [lang]);
  return null;
}

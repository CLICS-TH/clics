'use client';
// Shows the page to an English reader once React has drawn it in English. The server renders Thai and the first
// hydration render must match it, so LANG_BOOT (lib/i18n/lang.ts) hides the body before paint; this effect
// lifts that only when the rendered language is the stored one. A Thai reader never has the attribute.
import { useEffect } from 'react';
import { PENDING_ATTR, langSnapshot } from '@/lib/i18n/lang';
import { useLang } from '@/lib/i18n/use-t';

export function LangReady() {
  const lang = useLang();
  useEffect(() => {
    if (lang === langSnapshot()) document.documentElement.removeAttribute(PENDING_ATTR);
  }, [lang]);
  return null;
}

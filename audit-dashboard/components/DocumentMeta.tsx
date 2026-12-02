'use client';
// The browser tab's title and the page description, in the language on screen.
//
// The server sends neither (app/layout.tsx): LANG_BOOT (lib/i18n/lang.ts) writes both before the first paint, in
// the stored language. This keeps them in step with a later switch, and puts the pair back if anything else
// rewrites the head. The language is read from <html lang> when the pair is written, not from the render: the
// first render after hydration is still the server's Thai one, and writing from it would turn an English
// reader's tab Thai for a moment.
import { useEffect } from 'react';
import { shell } from '@/lib/i18n/messages/shell';
import { langSnapshot } from '@/lib/i18n/lang';
import { useT } from '@/lib/i18n/use-t';

export function DocumentMeta() {
  const { lang } = useT();
  useEffect(() => {
    const apply = () => {
      const now = langSnapshot();
      const title = shell.metaTitle[now];
      const description = shell.metaDescription[now];
      if (document.title !== title) document.title = title;
      let meta = document.head.querySelector<HTMLMetaElement>('meta[name="description"]');
      if (!meta) {
        meta = document.createElement('meta');
        meta.name = 'description';
        document.head.append(meta);
      }
      if (meta.content !== description) meta.content = description;
    };
    apply();
    const watch = new MutationObserver(apply);
    watch.observe(document.head, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['content'] });
    return () => watch.disconnect();
  }, [lang]);
  return null;
}

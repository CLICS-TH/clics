'use client';
// The browser tab's title and the page description, in the language on screen.
//
// The server cannot read the stored language, so app/layout.tsx writes the Thai pair into the HTML. This
// rewrites both on load and on every switch. Next can write its own <title> and description again when a
// route changes, so the head is watched and the pair put back whenever it differs.
import { useEffect } from 'react';
import { shell } from '@/lib/i18n/messages/shell';
import { useT } from '@/lib/i18n/use-t';

export function DocumentMeta() {
  const { t } = useT();
  const title = t(shell.metaTitle);
  const description = t(shell.metaDescription);
  useEffect(() => {
    const apply = () => {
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
  }, [title, description]);
  return null;
}

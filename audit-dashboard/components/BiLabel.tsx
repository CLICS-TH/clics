'use client';
// A label in the reader's language: one span, one language (DESIGN.md "Single-language display").
// `<BiLabel m={shell.signOut} />` renders t(m); the text inherits the parent's colour, so it is covered by
// whatever pair __tests__/contrast.test.ts pins for that surface.
import { useT } from '@/lib/i18n/use-t';
import type { Msg } from '@/lib/i18n/types';

export function BiLabel({ m, className }: { m: Msg; className?: string }) {
  const { t } = useT();
  return <span className={className}>{t(m)}</span>;
}

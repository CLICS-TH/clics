'use client';
// A label in the reader's language: one span, one language (DESIGN.md "Single-language display").
// `<BiLabel m={shell.signOut} />` renders t(m); the text inherits the parent's colour, so it is covered by
// whatever pair __tests__/contrast.test.ts pins for that surface.
import { useT } from '@/lib/i18n/use-t';
import type { Msg } from '@/lib/i18n/types';

type Props = { className?: string } & (
  | { m: Msg; th?: undefined; en?: undefined; tooltip?: undefined }
  // removed when the fan-out ends (#551)
  | { m?: undefined; th: string; en?: string; tooltip?: boolean }
);

export function BiLabel({ m, th, en, className }: Props) {
  const { t, lang } = useT();
  // removed when the fan-out ends (#551): the th/en props, shown one at a time.
  const text = m ? t(m) : lang === 'en' && en ? en : th;
  return <span className={className}>{text}</span>;
}

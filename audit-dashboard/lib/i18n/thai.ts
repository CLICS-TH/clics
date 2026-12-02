// What counts as Thai script, in one place. Thai letters, vowels and tone marks: U+0E01 to U+0E3A and U+0E40 to
// U+0E4E. The baht sign (U+0E3F) and the Thai digits and punctuation after U+0E4E are symbols, not wording: an
// English line may quote an amount as ฿500.
//
// Used by lib/server-message.ts, by __tests__/i18n-guard.test.ts, and by the browser scan in
// scripts/conventions/checks/dashboard-language.mjs, which reads THAI_RANGE out of this file's text: keep it a
// single-quoted string on one line.
export const THAI_RANGE = '\\u0E01-\\u0E3A\\u0E40-\\u0E4E';

const THAI = new RegExp(`[${THAI_RANGE}]`);
// A stacked pair: Thai, a spaced slash, then a Latin word; or the reverse.
const STACKED = [
  new RegExp(`[${THAI_RANGE}][^/]* / [^/${THAI_RANGE}]*[A-Za-z]{3,}`),
  new RegExp(`[A-Za-z]{3,}[^/${THAI_RANGE}]* / [^/]*[${THAI_RANGE}]`),
];

export const hasThai = (s: string): boolean => THAI.test(s);
export const isStackedPair = (s: string): boolean => STACKED.some((re) => re.test(s));

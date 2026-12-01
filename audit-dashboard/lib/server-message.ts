// The backend words some errors as one stacked string, Thai then English, joined by a spaced slash
// (backend/src/services/model-lock.js: "Error bodies follow the repo's bilingual shape"). The dashboard shows
// one language at a time, so lib/api.ts passes each server message through here.
import type { Lang } from './i18n/types';

// Thai letters and marks. U+0E3F (the baht sign) is left out: an English half may quote an amount with it.
const THAI = /[\u{E01}-\u{E3A}\u{E40}-\u{E4E}]/u;
const SEP = ' / ';

/**
 * The half of a stacked pair in the reader's language; any other message as it is.
 *
 * A pair is cut only at a spaced slash with Thai on one side and none on the other, so a URL, an unspaced
 * slash inside either language, and a spaced slash inside a one-language message are never cut. The Thai half
 * may hold Latin words (PIS-7, a file name); the English half holds no Thai.
 */
export function localizeServerMessage(message: string, lang: Lang): string {
  if (!THAI.test(message)) return message;
  for (let at = message.indexOf(SEP); at !== -1; at = message.indexOf(SEP, at + 1)) {
    const left = message.slice(0, at);
    const right = message.slice(at + SEP.length);
    if (!left.trim() || !right.trim()) continue;
    // Thai first, as the backend writes it: the first such cut keeps a spaced slash inside the English half.
    if (THAI.test(left) && !THAI.test(right)) return (lang === 'en' ? right : left).trim();
  }
  // English first: the last cut with no Thai before it.
  for (let at = message.lastIndexOf(SEP); at !== -1; at = at > 0 ? message.lastIndexOf(SEP, at - 1) : -1) {
    const left = message.slice(0, at);
    const right = message.slice(at + SEP.length);
    if (left.trim() && !THAI.test(left) && THAI.test(right)) return (lang === 'en' ? left : right).trim();
  }
  return message;
}

// Marking stored content: text the database holds (a name, a transcript turn, a note), shown as stored in either
// language. `data-content` is what the language scans skip. `lang` is the WCAG 3.1.2 part: stored Thai on an
// English page is announced as Thai. Only Thai is marked, by the shared rule in ./thai: text with no Thai letters
// may be English, a code or a number, so its language is not guessed and it inherits the page's.
import { hasThai } from './thai';
import type { Lang } from './types';

export type ContentProps = { 'data-content': ''; lang?: 'th' };

/** Spread onto the element that holds `text`: `<span {...contentProps(name, lang)}>{name}</span>`. */
export function contentProps(text: string | null | undefined, pageLang: Lang): ContentProps {
  return pageLang === 'en' && text && hasThai(text) ? { 'data-content': '', lang: 'th' } : { 'data-content': '' };
}

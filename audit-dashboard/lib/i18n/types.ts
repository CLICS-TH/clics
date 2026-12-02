// One interface string in both languages. A page shows one of them at a time (DESIGN.md "Single-language
// display"); the pair lives in lib/i18n/messages/<area>.ts and is picked by useT() or tNow().
export type Lang = 'th' | 'en';
export type Msg = { readonly th: string; readonly en: string };
/** The shape of one area file: Msg entries, with one level of nesting allowed. */
export type MsgGroup = { readonly [key: string]: Msg | { readonly [key: string]: Msg } };

// For a test that replaces toast() with a spy. A page hands toast() a Text (lib/i18n/text.ts): the dictionary
// entry and its values, worded only when the toast is drawn. `worded` words it as the real toast would in the
// language on the page at that moment, so the spy can be asserted on the sentence the reader sees.
import { langNow } from '@/lib/i18n/lang';
import { showText, type Text } from '@/lib/i18n/text';

export const worded = (msg: Text): string => showText(msg, langNow());

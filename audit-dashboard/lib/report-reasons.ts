import { common } from './i18n/messages/common';
import type { Msg } from './i18n/types';

/*
 * Labels for the reason a physician gave. The keys MIRROR REPORT_REASONS in backend/src/lib/schemas.js
 * (and the picker in physician-ui/public/js/ple-chat.js); __tests__/backend-mirrors.test.ts fails if
 * the lists drift. An unrecognised key is printed raw rather than hidden — a reason the API accepts
 * and this page cannot name is still a safety report someone must read.
 */
export const REPORT_REASON: Record<string, Msg> = common.reportReason;

/*
 * The integrity-flag signal the report endpoint writes. Mirrors REPORTED_REPLY_SIGNAL in
 * backend/src/services/integrity-scan.js; app/admin/integrity/page.tsx keys its label table on it.
 * It lives here, not in the page, because a Next.js page module may export nothing but the page.
 */
export const REPORTED_REPLY_SIGNAL = 'S1_PHYSICIAN_REPORTED_REPLY';

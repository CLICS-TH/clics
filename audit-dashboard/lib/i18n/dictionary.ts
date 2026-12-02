// The one dictionary. An area's page worker adds its lib/i18n/messages/<area>.ts and one line here;
// __tests__/i18n-guard.test.ts then checks every entry (both sides filled, no Thai in `en`, no slash pair,
// the same placeholders on both sides).
import { ai } from './messages/ai';
import { auditor } from './messages/auditor';
import { auth } from './messages/auth';
import { booth } from './messages/booth';
import { common } from './messages/common';
import { home } from './messages/home';
import { manual } from './messages/manual';
import { oversight } from './messages/oversight';
import { people } from './messages/people';
import { server } from './messages/server';
import { shell } from './messages/shell';

export const DICT = { shell, common, auth, home, manual, people, ai, auditor, booth, oversight, server } as const;

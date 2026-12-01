'use client';
import { Sun, Moon, SunMoon, Smartphone, Monitor, MonitorSmartphone, Languages } from 'lucide-react';
import { useTheme } from './ThemeProvider';
import { useViewport } from './ViewportProvider';
import { BiLabel } from './BiLabel';
import { setLang } from '@/lib/i18n/lang';
import { shell } from '@/lib/i18n/messages/shell';
import { useT } from '@/lib/i18n/use-t';
import { NEXT_PREF } from '@/lib/theme';

// Rows of the sidebar's profile menu (components/Sidebar.tsx): full width, a 44px hit area and body-size text, so
// a Thai label clears the 15.36px floor. whitespace-nowrap: a squeeze shows up as overflow in the nav-width
// audit rather than as a silently wrapped label.
export const MENU_ROW = 'flex min-h-11 w-full items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-2 text-left text-base text-foreground transition-colors hover:bg-secondary';

// One button that steps System → Light → Dark. It shows the CURRENT choice and its accessible name says both
// what is set and what a press does.
export function ThemeToggle() {
  const { pref, cycle } = useTheme();
  const { t } = useT();
  const Icon = pref === 'dark' ? Moon : pref === 'light' ? Sun : SunMoon;
  return (
    <button type="button" onClick={cycle} className={MENU_ROW} data-theme-toggle
      aria-label={t(shell.theme.aria, { current: t(shell.theme[pref]), next: t(shell.theme[NEXT_PREF[pref]]) })}>
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      <BiLabel m={shell.theme[pref]} />
    </button>
  );
}

const VIEW_ICON = { auto: MonitorSmartphone, mobile: Smartphone, desktop: Monitor } as const;

export function ViewportToggle() {
  const { view, setView } = useViewport();
  const { t } = useT();
  const order: Array<'auto' | 'mobile' | 'desktop'> = ['auto', 'mobile', 'desktop'];
  const cycle = () => setView(order[(order.indexOf(view) + 1) % order.length]);
  const Icon = VIEW_ICON[view];
  return (
    <button type="button" onClick={cycle} className={MENU_ROW} data-view-toggle
      aria-label={t(shell.view.aria, { current: t(shell.view[view]) })}>
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      <BiLabel m={shell.view[view]} />
    </button>
  );
}

// The language switch: a row that names the language in use, like the theme row, and switches to the other on a
// press. It writes `clics_lang`, the Portal's key too, so the choice holds across both apps.
export function LanguageToggle() {
  const { lang, t } = useT();
  return (
    <button type="button" onClick={() => setLang(lang === 'en' ? 'th' : 'en')} className={MENU_ROW}
      data-lang-switch={lang} aria-label={t(shell.language.aria)}>
      <Languages className="size-4 shrink-0" aria-hidden="true" />
      <BiLabel m={shell.language.current} />
    </button>
  );
}

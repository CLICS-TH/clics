'use client';
import { Sun, Moon, SunMoon, Smartphone, Monitor, MonitorSmartphone } from 'lucide-react';
import { useTheme } from './ThemeProvider';
import { useViewport } from './ViewportProvider';
import { BiLabel } from './BiLabel';
import { NEXT_PREF, type ThemePref } from '@/lib/theme';

// Rows of the sidebar's profile menu (components/Sidebar.tsx): full width, a 44px hit area and body-size text, so
// the Thai label clears the 15.36px floor. whitespace-nowrap: a squeeze shows up as overflow in the nav-width
// audit rather than as a silently wrapped label.
export const MENU_ROW = 'flex min-h-11 w-full items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-2 text-left text-base text-foreground transition-colors hover:bg-secondary';

const THEME_LABEL: Record<ThemePref, { th: string; en: string }> = {
  system: { th: 'ตามระบบ', en: 'System' },
  light: { th: 'สว่าง', en: 'Light' },
  dark: { th: 'มืด', en: 'Dark' },
};

// One button that steps System → Light → Dark. It shows the CURRENT choice and its accessible name says both
// what is set and what a press does.
export function ThemeToggle() {
  const { pref, cycle } = useTheme();
  const Icon = pref === 'dark' ? Moon : pref === 'light' ? Sun : SunMoon;
  return (
    <button type="button" onClick={cycle} className={MENU_ROW}
      aria-label={`Theme: ${THEME_LABEL[pref].en}. Switch to ${THEME_LABEL[NEXT_PREF[pref]].en}`}>
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      <BiLabel th={THEME_LABEL[pref].th} en={THEME_LABEL[pref].en} />
    </button>
  );
}

const VIEW_LABEL = {
  auto: { th: 'อัตโนมัติ', en: 'Auto', Icon: MonitorSmartphone },
  mobile: { th: 'มือถือ', en: 'Mobile', Icon: Smartphone },
  desktop: { th: 'เดสก์ท็อป', en: 'Desktop', Icon: Monitor },
} as const;

export function ViewportToggle() {
  const { view, setView } = useViewport();
  const order: Array<'auto' | 'mobile' | 'desktop'> = ['auto', 'mobile', 'desktop'];
  const cycle = () => setView(order[(order.indexOf(view) + 1) % order.length]);
  const { th, en, Icon } = VIEW_LABEL[view];
  return (
    <button type="button" onClick={cycle} className={MENU_ROW} aria-label={`Layout view: ${en}`}>
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      <BiLabel th={th} en={en} />
    </button>
  );
}

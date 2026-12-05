'use client';
// The dashboard's one navigation: a left sidebar, grouped by role (lib/nav.ts), mounted once by AppShell for every
// signed-in route. DESIGN.md "Sidebar shell". On desktop it sits beside the page and collapses; at phone width
// (and in forced-mobile) AppShell shows it as an overlay drawer instead.
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import { ChevronUp, LogOut, PanelLeftClose, Stethoscope, X } from 'lucide-react';
import { clearSession, type ClicsUser } from '@/lib/auth';
import { getToken, revokeSession } from '@/lib/api';
import { NAV, navRole, isActive, isDualRole, type NavLink } from '@/lib/nav';
import { POSITION_COMPACT } from '@/lib/labels';
import { pickStored } from '@/lib/i18n/format';
import { shell } from '@/lib/i18n/messages/shell';
import { useT } from '@/lib/i18n/use-t';
import { PORTAL } from '@/lib/portal';
import { BiLabel } from './BiLabel';
import { ClicsLogo } from './ClicsLogo';
import { RoleBadge } from './RoleBadge';
import { LanguageToggle, ThemeToggle, ViewportToggle, MENU_ROW } from './Toggles';
import { contentProps } from '@/lib/i18n/content';
import { forgetAvatar, initials, shownName, useAvatarUrl } from '@/lib/profile';
import { withBasePath } from '@/lib/base-path';

// Square icon controls: 44px at every width, so the touch floor holds wherever the sidebar is shown.
const ICON_BTN = 'inline-flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground';

// The session is the Portal's too (one origin), so this wipe signs both out; the Portal's logout mode then shows
// its sign-in form rather than forwarding. The explicit revoke ends the token server-side (#189).
function signOut() {
  const token = getToken();
  clearSession();
  forgetAvatar();   // the photo held for this page is the signed-out account's
  revokeSession(token);
  window.location.href = PORTAL.logout;
}

// The Portal shares this origin's session, so the dual-role user stays signed in on the way back.
function returnToPhysician() {
  window.location.replace(PORTAL.dashboard);
}

export function Sidebar({ user, onNavigate, onClose, mode }: {
  user: ClicsUser;
  /** Called when a link is followed (the drawer closes on it). */
  onNavigate?: () => void;
  /** Collapse (desktop) or close (drawer). */
  onClose: () => void;
  mode: 'desktop' | 'drawer';
}) {
  const pathname = usePathname();
  const ids = useId();
  const { t } = useT();
  const role = navRole(user);
  const groups = role ? NAV[role] : [];

  const link = (l: NavLink) => {
    const active = isActive(pathname, l.href);
    return (
      <li key={l.href}>
        {/* Active: weight and a coral rule, never colour alone. text-foreground on the canvas is pinned in
            __tests__/contrast.test.ts; the rule is non-text and only needs 3:1. */}
        <Link href={l.href} onClick={onNavigate} aria-current={active ? 'page' : undefined}
          className={`flex min-h-11 items-center whitespace-nowrap rounded-md border-l-[3px] px-3 py-2 text-base ${active
            ? 'border-primary bg-background font-semibold text-foreground'
            : 'border-transparent text-foreground hover:bg-secondary'}`}>
          <BiLabel m={l.label} />
        </Link>
      </li>
    );
  };

  return (
    <nav data-sidebar aria-label={t(shell.mainMenu)}
      className="flex h-full w-full flex-col bg-muted text-foreground">
      <div className="flex items-center justify-between gap-2 px-3 pt-3 pb-2">
        <Link href="/home" onClick={onNavigate} className="rounded-md px-2 py-1">
          <ClicsLogo size={24} animated="none" />
        </Link>
        <button type="button" onClick={onClose} className={ICON_BTN} data-sidebar-toggle
          aria-label={t(mode === 'drawer' ? shell.closeMenu : shell.collapseSidebar)}>
          {mode === 'drawer' ? <X className="size-5" aria-hidden="true" /> : <PanelLeftClose className="size-5" aria-hidden="true" />}
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {groups.map((g, i) => (
          <div key={g.label.en} role="group" aria-labelledby={`${ids}-g${i}`} className="mt-3 first:mt-1">
            <p id={`${ids}-g${i}`} className="px-3 pb-1 text-base font-semibold text-muted-foreground">
              <BiLabel m={g.label} />
            </p>
            <ul className="flex flex-col gap-0.5">{g.links.map(link)}</ul>
          </div>
        ))}
      </div>

      <ProfileMenu user={user} />
    </nav>
  );
}

// Pinned to the bottom left: who is signed in, and the account controls (DESIGN.md: theme, language, sign out).
function ProfileMenu({ user }: { user: ClicsUser }) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const { lang, t } = useT();
  const btn = useRef<HTMLButtonElement>(null);
  const wrap = useRef<HTMLDivElement>(null);

  // Escape closes the menu and puts focus back on its button; a press outside closes it. Registered only while
  // open. Escape is taken here before the drawer's own Escape handler only when the menu is open.
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
      btn.current?.focus();
    }
    function onDown(e: PointerEvent) {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    }
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  // Stored content, shown as stored and marked data-content: the name and the specialty, each in the reader's
  // language where the record holds both. The name is the display name when one is set (spec #564).
  const name = shownName(user, lang);
  const avatarUrl = useAvatarUrl(user.avatar_updated_at);
  // Identity line under the name: specialty · position (the layer under council). Empty for global roles.
  const specialty = pickStored(lang, user.specialty_name_th, user.specialty_name_en);
  const position = user.position && POSITION_COMPACT[user.position] ? t(POSITION_COMPACT[user.position]) : '';

  return (
    <div ref={wrap} data-profile-menu className="relative border-t border-border p-3">
      {open && (
        <div id={menuId} className="absolute inset-x-1.5 bottom-full z-10 mb-1 flex flex-col gap-0.5 rounded-lg border border-border bg-popover p-1 shadow-lg">
          {/* Which account this is, on top as in the Portal's console: stored content, muted, never translated. */}
          {user.email && (
            <p data-profile-email title={user.email} className="truncate px-3 py-2 text-base text-muted-foreground" {...contentProps(user.email, lang)}>
              {user.email}
            </p>
          )}
          <ThemeToggle />
          <ViewportToggle />
          <LanguageToggle />
          {isDualRole(user) && (
            <button type="button" onClick={returnToPhysician} className={MENU_ROW} data-return-physician>
              <Stethoscope className="size-4 shrink-0" aria-hidden="true" />
              <BiLabel m={shell.returnToPhysician} />
            </button>
          )}
          <button type="button" onClick={signOut} className={MENU_ROW} data-sign-out>
            <LogOut className="size-4 shrink-0" aria-hidden="true" />
            <BiLabel m={shell.signOut} />
          </button>
        </div>
      )}
      <button ref={btn} type="button" onClick={() => setOpen((o) => !o)}
        aria-expanded={open} aria-controls={open ? menuId : undefined} aria-labelledby={`${menuId}-a ${menuId}-n`}
        className="flex min-h-11 w-full items-center gap-2 rounded-md px-2 py-2 text-left transition-colors hover:bg-secondary">
        <Avatar name={name} url={avatarUrl} />
        <span className="min-w-0 flex-1">
          <span id={`${menuId}-a`} className="sr-only">{t(shell.account)}</span>
          <span id={`${menuId}-n`} className="block truncate text-base font-medium text-foreground" title={name} {...contentProps(name, lang)}>{name}</span>
          {(specialty || position) && (
            <span className="block truncate text-base text-muted-foreground">
              {specialty && <span title={specialty} {...contentProps(specialty, lang)}>{specialty}</span>}
              {specialty && position ? ' · ' : ''}{position}
            </span>
          )}
          {/* text-base: the chip's Thai subtitle is shell text and must clear the 15.36px floor. */}
          <RoleBadge fullLabel className="mt-1 inline-block max-w-full text-base" />
        </span>
        <ChevronUp className={`size-4 shrink-0 text-muted-foreground transition-transform ${open ? '' : 'rotate-180'}`} aria-hidden="true" />
      </button>
    </div>
  );
}

// The profile photo, else the shown name's initials. Decorative: the name beside it is the label. Initials are
// white on --coral-active, the Button default pair, pinned at 4.5:1 in both themes in __tests__/contrast.test.ts.
function Avatar({ name, url }: { name: string; url: string | null }) {
  const { lang } = useT();
  if (url) {
    // A blob URL from the bearer-token fetch: next/image cannot load it, so a plain img. withBasePath leaves a
    // blob: URL as it is; it keeps the base-path guard's one rule for every <img>.
    // eslint-disable-next-line @next/next/no-img-element
    return <img data-avatar src={withBasePath(url)} alt="" aria-hidden="true" className="size-9 shrink-0 rounded-full object-cover" />;
  }
  const letters = initials(name);
  return (
    <span data-avatar aria-hidden="true" {...contentProps(letters, lang)}
      className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-coral-active text-base font-semibold text-primary-foreground">
      {letters}
    </span>
  );
}

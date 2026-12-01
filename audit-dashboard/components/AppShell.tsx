'use client';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Menu, PanelLeftOpen } from 'lucide-react';
import { cn } from '@/lib/utils';
import { setSidebarCollapsed, useAuthUser, useSidebarCollapsed } from '@/lib/client-store';
import { shell as msg } from '@/lib/i18n/messages/shell';
import { useT } from '@/lib/i18n/use-t';
import { useDialog } from './ui/use-dialog';
import { useIsMobile, useViewport } from './ViewportProvider';
import { Footer } from './Footer';
import { Sidebar } from './Sidebar';

// The sign-in pages are the Portal's handoff; they never show the shell.
const AUTH_PATHS = ['/login', '/forgot', '/reset', '/'];

const OPENER_BTN = 'inline-flex size-11 items-center justify-center rounded-md border border-border bg-background text-muted-foreground transition-colors hover:text-foreground';

// Wraps the whole app, mounted once by app/layout.tsx. For a signed-in reader it is the sidebar shell
// (DESIGN.md "Sidebar shell"): a skip link, the sidebar (components/Sidebar.tsx) and the content column with the
// page's one <main>. Signed out it is the plain column it always was.
//
// The element tree around {children} is the same in both states, with the shell's parts in conditional slots
// beside it: the user resolves only after hydration (useSyncExternalStore), and a different tree at that moment
// would remount the page and re-run its fetches.
//
// In forced-mobile it caps the width to a centred phone frame (demo affordance) and the sidebar is the drawer.
export function AppShell({ children }: { children: React.ReactNode }) {
  const { forcedMobile } = useViewport();
  const user = useAuthUser();
  const pathname = usePathname();
  const mobile = useIsMobile();
  const collapsed = useSidebarCollapsed();
  const { t } = useT();
  // The drawer is open for the page it was opened on: a navigation (a followed link, Back) closes it.
  const [drawerAt, setDrawerAt] = useState<string | null>(null);
  const shell = !!user && !AUTH_PATHS.includes(pathname);
  // A navigation or leaving phone width (rotation, the view toggle) drops the drawer, so coming back (Forward, a
  // return to phone width) does not reopen it unasked.
  if (drawerAt !== null && (drawerAt !== pathname || !(shell && mobile))) setDrawerAt(null);
  const drawer = shell && mobile && drawerAt === pathname;
  const expandBtn = useRef<HTMLButtonElement>(null);
  const sidebar = shell && !mobile && !collapsed;

  // Each toggle button leaves with the state it changes; focus goes to the control that undoes it, once drawn.
  const moveFocus = useRef(false);
  function toggleCollapsed(next: boolean) {
    moveFocus.current = true;
    setSidebarCollapsed(next);
  }
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    if (collapsed) expandBtn.current?.focus();
    else document.querySelector<HTMLElement>('[data-sidebar] [data-sidebar-toggle]')?.focus();
  }, [collapsed]);

  // A followed drawer link: the dialog's cleanup puts focus back on the menu button, then it moves on to the new
  // page's content.
  function navigatedFromDrawer() {
    setDrawerAt(null);
    requestAnimationFrame(() => document.getElementById('main')?.focus());
  }

  function skipToMain(e: React.MouseEvent<HTMLAnchorElement>) {
    e.preventDefault();
    document.getElementById('main')?.focus();
  }

  return (
    <div
      data-app-shell
      className={cn(
        'flex min-h-dvh w-full',
        forcedMobile && 'mx-auto max-w-[460px] border-x border-border shadow-2xl'
      )}
    >
      {shell && (
        <a href="#main" onClick={skipToMain}
          className="sr-only z-[60] rounded-md bg-background text-base font-medium text-link focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:px-4 focus:py-3 focus:ring-2 focus:ring-ring">
          {t(msg.skipToContent)}
        </a>
      )}
      {sidebar && (
        <div className="sticky top-0 h-dvh w-72 shrink-0 border-r border-border">
          <Sidebar user={user} mode="desktop" onClose={() => toggleCollapsed(true)} />
        </div>
      )}
      {drawer && user && <Drawer user={user} onClose={() => setDrawerAt(null)} onNavigate={navigatedFromDrawer} />}
      {/* `@container` makes the content column the query container, so page grids use container queries
          (@min-[…]) and collapse inside the phone frame and beside the sidebar alike. */}
      <div className="@container flex min-w-0 flex-1 flex-col">
        {shell && (mobile || collapsed) && (
          <div className="px-3 pt-3 md:px-4">
            {mobile ? (
              <button type="button" onClick={() => setDrawerAt(pathname)} className={OPENER_BTN} data-shell-open
                aria-label={t(msg.openMenu)} aria-expanded={drawer} aria-haspopup="dialog">
                <Menu className="size-5" aria-hidden="true" />
              </button>
            ) : (
              <button ref={expandBtn} type="button" onClick={() => toggleCollapsed(false)} className={OPENER_BTN} data-shell-expand
                aria-label={t(msg.expandSidebar)} aria-expanded={false}>
                <PanelLeftOpen className="size-5" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
        <main id="main" tabIndex={-1} className="flex flex-1 flex-col outline-none">
          {children}
        </main>
        <Footer />
      </div>
    </div>
  );
}

// The phone sidebar: an overlay over a backdrop. useDialog moves focus in, traps Tab, closes on Escape and returns
// focus to the menu button; a backdrop tap or a followed link closes it too.
function Drawer({ user, onClose, onNavigate }: { user: NonNullable<ReturnType<typeof useAuthUser>>; onClose: () => void; onNavigate: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  useDialog(panel, { onEscape: onClose });
  const { t } = useT();
  return (
    <div className="fixed inset-0 z-50">
      <div data-drawer-backdrop className="absolute inset-0 bg-black/50" onClick={onClose} aria-hidden="true" />
      <div ref={panel} role="dialog" aria-modal="true" aria-label={t(msg.menu)} tabIndex={-1}
        className="absolute inset-y-0 left-0 w-[min(20rem,calc(100vw-2rem))] border-r border-border shadow-2xl outline-none">
        <Sidebar user={user} mode="drawer" onClose={onClose} onNavigate={onNavigate} />
      </div>
    </div>
  );
}

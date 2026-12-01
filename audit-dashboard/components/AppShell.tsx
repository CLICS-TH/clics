'use client';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Menu, PanelLeftOpen } from 'lucide-react';
import { cn } from '@/lib/utils';
import { setSidebarCollapsed, useAuthUser, useSidebarCollapsed } from '@/lib/client-store';
import { useDialog } from './ui/use-dialog';
import { useIsMobile, useViewport } from './ViewportProvider';
import { Footer } from './Footer';
import { Sidebar } from './Sidebar';

// The sign-in pages are the Portal's handoff; they never show the shell.
const AUTH_PATHS = ['/login', '/forgot', '/reset', '/'];

const ICON_BTN = 'inline-flex size-11 items-center justify-center rounded-md border border-border bg-background text-muted-foreground transition-colors hover:text-foreground';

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
  const [drawer, setDrawer] = useState(false);
  const shell = !!user && !AUTH_PATHS.includes(pathname);
  const expandBtn = useRef<HTMLButtonElement>(null);
  const sidebar = shell && !mobile && !collapsed;

  // The collapse button leaves with the sidebar; focus goes to the control that brings it back, once drawn.
  const focusExpand = useRef(false);
  function collapse() {
    focusExpand.current = true;
    setSidebarCollapsed(true);
  }
  useEffect(() => {
    if (!collapsed || !focusExpand.current) return;
    focusExpand.current = false;
    expandBtn.current?.focus();
  }, [collapsed]);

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
          ข้ามไปยังเนื้อหา / Skip to content
        </a>
      )}
      {sidebar && (
        <div className="sticky top-0 h-dvh w-72 shrink-0 border-r border-border">
          <Sidebar user={user} mode="desktop" onClose={collapse} />
        </div>
      )}
      {shell && mobile && drawer && <Drawer user={user} onClose={() => setDrawer(false)} />}
      {/* `@container` makes the content column the query container, so page grids use container queries
          (@min-[…]) and collapse inside the phone frame and beside the sidebar alike. */}
      <div className="@container flex min-w-0 flex-1 flex-col">
        {shell && (mobile || collapsed) && (
          <div className="px-3 pt-3 md:px-4">
            {mobile ? (
              <button type="button" onClick={() => setDrawer(true)} className={ICON_BTN}
                aria-label="เปิดเมนู / Open menu" aria-expanded={drawer} aria-haspopup="dialog">
                <Menu className="size-5" aria-hidden="true" />
              </button>
            ) : (
              <button ref={expandBtn} type="button" onClick={() => setSidebarCollapsed(false)} className={ICON_BTN}
                aria-label="แสดงแถบเมนู / Expand sidebar" aria-expanded={false}>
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
function Drawer({ user, onClose }: { user: NonNullable<ReturnType<typeof useAuthUser>>; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  useDialog(panel, { onEscape: onClose });
  return (
    <div className="fixed inset-0 z-50">
      <div data-drawer-backdrop className="absolute inset-0 bg-black/50" onClick={onClose} aria-hidden="true" />
      <div ref={panel} role="dialog" aria-modal="true" aria-label="เมนู / Menu" tabIndex={-1}
        className="absolute inset-y-0 left-0 w-[min(20rem,calc(100vw-2rem))] border-r border-border shadow-2xl outline-none">
        <Sidebar user={user} mode="drawer" onClose={onClose} onNavigate={onClose} />
      </div>
    </div>
  );
}

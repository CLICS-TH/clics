// The sidebar shell (components/AppShell.tsx + components/Sidebar.tsx + lib/nav.ts), as a keyboard and
// screen-reader user meets it: which links each role is shown and how they are grouped, the active link, the
// profile menu and the two ways out to the Portal, the skip link and the one main landmark, collapse that
// survives a reload, and the phone drawer. Layout (no overflow, no wrapped label at every width) is measured
// in a browser by scripts/responsive/nav-width-audit.mjs; jest pins the source of it (whitespace-nowrap).
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

let mockPath = '/admin/ples';
let mockMobile = false;
jest.mock('next/navigation', () => ({ usePathname: () => mockPath }));
jest.mock('@/components/ViewportProvider', () => ({
  useIsMobile: () => mockMobile,
  useViewport: () => ({ view: 'auto', setView: () => {}, forcedMobile: false, forcedDesktop: false }),
}));

import { AppShell } from '@/components/AppShell';
import { NAV, type NavRole } from '@/lib/nav';
import { resetSidebarCache } from '@/lib/client-store';
import { initials, forgetAvatar } from '@/lib/profile';
import { readFileSync } from 'fs';
import { join } from 'path';

const INITIALS_CASES: [string, string][] = JSON.parse(
  readFileSync(join(__dirname, '../../scripts/conventions/fixtures/initials-cases.json'), 'utf8'),
).cases;

const signIn = (u: Record<string, unknown>) =>
  localStorage.setItem('clics_user', JSON.stringify({ id: 'u1', email: 'a@b.c', full_name_th: 'ผู้ใช้ ทดสอบ', full_name_en: 'User', ...u }));

beforeEach(() => {
  localStorage.clear();
  resetSidebarCache();
  forgetAvatar();
  signIn({ role: 'admin' });
  mockPath = '/admin/ples';
  mockMobile = false;
});

const shell = () => render(<AppShell><p>page body</p></AppShell>);
const sidebar = () => document.querySelector('[data-sidebar]') as HTMLElement | null;
const links = () => Array.from(sidebar()!.querySelectorAll('a')).map((a) => a.getAttribute('href')).filter((h) => h !== '/home');
const openProfile = () => fireEvent.click(screen.getByRole('button', { name: /บัญชี/ }));

// Master's NavBar.tsx link sets, copied as literals: the sidebar groups them but must show each role exactly
// these, no more and no fewer.
const MASTER: Record<string, string[]> = {
  admin: ['/admin/ples', '/admin/invites', '/admin/users', '/admin/flagged', '/admin/privacy', '/admin/integrity', '/admin/identity', '/admin/compensation', '/admin/stats'],
  superadmin: ['/admin/overview', '/admin/stats', '/admin/icc', '/admin/ples', '/admin/flagged', '/admin/users', '/admin/invites', '/admin/compensation', '/admin/privacy', '/admin/integrity', '/admin/identity', '/admin/governance', '/admin/ai-readiness', '/admin/evaluator-lock', '/admin/settings', '/admin/booth'],
  auditor: ['/auditor/queue', '/manual'],
  analyst: ['/analyst'],
  ethics: ['/ethics'],
};

describe('which links each role is shown', () => {
  it.each(Object.keys(MASTER))('%s: exactly the link set master shows, now grouped', (role) => {
    const flat = NAV[role as NavRole].flatMap((g) => g.links.map((l) => l.href));
    expect(flat).toHaveLength(MASTER[role].length);
    expect([...flat].sort()).toEqual([...MASTER[role]].sort());
    signIn({ role });
    shell();
    expect([...links()].sort()).toEqual([...MASTER[role]].sort());
  });

  // A pinned roster size forces a look when a link is added (the last roster growth had nobody to notice it).
  it.each([['auditor', 2], ['analyst', 1], ['ethics', 1], ['admin', 9], ['superadmin', 16]])('%s ships %i links', (role, n) => {
    expect(NAV[role as NavRole].flatMap((g) => g.links)).toHaveLength(n as number);
  });

  it('every link has an absolute href and a label in both languages', () => {
    for (const groups of Object.values(NAV)) for (const g of groups) for (const l of g.links) {
      expect(l.href.startsWith('/')).toBe(true);
      expect(l.label.th.length).toBeGreaterThan(0);
      expect(l.label.en.length).toBeGreaterThan(0);
    }
  });

  it('a dual-role physician gets the auditor links; a physician without can_audit gets none', () => {
    signIn({ role: 'physician', can_audit: true });
    const { unmount } = shell();
    expect(links()).toEqual(MASTER.auditor);
    unmount();
    signIn({ role: 'physician' });
    shell();
    expect(links()).toEqual([]);
  });
});

describe('groups', () => {
  const groups = () => screen.getAllByRole('group');
  const hrefs = (el: HTMLElement) => Array.from(el.querySelectorAll('a')).map((a) => a.getAttribute('href'));

  it('superadmin: six named groups, in the approved order, holding every link once', () => {
    signIn({ role: 'superadmin' });
    shell();
    const gs = groups();
    expect(gs.map((g) => document.getElementById(g.getAttribute('aria-labelledby')!)?.textContent))
      .toEqual(['ภาพรวม', 'งานตรวจ', 'บุคคล', 'ธรรมาภิบาล', 'AI', 'ระบบ']);
    expect(screen.getByRole('group', { name: 'งานตรวจ' })).toBe(gs[1]);
    expect(gs.map(hrefs)).toEqual([
      ['/admin/overview', '/admin/stats', '/admin/icc'],
      ['/admin/ples', '/admin/flagged'],
      ['/admin/users', '/admin/invites', '/admin/compensation'],
      ['/admin/privacy', '/admin/integrity', '/admin/identity', '/admin/governance'],
      ['/admin/ai-readiness', '/admin/evaluator-lock'],
      ['/admin/settings', '/admin/booth'],
    ]);
  });

  it('admin: its nine links under four headings', () => {
    shell();
    expect(groups().map((g) => g.getAttribute('aria-labelledby') && document.getElementById(g.getAttribute('aria-labelledby')!)?.textContent))
      .toEqual(['ภาพรวม', 'งานตรวจ', 'บุคคล', 'ธรรมาภิบาล']);
    expect(groups().flatMap(hrefs)).toHaveLength(9);
  });

  it.each(['auditor', 'analyst', 'ethics'])('%s: one named group', (role) => {
    signIn({ role });
    shell();
    expect(groups()).toHaveLength(1);
  });
});

describe('active link', () => {
  const current = () => Array.from(sidebar()!.querySelectorAll('a[aria-current="page"]')).map((a) => a.getAttribute('href'));

  it('marks exactly the current section (a detail page keeps its parent lit)', () => {
    mockPath = '/admin/ples/abc-123';
    shell();
    expect(current()).toEqual(['/admin/ples']);
  });

  it('the auditor queue stays lit on every /auditor/ page', () => {
    signIn({ role: 'auditor' });
    mockPath = '/auditor/ples/p1';
    shell();
    expect(current()).toEqual(['/auditor/queue']);
  });

  it('lights the current page inside its group, and only there', () => {
    signIn({ role: 'superadmin' });
    mockPath = '/admin/booth';
    shell();
    expect(current()).toEqual(['/admin/booth']);
    expect(sidebar()!.querySelector('a[aria-current="page"]')!.closest('[role="group"]'))
      .toBe(screen.getByRole('group', { name: 'ระบบ' }));
  });

  it('marks nothing when the path matches no link', () => {
    mockPath = '/somewhere/else';
    shell();
    expect(current()).toEqual([]);
  });

  it('the active link is marked by weight and a rule, not colour alone', () => {
    shell();
    const a = sidebar()!.querySelector('a[aria-current="page"]')!;
    expect(a).toHaveClass('font-semibold', 'border-primary');
  });
});

describe('the shell', () => {
  it('one sidebar, one main landmark holding the page, and no other navigation outside them', () => {
    shell();
    expect(document.querySelectorAll('[data-sidebar]')).toHaveLength(1);
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getByRole('main')).toHaveTextContent('page body');
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main');
    expect(screen.getAllByRole('navigation')).toHaveLength(1);
  });

  it('the skip link is the first focusable element and moves focus to main', () => {
    shell();
    const first = document.querySelector('a, button') as HTMLElement;
    expect(first).toHaveTextContent('ข้ามไปยังเนื้อหา');
    expect(first).toHaveAttribute('href', '#main');
    fireEvent.click(first);
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('signed out: no sidebar and no skip link, the page still in a main landmark', () => {
    localStorage.removeItem('clics_user');
    mockPath = '/manual';
    shell();
    expect(sidebar()).toBeNull();
    expect(screen.queryByText(/ข้ามไปยังเนื้อหา/)).toBeNull();
    expect(screen.getByRole('main')).toHaveTextContent('page body');
  });

  it.each(['/login', '/forgot', '/reset', '/'])('%s never shows the shell, signed in or not', (p) => {
    mockPath = p;
    shell();
    expect(sidebar()).toBeNull();
  });

  // A squeezed control must overflow (which the nav-width audit sees), never wrap a label silently.
  it('every link and control in the sidebar is whitespace-nowrap', () => {
    signIn({ role: 'physician', can_audit: true, specialty_name_th: 'อายุรศาสตร์', position: 'gp' });
    shell();
    openProfile();
    const controls = Array.from(sidebar()!.querySelectorAll('a, button'))
      .filter((el) => el.textContent?.trim() && !el.hasAttribute('aria-expanded') && el.getAttribute('href') !== '/home');
    expect(controls.length).toBeGreaterThanOrEqual(6);   // 2 links, theme, view, Return, Sign out
    expect(controls.filter((el) => !el.className.includes('whitespace-nowrap')).map((el) => el.textContent)).toEqual([]);
  });
});

describe('profile menu', () => {
  it('shows who is signed in: name, specialty · position and the role chip with its Thai role', () => {
    signIn({ role: 'admin', full_name_th: 'ผู้ดูแล', specialty_name_th: 'อายุรศาสตร์', position: 'gp' });
    shell();
    const btn = screen.getByRole('button', { name: /บัญชี/ });
    expect(btn).toHaveTextContent('ผู้ดูแล');
    expect(btn).toHaveTextContent('อายุรศาสตร์ · แพทย์ทั่วไป');
    expect(btn).toHaveTextContent('Admin · จัดการ pilot');
    expect(btn.closest('[data-profile-menu]')).toBe(sidebar()!.lastElementChild);   // pinned at the bottom
  });

  it('a disclosure: names the region it controls once open, holds theme, view and sign out', () => {
    shell();
    const btn = screen.getByRole('button', { name: /บัญชี/ });
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    expect(btn).not.toHaveAttribute('aria-controls');
    expect(screen.queryByRole('button', { name: /ออกจากระบบ/ })).toBeNull();
    fireEvent.click(btn);
    expect(btn).toHaveAttribute('aria-expanded', 'true');
    const menu = document.getElementById(btn.getAttribute('aria-controls')!)!;
    expect(menu).not.toBeNull();
    expect(menu.querySelector('[data-theme-toggle]')).not.toBeNull();
    expect(menu.querySelector('[data-view-toggle]')).not.toBeNull();
    expect(menu.querySelector('[data-lang-switch="th"]')).toHaveTextContent('ภาษา: ไทย');
    expect(menu).toHaveTextContent('ออกจากระบบ');
    expect(menu).not.toHaveTextContent('กลับสู่หน้าแพทย์');   // dual-role only
  });

  it('Escape closes it and returns focus to its button; other keys leave it open', () => {
    shell();
    const btn = screen.getByRole('button', { name: /บัญชี/ });
    fireEvent.keyDown(document, { key: 'Escape' });               // shut: no focus theft
    expect(btn).not.toHaveFocus();
    fireEvent.click(btn);
    fireEvent.keyDown(document, { key: 'a' });
    expect(btn).toHaveAttribute('aria-expanded', 'true');
    screen.getByRole('button', { name: /ออกจากระบบ/ }).focus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    expect(btn).toHaveFocus();
  });

  it('a press outside closes it', () => {
    shell();
    openProfile();
    fireEvent.pointerDown(screen.getByText('page body'));
    expect(screen.queryByRole('button', { name: /ออกจากระบบ/ })).toBeNull();
  });
});

// Spec #564: the shown name (display name, else the registered name), the avatar or initials, and the email on
// top of the menu. No usage ring and no edit UI here.
describe('profile identity (#564)', () => {
  const btn = () => screen.getByRole('button', { name: /บัญชี/ });
  const avatar = () => btn().querySelector('[data-avatar]') as HTMLElement | null;
  const realFetch = global.fetch;
  const realCreate = URL.createObjectURL;
  const realRevoke = URL.revokeObjectURL;
  const fetchMock = jest.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock;
    let n = 0;
    URL.createObjectURL = jest.fn(() => `blob:avatar-${++n}`);
    URL.revokeObjectURL = jest.fn();
  });
  afterEach(() => {
    act(() => forgetAvatar());                          // while revokeObjectURL is still the stub
    global.fetch = realFetch;
    URL.createObjectURL = realCreate;
    URL.revokeObjectURL = realRevoke;
  });

  it('shows the display name when one is set, marked as content, in both languages', () => {
    signIn({ role: 'physician', can_audit: true, display_name: 'หมอเจเจ', full_name_th: 'ณภัทร ทดสอบ', full_name_en: 'Napat Test' });
    shell();
    const name = btn().querySelector('[data-content][title]')!;
    expect(name).toHaveTextContent('หมอเจเจ');
    expect(btn()).not.toHaveTextContent('ณภัทร');
    expect(btn()).toHaveAccessibleName(/หมอเจเจ/);
  });

  it('staff without a display name keep the registered name (the other language when the reader\'s is empty), and its initials', () => {
    signIn({ role: 'admin', full_name_th: '', full_name_en: 'Somchai Jaidee', display_name: null });
    shell();
    expect(btn()).toHaveTextContent('Somchai Jaidee');
    expect(avatar()).toHaveTextContent(/^SJ$/);
    expect(avatar()).toHaveAttribute('aria-hidden', 'true');
    expect(avatar()).toHaveClass('bg-coral-active', 'text-primary-foreground');
    expect(fetchMock).not.toHaveBeenCalled();             // no photo: nothing fetched
  });

  it('a blank display name falls back to the registered name', () => {
    signIn({ role: 'admin', full_name_th: 'ผู้ดูแล', display_name: '   ' });
    shell();
    expect(btn()).toHaveTextContent('ผู้ดูแล');
  });

  // The cases the Portal's twin (physician-ui/public/js/shell.js) is checked on too (portal-shell/initials).
  it.each(INITIALS_CASES)('initials of %j are %j: first and last word, one letter for a single word or a Thai name', (name, want) => {
    expect(initials(name)).toBe(want);
  });

  it('initials of a blank name are empty', () => {
    expect(initials('  ')).toBe('');
  });

  it('the email sits at the top of the menu, muted and marked as content', () => {
    signIn({ role: 'auditor', email: 'auditor1@example.org' });
    shell();
    fireEvent.click(btn());
    const menu = document.getElementById(btn().getAttribute('aria-controls')!)!;
    const first = menu.firstElementChild as HTMLElement;
    expect(first).toHaveTextContent('auditor1@example.org');
    expect(first).toHaveAttribute('data-content');
    expect(first).toHaveClass('text-muted-foreground');
  });

  it('a photo is fetched with the bearer token and shown as a blob URL, fetched again only when avatar_updated_at changes', async () => {
    fetchMock.mockResolvedValue({ status: 200, blob: async () => new Blob(['x'], { type: 'image/jpeg' }) });
    localStorage.setItem('clics_token', 'tok');
    signIn({ role: 'physician', can_audit: true, avatar_updated_at: '2026-12-01T00:00:00Z' });
    const { unmount } = shell();
    await waitFor(() => expect(avatar()?.tagName).toBe('IMG'));
    expect(avatar()).toHaveAttribute('src', 'blob:avatar-1');
    // Never from the HTTP cache, as the Portal's twin (physician-ui/public/js/api.js fetchAvatar).
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/me/avatar', { headers: { Authorization: 'Bearer tok' }, cache: 'no-store' });
    unmount();
    shell();                                                // a remount (collapse, drawer) reuses it
    expect(avatar()).toHaveAttribute('src', 'blob:avatar-1');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('a new avatar_updated_at fetches again and revokes the old blob URL', async () => {
    fetchMock.mockResolvedValue({ status: 200, blob: async () => new Blob(['x']) });
    signIn({ role: 'physician', can_audit: true, avatar_updated_at: 't1' });
    const { unmount } = shell();
    await waitFor(() => expect(avatar()).toHaveAttribute('src', 'blob:avatar-1'));
    unmount();
    signIn({ role: 'physician', can_audit: true, avatar_updated_at: 't2' });
    shell();
    await waitFor(() => expect(avatar()).toHaveAttribute('src', 'blob:avatar-2'));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:avatar-1');
  });

  it('Sign out revokes the held photo\'s blob URL', async () => {
    fetchMock.mockResolvedValue({ status: 200, blob: async () => new Blob(['x']) });
    signIn({ role: 'physician', can_audit: true, avatar_updated_at: 't1' });
    shell();
    await waitFor(() => expect(avatar()).toHaveAttribute('src', 'blob:avatar-1'));
    const realLocation = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { href: '', replace: jest.fn() } });
    try {
      openProfile();
      fireEvent.click(screen.getByRole('button', { name: /ออกจากระบบ/ }));
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:avatar-1');
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
    }
  });

  it('a 404 keeps the initials', async () => {
    fetchMock.mockResolvedValue({ status: 404 });
    signIn({ role: 'physician', can_audit: true, full_name_en: 'Napat Test', full_name_th: '', avatar_updated_at: 't1' });
    shell();
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(avatar()!.tagName).toBe('SPAN');
    expect(avatar()).toHaveTextContent('NT');
  });
});

// The Portal owns sign-in, so both exits leave this origin. jsdom cannot navigate, so location is a stub.
describe('leaving for the Portal', () => {
  const realLocation = window.location;
  const replace = jest.fn();
  const realFetch = global.fetch;
  const fetchMock = jest.fn();
  beforeEach(() => {
    replace.mockClear();
    fetchMock.mockReset().mockResolvedValue({ ok: true });
    global.fetch = fetchMock;
    Object.defineProperty(window, 'location', { configurable: true, value: { href: '', replace } });
  });
  afterEach(() => {
    global.fetch = realFetch;
    Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
  });
  const signOut = () => { openProfile(); fireEvent.click(screen.getByRole('button', { name: /ออกจากระบบ/ })); };

  it('Sign out clears the session but keeps theme, view and the sidebar state, then lands on the Portal sign-in in logout mode', () => {
    localStorage.setItem('clics_token', 'tok');
    localStorage.setItem('clics_theme', 'dark');
    localStorage.setItem('clics_view', 'mobile');
    localStorage.setItem('clics_lang', 'en');
    shell();
    localStorage.setItem('clics_dash_sidebar', 'collapsed');   // a stored display preference, as on another page
    signOut();
    expect(window.location.href).toBe('/login?logout=1');
    expect(localStorage.getItem('clics_token')).toBeNull();
    expect(localStorage.getItem('clics_user')).toBeNull();
    expect(localStorage.getItem('clics_theme')).toBe('dark');
    expect(localStorage.getItem('clics_view')).toBe('mobile');
    expect(localStorage.getItem('clics_lang')).toBe('en');
    expect(localStorage.getItem('clics_dash_sidebar')).toBe('collapsed');
  });

  // Without the revoke the token stays valid for its TTL, and a restored page holding it still works (#189).
  it('Sign out revokes the old token at the backend with a request that outlives the page', () => {
    localStorage.setItem('clics_token', 'tok');
    shell();
    signOut();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/logout', expect.objectContaining({
      method: 'POST', keepalive: true, headers: { Authorization: 'Bearer tok' },
    }));
  });

  it('Sign out still signs out when the revoke request fails', () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    localStorage.setItem('clics_token', 'tok');
    shell();
    signOut();
    expect(window.location.href).toBe('/login?logout=1');
    expect(localStorage.getItem('clics_token')).toBeNull();
  });

  // #203: the route answers 502 revoke_failed when the server-side revoke fails.
  it('Sign out still signs out, with no notice, when the revoke answers 502', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 502, json: async () => ({ error: 'x', code: 'revoke_failed' }) });
    localStorage.setItem('clics_token', 'tok');
    shell();
    signOut();
    await act(async () => {});
    expect(window.location.href).toBe('/login?logout=1');
    expect(localStorage.getItem('clics_token')).toBeNull();
    expect(sessionStorage.getItem('clics_reauth_next')).toBeNull();
  });

  it.each(['analyst', 'ethics'])('%s has a working sign out (master gave them none)', (role) => {
    signIn({ role });
    localStorage.setItem('clics_token', 'tok');
    shell();
    signOut();
    expect(window.location.href).toBe('/login?logout=1');
    expect(localStorage.getItem('clics_token')).toBeNull();
  });

  // The Portal shares this origin's session: going back must not sign the dual-role user out of it.
  it('Return to Physician keeps the shared session and replaces itself with the Portal dashboard', () => {
    signIn({ role: 'physician', can_audit: true });
    localStorage.setItem('clics_token', 'tok');
    shell();
    openProfile();
    fireEvent.click(screen.getByRole('button', { name: /กลับสู่หน้าแพทย์/ }));
    expect(replace).toHaveBeenCalledWith('/dashboard');
    expect(localStorage.getItem('clics_token')).toBe('tok');
    expect(localStorage.getItem('clics_user')).not.toBeNull();
  });
});

describe('collapse (desktop)', () => {
  it('collapses, says so in storage, and puts focus on the expand button', () => {
    shell();
    fireEvent.click(screen.getByRole('button', { name: /ซ่อนแถบเมนู/ }));
    expect(sidebar()).toBeNull();
    expect(localStorage.getItem('clics_dash_sidebar')).toBe('collapsed');
    const expand = screen.getByRole('button', { name: /แสดงแถบเมนู/ });
    expect(expand).toHaveAttribute('aria-expanded', 'false');
    expect(expand).toHaveFocus();
    expect(screen.getByRole('main')).toHaveTextContent('page body');
  });

  it('stays collapsed after a reload, and Expand brings it back and forgets the state', () => {
    localStorage.setItem('clics_dash_sidebar', 'collapsed');
    resetSidebarCache();                                // a fresh page load reads storage again
    shell();
    expect(sidebar()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /แสดงแถบเมนู/ }));
    expect(sidebar()).not.toBeNull();
    expect(localStorage.getItem('clics_dash_sidebar')).toBeNull();
  });

  it('Expand puts focus on the sidebar\'s collapse button (the control that undoes it)', () => {
    shell();
    fireEvent.click(screen.getByRole('button', { name: /ซ่อนแถบเมนู/ }));
    fireEvent.click(screen.getByRole('button', { name: /แสดงแถบเมนู/ }));
    expect(screen.getByRole('button', { name: /ซ่อนแถบเมนู/ })).toHaveFocus();
  });
});

describe('phone drawer', () => {
  beforeEach(() => { mockMobile = true; });
  const menuBtn = () => screen.getByRole('button', { name: /เปิดเมนู/ });
  const dialog = () => screen.queryByRole('dialog');

  it('no sidebar until the menu button opens it as a modal dialog holding the sidebar', () => {
    shell();
    expect(sidebar()).toBeNull();
    expect(menuBtn().closest('nav')).toBeNull();                 // the phone header is not a nav
    fireEvent.click(menuBtn());
    expect(dialog()).toHaveAttribute('aria-modal', 'true');
    expect(dialog()!.querySelector('[data-sidebar]')).not.toBeNull();
    expect(dialog()!.contains(document.activeElement)).toBe(true);   // focus moved in
  });

  it('Escape closes it and returns focus to the menu button', () => {
    shell();
    menuBtn().focus();
    fireEvent.click(menuBtn());
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(dialog()).toBeNull();
    expect(menuBtn()).toHaveFocus();
  });

  it('a backdrop tap closes it and returns focus to the menu button', () => {
    shell();
    menuBtn().focus();
    fireEvent.click(menuBtn());
    fireEvent.click(document.querySelector('[data-drawer-backdrop]')!);
    expect(dialog()).toBeNull();
    expect(menuBtn()).toHaveFocus();
  });

  it('Tab is trapped: from the last control it wraps to the first', () => {
    shell();
    fireEvent.click(menuBtn());
    const items = Array.from(dialog()!.querySelectorAll<HTMLElement>('a[href], button:not([disabled])'));
    items[items.length - 1].focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(items[0]).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(items[items.length - 1]).toHaveFocus();
  });

  it('following a link closes it', () => {
    shell();
    fireEvent.click(menuBtn());
    fireEvent.click(dialog()!.querySelector('a[href="/admin/users"]')!);
    expect(dialog()).toBeNull();
  });

  it('a followed link moves focus on to the page content', async () => {
    shell();
    menuBtn().focus();
    fireEvent.click(menuBtn());
    fireEvent.click(dialog()!.querySelector('a[href="/admin/users"]')!);
    await waitFor(() => expect(screen.getByRole('main')).toHaveFocus());
  });

  // jsdom cannot navigate, so a navigation is a re-render at a new path (as usePathname reports after Back).
  const page = () => <AppShell><p>page body</p></AppShell>;   // a fresh element, or React skips the re-render

  it('a navigation (Back) closes it, and coming Forward does not reopen it', () => {
    const { rerender } = render(page());
    fireEvent.click(menuBtn());
    mockPath = '/admin/invites';
    rerender(page());
    expect(dialog()).toBeNull();
    expect(menuBtn()).toHaveAttribute('aria-expanded', 'false');
    mockPath = '/admin/ples';
    rerender(page());
    expect(dialog()).toBeNull();
  });

  it('leaving phone width drops it, so returning to phone width does not reopen it', () => {
    const { rerender } = render(page());
    fireEvent.click(menuBtn());
    mockMobile = false;
    rerender(page());
    expect(dialog()).toBeNull();
    mockMobile = true;
    rerender(page());
    expect(dialog()).toBeNull();
  });
});

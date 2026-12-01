// A Portal URL configured with a trailing slash must still send users to single-slash URLs.
// lib/portal.ts reads the env once at load, so it is set before the components are required.
process.env.NEXT_PUBLIC_PORTAL_URL = 'https://portal.example.test//';

import { fireEvent, render, screen } from '@testing-library/react';

jest.mock('next/navigation', () => ({
  usePathname: () => '/auditor/queue',
  useRouter: () => ({ push: jest.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@/components/ViewportProvider', () => ({
  useIsMobile: () => false,
  useViewport: () => ({ view: 'auto', setView: () => {}, forcedMobile: false, forcedDesktop: false }),
}));
jest.mock('@/lib/api', () => ({ apiFetch: jest.fn(), getToken: () => 'tok', revokeSession: jest.fn() }));

/* eslint-disable @typescript-eslint/no-require-imports */
const { AppShell } = require('@/components/AppShell');
const LoginPage = require('@/app/login/page').default;
/* eslint-enable @typescript-eslint/no-require-imports */

const realLocation = window.location;
const replace = jest.fn();

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('clics_token', 'tok');
  localStorage.setItem('clics_user', JSON.stringify({
    id: 'u1', email: 'a@b.c', role: 'physician', can_audit: true, full_name_th: 'ผู้ใช้', full_name_en: 'User',
  }));
  Object.defineProperty(window, 'location', { configurable: true, value: { href: '', replace } });
});
afterEach(() => {
  Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
});

const profile = () => fireEvent.click(screen.getByRole('button', { name: /บัญชี/ }));

it('the bounce from a dashboard visit without a session', () => {
  localStorage.removeItem('clics_token');
  render(<LoginPage />);
  expect(replace).toHaveBeenCalledWith('https://portal.example.test/login');
});

it('Sign out', () => {
  render(<AppShell><p /></AppShell>);
  profile();
  fireEvent.click(screen.getByRole('button', { name: /Sign out/ }));
  expect(window.location.href).toBe('https://portal.example.test/login?logout=1');
});

it('Return to Physician', () => {
  render(<AppShell><p /></AppShell>);
  profile();
  fireEvent.click(screen.getByRole('button', { name: /Return to Physician/ }));
  expect(replace).toHaveBeenCalledWith('https://portal.example.test/dashboard');
});

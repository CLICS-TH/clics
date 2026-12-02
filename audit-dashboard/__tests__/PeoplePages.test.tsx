// The People pages (/admin/users, /admin/invites, /admin/identity, /admin/compensation) in one language at a
// time: in English no Thai script is left outside stored content (data-content); in Thai no label is a stacked pair.
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';

const mockApiFetch = jest.fn();
const mockApiFetchPaged = jest.fn();
let mockRole = 'superadmin';
jest.mock('@/lib/api', () => ({
  apiFetch: (...a: unknown[]) => mockApiFetch(...a),
  apiFetchPaged: (...a: unknown[]) => mockApiFetchPaged(...a),
  apiDownload: jest.fn(),
}));
jest.mock('@/lib/auth', () => ({ getUser: () => ({ role: mockRole, council_id: 'c1' }) }));
jest.mock('@/lib/client-store', () => ({ useAuthUser: () => ({ role: mockRole }) }));
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn() }) }));
jest.mock('@/components/ViewportProvider', () => ({ useIsMobile: () => false, useIsTableCompact: () => false }));
jest.mock('@/lib/chart-colors', () => {
  const actual = jest.requireActual('@/lib/chart-colors');
  return { ...actual, useChartColors: () => actual.CHART_LIGHT };
});

import UsersPage from '@/app/admin/users/page';
import InvitesPage from '@/app/admin/invites/page';
import IdentityQueuePage from '@/app/admin/identity/page';
import CompensationPage from '@/app/admin/compensation/page';

// Stored names are written as escapes: this file holds no Thai script. "Phaetthayasapha" and "Somchai".
const COUNCIL_TH = 'แพทยสภา';
const NAME_TH = 'สมชาย';
const THAI = /[฀-๿]/;
const STACKED = [/[฀-๿][^/]* \/ [^/฀-๿]*[A-Za-z]{3,}/, /[A-Za-z]{3,}[^/฀-๿]* \/ [^/]*[฀-๿]/];

const councils = [{ id: 'c1', code: 'TMC', name_th: COUNCIL_TH, name_en: 'Medical Council' }];
const specialties = [{ id: 's1', council_id: 'c1', code: 'IM', name_th: NAME_TH, name_en: 'Internal Medicine' }];
const slots = [{ role: 'physician', capacity: 10, used: 2, remaining: 8 }, { role: 'admin', capacity: 5, used: 1, remaining: 4 }];
const user = {
  id: 'u1', role: 'physician', can_audit: true, full_name_th: NAME_TH, full_name_en: 'Somchai', status: 'active',
  council_id: 'c1', position: 'resident', specialties: { name_th: NAME_TH, name_en: 'Internal Medicine' },
};
const ROUTES: Record<string, unknown> = {
  '/admin/councils': councils,
  '/admin/specialties': specialties,
  '/admin/auditor-requests': [{ id: 'r1', email: 'a@example.test', created_at: '2026-11-01T00:00:00Z', full_name_th: NAME_TH, full_name_en: 'Somchai' }],
  '/admin/slots': slots,
  '/admin/council-slots': [{ council_id: 'c1', code: 'TMC', name_th: COUNCIL_TH, name_en: 'Medical Council', slots }],
  '/admin/usage-settings': { standard_limit_usd: 0.5, auditor_standard_limit_usd: 0.5, api_budget_pool_usd: 50, total_used_usd: 1, comp_rate_thb: 500, comp_cap_cles: 3 },
  '/admin/invites': [{ id: 'i1', email: 'b@example.test', role: 'physician', council_id: 'c1', status: 'pending', expires_at: '2026-12-10T03:00:00Z', accepted_at: null, created_at: '2026-12-01T03:00:00Z', email_sent_at: '2026-12-01T03:00:00Z', can_audit: true }],
  '/admin/identity-queue': { verifications: [{ id: 'v1', professional_id: 'p-12345678', method: 'national_id_license', status: 'pending', national_id_last4: '1234', license_number: '55555', license_check_status: 'verified', license_check_source: 'stub', submitted_at: '2026-12-01T03:00:00Z', professionals: { full_name_th: NAME_TH, full_name_en: 'Somchai' } }] },
  '/admin/payouts': { n: 1, rate_thb_per_cle: 500, cap_cles: 3, recipients: [{ physician_id: 'p1', name: NAME_TH, pseudonym: 'P-001', completed_cles: 2, outstanding_thb: 1000, paid_thb: 0, has_payment_info: false }] },
  '/admin/compensation': { rate_thb_per_cle: 500, cap_cles: 3, n: 1, total_thb: 1000, recipients: [{ physician: 'P-001', completed_cles: 2, amount_thb: 1000 }] },
};

beforeEach(() => {
  mockRole = 'superadmin';
  mockApiFetch.mockReset().mockImplementation((url: string) => Promise.resolve(ROUTES[url.split('?')[0]] ?? null));
  mockApiFetchPaged.mockReset().mockResolvedValue({ items: [user], total: 1 });
  Element.prototype.scrollIntoView = jest.fn();
});

// Every piece of interface text: text nodes and the attributes a reader meets, outside stored content.
function interfaceText(root: HTMLElement): string[] {
  const out: string[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.parentElement?.closest('[data-content]')) out.push(n.nodeValue ?? '');
  }
  root.querySelectorAll('[aria-label], [title], [placeholder], [alt]').forEach((el) => {
    if (el.closest('[data-content]')) return;
    for (const a of ['aria-label', 'title', 'placeholder', 'alt']) out.push(el.getAttribute(a) ?? '');
  });
  return out;
}

const PAGES: [string, () => React.ReactElement, { en: string; th: RegExp }][] = [
  ['users', () => <UsersPage />, { en: 'Showing 1 of 1', th: /^แสดง 1 จาก 1$/ }],
  ['invites', () => <InvitesPage />, { en: 'Revoke', th: /^เพิกถอน$/ }],
  ['identity', () => <IdentityQueuePage />, { en: 'Licence found, name matches', th: /^ยืนยัน$/ }],
  ['compensation', () => <CompensationPage />, { en: 'Mark paid', th: /^บันทึกการจ่าย$/ }],
];

describe.each(PAGES)('%s page', (_name, page, probe) => {
  it('English: no Thai script outside stored content', async () => {
    document.documentElement.lang = 'en';
    const { container } = render(page());
    expect(await screen.findByText(probe.en)).toBeInTheDocument();
    expect(interfaceText(container).filter((s) => THAI.test(s))).toEqual([]);
    // The stored Thai name is still shown, as stored.
    expect(container.querySelector('[data-content]')).not.toBeNull();
  });

  it('Thai: one language per label, no stacked pair', async () => {
    document.documentElement.lang = 'th';
    const { container } = render(page());
    expect(await screen.findByText(probe.th)).toBeInTheDocument();
    expect(interfaceText(container).filter((s) => STACKED.some((re) => re.test(s)))).toEqual([]);
  });
});

test('users: the account-status chips follow the language', async () => {
  document.documentElement.lang = 'en';
  const { unmount } = render(<UsersPage />);
  expect(await screen.findByRole('button', { name: 'Active' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Deactivated' })).toBeInTheDocument();
  unmount();
  document.documentElement.lang = 'th';
  render(<UsersPage />);
  expect(await screen.findByRole('button', { name: 'ใช้งาน' })).toBeInTheDocument();
});

test('compensation: an admin reads the pseudonymized report, with THB in English', async () => {
  mockRole = 'admin';
  document.documentElement.lang = 'en';
  const { container } = render(<CompensationPage />);
  expect(await screen.findByText('Recipients')).toBeInTheDocument();
  expect(screen.getAllByText('THB 1,000').length).toBeGreaterThan(0);
  expect(interfaceText(container).filter((s) => THAI.test(s))).toEqual([]);
});

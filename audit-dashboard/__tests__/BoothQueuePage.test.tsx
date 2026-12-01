import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { BoothQueueItem } from '@/lib/types';

const mockApiFetchPaged = jest.fn();
jest.mock('@/lib/api', () => ({ apiFetchPaged: (...a: unknown[]) => mockApiFetchPaged(...a) }));
jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a>,
}));

import BoothQueuePage from '@/app/auditor/booth/page';

// What the reader meets apart from stored content ([data-content]): the text, and the attributes that name things.
function interfaceText(root: HTMLElement = document.body): string {
  const copy = root.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('[data-content]').forEach((el) => el.remove());
  const attrs = [...copy.querySelectorAll('*')].flatMap((el) =>
    ['aria-label', 'title', 'placeholder', 'alt'].map((a) => el.getAttribute(a) ?? ''));
  return [copy.textContent ?? '', ...attrs].join(' ');
}
const THAI = /[\u0E00-\u0E7F]/;
const english = () => document.documentElement.setAttribute('lang', 'en');
afterEach(() => document.documentElement.removeAttribute('lang'));

const item = (id: string, th: string, audited: boolean): BoothQueueItem => ({
  id, played_on: '2026-11-20', audited,
  case: { case_id: `case-${id}`, teaser: { th, en: `${th} (en)` } },
});
const served = (items: BoothQueueItem[], total = items.length) => ({ items, total });

beforeEach(() => mockApiFetchPaged.mockReset());

describe('booth case-study queue', () => {
  it('lists the first page in the order served, each linking to its study, with the audited badge and the count', async () => {
    mockApiFetchPaged.mockResolvedValueOnce(served([item('b', 'ชายอายุ 58 ปี', false), item('a', 'หญิงอายุ 30 ปี', true)]));
    render(<BoothQueuePage />);
    const newest = await screen.findByRole('link', { name: /ชายอายุ 58 ปี/ });
    expect(mockApiFetchPaged).toHaveBeenCalledWith('/auditor/booth?page=1');
    const rows = screen.getAllByRole('listitem');
    expect(rows.map((r) => r.querySelector('a')?.getAttribute('href'))).toEqual(['/auditor/booth/b', '/auditor/booth/a']);
    expect(newest).toHaveTextContent('รอประเมิน');
    expect(screen.getByRole('link', { name: /หญิงอายุ 30 ปี/ })).toHaveTextContent('ให้คะแนนแล้ว');
    expect(screen.getByText('2 การเล่น')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'หน้า' })).not.toBeInTheDocument();
    expect(screen.getByText(/^ฝึกให้คะแนน ไม่นับในงานวิจัยนำร่อง/)).toBeInTheDocument();
    // The teaser is stored content in the reader's language; the date counts the Buddhist year for a Thai reader.
    expect(screen.getByText('ชายอายุ 58 ปี')).toHaveAttribute('data-content');
    expect(screen.queryByText('ชายอายุ 58 ปี (en)')).not.toBeInTheDocument();
    expect(newest).toHaveTextContent('เล่นเมื่อ 20/11/2569');
  });

  it('pages through every play with Previous and Next, showing the total', async () => {
    mockApiFetchPaged
      .mockResolvedValueOnce(served([item('p1', 'หน้าแรก', false)], 120))
      .mockResolvedValueOnce(served([item('p2', 'หน้าสอง', false)], 120))
      .mockResolvedValueOnce(served([item('p3', 'หน้าสาม', true)], 120))
      .mockResolvedValueOnce(served([item('p2', 'หน้าสอง', false)], 120));
    render(<BoothQueuePage />);
    await screen.findByRole('link', { name: /หน้าแรก/ });
    expect(screen.getByText('120 การเล่น · หน้า 1 จาก 3')).toBeInTheDocument();
    const previous = () => screen.getByRole('button', { name: 'หน้าที่แล้ว' });
    const next = () => screen.getByRole('button', { name: 'หน้าถัดไป' });
    expect(within(screen.getByRole('navigation', { name: 'หน้า' })).getByText('หน้า 1 จาก 3')).toBeInTheDocument();
    expect(previous()).toBeDisabled();

    next().focus();
    fireEvent.click(next());
    await screen.findByRole('link', { name: /หน้าสอง/ });
    expect(document.activeElement).toHaveTextContent('120 การเล่น · หน้า 2 จาก 3');
    fireEvent.click(next());
    await screen.findByRole('link', { name: /หน้าสาม/ });
    expect(within(screen.getByRole('navigation', { name: 'หน้า' })).getByText('หน้า 3 จาก 3')).toBeInTheDocument();
    expect(next()).toBeDisabled();
    fireEvent.click(previous());
    await screen.findByRole('link', { name: /หน้าสอง/ });
    expect(mockApiFetchPaged.mock.calls.map(([path]) => path)).toEqual(
      ['/auditor/booth?page=1', '/auditor/booth?page=2', '/auditor/booth?page=3', '/auditor/booth?page=2']);
  });

  it('says so when there is nothing to study', async () => {
    mockApiFetchPaged.mockResolvedValueOnce(served([]));
    render(<BoothQueuePage />);
    expect(await screen.findByText('ยังไม่มีกรณีศึกษาจากบูธ')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('a failed load is an error with a Retry, never an empty queue', async () => {
    mockApiFetchPaged.mockResolvedValueOnce({ items: [], total: 0, failed: true })
      .mockResolvedValueOnce(served([item('a', 'หญิงอายุ 30 ปี', false)]));
    render(<BoothQueuePage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('โหลดกรณีศึกษาไม่สำเร็จ');
    expect(screen.queryByText(/ยังไม่มีกรณีศึกษาจากบูธ/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'ลองใหม่' }));
    expect(await screen.findByRole('link', { name: /หญิงอายุ 30 ปี/ })).toBeInTheDocument();
    expect(mockApiFetchPaged.mock.calls.map(([path]) => path)).toEqual(['/auditor/booth?page=1', '/auditor/booth?page=1']);
  });
});

describe('booth case-study queue in English', () => {
  it('reads in English: the intro, the count, the badges, the pager and the English teaser', async () => {
    english();
    mockApiFetchPaged.mockResolvedValueOnce(served([item('b', 'ชายอายุ 58 ปี', false), item('a', 'หญิงอายุ 30 ปี', true)], 120));
    render(<BoothQueuePage />);
    const newest = await screen.findByRole('link', { name: /ชายอายุ 58 ปี \(en\)/ });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Booth case studies$/);
    expect(screen.getByText('Practice scoring, not counted in the pilot. Score blind, then compare with the demo score.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '← Queue' })).toHaveAttribute('href', '/auditor/queue');
    expect(screen.getByText('ชายอายุ 58 ปี (en)')).toHaveAttribute('data-content');
    expect(newest).toHaveTextContent('Played 20/11/2026');
    expect(newest).toHaveTextContent('To score');
    expect(screen.getByRole('link', { name: /หญิงอายุ 30 ปี/ })).toHaveTextContent('Scored');
    expect(screen.getByText('120 plays · Page 1 of 3')).toBeInTheDocument();
    const pager = within(screen.getByRole('navigation', { name: 'Pages' }));
    expect(pager.getByRole('button', { name: 'Previous page' })).toBeDisabled();
    expect(pager.getByRole('button', { name: 'Next page' })).toBeEnabled();
    expect(interfaceText()).not.toMatch(THAI);
  });

  it('counts one play in the singular, and says empty and failed in English', async () => {
    english();
    mockApiFetchPaged.mockResolvedValueOnce(served([item('a', 'หญิงอายุ 30 ปี', false)]));
    const one = render(<BoothQueuePage />);
    expect(await screen.findByText('1 play')).toBeInTheDocument();
    one.unmount();
    mockApiFetchPaged.mockResolvedValueOnce(served([]));
    const none = render(<BoothQueuePage />);
    expect(screen.getByRole('status')).toHaveTextContent(/^Loading…$/);
    expect(await screen.findByText('No booth case studies yet.')).toBeInTheDocument();
    none.unmount();
    mockApiFetchPaged.mockResolvedValueOnce({ items: [], total: 0, failed: true });
    render(<BoothQueuePage />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/^Could not load the case studies\.Retry$/);
    expect(interfaceText()).not.toMatch(THAI);
  });
});

// /admin/booth: BoothCard (its own suite), the leaderboard of every scored play, and the internal JSON export.
// What has to be RIGHT on the leaderboard: the rows arrive ranked and are shown in that order (the rank on this
// page is the rank the visitor was told); every row is shown, with the count; a participant reads "Participant #042" as on
// the kiosk; the By case view picks a case by its Thai teaser; a board that never loaded says so, and a refresh
// that fails keeps the last board. The export goes to the one path that writes its audit row.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { BoothStanding, BoothStandings } from '@/lib/types';

const mockApiFetch = jest.fn();
const mockApiDownload = jest.fn();
const mockToast = jest.fn();
let mockMobile = false;
jest.mock('@/lib/api', () => ({
  apiFetch: (...a: unknown[]) => mockApiFetch(...a),
  apiDownload: (...a: unknown[]) => mockApiDownload(...a),
}));
const mockRouter = { push: jest.fn() };
jest.mock('next/navigation', () => ({ useRouter: () => mockRouter }));
jest.mock('@/components/Overlays', () => ({ toast: (...a: unknown[]) => mockToast(...a) }));
jest.mock('@/components/ViewportProvider', () => ({ useIsMobile: () => mockMobile }));
jest.mock('@/components/BoothCard', () => ({ BoothCard: () => <section data-testid="booth-card" /> }));

import BoothPage from '@/app/admin/booth/page';
import { BoothLeaderboard, REFRESH_MS } from '@/components/BoothLeaderboard';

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

const row = (rank: number, tag: number, score: number, raw: number, case_id: string | null, scored_at: string): BoothStanding =>
  ({ rank, tag, score, raw, case_id, case_version: case_id ? 'v3' : null, scored_at });

// The server's order. Tag 120 is listed before tag 7 on purpose: the page must keep it.
const OVERALL = [
  row(1, 42, 87.4, 61.2, 'cap-adult', '2026-11-24T07:05:00Z'),
  row(2, 120, 71.6, 54.0, 'cap-adult', '2026-11-24T06:40:00Z'),
  row(3, 7, 71.6, 54.0, 'dka-teen', '2026-11-24T06:52:00Z'),
];
const STANDINGS: BoothStandings = {
  event_code: 'NFCME-2026', steps: 5, generated_at: '2026-11-24T07:06:00Z', total: 3,
  overall: OVERALL,
  cases: [
    { case_id: 'cap-adult', version: 'v3', teaser: { th: 'ชายวัย 52 ปี มีไข้และไอมา 3 วัน', en: 'A 52-year-old man with fever and cough for 3 days' },
      rows: [row(1, 42, 87.4, 61.2, 'cap-adult', '2026-11-24T07:05:00Z'), row(2, 120, 71.6, 54.0, 'cap-adult', '2026-11-24T06:40:00Z')] },
    { case_id: 'dka-teen', version: null, teaser: null, rows: [row(1, 7, 71.6, 54.0, 'dka-teen', '2026-11-24T06:52:00Z')] },
    { case_id: 'stroke-elder', version: 'v1', teaser: { th: 'หญิงวัย 78 ปี แขนขาซีกขวาอ่อนแรง', en: 'A 78-year-old woman with right-sided weakness' }, rows: [] },
  ],
};

function wire(...answers: unknown[]) {
  // Each GET of the standings takes the next answer; the last one repeats.
  let i = 0;
  mockApiFetch.mockImplementation((path: string) => {
    if (path !== '/admin/booth/standings') return Promise.resolve({ error: `unexpected ${path}` });
    const a = answers[Math.min(i, answers.length - 1)];
    i += 1;
    return Promise.resolve(a);
  });
}
const reads = () => mockApiFetch.mock.calls.filter(([p]) => p === '/admin/booth/standings').length;
const bodyRows = (table: HTMLElement) => within(table).getAllByRole('row').slice(1);

let visibility: DocumentVisibilityState = 'visible';
beforeAll(() => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
});

beforeEach(() => {
  mockApiFetch.mockReset();
  mockApiDownload.mockReset();
  mockToast.mockReset();
  mockRouter.push.mockReset();
  mockMobile = false;
  visibility = 'visible';
  localStorage.setItem('clics_user', JSON.stringify({ id: 'u1', role: 'superadmin', email: 's@x' }));
});
afterEach(() => { jest.useRealTimers(); });

describe('/admin/booth page', () => {
  it('sends anyone but a superadmin to /home', async () => {
    localStorage.setItem('clics_user', JSON.stringify({ id: 'u2', role: 'admin', email: 'a@x' }));
    wire(STANDINGS);
    render(<BoothPage />);
    expect(mockRouter.push).toHaveBeenCalledWith('/home');
    await act(async () => {});   // let the leaderboard's read settle inside act
  });

  it('holds the event settings, the leaderboard and the export, marked internal', async () => {
    wire(STANDINGS);
    render(<BoothPage />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('โหมดบูธ');
    expect(screen.getByTestId('booth-card')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /กระดานคะแนน/ })).toBeInTheDocument();
    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export ข้อมูลบูท (JSON)' })).toBeInTheDocument();
    expect(screen.getByText('ใช้ภายในเท่านั้น')).toBeInTheDocument();
  });

  it('exports from /admin/booth/export.json under the server\'s file name', async () => {
    wire(STANDINGS);
    mockApiDownload.mockResolvedValue({});
    render(<BoothPage />);
    await screen.findByTestId('booth-updated');   // the event code comes with the board
    fireEvent.click(screen.getByRole('button', { name: 'Export ข้อมูลบูท (JSON)' }));
    await waitFor(() => expect(mockApiDownload).toHaveBeenCalledTimes(1));
    const [path, name] = mockApiDownload.mock.calls[0];
    expect(path).toBe('/admin/booth/export.json');
    expect(name).toMatch(/^clics-booth-NFCME-2026-\d{4}-\d{2}-\d{2}\.json$/);
    expect(mockToast).not.toHaveBeenCalled();
  });

  it('a second press while exporting is ignored, and a failure is said in a toast', async () => {
    wire(STANDINGS);
    let land!: (v: unknown) => void;
    mockApiDownload.mockReturnValue(new Promise((res) => { land = res; }));
    render(<BoothPage />);
    const btn = screen.getByRole('button', { name: 'Export ข้อมูลบูท (JSON)' });
    btn.focus();
    fireEvent.click(btn);
    await waitFor(() => expect(btn).toHaveAttribute('aria-disabled', 'true'));
    expect(btn).toHaveTextContent('กำลังส่งออก…');
    expect(btn).toHaveFocus();
    fireEvent.click(btn);
    expect(mockApiDownload).toHaveBeenCalledTimes(1);
    await act(async () => { land({ error: 'Download failed (status 503).' }); });
    expect(mockToast).toHaveBeenCalledWith('Download failed (status 503).', 'error');
    expect(btn).not.toHaveAttribute('aria-disabled');
  });
});

describe('leaderboard — overall', () => {
  it('shows every row in the server\'s order, with the count, the player, both scores, the case and Bangkok time', async () => {
    wire(STANDINGS);
    render(<BoothLeaderboard />);
    const table = await screen.findByRole('table');
    expect(screen.getByTestId('booth-row-count')).toHaveTextContent('3 แถว');
    const rows = bodyRows(table);
    expect(rows).toHaveLength(3);
    // Not re-sorted: #120 stays above #7 although both scored 71.6.
    expect(rows.map((r) => within(r).getAllByRole('cell')[1].textContent)).toEqual([
      'หมายเลขผู้เข้าร่วม 042', 'หมายเลขผู้เข้าร่วม 120', 'หมายเลขผู้เข้าร่วม 007',
    ]);
    const first = within(rows[0]).getAllByRole('cell').map((c) => c.textContent);
    expect(first).toEqual(['1', 'หมายเลขผู้เข้าร่วม 042', '87ดิบ 61.2', 'cap-adult', '24 พ.ย. 14:05']);
    expect(screen.getByTestId('booth-updated')).toHaveTextContent('อัปเดต 14:06 น.');
  });

  it('in a five-step event a row shows the tier points of its path (ADR 0016), and the raw score that breaks a tie beside it', async () => {
    const tiered = [
      { ...row(1, 42, 100, 48, 'cap-adult', '2026-11-24T07:05:00Z'), tier_path: 'BBBBB' },
      { ...row(2, 120, 90, 61, 'cap-adult', '2026-11-24T06:40:00Z'), tier_path: 'BBBBR' },
      { ...row(3, 7, 90, 50, 'dka-teen', '2026-11-24T06:52:00Z'), tier_path: 'RBBBB' },
    ];
    wire({ ...STANDINGS, overall: tiered });
    render(<BoothLeaderboard />);
    const rows = bodyRows(await screen.findByRole('table'));
    expect(rows.map((r) => within(r).getAllByRole('cell')[2].textContent)).toEqual(['100ดิบ 48.0', '90ดิบ 61.0', '90ดิบ 50.0']);
  });

  it('hands the loaded board to the page (the export names its file by the event code)', async () => {
    wire(STANDINGS);
    const onLoad = jest.fn();
    render(<BoothLeaderboard onLoad={onLoad} />);
    await waitFor(() => expect(onLoad).toHaveBeenCalledWith(STANDINGS));
  });

  it('an event with no scored play says so, with a zero count', async () => {
    wire({ ...STANDINGS, total: 0, overall: [], cases: [] });
    render(<BoothLeaderboard />);
    expect(await screen.findByText('ยังไม่มีการเล่นที่ได้คะแนน')).toBeInTheDocument();
    expect(screen.getByTestId('booth-row-count')).toHaveTextContent('0 แถว');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('on a phone the rows are a list, not a sideways-scrolling table', async () => {
    mockMobile = true;
    wire(STANDINGS);
    render(<BoothLeaderboard />);
    const list = await screen.findByRole('list', { name: 'กระดานคะแนนรวม' });
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('หมายเลขผู้เข้าร่วม 042');
    expect(items[0]).toHaveTextContent('cap-adult 24 พ.ย. 14:05');
    expect(items[0]).toHaveTextContent('87');
  });
});

describe('leaderboard — tabs and the case picker', () => {
  async function byCase() {
    wire(STANDINGS);
    render(<BoothLeaderboard />);
    await screen.findByRole('table');
    fireEvent.click(screen.getByRole('tab', { name: 'รายเคส' }));
  }

  it('three tabs with one tab stop; Overall is selected first', async () => {
    wire(STANDINGS);
    render(<BoothLeaderboard />);
    const tabs = within(await screen.findByRole('tablist', { name: 'มุมมองกระดานคะแนน' })).getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['รวมทุกเคส', 'รายวัน', 'รายเคส']);
    expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
    expect(tabs.map((t) => t.tabIndex)).toEqual([0, -1, -1]);
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', tabs[0].id);
  });

  it('arrows move between the tabs, show the view and take focus with them', async () => {
    wire(STANDINGS);
    render(<BoothLeaderboard />);
    const list = await screen.findByRole('tablist');
    const [overall, perDay, perCase] = within(list).getAllByRole('tab');
    overall.focus();
    fireEvent.keyDown(list, { key: 'ArrowRight' });
    expect(perDay).toHaveFocus();
    expect(perDay).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('radiogroup', { name: 'เลือกวัน' })).toBeInTheDocument();
    fireEvent.keyDown(list, { key: 'ArrowRight' });
    expect(perCase).toHaveFocus();
    expect(perCase).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('radiogroup', { name: 'เลือกเคส' })).toBeInTheDocument();
    fireEvent.keyDown(list, { key: 'ArrowRight' });   // wraps
    expect(overall).toHaveFocus();
    fireEvent.keyDown(list, { key: 'Enter' });        // not an arrow: nothing moves
    expect(overall).toHaveAttribute('aria-selected', 'true');
  });

  it('By case: the picker names each case by its Thai teaser and id, the first is chosen, and its board has no case column', async () => {
    await byCase();
    const picker = screen.getByRole('radiogroup', { name: 'เลือกเคส' });
    const radios = within(picker).getAllByRole('radio');
    expect(radios).toHaveLength(3);
    expect(radios[0]).toHaveTextContent('ชายวัย 52 ปี มีไข้และไอมา 3 วัน');
    expect(within(radios[0]).getByText('ชายวัย 52 ปี มีไข้และไอมา 3 วัน')).toHaveAttribute('data-content');
    expect(radios[0]).not.toHaveTextContent('A 52-year-old man');
    expect(radios[0]).toHaveTextContent('cap-adult v3');
    expect(radios[0]).toHaveTextContent('2 แถว');
    // A case no longer in the pool has no teaser to show.
    expect(radios[1]).toHaveTextContent('เคสที่ถอดออกจากชุดแล้ว');
    expect(radios[1]).toHaveTextContent('dka-teen');
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false']);
    expect(radios.map((r) => r.tabIndex)).toEqual([0, -1, -1]);

    // ui/table names its scroll region (the focusable wrapper), and the table sits inside it.
    const table = within(screen.getByRole('region', { name: 'กระดานคะแนนเคส cap-adult' })).getByRole('table');
    expect(within(table).getAllByRole('columnheader')).toHaveLength(4);
    expect(bodyRows(table)).toHaveLength(2);
    expect(screen.getByTestId('booth-row-count')).toHaveTextContent('2 แถว');
  });

  it('choosing another case shows its board; arrows choose too; an empty case says so', async () => {
    await byCase();
    const picker = screen.getByRole('radiogroup');
    const radios = within(picker).getAllByRole('radio');
    fireEvent.click(radios[1]);
    expect(radios[1]).toHaveAttribute('aria-checked', 'true');
    const table = within(screen.getByRole('region', { name: /dka-teen/ })).getByRole('table');
    expect(bodyRows(table).map((r) => within(r).getAllByRole('cell')[1].textContent)).toEqual(['หมายเลขผู้เข้าร่วม 007']);

    radios[1].focus();
    fireEvent.keyDown(picker, { key: 'ArrowDown' });
    expect(radios[2]).toHaveFocus();
    expect(radios[2]).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('เคสนี้ยังไม่มีการเล่นที่ได้คะแนน')).toBeInTheDocument();
    expect(screen.getByTestId('booth-row-count')).toHaveTextContent('0 แถว');
  });

  it('an event with no cases says so in the By case view', async () => {
    wire({ ...STANDINGS, cases: [] });
    render(<BoothLeaderboard />);
    await screen.findByRole('table');
    fireEvent.click(screen.getByRole('tab', { name: 'รายเคส' }));
    expect(screen.getByText('งานนี้ยังไม่มีเคส')).toBeInTheDocument();
  });
});

describe('leaderboard — loading, errors and refresh', () => {
  it('a board that never loaded says what failed and offers Retry', async () => {
    wire({ error: 'Could not read the booth standings — try again', httpStatus: 502 }, STANDINGS);
    render(<BoothLeaderboard />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('โหลดกระดานคะแนนไม่สำเร็จ');
    expect(alert).toHaveTextContent('Could not read the booth standings — try again');
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    fireEvent.click(within(alert).getByRole('button', { name: 'ลองใหม่' }));
    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('a body without the lists is a failure, not an empty board', async () => {
    wire({ event_code: 'X' });
    render(<BoothLeaderboard />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/^โหลดกระดานคะแนนไม่สำเร็จลองใหม่$/);
  });

  it('says it is loading until the first answer', () => {
    mockApiFetch.mockReturnValue(new Promise(() => {}));
    render(<BoothLeaderboard />);
    expect(screen.getByRole('status')).toHaveTextContent('กำลังโหลดกระดานคะแนน…');
  });

  it('refreshes every 60 s while the tab is visible, and keeps the last board when a refresh fails', async () => {
    jest.useFakeTimers();
    const later = { ...STANDINGS, generated_at: '2026-11-24T07:07:00Z' };
    wire(STANDINGS, later, { error: 'boom' });
    render(<BoothLeaderboard />);
    expect(await screen.findByTestId('booth-updated')).toHaveTextContent('อัปเดต 14:06 น.');
    expect(reads()).toBe(1);

    await act(async () => { jest.advanceTimersByTime(REFRESH_MS); });
    expect(reads()).toBe(2);
    expect(screen.getByTestId('booth-updated')).toHaveTextContent('อัปเดต 14:07 น.');

    await act(async () => { jest.advanceTimersByTime(REFRESH_MS); });
    expect(reads()).toBe(3);
    expect(screen.getByText(/^รีเฟรชไม่สำเร็จ/).closest('[role="status"]')).toHaveAttribute('data-kind', 'notice');
    // The last good board stays.
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByTestId('booth-updated')).toHaveTextContent('อัปเดต 14:07 น.');
  });

  it('skips the refresh while the tab is hidden, and catches up on coming back', async () => {
    jest.useFakeTimers();
    wire(STANDINGS);
    render(<BoothLeaderboard />);
    await screen.findByTestId('booth-updated');
    visibility = 'hidden';
    await act(async () => { jest.advanceTimersByTime(REFRESH_MS * 3); });
    expect(reads()).toBe(1);
    visibility = 'visible';
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(reads()).toBe(2);
    // Back again within the minute: no extra read.
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(reads()).toBe(2);
  });

  it('stops refreshing once it leaves the page', async () => {
    jest.useFakeTimers();
    wire(STANDINGS);
    const { unmount } = render(<BoothLeaderboard />);
    await screen.findByTestId('booth-updated');
    unmount();
    await act(async () => { jest.advanceTimersByTime(REFRESH_MS * 2); });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(reads()).toBe(1);
  });
});

describe('leaderboard — by day (a prize for each day\'s top player)', () => {
  // Bangkok days: the 24th runs to 16:59:59Z, the 25th starts at 17:00Z. The server's order, as it ranks the event.
  const SPREAD = [
    row(1, 42, 87.4, 61.2, 'cap-adult', '2026-11-24T07:05:00Z'),
    row(2, 120, 71.6, 54.0, 'cap-adult', '2026-11-25T02:40:00Z'),
    row(3, 7, 71.6, 54.0, 'dka-teen', '2026-11-25T03:52:00Z'),
    row(4, 9, 60.2, 50.0, 'dka-teen', '2026-11-24T16:59:00Z'),
    row(5, 11, 55.0, 48.0, 'cap-adult', '2026-11-24T17:00:00Z'),
  ];
  async function byDay() {
    wire({ ...STANDINGS, generated_at: '2026-11-25T05:00:00Z', total: SPREAD.length, overall: SPREAD });
    render(<BoothLeaderboard />);
    await screen.findByRole('table');
    fireEvent.click(screen.getByRole('tab', { name: 'รายวัน' }));
  }

  it('lists the event\'s days newest first, marks today, and shows the newest day ranked from 1', async () => {
    await byDay();
    const radios = within(screen.getByRole('radiogroup', { name: 'เลือกวัน' })).getAllByRole('radio');
    expect(radios.map((r) => r.textContent)).toEqual([
      'พุธ 25 พ.ย. · วันนี้3 แถว',
      'อังคาร 24 พ.ย.2 แถว',
    ]);
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false']);
    const table = within(screen.getByRole('region', { name: 'กระดานคะแนน พุธ 25 พ.ย.' })).getByRole('table');
    // #011 scored at Bangkok midnight, so it is the 25th's, not the 24th's.
    expect(bodyRows(table).map((r) => within(r).getAllByRole('cell').slice(0, 2).map((c) => c.textContent))).toEqual([
      ['1', 'หมายเลขผู้เข้าร่วม 120'],
      ['2', 'หมายเลขผู้เข้าร่วม 007'],
      ['3', 'หมายเลขผู้เข้าร่วม 011'],
    ]);
  });

  it('choosing another day shows that day\'s ranking, its top player first', async () => {
    await byDay();
    const radios = within(screen.getByRole('radiogroup', { name: 'เลือกวัน' })).getAllByRole('radio');
    fireEvent.click(radios[1]);
    expect(radios[1]).toHaveAttribute('aria-checked', 'true');
    const table = within(screen.getByRole('region', { name: 'กระดานคะแนน อังคาร 24 พ.ย.' })).getByRole('table');
    expect(bodyRows(table).map((r) => within(r).getAllByRole('cell').slice(0, 2).map((c) => c.textContent))).toEqual([
      ['1', 'หมายเลขผู้เข้าร่วม 042'],
      ['2', 'หมายเลขผู้เข้าร่วม 009'],
    ]);
    expect(screen.getByTestId('booth-row-count')).toHaveTextContent('2 แถว');
  });

  it('an event with no scored play says so', async () => {
    wire({ ...STANDINGS, total: 0, overall: [], cases: [] });
    render(<BoothLeaderboard />);
    await screen.findByText('ยังไม่มีการเล่นที่ได้คะแนน');
    fireEvent.click(screen.getByRole('tab', { name: 'รายวัน' }));
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
    expect(screen.getByText('ยังไม่มีการเล่นที่ได้คะแนน')).toBeInTheDocument();
  });
});

describe('/admin/booth in English', () => {
  it('the page, the board and its three views read in English', async () => {
    english();
    wire({ ...STANDINGS, generated_at: '2026-11-24T07:06:00Z' });
    render(<BoothPage />);
    const table = await screen.findByRole('table');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Booth Mode$/);
    expect(screen.getByText('Switch the booth, set its window and cases, and follow every scored play.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export booth data (JSON)' })).toBeInTheDocument();
    expect(screen.getByText('Internal use only')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Leaderboard' })).toBeInTheDocument();
    expect(screen.getByTestId('booth-updated')).toHaveTextContent(/^Updated 14:06$/);
    expect(screen.getByTestId('booth-row-count')).toHaveTextContent(/^3 rows$/);
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Rank', 'Participant', 'Score (raw)', 'Case', 'Scored']);
    expect(within(bodyRows(table)[0]).getAllByRole('cell').map((c) => c.textContent)).toEqual(
      ['1', 'Participant #042', '87raw 61.2', 'cap-adult', '24 Nov 14:05']);
    const tabs = within(screen.getByRole('tablist', { name: 'Leaderboard view' })).getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['Overall', 'By day', 'By case']);

    fireEvent.click(tabs[1]);
    const days = within(screen.getByRole('radiogroup', { name: 'Choose a day' })).getAllByRole('radio');
    expect(days.map((r) => r.textContent)).toEqual(['Tue 24 Nov · Today3 rows']);
    expect(screen.getByRole('region', { name: 'Leaderboard for Tue 24 Nov' })).toBeInTheDocument();

    fireEvent.click(tabs[2]);
    const cases = within(screen.getByRole('radiogroup', { name: 'Choose a case' })).getAllByRole('radio');
    expect(within(cases[0]).getByText('A 52-year-old man with fever and cough for 3 days')).toHaveAttribute('data-content');
    expect(cases[0]).toHaveTextContent('2 rows');
    expect(cases[1]).toHaveTextContent('Retired case');
    expect(cases[1]).toHaveTextContent(/1 row$/);
    expect(screen.getByRole('region', { name: 'Leaderboard for cap-adult' })).toBeInTheDocument();
    fireEvent.click(cases[2]);
    expect(screen.getByText('No scored play in this case yet.')).toBeInTheDocument();
    expect(interfaceText()).not.toMatch(THAI);
  });

  it('on a phone the English list names the participant on one piece of line each', async () => {
    english();
    mockMobile = true;
    wire(STANDINGS);
    render(<BoothLeaderboard />);
    const list = await screen.findByRole('list', { name: 'Overall leaderboard' });
    expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent('Participant #042cap-adult 24 Nov 14:05');
    expect(interfaceText()).not.toMatch(THAI);
  });

  it('says loading, failed, a failed refresh and the empty boards in English', async () => {
    english();
    jest.useFakeTimers();
    wire({ httpStatus: 502 }, { ...STANDINGS, total: 0, overall: [], cases: [] }, { error: 'boom' });
    render(<BoothLeaderboard />);
    expect(screen.getByRole('status')).toHaveTextContent(/^Loading the leaderboard…$/);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/^Could not load the leaderboard\.Retry$/);
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('No scored play yet.')).toBeInTheDocument();
    expect(screen.getByTestId('booth-row-count')).toHaveTextContent(/^0 rows$/);
    fireEvent.click(screen.getByRole('tab', { name: 'By case' }));
    expect(screen.getByText('This event has no cases.')).toBeInTheDocument();
    await act(async () => { jest.advanceTimersByTime(REFRESH_MS); });
    expect(screen.getByText('Could not refresh. The board below is the last one that loaded.').closest('[role="status"]')).toHaveTextContent('boom');
    expect(interfaceText()).not.toMatch(THAI);
  });
});

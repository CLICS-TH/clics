import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { BoothStudy } from '@/lib/types';
import { PIS7_RUBRIC } from '@/lib/pis7-rubric';
import { pis7Conclusion } from '@/lib/pis7-delta';

const mockApiFetch = jest.fn();
const mockToast = jest.fn();
const mockRadar = jest.fn();
jest.mock('@/lib/api', () => ({ apiFetch: (...a: unknown[]) => mockApiFetch(...a) }));
jest.mock('next/navigation', () => ({ useParams: () => ({ id: 'play-1' }) }));
jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a>,
}));
jest.mock('@/components/Overlays', () => ({ toast: (msg: unknown, ...a: unknown[]) => mockToast(jest.requireActual('./fixtures/worded-toast').worded(msg), ...a) }));
jest.mock('@/components/TranscriptView', () => ({
  TranscriptView: ({ messages }: { messages: { content: string }[] }) => (
    <div data-testid="transcript">{messages.map((m) => m.content).join('|')}</div>
  ),
}));
jest.mock('@/components/Pis7Radar', () => ({
  Pis7Radar: (props: Record<string, unknown>) => { mockRadar(props); return <div data-testid="radar" />; },
}));

import BoothStudyPage from '@/app/auditor/booth/[id]/page';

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

const PLAY = { id: 'play-1', played_on: '2026-11-20', case: { case_id: 'chest-pain-01', teaser: { th: 'ชายอายุ 58 ปี เจ็บหน้าอก', en: 'A 58-year-old man with chest pain' } } };
const MESSAGES = [{ role: 'physician' as const, content: 'คำตอบที่หนึ่ง' }, { role: 'assistant' as const, content: 'คำตอบกลับ' }];
const BLIND: BoothStudy = { state: 'blind', play: PLAY, messages: MESSAGES };
const MINE = { d1: 3, d2: 4, d3: 2, d4: 3, d5: 4, d6: 3, d7: 2 };
const AUDIT = { ...MINE, composite: 61.43, created_at: '2026-11-21T08:00:00Z' };
const DEMO = { d1: 4, d2: 4, d3: 3, d4: 3, d5: 3, d6: 4, d7: 3, composite: 68.57 };
const REVEALED: BoothStudy = { state: 'revealed', play: PLAY, messages: MESSAGES, audit: AUDIT, demo: DEMO };

const submitButton = () => screen.getByRole('button', { name: /^(ให้คะแนนให้ครบทุกหมวด|ส่งคะแนน|Score all 7 domains|Submit score)$/ });
// DomainScorer names a domain in the reader's language.
const named = (d: { th: string; en: string }) => `${document.documentElement.lang === 'en' ? d.en : d.th} (0–5)`;
function pick(d: { th: string; en: string }, level: number) {
  fireEvent.click(within(screen.getByRole('radiogroup', { name: named(d) })).getByRole('radio', { name: new RegExp(`^${level} — `) }));
}
const scoreAll = (s: Record<string, number>) => PIS7_RUBRIC.forEach((d) => pick(d, s[d.key]));
const posts = () => mockApiFetch.mock.calls.filter(([, init]) => init?.method === 'POST');

beforeEach(() => {
  mockApiFetch.mockReset();
  mockToast.mockReset();
  mockRadar.mockReset();
});

describe('blind scoring', () => {
  it('shows the transcript and nothing of the demo score', async () => {
    mockApiFetch.mockResolvedValueOnce(BLIND);
    render(<BoothStudyPage />);
    expect(await screen.findByTestId('transcript')).toHaveTextContent('คำตอบที่หนึ่ง|คำตอบกลับ');
    expect(mockApiFetch).toHaveBeenCalledWith('/auditor/booth/play-1');
    expect(screen.getByText(PLAY.case.teaser.th)).toHaveAttribute('data-content');
    expect(screen.queryByText(PLAY.case.teaser.en)).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('Demo score');
    // The intro names the demo score to say it is hidden; no label carries a number for it.
    expect(document.body).not.toHaveTextContent(/คะแนนสาธิต \d/);
    expect(document.body).not.toHaveTextContent('คะแนนรวม:');
    expect(screen.queryByTestId('radar')).not.toBeInTheDocument();
    expect(mockRadar).not.toHaveBeenCalled();
  });

  it('keeps Submit disabled until all seven domains are set', async () => {
    mockApiFetch.mockResolvedValueOnce(BLIND);
    render(<BoothStudyPage />);
    await screen.findByTestId('transcript');
    expect(submitButton()).toBeDisabled();
    PIS7_RUBRIC.slice(0, 6).forEach((d) => pick(d, 3));
    expect(submitButton()).toBeDisabled();
    pick(PIS7_RUBRIC[6], 3);
    expect(submitButton()).toBeEnabled();
    expect(submitButton()).toHaveTextContent('ส่งคะแนน');
  });
});

describe('submit', () => {
  it('posts exactly the seven domains and reveals the radar against the demo score', async () => {
    mockApiFetch.mockResolvedValueOnce(BLIND).mockResolvedValueOnce(REVEALED);
    render(<BoothStudyPage />);
    await screen.findByTestId('transcript');
    scoreAll(MINE);
    fireEvent.click(submitButton());

    expect(await screen.findByTestId('radar')).toBeInTheDocument();
    const [[path, init]] = posts();
    expect(path).toBe('/auditor/booth/play-1/audit');
    expect(JSON.parse(String(init.body))).toEqual(MINE);
    expect(Object.keys(JSON.parse(String(init.body)))).toEqual(['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7']);

    const props = mockRadar.mock.calls.at(-1)[0];
    expect(props.label).toBe('คะแนนสาธิต');
    expect(props.ai).toEqual(DEMO);
    expect(props.human).toEqual(AUDIT);
    expect(screen.getByText(pis7Conclusion(DEMO, AUDIT, 'th', { th: 'คะแนนสาธิต', en: 'the demo score' }))).toBeInTheDocument();
    expect(screen.getByText('คะแนนรวม: คุณ 61.4 · คะแนนสาธิต 68.6 · ต่างกัน -7.1')).toBeInTheDocument();
    expect(screen.getByText('บันทึกแล้ว')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'ส่งคะแนน' })).not.toBeInTheDocument();
    expect(mockApiFetch).toHaveBeenCalledTimes(2);
  });

  it('on 409 re-reads the study and reveals it', async () => {
    mockApiFetch
      .mockResolvedValueOnce(BLIND)
      .mockResolvedValueOnce({ error: 'Already audited', code: 'booth_already_audited', httpStatus: 409 })
      .mockResolvedValueOnce(REVEALED);
    render(<BoothStudyPage />);
    await screen.findByTestId('transcript');
    scoreAll(MINE);
    fireEvent.click(submitButton());

    expect(await screen.findByTestId('radar')).toBeInTheDocument();
    expect(mockApiFetch).toHaveBeenNthCalledWith(3, '/auditor/booth/play-1');
    expect(mockToast).toHaveBeenCalledWith('คุณให้คะแนนกรณีนี้ไปแล้ว', 'info');
  });

  it('toasts a failed submit and keeps the scores editable', async () => {
    mockApiFetch.mockResolvedValueOnce(BLIND).mockResolvedValueOnce({ error: 'Could not save the audit — try again', httpStatus: 502 });
    render(<BoothStudyPage />);
    await screen.findByTestId('transcript');
    scoreAll(MINE);
    fireEvent.click(submitButton());

    await waitFor(() => expect(mockToast).toHaveBeenCalledWith('Could not save the audit — try again', 'error'));
    expect(submitButton()).toBeEnabled();
    expect(screen.queryByTestId('radar')).not.toBeInTheDocument();
  });
});

describe('an audited play reopens revealed', () => {
  it('shows the submitted scores, locked', async () => {
    mockApiFetch.mockResolvedValueOnce(REVEALED);
    render(<BoothStudyPage />);
    expect(await screen.findByTestId('radar')).toBeInTheDocument();
    const d1 = within(screen.getByRole('radiogroup', { name: named(PIS7_RUBRIC[0]) }));
    expect(d1.getByRole('radio', { name: /^3 — / })).toHaveAttribute('aria-checked', 'true');
    expect(d1.getByRole('radio', { name: /^3 — / })).toBeDisabled();
    expect(screen.getByText('61.4')).toBeInTheDocument();
  });
});

describe('load failures', () => {
  it('a 404 says the case study was not found, without a Retry', async () => {
    mockApiFetch.mockResolvedValueOnce({ error: 'Not found', code: 'booth_study_not_found', httpStatus: 404 });
    render(<BoothStudyPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('ไม่พบกรณีศึกษานี้');
    expect(screen.queryByRole('button', { name: 'ลองใหม่' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '← กลับ' })).toHaveAttribute('href', '/auditor/booth');
  });

  it('any other failure is an error with a Retry that re-reads in place', async () => {
    mockApiFetch.mockResolvedValueOnce({ error: 'Could not reach the booth audits — try again', httpStatus: 502 }).mockResolvedValueOnce(BLIND);
    render(<BoothStudyPage />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('โหลดกรณีศึกษาไม่สำเร็จ');
    expect(alert).toHaveTextContent('รายละเอียด: Could not reach the booth audits — try again');
    fireEvent.click(screen.getByRole('button', { name: 'ลองใหม่' }));
    expect(await screen.findByTestId('transcript')).toBeInTheDocument();
    expect(mockApiFetch).toHaveBeenCalledTimes(2);
  });

  it('a body that is not a study is a failure, never an empty scoring form', async () => {
    mockApiFetch.mockResolvedValueOnce({ state: 'revealed', play: PLAY, messages: MESSAGES });
    render(<BoothStudyPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('โหลดกรณีศึกษาไม่สำเร็จรายละเอียด: โหลดไม่สำเร็จ');
    expect(screen.queryByTestId('transcript')).not.toBeInTheDocument();
  });
});

describe('in English', () => {
  it('scores blind and reveals the comparison in English, the teaser shown as stored', async () => {
    english();
    mockApiFetch.mockResolvedValueOnce(BLIND).mockResolvedValueOnce(REVEALED);
    render(<BoothStudyPage />);
    await screen.findByTestId('transcript');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Score a booth case study$/);
    expect(screen.getByText('Practice scoring, not counted in the pilot. The demo score stays hidden until you submit.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '← Back' })).toHaveAttribute('href', '/auditor/booth');
    expect(screen.getByText(PLAY.case.teaser.en)).toHaveAttribute('data-content');
    expect(screen.queryByText(PLAY.case.teaser.th)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(/^PIS-7 scoring$/);
    expect(screen.getByText('Tap a 0–5 level per domain.')).toBeInTheDocument();
    expect(screen.getByText('Total')).toBeInTheDocument();
    expect(submitButton()).toHaveTextContent(/^Score all 7 domains$/);
    scoreAll(MINE);
    expect(submitButton()).toHaveTextContent(/^Submit score$/);
    fireEvent.click(submitButton());

    expect(await screen.findByTestId('radar')).toBeInTheDocument();
    expect(mockRadar.mock.calls.at(-1)[0].label).toBe('Demo score');
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent(/^PIS-7 by domain, vs the demo score$/);
    expect(screen.getByText('Total: You 61.4 · Demo score 68.6 · Difference -7.1')).toBeInTheDocument();
    expect(screen.getByText(pis7Conclusion(DEMO, AUDIT, 'en', { th: 'คะแนนสาธิต', en: 'the demo score' }))).toBeInTheDocument();
    expect(screen.getByText('Submitted')).toBeInTheDocument();
  });

  it('says a second submit, a missing study and a failed load in English', async () => {
    english();
    mockApiFetch
      .mockResolvedValueOnce(BLIND)
      .mockResolvedValueOnce({ error: 'Already audited', code: 'booth_already_audited', httpStatus: 409 })
      .mockResolvedValueOnce(REVEALED);
    const first = render(<BoothStudyPage />);
    await screen.findByTestId('transcript');
    scoreAll(MINE);
    fireEvent.click(submitButton());
    await waitFor(() => expect(mockToast).toHaveBeenCalledWith('You have already scored this case.', 'info'));
    await screen.findByTestId('radar');
    first.unmount();

    mockApiFetch.mockResolvedValueOnce({ error: 'Not found', httpStatus: 404 });
    const second = render(<BoothStudyPage />);
    expect(screen.getByRole('status')).toHaveTextContent(/^Loading…$/);
    expect(await screen.findByRole('alert')).toHaveTextContent(/^This case study could not be found\.← Back$/);
    second.unmount();

    mockApiFetch.mockResolvedValueOnce({ httpStatus: 502 });
    render(<BoothStudyPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/^Could not load this case study\.Detail: Could not load\.← BackRetry$/);
    expect(interfaceText()).not.toMatch(THAI);
  });
});

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';

const mockApiFetch = jest.fn();
const mockToast = jest.fn();
jest.mock('@/lib/api', () => ({ apiFetch: (...args: unknown[]) => mockApiFetch(...args) }));
jest.mock('@/components/Overlays', () => ({ toast: (msg: unknown, ...args: unknown[]) => mockToast(jest.requireActual('./fixtures/worded-toast').worded(msg), ...args) }));
jest.mock('@/components/PageIntro', () => ({ PageIntro: () => <div>Privacy review</div> }));
jest.mock('@/components/TranscriptView', () => ({
  TranscriptView: ({ messages }: { messages: { content: string }[] }) => <div>{messages.map(m => m.content).join('|')}</div>,
}));
jest.mock('@/components/ui/button', () => ({
  Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props}>{children}</button>,
}));
jest.mock('lucide-react', () => ({
  ShieldCheck: () => null, EyeOff: () => null, Scissors: () => null, Ban: () => null, ChevronDown: () => null,
}));

import PrivacyReviewPage from '@/app/admin/privacy/page';

beforeEach(() => {
  mockApiFetch.mockReset();
  mockToast.mockReset();
  document.documentElement.lang = 'th';
});

test('a failed transcript load stays visibly failed and cannot be reviewed as an empty transcript', async () => {
  mockApiFetch
    .mockResolvedValueOnce({ ples: [{ id: 'ple-1', ple_code: 'PLE-001', turn_count: 2, token_count: 50 }] })
    .mockRejectedValueOnce(new Error('transcript unavailable'));

  render(<PrivacyReviewPage />);
  fireEvent.click(await screen.findByText('PLE-001'));

  expect(await screen.findByRole('alert')).toHaveTextContent('โหลด transcript ไม่สำเร็จ กรุณาลองเปิดใหม่');
  expect(screen.getByRole('button', { name: /^ผ่าน$/ })).toBeDisabled();
  expect(mockToast).toHaveBeenCalledWith('โหลด transcript ไม่สำเร็จ', 'error');
  expect(mockApiFetch).toHaveBeenCalledTimes(2);
});

test('a complete transcript enables review decisions', async () => {
  mockApiFetch
    .mockResolvedValueOnce({ ples: [{ id: 'ple-1', ple_code: 'PLE-001', turn_count: 2, token_count: 50 }] })
    .mockResolvedValueOnce({ messages: [{ role: 'reflection', content: 'Saved reflection' }] });

  render(<PrivacyReviewPage />);
  fireEvent.click(await screen.findByText('PLE-001'));

  await waitFor(() => expect(screen.getByText('Saved reflection')).toBeInTheDocument());
  expect(screen.getByRole('button', { name: /^ผ่าน$/ })).toBeEnabled();
});

test('in English the page shows English only, and a stored note is marked as content', async () => {
  document.documentElement.lang = 'en';
  mockApiFetch
    .mockResolvedValueOnce({ ples: [{ id: 'ple-1', ple_code: 'PLE-001', turn_count: 2, token_count: 50, privacy_concern_open: true, privacy_concern_note: 'HN in turn 2' }] })
    .mockRejectedValueOnce(new Error('transcript unavailable'));

  const { container } = render(<PrivacyReviewPage />);
  expect(await screen.findByText('Reported by a rater')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Pending' })).toBeInTheDocument();
  expect(screen.getByText('2 turns · 50 tokens')).toBeInTheDocument();
  expect(screen.getByText('HN in turn 2')).toHaveAttribute('data-content');
  fireEvent.click(screen.getByText('PLE-001'));

  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the transcript. Reopen to retry.');
  expect(screen.getByRole('button', { name: /^Pass$/ })).toBeDisabled();
  expect(screen.getByPlaceholderText('e.g. HN visible in turn 3')).toBeInTheDocument();
  expect(mockToast).toHaveBeenCalledWith('Could not load the transcript', 'error');
  expect(container.textContent).not.toMatch(/[\u0E00-\u0E7F]/);
});

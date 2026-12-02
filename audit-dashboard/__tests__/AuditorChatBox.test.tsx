// AuditorChatBox: IME-safe Enter, scroll that respects reduced motion and a reader who scrolled up,
// and a discuss call that has a generous timeout and never re-sends on its own.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';

const mockApi = jest.fn();
jest.mock('@/lib/api', () => ({ apiFetch: (...a: unknown[]) => mockApi(...a), REQUEST_TIMEOUT_CODE: 'timeout' }));
jest.mock('@/components/Markdown', () => ({ Markdown: ({ children }: { children: string }) => <div>{children}</div> }));
jest.mock('@/components/AuditorUsageBar', () => ({ AuditorUsageBar: () => null }));

import { AuditorChatBox, DISCUSS_TIMEOUT_MS } from '@/components/AuditorChatBox';

const box = () => screen.getByLabelText(/คำถามถึง AI/) as HTMLTextAreaElement;
const discussCalls = () => mockApi.mock.calls.filter(([p]) => /\/discuss$/.test(p));

beforeEach(() => {
  mockApi.mockReset();
  mockApi.mockImplementation((path: string) =>
    Promise.resolve(/\/discussion$/.test(path) ? [] : { content: 'ตอบแล้ว' }));
  // jsdom has no layout and no Element.scrollTo
  Element.prototype.scrollTo = jest.fn() as unknown as typeof Element.prototype.scrollTo;
});

async function renderBox() {
  render(<AuditorChatBox pleId="p1" />);
  await act(async () => {});
}
function type(text: string) { fireEvent.change(box(), { target: { value: text } }); }

describe('Enter and IME composition', () => {
  it('plain Enter sends', async () => {
    await renderBox();
    type('ทำไม');
    await act(async () => { fireEvent.keyDown(box(), { key: 'Enter' }); });
    expect(discussCalls()).toHaveLength(1);
  });

  it('Enter that confirms an IME candidate (isComposing) does NOT send', async () => {
    await renderBox();
    type('สวัสดี');
    // React's synthetic onKeyDown reads isComposing from the native event.
    await act(async () => { fireEvent.keyDown(box(), { key: 'Enter', isComposing: true }); });
    expect(discussCalls()).toHaveLength(0);
    expect(box().value).toBe('สวัสดี');
  });

  it('keyCode 229 (browsers that fire keydown after composition ends) does NOT send', async () => {
    await renderBox();
    type('สวัสดี');
    await act(async () => { fireEvent.keyDown(box(), { key: 'Enter', keyCode: 229 }); });
    expect(discussCalls()).toHaveLength(0);
  });

  it('Shift+Enter is a newline, not a send', async () => {
    await renderBox();
    type('a');
    await act(async () => { fireEvent.keyDown(box(), { key: 'Enter', shiftKey: true }); });
    expect(discussCalls()).toHaveLength(0);
  });
});

// The Portal's Enter rule (physician-ui/public/js/ui.js enterSends), decided by the pointer per keypress.
describe('Enter rule: desktop vs coarse pointer', () => {
  const pointer = (coarse: boolean) => Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true,
    value: (q: string) => ({ matches: coarse && q === '(pointer: coarse)', media: q }) });
  afterEach(() => { Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: undefined }); });

  it('fine pointer: Enter sends once, Shift+Enter does not', async () => {
    pointer(false);
    await renderBox();
    type('ทำไม');
    await act(async () => { fireEvent.keyDown(box(), { key: 'Enter', shiftKey: true }); });
    expect(discussCalls()).toHaveLength(0);
    await act(async () => { fireEvent.keyDown(box(), { key: 'Enter' }); });
    expect(discussCalls()).toHaveLength(1);
  });

  it('coarse pointer (phone): Enter never sends; only the Send button does', async () => {
    pointer(true);
    await renderBox();
    type('ทำไม');
    await act(async () => { fireEvent.keyDown(box(), { key: 'Enter' }); });
    expect(discussCalls()).toHaveLength(0);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'ส่ง' })); });
    expect(discussCalls()).toHaveLength(1);
  });
});

describe('the request is unchanged', () => {
  it('POSTs exactly {message} to /discuss, whatever the surface', async () => {
    await renderBox();
    type('  ทำไม AI ให้คะแนนสูง  ');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'ส่ง' })); });
    const [path, opts] = discussCalls()[0];
    expect(path).toBe('/auditor/ples/p1/discuss');
    expect(opts.method).toBe('POST');
    expect(JSON.parse(opts.body)).toEqual({ message: 'ทำไม AI ให้คะแนนสูง' });
    expect(mockApi.mock.calls.filter(([p]) => /\/discussion$/.test(p))).toEqual([['/auditor/ples/p1/discussion']]);
  });

  it('Send is visible with an accessible name, and disabled while the box is empty', async () => {
    await renderBox();
    const send = screen.getByRole('button', { name: 'ส่ง' });
    expect(send).toBeDisabled();
    type('q');
    expect(send).toBeEnabled();
  });
});

describe('thinking indicator', () => {
  it('shows from send until the reply arrives, announced by one polite live region', async () => {
    let release!: (v: unknown) => void;
    mockApi.mockImplementation((path: string) =>
      /\/discussion$/.test(path) ? Promise.resolve([]) : new Promise((r) => { release = r; }));
    await renderBox();
    const live = () => document.querySelectorAll('[aria-live="polite"]');
    expect(live()).toHaveLength(1);
    const region = live()[0];
    expect(region).toHaveTextContent('');
    type('q');
    await act(async () => { fireEvent.keyDown(box(), { key: 'Enter' }); });
    expect(document.querySelector('[data-thinking]')).not.toBeNull();
    expect(live()).toHaveLength(1);
    expect(live()[0]).toBe(region);                       // the same node, not a fresh region per render
    expect(region).toHaveTextContent(/^กำลังคิด…$/);
    await act(async () => { release({ content: 'คำตอบ' }); });
    expect(document.querySelector('[data-thinking]')).toBeNull();
    expect(region).toHaveTextContent('');
  });
});

describe('Copy under each AI reply', () => {
  const writeText = jest.fn();
  beforeEach(() => {
    writeText.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  });

  it('one Copy per AI reply, none on the auditor\'s own messages; it copies that reply\'s text and says so', async () => {
    mockApi.mockImplementation((path: string) => Promise.resolve(/\/discussion$/.test(path)
      ? [{ role: 'auditor', content: 'คำถาม' }, { role: 'assistant', content: 'คำตอบแรก' }, { role: 'assistant', content: 'คำตอบสอง' }]
      : { content: 'x' }));
    await renderBox();
    const copies = screen.getAllByRole('button', { name: /คัดลอก/ });
    expect(copies).toHaveLength(2);
    await act(async () => { fireEvent.click(copies[1]); });
    expect(writeText).toHaveBeenCalledWith('คำตอบสอง');
    expect(copies[1]).toHaveTextContent('คัดลอกแล้ว');
  });

  it('a refused clipboard says the copy failed', async () => {
    writeText.mockRejectedValue(new Error('denied'));
    mockApi.mockImplementation((path: string) => Promise.resolve(/\/discussion$/.test(path) ? [{ role: 'assistant', content: 'a' }] : {}));
    await renderBox();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /คัดลอก/ })); });
    expect(screen.getByRole('button', { name: /คัดลอก/ })).toHaveTextContent('คัดลอกไม่สำเร็จ');
  });

  describe('the notice lasts two seconds and is announced', () => {
    const oneReply = () => mockApi.mockImplementation((path: string) =>
      Promise.resolve(/\/discussion$/.test(path) ? [{ role: 'assistant', content: 'a' }] : {}));
    const copyBtn = () => document.querySelector('[data-reply-copy]') as HTMLElement;
    const click = () => act(async () => { fireEvent.click(copyBtn()); });
    const advance = (ms: number) => act(() => { jest.advanceTimersByTime(ms); });
    beforeEach(() => { jest.useFakeTimers(); oneReply(); });
    afterEach(() => { jest.useRealTimers(); });

    it('Copied returns to Copy after 2s', async () => {
      await renderBox();
      await click();
      expect(copyBtn()).toHaveTextContent('คัดลอกแล้ว');
      advance(2000);
      expect(copyBtn()).toHaveTextContent(/^คัดลอก$/);
    });

    it('Copy failed returns to Copy after 2s too', async () => {
      writeText.mockRejectedValue(new Error('denied'));
      await renderBox();
      await click();
      expect(copyBtn()).toHaveTextContent('คัดลอกไม่สำเร็จ');
      advance(2000);
      expect(copyBtn()).toHaveTextContent(/^คัดลอก$/);
    });

    it('a second click restarts the 2s, so the first click\'s timer cannot cut it short', async () => {
      await renderBox();
      await click();
      advance(1500);
      await click();
      advance(1000);
      expect(copyBtn()).toHaveTextContent('คัดลอกแล้ว');
      advance(1000);
      expect(copyBtn()).toHaveTextContent(/^คัดลอก$/);
    });

    // React keeps timers of its own, so the count is not the signal: the reset timer itself must be cleared.
    it('unmounting clears the pending reset timer', async () => {
      const set = jest.spyOn(global, 'setTimeout');
      const clear = jest.spyOn(global, 'clearTimeout');
      render(<AuditorChatBox pleId="p1" />);
      await act(async () => {});
      await click();
      const i = set.mock.calls.findIndex(([, ms]) => ms === 2000);
      expect(i).toBeGreaterThanOrEqual(0);
      const id = set.mock.results[i].value;
      clear.mockClear();
      cleanup();
      expect(clear).toHaveBeenCalledWith(id);
      set.mockRestore(); clear.mockRestore();
    });

    it('a polite status beside the button announces Copied and Copy failed; the button keeps its name', async () => {
      await renderBox();
      const status = within(copyBtn().parentElement!).getByRole('status');
      expect(status).toHaveTextContent('');
      expect(copyBtn().contains(status)).toBe(false);
      await click();
      expect(status).toHaveTextContent(/^คัดลอกแล้ว$/);
      expect(screen.getByRole('button', { name: /คัดลอกแล้ว/ })).toHaveAccessibleName('คัดลอกแล้ว');
      advance(2000);
      expect(status).toHaveTextContent('');
      writeText.mockRejectedValue(new Error('denied'));
      await click();
      expect(status).toHaveTextContent(/^คัดลอกไม่สำเร็จ$/);
    });
  });
});

// Motion under prefers-reduced-motion: jsdom applies no CSS, so the class is the observable contract here.
it('the thinking dots pulse only when motion is allowed', async () => {
  mockApi.mockImplementation((path: string) =>
    /\/discussion$/.test(path) ? Promise.resolve([]) : new Promise(() => {}));
  await renderBox();
  type('q');
  await act(async () => { fireEvent.keyDown(box(), { key: 'Enter' }); });
  const dots = Array.from(document.querySelectorAll('[data-thinking] span span'));
  expect(dots).toHaveLength(3);
  for (const d of dots) {
    expect(d).toHaveClass('motion-safe:animate-pulse');
    expect(d).not.toHaveClass('animate-pulse');
  }
});

describe('scrolling', () => {
  const list = () => document.querySelector('.overflow-y-auto') as HTMLElement;
  const setGeometry = (el: HTMLElement, scrollHeight: number, scrollTop: number, clientHeight: number) => {
    Object.defineProperty(el, 'scrollHeight', { configurable: true, value: scrollHeight });
    Object.defineProperty(el, 'scrollTop', { configurable: true, value: scrollTop });
    Object.defineProperty(el, 'clientHeight', { configurable: true, value: clientHeight });
  };
  const mq = (reduce: boolean) => {
    Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true,
      value: (q: string) => ({ matches: reduce && /reduce/.test(q), media: q }) });
  };
  const scrollTo = () => Element.prototype.scrollTo as unknown as jest.Mock;

  it('scrolls the list (not the page) and smooths it by default', async () => {
    mq(false);
    await renderBox();
    scrollTo().mockClear();
    type('q');
    await act(async () => { fireEvent.keyDown(box(), { key: 'Enter' }); });
    expect(scrollTo()).toHaveBeenCalledWith(expect.objectContaining({ behavior: 'smooth' }));
  });

  it('prefers-reduced-motion: no smooth scrolling', async () => {
    mq(true);
    await renderBox();
    scrollTo().mockClear();
    type('q');
    await act(async () => { fireEvent.keyDown(box(), { key: 'Enter' }); });
    expect(scrollTo()).toHaveBeenCalled();
    expect(scrollTo().mock.calls.every(([o]) => o.behavior === 'auto')).toBe(true);
  });

  it('a throwing matchMedia falls back to a plain jump', async () => {
    Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: () => { throw new Error('x'); } });
    await renderBox();
    scrollTo().mockClear();
    type('q');
    await act(async () => { fireEvent.keyDown(box(), { key: 'Enter' }); });
    expect(scrollTo().mock.calls.every(([o]) => o.behavior === 'auto')).toBe(true);
  });

  it('does not yank a reader who scrolled up when the AI answers', async () => {
    mq(false);
    let release!: (v: unknown) => void;
    mockApi.mockImplementation((path: string) =>
      /\/discussion$/.test(path) ? Promise.resolve([]) : new Promise((r) => { release = r; }));
    await renderBox();
    type('q');
    await act(async () => { fireEvent.keyDown(box(), { key: 'Enter' }); });   // own message: follows
    // the reader scrolls up to re-read while the AI is thinking
    setGeometry(list(), 2000, 100, 500);
    fireEvent.scroll(list());
    scrollTo().mockClear();
    await act(async () => { release({ content: 'คำตอบ' }); });
    expect(await screen.findByText('คำตอบ')).toBeInTheDocument();
    expect(scrollTo()).not.toHaveBeenCalled();
  });

  it('follows again once the reader is back near the bottom, and the auditor\'s own send always follows', async () => {
    mq(false);
    await renderBox();
    setGeometry(list(), 2000, 100, 500);
    fireEvent.scroll(list());                       // scrolled up
    setGeometry(list(), 2000, 1450, 500);           // 50px from the bottom
    fireEvent.scroll(list());
    scrollTo().mockClear();
    type('q');
    await act(async () => { fireEvent.keyDown(box(), { key: 'Enter' }); });
    expect(scrollTo()).toHaveBeenCalled();
    // scrolled up again, then sending forces the view back down
    setGeometry(list(), 3000, 0, 500);
    fireEvent.scroll(list());
    scrollTo().mockClear();
    type('another');
    await act(async () => { fireEvent.keyDown(box(), { key: 'Enter' }); });
    expect(scrollTo()).toHaveBeenCalled();
  });

  it('tolerates a browser without Element.scrollTo', async () => {
    (Element.prototype as { scrollTo?: unknown }).scrollTo = undefined;
    mq(false);
    await renderBox();
    type('q');
    await expect(act(async () => { fireEvent.keyDown(box(), { key: 'Enter' }); })).resolves.not.toThrow();
  });
});

describe('loading the earlier discussion', () => {
  it('a failed load is an error with Retry, not an empty discussion', async () => {
    mockApi.mockImplementation((path: string) =>
      Promise.resolve(/\/discussion$/.test(path) ? { error: 'boom' } : { content: 'x' }));
    await renderBox();
    expect(screen.getByRole('alert')).toHaveTextContent(/^โหลดการสนทนาก่อนหน้าไม่สำเร็จ/);
    expect(screen.queryByText(/ถามได้ เช่น/)).toBeNull();           // the empty-state hint is NOT shown
  });

  it('a rejected load is an error too', async () => {
    mockApi.mockImplementation((path: string) =>
      /\/discussion$/.test(path) ? Promise.reject(new Error('x')) : Promise.resolve({ content: 'x' }));
    await renderBox();
    expect(screen.getByRole('alert')).toHaveTextContent(/^โหลดการสนทนาก่อนหน้าไม่สำเร็จ/);
  });

  it('Retry reloads, and a successful reload shows the history', async () => {
    let fail = true;
    mockApi.mockImplementation((path: string) => Promise.resolve(
      /\/discussion$/.test(path)
        ? (fail ? { error: 'boom' } : [{ role: 'auditor', content: 'คำถามเดิม' }])
        : { content: 'x' }));
    await renderBox();
    fail = false;
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /ลองใหม่|Retry/ })); });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('คำถามเดิม')).toBeInTheDocument();
    expect(mockApi.mock.calls.filter(([p]) => /\/discussion$/.test(p))).toHaveLength(2);
  });

  it('an empty history shows the empty hint, not an error', async () => {
    await renderBox();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText(/^ถามได้ เช่น/)).toBeInTheDocument();
  });
});

describe('discuss timeout', () => {
  it('passes a generous timeout: longer than the backend\'s ~100s ceiling', async () => {
    await renderBox();
    type('q');
    await act(async () => { fireEvent.keyDown(box(), { key: 'Enter' }); });
    const [, opts] = discussCalls()[0];
    expect(opts.timeoutMs).toBe(DISCUSS_TIMEOUT_MS);
    expect(DISCUSS_TIMEOUT_MS).toBeGreaterThan(100_000);
  });

  it('a timeout shows an alert that says the question may be saved, keeps the text, and never re-sends', async () => {
    mockApi.mockImplementation((path: string) =>
      Promise.resolve(/\/discussion$/.test(path) ? [] : { error: 'timed out', code: 'timeout' }));
    await renderBox();
    type('คำถามของฉัน');
    await act(async () => { fireEvent.keyDown(box(), { key: 'Enter' }); });
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('อาจถูกบันทึกไว้แล้ว');
    expect(alert).not.toHaveTextContent(/reload the page/i);   // one language at a time
    expect(box().value).toBe('คำถามของฉัน');          // nothing lost
    expect(discussCalls()).toHaveLength(1);           // and nothing re-sent on its own
    await new Promise((r) => setTimeout(r, 50));
    expect(discussCalls()).toHaveLength(1);
    expect(screen.queryByText(/กำลังคิด/)).toBeNull();   // not stuck "sending"
  });

  it('other failures keep the plain retry message; budget keeps its own', async () => {
    mockApi.mockImplementation((path: string) =>
      Promise.resolve(/\/discussion$/.test(path) ? [] : { error: 'x' }));
    await renderBox();
    type('q');
    await act(async () => { fireEvent.keyDown(box(), { key: 'Enter' }); });
    expect(await screen.findByRole('alert')).toHaveTextContent(/^ส่งไม่สำเร็จ กรุณาลองใหม่$/);
    mockApi.mockImplementation((path: string) =>
      Promise.resolve(/\/discussion$/.test(path) ? [] : { error: 'x', code: 'budget_exceeded' }));
    await act(async () => { fireEvent.keyDown(box(), { key: 'Enter' }); });
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/^ใช้โควตา AI ครบแล้ว/));
  });

  it('a thrown request is reported as a plain send failure', async () => {
    mockApi.mockImplementation((path: string) =>
      /\/discussion$/.test(path) ? Promise.resolve([]) : Promise.reject(new Error('boom')));
    await renderBox();
    type('q');
    await act(async () => { fireEvent.keyDown(box(), { key: 'Enter' }); });
    expect(await screen.findByRole('alert')).toHaveTextContent(/^ส่งไม่สำเร็จ กรุณาลองใหม่$/);
  });
});

// One language at a time: the same box read in English holds no Thai outside the stored messages, and an
// error raised before the reader switches language follows the switch.
describe('English mode', () => {
  const THAI = /[\u0E00-\u0E7F]/;
  beforeEach(() => document.documentElement.setAttribute('lang', 'en'));
  afterEach(() => document.documentElement.removeAttribute('lang'));

  it('names every control in English and marks the stored messages as content', async () => {
    mockApi.mockImplementation((path: string) => Promise.resolve(/\/discussion$/.test(path)
      ? [{ role: 'auditor', content: 'คำถาม' }, { role: 'assistant', content: 'คำตอบ' }]
      : { error: 'x', code: 'timeout' }));
    await renderBox();
    const en = screen.getByLabelText('Your question for the AI') as HTMLTextAreaElement;
    expect(en).toHaveAttribute('placeholder', 'Type your question…');
    expect(screen.getByRole('heading', { name: 'Discuss this evaluation with AI' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
    expect(screen.getByText('คำถาม')).toHaveAttribute('data-content');
    fireEvent.change(en, { target: { value: 'q' } });
    await act(async () => { fireEvent.keyDown(en, { key: 'Enter' }); });
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/^This is taking too long\./);
    expect(alert).not.toHaveTextContent(THAI);
    await act(async () => { document.documentElement.setAttribute('lang', 'th'); });
    expect(screen.getByRole('alert')).toHaveTextContent(/^ใช้เวลานานเกินไป/);
  });

  it('the empty hint and the thinking indicator are English', async () => {
    mockApi.mockImplementation((path: string) =>
      /\/discussion$/.test(path) ? Promise.resolve([]) : new Promise(() => {}));
    await renderBox();
    expect(screen.getByText(/^Ask e\.g\./)).not.toHaveTextContent(THAI);
    const en = screen.getByLabelText('Your question for the AI');
    fireEvent.change(en, { target: { value: 'q' } });
    await act(async () => { fireEvent.keyDown(en, { key: 'Enter' }); });
    expect(document.querySelector('[data-thinking]')).toHaveTextContent(/^Thinking…$/);
    expect(document.querySelector('[data-discussion-live]')).toHaveTextContent(/^Thinking…$/);
  });
});

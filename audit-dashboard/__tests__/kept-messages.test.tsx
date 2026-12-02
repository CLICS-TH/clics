// A message that is already on screen follows a language switch (PR #559 findings 4 and 5).
//
// What is kept in state or in a toast is the dictionary entry and its values (lib/i18n/text.ts), never the
// string it made, so each case here raises a message in Thai, switches to English while it shows, and reads
// the same element again. The same for the browser tab's title and the page description.
import { act, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Overlays, toast } from '@/components/Overlays';
import { DocumentMeta } from '@/components/DocumentMeta';
import { BoothCard } from '@/components/BoothCard';
import { apiFetch } from '@/lib/api';
import { setLang } from '@/lib/i18n/lang';
import { common } from '@/lib/i18n/messages/common';
import { shell } from '@/lib/i18n/messages/shell';
import { hasThai } from '@/lib/i18n/thai';
import { lt, remember, showText } from '@/lib/i18n/text';
import { useT } from '@/lib/i18n/use-t';

const realFetch = global.fetch;
beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('lang');
});
afterEach(() => { global.fetch = realFetch; });

const toEnglish = () => act(() => setLang('en'));
const toThai = () => act(() => setLang('th'));

describe('a toast on screen', () => {
  it('is drawn again in the new language, values and nested entries included', async () => {
    render(<Overlays />);
    act(() => { toast(lt(common.ui.saved), 'success'); });
    act(() => { toast(lt(common.ui.failed, { error: lt(common.apiError.network) }), 'error'); });
    expect(screen.getByRole('status')).toHaveTextContent(common.ui.saved.th);
    expect(screen.getByRole('alert')).toHaveTextContent(`ไม่สำเร็จ: ${common.apiError.network.th}`);

    toEnglish();
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(common.ui.saved.en));
    expect(screen.getByRole('alert')).toHaveTextContent(`Failed: ${common.apiError.network.en}`);
    expect(hasThai(screen.getByRole('alert').textContent ?? '')).toBe(false);

    toThai();
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(common.ui.saved.th));
  });

  it('leaves text this app did not word as it is', async () => {
    render(<Overlays />);
    act(() => { toast('column "x" does not exist', 'error'); });
    toEnglish();
    await waitFor(() => expect(document.documentElement.getAttribute('lang')).toBe('en'));
    expect(screen.getAllByRole('alert').some((el) => el.textContent?.includes('column "x" does not exist'))).toBe(true);
  });
});

// lib/api.ts hands its callers a plain string. A page keeps that string and draws it with show().
function Kept({ text }: { text: string }) {
  const { show } = useT();
  return <p data-testid="kept">{show(text)}</p>;
}

describe('an error from lib/api.ts, kept by a page as a string', () => {
  it('the client\'s own wording (a network failure) follows the switch', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('offline')) as unknown as typeof fetch;
    const res = await apiFetch<{ error?: string }>('/admin/stats');
    expect(res.error).toBe(common.apiError.network.th);
    render(<Kept text={res.error!} />);
    expect(screen.getByTestId('kept')).toHaveTextContent(common.apiError.network.th);
    toEnglish();
    await waitFor(() => expect(screen.getByTestId('kept')).toHaveTextContent(common.apiError.network.en));
  });

  it('the backend\'s stacked pair shows its other half after the switch', async () => {
    const pair = 'กรุณายืนยันให้ครบก่อนส่ง / Every pre-submit confirmation is required.';
    global.fetch = jest.fn().mockResolvedValue({
      ok: false, status: 400, json: async () => ({ error: pair }), text: async () => JSON.stringify({ error: pair }),
      headers: new Headers({ 'content-type': 'application/json' }),
    }) as unknown as typeof fetch;
    const res = await apiFetch<{ error?: string }>('/auditor/ples/1/score', { method: 'POST' });
    expect(res.error).toBe('กรุณายืนยันให้ครบก่อนส่ง');
    render(<Kept text={res.error!} />);
    toEnglish();
    await waitFor(() => expect(screen.getByTestId('kept')).toHaveTextContent('Every pre-submit confirmation is required.'));
    expect(hasThai(screen.getByTestId('kept').textContent ?? '')).toBe(false);
  });
});

describe('a message a page keeps in state', () => {
  it('BoothCard: the load error follows the switch', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('offline')) as unknown as typeof fetch;
    const { container } = render(<BoothCard />);
    await waitFor(() => expect(container).toHaveTextContent(common.apiError.network.th));
    toEnglish();
    await waitFor(() => expect(container).toHaveTextContent(common.apiError.network.en));
    expect(container).not.toHaveTextContent(common.apiError.network.th);
  });
});

describe('showText and remember', () => {
  it('nothing to show is the empty string, and an unremembered string is itself', () => {
    expect(showText(null, 'en')).toBe('');
    expect(showText(undefined, 'th')).toBe('');
    expect(showText('plain', 'en')).toBe('plain');
    expect(remember('', () => 'x')).toBe('');
    expect(showText('', 'en')).toBe('');
  });

  it('keeps a bounded number of remembered strings, the newest ones', () => {
    for (let i = 0; i < 320; i += 1) remember(`shown ${i}`, (lang) => `${lang} ${i}`);
    expect(showText('shown 0', 'en')).toBe('shown 0');
    expect(showText('shown 319', 'en')).toBe('en 319');
  });
});

describe('the browser tab title and the page description', () => {
  const description = () => document.head.querySelector('meta[name="description"]')?.getAttribute('content');

  afterEach(() => {
    document.title = '';
    document.head.querySelector('meta[name="description"]')?.remove();
  });

  it('are Thai on load in Thai and English after a switch, and Thai again after switching back', async () => {
    expect(shell.metaTitle.th).not.toBe(shell.metaTitle.en);
    expect(shell.metaDescription.th).not.toBe(shell.metaDescription.en);
    render(<DocumentMeta />);
    expect(document.title).toBe(shell.metaTitle.th);
    expect(description()).toBe(shell.metaDescription.th);

    toEnglish();
    await waitFor(() => expect(document.title).toBe(shell.metaTitle.en));
    expect(description()).toBe(shell.metaDescription.en);
    expect(hasThai(`${document.title} ${description()}`)).toBe(false);

    toThai();
    await waitFor(() => expect(document.title).toBe(shell.metaTitle.th));
    expect(description()).toBe(shell.metaDescription.th);
  });

  it('are English on load for a reader whose stored language is English', () => {
    setLang('en');
    render(<DocumentMeta />);
    expect(document.title).toBe(shell.metaTitle.en);
    expect(description()).toBe(shell.metaDescription.en);
  });

  it('are put back when the framework writes the server\'s Thai pair again (a route change)', async () => {
    setLang('en');
    const meta = document.createElement('meta');
    meta.name = 'description';
    meta.content = shell.metaDescription.th;
    document.head.append(meta);
    render(<DocumentMeta />);
    expect(description()).toBe(shell.metaDescription.en);
    document.title = shell.metaTitle.th;
    meta.content = shell.metaDescription.th;
    await waitFor(() => expect(document.title).toBe(shell.metaTitle.en));
    await waitFor(() => expect(description()).toBe(shell.metaDescription.en));
  });
});

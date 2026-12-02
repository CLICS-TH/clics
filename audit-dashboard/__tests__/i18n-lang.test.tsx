// The interface language (lib/i18n): the store on <html lang>, the pre-paint snippet, the dictionary reader,
// the label component and the profile menu's switch. The manual page's own buttons drive the same store
// (__tests__/manual.test.tsx).
import fs from 'fs';
import path from 'path';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BiLabel } from '@/components/BiLabel';
import { LangReady } from '@/components/LangReady';
import { LanguageToggle } from '@/components/Toggles';
import { format, pickStored } from '@/lib/i18n/format';
import { LANG_BOOT, LANG_KEY, LEGACY_LANG_KEY, PENDING_ATTR, langSnapshot, setLang } from '@/lib/i18n/lang';
import { shell } from '@/lib/i18n/messages/shell';
import { tNow, useT } from '@/lib/i18n/use-t';
import { clearSession } from '@/lib/auth';

const root = () => document.documentElement;
const boot = () => new Function(LANG_BOOT)();

beforeEach(() => {
  jest.useRealTimers();
  localStorage.clear();
  root().removeAttribute('lang');
  root().removeAttribute(PENDING_ATTR);
});

describe('LANG_BOOT, the pre-paint snippet (the real string)', () => {
  it('nothing stored: Thai, no attribute, nothing written', () => {
    boot();
    expect(langSnapshot()).toBe('th');
    expect(root().hasAttribute(PENDING_ATTR)).toBe(false);
    expect(localStorage.getItem(LANG_KEY)).toBeNull();
  });

  it('clics_lang=en: sets lang and hides the page until React is ready', () => {
    localStorage.setItem(LANG_KEY, 'en');
    boot();
    expect(root().getAttribute('lang')).toBe('en');
    expect(root().hasAttribute(PENDING_ATTR)).toBe(true);
  });

  it('clics_lang=th: a Thai reader never gets the pending attribute', () => {
    localStorage.setItem(LANG_KEY, 'th');
    boot();
    expect(root().getAttribute('lang')).toBeNull();
    expect(root().hasAttribute(PENDING_ATTR)).toBe(false);
  });

  // The tab title and the description are the snippet's to write, before the first paint: the server sends
  // neither, so an English reader never has a Thai title and the page never has two descriptions.
  describe('the tab title and the description', () => {
    const descriptions = () => [...document.querySelectorAll('meta[name="description"]')].map((m) => m.getAttribute('content'));
    beforeEach(() => {
      document.title = '';
      document.querySelectorAll('meta[name="description"]').forEach((m) => m.remove());
    });

    it('clics_lang=en: English, with one description', () => {
      localStorage.setItem(LANG_KEY, 'en');
      boot();
      expect(document.title).toBe(shell.metaTitle.en);
      expect(descriptions()).toEqual([shell.metaDescription.en]);
    });

    it('nothing stored, clics_lang=th, or storage refused: Thai, with one description', () => {
      boot();
      expect(document.title).toBe(shell.metaTitle.th);
      expect(descriptions()).toEqual([shell.metaDescription.th]);
      localStorage.setItem(LANG_KEY, 'th');
      boot();
      expect(descriptions()).toEqual([shell.metaDescription.th]);
      const refused = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('storage is off'); });
      document.title = '';
      boot();
      refused.mockRestore();
      expect(document.title).toBe(shell.metaTitle.th);
      expect(descriptions()).toEqual([shell.metaDescription.th]);
    });

    it('a description already in the head is rewritten, not joined by a second', () => {
      const meta = document.createElement('meta');
      meta.setAttribute('name', 'description');
      meta.setAttribute('content', shell.metaDescription.th);
      document.head.append(meta);
      localStorage.setItem(LANG_KEY, 'en');
      boot();
      expect(descriptions()).toEqual([shell.metaDescription.en]);
    });

    it('the server writes neither: app/layout.tsx exports no title and no description', () => {
      // Read from the source: a title in `metadata` is Thai in the HTML, and React writes it again on hydration.
      const src = fs.readFileSync(path.join(__dirname, '..', 'app', 'layout.tsx'), 'utf8');
      const block = /export const metadata: Metadata = \{([\s\S]*?)\};/.exec(src);
      expect(block).not.toBeNull();
      expect(block?.[1]).not.toMatch(/\b(title|description)\b/);
      expect(src).not.toMatch(/generateMetadata/);
    });
  });

  it('carries the manual-era key over once, when clics_lang is absent', () => {
    localStorage.setItem(LEGACY_LANG_KEY, 'en');
    boot();
    expect(localStorage.getItem(LANG_KEY)).toBe('en');
    expect(root().getAttribute('lang')).toBe('en');
  });

  it('never lets the old key override a stored clics_lang', () => {
    localStorage.setItem(LANG_KEY, 'th');
    localStorage.setItem(LEGACY_LANG_KEY, 'en');
    boot();
    expect(localStorage.getItem(LANG_KEY)).toBe('th');
    expect(langSnapshot()).toBe('th');
  });

  it('ignores an unknown stored value in either key', () => {
    localStorage.setItem(LANG_KEY, 'fr');
    localStorage.setItem(LEGACY_LANG_KEY, 'de');
    boot();
    expect(langSnapshot()).toBe('th');
    expect(localStorage.getItem(LANG_KEY)).toBe('fr');
  });

  it('shows the page after 4s even if no bundle ever runs', () => {
    jest.useFakeTimers();
    localStorage.setItem(LANG_KEY, 'en');
    boot();
    jest.advanceTimersByTime(3999);
    expect(root().hasAttribute(PENDING_ATTR)).toBe(true);
    jest.advanceTimersByTime(1);
    expect(root().hasAttribute(PENDING_ATTR)).toBe(false);
  });

  it('a storage that throws leaves the page Thai and visible', () => {
    const spy = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    expect(boot).not.toThrow();
    spy.mockRestore();
    expect(root().hasAttribute(PENDING_ATTR)).toBe(false);
  });
});

describe('LangReady', () => {
  it('lifts the pending attribute once the rendered language is the chosen one', async () => {
    localStorage.setItem(LANG_KEY, 'en');
    boot();
    render(<LangReady />);
    await waitFor(() => expect(root().hasAttribute(PENDING_ATTR)).toBe(false));
  });

  // A route under a loading.tsx boundary hydrates after the shell: its server-rendered Thai is still there.
  it('keeps the page hidden while interface text is still Thai, and stored content does not count', async () => {
    localStorage.setItem(LANG_KEY, 'en');
    boot();
    const stale = document.createElement('p');
    stale.textContent = 'กำลังโหลด…';
    const stored = document.createElement('p');
    stored.setAttribute('data-content', '');
    stored.textContent = 'นพ. สมชาย ใจดี';
    document.body.append(stale, stored);
    try {
      render(<LangReady />);
      await new Promise((r) => setTimeout(r, 80));
      expect(root().hasAttribute(PENDING_ATTR)).toBe(true);
      stale.textContent = 'Loading…';
      await waitFor(() => expect(root().hasAttribute(PENDING_ATTR)).toBe(false));
    } finally { stale.remove(); stored.remove(); }
  });

  // A streamed part waits undisplayed until it is swapped in, and the shell can hydrate before the document ends.
  it('keeps the page hidden for Thai that is not displayed yet, and until the document is parsed', async () => {
    localStorage.setItem(LANG_KEY, 'en');
    boot();
    const waiting = document.createElement('div');
    waiting.hidden = true;
    waiting.checkVisibility = () => false;
    waiting.textContent = 'ผู้ใช้ทั้งหมด';
    document.body.append(waiting);
    const state = jest.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
    try {
      render(<LangReady />);
      await new Promise((r) => setTimeout(r, 80));
      expect(root().hasAttribute(PENDING_ATTR)).toBe(true);
      waiting.remove();
      await new Promise((r) => setTimeout(r, 80));
      expect(root().hasAttribute(PENDING_ATTR)).toBe(true);
      state.mockReturnValue('interactive');
      await waitFor(() => expect(root().hasAttribute(PENDING_ATTR)).toBe(false));
    } finally { state.mockRestore(); waiting.remove(); }
  });

  // LANG_BOOT's 4 s fallback shows the page while a label is still Thai: the per-frame scan has nothing left to lift.
  it('stops scanning the document once the pending attribute is gone', async () => {
    localStorage.setItem(LANG_KEY, 'en');
    boot();
    const stale = document.createElement('p');
    stale.textContent = 'กำลังโหลด…';
    document.body.append(stale);
    const walk = jest.spyOn(document, 'createTreeWalker');
    try {
      render(<LangReady />);
      await new Promise((r) => setTimeout(r, 80));
      expect(walk.mock.calls.length).toBeGreaterThan(1);
      root().removeAttribute(PENDING_ATTR);
      await new Promise((r) => setTimeout(r, 40));
      const scans = walk.mock.calls.length;
      await new Promise((r) => setTimeout(r, 120));
      expect(walk.mock.calls.length).toBe(scans);
    } finally { walk.mockRestore(); stale.remove(); }
  });
});

describe('setLang', () => {
  it('writes the attribute and the shared key, and an unknown value means Thai', () => {
    setLang('en');
    expect(root().getAttribute('lang')).toBe('en');
    expect(localStorage.getItem(LANG_KEY)).toBe('en');
    setLang('xx' as 'th');
    expect(root().getAttribute('lang')).toBe('th');
    expect(localStorage.getItem(LANG_KEY)).toBe('th');
  });

  it('the choice survives sign-out', () => {
    setLang('en');
    localStorage.setItem('clics_token', 't');
    clearSession();
    expect(localStorage.getItem(LANG_KEY)).toBe('en');
    expect(localStorage.getItem('clics_token')).toBeNull();
  });
});

describe('format, tNow, pickStored', () => {
  const m = { th: 'สวัสดี {name} ({n})', en: 'Hello {name} ({n})' };
  it('fills placeholders and leaves an unknown one as written', () => {
    expect(format(m, 'th', { name: 'ก', n: 2 })).toBe('สวัสดี ก (2)');
    expect(format(m, 'en', { name: 'A' })).toBe('Hello A ({n})');
    expect(format(m, 'en')).toBe('Hello {name} ({n})');
  });
  it('tNow reads the language on the page at call time', () => {
    expect(tNow(shell.signOut)).toBe('ออกจากระบบ');
    setLang('en');
    expect(tNow(shell.signOut)).toBe('Sign out');
  });
  it('pickStored prefers the reader\'s language and falls back to the other', () => {
    expect(pickStored('th', 'ไทย', 'English')).toBe('ไทย');
    expect(pickStored('en', 'ไทย', 'English')).toBe('English');
    expect(pickStored('en', 'ไทย', null)).toBe('ไทย');
    expect(pickStored('th', '', 'English')).toBe('English');
    expect(pickStored('th', null, undefined)).toBe('');
  });
});

describe('BiLabel: one span, one language', () => {
  it('draws the dictionary entry in Thai, then in English after a switch', async () => {
    const { container } = render(<BiLabel m={shell.signOut} className="x" />);
    expect(container.innerHTML).toBe('<span class="x">ออกจากระบบ</span>');
    act(() => setLang('en'));
    await waitFor(() => expect(container.innerHTML).toBe('<span class="x">Sign out</span>'));
  });
});

describe('the language switch (profile menu row)', () => {
  function Probe() {
    const { lang } = useT();
    return <p data-testid="lang">{lang}</p>;
  }

  it('names the language in use, in that language, and switches on a press without a URL change', async () => {
    const href = window.location.href;
    render(<><LanguageToggle /><Probe /></>);
    const btn = screen.getByRole('button');
    expect(btn).toHaveTextContent('ภาษา: ไทย');
    expect(btn).toHaveAccessibleName('ภาษา: ไทย กดเพื่อเปลี่ยนเป็นภาษาอังกฤษ');
    expect(btn).toHaveAttribute('data-lang-switch', 'th');
    expect(btn.className).toContain('min-h-11');

    fireEvent.click(btn);
    await waitFor(() => expect(btn).toHaveTextContent('Language: English'));
    expect(btn).toHaveAccessibleName('Language: English. Switch to Thai');
    expect(screen.getByTestId('lang')).toHaveTextContent('en');
    expect(root().getAttribute('lang')).toBe('en');
    expect(localStorage.getItem(LANG_KEY)).toBe('en');
    expect(window.location.href).toBe(href);

    fireEvent.click(btn);
    await waitFor(() => expect(btn).toHaveTextContent('ภาษา: ไทย'));
    expect(localStorage.getItem(LANG_KEY)).toBe('th');
    expect(root().getAttribute('lang')).toBe('th');
  });
});

// WCAG 3.1.2: stored Thai shown inside an English page says it is Thai (lib/i18n/content.ts).
import { render, screen } from '@testing-library/react';
import { Markdown } from '@/components/Markdown';
import { TranscriptView } from '@/components/TranscriptView';
import { contentProps } from '@/lib/i18n/content';

afterEach(() => document.documentElement.removeAttribute('lang'));

describe('contentProps', () => {
  it('marks Thai text on an English page as Thai', () => {
    expect(contentProps('นพ. สมชาย ใจดี', 'en')).toEqual({ 'data-content': '', lang: 'th' });
    expect(contentProps('Dr Somchai (สมชาย)', 'en')).toEqual({ 'data-content': '', lang: 'th' });
  });

  it('adds no lang on a Thai page: the text inherits the page', () => {
    expect(contentProps('นพ. สมชาย ใจดี', 'th')).toEqual({ 'data-content': '' });
  });

  it('never guesses English: text with no Thai letters, a baht amount, or nothing, carries only the marker', () => {
    for (const text of ['Dr Somchai', 'P-014', '฿500', '', null, undefined]) {
      expect(contentProps(text, 'en')).toEqual({ 'data-content': '' });
      expect(contentProps(text, 'th')).toEqual({ 'data-content': '' });
    }
  });
});

describe('stored content on an English page', () => {
  const messages = [
    { role: 'physician', content: 'ผู้ป่วยชายอายุ 58 ปี' },
    { role: 'assistant', content: 'คำตอบภาษาไทย\n\nAn English paragraph.' },
  ];

  it('a Thai turn and a Thai Markdown block carry lang="th"; an English block carries none', () => {
    document.documentElement.setAttribute('lang', 'en');
    render(<TranscriptView messages={messages as never} />);
    expect(screen.getByText('ผู้ป่วยชายอายุ 58 ปี')).toHaveAttribute('lang', 'th');
    expect(screen.getByText('คำตอบภาษาไทย')).toHaveAttribute('lang', 'th');
    const english = screen.getByText('An English paragraph.');
    expect(english).toHaveAttribute('data-content');
    expect(english).not.toHaveAttribute('lang');
  });

  it('on a Thai page nothing carries lang', () => {
    const { container } = render(<Markdown>{'คำตอบภาษาไทย'}</Markdown>);
    expect(container.querySelector('[data-content]')).not.toBeNull();
    expect(container.querySelector('[lang]')).toBeNull();
  });
});

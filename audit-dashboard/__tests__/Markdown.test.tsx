// Markdown renders text an AI wrote. These run the REAL react-markdown (no mock) because the three rules
// are about what it actually emits: images are never rendered, headings never outrank h3, and tables
// and code scroll inside a labelled, focusable region. Link behaviour must not have changed.
import { render } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Markdown } from '@/components/Markdown';

const html = (md: string) => render(<Markdown>{md}</Markdown>).container;

describe('images', () => {
  it('a markdown image is never rendered or fetched — no <img>, no preload, no URL anywhere', () => {
    const c = html('before\n\n![x](https://evil.example/pixel.png)\n\nafter');
    expect(c.querySelector('img')).toBeNull();
    expect(c.textContent).toContain('before');
    expect(c.textContent).toContain('after');
    expect(c.innerHTML).not.toContain('evil.example');
    expect(document.head.innerHTML).not.toContain('evil.example');   // React 19 hoists <img> preloads here
  });

  it('keeps the image ALT text as plain text, so the words are not silently lost', () => {
    const c = html('ดู ![แผนภาพการไหลเวียน](https://evil.example/p.png) ประกอบ');
    const alt = c.querySelector('[data-md-img-alt]')!;
    expect(alt.tagName).toBe('SPAN');
    expect(alt.textContent).toBe('แผนภาพการไหลเวียน');
    expect(c.textContent).toContain('ดู แผนภาพการไหลเวียน ประกอบ');
    expect(c.querySelector('img')).toBeNull();
  });

  it('an image with no alt leaves nothing behind', () => {
    const c = html('![](https://evil.example/p.png)');
    expect(c.querySelector('[data-md-img-alt], img')).toBeNull();
    expect(c.innerHTML).not.toContain('evil.example');
  });

  it('raw HTML <img> is shown as inert text, not rendered', () => {
    const c = html('<img src="https://evil.example/y.png">');
    expect(c.querySelector('img')).toBeNull();
  });
});

describe('heading levels', () => {
  it('shifts so the highest level inside a reply is h3', () => {
    const c = html('# a\n\n## b\n\n### c\n\n#### d\n\n##### e\n\n###### f');
    expect(c.querySelector('h1, h2')).toBeNull();
    expect([...c.querySelectorAll('h3,h4,h5,h6')].map((h) => [h.tagName, h.textContent])).toEqual([
      ['H3', 'a'], ['H4', 'b'], ['H5', 'c'], ['H6', 'd'], ['H6', 'e'], ['H6', 'f'],
    ]);
  });

  it('headings keep the sans, semibold styling and carry no stray node attribute', () => {
    const h = html('# ชื่อเรื่อง').querySelector('h3')!;
    expect(h).toHaveClass('font-sans', 'font-semibold');
    expect(h).not.toHaveAttribute('node');
  });
});

describe('scroll groups', () => {
  it('a table sits in a focusable, labelled group (not a landmark region)', () => {
    const c = html('| a | b |\n|---|---|\n| 1 | 2 |');
    expect(c.querySelector('[role="region"]')).toBeNull();
    const region = c.querySelector('[role="group"]') as HTMLElement;
    expect(region).not.toBeNull();
    expect(region.getAttribute('tabindex')).toBe('0');
    expect(region.getAttribute('aria-label')).toBe('ตาราง');
    expect(region).toHaveClass('overflow-x-auto');
    expect(region.querySelector('table')).not.toBeNull();
    expect(region.querySelector('table')).not.toHaveAttribute('node');
    expect(c.querySelectorAll('th')).toHaveLength(2);
  });

  it('a code block is a focusable, labelled group', () => {
    const pre = html('```\nconst a = 1;\n```').querySelector('pre') as HTMLElement;
    expect(pre.getAttribute('role')).toBe('group');
    expect(pre.getAttribute('tabindex')).toBe('0');
    expect(pre.getAttribute('aria-label')).toBe('โค้ด');
    expect(pre).not.toHaveAttribute('node');
    expect(pre.textContent).toContain('const a = 1;');
  });

  it('inline code is not turned into a scroll group', () => {
    expect(html('use `x` here').querySelector('[role="group"]')).toBeNull();
  });
});

describe('language and stored content', () => {
  // Every text node of a reply sits inside data-content; the labels around a table and a code block do not.
  it('every block of a reply is stored content, and the scroll groups\' own labels are not', () => {
    const c = html('# หัวข้อ\n\nย่อหน้า `โค้ด` **หนา**\n\n- รายการ\n\n1. ลำดับ\n\n> อ้างอิง\n\n| ก | ข |\n|---|---|\n| ค | ง |\n\n```\nบล็อก\n```\n\n![ภาพ](https://x.example/a.png)');
    const walker = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
    const loose: string[] = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.nodeValue?.trim() && !n.parentElement?.closest('[data-content]')) loose.push(n.nodeValue);
    }
    expect(loose).toEqual([]);
    const groups = [...c.querySelectorAll('[role="group"][aria-label]')];
    expect(groups).toHaveLength(2);
    for (const g of groups) expect(g.hasAttribute('data-content') || g.parentElement?.closest('[data-content]')).toBeFalsy();
    expect(c.firstElementChild).not.toHaveAttribute('data-content');
  });

  it('in English the scroll groups are named in English', () => {
    document.documentElement.setAttribute('lang', 'en');
    try {
      const c = html('| a | b |\n|---|---|\n| 1 | 2 |\n\n```\nx\n```');
      expect(c.querySelector('div[role="group"]')!.getAttribute('aria-label')).toBe('Table');
      expect(c.querySelector('pre')!.getAttribute('aria-label')).toBe('Code');
    } finally {
      document.documentElement.removeAttribute('lang');
    }
  });
});

describe('links are unchanged', () => {
  it('still a plain anchor with its href, no added target or rel', () => {
    const a = html('[guideline](https://example.org/g)').querySelector('a')!;
    expect(a).toHaveAttribute('href', 'https://example.org/g');
    expect(a).not.toHaveAttribute('target');
    expect(a).not.toHaveAttribute('rel');
  });

  it('ordinary markdown still renders (bold, lists)', () => {
    const c = html('**b**\n\n- one\n- two');
    expect(c.querySelector('strong')?.textContent).toBe('b');
    expect(c.querySelectorAll('li')).toHaveLength(2);
  });
});

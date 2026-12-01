// Single-language display (DESIGN.md), held in place at the source: interface wording lives only in the
// dictionary (lib/i18n/messages/**), and every dictionary entry is one language per side. The rendered pages
// are checked in a browser by scripts/conventions/checks/dashboard-language.mjs.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { DICT } from '@/lib/i18n/dictionary';
import { hasThai, isStackedPair, THAI_RANGE } from '@/lib/i18n/thai';

const ROOT = join(__dirname, '..');

// The dictionary itself, in both languages.
const MESSAGES = 'lib/i18n/messages/';
// Data, not interface wording: the PIS-7 rubric (pinned byte for byte by the mirror tests) and the manual's
// generated text. Their renderers pick a language.
const DATA = ['lib/pis7-rubric.ts', 'lib/manual-content.ts'];

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sources(p);
    return /\.(tsx?|mjs|jsx?|css)$/.test(name) ? [relative(ROOT, p).split(sep).join('/')] : [];
  });
}
const FILES = ['app', 'components', 'lib'].flatMap((d) => sources(join(ROOT, d)));
const fileHasThai = (file: string) => hasThai(readFileSync(join(ROOT, file), 'utf8'));

describe('no Thai script outside the dictionary (comments included)', () => {
  it('finds the source tree', () => {
    expect(FILES.length).toBeGreaterThan(80);
    expect(FILES).toEqual(expect.arrayContaining(['app/layout.tsx', 'components/Sidebar.tsx', 'lib/labels.ts', ...DATA]));
  });

  it('every file is free of Thai, a dictionary area, or data', () => {
    const offenders = FILES.filter((f) => !f.startsWith(MESSAGES) && !DATA.includes(f) && fileHasThai(f));
    // Move the wording to lib/i18n/messages/<area>.ts and draw it with t().
    expect(offenders).toEqual([]);
  });
});

type Msg = { th: string; en: string };
const isMsg = (v: unknown): v is Msg =>
  !!v && typeof v === 'object' && typeof (v as Msg).th === 'string' && typeof (v as Msg).en === 'string';

// Every Msg in DICT with its path: area.key or area.group.key. Anything else in the tree is an error.
function entries(): { id: string; m: Msg }[] {
  const out: { id: string; m: Msg }[] = [];
  const bad: string[] = [];
  for (const [area, group] of Object.entries(DICT)) {
    for (const [key, v] of Object.entries(group as Record<string, unknown>)) {
      if (isMsg(v)) { out.push({ id: `${area}.${key}`, m: v }); continue; }
      for (const [k2, v2] of Object.entries((v ?? {}) as Record<string, unknown>)) {
        if (isMsg(v2)) out.push({ id: `${area}.${key}.${k2}`, m: v2 });
        else bad.push(`${area}.${key}.${k2}`);
      }
    }
  }
  if (bad.length) throw new Error(`not a Msg (one level of nesting only): ${bad.join(', ')}`);
  return out;
}
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((x) => x[1]).sort();

describe('the dictionary', () => {
  const all = entries();

  it('holds the areas and their entries', () => {
    expect(Object.keys(DICT)).toEqual(expect.arrayContaining(['shell', 'common', 'auth', 'home']));
    expect(all.length).toBeGreaterThan(150);
  });

  it('every entry has both sides filled', () => {
    expect(all.filter(({ m }) => !m.th.trim() || !m.en.trim()).map((e) => e.id)).toEqual([]);
  });

  it('no English side holds Thai script', () => {
    expect(all.filter(({ m }) => hasThai(m.en)).map((e) => e.id)).toEqual([]);
  });

  it('neither side is a stacked pair', () => {
    expect(all.filter(({ m }) => isStackedPair(m.th) || isStackedPair(m.en)).map((e) => e.id)).toEqual([]);
  });

  it('both sides carry the same placeholders', () => {
    expect(all.filter(({ m }) => placeholders(m.th).join() !== placeholders(m.en).join()).map((e) => e.id)).toEqual([]);
  });

  it('the stacked-pair rule catches both orders and lets one language through', () => {
    expect(isStackedPair('ยืนยัน / Confirm')).toBe(true);
    expect(isStackedPair('Confirm / ยืนยัน')).toBe(true);
    expect(isStackedPair('ไข้/ไอ')).toBe(false);
    expect(isStackedPair('จัดการ PLEs · QA')).toBe(false);
    expect(isStackedPair('$0.10 / $0.50')).toBe(false);
  });

  it('Thai script is letters and marks: the baht sign and Thai digits are symbols', () => {
    expect(hasThai('ก')).toBe(true);
    expect(hasThai('เ')).toBe(true);
    expect(hasThai('\u0E4E')).toBe(true);
    expect(hasThai('฿500')).toBe(false);
    expect(hasThai('๒๕๖๙')).toBe(false);
    expect(hasThai('Total PLEs')).toBe(false);
    // The browser scan reads this constant out of lib/i18n/thai.ts: it must stay a plain one-line string.
    expect(readFileSync(join(ROOT, 'lib/i18n/thai.ts'), 'utf8')).toContain(`export const THAI_RANGE = '${THAI_RANGE.replace(/\\/g, '\\\\')}';`);
  });
});

// Controls for the stacked-label detector (portal-language-detect.mjs): node --test scripts/conventions/portal-language.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as detect from './portal-language-detect.mjs';
const { stackedPair, stackedInText, latinOnly, latinPart, SAME_IN_BOTH } = detect;

// Thai that is one language: it holds Latin terms, slashes, key names or product names, and no translation.
const LEGITIMATE = [
  'เครดิต CPD / CME',
  'คะแนน PIS-7 ที่นับเป็นหน่วยกิตการศึกษาต่อเนื่อง',
  'ดู transcript',
  'PLE ของฉัน',
  'Enter ส่ง · Shift+Enter ขึ้นบรรทัด',
  'Shift+Enter ขึ้นบรรทัดใหม่ · Enter ส่ง',
  'AI · เต็ม',
  'Natural (CLE1/CLE3) — ปล่อยตามธรรมชาติ',
  'Socratic examiner (CLE2) — ถามนำตั้งแต่ต้น',
  'โหมดทดสอบ Pilot — โหมดสนทนา',
  'ถึงขีดจำกัดการใช้งาน AI แล้ว — ติดต่อผู้ดูแลระบบ',
  'CLICS — เริ่ม Professional Learning Episode',
  'สรุปผลการให้เหตุผลทางคลินิกและเครดิต CPD ของ Episode นี้',
  'แบบสอบถามสั้น ๆ ครั้งเดียว ประมาณ 10 นาที · ตอบหรือไม่ตอบก็ได้',
  'ใช้ได้บน Android / iPhone',
  '12 หน่วยกิต CME · ระดับดี',
  'เริ่ม Professional Learning Episode',
  'เวลา · 12:30',
  'คะแนนล่าสุด · 2 PLE',
];
// A Thai label with its English after a separator in the same string.
const FOLLOWED = [
  ['PLE ของฉัน / My PLEs', 'My PLEs'],
  ['ยกเลิก / Cancel', 'Cancel'],
  ['ตกลง / OK', 'OK'],
  ['ระบบ / System', 'System'],
  ['ดู transcript / View transcript', 'View transcript'],
  ['อ่านต่อในแชต / continue in the chat', 'continue in the chat'],
  ['ยินดีต้อนรับสู่โครงการนำร่อง · Welcome', 'Welcome'],
  ['เซสชันหมดอายุ — Session expired', 'Session expired'],
  ['ดู transcript\nView transcript', 'View transcript'],
  ['เลือกสภาวิชาชีพ / Pick your professional council.', 'Pick your professional council.'],
];
// [the Thai piece, the piece of text shown next to or under it]
const STACKED_OVER = [
  ['ดู transcript', 'View transcript'],
  ['PLE ของฉัน', 'My PLEs'],
  ['ยังทำงานอยู่', 'Still working…'],
  ['เข้าสู่ระบบ', 'Sign in'],
  ['ยกเลิก', 'Cancel'],
];
// [a Thai piece, what follows it]: values and terms, not translations.
const NOT_STACKED_OVER = [
  ['ภาษา', 'TH'],
  ['ภาษา', 'EN'],
  ['โควตา AI ของคุณ', '7%'],
  ['ดู transcript', 'PLE'],
  ['เครดิต CPD', 'CME'],
  ['อีเมล', 'ไทย'],
  ['Sign in', 'เข้าสู่ระบบ'],
  ['คะแนนล่าสุด', '78'],
];

test('Thai that merely contains Latin terms and slashes is one language', () => {
  for (const text of LEGITIMATE) assert.equal(stackedInText(text), null, text);
});

test('a Thai label followed by its English in one string is a stacked label', () => {
  for (const [text, english] of FOLLOWED) {
    const hit = stackedInText(text);
    assert.ok(hit, `not caught: ${text}`);
    assert.equal(hit.english, english, text);
  }
});

test('a Thai label stacked over its English is a stacked label, also when the Thai line holds Latin words', () => {
  for (const [thai, english] of STACKED_OVER) assert.equal(stackedPair(thai, english), true, `${thai} | ${english}`);
});

test('a value or a term after a Thai label is not its English', () => {
  for (const [a, b] of NOT_STACKED_OVER) assert.equal(stackedPair(a, b), false, `${a} | ${b}`);
});

// ---- a label in English only (latinOnly) ----
// Labels a Thai page may show with no Thai in them: names, acronyms, key names, values, addresses.
const SAME_EITHER_WAY = [
  'CLICS', 'PIS-7', 'PLE', '2 PLE', 'AI 7%', 'AI', 'CPD / CME', 'TH', 'EN', 'Enter', 'Shift+Enter', 'Google',
  'CLICS: Case-based Learning Intelligence Credit System', 'LPDP',
  '78 / 100', '4/5', '12:30', '→', 'somsri@conventions.test', 'https://clics.ccme.or.th/privacy', 'PromptPay',
];
// [a label in English only, the words that make it so]. The first seven are what the Portal showed in Thai
// mode at b5ebc1a8 (js/usage.js, js/labels.js, js/artifacts.js, ple-result.html, lpdp.html).
const ENGLISH_ONLY = [
  ['Token Usage', 'Token Usage'],
  ['Clinical Question Intelligence', 'Clinical Question Intelligence'],
  ['AI Literacy & Prompt Skill', 'Literacy Prompt Skill'],
  ['Care plan', 'Care plan'],
  ['Clinical artifact', 'Clinical artifact'],
  ['Professional Learning Episode · Evaluation', 'Professional Learning Episode Evaluation'],
  // What e00c4a29 showed in Thai mode: the chat page's tab title and its PLE tooltip, and the sidebar's name for
  // an untitled PLE. The term has a Thai form (manual.html), so it is not a name written the same in both.
  ['CLICS — Professional Learning Episode', 'Professional Learning Episode'],
  ['Professional Learning Episode', 'Professional Learning Episode'],
  ['Professional Learning Episode 4/11/2569', 'Professional Learning Episode'],
  ['LPDP · Progress', 'Progress'],
  ['Sign in with Google', 'Sign in with'],
  ['PLE score', 'score'],
  ['Cancel', 'Cancel'],
  // A listed term inside a longer word is not that term.
  ['Enterprise', 'Enterprise'],
  ['AIM', 'AIM'],
];

test('a label of names, acronyms, key names and values is the same in both languages', () => {
  for (const text of SAME_EITHER_WAY) assert.equal(latinOnly(text), null, text);
});

test('a label that holds Thai is never English only, whatever Latin words it holds', () => {
  for (const text of LEGITIMATE) assert.equal(latinOnly(text), null, text);
});

test('a label with no Thai and a word outside the list is English only', () => {
  for (const [text, words] of ENGLISH_ONLY) assert.equal(latinOnly(text), words, text);
});

// ---- a label in English only beside a Thai one (latinPart) ----
// [a line that holds Thai, the English-only label set off in it by "·" or "|"]. The first is the eyebrow
// /ple-result showed in Thai mode at 54f6b665.
const ENGLISH_PART = [
  ['Professional Learning Episode · ผลการประเมิน', 'Professional Learning Episode'],
  ['ผลการประเมิน · Evaluation summary', 'Evaluation summary'],
  ['คะแนน | Score | 78', 'Score'],
  ['LPDP · Progress · ความก้าวหน้า', 'Progress'],
];
// [a line that holds Thai, the English-only label set off in it by a dash: —, – or a spaced -]. The first two
// are the subtitles /ple-result and /lpdp showed in Thai mode at 8739a6f1; the third is the pilot test switch's
// Thai label at a719df30 (its Thai name is โหมดทดสอบ Pilot, as the audit-dashboard has it).
const ENGLISH_DASH_PART = [
  ['Pilot Test Mode — โหมดสนทนา', 'Pilot Test Mode'],
  ['PIS-7 Evaluation — สรุปผลการให้เหตุผลทางคลินิกและเครดิต CPD ของ Episode นี้', 'Evaluation'],
  ['Longitudinal Personal Development Profile — เส้นทางคะแนน PIS-7 ของคุณตลอดการเรียนรู้', 'Longitudinal Personal Development Profile'],
  ['ผลการประเมิน – Evaluation summary', 'Evaluation summary'],
  ['Score - คะแนนของคุณ', 'Score'],
  ['ผลการประเมิน—Summary', 'Summary'],
];

test('an English-only label set off by "·" or "|" in a line that holds Thai is a label in English only', () => {
  assert.equal(typeof latinPart, 'function', 'portal-language-detect.mjs has no latinPart');
  for (const [text, words] of ENGLISH_PART) assert.equal(latinPart(text), words, text);
});

test('an English-only label set off by a dash (—, – or a spaced -) in a line that holds Thai is a label in English only', () => {
  for (const [text, words] of ENGLISH_DASH_PART) assert.equal(latinPart(text), words, text);
});

test('Thai that merely contains Latin terms, and a part that is a name written the same in both, has no English-only part', () => {
  for (const text of [...LEGITIMATE, 'LPDP · ความก้าวหน้า', 'หน่วยการเรียนรู้เชิงวิชาชีพ · ผลการประเมิน', 'PLE · 78 / 100 · ผ่าน',
    'คะแนน PIS-7 ของคุณ', 'PIS-7 — สรุปผล']) assert.equal(latinPart(text), null, text);
  // A line with no Thai at all is latinOnly's to read.
  for (const [text] of ENGLISH_ONLY) assert.equal(latinPart(text), null, text);
});

test('every term written the same in both languages says why, and is not a plain English word in lower case', () => {
  for (const [term, why] of SAME_IN_BOTH) {
    assert.ok(typeof why === 'string' && why.length >= 10, `${term}: no reason given`);
    assert.ok(/[A-Z]/.test(term), `${term}: a name, an acronym or a key name starts a word with a capital`);
  }
  assert.equal(new Set(SAME_IN_BOTH.map(([t]) => t)).size, SAME_IN_BOTH.length, 'a term is listed twice');
});

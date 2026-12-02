// Controls for the stacked-label detector (portal-language-detect.mjs): node --test scripts/conventions/portal-language.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackedPair, stackedInText } from './portal-language-detect.mjs';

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
  'Pilot Test Mode — โหมดสนทนา',
  'PIS-7 Evaluation — สรุปผลการให้เหตุผลทางคลินิกและเครดิต CPD ของ Episode นี้',
  'ถึงขีดจำกัดการใช้งาน AI แล้ว — ติดต่อผู้ดูแลระบบ',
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

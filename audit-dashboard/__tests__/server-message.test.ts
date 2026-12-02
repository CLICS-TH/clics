// A server error worded as "Thai / English" shows only the reader's half (lib/server-message.ts).
import { localizeServerMessage as loc } from '@/lib/server-message';
import { apiFetch } from '@/lib/api';

describe('localizeServerMessage', () => {
  it('shows the half of the reader\'s language, Thai first', () => {
    const m = 'กรุณายืนยันให้ครบก่อนส่ง / Every pre-submit confirmation is required.';
    expect(loc(m, 'th')).toBe('กรุณายืนยันให้ครบก่อนส่ง');
    expect(loc(m, 'en')).toBe('Every pre-submit confirmation is required.');
  });

  it('shows the half of the reader\'s language, English first', () => {
    const m = 'Invalid email or password. / อีเมลหรือรหัสผ่านไม่ถูกต้อง';
    expect(loc(m, 'th')).toBe('อีเมลหรือรหัสผ่านไม่ถูกต้อง');
    expect(loc(m, 'en')).toBe('Invalid email or password.');
  });

  it('leaves a message in one language as it is', () => {
    for (const m of ['Not found', 'ไม่พบข้อมูล', 'Use GET / POST only', 'เลือกแพทย์ / ผู้ตรวจ', '']) {
      expect(loc(m, 'th')).toBe(m);
      expect(loc(m, 'en')).toBe(m);
    }
  });

  it('never cuts at a slash inside one language: a URL, an unspaced slash, a Latin word in the Thai half', () => {
    const m = 'การล็อกผู้ให้คะแนน PIS-7 ต้องทำผ่านหน้า Model Lock (/admin/evaluator-lock) และ/หรือ https://clics.ccme.or.th/audit'
      + ' / Lock the evaluator on the Model Lock page (/admin/evaluator-lock) and/or https://clics.ccme.or.th/audit.';
    expect(loc(m, 'th')).toBe('การล็อกผู้ให้คะแนน PIS-7 ต้องทำผ่านหน้า Model Lock (/admin/evaluator-lock) และ/หรือ https://clics.ccme.or.th/audit');
    expect(loc(m, 'en')).toBe('Lock the evaluator on the Model Lock page (/admin/evaluator-lock) and/or https://clics.ccme.or.th/audit.');
    const one = 'เปิด https://clics.ccme.or.th/audit และ/หรือ ติดต่อผู้ดูแล';
    expect(loc(one, 'en')).toBe(one);
  });

  it('keeps a spaced slash that belongs to the English half, and a baht amount', () => {
    expect(loc('ใช้ไม่ได้ / Use GET / POST only', 'en')).toBe('Use GET / POST only');
    expect(loc('ใช้ไม่ได้ / Use GET / POST only', 'th')).toBe('ใช้ไม่ได้');
    const m = 'จำนวนเกินยอดค้างจ่าย (฿500) / Amount exceeds outstanding (฿500).';
    expect(loc(m, 'en')).toBe('Amount exceeds outstanding (฿500).');
    expect(loc(m, 'th')).toBe('จำนวนเกินยอดค้างจ่าย (฿500)');
  });
});

describe('apiFetch shows a stacked server error in the language on screen', () => {
  const answer = (status: number, body: unknown) => {
    global.fetch = jest.fn().mockResolvedValue({ status, json: async () => body }) as unknown as typeof fetch;
  };
  afterEach(() => document.documentElement.setAttribute('lang', 'th'));

  it('cuts the error of a failed call, and leaves the rest of the body alone', async () => {
    answer(409, { error: 'ล็อกแล้ว / Already locked.', code: 'locked', note: 'ก / b' });
    expect(await apiFetch('/x')).toEqual({ error: 'ล็อกแล้ว', code: 'locked', note: 'ก / b', httpStatus: 409 });
    document.documentElement.setAttribute('lang', 'en');
    expect(await apiFetch('/x')).toEqual({ error: 'Already locked.', code: 'locked', note: 'ก / b', httpStatus: 409 });
  });

  it('does not touch a successful body', async () => {
    answer(200, { error: 'ก / stored text', title: 'ก / b' });
    expect(await apiFetch('/x')).toEqual({ error: 'ก / stored text', title: 'ก / b' });
  });
});

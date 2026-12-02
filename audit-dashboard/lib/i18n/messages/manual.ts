// /manual: the page's own chrome. The manual's text is data (lib/manual-content.ts), generated from docs/manuals.
import type { MsgGroup } from '../types';

export const manual = {
  eyebrow: { th: 'คู่มือการใช้งาน', en: 'Manual' },
  title: { th: 'คู่มือผู้ตรวจประเมิน', en: 'Auditor manual' },
  subtitle: { th: 'ตั้งแต่คิวการประเมินจนถึงการเปิดเผยคะแนน AI — เขียนสำหรับผู้ใช้ทั่วไป ไม่ต้องมีพื้นฐานเทคนิค', en: 'Blind PIS-7 scoring, from your queue to the reveal — written for everyday use.' },
  chooseLanguage: { th: 'เลือกภาษา', en: 'Choose language' },
  thai: { th: 'ไทย', en: 'Thai' },
  english: { th: 'English', en: 'English' },
  backToQueue: { th: '← กลับไปที่คิว', en: '← Back to queue' },
  contents: { th: 'สารบัญ', en: 'Contents' },
  callout: {
    note: { th: 'หมายเหตุ', en: 'Note' },
    tip: { th: 'เคล็ดลับ', en: 'Tip' },
    warn: { th: 'ข้อควรระวัง', en: 'Careful' },
  },
} as const satisfies MsgGroup;

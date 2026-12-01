// /home: the role-aware landing for an admin and an auditor.
import type { MsgGroup } from '../types';

export const home = {
  greeting: { th: 'สวัสดี,', en: 'Hello,' },
  admin: {
    eyebrow: { th: 'Admin · ภาพรวมของสภา', en: 'Admin · Council overview' },
    subtitle: { th: 'จัดการ pilot cohort — PLEs · QA · คำเชิญ', en: "Manage your council's PLEs, QA queue and invites." },
    managePles: { th: 'จัดการ PLEs', en: 'Manage PLEs' },
    qaQueue: { th: 'QA Queue', en: 'QA Queue' },
    invites: { th: 'คำเชิญ', en: 'Invites' },
  },
  auditor: {
    eyebrow: { th: 'Auditor · คิวการประเมิน', en: 'Auditor · Scoring queue' },
    subtitle: { th: 'Blind PIS-7 scoring — เลือก PLE เพื่อให้คะแนน (คะแนน AI ถูกซ่อนไว้)', en: 'Blind PIS-7 scoring: pick a PLE to score. The AI score stays hidden.' },
    toScore: { th: 'รอประเมิน', en: 'To score' },
    scored: { th: 'ประเมินแล้ว', en: 'Scored' },
    assigned: { th: 'ได้รับมอบหมาย', en: 'Assigned' },
    iccLockedValue: { th: 'ล็อก', en: 'Locked' },
    myIcc: { th: 'ICC ของฉัน', en: 'My ICC' },
    myIccN: { th: 'ICC ของฉัน · n={n}', en: 'My ICC · n={n}' },
    myIccLocked: { th: 'ICC ของฉัน · ปิดระหว่างรอบสอบเทียบ', en: 'My ICC · locked this round' },
    startScoring: { th: 'เริ่มประเมิน', en: 'Start scoring' },
  },
  calibration: {
    lockedTitle: { th: 'ปิดการเผยคะแนนไว้ระหว่างรอบสอบเทียบ', en: 'Comparisons locked for this round' },
    lockedBody: {
      th: 'คะแนนที่คุณส่งไปแล้วถูกบันทึกครบ ระหว่างรอบสอบเทียบระบบจะยังไม่แสดงการเทียบกับ AI และกับผู้ตรวจท่านอื่น เพื่อให้แต่ละ PLE ถูกให้คะแนนอย่างเป็นอิสระ ผู้ประสานงานจะเปิดให้ดูเมื่อทุกท่านให้คะแนนครบแล้ว',
      en: 'Every score you have submitted is saved. Your comparisons against the AI and against other auditors stay hidden for the duration of the round so each PLE is scored independently. The coordinator opens them once every rater has finished.',
    },
    aiTitle: { th: 'การปรับเทียบของคุณ vs AI', en: 'Your calibration vs AI' },
    aiBody: { th: 'ค่าเฉลี่ยรายหมวด PIS-7 จาก PLE ที่คุณประเมินแล้ว', en: 'Mean PIS-7 by domain across the PLEs you have scored.' },
    peerTitle: { th: 'การปรับเทียบของคุณ vs ค่าเฉลี่ยผู้ประเมิน', en: 'Your calibration vs auditor average' },
    peerBody: { th: 'ค่าเฉลี่ยรายหมวด PIS-7 ของคุณเทียบกับค่าเฉลี่ยของผู้ประเมินทั้งหมด', en: 'Your mean PIS-7 vs the auditor-cohort mean across the PLEs you have scored.' },
    peerRef: { th: 'ค่าเฉลี่ยผู้ประเมิน', en: 'the auditor average' },
  },
  fallback: {
    eyebrow: { th: 'CLICS · Case-based Learning Intelligence Credit System', en: 'CLICS · Case-based Learning Intelligence Credit System' },
    subtitle: { th: 'บทบาทของคุณในระบบ CLICS', en: 'Your role in CLICS' },
  },
} as const satisfies MsgGroup;

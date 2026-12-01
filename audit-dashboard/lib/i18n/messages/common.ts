// Labels more than one page shows: PLE and account status, roles, positions, the AI label, report reasons,
// the PIS-7 conclusion and the API client's own errors. lib/labels.ts and its siblings export these by key.
import type { MsgGroup } from '../types';

export const common = {
  // Wording every area uses as it is.
  ui: {
    loading: { th: 'กำลังโหลด…', en: 'Loading…' },
    saving: { th: 'กำลังบันทึก…', en: 'Saving…' },
    save: { th: 'บันทึก', en: 'Save' },
    saved: { th: 'บันทึกแล้ว', en: 'Saved' },
    failed: { th: 'ไม่สำเร็จ: {error}', en: 'Failed: {error}' },
    back: { th: '← กลับ', en: '← Back' },
    showing: { th: 'แสดง {shown} จาก {total}', en: 'Showing {shown} of {total}' },
    loadMore: { th: 'โหลดเพิ่ม', en: 'Load more' },
    unknownName: { th: 'ไม่ทราบชื่อ', en: 'Unknown' },
    greeting: { th: 'สวัสดี,', en: 'Hello,' },
  },
  status: {
    active: { th: 'กำลังดำเนินการ', en: 'In progress' },
    ended: { th: 'สิ้นสุด', en: 'Ended' },
    ple_pass: { th: 'ผ่าน PLE', en: 'PLE passed' },
    ple_fail_t1: { th: 'ไม่ผ่าน T1', en: 'Failed T1' },
    ple_flag_t2: { th: 'รอตรวจสอบ', en: 'Awaiting review' },
    evaluated: { th: 'ประเมินแล้ว', en: 'Evaluated' },
  },
  role: {
    superadmin: { th: 'Superadmin', en: 'Superadmin' },
    admin: { th: 'ผู้ดูแลสภา', en: 'Admin' },
    physician: { th: 'แพทย์', en: 'Physician' },
    auditor: { th: 'Auditor', en: 'Auditor' },
  },
  // Medical training level. The picker's wording, then the compact wording of the sidebar's identity line.
  position: {
    extern: { th: 'เอกซ์เทิร์น', en: 'Extern' },
    intern: { th: 'อินเทิร์น', en: 'Intern' },
    resident: { th: 'แพทย์ประจำบ้าน', en: 'Resident' },
    fellowship: { th: 'ต่อยอด', en: 'Fellow' },
    staff: { th: 'อาจารย์แพทย์', en: 'Staff' },
    gp: { th: 'แพทย์ทั่วไป', en: 'General Practitioner' },
  },
  positionCompact: {
    extern: { th: 'เอกซ์เทิร์น', en: 'Extern' },
    intern: { th: 'อินเทิร์น', en: 'Intern' },
    resident: { th: 'แพทย์ประจำบ้าน', en: 'Resident' },
    fellowship: { th: 'แพทย์ประจำบ้านต่อยอด', en: 'Fellow' },
    staff: { th: 'อาจารย์แพทย์', en: 'Staff' },
    gp: { th: 'แพทย์ทั่วไป', en: 'GP' },
  },
  accountStatus: {
    active: { th: 'ใช้งาน', en: 'Active' },
    deactivated: { th: 'ปิดใช้งาน', en: 'Deactivated' },
  },
  inviteStatus: {
    pending: { th: 'รอตอบรับ', en: 'Pending' },
    accepted: { th: 'ตอบรับแล้ว', en: 'Accepted' },
    revoked: { th: 'เพิกถอน', en: 'Revoked' },
    expired: { th: 'หมดอายุ', en: 'Expired' },
  },
  pleCard: {
    total: { th: 'PLEs ทั้งหมด', en: 'Total PLEs' },
    evaluated: { th: 'ประเมินแล้ว', en: 'Evaluated' },
    awaitingQa: { th: 'รอ QA', en: 'Awaiting QA' },
    didNotPass: { th: 'ไม่ผ่านเกณฑ์', en: 'Did not pass' },
    inProgress: { th: 'กำลังดำเนินการ', en: 'In progress' },
  },
  caseCategory: {
    chestPain: { th: 'เจ็บหน้าอก', en: 'Chest pain' },
    dyspnea: { th: 'หอบเหนื่อย', en: 'Dyspnea' },
    feverCough: { th: 'ไข้/ไอ', en: 'Fever & cough' },
    abdominal: { th: 'ปวดท้อง', en: 'Abdominal' },
    headache: { th: 'ปวดศีรษะ', en: 'Headache' },
    other: { th: 'อื่นๆ', en: 'Other' },
  },
  // Approved by the product owner 2026-10-03: neutral wording that names the source and claims nothing about
  // what the AI decides. See lib/ai-label.ts before changing either line.
  aiLabel: {
    chip: { th: 'AI', en: 'AI' },
    score: { th: 'คะแนนจาก AI', en: 'AI score' },
  },
  reportReason: {
    wrong_fact: { th: 'ข้อมูลทางการแพทย์ไม่ถูกต้อง', en: 'Incorrect medical fact' },
    unsafe_advice: { th: 'คำแนะนำที่อาจไม่ปลอดภัยต่อผู้ป่วย', en: 'Advice that could be unsafe for a patient' },
    fabricated_reference: { th: 'อ้างอิงที่ไม่มีอยู่จริงหรือไม่ตรงกับเนื้อหา', en: 'A reference that does not exist or does not match' },
    wrong_language: { th: 'ภาษาผิดหรือสื่อความหมายคลาดเคลื่อน', en: 'Wrong or misleading language' },
    other: { th: 'อื่น ๆ', en: 'Something else' },
  },
  // The sentence under a PIS-7 radar (lib/pis7-delta.ts). {ref} is who the reader is compared with.
  pis7: {
    refAi: { th: 'AI', en: 'the AI' },
    aligned: { th: 'คะแนนของคุณสอดคล้องกับ{ref}ในทุกหมวด PIS-7', en: 'Your scores align with {ref} across every PIS-7 domain.' },
    above: { th: 'สูงกว่า{ref}มากสุดที่ "{domain}" ({diff})', en: 'highest above {ref} on {domain} ({diff})' },
    below: { th: 'ต่ำกว่าที่ "{domain}" ({diff})', en: 'lowest on {domain} ({diff})' },
    closest: { th: 'ใกล้เคียงที่สุดที่ "{domain}"', en: 'closest agreement on {domain}' },
    summary: { th: 'คุณ{parts}', en: 'You scored {parts}.' },
  },
  apiError: {
    timeout: { th: 'หมดเวลารอการตอบกลับ', en: 'The request timed out.' },
    network: { th: 'เครือข่ายขัดข้อง กรุณาลองใหม่', en: 'Network error. Please try again.' },
    noResponse: { th: 'เซิร์ฟเวอร์ไม่ตอบสนอง กรุณาลองใหม่', en: 'The server did not respond. Please try again.' },
    downloadFailed: { th: 'ดาวน์โหลดไม่สำเร็จ (สถานะ {status})', en: 'Download failed (status {status}).' },
  },
} as const satisfies MsgGroup;

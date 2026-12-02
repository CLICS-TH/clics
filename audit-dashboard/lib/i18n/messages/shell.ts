// The shell every signed-in page shares: sidebar, navigation, profile menu, footer, overlays and the ui
// primitives. One language per entry: no slash pair, no bracketed second language.
import type { MsgGroup } from '../types';

export const shell = {
  // The browser tab and the page description. The server writes the Thai side; components/DocumentMeta.tsx
  // rewrites both for the language on screen.
  metaTitle: { th: 'CLICS แดชบอร์ดตรวจประเมิน', en: 'CLICS Audit Dashboard' },
  metaDescription: { th: 'CLICS — ระบบเครดิตการเรียนรู้จากกรณีศึกษาด้วย AI', en: 'CLICS — Case-based Learning Intelligence Credit System' },
  skipToContent: { th: 'ข้ามไปยังเนื้อหา', en: 'Skip to content' },
  openMenu: { th: 'เปิดเมนู', en: 'Open menu' },
  closeMenu: { th: 'ปิดเมนู', en: 'Close menu' },
  expandSidebar: { th: 'แสดงแถบเมนู', en: 'Expand sidebar' },
  collapseSidebar: { th: 'ซ่อนแถบเมนู', en: 'Collapse sidebar' },
  menu: { th: 'เมนู', en: 'Menu' },
  mainMenu: { th: 'เมนูหลัก', en: 'Main menu' },
  account: { th: 'บัญชี', en: 'Account' },
  returnToPhysician: { th: 'กลับสู่หน้าแพทย์', en: 'Return to Physician' },
  signOut: { th: 'ออกจากระบบ', en: 'Sign out' },
  footerTagline: { th: 'Case-based Learning Intelligence Credit System · Pilot 2026', en: 'Case-based Learning Intelligence Credit System · Pilot 2026' },

  theme: {
    system: { th: 'ตามระบบ', en: 'System' },
    light: { th: 'สว่าง', en: 'Light' },
    dark: { th: 'มืด', en: 'Dark' },
    aria: { th: 'ธีม: {current} กดเพื่อเปลี่ยนเป็น{next}', en: 'Theme: {current}. Switch to {next}' },
  },
  view: {
    auto: { th: 'อัตโนมัติ', en: 'Auto' },
    mobile: { th: 'มือถือ', en: 'Mobile' },
    desktop: { th: 'เดสก์ท็อป', en: 'Desktop' },
    aria: { th: 'มุมมอง: {current}', en: 'Layout view: {current}' },
  },
  language: {
    // The row names the language in use; a press switches to the other one.
    current: { th: 'ภาษา: ไทย', en: 'Language: English' },
    aria: { th: 'ภาษา: ไทย กดเพื่อเปลี่ยนเป็นภาษาอังกฤษ', en: 'Language: English. Switch to Thai' },
  },

  // The role chip: the role's product name, then what the role does.
  roleName: {
    superadmin: { th: 'Superadmin', en: 'Superadmin' },
    admin: { th: 'Admin', en: 'Admin' },
    auditor: { th: 'Auditor', en: 'Auditor' },
    physician: { th: 'Physician', en: 'Physician' },
  },
  roleSub: {
    superadmin: { th: 'ดูแลระบบ', en: 'System oversight' },
    admin: { th: 'จัดการ pilot', en: 'Pilot management' },
    auditor: { th: 'ผู้ตรวจประเมิน', en: 'Scoring' },
    physician: { th: 'แพทย์อาสา', en: 'Volunteer' },
  },

  navGroup: {
    overview: { th: 'ภาพรวม', en: 'Overview' },
    review: { th: 'งานตรวจ', en: 'Review' },
    people: { th: 'บุคคล', en: 'People' },
    governance: { th: 'ธรรมาภิบาล', en: 'Governance' },
    ai: { th: 'AI', en: 'AI' },
    system: { th: 'ระบบ', en: 'System' },
    analytics: { th: 'การวิเคราะห์', en: 'Analytics' },
    ethics: { th: 'จริยธรรม', en: 'Ethics' },
  },
  nav: {
    overview: { th: 'ภาพรวม', en: 'Overview' },
    stats: { th: 'สถิติ', en: 'Stats' },
    icc: { th: 'ICC', en: 'ICC' },
    ples: { th: 'PLEs', en: 'PLEs' },
    qaQueue: { th: 'QA Queue', en: 'QA Queue' },
    users: { th: 'ผู้ใช้งาน', en: 'Users' },
    invites: { th: 'คำเชิญ', en: 'Invites' },
    payouts: { th: 'ค่าตอบแทน', en: 'Payouts' },
    privacy: { th: 'ความเป็นส่วนตัว', en: 'Privacy' },
    integrity: { th: 'ความสุจริต', en: 'Integrity' },
    identity: { th: 'ยืนยันตัวตน', en: 'Identity' },
    governance: { th: 'ธรรมาภิบาล', en: 'Governance' },
    aiReadiness: { th: 'ความพร้อม AI', en: 'AI readiness' },
    modelLock: { th: 'ล็อกโมเดล', en: 'Model Lock' },
    settings: { th: 'การตั้งค่า', en: 'Settings' },
    boothMode: { th: 'โหมดบูธ', en: 'Booth Mode' },
    queue: { th: 'คิวประเมิน', en: 'Queue' },
    manual: { th: 'คู่มือ', en: 'Manual' },
    analytics: { th: 'ภาพรวม', en: 'Analytics' },
    auditLog: { th: 'บันทึกตรวจสอบ', en: 'Audit log' },
  },

  overlay: {
    confirm: { th: 'ยืนยัน', en: 'Confirm' },
    cancel: { th: 'ยกเลิก', en: 'Cancel' },
  },
  ui: {
    retry: { th: 'ลองใหม่', en: 'Retry' },
    statDrill: { th: 'คลิกเพื่อดูรายการในหมวดนี้', en: 'Click to explore this category' },
    noCap: { th: 'ไม่จำกัด', en: 'no cap' },
    spendVsLimit: { th: 'ค่าใช้จ่าย AI เทียบกับเพดาน', en: 'AI spend vs limit' },
    tokensVsLimit: { th: 'โทเคน AI เทียบกับเพดาน', en: 'AI tokens vs limit' },
    auditorAllowance: { th: 'โควตา AI ของผู้ตรวจ', en: 'Your auditor AI allowance' },
    allowanceFull: { th: 'เต็ม', en: 'Full' },
    allowanceUsed: { th: 'ใช้ไป {pct}%', en: '{pct}% used' },
  },
  routeError: {
    title: { th: 'เกิดข้อผิดพลาด', en: 'Something went wrong.' },
    body: { th: 'ไม่สามารถแสดงหน้านี้ได้ ลองอีกครั้ง', en: 'This page could not be displayed. Try again.' },
  },
} as const satisfies MsgGroup;

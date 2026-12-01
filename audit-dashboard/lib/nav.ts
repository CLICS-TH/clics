// The dashboard's navigation, one source for the sidebar (components/Sidebar.tsx): which links each role is
// shown, grouped under headings. It decides only what is drawn. Every page and API guard stays where it is;
// hiding a link here guards nothing.
//
// Users is council-scoped for admins (read-only view); Overview + ICC stay superadmin-only (those endpoints 403
// for admins). Labels are {th, en} for BiLabel: Thai primary, English smaller.
import { canAudit, type ClicsUser } from './auth';

export type NavLink = { href: string; th: string; en?: string };
export type NavGroup = { th: string; en?: string; links: NavLink[] };
export type NavRole = 'superadmin' | 'admin' | 'auditor' | 'analyst' | 'ethics';

export const NAV: Record<NavRole, NavGroup[]> = {
  superadmin: [
    { th: 'ภาพรวม', en: 'Overview', links: [
      { href: '/admin/overview', th: 'ภาพรวม', en: 'Overview' },
      { href: '/admin/stats', th: 'สถิติ', en: 'Stats' },
      { href: '/admin/icc', th: 'ICC' },
    ] },
    { th: 'งานตรวจ', en: 'Review', links: [
      { href: '/admin/ples', th: 'PLEs' },
      { href: '/admin/flagged', th: 'QA Queue' },
    ] },
    { th: 'บุคคล', en: 'People', links: [
      { href: '/admin/users', th: 'ผู้ใช้งาน', en: 'Users' },
      { href: '/admin/invites', th: 'คำเชิญ', en: 'Invites' },
      { href: '/admin/compensation', th: 'ค่าตอบแทน', en: 'Payouts' },
    ] },
    { th: 'ธรรมาภิบาล', en: 'Governance', links: [
      { href: '/admin/privacy', th: 'ความเป็นส่วนตัว', en: 'Privacy' },
      { href: '/admin/integrity', th: 'ความสุจริต', en: 'Integrity' },
      { href: '/admin/identity', th: 'ยืนยันตัวตน', en: 'Identity' },
      { href: '/admin/governance', th: 'ธรรมาภิบาล', en: 'Governance' },
    ] },
    { th: 'AI', links: [
      { href: '/admin/ai-readiness', th: 'ความพร้อม AI', en: 'AI readiness' },
      { href: '/admin/evaluator-lock', th: 'ล็อกโมเดล', en: 'Model Lock' },
    ] },
    { th: 'ระบบ', en: 'System', links: [
      { href: '/admin/settings', th: 'การตั้งค่า', en: 'Settings' },
      { href: '/admin/booth', th: 'โหมดบูธ', en: 'Booth Mode' },
    ] },
  ],
  admin: [
    { th: 'ภาพรวม', en: 'Overview', links: [
      { href: '/admin/stats', th: 'สถิติ', en: 'Stats' },
    ] },
    { th: 'งานตรวจ', en: 'Review', links: [
      { href: '/admin/ples', th: 'PLEs' },
      { href: '/admin/flagged', th: 'QA Queue' },
    ] },
    { th: 'บุคคล', en: 'People', links: [
      { href: '/admin/users', th: 'ผู้ใช้งาน', en: 'Users' },
      { href: '/admin/invites', th: 'คำเชิญ', en: 'Invites' },
      { href: '/admin/compensation', th: 'ค่าตอบแทน', en: 'Payouts' },
    ] },
    { th: 'ธรรมาภิบาล', en: 'Governance', links: [
      { href: '/admin/privacy', th: 'ความเป็นส่วนตัว', en: 'Privacy' },
      { href: '/admin/integrity', th: 'ความสุจริต', en: 'Integrity' },
      { href: '/admin/identity', th: 'ยืนยันตัวตน', en: 'Identity' },
    ] },
  ],
  auditor: [
    { th: 'งานตรวจ', en: 'Review', links: [
      { href: '/auditor/queue', th: 'คิวประเมิน', en: 'Queue' },
      // /manual, NOT /auditor/manual: isActive below treats any /auditor/* path as the queue.
      { href: '/manual', th: 'คู่มือ', en: 'Manual' },
    ] },
  ],
  // Tier-3 analyst (aggregates only) + Tier-4 ethics (aggregates + audit log). Read-only, no transcripts.
  analyst: [{ th: 'การวิเคราะห์', en: 'Analytics', links: [{ href: '/analyst', th: 'ภาพรวม', en: 'Analytics' }] }],
  ethics: [{ th: 'จริยธรรม', en: 'Ethics', links: [{ href: '/ethics', th: 'บันทึกตรวจสอบ', en: 'Audit log' }] }],
};

// Auditors and dual-role physicians (can_audit) get the auditor workspace; a physician without it gets none.
export function navRole(user: Pick<ClicsUser, 'role' | 'can_audit'>): NavRole | null {
  if (user.role === 'physician' || user.role === 'auditor') return canAudit(user) ? 'auditor' : null;
  return user.role;
}

/** A dual-role physician, who can hop back to the Portal's physician workspace without signing out. */
export const isDualRole = (user: Pick<ClicsUser, 'role' | 'can_audit'>) => user.role === 'physician' && !!user.can_audit;

// Active when the path matches OR is a child (detail page) of the link, so /admin/ples/[id] keeps 'PLEs' lit.
// The auditor's only section is the queue; its scoring and booth pages live under /auditor/... and keep it lit.
export const isActive = (pathname: string, href: string) =>
  pathname === href ||
  pathname.startsWith(href + '/') ||
  (href === '/auditor/queue' && pathname.startsWith('/auditor/'));

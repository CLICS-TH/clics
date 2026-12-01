// The dashboard's navigation, one source for the sidebar (components/Sidebar.tsx): which links each role is
// shown, grouped under headings. It decides only what is drawn. Every page and API guard stays where it is;
// hiding a link here guards nothing.
//
// Users is council-scoped for admins (read-only view); Overview + ICC stay superadmin-only (those endpoints 403
// for admins). Labels are dictionary entries (lib/i18n/messages/shell.ts), drawn in the reader's language.
import { canAudit, type ClicsUser } from './auth';
import { shell } from './i18n/messages/shell';
import type { Msg } from './i18n/types';

export type NavLink = { href: string; label: Msg };
export type NavGroup = { label: Msg; links: NavLink[] };
export type NavRole = 'superadmin' | 'admin' | 'auditor' | 'analyst' | 'ethics';

const G = shell.navGroup;
const L = shell.nav;

export const NAV: Record<NavRole, NavGroup[]> = {
  superadmin: [
    { label: G.overview, links: [
      { href: '/admin/overview', label: L.overview },
      { href: '/admin/stats', label: L.stats },
      { href: '/admin/icc', label: L.icc },
    ] },
    { label: G.review, links: [
      { href: '/admin/ples', label: L.ples },
      { href: '/admin/flagged', label: L.qaQueue },
    ] },
    { label: G.people, links: [
      { href: '/admin/users', label: L.users },
      { href: '/admin/invites', label: L.invites },
      { href: '/admin/compensation', label: L.payouts },
    ] },
    { label: G.governance, links: [
      { href: '/admin/privacy', label: L.privacy },
      { href: '/admin/integrity', label: L.integrity },
      { href: '/admin/identity', label: L.identity },
      { href: '/admin/governance', label: L.governance },
    ] },
    { label: G.ai, links: [
      { href: '/admin/ai-readiness', label: L.aiReadiness },
      { href: '/admin/evaluator-lock', label: L.modelLock },
    ] },
    { label: G.system, links: [
      { href: '/admin/settings', label: L.settings },
      { href: '/admin/booth', label: L.boothMode },
    ] },
  ],
  admin: [
    { label: G.overview, links: [
      { href: '/admin/stats', label: L.stats },
    ] },
    { label: G.review, links: [
      { href: '/admin/ples', label: L.ples },
      { href: '/admin/flagged', label: L.qaQueue },
    ] },
    { label: G.people, links: [
      { href: '/admin/users', label: L.users },
      { href: '/admin/invites', label: L.invites },
      { href: '/admin/compensation', label: L.payouts },
    ] },
    { label: G.governance, links: [
      { href: '/admin/privacy', label: L.privacy },
      { href: '/admin/integrity', label: L.integrity },
      { href: '/admin/identity', label: L.identity },
    ] },
  ],
  auditor: [
    { label: G.review, links: [
      { href: '/auditor/queue', label: L.queue },
      // /manual, NOT /auditor/manual: isActive below treats any /auditor/* path as the queue.
      { href: '/manual', label: L.manual },
    ] },
  ],
  // Tier-3 analyst (aggregates only) + Tier-4 ethics (aggregates + audit log). Read-only, no transcripts.
  analyst: [{ label: G.analytics, links: [{ href: '/analyst', label: L.analytics }] }],
  ethics: [{ label: G.ethics, links: [{ href: '/ethics', label: L.auditLog }] }],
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

'use client';
import { useAuthUser } from '@/lib/client-store';
import { shell } from '@/lib/i18n/messages/shell';
import { useT } from '@/lib/i18n/use-t';
import { cn } from '@/lib/utils';

// Tinted-background + foreground-text so it stays legible in both themes. The subtitle is dropped
// on phones (< 640px) wherever the chip shares a row (a PageIntro title) so the row fits without horizontal
// overflow. `fullLabel` keeps it where there is room: the sidebar's profile menu (components/Sidebar.tsx).
type Role = keyof typeof shell.roleName;
const TONE: Record<Role, string> = {
  // bg-coral-active: white on bright --primary measures 3.28:1 at this 13px/500. See badge.tsx.
  superadmin: 'bg-coral-active text-primary-foreground',
  admin: 'bg-chart-teal/20 text-foreground',
  auditor: 'bg-chart-threshold/20 text-foreground',
  physician: 'bg-primary/15 text-foreground',
};

export function RoleBadge({ className, fullLabel = false }: { className?: string; fullLabel?: boolean }) {
  const { t } = useT();
  // The store, not getUser(): the server draws no badge, so the first client render must not either.
  const user = useAuthUser();
  if (!user) return null;
  const role: Role = user.role in TONE ? (user.role as Role) : 'physician';
  return (
    <span data-role-badge className={cn('min-w-0 shrink truncate rounded-full px-3 py-1 text-xs font-medium', TONE[role], className)}>
      {t(shell.roleName[role])}<span className={fullLabel ? undefined : 'hidden sm:inline'}> · {t(shell.roleSub[role])}</span>
    </span>
  );
}

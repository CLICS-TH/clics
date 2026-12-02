'use client';
// Route-level error boundary: a thrown render/fetch error here shows a recoverable card with a retry
// instead of Next's default crash screen (there was no error boundary anywhere in the tree).
import { StateMessage } from '@/components/ui/state-message';
import { shell } from '@/lib/i18n/messages/shell';
import { useT } from '@/lib/i18n/use-t';

export default function AuditorError({ reset }: { error: Error; reset: () => void }) {
  const { t } = useT();
  return (
    <div data-route-error className="max-w-2xl mx-auto p-6 md:p-10">
      <StateMessage kind="error" center onRetry={reset} title={t(shell.routeError.title)}>
        {t(shell.routeError.body)}
      </StateMessage>
    </div>
  );
}

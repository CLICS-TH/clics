'use client';
import { shell } from '@/lib/i18n/messages/shell';
import { useT } from '@/lib/i18n/use-t';

export function Footer() {
  const { t } = useT();
  return (
    <footer className="mt-auto bg-[#181715] text-[#a09d96] py-6 px-6">
      <div className="max-w-5xl mx-auto flex items-center justify-between text-xs">
        <span className="font-heading text-[#faf9f5] text-sm font-medium tracking-tight">CLICS</span>
        <span>{t(shell.footerTagline)}</span>
      </div>
    </footer>
  );
}

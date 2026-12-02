'use client';
import { useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { auth } from '@/lib/i18n/messages/auth';
import { useT } from '@/lib/i18n/use-t';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export default function ForgotPage() {
  const [email, setEmail] = useState('');
  const [invalid, setInvalid] = useState(false);
  const { t } = useT();
  const m = auth.forgot;
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setInvalid(false);
    const e = email.trim();
    if (!EMAIL_RE.test(e)) { setInvalid(true); return; }
    setBusy(true);
    // Backend ALWAYS returns 200 { ok:true } — it never reveals whether the account
    // exists. Show the same neutral success regardless of the response body.
    await apiFetch('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email: e }) }).catch(() => {});
    setBusy(false);
    setSent(true);
  }

  return (
    <div className="flex items-center justify-center min-h-dvh bg-background p-6">
      <div className="w-full max-w-sm space-y-5 p-8 bg-card rounded-xl shadow border border-border animate-in fade-in slide-in-from-bottom-2 duration-500 motion-reduce:animate-none">
        <div className="text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.15em] text-link">{t(auth.eyebrow)}</p>
          <h1 className="mt-2 text-3xl font-semibold text-primary font-heading tracking-tight">CLICS</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t(m.subtitle)}</p>
        </div>

        {sent ? (
          <div className="space-y-4 text-center">
            <p className="text-sm text-foreground">{t(m.sent)}</p>
            <Link href="/login" className="inline-block text-sm text-link underline-offset-4 hover:underline">
              {t(m.backToLogin)}
            </Link>
          </div>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              {t(m.intro)}
            </p>
            <input className="w-full border rounded-lg px-3 py-2 text-sm" type="email"
              placeholder={t(m.email)} aria-label={t(m.email)} value={email}
              onChange={e => setEmail(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && submit()} />
            {invalid && <p className="text-danger text-sm">{t(m.invalidEmail)}</p>}
            <Button className="w-full" onClick={submit} disabled={busy}>
              {t(busy ? m.sending : m.send)}
            </Button>
            <p className="text-center">
              <Link href="/login" className="text-sm text-link underline-offset-4 hover:underline">
                {t(m.backToLogin)}
              </Link>
            </p>
          </>
        )}
      </div>
    </div>
  );
}

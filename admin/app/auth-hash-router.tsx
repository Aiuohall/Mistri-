'use client';

import { useEffect, useState } from 'react';

const CONFIRM_TYPES = new Set(['signup', 'email', 'email_change', 'magiclink', 'invite']);

/** Older account emails link to the home page with tokens after the #; send those on. */
export function AuthHashRouter() {
  const [redirecting, setRedirecting] = useState(false);

  useEffect(() => {
    const rawHash = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : '';
    if (!rawHash) return;

    const params = new URLSearchParams(rawHash);
    const type = (params.get('type') ?? '').trim().toLowerCase();
    const hasToken = Boolean(params.get('access_token'));
    const hasError = Boolean(params.get('error') || params.get('error_description'));

    if (type === 'recovery') {
      setRedirecting(true);
      window.location.replace('/reset-password' + window.location.hash);
      return;
    }

    if (CONFIRM_TYPES.has(type) || hasToken || hasError) {
      setRedirecting(true);
      window.location.replace('/auth/confirm' + window.location.hash);
    }
  }, []);

  if (!redirecting) return null;

  return (
    <div className="link-overlay" role="status">
      <section className="signin">
        <img className="signin-logo" src="/logo.png" alt="" width={52} height={52} />
        <p className="kicker">Mistri Account</p>
        <h1>Opening your link…</h1>
        <p className="meta">Redirecting you to complete your account verification.</p>
      </section>
    </div>
  );
}

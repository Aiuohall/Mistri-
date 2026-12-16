'use client';

import { useEffect, useState } from 'react';

const CONFIRM_TYPES = new Set(['signup', 'email', 'email_change', 'magiclink', 'invite']);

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

  if (redirecting) {
    return (
      <section className="signin">
        <img className="signin-logo" src="/logo.png" alt="Mistri" width={52} height={52} />
        <p className="kicker">Mistri Account</p>
        <h1>Opening your link…</h1>
        <p className="meta">Redirecting you to complete your account verification.</p>
      </section>
    );
  }

  return (
    <section className="signin">
      <img className="signin-logo" src="/logo.png" alt="Mistri" width={52} height={52} />
      <p className="kicker">Mistri Bangladesh</p>
      <h1>Roadside mechanic assistance</h1>
      <p className="notice">
        Create your Customer or Mechanic account, request roadside help, and track live jobs
        directly inside the Mistri mobile app.
      </p>
      <p className="controls">
        <a className="button-link" href="mistri://">
          Open Mistri App
        </a>
      </p>
      <p className="meta">
        Use the Mistri mobile app on your phone to sign in, confirm your account, or reset your
        password.
      </p>
    </section>
  );
}

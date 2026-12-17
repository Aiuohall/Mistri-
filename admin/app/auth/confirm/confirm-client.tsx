'use client';

import { useEffect, useState } from 'react';

export type ConfirmStatus = 'verified' | 'invalid' | 'unavailable';

export function ConfirmClient({ initialStatus }: { initialStatus: ConfirmStatus }) {
  const [status, setStatus] = useState<ConfirmStatus>(initialStatus);

  useEffect(() => {
    const rawHash = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : '';
    if (!rawHash) return;

    const params = new URLSearchParams(rawHash);
    const type = (params.get('type') ?? '').trim().toLowerCase();
    if (type === 'recovery') {
      window.location.replace('/reset-password' + window.location.hash);
      return;
    }

    if (params.get('error') || params.get('error_description')) {
      setStatus('invalid');
    }

    window.history.replaceState(null, '', '/auth/confirm');
  }, []);

  useEffect(() => {
    if (status !== 'verified') return;
    const timer = window.setTimeout(() => {
      window.location.href = 'mistri://?confirmed=1';
    }, 800);
    return () => window.clearTimeout(timer);
  }, [status]);

  return (
    <section className="signin">
      <img className="signin-logo" src="/logo.png" alt="Mistri" width={52} height={52} />
      <p className="kicker">Email confirmation</p>
      {status === 'verified' ? (
        <>
          <h1>Email confirmed</h1>
          <p className="notice">
            Your Mistri account email is verified. Opening the Mistri login screen so you can sign
            in…
          </p>
          <p className="controls">
            <a className="button-link" href="mistri://?confirmed=1">
              Open Mistri Login
            </a>
          </p>
          <p className="meta">
            If the app does not open automatically, tap the button above or switch back to Mistri
            and sign in with your email and password.
          </p>
        </>
      ) : status === 'unavailable' ? (
        <>
          <h1>Service temporarily unavailable</h1>
          <p role="alert" className="notice">
            Could not reach the authentication service right now. Wait a moment and open your
            confirmation link again.
          </p>
        </>
      ) : (
        <>
          <h1>Link expired or invalid</h1>
          <p role="alert" className="notice">
            This confirmation link has expired or was already used. Return to the Mistri app and
            sign in, or request a fresh confirmation email.
          </p>
          <p className="controls">
            <a className="button-link" href="mistri://">
              Return to Mistri App
            </a>
          </p>
        </>
      )}
    </section>
  );
}

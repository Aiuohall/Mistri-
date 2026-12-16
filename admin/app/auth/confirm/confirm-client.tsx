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

  return (
    <section className="signin">
      <img className="signin-logo" src="/logo.png" alt="Mistri" width={52} height={52} />
      <p className="kicker">Email confirmation</p>
      {status === 'verified' ? (
        <>
          <h1>Email confirmed</h1>
          <p className="notice">
            Your Mistri account email is verified. Open the Mistri mobile app and sign in to finish
            setting up your Customer or Mechanic profile.
          </p>
          <p className="controls">
            <a className="button-link" href="mistri://auth/confirm">
              Open Mistri App
            </a>
          </p>
          <p className="meta">
            If the button does not open Mistri automatically on this device, simply switch back to
            the Mistri app and sign in with your email and password.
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
            <a className="button-link" href="mistri://auth/confirm">
              Return to Mistri App
            </a>
          </p>
        </>
      )}
    </section>
  );
}

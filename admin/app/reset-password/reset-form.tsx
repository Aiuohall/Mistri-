'use client';

import { useEffect, useState } from 'react';
import { completePasswordReset } from '../actions';

export function ResetForm({
  initialTokenHash,
  notice,
}: {
  initialTokenHash: string;
  notice: string | null;
}) {
  const [accessToken, setAccessToken] = useState('');
  const [tokenHash, setTokenHash] = useState(initialTokenHash);
  const [ready, setReady] = useState(Boolean(initialTokenHash));

  useEffect(() => {
    const hash = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : '';
    if (hash) {
      const params = new URLSearchParams(hash);
      const token = params.get('access_token');
      const type = params.get('type');
      if (token && type === 'recovery') {
        setAccessToken(token);
      }
      window.history.replaceState(null, '', '/reset-password');
    } else if (initialTokenHash) {
      setTokenHash(initialTokenHash);
      window.history.replaceState(null, '', '/reset-password');
    }
    setReady(true);
  }, [initialTokenHash]);

  const hasToken = Boolean(accessToken || tokenHash);

  return (
    <section className="signin">
      <p className="kicker">Operations console</p>
      <h1>Choose a new password</h1>
      {notice && (
        <p role="alert" className="notice">
          {notice}
        </p>
      )}
      {!ready ? (
        <p className="meta">Checking recovery link…</p>
      ) : !hasToken ? (
        <>
          <p className="meta">
            This recovery link is missing or expired. Request a new password reset link and open it
            directly from your email.
          </p>
          <p>
            <a className="button-link" href="/?mode=forgot">
              Request a new reset link
            </a>
          </p>
          <p>
            <a href="/">Back to sign-in</a>
          </p>
        </>
      ) : (
        <form action={completePasswordReset}>
          <input type="hidden" name="accessToken" value={accessToken} />
          <input type="hidden" name="tokenHash" value={tokenHash} />
          <label>
            New password (at least 8 characters)
            <input
              type="password"
              name="password"
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              required
            />
          </label>
          <label>
            Confirm new password
            <input
              type="password"
              name="confirmPassword"
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              required
            />
          </label>
          <button>Update password</button>
          <a href="/">Cancel and return to sign-in</a>
        </form>
      )}
    </section>
  );
}

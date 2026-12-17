'use client';

import { type FormEvent, useActionState, useEffect, useState } from 'react';
import { completePasswordReset, type ResetPasswordState } from '../actions';

const INITIAL_STATE: ResetPasswordState = { status: 'idle' };

export function ResetForm({
  initialTokenHash,
  notice,
  updated,
}: {
  initialTokenHash: string;
  notice: string | null;
  updated: boolean;
}) {
  const [state, formAction, pending] = useActionState(completePasswordReset, INITIAL_STATE);
  const [accessToken, setAccessToken] = useState('');
  const [tokenHash, setTokenHash] = useState(initialTokenHash);
  const [ready, setReady] = useState(Boolean(initialTokenHash) || updated);
  const [hashError, setHashError] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [clientNotice, setClientNotice] = useState<string | null>(null);

  useEffect(() => {
    if (updated) {
      setReady(true);
      return;
    }
    const hash = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : '';
    if (hash) {
      const params = new URLSearchParams(hash);
      const token = params.get('access_token');
      const type = (params.get('type') ?? '').trim().toLowerCase();
      if (params.get('error') || params.get('error_description')) {
        setHashError(true);
      } else if (token && (!type || type === 'recovery')) {
        setAccessToken(token);
      }
      window.history.replaceState(null, '', '/reset-password');
    } else if (initialTokenHash) {
      setTokenHash(initialTokenHash);
      window.history.replaceState(null, '', '/reset-password');
    }
    setReady(true);
  }, [initialTokenHash, updated]);

  useEffect(() => {
    if (state.sessionToken) {
      setAccessToken(state.sessionToken);
      setTokenHash('');
    }
  }, [state.sessionToken]);

  useEffect(() => {
    if (updated || state.status === 'updated') {
      setPassword('');
      setConfirmPassword('');
      const timer = window.setTimeout(() => {
        window.location.href = 'mistri://';
      }, 900);
      return () => window.clearTimeout(timer);
    }
    if (state.status === 'error') {
      setPassword('');
      setConfirmPassword('');
    }
  }, [updated, state.status]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    if (password.length < 8 || password.length > 128) {
      event.preventDefault();
      setClientNotice('Choose a password between 8 and 128 characters.');
      return;
    }
    if (password !== confirmPassword) {
      event.preventDefault();
      setClientNotice('The two passwords did not match. Try again.');
      return;
    }
    setClientNotice(null);
  }

  if (updated || state.status === 'updated') {
    return (
      <section className="signin">
        <img className="signin-logo" src="/logo.png" alt="Mistri" width={52} height={52} />
        <p className="kicker">Account security</p>
        <h1>Password updated</h1>
        <p className="notice">
          Your Mistri password has been changed. Open the Mistri mobile app and sign in with your
          new password.
        </p>
        <p className="controls">
          <a className="button-link" href="mistri://">
            Open Mistri App
          </a>
        </p>
        <p className="meta">
          If the button does not open Mistri automatically on this device, simply switch back to the
          Mistri app and sign in.
        </p>
      </section>
    );
  }

  const isFatal = hashError || (state.status === 'error' && state.fatal === true);
  const hasToken = !isFatal && Boolean(accessToken || tokenHash);
  const alertMessage =
    clientNotice ?? (state.status === 'error' ? (state.message ?? null) : notice);

  return (
    <section className="signin">
      <img className="signin-logo" src="/logo.png" alt="Mistri" width={52} height={52} />
      <p className="kicker">Account security</p>
      <h1>Choose a new password</h1>
      {alertMessage && (
        <p role="alert" className="notice">
          {alertMessage}
        </p>
      )}
      {!ready ? (
        <p className="meta">Checking recovery link…</p>
      ) : !hasToken ? (
        <>
          {!alertMessage && (
            <p className="meta">
              This recovery link is missing or expired. Open the Mistri mobile app and tap “Forgot
              password?” to request a fresh link.
            </p>
          )}
          <p className="controls">
            <a className="button-link" href="mistri://">
              Open Mistri App
            </a>
          </p>
        </>
      ) : (
        <form action={formAction} onSubmit={handleSubmit}>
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
              value={password}
              disabled={pending}
              onChange={(event) => {
                setPassword(event.target.value);
                if (clientNotice) setClientNotice(null);
              }}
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
              value={confirmPassword}
              disabled={pending}
              onChange={(event) => {
                setConfirmPassword(event.target.value);
                if (clientNotice) setClientNotice(null);
              }}
              required
            />
          </label>
          <button disabled={pending}>{pending ? 'Updating password…' : 'Update password'}</button>
        </form>
      )}
    </section>
  );
}

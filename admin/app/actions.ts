'use server';

import { redirect } from 'next/navigation';
import {
  adminUrl,
  apiRequest,
  authUrl,
  publishableKey,
  removeSession,
  saveSession,
  sessionToken,
} from './session';

function resetRedirectUrl(): string | undefined {
  const candidate =
    adminUrl?.trim() ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : process.env.VERCEL_URL
        ? `https://${process.env.VERCEL_URL}`
        : undefined);
  if (!candidate) return undefined;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined;
    return new URL('/reset-password', parsed.origin).toString();
  } catch {
    return undefined;
  }
}

export async function signIn(form: FormData) {
  const email = form.get('email');
  const password = form.get('password');
  if (!authUrl || !publishableKey) redirect('/ops?notice=setup');
  if (typeof email !== 'string' || typeof password !== 'string')
    redirect('/ops?notice=credentials');
  const response = await fetch(new URL('/auth/v1/token?grant_type=password', authUrl), {
    method: 'POST',
    headers: { apikey: publishableKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim(), password }),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  }).catch(() => null);
  if (!response || response.status >= 500) redirect('/ops?notice=unavailable');
  if (!response.ok) redirect('/ops?notice=credentials');
  const session = await response.json();
  if (typeof session.access_token !== 'string' || !Number.isFinite(session.expires_in))
    redirect('/ops?notice=unavailable');
  const check = await apiRequest(session.access_token, '/auth/admin/check').catch(() => null);
  if (!check || check.status >= 500) redirect('/ops?notice=unavailable');
  if (!check.ok) redirect('/ops?notice=denied');
  await saveSession(session.access_token, session.expires_in);
  redirect('/ops');
}

export async function signOut() {
  const token = await sessionToken();
  await removeSession();
  if (token && authUrl && publishableKey) {
    await fetch(new URL('/auth/v1/logout?scope=local', authUrl), {
      method: 'POST',
      headers: { apikey: publishableKey, Authorization: 'Bearer ' + token },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    }).catch(() => null);
  }
  redirect('/ops');
}

export async function requestPasswordReset(form: FormData) {
  if (!authUrl || !publishableKey) redirect('/ops?mode=forgot&notice=setup');
  const rawEmail = form.get('email');
  const email = typeof rawEmail === 'string' ? rawEmail.trim() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 320) {
    redirect('/ops?mode=forgot&notice=invalid_email');
  }
  const redirectTo = resetRedirectUrl();
  const response = await fetch(new URL('/auth/v1/recover', authUrl), {
    method: 'POST',
    headers: { apikey: publishableKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, ...(redirectTo ? { redirect_to: redirectTo } : {}) }),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  }).catch(() => null);
  if (!response || response.status >= 500) redirect('/ops?mode=forgot&notice=unavailable');
  if (response.status === 429) redirect('/ops?mode=forgot&notice=rate_limited');
  redirect('/ops?notice=reset_sent');
}

export async function completePasswordReset(form: FormData) {
  if (!authUrl || !publishableKey) redirect('/reset-password?notice=setup');
  const password = String(form.get('password') ?? '');
  const confirmPassword = String(form.get('confirmPassword') ?? '');
  const rawAccessToken = String(form.get('accessToken') ?? '').trim();
  const rawTokenHash = String(form.get('tokenHash') ?? '').trim();

  if (password.length < 8 || password.length > 128) {
    redirect('/reset-password?notice=weak_password');
  }
  if (password !== confirmPassword) {
    redirect('/reset-password?notice=password_mismatch');
  }

  let bearer = rawAccessToken.length > 0 && rawAccessToken.length <= 8192 ? rawAccessToken : '';
  if (!bearer && rawTokenHash.length > 0 && rawTokenHash.length <= 512) {
    const verify = await fetch(new URL('/auth/v1/verify', authUrl), {
      method: 'POST',
      headers: { apikey: publishableKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'recovery', token_hash: rawTokenHash }),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    }).catch(() => null);
    if (!verify || verify.status >= 500) redirect('/reset-password?notice=unavailable');
    if (!verify.ok) redirect('/reset-password?notice=reset_invalid');
    const verified = (await verify.json().catch(() => null)) as { access_token?: unknown } | null;
    if (typeof verified?.access_token === 'string') bearer = verified.access_token;
  }

  if (!bearer) redirect('/reset-password?notice=reset_invalid');

  const update = await fetch(new URL('/auth/v1/user', authUrl), {
    method: 'PUT',
    headers: {
      apikey: publishableKey,
      Authorization: 'Bearer ' + bearer,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ password }),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  }).catch(() => null);

  if (!update || update.status >= 500) redirect('/reset-password?notice=unavailable');
  if (!update.ok) redirect('/reset-password?notice=reset_invalid');

  await removeSession();
  redirect('/reset-password?status=updated');
}

export async function decide(form: FormData) {
  const token = await sessionToken();
  if (!token) redirect('/ops?notice=expired');
  const id = String(form.get('id') ?? '');
  const status = form.get('status');
  const reason = String(form.get('reason') ?? '').trim();
  if (
    !/^[0-9a-f-]{36}$/i.test(id) ||
    !['approved', 'rejected'].includes(String(status)) ||
    !reason ||
    reason.length > 500
  )
    redirect('/ops?view=transfers&notice=invalid');
  const result = await apiRequest(
    token,
    '/operations/topups/' + encodeURIComponent(id) + '/decision',
    { status, reason },
  ).catch(() => null);
  if (result?.status === 401) {
    await removeSession();
    redirect('/ops?notice=expired');
  }
  const notice = result?.ok ? status : result?.status === 409 ? 'conflict' : 'verify';
  redirect('/ops?view=transfers&notice=' + notice);
}

export async function recordDecision(form: FormData) {
  const token = await sessionToken();
  if (!token) redirect('/ops?notice=expired');
  const view = String(form.get('view'));
  if (!['jobs', 'mechanics', 'reports', 'disputes'].includes(view)) redirect('/ops?notice=invalid');
  const id = encodeURIComponent(String(form.get('id')));
  const result = await apiRequest(token, '/operations/decisions/' + id, {
    action: form.get('action'),
    version: Number(form.get('version')),
    commandId: form.get('commandId'),
    reason: String(form.get('reason') ?? '').trim(),
  }).catch(() => null);
  if (result?.status === 401) {
    await removeSession();
    redirect('/ops?notice=expired');
  }
  const notice = result?.ok
    ? 'recorded'
    : result?.status === 409
      ? 'stale'
      : result?.status === 403
        ? 'denied'
        : result?.status === 400
          ? 'invalid'
          : 'unconfirmed';
  redirect('/ops?view=' + view + '&notice=' + notice);
}

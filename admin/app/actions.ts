'use server';

import { redirect } from 'next/navigation';
import {
  apiRequest,
  authUrl,
  publishableKey,
  removeSession,
  saveSession,
  sessionToken,
} from './session';

export async function signIn(form: FormData) {
  const email = form.get('email');
  const password = form.get('password');
  if (!authUrl || !publishableKey) redirect('/?notice=setup');
  if (typeof email !== 'string' || typeof password !== 'string') redirect('/?notice=credentials');
  const response = await fetch(new URL('/auth/v1/token?grant_type=password', authUrl), {
    method: 'POST',
    headers: { apikey: publishableKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim(), password }),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  }).catch(() => null);
  if (!response || response.status >= 500) redirect('/?notice=unavailable');
  if (!response.ok) redirect('/?notice=credentials');
  const session = await response.json();
  if (typeof session.access_token !== 'string' || !Number.isFinite(session.expires_in))
    redirect('/?notice=unavailable');
  const check = await apiRequest(session.access_token, '/auth/admin/check').catch(() => null);
  if (!check || check.status >= 500) redirect('/?notice=unavailable');
  if (!check.ok) redirect('/?notice=denied');
  await saveSession(session.access_token, session.expires_in);
  redirect('/');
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
  redirect('/');
}

export async function decide(form: FormData) {
  const token = await sessionToken();
  if (!token) redirect('/?notice=expired');
  const id = String(form.get('id') ?? '');
  const status = form.get('status');
  const reason = String(form.get('reason') ?? '').trim();
  if (
    !/^[0-9a-f-]{36}$/i.test(id) ||
    !['approved', 'rejected'].includes(String(status)) ||
    !reason ||
    reason.length > 500
  )
    redirect('/?view=transfers&notice=invalid');
  const result = await apiRequest(
    token,
    '/operations/topups/' + encodeURIComponent(id) + '/decision',
    { status, reason },
  ).catch(() => null);
  if (result?.status === 401) {
    await removeSession();
    redirect('/?notice=expired');
  }
  const notice = result?.ok ? status : result?.status === 409 ? 'conflict' : 'verify';
  redirect('/?view=transfers&notice=' + notice);
}

export async function recordDecision(form: FormData) {
  const token = await sessionToken();
  if (!token) redirect('/?notice=expired');
  const view = String(form.get('view'));
  if (!['jobs', 'mechanics', 'reports', 'disputes'].includes(view)) redirect('/?notice=invalid');
  const id = encodeURIComponent(String(form.get('id')));
  const result = await apiRequest(token, '/operations/decisions/' + id, {
    action: form.get('action'),
    version: Number(form.get('version')),
    commandId: form.get('commandId'),
    reason: String(form.get('reason') ?? '').trim(),
  }).catch(() => null);
  if (result?.status === 401) {
    await removeSession();
    redirect('/?notice=expired');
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
  redirect('/?view=' + view + '&notice=' + notice);
}

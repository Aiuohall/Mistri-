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
  if (response?.status === 429) redirect('/ops?mode=forgot&notice=rate_limited');
  if (!response?.ok) redirect('/ops?mode=forgot&notice=reset_failed');
  redirect('/ops?notice=reset_sent');
}

export type ResetPasswordState = {
  status: 'idle' | 'updated' | 'error';
  message?: string;
  fatal?: boolean;
  sessionToken?: string;
};

export async function completePasswordReset(
  _prev: ResetPasswordState,
  form: FormData,
): Promise<ResetPasswordState> {
  if (!authUrl || !publishableKey) {
    return {
      status: 'error',
      message: 'Password recovery is not configured right now. Try again later.',
      fatal: false,
    };
  }
  const password = String(form.get('password') ?? '');
  const confirmPassword = String(form.get('confirmPassword') ?? '');
  const rawAccessToken = String(form.get('accessToken') ?? '').trim();
  const rawTokenHash = String(form.get('tokenHash') ?? '').trim();

  if (password.length < 8 || password.length > 128) {
    return {
      status: 'error',
      message: 'Choose a password between 8 and 128 characters.',
      fatal: false,
    };
  }
  if (password !== confirmPassword) {
    return {
      status: 'error',
      message: 'The two passwords did not match. Try again.',
      fatal: false,
    };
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
    if (!verify || verify.status >= 500) {
      return {
        status: 'error',
        message: 'The authentication service is unavailable. Please try again.',
        fatal: false,
      };
    }
    if (!verify.ok) {
      return {
        status: 'error',
        message:
          'This recovery link is invalid or expired. Open the Mistri app and tap "Forgot password?" to request a fresh link.',
        fatal: true,
      };
    }
    const verified = (await verify.json().catch(() => null)) as { access_token?: unknown } | null;
    if (typeof verified?.access_token === 'string') bearer = verified.access_token;
  }

  if (!bearer) {
    return {
      status: 'error',
      message:
        'This recovery link is missing or expired. Open the Mistri app and tap "Forgot password?" to request a fresh link.',
      fatal: true,
    };
  }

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

  if (!update || update.status >= 500) {
    return {
      status: 'error',
      message: 'The authentication service is temporarily unavailable. Try again.',
      fatal: false,
      sessionToken: bearer,
    };
  }

  if (!update.ok) {
    const body = (await update.json().catch(() => null)) as {
      error_code?: string;
      code?: string;
      msg?: string;
      message?: string;
    } | null;
    const code = String(body?.error_code ?? body?.code ?? '').toLowerCase();
    const detail = String(body?.msg ?? body?.message ?? '');

    if (code === 'same_password' || /different from the old password/i.test(detail)) {
      return {
        status: 'error',
        message: 'Choose a new password that is different from your previous password.',
        fatal: false,
        sessionToken: bearer,
      };
    }
    if (code === 'weak_password' || /weak/i.test(code)) {
      return {
        status: 'error',
        message:
          detail || 'Choose a stronger password (at least 8 characters with letters and numbers).',
        fatal: false,
        sessionToken: bearer,
      };
    }
    if (update.status === 429 || code === 'over_request_rate_limit') {
      return {
        status: 'error',
        message: 'Too many attempts. Wait a minute and try again.',
        fatal: false,
        sessionToken: bearer,
      };
    }
    if (update.status === 422) {
      return {
        status: 'error',
        message:
          detail || 'Password could not be updated. Choose a different password and try again.',
        fatal: false,
        sessionToken: bearer,
      };
    }

    return {
      status: 'error',
      message:
        'This recovery link has expired or was already used. Open the Mistri app and tap "Forgot password?" to request a fresh link.',
      fatal: true,
    };
  }

  await removeSession();
  return { status: 'updated' };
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
  if (
    !['jobs', 'mechanics', 'accounts', 'reports', 'disputes', 'cancellations', 'profiles'].includes(
      view,
    )
  )
    redirect('/ops?notice=invalid');
  const taka = form.get('amount');
  const account = String(form.get('account') ?? '');
  const id = encodeURIComponent(String(form.get('id')));
  const result = await apiRequest(token, '/operations/decisions/' + id, {
    action: form.get('action'),
    version: Number(form.get('version')),
    commandId: form.get('commandId'),
    reason: String(form.get('reason') ?? '').trim(),
    ...(taka === null ? {} : { amount: Math.round(Number(taka) * 100) }),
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
  redirect(
    '/ops?view=' +
      view +
      '&notice=' +
      notice +
      (account ? '&q=' + encodeURIComponent(account) : ''),
  );
}

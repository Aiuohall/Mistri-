import 'server-only';
import { cookies } from 'next/headers';
import { cache } from 'react';

const cookieName = 'mistri_staff';
export const apiUrl = process.env.MISTRI_API_URL || 'http://127.0.0.1:3000';
export const authUrl = process.env.SUPABASE_URL;
export const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;
export const adminUrl = process.env.MISTRI_ADMIN_URL;

export async function sessionToken() {
  return (await cookies()).get(cookieName)?.value;
}

export async function saveSession(token: string, expiresIn: number) {
  (await cookies()).set(cookieName, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: Math.min(expiresIn, 3600),
  });
}

export async function removeSession() {
  (await cookies()).delete(cookieName);
}

export async function apiRequest(token: string, path: string, body?: object) {
  return fetch(new URL(path, apiUrl), {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(body ? 10000 : 25000),
  });
}

/**
 * Reads from the API at most once per page, so a page can start several reads early and in
 * parallel. A cut-off or non-JSON answer counts as a failure instead of crashing the page.
 */
export const apiGet = cache(async (token: string, path: string) => {
  const response = await apiRequest(token, path).catch(() => null);
  if (!response?.ok) return { ok: false, status: response?.status ?? 503, data: null };
  const data: unknown = await response.json().catch(() => null);
  return data === null ? { ok: false, status: 502, data } : { ok: true, status: 200, data };
});

/** One page of a queue, or null when the answer is missing or malformed. */
export function readPage<T>(data: unknown): { items: T[]; next: string | null } | null {
  const page = data as { items?: unknown; next?: unknown } | null;
  if (!Array.isArray(page?.items)) return null;
  return { items: page.items as T[], next: typeof page.next === 'string' ? page.next : null };
}

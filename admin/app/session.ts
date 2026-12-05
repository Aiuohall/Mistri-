import 'server-only';
import { cookies } from 'next/headers';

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
    signal: AbortSignal.timeout(10000),
  });
}

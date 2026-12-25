import { after } from 'next/server';
import { authUrl, publishableKey, removeSession, sessionToken } from '../session';

/**
 * A normal form post, so the browser drops the session as soon as this answers. Telling Supabase
 * happens afterwards: waiting for it let a quick click elsewhere cancel the whole sign-out.
 */
export async function POST(request: Request) {
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin') return new Response('Forbidden', { status: 403 });
  const token = await sessionToken();
  await removeSession();
  if (token && authUrl && publishableKey) {
    const logout = new URL('/auth/v1/logout?scope=local', authUrl);
    const headers = { apikey: publishableKey, Authorization: 'Bearer ' + token };
    after(() =>
      fetch(logout, {
        method: 'POST',
        headers,
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      }).catch(() => null),
    );
  }
  return new Response(null, {
    status: 303,
    headers: { Location: '/ops', 'Cache-Control': 'private, no-store' },
  });
}

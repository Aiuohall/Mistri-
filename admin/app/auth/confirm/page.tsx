import { authUrl, publishableKey } from '../../session';
import { ConfirmClient, type ConfirmStatus } from './confirm-client';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Email Confirmation — Mistri',
  robots: { index: false, follow: false },
};

type Params = Promise<Record<string, string | string[] | undefined>>;

const ALLOWED_TYPES = new Set(['signup', 'email', 'email_change', 'magiclink', 'invite']);

async function verifyTokenHash(tokenHash: string, type: string): Promise<ConfirmStatus> {
  if (!authUrl || !publishableKey) return 'unavailable';
  const response = await fetch(new URL('/auth/v1/verify', authUrl), {
    method: 'POST',
    headers: { apikey: publishableKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type, token_hash: tokenHash }),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  }).catch(() => null);
  if (!response || response.status >= 500) return 'unavailable';
  return response.ok ? 'verified' : 'invalid';
}

export default async function ConfirmEmailPage({ searchParams }: { searchParams: Params }) {
  const params = await searchParams;
  const errorParam =
    typeof params.error_description === 'string'
      ? params.error_description
      : typeof params.error === 'string'
        ? params.error
        : '';
  const tokenHash = typeof params.token_hash === 'string' ? params.token_hash.trim() : '';
  const typeParam = typeof params.type === 'string' ? params.type.trim() : 'signup';
  const safeType = ALLOWED_TYPES.has(typeParam) ? typeParam : 'signup';

  let status: ConfirmStatus = 'verified';
  if (errorParam) {
    status = 'invalid';
  } else if (tokenHash && tokenHash.length <= 512) {
    status = await verifyTokenHash(tokenHash, safeType);
  }

  return (
    <>
      <header>
        <div className="bar">
          <a className="brand" href="/">
            <img className="brand-logo" src="/logo.png" alt="" width={32} height={32} />
            Mistri <span>Account</span>
          </a>
        </div>
      </header>
      <main>
        <ConfirmClient initialStatus={status} />
      </main>
    </>
  );
}

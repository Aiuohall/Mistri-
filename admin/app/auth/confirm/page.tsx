import { authUrl, publishableKey } from '../../session';

export const dynamic = 'force-dynamic';

type Params = Promise<Record<string, string | string[] | undefined>>;

const ALLOWED_TYPES = new Set(['signup', 'email', 'email_change', 'magiclink', 'invite']);

async function verifyTokenHash(
  tokenHash: string,
  type: string,
): Promise<'verified' | 'invalid' | 'unavailable'> {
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

  let status: 'verified' | 'invalid' | 'unavailable' = 'verified';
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
        <section className="signin">
          <img className="signin-logo" src="/logo.png" alt="Mistri" width={52} height={52} />
          <p className="kicker">Email confirmation</p>
          {status === 'verified' ? (
            <>
              <h1>Email confirmed</h1>
              <p className="notice">
                Your Mistri account email is verified. Open the Mistri mobile app and sign in to
                finish setting up your Customer or Mechanic profile.
              </p>
              <p className="controls">
                <a className="button-link" href="mistri://auth/confirm">
                  Open Mistri App
                </a>
              </p>
              <p className="meta">
                If the button does not open Mistri automatically on this device, simply switch back
                to the Mistri app and sign in with your email and password.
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
      </main>
    </>
  );
}

import { redirect } from 'next/navigation';
import { AuthHashRouter } from './auth-hash-router';

export const dynamic = 'force-dynamic';

const CONFIRM_TYPES = new Set(['signup', 'email', 'email_change', 'magiclink', 'invite']);

type Params = Promise<Record<string, string | string[] | undefined>>;

function buildQuery(params: Record<string, string | string[] | undefined>, keys: string[]): string {
  const query = new URLSearchParams();
  for (const key of keys) {
    const value = params[key];
    if (typeof value === 'string' && value.trim()) query.set(key, value.trim());
  }
  const encoded = query.toString();
  return encoded ? '?' + encoded : '';
}

export default async function Home({ searchParams }: { searchParams: Params }) {
  const params = await searchParams;
  const type = typeof params.type === 'string' ? params.type.trim().toLowerCase() : '';
  const hasTokenHash = typeof params.token_hash === 'string' && params.token_hash.trim().length > 0;
  const hasError =
    (typeof params.error === 'string' && params.error.trim().length > 0) ||
    (typeof params.error_description === 'string' && params.error_description.trim().length > 0);

  if (type === 'recovery') {
    redirect(
      '/reset-password' + buildQuery(params, ['type', 'token_hash', 'error', 'error_description']),
    );
  }
  if (hasTokenHash || hasError || CONFIRM_TYPES.has(type)) {
    redirect(
      '/auth/confirm' + buildQuery(params, ['type', 'token_hash', 'error', 'error_description']),
    );
  }

  return (
    <>
      <header>
        <div className="bar">
          <a className="brand" href="/">
            <img className="brand-logo" src="/logo.png" alt="" width={32} height={32} />
            Mistri <span>Roadside Help</span>
          </a>
        </div>
      </header>
      <main>
        <AuthHashRouter />
      </main>
    </>
  );
}

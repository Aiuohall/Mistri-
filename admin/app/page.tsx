import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { AuthHashRouter } from './auth-hash-router';
import { Landing } from './landing';
import { siteDescription, siteTitle, siteUrl } from './site';

export const metadata: Metadata = {
  title: siteTitle,
  description: siteDescription,
  alternates: { canonical: '/' },
  robots: { index: true, follow: true },
  openGraph: {
    type: 'website',
    url: siteUrl,
    siteName: 'Mistri',
    locale: 'en_BD',
    title: siteTitle,
    description: siteDescription,
  },
  twitter: { card: 'summary_large_image', title: siteTitle, description: siteDescription },
};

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
      <AuthHashRouter />
      <Landing />
    </>
  );
}

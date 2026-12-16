import { ResetForm } from './reset-form';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Reset Password — Mistri',
  robots: { index: false, follow: false },
};

const notices: Record<string, string> = {
  setup: 'Password recovery is not configured right now. Try again later.',
  unavailable: 'The authentication service is unavailable. Try again.',
  weak_password: 'Choose a password between 8 and 128 characters.',
  password_mismatch: 'The two passwords did not match. Try again.',
  reset_invalid:
    'This recovery link is invalid or expired. Request a new link from the Mistri app.',
};

type Params = Promise<Record<string, string | string[] | undefined>>;

export default async function ResetPasswordPage({ searchParams }: { searchParams: Params }) {
  const params = await searchParams;
  const updated = params.status === 'updated';
  const hasErrorParam = Boolean(
    (typeof params.error === 'string' && params.error.trim()) ||
    (typeof params.error_description === 'string' && params.error_description.trim()),
  );
  const noticeKey = typeof params.notice === 'string' ? params.notice : '';
  const notice = Object.hasOwn(notices, noticeKey)
    ? notices[noticeKey]!
    : hasErrorParam
      ? notices.reset_invalid!
      : null;
  const tokenHash =
    params.type === 'recovery' && typeof params.token_hash === 'string'
      ? params.token_hash.trim()
      : '';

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
        <ResetForm initialTokenHash={tokenHash} notice={notice} updated={updated} />
      </main>
    </>
  );
}

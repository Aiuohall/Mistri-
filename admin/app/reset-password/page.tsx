import { ResetForm } from './reset-form';

export const dynamic = 'force-dynamic';

const notices: Record<string, string> = {
  setup: 'Configure Supabase Auth to enable password recovery.',
  unavailable: 'The authentication service is unavailable. Try again.',
  weak_password: 'Choose a password between 8 and 128 characters.',
  password_mismatch: 'The two passwords did not match. Try again.',
  reset_invalid: 'This recovery link is invalid or expired. Request a new link.',
};

type Params = Promise<Record<string, string | string[] | undefined>>;

export default async function ResetPasswordPage({ searchParams }: { searchParams: Params }) {
  const params = await searchParams;
  const noticeKey = typeof params.notice === 'string' ? params.notice : '';
  const notice = Object.hasOwn(notices, noticeKey) ? notices[noticeKey]! : null;
  const tokenHash =
    params.type === 'recovery' && typeof params.token_hash === 'string' ? params.token_hash : '';

  return (
    <>
      <header>
        <div className="bar">
          <a className="brand" href="/">
            <img className="brand-logo" src="/logo.png" alt="" width={32} height={32} />
            Mistri <span>Operations</span>
          </a>
        </div>
      </header>
      <main>
        <ResetForm initialTokenHash={tokenHash} notice={notice} />
      </main>
    </>
  );
}

import { requestPasswordReset, signIn } from '../actions';
import { NavLink, SignOutButton, WaitForApi } from '../console-client';
import { Queue, queuePath } from '../queues';
import { Audit, queues, StaffQueue, staffQueuePath, type QueueName } from '../staff-queues';
import { apiGet, authUrl, publishableKey, sessionToken } from '../session';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Mistri Operations',
  robots: { index: false, follow: false },
};

const notices: Record<string, string> = {
  recorded: 'Decision recorded.',
  stale:
    'This record changed or already has an open case. Refresh the queue before submitting another decision.',
  unconfirmed: 'Unable to confirm the decision. Check the queue and audit history before retrying.',
  setup: 'Configure Supabase Auth to enable staff sign-in.',
  unavailable: 'The sign-in service is unavailable. Try again.',
  credentials: 'Sign-in failed. Check your email and password.',
  denied: 'This account does not have staff access.',
  expired: 'Your session expired. Sign in again.',
  approved: 'Transfer approved. The wallet credit has been recorded.',
  rejected: 'Transfer rejected. The decision has been recorded.',
  invalid: 'Choose a decision and enter a reason of up to 500 characters.',
  conflict: 'This transfer already has a decision. Check the approved and rejected queues.',
  verify: 'The decision could not be confirmed. Check the transfer history before retrying.',
  reset_sent:
    'If that staff email is registered, a password reset link has been sent. Check your inbox.',
  reset_failed:
    'The reset email could not be sent. Try again later, or ask an administrator to check the Supabase email settings.',
  password_updated: 'Password updated. Sign in with your new password.',
  rate_limited: 'Too many reset requests. Wait a few minutes and try again.',
  invalid_email: 'Enter a valid staff email address.',
};

type Params = Promise<Record<string, string | string[] | undefined>>;

export default async function OperationsConsole({ searchParams }: { searchParams: Params }) {
  const params = await searchParams;
  const token = await sessionToken();
  const status = typeof params.status === 'string' ? params.status : undefined;
  const search = typeof params.q === 'string' ? params.q.trim().slice(0, 120) : undefined;
  const after = typeof params.after === 'string' ? params.after : undefined;
  const requested = (Object.keys(queues) as QueueName[]).find((key) => params.view === key);
  if (token && requested)
    // Started early so it runs beside the calls below; the queue picks up the same answer.
    void apiGet(
      token,
      requested === 'jobs' || requested === 'transfers'
        ? queuePath(requested === 'transfers', status, after).path
        : staffQueuePath(requested, status, after, search).path,
    );
  const [access, alertsResponse] = token
    ? await Promise.all([
        apiGet(token, '/operations/permissions'),
        apiGet(token, '/operations/alerts'),
      ])
    : [null, null];
  const staff = !!token && access?.ok;
  const configured = !!authUrl && !!publishableKey;
  const notice =
    typeof params.notice === 'string' && Object.hasOwn(notices, params.notice)
      ? notices[params.notice]
      : null;
  const waiting = !!token && !!access && !access.ok && ![401, 403].includes(access.status);
  const scopes = Array.isArray(access?.data) ? (access.data as string[]) : [];
  const alerts: {
    openReviews: number;
    openDisputes: number;
    openCancellations?: number;
    pendingMechanics: number;
    pendingProfiles?: number;
  } = {
    openReviews: 0,
    openDisputes: 0,
    pendingMechanics: 0,
    ...(alertsResponse?.data as object | null),
  };
  const alertCounts: Partial<Record<QueueName, number>> = {
    mechanics: alerts.pendingMechanics,
    disputes: alerts.openDisputes,
    cancellations: alerts.openCancellations ?? 0,
    reports: alerts.openReviews,
    profiles: alerts.pendingProfiles ?? 0,
  };
  const alertLinks = [
    { count: alerts.openReviews, href: '/ops?view=reports&status=open', one: 'review alert' },
    { count: alerts.openDisputes, href: '/ops?view=disputes&status=open', one: 'open dispute' },
    {
      count: alerts.openCancellations ?? 0,
      href: '/ops?view=cancellations&status=open',
      one: 'cancelled job',
    },
    {
      count: alerts.pendingMechanics,
      href: '/ops?view=mechanics&status=pending',
      one: 'pending mechanic',
    },
    {
      count: alerts.pendingProfiles ?? 0,
      href: '/ops?view=profiles&status=pending',
      one: 'profile change',
    },
  ].filter((link) => link.count > 0);
  const allowed = (Object.keys(queues) as QueueName[]).filter((key) =>
    scopes.includes(queues[key].scope),
  );
  const view =
    params.view === 'audit' ? 'audit' : (allowed.find((key) => key === requested) ?? allowed[0]);
  const forgotMode = params.mode === 'forgot';
  return (
    <>
      <header>
        <div className="bar">
          <NavLink className="brand" href="/ops">
            <img className="brand-logo" src="/logo.png" alt="" width={32} height={32} />
            Mistri <span>Operations</span>
          </NavLink>
          {token && <SignOutButton />}
        </div>
      </header>
      <main>
        {notice && (
          <p role="status" className="notice">
            {notice}
          </p>
        )}
        {staff && token ? (
          <>
            {!allowed.length ? (
              <p className="notice">
                This staff account has no queue permissions. Contact your administrator.
              </p>
            ) : (
              <>
                {alertLinks.length > 0 && (
                  <div role="status" className="alert-banner">
                    <strong>Operations alert:</strong>{' '}
                    {alertLinks.map((link, index) => (
                      <span key={link.href}>
                        {index > 0 && ' · '}
                        <NavLink href={link.href}>
                          {link.count} {link.one}
                          {link.count === 1 ? '' : 's'}
                        </NavLink>
                      </span>
                    ))}
                  </div>
                )}
                <nav aria-label="Operations queues" className="tabs">
                  {allowed.map((key) => (
                    <NavLink
                      key={key}
                      aria-current={view === key ? 'page' : undefined}
                      href={'/ops?view=' + key}
                    >
                      {queues[key].title}
                      {alertCounts[key] ? ` (${alertCounts[key]})` : ''}
                    </NavLink>
                  ))}
                  <NavLink
                    aria-current={view === 'audit' ? 'page' : undefined}
                    href="/ops?view=audit"
                  >
                    Audit history
                  </NavLink>
                </nav>
                {view === 'audit' ? (
                  <Audit
                    token={token}
                    scopes={scopes}
                    scope={typeof params.scope === 'string' ? params.scope : undefined}
                    before={typeof params.before === 'string' ? params.before : undefined}
                  />
                ) : view === 'jobs' || view === 'transfers' ? (
                  <Queue
                    token={token}
                    transfers={view === 'transfers'}
                    status={status}
                    after={after}
                  />
                ) : (
                  <StaffQueue
                    token={token}
                    view={view}
                    status={status}
                    after={after}
                    search={search}
                  />
                )}
              </>
            )}
          </>
        ) : waiting ? (
          <WaitForApi />
        ) : (
          <section className="signin">
            <img className="signin-logo" src="/logo.png" alt="Mistri" width={52} height={52} />
            <p className="kicker">Operations console</p>
            <h1>{forgotMode ? 'Reset staff password' : 'Staff sign-in'}</h1>
            {token && !forgotMode && (
              <p role="alert">
                {access?.status === 403
                  ? notices.denied
                  : access?.status === 401
                    ? notices.expired
                    : notices.unavailable}
              </p>
            )}
            {!configured ? (
              <p role="status">{notices.setup}</p>
            ) : forgotMode ? (
              <form action={requestPasswordReset}>
                <p className="meta">
                  Enter your staff email address to receive a one-time recovery link from Supabase
                  Auth.
                </p>
                <label>
                  Staff email
                  <input type="email" name="email" autoComplete="username" required />
                </label>
                <button>Send recovery link</button>
                <NavLink href="/ops">Back to sign-in</NavLink>
              </form>
            ) : (
              <form action={signIn}>
                <label>
                  Staff email
                  <input type="email" name="email" autoComplete="username" required />
                </label>
                <label>
                  Password
                  <input type="password" name="password" autoComplete="current-password" required />
                </label>
                <button>Sign in</button>
                <NavLink href="/ops?mode=forgot">Forgot password?</NavLink>
              </form>
            )}
          </section>
        )}
      </main>
    </>
  );
}

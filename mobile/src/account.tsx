import { useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { AppState, Linking, Text } from 'react-native';
import { apiUrl, auth } from './auth';
import { AuthScreens, type AuthNotice, type AuthView } from './auth-screens';
import {
  ApiError,
  createApi,
  readPenalties,
  readProfileChange,
  type UserProfileSummary,
} from './api';
import { Customer } from './customer';
import { Mechanic } from './mechanic';
import { Onboarding } from './onboarding';
import { AccountProfile } from './account-profile';
import { JobUpdates } from './job-updates';
import {
  disablePush,
  enablePush,
  refreshPush,
  supportsPush,
  watchPushToken,
} from './push-installation';
import { stopMechanicBackgroundLocation } from './mechanic-location';
import { TopBar } from './top-bar';
import { Button, Card, Notice, Screen, styles, useBackAction, useCopy } from './ui';
import type { TranslationKey } from './i18n/translations';

function isEmailConfirmedUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return /[?&]confirmed=1(?:&|#|$)/i.test(url) || /\/auth\/confirm(?:[/?#]|$)/i.test(url);
}

export function Account({
  initialEmailConfirmed = false,
}: {
  initialEmailConfirmed?: boolean;
} = {}) {
  const c = useCopy();
  const [session, setSession] = useState<Session | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [role, setRole] = useState<
    'loading' | 'onboarding' | 'customer' | 'mechanic' | 'denied' | 'banned' | 'error'
  >('loading');
  const [banReason, setBanReason] = useState<string | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfileSummary | null>(null);
  const [verifiedUserId, setVerifiedUserId] = useState<string | null>(null);
  const [walletSandbox, setWalletSandbox] = useState(false);
  const [entry, setEntry] = useState<{
    id: number;
    view: AuthView;
    notice: AuthNotice | null;
    issue: TranslationKey | null;
  }>({
    id: 0,
    view: initialEmailConfirmed ? 'signin' : 'welcome',
    notice: initialEmailConfirmed ? 'confirmed' : null,
    issue: null,
  });
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [wakingServer, setWakingServer] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushError, setPushError] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [avatar, setAvatar] = useState<string | null>(null);

  /** A new id remounts the signed-out screens, which empties every text box. */
  function showAuth(
    view: AuthView,
    {
      notice = null,
      issue = null,
    }: { notice?: AuthNotice | null; issue?: TranslationKey | null } = {},
  ) {
    setEntry((previous) => ({ id: previous.id + 1, view, notice, issue }));
  }

  function leaveAccount() {
    setSession(null);
    setUserProfile(null);
    setVerifiedUserId(null);
    setAvatar(null);
    setProfileOpen(false);
    setError(false);
    void stopMechanicBackgroundLocation();
  }

  function showBan(failure: ApiError) {
    setBanReason(failure.reason ?? null);
    setProfileOpen(false);
    setRole('banned');
    void stopMechanicBackgroundLocation();
  }

  useBackAction(session && profileOpen ? () => setProfileOpen(false) : null);

  const api = useMemo(
    () =>
      createApi(apiUrl, async () => {
        const current = (await auth?.auth.getSession())?.data.session;
        if (!current || current.user.id !== session?.user.id) return undefined;
        const expiresSoon =
          typeof current.expires_at === 'number' &&
          current.expires_at * 1000 <= Date.now() + 30_000;
        if (expiresSoon && typeof auth?.auth.refreshSession === 'function') {
          const refreshed = await auth.auth.refreshSession().catch(() => null);
          const next = refreshed?.data.session;
          if (next && next.user.id === session?.user.id) return next.access_token;
        }
        return current.access_token;
      }),
    [session?.user.id],
  );
  useEffect(() => {
    if (!auth) {
      setRestoring(false);
      return;
    }
    let active = true;
    auth.auth
      .getSession()
      .then(({ data, error }) => {
        if (active) {
          setSession(data.session);
          setError(!!error);
          setRestoring(false);
        }
      })
      .catch(() => {
        if (active) {
          setError(true);
          setRestoring(false);
        }
      });
    const { data } = auth.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      setRestoring(false);
    });
    if (AppState.currentState === 'active') auth.auth.startAutoRefresh();
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') auth?.auth.startAutoRefresh();
      else auth?.auth.stopAutoRefresh();
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
      listener.remove();
      auth?.auth.stopAutoRefresh();
    };
  }, []);
  useEffect(() => {
    if (initialEmailConfirmed) showAuth('signin', { notice: 'confirmed' });
  }, [initialEmailConfirmed]);
  useEffect(() => {
    // However this session ends, the next thing to show is an empty sign-in page.
    if (session) showAuth('signin');
  }, [session?.user.id]);
  useEffect(() => {
    let active = true;
    if (typeof Linking.getInitialURL === 'function') {
      void Linking.getInitialURL()
        .then((url) => {
          if (active && isEmailConfirmedUrl(url)) {
            showAuth('signin', { notice: 'confirmed' });
          }
        })
        .catch(() => undefined);
    }
    const sub =
      typeof Linking.addEventListener === 'function'
        ? Linking.addEventListener('url', ({ url }) => {
            if (active && isEmailConfirmedUrl(url)) {
              showAuth('signin', { notice: 'confirmed' });
            }
          })
        : null;
    return () => {
      active = false;
      sub?.remove();
    };
  }, []);
  useEffect(() => {
    let active = true;
    setRole('loading');
    setWakingServer(false);
    setVerifiedUserId(null);
    let slowTimer: ReturnType<typeof setTimeout> | undefined;
    if (session) {
      slowTimer = setTimeout(() => {
        if (active) setWakingServer(true);
      }, 4_000);
      api('/auth/me')
        .then((profile) => {
          if (active) {
            setWakingServer(false);
            const record =
              profile && typeof profile === 'object'
                ? (profile as Partial<UserProfileSummary> & { role?: unknown })
                : null;
            const nextRole = record?.role ?? null;
            if (nextRole === 'customer' || nextRole === 'mechanic') {
              const summary: UserProfileSummary = {
                id: typeof record?.id === 'string' ? record.id : session.user.id,
                email:
                  typeof record?.email === 'string' ? record.email : (session.user.email ?? null),
                phone: typeof record?.phone === 'string' ? record.phone : null,
                fullName: typeof record?.fullName === 'string' ? record.fullName : null,
                cityArea: typeof record?.cityArea === 'string' ? record.cityArea : null,
                role: nextRole,
                onboardingCompleted: record?.onboardingCompleted !== false,
                walletSandbox: record?.walletSandbox === true,
                profileChange: readProfileChange(record),
                penalties: readPenalties(record),
              };
              setUserProfile(summary);
              setWalletSandbox(summary.walletSandbox);
              setVerifiedUserId(session.user.id);
              setRole(summary.onboardingCompleted ? nextRole : 'onboarding');
            } else {
              setUserProfile(null);
              setRole('denied');
            }
          }
        })
        .catch((error) => {
          if (active) {
            setWakingServer(false);
            if (error instanceof ApiError && error.status === 401) {
              leaveAccount();
              showAuth('signin', { issue: 'account.auth_account_deleted' });
              void auth?.auth.signOut({ scope: 'local' }).catch(() => undefined);
            } else if (error instanceof ApiError && error.code === 'ACCOUNT_BANNED') {
              showBan(error);
            } else setRole('error');
          }
        })
        .finally(() => {
          if (slowTimer) clearTimeout(slowTimer);
        });
    }
    return () => {
      active = false;
      if (slowTimer) clearTimeout(slowTimer);
    };
  }, [session?.user.id, api, retry]);
  useEffect(() => {
    if (!session || !verifiedUserId || verifiedUserId !== session.user.id) return;
    let active = true;
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      void api('/auth/me')
        .then((profile) => {
          if (active)
            setUserProfile((current) =>
              current ? { ...current, penalties: readPenalties(profile) } : current,
            );
        })
        .catch((failure) => {
          if (!active || !(failure instanceof ApiError)) return;
          if (failure.status === 401) {
            leaveAccount();
            showAuth('signin', { issue: 'account.auth_account_deleted' });
            void auth?.auth.signOut({ scope: 'local' }).catch(() => undefined);
          } else if (failure.code === 'ACCOUNT_BANNED') showBan(failure);
        });
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, [api, session?.user.id, verifiedUserId]);
  useEffect(() => {
    if (!verifiedUserId || verifiedUserId !== session?.user.id) return;
    let active = true;
    // The picture is decoration: without it the profile shows an initial.
    api('/auth/me/avatar')
      .then((result) => {
        const image = (result as { image?: unknown } | null)?.image;
        if (active) setAvatar(typeof image === 'string' ? image : null);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [api, session?.user.id, verifiedUserId]);
  useEffect(() => {
    setPushEnabled(false);
    setPushError(false);
    if (!supportsPush || !verifiedUserId || verifiedUserId !== session?.user.id) return;
    let active = true;
    const refresh = () => {
      void refreshPush(api, verifiedUserId)
        .then((enabled) => {
          if (active) setPushEnabled(enabled);
        })
        .catch(() => undefined);
    };
    refresh();
    const stopWatchingToken = watchPushToken(api, verifiedUserId);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => {
      active = false;
      sub.remove();
      stopWatchingToken();
    };
  }, [api, session?.user.id, verifiedUserId]);
  async function togglePush(userId: string) {
    setPushBusy(true);
    setPushError(false);
    try {
      if (pushEnabled) {
        await disablePush(api, userId);
        setPushEnabled(false);
      } else {
        const enabled = await enablePush(api, userId);
        setPushEnabled(enabled);
        setPushError(!enabled);
      }
    } catch {
      setPushError(true);
    } finally {
      setPushBusy(false);
    }
  }
  async function signOut() {
    leaveAccount();
    showAuth('signin');
    try {
      if (session) await disablePush(api, session.user.id).catch(() => undefined);
      const result = await auth?.auth.signOut({ scope: 'local' });
      if (result?.error) showAuth('signin', { issue: 'account.please_try_again' });
    } catch {
      showAuth('signin', { issue: 'account.please_try_again' });
    }
  }
  async function handleAccountDeleted() {
    leaveAccount();
    showAuth('signin', { notice: 'account_deleted' });
    await auth?.auth.signOut({ scope: 'local' }).catch(() => undefined);
  }
  if (!auth)
    return (
      <Screen header={<TopBar />}>
        <Notice>{c('account.signin_is_not_available_yet_please_try')}</Notice>
      </Screen>
    );
  if (restoring)
    return (
      <Screen header={<TopBar />}>
        <Text style={styles.mutedText}>{c('account.restoring_session')}</Text>
      </Screen>
    );
  if (!session)
    return (
      <AuthScreens
        key={entry.id}
        initialView={entry.view}
        initialNotice={entry.notice}
        initialIssue={
          entry.issue ?? (error ? 'account.signin_failed_check_your_details_and_connection' : null)
        }
        onSession={setSession}
      />
    );

  const verified = verifiedUserId === session.user.id;
  if (!verified || !userProfile || (role !== 'customer' && role !== 'mechanic'))
    return (
      <Screen header={<TopBar />}>
        {role === 'loading' && (
          <Card>
            <Text style={styles.bodyText}>{c('account.checking_account')}</Text>
            {wakingServer && <Text style={styles.mutedText}>{c('account.waking_server')}</Text>}
          </Card>
        )}
        {role === 'denied' && (
          <Notice>{c('account.this_app_currently_supports_customer_accounts')}</Notice>
        )}
        {role === 'banned' && (
          <Card>
            <Text accessibilityRole="header" style={styles.cardTitle}>
              {c('account.banned_title')}
            </Text>
            <Text style={styles.bodyText}>{c('account.banned_body')}</Text>
            {banReason && (
              <Notice>
                {c('account.banned_reason')}: {banReason}
              </Notice>
            )}
            <Button title={c('account.try_again')} onPress={() => setRetry((value) => value + 1)} />
          </Card>
        )}
        {role === 'error' && (
          <Card>
            <Notice>{c('account.unable_to_load_your_account')}</Notice>
            <Button title={c('account.try_again')} onPress={() => setRetry((value) => value + 1)} />
          </Card>
        )}
        {verified && role === 'onboarding' && (
          <Onboarding
            api={api}
            email={session.user.email}
            onComplete={(completed) => {
              setUserProfile(completed);
              setWalletSandbox(completed.walletSandbox);
              setRole(completed.role);
            }}
          />
        )}
        <Button
          title={c('account.sign_out')}
          variant="ghost"
          icon="log-out-outline"
          onPress={() => void signOut()}
        />
      </Screen>
    );

  if (profileOpen)
    return (
      <AccountProfile
        api={api}
        profile={userProfile}
        avatar={avatar}
        push={
          supportsPush
            ? {
                enabled: pushEnabled,
                busy: pushBusy,
                failed: pushError,
                onToggle: () => void togglePush(session.user.id),
              }
            : undefined
        }
        onAvatar={setAvatar}
        onUpdated={setUserProfile}
        onSignOut={() => void signOut()}
        onDeleted={() => void handleAccountDeleted()}
        onClose={() => setProfileOpen(false)}
      />
    );

  const penalties = userProfile.penalties ?? [];
  const header = (
    <>
      <TopBar
        subtitle={
          (userProfile.fullName ? userProfile.fullName + ' · ' : '') +
          c(role === 'mechanic' ? 'ui.mechanic_mode' : 'ui.customer_mode')
        }
        profile={{
          image: avatar,
          name: userProfile.fullName,
          onPress: () => setProfileOpen(true),
        }}
      />
      {penalties.map((penalty) => (
        <Notice key={penalty.id}>
          {c('account.penalty_due')} ৳{(penalty.amount / 100).toLocaleString('en-US')} —{' '}
          {penalty.reason}. {c('account.penalty_help')}
        </Notice>
      ))}
    </>
  );
  return (
    <JobUpdates key={session.user.id} token={session.access_token}>
      {role === 'customer' ? (
        <Customer
          header={header}
          userId={session.user.id}
          api={api}
          expired={() => void signOut()}
        />
      ) : (
        <Mechanic
          header={header}
          userId={session.user.id}
          api={api}
          expired={() => void signOut()}
          walletSandbox={walletSandbox}
        />
      )}
    </JobUpdates>
  );
}

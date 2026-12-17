import { useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { AppState, Image, Linking, StyleSheet, Text, View } from 'react-native';
import brandLogo from '../assets/icon.png';
import { apiUrl, auth, authRedirectUrl, resetRedirectUrl } from './auth';
import { ApiError, createApi, type UserProfileSummary } from './api';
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
import { Button, Card, Field, Heading, Notice, palette, styles, useCopy } from './ui';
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
    'loading' | 'onboarding' | 'customer' | 'mechanic' | 'denied' | 'error'
  >('loading');
  const [userProfile, setUserProfile] = useState<UserProfileSummary | null>(null);
  const [verifiedUserId, setVerifiedUserId] = useState<string | null>(null);
  const [walletSandbox, setWalletSandbox] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pendingConfirmEmail, setPendingConfirmEmail] = useState('');
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [authIssue, setAuthIssue] = useState<TranslationKey | null>(null);
  const [sent, setSent] = useState(false);
  const [resent, setResent] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [emailConfirmed, setEmailConfirmed] = useState(initialEmailConfirmed);
  const [retry, setRetry] = useState(0);
  const [wakingServer, setWakingServer] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushError, setPushError] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [accountDeleted, setAccountDeleted] = useState(false);

  function clearAuthInputs() {
    setEmail('');
    setPassword('');
    setConfirmPassword('');
  }

  function applyEmailConfirmedRedirect() {
    setAuthMode('signin');
    clearAuthInputs();
    setPendingConfirmEmail('');
    setError(false);
    setAuthIssue(null);
    setSent(false);
    setResent(false);
    setResetSent(false);
    setAccountDeleted(false);
    setEmailConfirmed(true);
  }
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
      if (!next) {
        clearAuthInputs();
        setAuthMode('signin');
      }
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
    if (initialEmailConfirmed) {
      applyEmailConfirmedRedirect();
    }
  }, [initialEmailConfirmed]);
  useEffect(() => {
    let active = true;
    if (typeof Linking.getInitialURL === 'function') {
      void Linking.getInitialURL()
        .then((url) => {
          if (active && isEmailConfirmedUrl(url)) {
            applyEmailConfirmedRedirect();
          }
        })
        .catch(() => undefined);
    }
    const sub =
      typeof Linking.addEventListener === 'function'
        ? Linking.addEventListener('url', ({ url }) => {
            if (active && isEmailConfirmedUrl(url)) {
              applyEmailConfirmedRedirect();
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
              setSession(null);
              clearAuthInputs();
              setAuthMode('signin');
              setUserProfile(null);
              setVerifiedUserId(null);
              setProfileOpen(false);
              setError(false);
              setAuthIssue('account.auth_account_deleted');
              void stopMechanicBackgroundLocation();
              void auth?.auth.signOut({ scope: 'local' }).catch(() => undefined);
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
      void api('/auth/me').catch((failure) => {
        if (active && failure instanceof ApiError && failure.status === 401) {
          setSession(null);
          clearAuthInputs();
          setAuthMode('signin');
          setUserProfile(null);
          setVerifiedUserId(null);
          setProfileOpen(false);
          setError(false);
          setAuthIssue('account.auth_account_deleted');
          void stopMechanicBackgroundLocation();
          void auth?.auth.signOut({ scope: 'local' }).catch(() => undefined);
        }
      });
    });
    return () => {
      active = false;
      sub.remove();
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
    setSession(null);
    clearAuthInputs();
    setPendingConfirmEmail('');
    setAuthMode('signin');
    setUserProfile(null);
    setVerifiedUserId(null);
    setProfileOpen(false);
    setSent(false);
    setResent(false);
    setResetSent(false);
    setEmailConfirmed(false);
    setAccountDeleted(false);
    void stopMechanicBackgroundLocation();
    try {
      if (session) await disablePush(api, session.user.id).catch(() => undefined);
      const result = await auth?.auth.signOut({ scope: 'local' });
      if (result?.error) setError(true);
    } catch {
      setError(true);
    }
  }
  async function handleAccountDeleted() {
    setSession(null);
    clearAuthInputs();
    setPendingConfirmEmail('');
    setAuthMode('signin');
    setUserProfile(null);
    setVerifiedUserId(null);
    setProfileOpen(false);
    setError(false);
    setAuthIssue(null);
    setEmailConfirmed(false);
    setAccountDeleted(true);
    void stopMechanicBackgroundLocation();
    await auth?.auth.signOut({ scope: 'local' }).catch(() => undefined);
  }
  function switchAuthMode(next: 'signin' | 'signup') {
    setAuthMode(next);
    clearAuthInputs();
    setPendingConfirmEmail('');
    setError(false);
    setAuthIssue(null);
    setSent(false);
    setResent(false);
    setResetSent(false);
    setEmailConfirmed(false);
    setAccountDeleted(false);
  }
  function handleEmailChange(value: string) {
    setEmail(value);
    if (error) setError(false);
    if (authIssue) setAuthIssue(null);
    if (accountDeleted) setAccountDeleted(false);
    if (emailConfirmed) setEmailConfirmed(false);
  }
  function handlePasswordChange(value: string) {
    setPassword(value);
    if (error) setError(false);
    if (authIssue) setAuthIssue(null);
  }
  function handleConfirmPasswordChange(value: string) {
    setConfirmPassword(value);
    if (error) setError(false);
    if (authIssue) setAuthIssue(null);
  }
  function submitAuth() {
    if (busy) return;
    const trimmed = email.trim();
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    setError(false);
    setAuthIssue(null);
    setSent(false);
    setResetSent(false);

    if (authMode === 'signin') {
      if (!trimmed || !password) {
        setAuthIssue('account.auth_enter_email_password');
        return;
      }
      if (!emailPattern.test(trimmed)) {
        setAuthIssue('account.auth_invalid_email');
        return;
      }
      void signIn(false);
      return;
    }

    if (!emailPattern.test(trimmed)) {
      setAuthIssue('account.auth_invalid_email');
      return;
    }
    if (password.length < 8) {
      setAuthIssue('account.auth_password_too_short');
      return;
    }
    if (password !== confirmPassword) {
      setAuthIssue('account.auth_passwords_mismatch');
      return;
    }
    void signIn(true);
  }
  async function signIn(register: boolean) {
    if (!auth || busy) return;
    const trimmed = email.trim();
    setBusy(true);
    setError(false);
    setAuthIssue(null);
    setSent(false);
    setResent(false);
    setResetSent(false);
    setEmailConfirmed(false);
    setAccountDeleted(false);
    try {
      const result = register
        ? await auth.auth.signUp({
            email: trimmed,
            password,
            options: { emailRedirectTo: authRedirectUrl },
          })
        : await auth.auth.signInWithPassword({ email: trimmed, password });
      if (result.error) throw result.error;
      if (result.data.session) setSession(result.data.session);
      clearAuthInputs();
      if (register && !result.data.session) {
        setPendingConfirmEmail(trimmed);
        setAuthMode('signin');
        setSent(true);
      } else {
        setPendingConfirmEmail('');
        setSent(false);
      }
    } catch (failure) {
      const detail = failure as { code?: string; name?: string; message?: string };
      setPassword('');
      setConfirmPassword('');
      if (detail.code === 'email_not_confirmed') {
        setPendingConfirmEmail(trimmed);
        setEmail('');
        setAuthIssue('account.auth_email_not_confirmed');
      } else if (detail.code === 'invalid_credentials') {
        setAuthIssue('account.auth_invalid_credentials');
      } else if (
        detail.name === 'AuthRetryableFetchError' ||
        /fetch|network|timeout/i.test(detail.message ?? '')
      ) {
        setAuthIssue('account.auth_connection_error');
      } else if (detail.code === 'weak_password') {
        setAuthIssue('account.auth_weak_password');
      } else {
        setAuthIssue('account.auth_unknown_error');
      }
    } finally {
      setBusy(false);
    }
  }
  async function resendConfirmation() {
    const trimmed = (email.trim() || pendingConfirmEmail.trim()).trim();
    if (!auth || busy || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return;
    if (typeof auth.auth.resend !== 'function') return;
    setBusy(true);
    setError(false);
    setAuthIssue(null);
    setResent(false);
    try {
      const result = await auth.auth.resend({
        type: 'signup',
        email: trimmed,
        options: { emailRedirectTo: authRedirectUrl },
      });
      if (result.error) {
        setAuthIssue('account.auth_connection_error');
        return;
      }
      clearAuthInputs();
      setResent(true);
    } catch {
      setAuthIssue('account.auth_connection_error');
    } finally {
      setBusy(false);
    }
  }
  async function resetPassword() {
    const trimmed = email.trim();
    if (!auth || busy || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return;
    setBusy(true);
    setError(false);
    setAuthIssue(null);
    setSent(false);
    setResent(false);
    setResetSent(false);
    setEmailConfirmed(false);
    setAccountDeleted(false);
    try {
      const result = await auth.auth.resetPasswordForEmail(trimmed, {
        redirectTo: resetRedirectUrl,
      });
      if (result.error) {
        const detail = result.error as { name?: string; message?: string };
        if (
          detail.name === 'AuthRetryableFetchError' ||
          /fetch|network|timeout/i.test(detail.message ?? '')
        ) {
          setAuthIssue('account.auth_connection_error');
          return;
        }
      }
      clearAuthInputs();
      setResetSent(true);
    } catch {
      setAuthIssue('account.auth_connection_error');
    } finally {
      setBusy(false);
    }
  }
  if (!auth) return <Notice>{c('account.signin_is_not_available_yet_please_try')}</Notice>;
  if (restoring)
    return (
      <Card>
        <Text style={styles.mutedText}>{c('account.restoring_session')}</Text>
      </Card>
    );
  if (!session)
    return (
      <Card style={accountStyles.authCard}>
        <View style={accountStyles.authIntro}>
          <View style={accountStyles.authLogoWrap}>
            <Image
              source={brandLogo}
              accessibilityIgnoresInvertColors
              style={accountStyles.authLogoImage}
            />
          </View>
          <Heading>
            {c(authMode === 'signup' ? 'account.create_account' : 'account.welcome')}
          </Heading>
          <Text style={styles.subtitle}>
            {c(authMode === 'signup' ? 'account.signup_subtitle' : 'home.tagline')}
          </Text>
        </View>
        <Field
          key={`${authMode}-email`}
          label={c('account.email')}
          value={email}
          onChangeText={handleEmailChange}
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
        />
        <Field
          key={`${authMode}-password`}
          label={c('account.password')}
          value={password}
          onChangeText={handlePasswordChange}
          secureTextEntry
          autoCapitalize="none"
          autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
        />
        {authMode === 'signup' && (
          <Field
            key="signup-confirm-password"
            label={c('account.confirm_password')}
            value={confirmPassword}
            onChangeText={handleConfirmPasswordChange}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="new-password"
          />
        )}
        {(error || authIssue) && (
          <Notice>
            {c(authIssue ?? 'account.signin_failed_check_your_details_and_connection')}
          </Notice>
        )}
        {emailConfirmed && (
          <View style={accountStyles.infoBanner}>
            <Text style={accountStyles.infoBannerText}>
              {c('account.email_confirmed_title')} {c('account.email_confirmed_body')}
            </Text>
          </View>
        )}
        {accountDeleted && (
          <View style={accountStyles.infoBanner}>
            <Text style={accountStyles.infoBannerText}>{c('account.account_deleted_notice')}</Text>
          </View>
        )}
        {(sent || authIssue === 'account.auth_email_not_confirmed') && (
          <View style={accountStyles.infoBanner}>
            {sent && (
              <Text style={accountStyles.infoBannerText}>
                {c('account.check_your_email_to_confirm_your_account')}
              </Text>
            )}
            {resent && (
              <Text style={accountStyles.infoBannerText}>{c('account.confirmation_resent')}</Text>
            )}
            {/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
              (email.trim() || pendingConfirmEmail.trim()).trim(),
            ) && (
              <Button
                title={c('account.resend_confirmation')}
                variant="secondary"
                size="sm"
                disabled={busy}
                onPress={() => void resendConfirmation()}
              />
            )}
          </View>
        )}
        {resetSent && (
          <View style={accountStyles.infoBanner}>
            <Text style={accountStyles.infoBannerText}>{c('account.reset_email_sent')}</Text>
          </View>
        )}
        <View style={accountStyles.authActions}>
          {authMode === 'signin' ? (
            <>
              <Button
                title={c('account.sign_in')}
                variant="primary"
                disabled={busy}
                onPress={submitAuth}
              />
              <Button
                title={c('account.create_account')}
                variant="secondary"
                disabled={busy}
                onPress={() => switchAuthMode('signup')}
              />
              <Button
                title={c('account.forgot_password')}
                variant="ghost"
                disabled={busy || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())}
                onPress={() => void resetPassword()}
              />
            </>
          ) : (
            <>
              <Button
                title={c('account.create_account')}
                variant="primary"
                disabled={busy}
                onPress={submitAuth}
              />
              <Button
                title={c('account.back_to_sign_in')}
                variant="secondary"
                disabled={busy}
                onPress={() => switchAuthMode('signin')}
              />
            </>
          )}
        </View>
      </Card>
    );
  return (
    <>
      <View style={accountStyles.sessionStrip}>
        <View style={accountStyles.roleBadge}>
          <View style={accountStyles.roleDot} />
          <Text style={accountStyles.roleBadgeText} numberOfLines={1}>
            {userProfile?.fullName
              ? `${userProfile.fullName} · ${role === 'mechanic' ? c('ui.mechanic_mode') : c('ui.customer_mode')}`
              : role === 'mechanic'
                ? c('ui.mechanic_mode')
                : c('ui.customer_mode')}
          </Text>
        </View>
        <View style={accountStyles.sessionActions}>
          {verifiedUserId === session.user.id &&
            (role === 'customer' || role === 'mechanic') &&
            userProfile && (
              <Button
                title={c(profileOpen ? 'profile.back' : 'profile.button')}
                variant={profileOpen ? 'primary' : 'secondary'}
                size="sm"
                disabled={pushBusy}
                onPress={() => setProfileOpen((open) => !open)}
              />
            )}
          {verifiedUserId === session.user.id &&
            (role === 'customer' || role === 'mechanic') &&
            supportsPush && (
              <Button
                title={c(pushEnabled ? 'engagement.disable_push' : 'engagement.enable_push')}
                variant={pushEnabled ? 'secondary' : 'accent'}
                size="sm"
                disabled={pushBusy}
                onPress={() => void togglePush(session.user.id)}
              />
            )}
          <Button
            title={c('account.sign_out')}
            variant="secondary"
            size="sm"
            disabled={pushBusy}
            onPress={() => void signOut()}
          />
        </View>
      </View>
      {error && <Notice>{c('account.please_try_again')}</Notice>}
      {pushError && <Notice>{c('engagement.push_unavailable')}</Notice>}
      {role === 'loading' && (
        <Card>
          <Text style={styles.mutedText}>{c('account.checking_account')}</Text>
          {wakingServer && <Text style={styles.mutedText}>{c('account.waking_server')}</Text>}
        </Card>
      )}
      {role === 'denied' && (
        <Notice>{c('account.this_app_currently_supports_customer_accounts')}</Notice>
      )}
      {role === 'error' && (
        <Card>
          <Notice>{c('account.unable_to_load_your_account')}</Notice>
          <Button title={c('account.try_again')} onPress={() => setRetry((value) => value + 1)} />
        </Card>
      )}
      {verifiedUserId === session.user.id && role === 'onboarding' && (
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
      {verifiedUserId === session.user.id &&
        (role === 'customer' || role === 'mechanic') &&
        (profileOpen && userProfile ? (
          <AccountProfile
            api={api}
            profile={userProfile}
            onUpdated={(updated) => setUserProfile(updated)}
            onDeleted={() => void handleAccountDeleted()}
            onClose={() => setProfileOpen(false)}
          />
        ) : (
          <JobUpdates key={session.user.id} token={session.access_token}>
            {role === 'customer' ? (
              <Customer userId={session.user.id} api={api} expired={() => void signOut()} />
            ) : (
              <Mechanic
                userId={session.user.id}
                api={api}
                expired={() => void signOut()}
                walletSandbox={walletSandbox}
              />
            )}
          </JobUpdates>
        ))}
    </>
  );
}

const accountStyles = StyleSheet.create({
  authCard: {
    padding: 20,
    gap: 14,
  },
  authIntro: {
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  authLogoWrap: {
    width: 64,
    height: 64,
    borderRadius: 18,
    backgroundColor: '#0B251E',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  authLogoImage: {
    width: 64,
    height: 64,
  },
  authActions: {
    gap: 10,
    marginTop: 4,
  },
  infoBanner: {
    backgroundColor: palette.accentSoft,
    borderWidth: 1,
    borderColor: palette.accentBorder,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  infoBannerText: {
    color: palette.primary,
    fontSize: 13,
    fontWeight: '600',
  },
  sessionStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: palette.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  roleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: palette.accentSoft,
    borderWidth: 1,
    borderColor: palette.accentBorder,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  roleDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: palette.accent,
  },
  roleBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: palette.primary,
  },
  sessionActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
});

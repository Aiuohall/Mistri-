import { useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import brandLogo from '../assets/icon.png';
import { auth, authRedirectUrl, resetRedirectUrl } from './auth';
import type { TranslationKey } from './i18n/translations';
import { TopBar } from './top-bar';
import {
  Button,
  FadeAway,
  Field,
  Heading,
  Icon,
  InfoNotice,
  Notice,
  Screen,
  palette,
  styles,
  useBackAction,
  useCopy,
  type IconName,
} from './ui';

export type AuthView = 'welcome' | 'signin' | 'signup' | 'forgot';
export type AuthNotice =
  'confirm_sent' | 'confirm_resent' | 'confirmed' | 'reset_sent' | 'account_deleted';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const NOTICE_COPY: Record<AuthNotice, TranslationKey[]> = {
  confirm_sent: ['account.check_your_email_to_confirm_your_account'],
  confirm_resent: ['account.confirmation_resent'],
  confirmed: ['account.email_confirmed_title', 'account.email_confirmed_body'],
  reset_sent: ['account.reset_email_sent'],
  account_deleted: ['account.account_deleted_notice'],
};

const WELCOME_POINTS: Array<{ icon: IconName; key: TranslationKey }> = [
  { icon: 'location', key: 'welcome.point_location' },
  { icon: 'shield-checkmark', key: 'welcome.point_verified' },
  { icon: 'navigate', key: 'welcome.point_track' },
];

function isConnectionProblem(failure: { name?: string; message?: string }) {
  return (
    failure.name === 'AuthRetryableFetchError' ||
    /fetch|network|timeout/i.test(failure.message ?? '')
  );
}

/**
 * Everything a signed-out person sees. What they type lives only in this
 * component, so it is gone as soon as they sign in, sign out or change page.
 */
export function AuthScreens({
  initialView,
  initialNotice = null,
  initialIssue = null,
  onSession,
}: {
  initialView: AuthView;
  initialNotice?: AuthNotice | null;
  initialIssue?: TranslationKey | null;
  onSession: (session: Session) => void;
}) {
  const c = useCopy();
  const [view, setView] = useState(initialView);
  const [notice, setNotice] = useState(initialNotice);
  const [issue, setIssue] = useState(initialIssue);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [unconfirmedEmail, setUnconfirmedEmail] = useState('');
  const [busy, setBusy] = useState(false);

  function show(next: AuthView, nextNotice: AuthNotice | null = null) {
    // Someone who mistyped their password should not retype their email as well.
    if (next !== 'forgot') setEmail('');
    setPassword('');
    setConfirmPassword('');
    setUnconfirmedEmail('');
    setIssue(null);
    setNotice(nextNotice);
    setView(next);
  }
  useBackAction(view === 'welcome' ? null : () => show(view === 'forgot' ? 'signin' : 'welcome'));

  function edit(change: (value: string) => void) {
    return (value: string) => {
      change(value);
      setIssue(null);
      if (notice === 'confirmed' || notice === 'account_deleted') setNotice(null);
    };
  }

  async function attempt(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setIssue(null);
    setNotice(null);
    try {
      await work();
    } catch {
      setIssue('account.auth_connection_error');
    } finally {
      setBusy(false);
    }
  }

  function submit() {
    const address = email.trim();
    if (view === 'signin' && (!address || !password)) {
      return setIssue('account.auth_enter_email_password');
    }
    if (!EMAIL_PATTERN.test(address)) return setIssue('account.auth_invalid_email');
    if (view === 'signup' && password.length < 8) {
      return setIssue('account.auth_password_too_short');
    }
    if (view === 'signup' && password !== confirmPassword) {
      return setIssue('account.auth_passwords_mismatch');
    }
    void attempt(() => (view === 'forgot' ? sendResetLink(address) : enter(address)));
  }

  async function enter(address: string) {
    if (!auth) return;
    const { data, error } =
      view === 'signup'
        ? await auth.auth.signUp({
            email: address,
            password,
            options: { emailRedirectTo: authRedirectUrl },
          })
        : await auth.auth.signInWithPassword({ email: address, password });
    if (!error) {
      if (data.session) return onSession(data.session);
      // Supabase reports success but sends no email when the address already has a confirmed account.
      if (view === 'signup' && data.user?.identities?.length === 0) {
        show('signin');
        setEmail(address);
        setIssue('account.auth_already_registered');
        return;
      }
      show('signin', view === 'signup' ? 'confirm_sent' : null);
      setUnconfirmedEmail(address);
      return;
    }
    setPassword('');
    setConfirmPassword('');
    if (error.code === 'email_not_confirmed') {
      setUnconfirmedEmail(address);
      setIssue('account.auth_email_not_confirmed');
    } else if (error.code === 'invalid_credentials') {
      setIssue('account.auth_invalid_credentials');
    } else if (isConnectionProblem(error)) {
      setIssue('account.auth_connection_error');
    } else if (error.code === 'over_email_send_rate_limit') {
      setIssue('account.auth_email_rate_limited');
    } else if (error.code === 'weak_password') {
      setIssue('account.auth_weak_password');
    } else {
      setIssue('account.auth_unknown_error');
    }
  }

  async function sendResetLink(address: string) {
    if (!auth) return;
    const { error } = await auth.auth.resetPasswordForEmail(address, {
      redirectTo: resetRedirectUrl,
    });
    // Other errors look like success, so nobody can test which emails have accounts.
    if (error && isConnectionProblem(error)) return setIssue('account.auth_connection_error');
    show('signin', 'reset_sent');
  }

  async function resendConfirmation() {
    if (!auth) return;
    const { error } = await auth.auth.resend({
      type: 'signup',
      email: unconfirmedEmail,
      options: { emailRedirectTo: authRedirectUrl },
    });
    if (error) {
      return setIssue(
        error.code === 'over_email_send_rate_limit'
          ? 'account.auth_email_rate_limited'
          : isConnectionProblem(error)
            ? 'account.auth_connection_error'
            : 'account.auth_email_not_sent',
      );
    }
    setNotice('confirm_resent');
  }

  if (view === 'welcome') {
    return (
      <Screen header={<TopBar />}>
        <View style={local.hero}>
          <Image source={brandLogo} accessibilityIgnoresInvertColors style={local.heroLogo} />
          <Text accessibilityRole="header" style={local.heroTitle}>
            {c('welcome.title')}
          </Text>
        </View>
        <View style={local.points}>
          {WELCOME_POINTS.map((point) => (
            <View key={point.key} style={local.point}>
              <View style={local.pointIcon}>
                <Icon name={point.icon} />
              </View>
              <Text style={local.pointText}>{c(point.key)}</Text>
            </View>
          ))}
        </View>
        <View style={local.actions}>
          <Button title={c('account.create_account')} onPress={() => show('signup')} />
          <Button title={c('account.sign_in')} variant="secondary" onPress={() => show('signin')} />
          <Button
            title={c('ui.call_national_sos')}
            variant="ghost"
            icon="call"
            onPress={() => void Linking.openURL('tel:999').catch(() => undefined)}
          />
        </View>
      </Screen>
    );
  }

  const copy = {
    signin: ['account.welcome', 'account.signin_subtitle', 'account.sign_in'],
    signup: ['account.create_account', 'account.signup_subtitle', 'account.create_account'],
    forgot: ['account.reset_title', 'account.reset_subtitle', 'account.send_reset_link'],
  } as const;
  const [title, subtitle, action] = copy[view];

  return (
    <Screen header={<TopBar />} pageKey={view}>
      <View style={local.intro}>
        <Heading>{c(title)}</Heading>
        <Text style={styles.subtitle}>{c(subtitle)}</Text>
      </View>
      {notice && (
        <FadeAway key={notice} onDone={() => setNotice(null)}>
          <InfoNotice icon={notice.startsWith('confirm_') ? 'mail' : 'checkmark-circle'}>
            <Text accessibilityLiveRegion="polite" style={styles.infoText}>
              {NOTICE_COPY[notice].map((key) => c(key)).join(' ')}
            </Text>
          </InfoNotice>
        </FadeAway>
      )}
      <Field
        label={c('account.email')}
        value={email}
        onChangeText={edit(setEmail)}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        textContentType="username"
        importantForAutofill="yes"
        returnKeyType={view === 'forgot' ? 'send' : 'next'}
        onSubmitEditing={view === 'forgot' ? submit : undefined}
      />
      {view !== 'forgot' && (
        <Field
          label={c('account.password')}
          value={password}
          onChangeText={edit(setPassword)}
          secureTextEntry
          autoCapitalize="none"
          autoComplete={view === 'signup' ? 'new-password' : 'current-password'}
          textContentType={view === 'signup' ? 'newPassword' : 'password'}
          importantForAutofill="yes"
          returnKeyType={view === 'signup' ? 'next' : 'go'}
          onSubmitEditing={view === 'signin' ? submit : undefined}
        />
      )}
      {view === 'signup' && (
        <Field
          label={c('account.confirm_password')}
          value={confirmPassword}
          onChangeText={edit(setConfirmPassword)}
          secureTextEntry
          autoCapitalize="none"
          autoComplete="new-password"
          textContentType="newPassword"
          returnKeyType="go"
          onSubmitEditing={submit}
        />
      )}
      {view === 'signin' && (
        <Pressable
          accessibilityRole="button"
          hitSlop={10}
          disabled={busy}
          onPress={() => show('forgot')}
          style={local.forgot}
        >
          <Text style={local.link}>{c('account.forgot_password')}</Text>
        </Pressable>
      )}
      {issue && <Notice>{c(issue)}</Notice>}
      <Button title={c(action)} disabled={busy} onPress={submit} />
      {unconfirmedEmail !== '' && (
        <Button
          title={c('account.resend_confirmation')}
          variant="secondary"
          disabled={busy}
          onPress={() => void attempt(resendConfirmation)}
        />
      )}
      {view === 'forgot' ? (
        <Button
          title={c('account.back_to_login')}
          variant="ghost"
          icon="arrow-back"
          disabled={busy}
          onPress={() => show('signin')}
        />
      ) : (
        <View style={local.switchRow}>
          <Text style={styles.subtitle}>
            {c(view === 'signin' ? 'account.new_here' : 'welcome.have_account')}
          </Text>
          <Button
            title={c(view === 'signin' ? 'account.create_account' : 'account.sign_in')}
            variant="ghost"
            size="sm"
            disabled={busy}
            onPress={() => show(view === 'signin' ? 'signup' : 'signin')}
          />
        </View>
      )}
    </Screen>
  );
}

const local = StyleSheet.create({
  hero: {
    backgroundColor: palette.ink,
    borderRadius: 18,
    padding: 24,
    gap: 18,
  },
  heroLogo: {
    width: 64,
    height: 64,
  },
  heroTitle: {
    color: '#FFFFFF',
    fontSize: 30,
    lineHeight: 38,
    fontWeight: '800',
  },
  points: {
    gap: 14,
    paddingVertical: 8,
  },
  point: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  pointIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.accentSoft,
  },
  pointText: {
    flex: 1,
    fontSize: 15,
    lineHeight: 21,
    color: palette.textSecondary,
  },
  actions: {
    gap: 10,
  },
  intro: {
    gap: 4,
    paddingVertical: 6,
  },
  forgot: {
    alignSelf: 'flex-end',
  },
  link: {
    color: palette.primary,
    fontSize: 14,
    fontWeight: '700',
  },
  switchRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
  },
});

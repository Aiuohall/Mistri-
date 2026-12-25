import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import type { Session } from '@supabase/supabase-js';
import { AppState, Linking, Text } from 'react-native';
import { Account } from '../src/account';
import { auth } from '../src/auth';
import { Customer } from '../src/customer';
import { AppLocaleProvider } from '../src/i18n/app-locale';
import { Mechanic } from '../src/mechanic';
import { pickAvatar } from '../src/avatar';
import { TERMS_VERSION } from '../src/terms';

jest.mock('../src/auth', () => ({
  apiUrl: 'https://api.example.com',
  authRedirectUrl: 'https://mistri.aiuohall.dev/auth/confirm',
  resetRedirectUrl: 'https://mistri.aiuohall.dev/reset-password',
  auth: {
    auth: {
      getSession: jest.fn(),
      onAuthStateChange: jest.fn(),
      resetPasswordForEmail: jest.fn(),
      resend: jest.fn(),
      signInWithPassword: jest.fn(),
      signUp: jest.fn(),
      signOut: jest.fn(),
      startAutoRefresh: jest.fn(),
      stopAutoRefresh: jest.fn(),
    },
  },
}));
jest.mock('../src/avatar', () => ({
  ...jest.requireActual('../src/avatar'),
  pickAvatar: jest.fn(),
}));
jest.mock('../src/customer', () => ({ Customer: jest.fn(() => null) }));
jest.mock('../src/mechanic', () => ({ Mechanic: jest.fn(() => null) }));
jest.mock('../src/mechanic-location', () => ({
  stopMechanicBackgroundLocation: jest.fn().mockResolvedValue(undefined),
}));

const client = auth!.auth;
const session = { user: { id: 'customer-1' }, access_token: 'token' } as Session;
const originalFetch = globalThis.fetch;
const fetchMock = jest.fn();
// Answered apart from the queued responses, so its timing cannot shift them.
const avatarFetch = jest.fn();
const routedFetch = (url: string, init?: RequestInit) =>
  url.endsWith('/auth/me/avatar') ? avatarFetch(url, init) : fetchMock(url, init);
let sessionChanged: Parameters<typeof client.onAuthStateChange>[0];

beforeEach(() => {
  jest.clearAllMocks();
  globalThis.fetch = routedFetch as typeof fetch;
  fetchMock.mockReset();
  avatarFetch.mockReset();
  avatarFetch.mockResolvedValue({ ok: true, status: 200, json: async () => ({ image: null }) });
  jest.mocked(client.getSession).mockResolvedValue({ data: { session }, error: null });
  jest.mocked(client.signOut).mockResolvedValue({ error: null });
  jest
    .mocked(client.signInWithPassword)
    .mockResolvedValue({ data: { session: null, user: null }, error: null } as unknown as Awaited<
      ReturnType<typeof client.signInWithPassword>
    >);
  jest
    .mocked(client.signUp)
    .mockResolvedValue({ data: { session: null, user: null }, error: null } as unknown as Awaited<
      ReturnType<typeof client.signUp>
    >);
  jest
    .mocked(client.resetPasswordForEmail)
    .mockResolvedValue({ data: {}, error: null } as Awaited<
      ReturnType<typeof client.resetPasswordForEmail>
    >);
  jest
    .mocked(client.resend)
    .mockResolvedValue({ data: {}, error: null } as unknown as Awaited<
      ReturnType<typeof client.resend>
    >);
  jest.mocked(client.onAuthStateChange).mockImplementation((callback) => {
    sessionChanged = callback;
    return { data: { subscription: { id: 'test', callback, unsubscribe: jest.fn() } } };
  });
  jest.mocked(Customer).mockImplementation(({ header }) => (
    <>
      {header}
      <Text>Customer area</Text>
    </>
  ));
  jest.mocked(Mechanic).mockImplementation(() => <Text>Mechanic area</Text>);
});
afterAll(() => {
  globalThis.fetch = originalFetch;
});

const WELCOME = 'Broken down? Get a mechanic to where you are.';

async function account() {
  return render(
    <AppLocaleProvider initialLanguage="en">
      <Account />
    </AppLocaleProvider>,
  );
}

type Ui = Awaited<ReturnType<typeof account>>;
async function openFromWelcome(ui: Ui, button: 'Sign in' | 'Create account') {
  await waitFor(() => expect(ui.getByText(WELCOME)).toBeOnTheScreen());
  await fireEvent.press(ui.getByRole('button', { name: button }));
}

it('mounts the mechanic workflow for verified mechanic profiles', async () => {
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ role: 'mechanic' }) });
  const ui = await account();
  await waitFor(() => expect(ui.getByText('Mechanic area')).toBeOnTheScreen());
  expect(Customer).not.toHaveBeenCalled();
});

it('keeps unsupported roles such as admin outside customer and mechanic routes', async () => {
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ role: 'admin' }) });
  const ui = await account();
  await waitFor(() =>
    expect(
      ui.getByText('This app currently supports customer and mechanic accounts.'),
    ).toBeOnTheScreen(),
  );
  expect(Customer).not.toHaveBeenCalled();
  expect(Mechanic).not.toHaveBeenCalled();
});

it('returns to sign-in with a deleted-account notice when the API rejects a restored session', async () => {
  fetchMock.mockResolvedValue({ ok: false, status: 401 });
  const ui = await account();
  await waitFor(() => expect(ui.getByRole('button', { name: 'Sign in' })).toBeOnTheScreen());
  expect(
    ui.getByText(
      'This account has been deleted or is no longer active. Create a new account to use Mistri.',
    ),
  ).toBeOnTheScreen();
  expect(Customer).not.toHaveBeenCalled();
  expect(Mechanic).not.toHaveBeenCalled();
  expect(client.signOut).toHaveBeenCalledWith({ scope: 'local' });
});

it('signs out immediately on foreground resume if the account was deleted in Supabase', async () => {
  const listeners: Array<(state: string) => void> = [];
  const originalAddEventListener = AppState.addEventListener;
  AppState.addEventListener = jest.fn((_type, handler) => {
    listeners.push(handler as (state: string) => void);
    return { remove: jest.fn() };
  }) as typeof AppState.addEventListener;

  try {
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ role: 'customer' }) })
      .mockResolvedValueOnce({ ok: false, status: 401 });

    const ui = await account();
    await waitFor(() => expect(ui.getByText('Customer area')).toBeOnTheScreen());

    await act(async () => {
      for (const listener of listeners) listener('active');
    });

    await waitFor(() =>
      expect(
        ui.getByText(
          'This account has been deleted or is no longer active. Create a new account to use Mistri.',
        ),
      ).toBeOnTheScreen(),
    );
    expect(client.signOut).toHaveBeenCalledWith({ scope: 'local' });
  } finally {
    AppState.addEventListener = originalAddEventListener;
  }
});

it('does not reuse a customer role when the authenticated user changes to a mechanic or admin', async () => {
  fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ role: 'customer' }) });
  const ui = await account();
  await waitFor(() => expect(ui.getByText('Customer area')).toBeOnTheScreen());
  const priorCustomerRenders = jest.mocked(Customer).mock.calls.length;
  const previousApi = jest.mocked(Customer).mock.calls[0][0].api;
  const mechanicSession = { ...session, user: { id: 'mechanic-1' } } as Session;
  jest.mocked(client.getSession).mockResolvedValue({
    data: { session: mechanicSession },
    error: null,
  });
  fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ role: 'mechanic' }) });
  await act(async () => sessionChanged('SIGNED_IN', mechanicSession));
  await waitFor(() => expect(ui.getByText('Mechanic area')).toBeOnTheScreen());
  expect(Customer).toHaveBeenCalledTimes(priorCustomerRenders);
  expect(ui.queryByText('Customer area')).toBeNull();
  const calls = fetchMock.mock.calls.length;
  await expect(previousApi('/vehicles')).rejects.toMatchObject({ status: 401 });
  expect(fetchMock).toHaveBeenCalledTimes(calls);
});

it('sends a password reset email from its own page and returns to sign-in', async () => {
  jest.mocked(client.getSession).mockResolvedValue({ data: { session: null }, error: null });
  const ui = await account();
  await openFromWelcome(ui, 'Sign in');
  await fireEvent.changeText(ui.getByLabelText('Email'), 'driver@example.com');
  await fireEvent.press(ui.getByRole('button', { name: 'Forgot password?' }));

  expect(ui.getByText('Reset your password')).toBeOnTheScreen();
  expect(ui.queryByLabelText('Password')).toBeNull();
  expect(ui.getByLabelText('Email').props.value).toBe('driver@example.com');
  await fireEvent.press(ui.getByRole('button', { name: 'Send reset link' }));

  await waitFor(() =>
    expect(
      ui.getByText('If an account exists for that email, a password reset link has been sent.'),
    ).toBeOnTheScreen(),
  );
  expect(client.resetPasswordForEmail).toHaveBeenCalledWith('driver@example.com', {
    redirectTo: 'https://mistri.aiuohall.dev/reset-password',
  });
  expect(ui.getByLabelText('Email').props.value).toBe('');
});

it('keeps Sign in and Create account enabled before typing and navigates cleanly to sign-up', async () => {
  jest.mocked(client.getSession).mockResolvedValue({ data: { session: null }, error: null });
  const ui = await account();
  await openFromWelcome(ui, 'Sign in');

  expect(ui.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  expect(ui.getByRole('button', { name: 'Create account' })).toBeEnabled();

  await fireEvent.press(ui.getByRole('button', { name: 'Sign in' }));
  expect(ui.getByText('Enter your email and password to sign in.')).toBeOnTheScreen();
  expect(client.signInWithPassword).not.toHaveBeenCalled();

  await fireEvent.press(ui.getByRole('button', { name: 'Create account' }));
  expect(ui.getByLabelText('Confirm password')).toBeOnTheScreen();
  expect(ui.getByRole('button', { name: 'Create account' })).toBeEnabled();

  await fireEvent.changeText(ui.getByLabelText('Email'), 'newdriver@example.com');
  await fireEvent.changeText(ui.getByLabelText('Password'), 'short');
  await fireEvent.press(ui.getByRole('button', { name: 'Create account' }));
  expect(ui.getByText('Password must be at least 8 characters long.')).toBeOnTheScreen();

  await fireEvent.changeText(ui.getByLabelText('Password'), 'StrongPass123');
  await fireEvent.changeText(ui.getByLabelText('Confirm password'), 'Mismatch123');
  await fireEvent.press(ui.getByRole('button', { name: 'Create account' }));
  expect(ui.getByText('Passwords do not match. Re-enter the same password.')).toBeOnTheScreen();

  await fireEvent.changeText(ui.getByLabelText('Confirm password'), 'StrongPass123');
  await fireEvent.press(ui.getByRole('button', { name: 'Create account' }));

  await waitFor(() =>
    expect(ui.getByText('Check your email to confirm your account.')).toBeOnTheScreen(),
  );
  expect(client.signUp).toHaveBeenCalledWith({
    email: 'newdriver@example.com',
    password: 'StrongPass123',
    options: { emailRedirectTo: 'https://mistri.aiuohall.dev/auth/confirm' },
  });
  expect(ui.getByRole('button', { name: 'Sign in' })).toBeOnTheScreen();
  expect(ui.queryByLabelText('Confirm password')).toBeNull();
  expect(ui.getByLabelText('Email').props.value).toBe('');
  expect(ui.getByLabelText('Password').props.value).toBe('');
  expect(ui.getByRole('button', { name: 'Resend confirmation email' })).toBeOnTheScreen();
});

it('redirects to a clean login screen with cleared inputs after email confirmation deep link', async () => {
  jest.mocked(client.getSession).mockResolvedValue({ data: { session: null }, error: null });
  const urlListeners: Array<(event: { url: string }) => void> = [];
  const originalAddEventListener = Linking.addEventListener;
  Linking.addEventListener = jest.fn((_type, handler) => {
    urlListeners.push(handler as (event: { url: string }) => void);
    return { remove: jest.fn() };
  }) as typeof Linking.addEventListener;

  try {
    const ui = await account();
    await openFromWelcome(ui, 'Sign in');

    await fireEvent.changeText(ui.getByLabelText('Email'), 'old@example.com');
    await fireEvent.changeText(ui.getByLabelText('Password'), 'OldPass123');
    await fireEvent.press(ui.getByRole('button', { name: 'Create account' }));

    expect(ui.getByLabelText('Email').props.value).toBe('');
    expect(ui.getByLabelText('Password').props.value).toBe('');

    await fireEvent.changeText(ui.getByLabelText('Email'), 'confirmme@example.com');
    await act(async () => {
      for (const listener of urlListeners) listener({ url: 'mistri://?confirmed=1' });
    });

    await waitFor(() =>
      expect(
        ui.getByText('Email confirmed! Your email is verified. Sign in below to continue.'),
      ).toBeOnTheScreen(),
    );
    expect(ui.getByRole('button', { name: 'Sign in' })).toBeOnTheScreen();
    expect(ui.queryByLabelText('Confirm password')).toBeNull();
    expect(ui.getByLabelText('Email').props.value).toBe('');
    expect(ui.getByLabelText('Password').props.value).toBe('');
  } finally {
    Linking.addEventListener = originalAddEventListener;
  }
});

async function signUp(ui: Ui, email: string) {
  await openFromWelcome(ui, 'Create account');
  await fireEvent.changeText(ui.getByLabelText('Email'), email);
  await fireEvent.changeText(ui.getByLabelText('Password'), 'StrongPass123');
  await fireEvent.changeText(ui.getByLabelText('Confirm password'), 'StrongPass123');
  await fireEvent.press(ui.getByRole('button', { name: 'Create account' }));
}

it('does not promise an email when the address already has an account', async () => {
  jest.mocked(client.getSession).mockResolvedValue({ data: { session: null }, error: null });
  jest.mocked(client.signUp).mockResolvedValue({
    data: { session: null, user: { id: 'hidden', identities: [] } },
    error: null,
  } as unknown as Awaited<ReturnType<typeof client.signUp>>);
  const ui = await account();
  await signUp(ui, 'driver@example.com');

  await waitFor(() =>
    expect(ui.getByText(/This email already has an account\./)).toBeOnTheScreen(),
  );
  expect(ui.queryByText('Check your email to confirm your account.')).toBeNull();
  expect(ui.queryByRole('button', { name: 'Resend confirmation email' })).toBeNull();
  expect(ui.getByLabelText('Email').props.value).toBe('driver@example.com');
  expect(ui.getByLabelText('Password').props.value).toBe('');
});

it.each([
  ['over_email_send_rate_limit', 'Please wait a minute before asking for another email.'],
  ['unexpected_failure', 'We could not send the email. Please try again in a few minutes.'],
])('explains a failed resend (%s) and keeps the button', async (code, message) => {
  jest.mocked(client.getSession).mockResolvedValue({ data: { session: null }, error: null });
  jest.mocked(client.resend).mockResolvedValue({
    data: {},
    error: { code, message: 'rejected' },
  } as unknown as Awaited<ReturnType<typeof client.resend>>);
  const ui = await account();
  await signUp(ui, 'newdriver@example.com');
  await waitFor(() =>
    expect(ui.getByRole('button', { name: 'Resend confirmation email' })).toBeEnabled(),
  );
  await fireEvent.press(ui.getByRole('button', { name: 'Resend confirmation email' }));

  await waitFor(() => expect(ui.getByText(message)).toBeOnTheScreen());
  expect(ui.getByRole('button', { name: 'Resend confirmation email' })).toBeEnabled();
});

it('fades the confirmation notice out of the empty sign-in page', async () => {
  jest.useFakeTimers();
  try {
    jest.mocked(client.getSession).mockResolvedValue({ data: { session: null }, error: null });
    const ui = await account();
    await openFromWelcome(ui, 'Create account');
    await fireEvent.changeText(ui.getByLabelText('Email'), 'newdriver@example.com');
    await fireEvent.changeText(ui.getByLabelText('Password'), 'StrongPass123');
    await fireEvent.changeText(ui.getByLabelText('Confirm password'), 'StrongPass123');
    await fireEvent.press(ui.getByRole('button', { name: 'Create account' }));
    await waitFor(() =>
      expect(ui.getByText('Check your email to confirm your account.')).toBeOnTheScreen(),
    );
    await act(async () => {
      jest.advanceTimersByTime(15_000);
    });
    expect(ui.queryByText('Check your email to confirm your account.')).toBeNull();
    expect(ui.getByText('Welcome back')).toBeOnTheScreen();
    expect(ui.getByLabelText('Email').props.value).toBe('');
  } finally {
    jest.useRealTimers();
  }
});

it('shows an empty sign-in page after signing out', async () => {
  jest.mocked(client.getSession).mockResolvedValue({ data: { session: null }, error: null });
  jest.mocked(client.signInWithPassword).mockImplementation(async () => {
    jest.mocked(client.getSession).mockResolvedValue({ data: { session }, error: null });
    return { data: { session, user: session.user }, error: null };
  });
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ role: 'customer' }) });
  const ui = await account();
  await openFromWelcome(ui, 'Sign in');
  await fireEvent.changeText(ui.getByLabelText('Email'), 'driver@example.com');
  await fireEvent.changeText(ui.getByLabelText('Password'), 'StrongPass123');
  await fireEvent.press(ui.getByRole('button', { name: 'Sign in' }));
  await waitFor(() => expect(ui.getByText('Customer area')).toBeOnTheScreen());

  await fireEvent.press(ui.getByRole('button', { name: 'Profile' }));
  await fireEvent.press(ui.getByRole('button', { name: 'Sign out' }));
  await waitFor(() => expect(ui.getByText('Welcome back')).toBeOnTheScreen());
  expect(ui.getByLabelText('Email').props.value).toBe('');
  expect(ui.getByLabelText('Password').props.value).toBe('');
  expect(client.signOut).toHaveBeenCalledWith({ scope: 'local' });
});

it('keeps the approved name while a change waits for staff, and saves a profile picture', async () => {
  const me = {
    id: 'customer-1',
    email: 'driver@example.com',
    phone: '+8801711111111',
    fullName: 'Ratul',
    cityArea: 'Dhanmondi, Dhaka',
    role: 'customer',
    onboardingCompleted: true,
    walletSandbox: false,
  };
  fetchMock.mockResolvedValueOnce({ ok: true, json: async () => me }).mockResolvedValueOnce({
    ok: true,
    json: async () => ({
      ...me,
      profileChange: { fullName: 'Abu Ratul', phone: null, status: 'pending' },
    }),
  });
  const ui = await account();
  await waitFor(() => expect(ui.getByText('Customer area')).toBeOnTheScreen());
  await fireEvent.press(ui.getByRole('button', { name: 'Profile' }));
  await fireEvent.changeText(ui.getByLabelText('Full name'), 'Abu Ratul');
  await fireEvent.press(ui.getByRole('button', { name: 'Save changes' }));

  await waitFor(() => expect(ui.getByText('Waiting for approval')).toBeOnTheScreen());
  expect(ui.getByText('Abu Ratul')).toBeOnTheScreen();
  expect(ui.getByLabelText('Full name').props.value).toBe('Ratul');
  expect(ui.queryByText('Profile updated successfully.')).toBeNull();

  jest.mocked(pickAvatar).mockResolvedValue('/9j/AAAA');
  await fireEvent.press(ui.getByRole('button', { name: 'Add profile picture' }));
  await waitFor(() => expect(ui.getByRole('button', { name: 'Remove picture' })).toBeOnTheScreen());
  expect(avatarFetch).toHaveBeenCalledWith(
    'https://api.example.com/auth/me/avatar',
    expect.objectContaining({ method: 'PUT', body: JSON.stringify({ image: '/9j/AAAA' }) }),
  );
});

it('guides a newly verified user through Customer vs Mechanic onboarding', async () => {
  fetchMock
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ role: 'customer', onboardingCompleted: false }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        id: 'customer-1',
        email: 'mech@example.com',
        phone: '+8801712345678',
        fullName: 'Rahim Mia',
        cityArea: 'Mohammadpur, Dhaka',
        role: 'mechanic',
        onboardingCompleted: true,
        walletSandbox: false,
      }),
    });

  const ui = await account();
  await waitFor(() => expect(ui.getByText('Set up your Mistri account')).toBeOnTheScreen());
  await fireEvent.press(ui.getByRole('button', { name: /I am a Mechanic/ }));
  await fireEvent.press(ui.getByRole('button', { name: 'Continue' }));

  await waitFor(() => expect(ui.getByText('Mechanic verification info')).toBeOnTheScreen());
  await fireEvent.changeText(ui.getByLabelText('Full name'), 'Rahim Mia');
  await fireEvent.changeText(ui.getByLabelText('Mobile number (e.g. 017XXXXXXXX)'), '01712345678');
  await fireEvent.changeText(
    ui.getByLabelText('City / Area (e.g. Dhanmondi, Dhaka)'),
    'Mohammadpur, Dhaka',
  );
  await fireEvent.changeText(ui.getByLabelText('Display or garage name'), 'Rahim Auto Care');
  await fireEvent.changeText(
    ui.getByLabelText('Workshop / Garage full address'),
    'Road 4, Bosila, Mohammadpur',
  );
  await fireEvent.changeText(ui.getByLabelText('NID or Trade License number'), '1994261234567');
  await fireEvent.changeText(ui.getByLabelText('Years of experience'), '6');
  await fireEvent.press(ui.getByRole('button', { name: 'Continue' }));

  expect(ui.getByText('Terms and Conditions')).toBeOnTheScreen();
  expect(ui.getByText('For mechanics')).toBeOnTheScreen();
  expect(ui.queryByText('For vehicle owners')).toBeNull();
  expect(ui.getByText(/suspend your account or ban it for life/)).toBeOnTheScreen();
  expect(ui.getByRole('button', { name: 'Submit for approval' })).toBeDisabled();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await fireEvent.press(
    ui.getByRole('checkbox', { name: 'I have read and agree to these Terms and Conditions' }),
  );
  await fireEvent.press(ui.getByRole('button', { name: 'Submit for approval' }));

  await waitFor(() => expect(ui.getByText('Mechanic area')).toBeOnTheScreen());
  expect(fetchMock).toHaveBeenCalledWith(
    'https://api.example.com/auth/onboarding',
    expect.objectContaining({ method: 'POST' }),
  );
  const sent = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/auth/onboarding'));
  expect(JSON.parse(String(sent?.[1]?.body))).toMatchObject({
    role: 'mechanic',
    acceptedTermsVersion: TERMS_VERSION,
  });
});

it('shows vehicle owners their own terms and keeps the form when they go back', async () => {
  fetchMock.mockResolvedValueOnce({
    ok: true,
    json: async () => ({ role: 'customer', onboardingCompleted: false }),
  });
  const ui = await account();
  await waitFor(() => expect(ui.getByText('Set up your Mistri account')).toBeOnTheScreen());
  await fireEvent.press(ui.getByRole('button', { name: 'Continue' }));
  await fireEvent.press(ui.getByRole('button', { name: 'Continue' }));
  expect(ui.getByText('Please fill in all required fields accurately.')).toBeOnTheScreen();

  await fireEvent.changeText(ui.getByLabelText('Full name'), 'Nadia Islam');
  await fireEvent.changeText(ui.getByLabelText('Mobile number (e.g. 017XXXXXXXX)'), '01712345678');
  await fireEvent.changeText(ui.getByLabelText('City / Area (e.g. Dhanmondi, Dhaka)'), 'Dhaka');
  await fireEvent.press(ui.getByRole('button', { name: 'Continue' }));
  expect(ui.getByText('For vehicle owners')).toBeOnTheScreen();
  expect(ui.queryByText('For mechanics')).toBeNull();

  await fireEvent.press(ui.getByRole('button', { name: 'Back' }));
  expect(ui.getByLabelText('Full name').props.value).toBe('Nadia Islam');
});

it('recovers automatically when /auth/me hits a cold-start 503 on first open', async () => {
  fetchMock
    .mockResolvedValueOnce({ ok: false, status: 503 })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ role: 'customer' }) });

  const ui = await account();
  await waitFor(() => expect(ui.getByText('Customer area')).toBeOnTheScreen(), {
    timeout: 5000,
  });
  expect(ui.queryByText('Unable to load your account.')).toBeNull();
});

it('lets a signed-in user update their profile and permanently delete their account', async () => {
  fetchMock
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        id: 'customer-1',
        email: 'driver@example.com',
        phone: '+8801711111111',
        fullName: 'Ratul',
        cityArea: 'Dhanmondi, Dhaka',
        role: 'customer',
        onboardingCompleted: true,
        walletSandbox: false,
      }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        id: 'customer-1',
        email: 'driver@example.com',
        phone: '+8801799999999',
        fullName: 'Abu Ratul',
        cityArea: 'Uttara, Dhaka',
        role: 'customer',
        onboardingCompleted: true,
        walletSandbox: false,
      }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ deleted: true, authRemoved: true }),
    });

  const ui = await account();
  await waitFor(() => expect(ui.getByText('Customer area')).toBeOnTheScreen());

  await fireEvent.press(ui.getByRole('button', { name: 'Profile' }));
  await waitFor(() => expect(ui.getByText('Update profile')).toBeOnTheScreen());

  await fireEvent.changeText(ui.getByLabelText('Full name'), 'Abu Ratul');
  await fireEvent.changeText(
    ui.getByLabelText('Mobile number (e.g. 017XXXXXXXX)'),
    '+8801799999999',
  );
  await fireEvent.changeText(
    ui.getByLabelText('City / Area (e.g. Dhanmondi, Dhaka)'),
    'Uttara, Dhaka',
  );
  await fireEvent.press(ui.getByRole('button', { name: 'Save changes' }));

  await waitFor(() => expect(ui.getByText('Profile updated successfully.')).toBeOnTheScreen());
  expect(fetchMock).toHaveBeenCalledWith(
    'https://api.example.com/auth/me/profile',
    expect.objectContaining({ method: 'PATCH' }),
  );

  await fireEvent.press(ui.getByRole('button', { name: 'Delete my account' }));
  await waitFor(() => expect(ui.getByText('Delete account permanently?')).toBeOnTheScreen());
  await fireEvent.press(ui.getByRole('button', { name: 'Yes, delete permanently' }));

  await waitFor(() =>
    expect(
      ui.getByText(
        'Your account has been permanently deleted. Create a new account if you want to use Mistri again.',
      ),
    ).toBeOnTheScreen(),
  );
  expect(fetchMock).toHaveBeenCalledWith(
    'https://api.example.com/auth/me',
    expect.objectContaining({ method: 'DELETE' }),
  );
  expect(client.signOut).toHaveBeenCalledWith({ scope: 'local' });
});

it('tells a banned user why and shows unpaid penalties to an active one', async () => {
  const me = { id: 'customer-1', role: 'customer', onboardingCompleted: true };
  fetchMock
    .mockResolvedValueOnce({
      ok: false,
      status: 403,
      json: async () => ({ code: 'ACCOUNT_BANNED', reason: 'Paid outside the app' }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        ...me,
        penalties: [{ id: 'penalty-1', amount: 50000, reason: 'False request' }],
      }),
    });
  const ui = await account();
  await waitFor(() => expect(ui.getByText('Your account is banned')).toBeOnTheScreen());
  expect(ui.getByText(/Paid outside the app/)).toBeOnTheScreen();
  expect(ui.getByRole('button', { name: 'Sign out' })).toBeOnTheScreen();

  await fireEvent.press(ui.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(ui.getByText('Customer area')).toBeOnTheScreen());
  expect(ui.queryByText('Your account is banned')).toBeNull();
  expect(ui.getByText(/Penalty due: ৳500 — False request/)).toBeOnTheScreen();
});

import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { AppUpdatePrompt, compareSemver, evaluateAppUpdate } from '../src/app-update';
import { AppLocaleProvider } from '../src/i18n/app-locale';

jest.mock('../src/auth', () => ({
  apiUrl: 'https://api.example.com',
  auth: null,
}));

describe('in-app update version comparison and prompt', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('compares semantic versions numerically', () => {
    expect(compareSemver('0.1.0', '0.2.0')).toBe(-1);
    expect(compareSemver('0.10.0', '0.2.0')).toBe(1);
    expect(compareSemver('1.2.3', '1.2.3')).toBe(0);
    expect(compareSemver('bad', '1.0.0')).toBeNull();
  });

  it('evaluates optional, required, and non-applicable updates safely', () => {
    const payload = {
      latestVersion: '0.2.0',
      minSupportedVersion: '0.1.5',
      androidUrl: 'https://example.com/mistri.apk',
      iosUrl: 'https://testflight.apple.com/join/mistri',
      message: 'New UI & maps',
    };

    expect(evaluateAppUpdate('0.1.0', 'ios', payload)).toEqual({
      currentVersion: '0.1.0',
      latestVersion: '0.2.0',
      updateUrl: 'https://testflight.apple.com/join/mistri',
      message: 'New UI & maps',
      required: true,
    });
    expect(evaluateAppUpdate('0.1.5', 'android', payload)).toEqual({
      currentVersion: '0.1.5',
      latestVersion: '0.2.0',
      updateUrl: 'https://example.com/mistri.apk',
      message: 'New UI & maps',
      required: false,
    });
    expect(evaluateAppUpdate('0.2.0', 'android', payload)).toBeNull();
    expect(evaluateAppUpdate('0.1.0', 'web', payload)).toBeNull();
    expect(
      evaluateAppUpdate('0.1.0', 'android', { ...payload, androidUrl: 'http://unsafe.test/a.apk' }),
    ).toBeNull();
  });

  it('shows a dismissible optional update modal and opens the update link', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        latestVersion: '0.2.0',
        minSupportedVersion: '0.1.0',
        androidUrl: 'https://example.com/mistri.apk',
        iosUrl: 'https://testflight.apple.com/join/mistri',
        message: 'Faster maps and new UI',
      }),
    }) as unknown as typeof fetch;
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);

    const ui = await render(
      <AppLocaleProvider initialLanguage="en">
        <AppUpdatePrompt currentVersionOverride="0.1.0" />
      </AppLocaleProvider>,
    );

    await waitFor(() => expect(ui.getByText('New update available')).toBeOnTheScreen());
    expect(ui.getByText('Faster maps and new UI')).toBeOnTheScreen();

    await fireEvent.press(ui.getByRole('button', { name: 'Update now' }));
    expect(openURL).toHaveBeenCalledWith('https://testflight.apple.com/join/mistri');

    await fireEvent.press(ui.getByRole('button', { name: 'Later' }));
    await waitFor(() => expect(ui.queryByText('New update available')).toBeNull());
  });

  it('hides the Later button when a minimum version update is required', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        latestVersion: '0.3.0',
        minSupportedVersion: '0.2.0',
        androidUrl: 'https://example.com/mistri.apk',
        iosUrl: 'https://testflight.apple.com/join/mistri',
        message: null,
      }),
    }) as unknown as typeof fetch;

    const ui = await render(
      <AppLocaleProvider initialLanguage="en">
        <AppUpdatePrompt currentVersionOverride="0.1.0" />
      </AppLocaleProvider>,
    );

    await waitFor(() => expect(ui.getByText('Update required')).toBeOnTheScreen());
    expect(ui.queryByRole('button', { name: 'Later' })).toBeNull();
    expect(ui.getByRole('button', { name: 'Update now' })).toBeOnTheScreen();
  });
});

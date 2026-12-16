import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { File } from 'expo-file-system';
import * as IntentLauncher from 'expo-intent-launcher';
import * as Updates from 'expo-updates';
import { Linking, Platform } from 'react-native';
import {
  AppUpdatePrompt,
  compareSemver,
  evaluateAppUpdate,
  isDirectApkUrl,
} from '../src/app-update';
import { AppLocaleProvider } from '../src/i18n/app-locale';

jest.mock('../src/auth', () => ({
  apiUrl: 'https://api.example.com',
  auth: null,
}));

jest.mock('expo-updates', () => ({
  isEnabled: false,
  checkForUpdateAsync: jest.fn(),
  fetchUpdateAsync: jest.fn(),
  reloadAsync: jest.fn(),
}));

jest.mock('expo-file-system', () => {
  const mockFile = jest.fn().mockImplementation((...parts: unknown[]) => ({
    uri: parts.map(String).join('/'),
    contentUri: 'content://com.aiuohall.mistri/cache/mistri-update.apk',
  }));
  (mockFile as unknown as { downloadFileAsync: jest.Mock }).downloadFileAsync = jest.fn();
  return {
    File: mockFile,
    Paths: { cache: 'file:///cache' },
  };
});

jest.mock('expo-intent-launcher', () => ({
  startActivityAsync: jest.fn(),
}));

describe('in-app update version comparison, OTA auto-install, and APK installer', () => {
  const originalFetch = globalThis.fetch;
  const originalPlatform = Platform.OS;

  const setPlatform = (os: 'ios' | 'android' | 'web') => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: os });
  };

  beforeEach(() => {
    jest.clearAllMocks();
    setPlatform(originalPlatform as 'ios' | 'android' | 'web');
    (Updates as { isEnabled: boolean }).isEnabled = false;
    jest.mocked(Updates.checkForUpdateAsync).mockResolvedValue({
      isAvailable: false,
    } as Awaited<ReturnType<typeof Updates.checkForUpdateAsync>>);
    jest.mocked(Updates.fetchUpdateAsync).mockResolvedValue({
      isNew: true,
    } as Awaited<ReturnType<typeof Updates.fetchUpdateAsync>>);
    jest.mocked(Updates.reloadAsync).mockResolvedValue(undefined);
    jest.mocked(IntentLauncher.startActivityAsync).mockResolvedValue({
      resultCode: -1,
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    setPlatform(originalPlatform as 'ios' | 'android' | 'web');
    jest.restoreAllMocks();
  });

  it('compares semantic versions numerically and detects direct APK URLs', () => {
    expect(compareSemver('0.1.0', '0.2.0')).toBe(-1);
    expect(compareSemver('0.10.0', '0.2.0')).toBe(1);
    expect(compareSemver('1.2.3', '1.2.3')).toBe(0);
    expect(compareSemver('bad', '1.0.0')).toBeNull();
    expect(isDirectApkUrl('https://expo.dev/artifacts/eas/abc123.apk')).toBe(true);
    expect(isDirectApkUrl('https://play.google.com/store/apps/details?id=com.mistri')).toBe(false);
    expect(isDirectApkUrl('http://insecure.example/app.apk')).toBe(false);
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

  it('shows a dismissible optional update modal and opens the iOS TestFlight link', async () => {
    setPlatform('ios');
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

  it('auto-downloads and reloads an instant OTA update when user taps Update now', async () => {
    setPlatform('android');
    (Updates as { isEnabled: boolean }).isEnabled = true;
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        latestVersion: null,
        minSupportedVersion: null,
        androidUrl: null,
        iosUrl: null,
        message: null,
      }),
    }) as unknown as typeof fetch;
    jest.mocked(Updates.checkForUpdateAsync).mockResolvedValue({
      isAvailable: true,
      manifest: { id: 'ota-2026-12-16' },
    } as unknown as Awaited<ReturnType<typeof Updates.checkForUpdateAsync>>);

    const ui = await render(
      <AppLocaleProvider initialLanguage="en">
        <AppUpdatePrompt currentVersionOverride="0.2.0" />
      </AppLocaleProvider>,
    );

    await waitFor(() => expect(ui.getByText('New update available')).toBeOnTheScreen());
    expect(ui.getByText('Instant app update')).toBeOnTheScreen();

    await fireEvent.press(ui.getByRole('button', { name: 'Update now' }));

    await waitFor(() => expect(Updates.fetchUpdateAsync).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(Updates.reloadAsync).toHaveBeenCalledTimes(1));
  });

  it('downloads an Android APK in-app and launches the native package installer', async () => {
    setPlatform('android');
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        latestVersion: '0.3.0',
        minSupportedVersion: '0.2.0',
        androidUrl: 'https://expo.dev/artifacts/eas/mistri-0.3.0.apk',
        iosUrl: null,
        message: 'Native maps upgrade',
      }),
    }) as unknown as typeof fetch;
    jest.mocked(File.downloadFileAsync).mockImplementation(async (_url, dest, options) => {
      options?.onProgress?.({ bytesWritten: 50, totalBytes: 100 });
      return dest as File;
    });

    const ui = await render(
      <AppLocaleProvider initialLanguage="en">
        <AppUpdatePrompt currentVersionOverride="0.2.0" />
      </AppLocaleProvider>,
    );

    await waitFor(() => expect(ui.getByText('New update available')).toBeOnTheScreen());
    await fireEvent.press(ui.getByRole('button', { name: 'Update now' }));

    await waitFor(() =>
      expect(File.downloadFileAsync).toHaveBeenCalledWith(
        'https://expo.dev/artifacts/eas/mistri-0.3.0.apk',
        expect.anything(),
        expect.objectContaining({ idempotent: true }),
      ),
    );
    await waitFor(() =>
      expect(IntentLauncher.startActivityAsync).toHaveBeenCalledWith('android.intent.action.VIEW', {
        data: 'content://com.aiuohall.mistri/cache/mistri-update.apk',
        flags: 1,
        type: 'application/vnd.android.package-archive',
      }),
    );
  });

  it('offers Retry and Open in browser fallback when automatic APK install fails', async () => {
    setPlatform('android');
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        latestVersion: '0.3.0',
        minSupportedVersion: '0.2.0',
        androidUrl: 'https://expo.dev/artifacts/eas/mistri-0.3.0.apk',
        iosUrl: null,
        message: null,
      }),
    }) as unknown as typeof fetch;
    jest.mocked(File.downloadFileAsync).mockRejectedValueOnce(new Error('network dropped'));
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);

    const ui = await render(
      <AppLocaleProvider initialLanguage="en">
        <AppUpdatePrompt currentVersionOverride="0.2.0" />
      </AppLocaleProvider>,
    );

    await waitFor(() => expect(ui.getByText('New update available')).toBeOnTheScreen());
    await fireEvent.press(ui.getByRole('button', { name: 'Update now' }));

    await waitFor(() =>
      expect(
        ui.getByText('Could not install automatically. Try again or open the download link.'),
      ).toBeOnTheScreen(),
    );
    expect(ui.getByRole('button', { name: 'Try again' })).toBeOnTheScreen();

    await fireEvent.press(ui.getByRole('button', { name: 'Open in browser' }));
    expect(openURL).toHaveBeenCalledWith('https://expo.dev/artifacts/eas/mistri-0.3.0.apk');
  });
});

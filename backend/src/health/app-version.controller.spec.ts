import type { ConfigService } from '@nestjs/config';

import type { EnvironmentVariables } from '../config/environment.validation';
import { AppVersionController } from './app-version.controller';

function makeController(values: Partial<Record<keyof EnvironmentVariables, string>>) {
  const config = {
    get: jest.fn((key: keyof EnvironmentVariables) => values[key] ?? ''),
  } as unknown as ConfigService<EnvironmentVariables, true>;
  return new AppVersionController(config);
}

describe('AppVersionController', () => {
  it('returns null metadata when update env variables are not configured', () => {
    const controller = makeController({});
    expect(controller.getAppVersion()).toEqual({
      latestVersion: null,
      minSupportedVersion: null,
      androidUrl: null,
      iosUrl: null,
      message: null,
    });
  });

  it('returns configured mobile release versions, store URLs, and release notes', () => {
    const controller = makeController({
      MOBILE_LATEST_VERSION: '0.2.0',
      MOBILE_MIN_VERSION: '0.1.5',
      MOBILE_ANDROID_UPDATE_URL: 'https://expo.dev/artifacts/eas/mistri-0.2.0.apk',
      MOBILE_IOS_UPDATE_URL: 'https://testflight.apple.com/join/mistri',
      MOBILE_UPDATE_MESSAGE: 'New UI and live maps.',
    });

    expect(controller.getAppVersion()).toEqual({
      latestVersion: '0.2.0',
      minSupportedVersion: '0.1.5',
      androidUrl: 'https://expo.dev/artifacts/eas/mistri-0.2.0.apk',
      iosUrl: 'https://testflight.apple.com/join/mistri',
      message: 'New UI and live maps.',
    });
  });
});

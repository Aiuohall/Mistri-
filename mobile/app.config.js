import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { withDangerousMod, withGradleProperties } from 'expo/config-plugins';

const PROGUARD_RULES = `
# Preserve AndroidX WorkManager, Room, and Expo module startup classes under R8
-keep class androidx.work.impl.WorkDatabase_Impl { *; }
-keep class * extends androidx.work.InputMerger { *; }
-keep class * extends androidx.room.RoomDatabase { *; }
-keep class expo.modules.** { *; }
`;

function withAndroidReleaseStability(config) {
  let next = withGradleProperties(config, (mod) => {
    const upsert = (key, value) => {
      const existing = mod.modResults.find((item) => item.type === 'property' && item.key === key);
      if (existing) existing.value = value;
      else mod.modResults.push({ type: 'property', key, value });
    };
    upsert('android.enableMinifyInReleaseBuilds', 'false');
    upsert('android.enableShrinkResourcesInReleaseBuilds', 'false');
    return mod;
  });

  next = withDangerousMod(next, [
    'android',
    async (mod) => {
      const proguardPath = path.join(
        mod.modRequest.platformProjectRoot,
        'app',
        'proguard-rules.pro',
      );
      if (fs.existsSync(proguardPath)) {
        const current = fs.readFileSync(proguardPath, 'utf8');
        if (!current.includes('WorkDatabase_Impl')) {
          fs.writeFileSync(proguardPath, current + PROGUARD_RULES);
        }
      }
      return mod;
    },
  ]);

  return next;
}

export default ({ config }) => {
  const androidGoogleMapsApiKey = process.env.GOOGLE_MAPS_API_KEY?.trim();
  const googleServicesFile = process.env.GOOGLE_SERVICES_FILE?.trim();
  const otaRuntimeVersion = process.env.EXPO_OTA_RUNTIME_VERSION?.trim();
  const isPlayStoreProduction = process.env.EAS_BUILD_PROFILE === 'production';
  const basePermissions = Array.isArray(config.android?.permissions)
    ? config.android.permissions
    : [];
  const androidPermissions = isPlayStoreProduction
    ? basePermissions
    : Array.from(new Set([...basePermissions, 'android.permission.REQUEST_INSTALL_PACKAGES']));

  return withAndroidReleaseStability({
    ...config,
    ...(otaRuntimeVersion ? { runtimeVersion: otaRuntimeVersion } : {}),
    android: {
      ...(config.android ?? {}),
      permissions: androidPermissions,
      ...(googleServicesFile ? { googleServicesFile } : {}),
    },
    extra: {
      ...(config.extra ?? {}),
      mapsConfigured: Boolean(androidGoogleMapsApiKey),
    },
    plugins: [
      ...(config.plugins ?? []),
      ...(androidGoogleMapsApiKey ? [['react-native-maps', { androidGoogleMapsApiKey }]] : []),
    ],
  });
};

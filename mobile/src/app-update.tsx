import Constants from 'expo-constants';
import { File, Paths } from 'expo-file-system';
import * as IntentLauncher from 'expo-intent-launcher';
import * as Updates from 'expo-updates';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Linking,
  Modal,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { apiUrl } from './auth';
import { Button, palette, useCopy } from './ui';

export type AppVersionPayload = {
  latestVersion: string | null;
  minSupportedVersion: string | null;
  androidUrl: string | null;
  iosUrl: string | null;
  message: string | null;
};

export type AppUpdateNotice = {
  currentVersion: string;
  latestVersion: string;
  updateUrl: string;
  message: string | null;
  required: boolean;
};

type ActiveUpdate =
  | ({ kind: 'native' } & AppUpdateNotice)
  | {
      kind: 'ota';
      id: string;
      currentVersion: string;
      message: string | null;
      required: false;
    };

type InstallPhase = 'idle' | 'downloading' | 'installing' | 'error';

const SEMVER_PATTERN = /^(\d+)\.(\d+)\.(\d+)$/;
const CHECK_COOLDOWN_MS = 30 * 60 * 1000;
const CHECK_TIMEOUT_MS = 25_000;
const CHECK_MAX_ATTEMPTS = 3;
const CHECK_RETRY_DELAY_MS = 2_500;
const RETRYABLE_UPDATE_STATUSES = new Set([502, 503, 504]);
const ANDROID_INSTALL_MIME_TYPE = 'application/vnd.android.package-archive';
const ANDROID_FLAG_GRANT_READ_URI_PERMISSION = 1;

export function parseSemver(version: string | null | undefined): [number, number, number] | null {
  if (typeof version !== 'string') return null;
  const match = SEMVER_PATTERN.exec(version.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function compareSemver(a: string, b: string): number | null {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

export function isDirectApkUrl(value: string): boolean {
  if (!isHttpsUrl(value)) return false;
  try {
    const parsed = new URL(value);
    const pathname = parsed.pathname.toLowerCase();
    return pathname.endsWith('.apk');
  } catch {
    return false;
  }
}

export function evaluateAppUpdate(
  currentVersion: string | null | undefined,
  platform: string,
  payload: unknown,
): AppUpdateNotice | null {
  if (platform !== 'android' && platform !== 'ios') return null;
  if (!currentVersion || !parseSemver(currentVersion)) return null;
  if (!payload || typeof payload !== 'object') return null;

  const data = payload as Partial<AppVersionPayload>;
  const updateUrl = platform === 'ios' ? data.iosUrl : data.androidUrl;
  if (!isHttpsUrl(updateUrl)) return null;

  const message =
    typeof data.message === 'string' && data.message.trim().length > 0 ? data.message.trim() : null;

  const minCmp =
    typeof data.minSupportedVersion === 'string'
      ? compareSemver(currentVersion, data.minSupportedVersion)
      : null;
  const latestCmp =
    typeof data.latestVersion === 'string'
      ? compareSemver(currentVersion, data.latestVersion)
      : null;

  if (minCmp !== null && minCmp < 0) {
    const targetVersion =
      latestCmp !== null && latestCmp < 0 && data.latestVersion
        ? data.latestVersion
        : data.minSupportedVersion!;
    return {
      currentVersion,
      latestVersion: targetVersion,
      updateUrl,
      message,
      required: true,
    };
  }

  if (latestCmp !== null && latestCmp < 0 && data.latestVersion) {
    return {
      currentVersion,
      latestVersion: data.latestVersion,
      updateUrl,
      message,
      required: false,
    };
  }

  return null;
}

export function AppUpdatePrompt({
  currentVersionOverride,
}: {
  currentVersionOverride?: string;
} = {}) {
  const c = useCopy();
  const [update, setUpdate] = useState<ActiveUpdate | null>(null);
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const [phase, setPhase] = useState<InstallPhase>('idle');
  const [downloadPercent, setDownloadPercent] = useState<number | null>(null);
  const lastCheckAtRef = useRef(0);
  const phaseRef = useRef<InstallPhase>('idle');
  phaseRef.current = phase;

  useEffect(() => {
    if (Platform.OS !== 'android' && Platform.OS !== 'ios') return;
    const currentVersion = currentVersionOverride ?? Constants.expoConfig?.version ?? null;
    if (!currentVersion || !parseSemver(currentVersion)) return;

    let active = true;
    let inFlight = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    const checkOtaUpdate = async (): Promise<ActiveUpdate | null> => {
      if (!Updates.isEnabled) return null;
      try {
        const result = await Updates.checkForUpdateAsync();
        if (!result.isAvailable) return null;
        const manifest =
          'manifest' in result && result.manifest && typeof result.manifest === 'object'
            ? (result.manifest as { id?: unknown })
            : null;
        const id = typeof manifest?.id === 'string' && manifest.id ? manifest.id : 'ota-latest';
        return {
          kind: 'ota',
          id,
          currentVersion,
          message: null,
          required: false,
        };
      } catch {
        return null;
      }
    };

    const fetchNativeUpdate = async (): Promise<AppUpdateNotice | null> => {
      if (!apiUrl) return null;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
      try {
        const response = await fetch(apiUrl.replace(/\/$/, '') + '/app-version', {
          method: 'GET',
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
        if (RETRYABLE_UPDATE_STATUSES.has(response.status)) {
          throw new Error(`Retryable status ${response.status}`);
        }
        if (!response.ok) return null;
        const payload = (await response.json()) as unknown;
        return evaluateAppUpdate(currentVersion, Platform.OS, payload);
      } finally {
        clearTimeout(timeout);
      }
    };

    const check = (attempt = 0) => {
      if (!active || phaseRef.current === 'downloading' || phaseRef.current === 'installing') {
        return;
      }
      if (attempt === 0) {
        const now = Date.now();
        if (inFlight || now - lastCheckAtRef.current < CHECK_COOLDOWN_MS) return;
        lastCheckAtRef.current = now;
        inFlight = true;
      }

      void Promise.allSettled([fetchNativeUpdate(), checkOtaUpdate()]).then(
        ([nativeResult, otaResult]) => {
          if (!active) return;

          const nativeNotice = nativeResult.status === 'fulfilled' ? nativeResult.value : null;
          const otaNotice = otaResult.status === 'fulfilled' ? otaResult.value : null;

          if (nativeNotice) {
            inFlight = false;
            setUpdate({ kind: 'native', ...nativeNotice });
            return;
          }

          if (otaNotice) {
            inFlight = false;
            setUpdate(otaNotice);
            return;
          }

          if (nativeResult.status === 'rejected' && attempt + 1 < CHECK_MAX_ATTEMPTS) {
            retryTimer = setTimeout(() => check(attempt + 1), CHECK_RETRY_DELAY_MS * (attempt + 1));
            return;
          }

          inFlight = false;
          if (nativeResult.status === 'rejected') {
            // Reset cooldown on transient failure so returning to foreground can retry.
            lastCheckAtRef.current = 0;
          }
        },
      );
    };

    check();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => {
      active = false;
      if (retryTimer) clearTimeout(retryTimer);
      sub.remove();
    };
  }, [currentVersionOverride]);

  async function runUpdate() {
    if (!update || phase === 'downloading' || phase === 'installing') return;

    if (update.kind === 'ota') {
      setPhase('downloading');
      setDownloadPercent(null);
      try {
        await Updates.fetchUpdateAsync();
        setPhase('installing');
        await Updates.reloadAsync();
      } catch {
        setPhase('error');
      }
      return;
    }

    if (Platform.OS === 'android' && isDirectApkUrl(update.updateUrl)) {
      setPhase('downloading');
      setDownloadPercent(0);
      try {
        const destination = new File(Paths.cache, 'mistri-update.apk');
        const downloaded = await File.downloadFileAsync(update.updateUrl, destination, {
          idempotent: true,
          onProgress: ({ bytesWritten, totalBytes }) => {
            if (totalBytes > 0) {
              setDownloadPercent(Math.min(100, Math.round((bytesWritten / totalBytes) * 100)));
            }
          },
        });
        setDownloadPercent(100);
        setPhase('installing');
        await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
          data: downloaded.contentUri,
          flags: ANDROID_FLAG_GRANT_READ_URI_PERMISSION,
          type: ANDROID_INSTALL_MIME_TYPE,
        });
        setPhase('idle');
      } catch {
        setPhase('error');
      }
      return;
    }

    void Linking.openURL(update.updateUrl).catch(() => setPhase('error'));
  }

  const updateKey = update
    ? update.kind === 'native'
      ? `native:${update.latestVersion}`
      : `ota:${update.id}`
    : null;
  const visible = Boolean(update && (update.required || dismissedKey !== updateKey));
  if (!visible || !update) return null;

  const isBusy = phase === 'downloading' || phase === 'installing';
  const statusLabel =
    phase === 'downloading'
      ? downloadPercent !== null
        ? `${c('update.downloading')} ${downloadPercent}%`
        : c('update.downloading')
      : phase === 'installing'
        ? c(update.kind === 'ota' ? 'update.restarting' : 'update.installing')
        : null;

  return (
    <Modal
      transparent
      visible={visible}
      animationType="fade"
      statusBarTranslucent
      onRequestClose={update.required || isBusy ? undefined : () => setDismissedKey(updateKey)}
    >
      <View style={updateStyles.backdrop}>
        <View style={updateStyles.card}>
          <View
            style={[
              updateStyles.badge,
              update.required ? updateStyles.badgeRequired : updateStyles.badgeOptional,
            ]}
          >
            <Text
              style={[
                updateStyles.badgeText,
                update.required ? updateStyles.badgeTextRequired : updateStyles.badgeTextOptional,
              ]}
            >
              {update.kind === 'native'
                ? `${c('update.version_label')} ${update.currentVersion} → ${update.latestVersion}`
                : c('update.ota_badge')}
            </Text>
          </View>
          <Text accessibilityRole="header" style={updateStyles.title}>
            {c(update.required ? 'update.required_title' : 'update.available_title')}
          </Text>
          <Text style={updateStyles.message}>{update.message ?? c('update.default_message')}</Text>

          {isBusy && (
            <View style={updateStyles.progressBox}>
              <View style={updateStyles.progressRow}>
                <ActivityIndicator size="small" color={palette.primary} />
                <Text style={updateStyles.progressText}>{statusLabel}</Text>
              </View>
              {downloadPercent !== null && (
                <View style={updateStyles.progressTrack}>
                  <View style={[updateStyles.progressFill, { width: `${downloadPercent}%` }]} />
                </View>
              )}
            </View>
          )}

          {phase === 'error' && (
            <View style={updateStyles.errorBox}>
              <Text accessibilityRole="alert" style={updateStyles.errorText}>
                {c('update.failed')}
              </Text>
            </View>
          )}

          <View style={updateStyles.actions}>
            {!update.required && !isBusy && (
              <Button
                title={c('update.later')}
                variant="secondary"
                style={updateStyles.btn}
                onPress={() => {
                  setPhase('idle');
                  setDownloadPercent(null);
                  setDismissedKey(updateKey);
                }}
              />
            )}
            {phase === 'error' && update.kind === 'native' && (
              <Button
                title={c('update.open_browser')}
                variant="secondary"
                style={updateStyles.btn}
                onPress={() => void Linking.openURL(update.updateUrl).catch(() => undefined)}
              />
            )}
            {!isBusy && (
              <Button
                title={c(phase === 'error' ? 'update.retry' : 'update.now')}
                variant="accent"
                style={updateStyles.btn}
                onPress={() => void runUpdate()}
              />
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const updateStyles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: palette.surface,
    borderRadius: 24,
    padding: 22,
    gap: 12,
    borderWidth: 1,
    borderColor: palette.border,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.22,
    shadowRadius: 24,
    elevation: 8,
  },
  badge: {
    alignSelf: 'center',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderWidth: 1,
  },
  badgeOptional: {
    backgroundColor: palette.accentSoft,
    borderColor: palette.accentBorder,
  },
  badgeRequired: {
    backgroundColor: palette.dangerSoft,
    borderColor: palette.dangerBorder,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  badgeTextOptional: {
    color: palette.primary,
  },
  badgeTextRequired: {
    color: palette.dangerText,
  },
  title: {
    fontSize: 19,
    fontWeight: '800',
    color: palette.text,
    textAlign: 'center',
  },
  message: {
    fontSize: 14,
    color: palette.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
  },
  progressBox: {
    backgroundColor: palette.accentSoft,
    borderWidth: 1,
    borderColor: palette.accentBorder,
    borderRadius: 14,
    padding: 12,
    gap: 8,
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  progressText: {
    fontSize: 13,
    fontWeight: '700',
    color: palette.primary,
  },
  progressTrack: {
    height: 6,
    borderRadius: 999,
    backgroundColor: palette.border,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: palette.accent,
  },
  errorBox: {
    backgroundColor: palette.dangerSoft,
    borderWidth: 1,
    borderColor: palette.dangerBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  errorText: {
    color: palette.dangerText,
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  btn: {
    flex: 1,
  },
});

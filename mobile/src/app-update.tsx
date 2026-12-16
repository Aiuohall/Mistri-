import Constants from 'expo-constants';
import { useEffect, useRef, useState } from 'react';
import { AppState, Linking, Modal, Platform, StyleSheet, Text, View } from 'react-native';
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

const SEMVER_PATTERN = /^(\d+)\.(\d+)\.(\d+)$/;
const CHECK_COOLDOWN_MS = 30 * 60 * 1000;
const CHECK_TIMEOUT_MS = 25_000;
const CHECK_MAX_ATTEMPTS = 3;
const CHECK_RETRY_DELAY_MS = 2_500;
const RETRYABLE_UPDATE_STATUSES = new Set([502, 503, 504]);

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
  const [notice, setNotice] = useState<AppUpdateNotice | null>(null);
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);
  const lastCheckAtRef = useRef(0);

  useEffect(() => {
    if ((Platform.OS !== 'android' && Platform.OS !== 'ios') || !apiUrl) return;
    const currentVersion = currentVersionOverride ?? Constants.expoConfig?.version ?? null;
    if (!currentVersion || !parseSemver(currentVersion)) return;

    let active = true;
    let inFlight = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const check = (attempt = 0) => {
      if (!active) return;
      if (attempt === 0) {
        const now = Date.now();
        if (inFlight || now - lastCheckAtRef.current < CHECK_COOLDOWN_MS) return;
        lastCheckAtRef.current = now;
        inFlight = true;
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
      void fetch(apiUrl.replace(/\/$/, '') + '/app-version', {
        method: 'GET',
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      })
        .then(async (response) => {
          if (RETRYABLE_UPDATE_STATUSES.has(response.status)) {
            throw new Error(`Retryable status ${response.status}`);
          }
          if (!response.ok) return null;
          return (await response.json()) as unknown;
        })
        .then((payload) => {
          inFlight = false;
          if (!active || !payload) return;
          const evaluated = evaluateAppUpdate(currentVersion, Platform.OS, payload);
          setNotice(evaluated);
        })
        .catch(() => {
          if (active && attempt + 1 < CHECK_MAX_ATTEMPTS) {
            retryTimer = setTimeout(() => check(attempt + 1), CHECK_RETRY_DELAY_MS * (attempt + 1));
            return;
          }
          inFlight = false;
          // Reset cooldown on transient failure so returning to foreground can retry.
          lastCheckAtRef.current = 0;
        })
        .finally(() => clearTimeout(timeout));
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

  const visible = Boolean(notice && (notice.required || dismissedVersion !== notice.latestVersion));
  if (!visible || !notice) return null;

  return (
    <Modal
      transparent
      visible={visible}
      animationType="fade"
      statusBarTranslucent
      onRequestClose={notice.required ? undefined : () => setDismissedVersion(notice.latestVersion)}
    >
      <View style={updateStyles.backdrop}>
        <View style={updateStyles.card}>
          <View
            style={[
              updateStyles.badge,
              notice.required ? updateStyles.badgeRequired : updateStyles.badgeOptional,
            ]}
          >
            <Text
              style={[
                updateStyles.badgeText,
                notice.required ? updateStyles.badgeTextRequired : updateStyles.badgeTextOptional,
              ]}
            >
              {c('update.version_label')} {notice.currentVersion} → {notice.latestVersion}
            </Text>
          </View>
          <Text accessibilityRole="header" style={updateStyles.title}>
            {c(notice.required ? 'update.required_title' : 'update.available_title')}
          </Text>
          <Text style={updateStyles.message}>{notice.message ?? c('update.default_message')}</Text>
          <View style={updateStyles.actions}>
            {!notice.required && (
              <Button
                title={c('update.later')}
                variant="secondary"
                style={updateStyles.btn}
                onPress={() => setDismissedVersion(notice.latestVersion)}
              />
            )}
            <Button
              title={c('update.now')}
              variant="accent"
              style={updateStyles.btn}
              onPress={() => void Linking.openURL(notice.updateUrl).catch(() => undefined)}
            />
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
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  btn: {
    flex: 1,
  },
});

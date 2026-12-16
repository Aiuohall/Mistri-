import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import type { NotificationResponse } from 'expo-notifications';
import type { createApi } from './api';
import { ensureNotificationChannels } from './alert-sound';

type Api = ReturnType<typeof createApi>;
const storageKey = 'mistri.push-installation';
const localPrefKey = 'mistri.local-notifications';
const secureStoreOptions: SecureStore.SecureStoreOptions | undefined =
  Platform.OS === 'ios' && typeof SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY === 'number'
    ? { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY }
    : undefined;
let registration: Promise<boolean> | undefined;

export const supportsPush =
  Platform.OS !== 'web' && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

async function storedToken(userId: string): Promise<string | null> {
  if (!supportsPush) return null;
  const stored = await SecureStore.getItemAsync(storageKey);
  const prefix = userId + ':';
  return stored?.startsWith(prefix) ? stored.slice(prefix.length) : null;
}

async function isLocalEnabled(userId: string): Promise<boolean> {
  if (!supportsPush) return false;
  const stored = await SecureStore.getItemAsync(localPrefKey).catch(() => null);
  return stored === userId + ':on';
}

export function enablePush(api: Api, userId: string) {
  registration ??= (async () => {
    if (!supportsPush) return false;

    const notifications = await import('expo-notifications');
    await ensureNotificationChannels();
    const existing = await notifications.getPermissionsAsync();
    const permission = existing.granted
      ? existing
      : await notifications.requestPermissionsAsync({
          ios: {
            allowAlert: true,
            allowBadge: true,
            allowSound: true,
          },
        });
    if (!permission.granted) return false;

    // Local device notifications, 12s call alert audio, and live chat notifications
    // work immediately once OS notification permission is granted.
    await SecureStore.setItemAsync(localPrefKey, userId + ':on', secureStoreOptions);

    // Best-effort remote push token registration (requires Firebase google-services.json on Android).
    const projectId = Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
    if (typeof projectId === 'string') {
      try {
        const token = (await notifications.getExpoPushTokenAsync({ projectId })).data;
        const previous = await storedToken(userId);
        if (previous && previous !== token) {
          await api('/push/installations/revoke', { token: previous }).catch(() => undefined);
        }
        await SecureStore.setItemAsync(storageKey, userId + ':' + token, secureStoreOptions);
        await api('/push/installations', { token }, 'PUT');
      } catch {
        // Keep local notifications enabled even when FCM/APNs credentials aren't configured yet.
      }
    }

    return true;
  })().finally(() => {
    registration = undefined;
  });
  return registration;
}

export async function refreshPush(api: Api, userId: string) {
  await ensureNotificationChannels();
  const [token, localOn] = await Promise.all([storedToken(userId), isLocalEnabled(userId)]);
  if (!token && !localOn) return false;
  const notifications = await import('expo-notifications');
  if (!(await notifications.getPermissionsAsync()).granted) {
    await disablePush(api, userId);
    return false;
  }
  if (token) {
    await api('/push/installations', { token }, 'PUT').catch(() => undefined);
  }
  return true;
}

export function watchPushToken(api: Api, userId: string) {
  let active = true;
  let cleanup: (() => void) | undefined;
  void import('expo-notifications')
    .then((notifications) => {
      if (!active) return;
      const sub = notifications.addPushTokenListener((devicePushToken) => {
        void (async () => {
          const previous = await storedToken(userId);
          const projectId =
            Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
          if (!active || !previous || typeof projectId !== 'string') return;
          const token = (await notifications.getExpoPushTokenAsync({ projectId, devicePushToken }))
            .data;
          if (!active || token === previous || (await storedToken(userId)) !== previous) return;
          await api('/push/installations/revoke', { token: previous });
          await api('/push/installations', { token }, 'PUT');
          await SecureStore.setItemAsync(storageKey, userId + ':' + token, secureStoreOptions);
        })().catch(() => undefined);
      });
      cleanup = () => sub.remove();
    })
    .catch(() => undefined);
  return () => {
    active = false;
    cleanup?.();
  };
}

export async function disablePush(api: Api, userId: string) {
  if (registration) await registration.catch(() => undefined);
  const token = await storedToken(userId);
  await SecureStore.deleteItemAsync(localPrefKey).catch(() => undefined);
  if (!token) return;
  await api('/push/installations/revoke', { token }).catch(() => undefined);
  await SecureStore.deleteItemAsync(storageKey).catch(() => undefined);
}

export function watchPushResponses(onOpen: (jobId: string) => void) {
  if (!supportsPush) return;
  let active = true;
  let cleanup: (() => void) | undefined;
  void import('expo-notifications')
    .then((notifications) => {
      if (!active) return;
      const open = (response: NotificationResponse) => {
        const id: unknown = response.notification.request.content.data?.jobId;
        if (typeof id === 'string') onOpen(id);
        void notifications.clearLastNotificationResponseAsync();
      };
      const sub = notifications.addNotificationResponseReceivedListener(open);
      cleanup = () => sub.remove();
      const initial = notifications.getLastNotificationResponse();
      if (initial) open(initial);
    })
    .catch(() => undefined);
  return () => {
    active = false;
    cleanup?.();
  };
}

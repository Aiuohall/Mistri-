import { Platform } from 'react-native';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import * as SecureStore from 'expo-secure-store';
import { ApiError, createApi, isLocationUpdateResult, isValidCoordinate } from './api';
import type { LocationUpdateResult } from './api';
import { apiUrl, auth } from './auth';
import {
  isLocationSyncDue,
  markLocationSyncFailed,
  recordLocationSync,
  resetLocationSync,
} from './location-sync';

export const MECHANIC_LOCATION_TASK = 'MISTRI_MECHANIC_BACKGROUND_LOCATION';
const TRACKING_OWNER_KEY = 'mistri.mechanicLocationOwner';
const TRACKING_PAUSED_KEY = 'mistri.mechanicLocationPaused';
const secureStoreOptions: SecureStore.SecureStoreOptions | undefined =
  Platform.OS === 'ios' && typeof SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY === 'number'
    ? { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY }
    : undefined;

export type BackgroundLocationStartResult =
  { started: true } | { started: false; reason: 'unsupported' | 'permission_denied' | 'failed' };

type TrackingNotification = {
  userId: string;
  title: string;
  body: string;
};

type LocationTaskPayload = {
  locations?: Location.LocationObject[];
};

if (Platform.OS !== 'web' && typeof TaskManager.defineTask === 'function') {
  try {
    TaskManager.defineTask<LocationTaskPayload>(MECHANIC_LOCATION_TASK, async ({ data, error }) => {
      if (error || !auth || !data?.locations?.length) return;
      const latest = data.locations[data.locations.length - 1];
      const { latitude, longitude } = latest.coords;
      if (!isValidCoordinate(latitude, longitude)) return;
      const coordinate = { latitude, longitude };
      if (!isLocationSyncDue(coordinate)) return;
      const trackingOwner = await SecureStore.getItemAsync(TRACKING_OWNER_KEY);
      if (!trackingOwner) return;
      const api = createApi(apiUrl, async () => {
        const session = (await auth?.auth.getSession())?.data.session;
        const owner = await SecureStore.getItemAsync(TRACKING_OWNER_KEY);
        return session && owner === trackingOwner && owner === session.user.id
          ? session.access_token
          : undefined;
      });
      // Another reading may have been sent while the owner was being read.
      if (!isLocationSyncDue(coordinate)) return;
      recordLocationSync(coordinate);
      try {
        await api('/mechanics/me/location', coordinate, 'PUT');
      } catch (failure) {
        if (!(failure instanceof ApiError) || failure.status !== 400) markLocationSyncFailed();
        if (
          failure instanceof ApiError &&
          failure.status === 403 &&
          (await SecureStore.getItemAsync(TRACKING_OWNER_KEY)) === trackingOwner
        ) {
          await stopMechanicBackgroundLocation();
        }
        // Expected 400 throttle/distance rejections or offline errors are ignored in background tasks.
      }
    });
  } catch {
    // Prevent task registration errors from blocking app startup.
  }
}

export function isBackgroundLocationSupported(): boolean {
  return Platform.OS !== 'web';
}

export async function isMechanicBackgroundLocationRunning(): Promise<boolean> {
  if (!isBackgroundLocationSupported()) return false;
  try {
    return await Location.hasStartedLocationUpdatesAsync(MECHANIC_LOCATION_TASK);
  } catch {
    return false;
  }
}

/** Asks for permission if needed. Call it from an action the mechanic took, such as going online. */
export async function startMechanicBackgroundLocation(
  notification: TrackingNotification,
): Promise<BackgroundLocationStartResult> {
  if (!isBackgroundLocationSupported()) {
    return { started: false, reason: 'unsupported' };
  }
  try {
    const foreground = await Location.requestForegroundPermissionsAsync();
    if (!foreground.granted) {
      return { started: false, reason: 'permission_denied' };
    }
    // Android shares through a visible foreground service, which needs no "all the time" access.
    if (Platform.OS === 'ios') {
      const background = await Location.requestBackgroundPermissionsAsync();
      if (!background.granted) {
        return { started: false, reason: 'permission_denied' };
      }
    }
    await SecureStore.deleteItemAsync(TRACKING_PAUSED_KEY);
    await beginTracking(notification);
    return { started: true };
  } catch {
    await stopMechanicBackgroundLocation();
    return { started: false, reason: 'failed' };
  }
}

/**
 * Restarts sharing for a mechanic who is still online when the app opens, for example after the
 * phone restarted. Never asks for permission, and respects a mechanic who turned sharing off.
 */
export async function resumeMechanicBackgroundLocation(
  notification: TrackingNotification,
): Promise<boolean> {
  if (!isBackgroundLocationSupported()) return false;
  try {
    if (await SecureStore.getItemAsync(TRACKING_PAUSED_KEY)) return false;
    if (!(await Location.getForegroundPermissionsAsync()).granted) return false;
    if (Platform.OS === 'ios' && !(await Location.getBackgroundPermissionsAsync()).granted) {
      return false;
    }
    await beginTracking(notification);
    return true;
  } catch {
    return false;
  }
}

/** Stops sharing in the background until the mechanic turns it on or goes online again. */
export async function pauseMechanicBackgroundLocation(): Promise<void> {
  try {
    await SecureStore.setItemAsync(TRACKING_PAUSED_KEY, '1', secureStoreOptions);
  } finally {
    await stopMechanicBackgroundLocation();
  }
}

async function beginTracking(notification: TrackingNotification): Promise<void> {
  await SecureStore.setItemAsync(TRACKING_OWNER_KEY, notification.userId, secureStoreOptions);
  // No distance filter: it would silence a parked phone. location-sync.ts limits what is sent.
  // Starting a running task again only updates its options, including those from older versions.
  await Location.startLocationUpdatesAsync(MECHANIC_LOCATION_TASK, {
    accuracy: Location.Accuracy.Balanced,
    timeInterval: 15_000,
    distanceInterval: 0,
    deferredUpdatesInterval: 0,
    deferredUpdatesDistance: 0,
    showsBackgroundLocationIndicator: true,
    ...(Platform.OS === 'ios'
      ? {
          activityType: Location.ActivityType.AutomotiveNavigation,
          pausesUpdatesAutomatically: false,
        }
      : {
          foregroundService: {
            notificationTitle: notification.title,
            notificationBody: notification.body,
          },
        }),
  });
}

export async function stopMechanicBackgroundLocation(): Promise<void> {
  resetLocationSync();
  if (!isBackgroundLocationSupported()) return;
  try {
    await SecureStore.deleteItemAsync(TRACKING_OWNER_KEY);
  } catch {
    // Attempt to stop the native task even when secure storage is unavailable.
  }
  try {
    const running = await Location.hasStartedLocationUpdatesAsync(MECHANIC_LOCATION_TASK);
    if (running) {
      await Location.stopLocationUpdatesAsync(MECHANIC_LOCATION_TASK);
    }
  } catch {
    // Ignore cleanup errors when stopping background tracking.
  }
}

export async function publishCurrentMechanicLocation(
  api: ReturnType<typeof createApi>,
): Promise<LocationUpdateResult> {
  const permission = await Location.requestForegroundPermissionsAsync();
  if (!permission.granted) {
    throw new Error('Permission denied');
  }
  const reading = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.Balanced,
  });
  const { latitude, longitude } = reading.coords;
  if (!isValidCoordinate(latitude, longitude)) {
    throw new Error('Invalid location');
  }
  const result = await api('/mechanics/me/location', { latitude, longitude }, 'PUT');
  if (!isLocationUpdateResult(result)) {
    throw new Error('Invalid server response');
  }
  recordLocationSync({ latitude, longitude });
  return result;
}

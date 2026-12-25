import * as Location from 'expo-location';
import * as SecureStore from 'expo-secure-store';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { ApiError } from '../src/api';
import { isLocationHeartbeatDue, resetLocationSync } from '../src/location-sync';
import {
  MECHANIC_LOCATION_TASK,
  pauseMechanicBackgroundLocation,
  resumeMechanicBackgroundLocation,
  startMechanicBackgroundLocation,
  stopMechanicBackgroundLocation,
} from '../src/mechanic-location';

const mockApi = jest.fn();
const mockStore = new Map<string, string>();

jest.mock('expo-location', () => ({
  Accuracy: { Balanced: 3 },
  ActivityType: { AutomotiveNavigation: 2 },
  requestForegroundPermissionsAsync: jest.fn(),
  requestBackgroundPermissionsAsync: jest.fn(),
  getForegroundPermissionsAsync: jest.fn(),
  getBackgroundPermissionsAsync: jest.fn(),
  hasStartedLocationUpdatesAsync: jest.fn(),
  startLocationUpdatesAsync: jest.fn(),
  stopLocationUpdatesAsync: jest.fn(),
}));
jest.mock('expo-task-manager', () => ({ defineTask: jest.fn() }));
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key: string) => mockStore.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => void mockStore.set(key, value)),
  deleteItemAsync: jest.fn(async (key: string) => void mockStore.delete(key)),
}));
jest.mock('../src/auth', () => ({ apiUrl: 'https://api.example.com', auth: { auth: {} } }));
jest.mock('../src/api', () => ({
  ...jest.requireActual('../src/api'),
  createApi: () => mockApi,
}));

type TaskHandler = (event: { data: unknown; error: null }) => Promise<void>;
const [taskName, handler] = jest.mocked(TaskManager.defineTask).mock.calls[0] as unknown as [
  string,
  TaskHandler,
];
const notification = { userId: 'mechanic-1', title: 'Online', body: 'Sharing' };
const originalPlatform = Platform.OS;
let now = 0;

function setPlatform(os: 'android' | 'ios') {
  Object.defineProperty(Platform, 'OS', { configurable: true, value: os });
}

async function reading(latitude: number, secondsLater: number) {
  now += secondsLater * 1000;
  await handler({ data: { locations: [{ coords: { latitude, longitude: 90.4 } }] }, error: null });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockStore.clear();
  resetLocationSync();
  setPlatform('android');
  now = 1_800_000_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  mockApi.mockResolvedValue({});
  const granted = { granted: true } as never;
  jest.mocked(Location.requestForegroundPermissionsAsync).mockResolvedValue(granted);
  jest.mocked(Location.requestBackgroundPermissionsAsync).mockResolvedValue(granted);
  jest.mocked(Location.getForegroundPermissionsAsync).mockResolvedValue(granted);
  jest.mocked(Location.getBackgroundPermissionsAsync).mockResolvedValue(granted);
  jest.mocked(Location.hasStartedLocationUpdatesAsync).mockResolvedValue(true);
});

afterAll(() => {
  jest.restoreAllMocks();
  Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatform });
});

it('asks for readings from a parked phone and needs no extra permission on Android', async () => {
  await expect(startMechanicBackgroundLocation(notification)).resolves.toEqual({ started: true });
  expect(taskName).toBe(MECHANIC_LOCATION_TASK);
  expect(Location.requestBackgroundPermissionsAsync).not.toHaveBeenCalled();
  expect(Location.startLocationUpdatesAsync).toHaveBeenCalledWith(
    MECHANIC_LOCATION_TASK,
    expect.objectContaining({
      distanceInterval: 0,
      deferredUpdatesDistance: 0,
      foregroundService: { notificationTitle: 'Online', notificationBody: 'Sharing' },
    }),
  );
});

it('still requires background permission on iOS', async () => {
  setPlatform('ios');
  jest
    .mocked(Location.requestBackgroundPermissionsAsync)
    .mockResolvedValue({ granted: false } as never);
  await expect(startMechanicBackgroundLocation(notification)).resolves.toEqual({
    started: false,
    reason: 'permission_denied',
  });
  expect(Location.startLocationUpdatesAsync).not.toHaveBeenCalled();
});

it('sends movement promptly, and checks in every two minutes while parked', async () => {
  await startMechanicBackgroundLocation(notification);
  await reading(23.75, 0);
  expect(mockApi).toHaveBeenCalledTimes(1);
  await reading(23.75, 60);
  expect(mockApi).toHaveBeenCalledTimes(1);
  await reading(23.75, 60);
  expect(mockApi).toHaveBeenCalledTimes(2);
  await reading(23.76, 5);
  expect(mockApi).toHaveBeenCalledTimes(2);
  await reading(23.76, 15);
  expect(mockApi).toHaveBeenCalledTimes(3);
  expect(mockApi).toHaveBeenLastCalledWith(
    '/mechanics/me/location',
    { latitude: 23.76, longitude: 90.4 },
    'PUT',
  );
});

it('retries soon after a lost connection but not after the server asks it to wait', async () => {
  await startMechanicBackgroundLocation(notification);
  mockApi.mockRejectedValueOnce(new TypeError('Network request failed'));
  await reading(23.75, 0);
  mockApi.mockRejectedValueOnce(new ApiError(400));
  await reading(23.75, 20);
  expect(mockApi).toHaveBeenCalledTimes(2);
  await reading(23.75, 20);
  expect(mockApi).toHaveBeenCalledTimes(2);
});

it('sends nothing after sharing stops', async () => {
  await startMechanicBackgroundLocation(notification);
  await stopMechanicBackgroundLocation();
  await reading(23.75, 0);
  expect(mockApi).not.toHaveBeenCalled();
  expect(isLocationHeartbeatDue()).toBe(true);
});

it('resumes without prompting, unless the mechanic turned sharing off', async () => {
  await expect(resumeMechanicBackgroundLocation(notification)).resolves.toBe(true);
  expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();

  await pauseMechanicBackgroundLocation();
  expect(Location.stopLocationUpdatesAsync).toHaveBeenCalledWith(MECHANIC_LOCATION_TASK);
  await expect(resumeMechanicBackgroundLocation(notification)).resolves.toBe(false);

  await startMechanicBackgroundLocation(notification);
  await expect(resumeMechanicBackgroundLocation(notification)).resolves.toBe(true);
  expect(SecureStore.getItemAsync).toHaveBeenCalled();
});

import { Platform } from 'react-native';
import * as Audio from 'expo-audio';
import * as Notifications from 'expo-notifications';
import {
  JOB_ALARM_CHANNEL_ID,
  playIncomingJobAlert,
  stopIncomingJobAlert,
} from '../src/alert-sound';

jest.mock('expo-audio', () => ({
  createAudioPlayer: jest.fn(),
  setAudioModeAsync: jest.fn().mockResolvedValue(undefined),
  setIsAudioActiveAsync: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 5, HIGH: 6, MAX: 7 },
  AndroidAudioUsage: { ALARM: 4 },
  AndroidAudioContentType: { SONIFICATION: 4 },
  AndroidNotificationVisibility: { PUBLIC: 1 },
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn().mockResolvedValue(null),
  getNotificationChannelAsync: jest.fn(),
  getPermissionsAsync: jest.fn(),
  scheduleNotificationAsync: jest.fn(),
  dismissNotificationAsync: jest.fn().mockResolvedValue(undefined),
}));

const player = {
  volume: 1,
  loop: false,
  playing: true,
  currentTime: 0,
  play: jest.fn(),
  pause: jest.fn(),
};
const call = { title: 'New job', body: 'Family car' };
const originalOs = Platform.OS;

beforeEach(() => {
  Platform.OS = 'android';
  player.playing = true;
  player.play.mockClear();
  jest.mocked(Audio.createAudioPlayer).mockReturnValue(player as never);
  jest.mocked(Notifications.scheduleNotificationAsync).mockReset().mockResolvedValue('alarm-1');
  jest.mocked(Notifications.dismissNotificationAsync).mockClear();
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ granted: true } as never);
  jest
    .mocked(Notifications.getNotificationChannelAsync)
    .mockResolvedValue({ importance: 7 } as never);
});
afterEach(() => {
  stopIncomingJobAlert();
  Platform.OS = originalOs;
});

it('rings at alarm volume and stops when asked', async () => {
  expect(await playIncomingJobAlert(call)).toBe(true);
  expect(Notifications.setNotificationChannelAsync).toHaveBeenCalledWith(
    JOB_ALARM_CHANNEL_ID,
    expect.objectContaining({
      sound: 'new_job_alert.wav',
      audioAttributes: expect.objectContaining({ usage: 4 }),
    }),
  );
  expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith(
    expect.objectContaining({ trigger: { channelId: JOB_ALARM_CHANNEL_ID } }),
  );
  expect(player.play).not.toHaveBeenCalled();

  stopIncomingJobAlert();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(Notifications.dismissNotificationAsync).toHaveBeenCalledWith('alarm-1');
});

it('uses the in-app player when notifications are not allowed', async () => {
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ granted: false } as never);
  expect(await playIncomingJobAlert(call)).toBe(true);
  expect(player.play).toHaveBeenCalledTimes(1);
});

it('reports silence when the player never starts', async () => {
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ granted: false } as never);
  player.playing = false;
  expect(await playIncomingJobAlert({ jobId: 'job-1' })).toBe(false);
});

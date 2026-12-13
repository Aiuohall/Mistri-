import Constants, { ExecutionEnvironment } from 'expo-constants';
import type { AudioPlayer } from 'expo-audio';
import { AppState, Platform, Vibration } from 'react-native';
import { ALERT_SOUND_DATA_URI } from './alert-sound-data';

export const JOB_CALLS_CHANNEL_ID = 'job-calls';
export const JOB_UPDATES_CHANNEL_ID = 'job-updates-v2';

const isStandalone = Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;
let channelsConfigured = false;
let audioModeConfigured = false;
let cachedPlayer: AudioPlayer | null = null;
let preparingPlayer: Promise<AudioPlayer | null> | null = null;

export async function ensureNotificationChannels(): Promise<void> {
  if (Platform.OS === 'web' || !isStandalone || channelsConfigured) return;
  try {
    const notifications = await import('expo-notifications');
    if (typeof notifications.setNotificationHandler === 'function') {
      notifications.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: true,
          shouldSetBadge: true,
        }),
      });
    }
    if (
      Platform.OS === 'android' &&
      typeof notifications.setNotificationChannelAsync === 'function'
    ) {
      await notifications.setNotificationChannelAsync(JOB_CALLS_CHANNEL_ID, {
        name: 'New job calls',
        importance: notifications.AndroidImportance.MAX,
        sound: isStandalone ? 'new_job_alert.wav' : 'default',
        vibrationPattern: [0, 400, 200, 400, 200, 400],
        enableVibrate: true,
        lockscreenVisibility: notifications.AndroidNotificationVisibility.PUBLIC,
      });
      await notifications.setNotificationChannelAsync(JOB_UPDATES_CHANNEL_ID, {
        name: 'Mistri job updates',
        importance: notifications.AndroidImportance.HIGH,
        sound: 'default',
        vibrationPattern: [0, 250, 150, 250],
        enableVibrate: true,
      });
    }
    channelsConfigured = true;
  } catch {
    // Ignore when native notifications module is unavailable (e.g. unit tests).
  }
}

function playWebChime(): boolean {
  try {
    const globalWithAudio = globalThis as typeof globalThis & {
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };
    const AudioCtx = globalWithAudio.AudioContext ?? globalWithAudio.webkitAudioContext;
    if (!AudioCtx) return false;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [
      { start: 0, freq: 880 },
      { start: 0.18, freq: 1108.73 },
      { start: 0.36, freq: 1318.51 },
      { start: 0.72, freq: 880 },
      { start: 0.9, freq: 1108.73 },
      { start: 1.08, freq: 1318.51 },
    ];
    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(note.freq, now + note.start);
      gain.gain.setValueAtTime(0.001, now + note.start);
      gain.gain.exponentialRampToValueAtTime(0.35, now + note.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + note.start + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + note.start);
      osc.stop(now + note.start + 0.3);
    }
    setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 1700);
    return true;
  } catch {
    return false;
  }
}

export async function preloadIncomingJobAlert(): Promise<AudioPlayer | null> {
  if (Platform.OS === 'web') return null;
  if (cachedPlayer) return cachedPlayer;
  preparingPlayer ??= (async () => {
    try {
      const expoAudio = await import('expo-audio');
      if (typeof expoAudio.createAudioPlayer !== 'function') return null;
      if (!audioModeConfigured && typeof expoAudio.setAudioModeAsync === 'function') {
        await expoAudio.setAudioModeAsync({
          playsInSilentMode: true,
          interruptionMode: 'duckOthers',
          shouldPlayInBackground: false,
          allowsRecording: false,
          shouldRouteThroughEarpiece: false,
        });
        audioModeConfigured = true;
      }
      // Embedded data:audio/wav;base64 URI is decoded directly to a native .wav temp file on iOS
      // and played via ExoPlayer DataSchemeDataSource on Android without Metro/tunnel downloads.
      const player = expoAudio.createAudioPlayer({ uri: ALERT_SOUND_DATA_URI });
      player.volume = 1.0;
      if (typeof player.addListener === 'function') {
        player.addListener('playbackStatusUpdate', (status) => {
          if (status.error) {
            console.warn('[Mistri audio playback error]', status.error);
            if (cachedPlayer === player) {
              cachedPlayer = null;
            }
          }
        });
      }
      cachedPlayer = player;
      return player;
    } catch (err) {
      console.warn('[Mistri audio init error]', err);
      return null;
    } finally {
      preparingPlayer = null;
    }
  })();
  return preparingPlayer;
}

async function playNativeAlertSound(): Promise<boolean> {
  try {
    const expoAudio = await import('expo-audio');
    if (typeof expoAudio.setIsAudioActiveAsync === 'function') {
      await expoAudio.setIsAudioActiveAsync(true);
    }
    const player = await preloadIncomingJobAlert();
    if (!player) return false;
    player.volume = 1.0;
    if (player.currentTime > 0.05 && typeof player.seekTo === 'function') {
      await player.seekTo(0).catch(() => undefined);
    }
    player.play();
    return true;
  } catch (err) {
    console.warn('[Mistri audio play error]', err);
    if (cachedPlayer) {
      try {
        cachedPlayer.remove();
      } catch {
        // Ignore cleanup errors.
      }
      cachedPlayer = null;
    }
    return false;
  }
}

export async function playIncomingJobAlert(options?: {
  title?: string;
  body?: string;
  jobId?: string;
}): Promise<boolean> {
  if (Platform.OS === 'web') {
    return playWebChime();
  }

  try {
    // On iOS each element in a Vibration array is a pause interval between fixed pulses.
    Vibration.vibrate(Platform.OS === 'ios' ? [0, 450, 450] : [0, 350, 150, 350, 150, 450]);
  } catch {
    // Vibration is optional on simulators or unsupported devices.
  }

  const playedAudio = await playNativeAlertSound();
  const isBackground = AppState.currentState === 'background';

  if ((!playedAudio || isBackground) && options?.title && options?.body) {
    try {
      await ensureNotificationChannels();
      const notifications = await import('expo-notifications');
      if (typeof notifications.scheduleNotificationAsync === 'function') {
        await notifications.scheduleNotificationAsync({
          content: {
            title: options.title,
            body: options.body,
            sound: isStandalone ? 'new_job_alert.wav' : 'default',
            ...(Platform.OS === 'ios' ? { interruptionLevel: 'active' as const } : {}),
            data: options.jobId ? { jobId: options.jobId } : {},
          },
          trigger: Platform.OS === 'android' ? { channelId: JOB_CALLS_CHANNEL_ID } : null,
        });
        return true;
      }
    } catch {
      // Ignore when notifications permission or native module is unavailable.
    }
  }
  return playedAudio;
}

import Constants, { ExecutionEnvironment } from 'expo-constants';
import { AppState, Platform, Vibration } from 'react-native';

export const JOB_CALLS_CHANNEL_ID = 'job-calls';
export const JOB_UPDATES_CHANNEL_ID = 'job-updates-v2';

const isStandalone = Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;
let channelsConfigured = false;
let audioModeConfigured = false;

export async function ensureNotificationChannels(): Promise<void> {
  if (Platform.OS === 'web' || channelsConfigured) return;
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

async function playNativeAlertSound(): Promise<boolean> {
  try {
    const expoAudio = await import('expo-audio');
    if (typeof expoAudio.createAudioPlayer !== 'function') return false;
    if (!audioModeConfigured && typeof expoAudio.setAudioModeAsync === 'function') {
      await expoAudio.setAudioModeAsync({
        playsInSilentMode: true,
        interruptionMode: 'duckOthers',
        shouldPlayInBackground: false,
      });
      audioModeConfigured = true;
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const alertAsset = require('../assets/sounds/new_job_alert.wav') as number;
    const player = expoAudio.createAudioPlayer(alertAsset);
    player.volume = 1.0;
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      try {
        player.remove();
      } catch {
        // Ignore cleanup errors.
      }
    };
    const timer = setTimeout(cleanup, 3_500);
    if (typeof player.addListener === 'function') {
      player.addListener('playbackStatusUpdate', (status) => {
        if (status.didJustFinish) {
          clearTimeout(timer);
          cleanup();
        }
      });
    }
    player.play();
    return true;
  } catch {
    return false;
  }
}

export async function playIncomingJobAlert(options?: {
  title?: string;
  body?: string;
  jobId?: string;
}): Promise<void> {
  if (Platform.OS === 'web') {
    playWebChime();
    return;
  }

  try {
    Vibration.vibrate([0, 350, 150, 350, 150, 450]);
  } catch {
    // Vibration is optional on simulators or unsupported devices.
  }

  const playedAudio = await playNativeAlertSound();
  const isBackground = AppState.currentState !== 'active';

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
            data: options.jobId ? { jobId: options.jobId } : {},
          },
          trigger: Platform.OS === 'android' ? { channelId: JOB_CALLS_CHANNEL_ID } : null,
        });
      }
    } catch {
      // Ignore when notifications permission or native module is unavailable.
    }
  }
}

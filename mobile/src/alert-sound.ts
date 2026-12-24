import Constants, { ExecutionEnvironment } from 'expo-constants';
import type { AudioPlayer } from 'expo-audio';
import { AppState, Platform, Vibration } from 'react-native';
import { ALERT_SOUND_DATA_URI, MESSAGE_SOUND_DATA_URI } from './alert-sound-data';

export const JOB_CALLS_CHANNEL_ID = 'job-calls-v2';
/** Rings at alarm volume, so a muted media volume cannot leave a call silent. */
export const JOB_ALARM_CHANNEL_ID = 'job-calls-alarm';
export const JOB_MESSAGES_CHANNEL_ID = 'job-messages';
export const JOB_UPDATES_CHANNEL_ID = 'job-updates-v2';
export const ALERT_MIN_DURATION_MS = 12_000;

const isStandalone = Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;
let channelsConfigured = false;
let audioModeConfigured = false;
let cachedCallPlayer: AudioPlayer | null = null;
let preparingCallPlayer: Promise<AudioPlayer | null> | null = null;
let cachedMsgPlayer: AudioPlayer | null = null;
let preparingMsgPlayer: Promise<AudioPlayer | null> | null = null;
let activeAlertStopTimer: ReturnType<typeof setTimeout> | null = null;
let activeAlertVibeTimer: ReturnType<typeof setInterval> | null = null;
let activeWebCtx: AudioContext | null = null;
let activeAlarmId: string | null = null;
let alertRun = 0;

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
        vibrationPattern: [0, 500, 250, 500, 250, 500, 250, 500],
        enableVibrate: true,
        lockscreenVisibility: notifications.AndroidNotificationVisibility.PUBLIC,
      });
      await notifications.setNotificationChannelAsync(JOB_ALARM_CHANNEL_ID, {
        name: 'New job calls (app open)',
        importance: notifications.AndroidImportance.MAX,
        sound: 'new_job_alert.wav',
        audioAttributes: {
          usage: notifications.AndroidAudioUsage.ALARM,
          contentType: notifications.AndroidAudioContentType.SONIFICATION,
        },
        vibrationPattern: [0, 500, 250, 500, 250, 500, 250, 500],
        enableVibrate: true,
        lockscreenVisibility: notifications.AndroidNotificationVisibility.PUBLIC,
      });
      await notifications.setNotificationChannelAsync(JOB_MESSAGES_CHANNEL_ID, {
        name: 'Job chat messages',
        importance: notifications.AndroidImportance.HIGH,
        sound: 'default',
        vibrationPattern: [0, 180, 100, 180],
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

export function stopIncomingJobAlert(): void {
  alertRun += 1;
  if (activeAlarmId) {
    const id = activeAlarmId;
    activeAlarmId = null;
    void dismissAlarm(id);
  }
  if (activeAlertStopTimer) {
    clearTimeout(activeAlertStopTimer);
    activeAlertStopTimer = null;
  }
  if (activeAlertVibeTimer) {
    clearInterval(activeAlertVibeTimer);
    activeAlertVibeTimer = null;
  }
  if (activeWebCtx) {
    const ctx = activeWebCtx;
    activeWebCtx = null;
    void ctx.close().catch(() => undefined);
  }
  if (cachedCallPlayer) {
    try {
      cachedCallPlayer.loop = false;
      cachedCallPlayer.pause();
    } catch {
      // Ignore cleanup errors.
    }
  }
  try {
    if (typeof Vibration.cancel === 'function') {
      Vibration.cancel();
    }
  } catch {
    // Ignore unsupported platform errors.
  }
}

async function dismissAlarm(id: string): Promise<void> {
  try {
    const notifications = await import('expo-notifications');
    await notifications.dismissNotificationAsync(id);
  } catch {
    // The notification may already be gone.
  }
}

/** Android only: rings through the alarm channel. False when notifications are not allowed. */
async function ringAlarmChannel(
  run: number,
  content: { title: string; body: string; jobId?: string },
): Promise<boolean> {
  if (Platform.OS !== 'android' || !isStandalone) return false;
  try {
    await ensureNotificationChannels();
    const notifications = await import('expo-notifications');
    if (!(await notifications.getPermissionsAsync()).granted) return false;
    const channel = await notifications.getNotificationChannelAsync(JOB_ALARM_CHANNEL_ID);
    // People can silence a channel in the phone settings.
    if (!channel || channel.importance < notifications.AndroidImportance.DEFAULT) return false;
    const id = await notifications.scheduleNotificationAsync({
      content: {
        title: content.title,
        body: content.body,
        sound: 'new_job_alert.wav',
        data: content.jobId ? { jobId: content.jobId, kind: 'available' } : {},
      },
      trigger: { channelId: JOB_ALARM_CHANNEL_ID },
    });
    if (run === alertRun) activeAlarmId = id;
    else await dismissAlarm(id);
    return true;
  } catch {
    return false;
  }
}

function playWebChime(repeatSeconds = 12): boolean {
  try {
    const globalWithAudio = globalThis as typeof globalThis & {
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };
    const AudioCtx = globalWithAudio.AudioContext ?? globalWithAudio.webkitAudioContext;
    if (!AudioCtx) return false;
    stopIncomingJobAlert();
    const ctx = new AudioCtx();
    activeWebCtx = ctx;
    const now = ctx.currentTime;
    const cycles = Math.max(1, Math.ceil(repeatSeconds / 2));
    for (let cycle = 0; cycle < cycles; cycle++) {
      const offset = cycle * 2.0;
      const notes = [
        { start: offset + 0, freq: 880 },
        { start: offset + 0.16, freq: 1108.73 },
        { start: offset + 0.32, freq: 1318.51 },
        { start: offset + 0.72, freq: 880 },
        { start: offset + 0.88, freq: 1108.73 },
        { start: offset + 1.04, freq: 1318.51 },
      ];
      for (const note of notes) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(note.freq, now + note.start);
        gain.gain.setValueAtTime(0.001, now + note.start);
        gain.gain.exponentialRampToValueAtTime(0.35, now + note.start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + note.start + 0.24);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + note.start);
        osc.stop(now + note.start + 0.26);
      }
    }
    activeAlertStopTimer = setTimeout(
      () => {
        stopIncomingJobAlert();
      },
      cycles * 2000 + 250,
    );
    return true;
  } catch {
    return false;
  }
}

function playWebMessagePing(): boolean {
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
      { start: 0, freq: 1046.5 },
      { start: 0.16, freq: 1318.51 },
    ];
    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.start);
      gain.gain.setValueAtTime(0.001, now + note.start);
      gain.gain.exponentialRampToValueAtTime(0.3, now + note.start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + note.start + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + note.start);
      osc.stop(now + note.start + 0.26);
    }
    setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 600);
    return true;
  } catch {
    return false;
  }
}

async function ensureAudioMode(): Promise<void> {
  if (audioModeConfigured || Platform.OS === 'web') return;
  const expoAudio = await import('expo-audio');
  if (typeof expoAudio.setAudioModeAsync === 'function') {
    await expoAudio.setAudioModeAsync({
      playsInSilentMode: true,
      interruptionMode: 'duckOthers',
      shouldPlayInBackground: false,
      allowsRecording: false,
      shouldRouteThroughEarpiece: false,
    });
    audioModeConfigured = true;
  }
}

export async function preloadIncomingJobAlert(): Promise<AudioPlayer | null> {
  if (Platform.OS === 'web') return null;
  if (cachedCallPlayer) return cachedCallPlayer;
  preparingCallPlayer ??= (async () => {
    try {
      const expoAudio = await import('expo-audio');
      if (typeof expoAudio.createAudioPlayer !== 'function') return null;
      await ensureAudioMode();
      const player = expoAudio.createAudioPlayer({ uri: ALERT_SOUND_DATA_URI });
      player.volume = 1.0;
      if (typeof player.addListener === 'function') {
        player.addListener('playbackStatusUpdate', (status) => {
          if (status.error) {
            console.warn('[Mistri audio playback error]', status.error);
            if (cachedCallPlayer === player) {
              cachedCallPlayer = null;
            }
          }
        });
      }
      cachedCallPlayer = player;
      return player;
    } catch (err) {
      console.warn('[Mistri audio init error]', err);
      return null;
    } finally {
      preparingCallPlayer = null;
    }
  })();
  return preparingCallPlayer;
}

async function preloadMessagePlayer(): Promise<AudioPlayer | null> {
  if (Platform.OS === 'web') return null;
  if (cachedMsgPlayer) return cachedMsgPlayer;
  preparingMsgPlayer ??= (async () => {
    try {
      const expoAudio = await import('expo-audio');
      if (typeof expoAudio.createAudioPlayer !== 'function') return null;
      await ensureAudioMode();
      const player = expoAudio.createAudioPlayer({ uri: MESSAGE_SOUND_DATA_URI });
      player.volume = 1.0;
      cachedMsgPlayer = player;
      return player;
    } catch {
      return null;
    } finally {
      preparingMsgPlayer = null;
    }
  })();
  return preparingMsgPlayer;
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
    player.loop = true;
    if (player.currentTime > 0.05 && typeof player.seekTo === 'function') {
      await player.seekTo(0).catch(() => undefined);
    }
    player.play();
    // play() does not report a refused start, so check that it is really running.
    await new Promise((resolve) => setTimeout(resolve, 700));
    return player.playing || player.currentTime > 0;
  } catch (err) {
    console.warn('[Mistri audio play error]', err);
    if (cachedCallPlayer) {
      try {
        cachedCallPlayer.remove();
      } catch {
        // Ignore cleanup errors.
      }
      cachedCallPlayer = null;
    }
    return false;
  }
}

export async function playIncomingJobAlert(options?: {
  title?: string;
  body?: string;
  jobId?: string;
  durationMs?: number;
}): Promise<boolean> {
  const durationMs = Math.max(ALERT_MIN_DURATION_MS, options?.durationMs ?? ALERT_MIN_DURATION_MS);
  if (Platform.OS === 'web') {
    return playWebChime(Math.ceil(durationMs / 1000));
  }

  stopIncomingJobAlert();

  const triggerVibration = () => {
    try {
      Vibration.vibrate(Platform.OS === 'ios' ? [0, 450, 450] : [0, 400, 200, 400, 200, 450]);
    } catch {
      // Vibration is optional on simulators or unsupported devices.
    }
  };

  triggerVibration();
  activeAlertVibeTimer = setInterval(triggerVibration, 2_200);

  const run = alertRun;
  activeAlertStopTimer = setTimeout(() => {
    stopIncomingJobAlert();
  }, durationMs);
  if (options?.title && options.body) {
    const { title, body, jobId } = options;
    if (await ringAlarmChannel(run, { title, body, jobId })) return true;
    if (run !== alertRun) return false;
  }

  const playedAudio = await playNativeAlertSound();
  if (run !== alertRun) return playedAudio;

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
            data: options.jobId ? { jobId: options.jobId, kind: 'available' } : {},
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

export async function playMessageNotification(options?: {
  title?: string;
  body?: string;
  jobId?: string;
}): Promise<boolean> {
  if (Platform.OS === 'web') {
    return playWebMessagePing();
  }

  try {
    Vibration.vibrate(Platform.OS === 'ios' ? [0, 150] : [0, 140, 80, 140]);
  } catch {
    // Optional on unsupported devices.
  }

  let playedAudio = false;
  try {
    const expoAudio = await import('expo-audio');
    if (typeof expoAudio.setIsAudioActiveAsync === 'function') {
      await expoAudio.setIsAudioActiveAsync(true);
    }
    const player = await preloadMessagePlayer();
    if (player) {
      player.volume = 1.0;
      player.loop = false;
      if (player.currentTime > 0.02 && typeof player.seekTo === 'function') {
        await player.seekTo(0).catch(() => undefined);
      }
      player.play();
      playedAudio = true;
    }
  } catch {
    // Fall back to local notification banner.
  }

  if (options?.title && options?.body) {
    try {
      await ensureNotificationChannels();
      const notifications = await import('expo-notifications');
      const perm =
        typeof notifications.getPermissionsAsync === 'function'
          ? await notifications.getPermissionsAsync()
          : { granted: false };
      if (perm.granted && typeof notifications.scheduleNotificationAsync === 'function') {
        await notifications.scheduleNotificationAsync({
          content: {
            title: options.title,
            body: options.body,
            sound: 'default',
            data: options.jobId ? { jobId: options.jobId, kind: 'message' } : { kind: 'message' },
          },
          trigger: Platform.OS === 'android' ? { channelId: JOB_MESSAGES_CHANNEL_ID } : null,
        });
        return true;
      }
    } catch {
      // Ignore when native notifications module is unavailable.
    }
  }
  return playedAudio;
}

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { PropsWithChildren } from 'react';
import { AppState } from 'react-native';
import { io, type Socket } from 'socket.io-client';
import { isValidCoordinate } from './api';
import { playMessageNotification } from './alert-sound';
import { apiUrl } from './auth';
import { watchPushResponses } from './push-installation';

export type JobUpdateEvent = {
  jobId?: string;
  open?: boolean;
  kind?: 'changed' | 'assigned' | 'message';
  receivedAt?: number;
};

export type AvailableJobAlert = {
  jobId: string;
  serviceType?: string;
  vehicleLabel?: string;
  vehicleType?: string;
  receivedAt: number;
};

export type LiveMechanicCoordinate = {
  latitude: number;
  longitude: number;
  updatedAt: string;
};

type RealtimeContextValue = {
  update?: JobUpdateEvent;
  availableAlert?: AvailableJobAlert;
  liveLocations: Record<string, LiveMechanicCoordinate>;
  emitMechanicLocation: (jobId: string, latitude: number, longitude: number) => void;
};

const defaultContext: RealtimeContextValue = {
  liveLocations: {},
  emitMechanicLocation: () => undefined,
};

const RealtimeContext = createContext<RealtimeContextValue>(defaultContext);
const jobIdPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export function JobUpdates({ token, children }: PropsWithChildren<{ token: string }>) {
  const [update, setUpdate] = useState<JobUpdateEvent>();
  const [availableAlert, setAvailableAlert] = useState<AvailableJobAlert>();
  const [liveLocations, setLiveLocations] = useState<Record<string, LiveMechanicCoordinate>>({});
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    if (!apiUrl || !token) return;
    const socket = io(apiUrl.replace(/\/$/, '') + '/jobs', {
      transports: ['websocket'],
      auth: { token },
      forceNew: true,
    });
    socketRef.current = socket;

    socket.on('connect', () => setUpdate({}));
    socket.on('job:changed', (data: unknown) => {
      if (
        data &&
        typeof data === 'object' &&
        'jobId' in data &&
        typeof data.jobId === 'string' &&
        jobIdPattern.test(data.jobId)
      ) {
        const rawKind = 'kind' in data ? data.kind : undefined;
        const kind = rawKind === 'message' ? 'message' : 'changed';
        setUpdate({ jobId: data.jobId, kind, receivedAt: Date.now() });
        if (kind === 'message') {
          void playMessageNotification({
            title: 'Mistri — New Message',
            body: 'You received a new job chat message.',
            jobId: data.jobId,
          });
        }
      }
    });
    socket.on('job:assigned', (data: unknown) => {
      if (
        data &&
        typeof data === 'object' &&
        'jobId' in data &&
        typeof data.jobId === 'string' &&
        jobIdPattern.test(data.jobId)
      ) {
        setUpdate({ jobId: data.jobId, kind: 'assigned' });
      }
    });
    socket.on('job:available', (data: unknown) => {
      if (
        data &&
        typeof data === 'object' &&
        'jobId' in data &&
        typeof data.jobId === 'string' &&
        jobIdPattern.test(data.jobId)
      ) {
        const record = data as {
          jobId: string;
          serviceType?: unknown;
          vehicleLabel?: unknown;
          vehicleType?: unknown;
        };
        setAvailableAlert({
          jobId: record.jobId,
          serviceType: typeof record.serviceType === 'string' ? record.serviceType : undefined,
          vehicleLabel: typeof record.vehicleLabel === 'string' ? record.vehicleLabel : undefined,
          vehicleType: typeof record.vehicleType === 'string' ? record.vehicleType : undefined,
          receivedAt: Date.now(),
        });
      }
    });
    socket.on('job:location', (data: unknown) => {
      if (!data || typeof data !== 'object') return;
      const record = data as {
        jobId?: unknown;
        latitude?: unknown;
        longitude?: unknown;
        updatedAt?: unknown;
      };
      if (
        typeof record.jobId !== 'string' ||
        !jobIdPattern.test(record.jobId) ||
        !isValidCoordinate(record.latitude, record.longitude)
      ) {
        return;
      }
      const jobId = record.jobId;
      const latitude = record.latitude as number;
      const longitude = record.longitude as number;
      const updatedAt =
        typeof record.updatedAt === 'string' ? record.updatedAt : new Date().toISOString();
      setLiveLocations((prev) => ({
        ...prev,
        [jobId]: { latitude, longitude, updatedAt },
      }));
    });

    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') setUpdate({});
    });
    return () => {
      appState.remove();
      socket.removeAllListeners();
      socket.disconnect();
      if (socketRef.current === socket) {
        socketRef.current = null;
      }
    };
  }, [token]);

  useEffect(
    () =>
      watchPushResponses((jobId) => {
        if (jobIdPattern.test(jobId)) setUpdate({ jobId, open: true });
      }),
    [],
  );

  const emitMechanicLocation = useCallback((jobId: string, latitude: number, longitude: number) => {
    const socket = socketRef.current;
    if (!socket?.connected || !jobIdPattern.test(jobId) || !isValidCoordinate(latitude, longitude))
      return;
    socket.emit('mechanic:location', { jobId, latitude, longitude });
  }, []);

  return (
    <RealtimeContext.Provider
      value={{ update, availableAlert, liveLocations, emitMechanicLocation }}
    >
      {children}
    </RealtimeContext.Provider>
  );
}

export function useJobUpdate(onUpdate: (update: JobUpdateEvent) => void, jobId?: string) {
  const { update } = useContext(RealtimeContext);
  const listener = useRef(onUpdate);
  listener.current = onUpdate;
  useEffect(() => {
    if (update && (!jobId || !update.jobId || update.jobId === jobId)) listener.current(update);
  }, [update, jobId]);
}

export function useAvailableJobAlert(onAvailable: (alert: AvailableJobAlert) => void) {
  const { availableAlert } = useContext(RealtimeContext);
  const listener = useRef(onAvailable);
  listener.current = onAvailable;
  useEffect(() => {
    if (availableAlert) listener.current(availableAlert);
  }, [availableAlert]);
}

export function useMechanicLiveLocation(jobId: string): LiveMechanicCoordinate | null {
  const { liveLocations } = useContext(RealtimeContext);
  return liveLocations[jobId] ?? null;
}

export function useEmitMechanicLocation() {
  return useContext(RealtimeContext).emitMechanicLocation;
}

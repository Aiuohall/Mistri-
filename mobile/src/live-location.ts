import { useEffect, useState } from 'react';
import * as Location from 'expo-location';
import { isValidCoordinate } from './api';
import type { MapCoordinate } from './map/types';

export function useLiveLocation(
  enabled: boolean,
  options?: { timeIntervalMs?: number; distanceIntervalMeters?: number },
): {
  coordinate: MapCoordinate | null;
  updatedAt: string | null;
} {
  const [coordinate, setCoordinate] = useState<MapCoordinate | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const timeInterval = options?.timeIntervalMs ?? 4_000;
  const distanceInterval = options?.distanceIntervalMeters ?? 10;

  useEffect(() => {
    if (!enabled) return;
    if (
      typeof Location.getForegroundPermissionsAsync !== 'function' ||
      typeof Location.watchPositionAsync !== 'function'
    ) {
      return;
    }

    let active = true;
    let subscription: Location.LocationSubscription | null = null;

    const applyReading = (reading: Location.LocationObject | null | undefined) => {
      if (!active || !reading?.coords) return;
      const { latitude, longitude } = reading.coords;
      if (!isValidCoordinate(latitude, longitude)) return;
      setCoordinate({ latitude, longitude });
      setUpdatedAt(new Date().toISOString());
    };

    void (async () => {
      try {
        const permission = await Location.getForegroundPermissionsAsync();
        if (!active || !permission.granted) return;

        if (typeof Location.getCurrentPositionAsync === 'function') {
          try {
            const initial = await Location.getCurrentPositionAsync({
              accuracy: Location.Accuracy.Balanced,
            });
            applyReading(initial);
          } catch {
            // Proceed to watch stream even if one-shot read fails.
          }
        }

        if (!active) return;
        const sub = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.High ?? Location.Accuracy.Balanced,
            timeInterval,
            distanceInterval,
          },
          (reading) => applyReading(reading),
        );
        if (!active) {
          sub.remove();
        } else {
          subscription = sub;
        }
      } catch {
        // Live watching is best-effort and must not break manual location flows.
      }
    })();

    return () => {
      active = false;
      subscription?.remove();
    };
  }, [enabled, timeInterval, distanceInterval]);

  return { coordinate, updatedAt };
}

import { distanceMetersBetween } from './map/google-maps';
import type { MapCoordinate } from './map/types';

// Slightly above the API limits (15 s and 50 m, or 90 s in one place) so updates are not refused.
const MIN_INTERVAL_MS = 16_000;
const MIN_DISTANCE_METERS = 55;
const HEARTBEAT_MS = 120_000;

/** Shared by the open app and the background task so they do not send the same position twice. */
let last: { coordinate: MapCoordinate; at: number; failed: boolean } | null = null;

export function isLocationSyncDue(coordinate: MapCoordinate, now = Date.now()): boolean {
  if (!last) return true;
  const elapsed = now - last.at;
  if (elapsed < MIN_INTERVAL_MS) return false;
  return (
    last.failed ||
    elapsed >= HEARTBEAT_MS ||
    distanceMetersBetween(last.coordinate, coordinate) >= MIN_DISTANCE_METERS
  );
}

/** A mechanic waiting in one place must still report in, or customers stop seeing them. */
export function isLocationHeartbeatDue(now = Date.now()): boolean {
  return !last || now - last.at >= HEARTBEAT_MS;
}

export function recordLocationSync(coordinate: MapCoordinate, now = Date.now()): void {
  last = { coordinate, at: now, failed: false };
}

export function markLocationSyncFailed(): void {
  if (last) last.failed = true;
}

export function resetLocationSync(): void {
  last = null;
}

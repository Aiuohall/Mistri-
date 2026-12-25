export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type Vehicle = {
  id: string;
  label: string;
  type: string;
  registrationNumber?: string | null;
};

export const statuses = [
  'open',
  'assigned',
  'en_route',
  'arrived',
  'in_progress',
  'completed',
  'paid',
  'cancelled',
] as const;

export type RequestStatus = (typeof statuses)[number];

export type MechanicAction = 'start_travel' | 'arrive' | 'start_service' | 'complete';

export type Job = {
  priced?: boolean;
  id: string;
  status: RequestStatus;
  serviceType: string;
  description: string;
  latitude: number;
  longitude: number;
  vehicle: Vehicle;
  mechanic: {
    displayName: string;
    latitude?: number | null;
    longitude?: number | null;
    locationUpdatedAt?: string | null;
  } | null;
  acceptedAt?: string | null;
  completedAt?: string | null;
  paidAt?: string | null;
  cancelledAt?: string | null;
  createdAt?: string;
};

const historyStatuses: ReadonlyArray<RequestStatus> = ['completed', 'paid', 'cancelled'];

export function isHistoryJob(job: Job): boolean {
  return historyStatuses.includes(job.status);
}

export function formatJobTimestamp(job: Job): string | null {
  const raw = job.paidAt ?? job.completedAt ?? job.cancelledAt ?? job.acceptedAt ?? job.createdAt;
  if (!raw) return null;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return null;
  try {
    return new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

export type AvailableJob = {
  id: string;
  status: 'open';
  serviceType: string;
  description: string;
  vehicle: {
    label: string;
    type: string;
  };
  /** Approximate. Null without a mechanic location; absent from older API versions. */
  distanceMeters?: number | null;
  createdAt: string;
};

export type MechanicProfile = {
  verification?: string;
  userId: string;
  displayName: string;
  bio: string | null;
  serviceTypes: string[];
  workshopAddress?: string | null;
  nationalId?: string | null;
  experienceYears?: number | null;
  isOnline: boolean;
  locationUpdatedAt: string | null;
};

export type UserProfileSummary = {
  id: string;
  email: string | null;
  phone: string | null;
  fullName: string | null;
  cityArea: string | null;
  role: 'customer' | 'mechanic';
  onboardingCompleted: boolean;
  walletSandbox: boolean;
  /** A name or phone change that staff have not approved. */
  profileChange?: ProfileChange | null;
  /** Unpaid penalties; absent from older API versions. */
  penalties?: Penalty[];
};

/** Amounts are in paisa. */
export type Penalty = { id: string; amount: number; reason: string };

export function readPenalties(response: unknown): Penalty[] {
  const penalties = (response as { penalties?: unknown } | null)?.penalties;
  return Array.isArray(penalties) ? (penalties as Penalty[]) : [];
}

export type ProfileChange = {
  fullName: string | null;
  phone: string | null;
  status: 'pending' | 'rejected';
};

export function readProfileChange(response: unknown): ProfileChange | null {
  const change = (response as { profileChange?: Partial<ProfileChange> | null } | null)
    ?.profileChange;
  if (change?.status !== 'pending' && change?.status !== 'rejected') return null;
  return {
    fullName: typeof change.fullName === 'string' ? change.fullName : null,
    phone: typeof change.phone === 'string' ? change.phone : null,
    status: change.status,
  };
}

export type NearbyMechanic = {
  userId: string;
  displayName: string;
  bio: string | null;
  serviceTypes: string[];
  distanceMeters: number;
  locationUpdatedAt: string;
  averageRating?: number | null;
  reviewCount?: number;
};

export type LocationUpdateResult = {
  locationUpdatedAt: string;
};

export class ApiError extends Error {
  constructor(
    public status: number,
    /** Why the server refused, when the app needs to say something specific. */
    public code?: string,
    public reason?: string,
  ) {
    super('Request failed');
  }
}

async function readFailure(response: Response): Promise<ApiError> {
  // Gateways answer with HTML; the status alone is enough then.
  const body = (await Promise.resolve()
    .then(() => response.json())
    .catch(() => null)) as { code?: unknown; reason?: unknown } | null;
  return new ApiError(
    response.status,
    typeof body?.code === 'string' ? body.code : undefined,
    typeof body?.reason === 'string' ? body.reason : undefined,
  );
}

export interface ApiOptions {
  timeoutMs?: number;
  getRetries?: number;
  retryDelayMs?: number;
}

const DEFAULT_TIMEOUT_MS = 25_000;
const DEFAULT_GET_RETRIES = 2;
const DEFAULT_RETRY_DELAY_MS = 1_500;
const RETRYABLE_GATEWAY_STATUSES = new Set([502, 503, 504]);
const WARMUP_COOLDOWN_MS = 10 * 60 * 1000;
const WARMUP_TIMEOUT_MS = 65_000;

let lastWarmUpAt = 0;

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function warmUpApi(base: string, force = false): void {
  if (!base || typeof fetch !== 'function') return;
  const now = Date.now();
  if (!force && now - lastWarmUpAt < WARMUP_COOLDOWN_MS) return;
  lastWarmUpAt = now;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WARMUP_TIMEOUT_MS);
  void fetch(base.replace(/\/$/, '') + '/health', {
    method: 'GET',
    signal: controller.signal,
    headers: { Accept: 'application/json' },
  })
    .catch(() => {
      lastWarmUpAt = 0;
    })
    .finally(() => clearTimeout(timer));
}

export function createApi(
  base: string,
  token: () => Promise<string | undefined>,
  options: ApiOptions = {},
) {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxGetRetries = options.getRetries ?? DEFAULT_GET_RETRIES;
  const retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;

  return async (path: string, body?: object, method?: HttpMethod): Promise<unknown> => {
    const httpMethod: HttpMethod = method ?? (body ? 'POST' : 'GET');
    const maxAttempts = httpMethod === 'GET' ? 1 + maxGetRetries : 1;
    const url = base.replace(/\/$/, '') + path;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const accessToken = await token();
      if (!accessToken) throw new ApiError(401);

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let response: Response;
      try {
        response = await fetch(url, {
          method: httpMethod,
          signal: controller.signal,
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
      } catch (error) {
        clearTimeout(timer);
        if (attempt + 1 < maxAttempts) {
          await sleep(retryDelayMs * (attempt + 1));
          continue;
        }
        throw error;
      }

      let retryableFailure = false;
      try {
        if (!response.ok) {
          if (RETRYABLE_GATEWAY_STATUSES.has(response.status) && attempt + 1 < maxAttempts) {
            retryableFailure = true;
          } else {
            throw await readFailure(response);
          }
        } else if (response.status === 204) {
          return null;
        } else {
          return await response.json();
        }
      } finally {
        clearTimeout(timer);
      }

      if (retryableFailure) {
        await sleep(retryDelayMs * (attempt + 1));
      }
    }

    throw new ApiError(503);
  };
}

export function isValidCoordinate(latitude: unknown, longitude: unknown): boolean {
  return (
    typeof latitude === 'number' &&
    typeof longitude === 'number' &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180
  );
}

export function isVehicle(value: unknown): value is Vehicle {
  if (!value || typeof value !== 'object') return false;
  const v = value as Vehicle;
  return (
    typeof v.id === 'string' &&
    typeof v.label === 'string' &&
    typeof v.type === 'string' &&
    (v.registrationNumber == null || typeof v.registrationNumber === 'string')
  );
}

export function isJob(value: unknown): value is Job {
  if (!value || typeof value !== 'object') return false;
  const j = value as Job;
  const optionalIso = (field: unknown) =>
    field === undefined || field === null || typeof field === 'string';
  return (
    typeof j.id === 'string' &&
    statuses.includes(j.status) &&
    (j.priced === undefined || typeof j.priced === 'boolean') &&
    isVehicle(j.vehicle) &&
    typeof j.description === 'string' &&
    typeof j.serviceType === 'string' &&
    isValidCoordinate(j.latitude, j.longitude) &&
    optionalIso(j.acceptedAt) &&
    optionalIso(j.completedAt) &&
    optionalIso(j.paidAt) &&
    optionalIso(j.cancelledAt) &&
    optionalIso(j.createdAt) &&
    (j.mechanic === null ||
      (typeof j.mechanic === 'object' &&
        typeof j.mechanic?.displayName === 'string' &&
        ((j.mechanic.latitude == null && j.mechanic.longitude == null) ||
          isValidCoordinate(j.mechanic.latitude, j.mechanic.longitude)) &&
        optionalIso(j.mechanic.locationUpdatedAt)))
  );
}

export function isAvailableJob(value: unknown): value is AvailableJob {
  if (!value || typeof value !== 'object') return false;
  const j = value as AvailableJob & { latitude?: unknown; longitude?: unknown };
  const vehicle = j.vehicle as {
    label?: unknown;
    type?: unknown;
    registrationNumber?: unknown;
  } | null;
  return (
    typeof j.id === 'string' &&
    j.status === 'open' &&
    typeof j.serviceType === 'string' &&
    typeof j.description === 'string' &&
    typeof j.createdAt === 'string' &&
    Boolean(vehicle) &&
    typeof vehicle?.label === 'string' &&
    typeof vehicle?.type === 'string' &&
    (j.distanceMeters == null ||
      (Number.isFinite(j.distanceMeters) && Number(j.distanceMeters) >= 0)) &&
    j.latitude === undefined &&
    j.longitude === undefined &&
    vehicle?.registrationNumber === undefined
  );
}

export function isMechanicProfile(value: unknown): value is MechanicProfile {
  if (!value || typeof value !== 'object') return false;
  const p = value as MechanicProfile;
  return (
    typeof p.userId === 'string' &&
    typeof p.displayName === 'string' &&
    (p.bio === null || typeof p.bio === 'string') &&
    Array.isArray(p.serviceTypes) &&
    p.serviceTypes.every((item) => typeof item === 'string') &&
    typeof p.isOnline === 'boolean' &&
    (p.locationUpdatedAt === null || typeof p.locationUpdatedAt === 'string')
  );
}

export function isNearbyMechanic(value: unknown): value is NearbyMechanic {
  if (!value || typeof value !== 'object') return false;
  const m = value as NearbyMechanic;
  return (
    typeof m.userId === 'string' &&
    typeof m.displayName === 'string' &&
    (m.bio === null || typeof m.bio === 'string') &&
    Array.isArray(m.serviceTypes) &&
    m.serviceTypes.every((item) => typeof item === 'string') &&
    typeof m.distanceMeters === 'number' &&
    Number.isFinite(m.distanceMeters) &&
    m.distanceMeters >= 0 &&
    typeof m.locationUpdatedAt === 'string' &&
    (m.averageRating == null ||
      (typeof m.averageRating === 'number' && m.averageRating >= 1 && m.averageRating <= 5)) &&
    (m.reviewCount === undefined || (Number.isSafeInteger(m.reviewCount) && m.reviewCount >= 0))
  );
}

export function isLocationUpdateResult(value: unknown): value is LocationUpdateResult {
  if (!value || typeof value !== 'object') return false;
  const r = value as LocationUpdateResult;
  return typeof r.locationUpdatedAt === 'string';
}

export function readList<T>(value: unknown, guard: (item: unknown) => item is T): T[] {
  if (!Array.isArray(value) || !value.every(guard)) throw new Error('Invalid server response');
  return value;
}

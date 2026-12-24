import 'server-only';
import { apiUrl } from './session';

export const siteUrl = 'https://mistri.aiuohall.dev';
export const siteTitle = 'Mistri | Roadside mechanic help in Bangladesh';
export const siteDescription =
  'Car or bike broken down? Mistri sends your location to verified mechanics nearby. Follow the mechanic on the map and pay in cash when the work is done.';

/** Download links are set on the API, so publishing the app needs no website change. */
export async function downloadLinks(): Promise<{ android?: string; ios?: string }> {
  try {
    const response = await fetch(new URL('/app-version', apiUrl), {
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) return {};
    const body = (await response.json()) as { androidUrl?: unknown; iosUrl?: unknown };
    const secure = (value: unknown) =>
      typeof value === 'string' && value.startsWith('https://') ? value : undefined;
    return { android: secure(body.androidUrl), ios: secure(body.iosUrl) };
  } catch {
    return {};
  }
}

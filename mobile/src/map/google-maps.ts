import { Linking, Platform } from 'react-native';
import type { MapCoordinate } from './types';

export function buildGoogleMapsUrl({
  destination,
  origin,
  mode = 'view',
}: {
  destination: MapCoordinate;
  origin?: MapCoordinate;
  mode?: 'view' | 'directions';
}): string {
  const dest = `${destination.latitude.toFixed(6)},${destination.longitude.toFixed(6)}`;
  if (mode === 'directions') {
    const params = new URLSearchParams({
      api: '1',
      destination: dest,
      travelmode: 'driving',
    });
    if (origin) {
      params.set('origin', `${origin.latitude.toFixed(6)},${origin.longitude.toFixed(6)}`);
    }
    return `https://www.google.com/maps/dir/?${params.toString()}`;
  }
  const params = new URLSearchParams({
    api: '1',
    query: dest,
  });
  return `https://www.google.com/maps/search/?${params.toString()}`;
}

export function buildIosGoogleMapsAppUrl({
  destination,
  origin,
  mode = 'view',
}: {
  destination: MapCoordinate;
  origin?: MapCoordinate;
  mode?: 'view' | 'directions';
}): string {
  const dest = `${destination.latitude.toFixed(6)},${destination.longitude.toFixed(6)}`;
  if (mode === 'directions') {
    const params = new URLSearchParams({
      daddr: dest,
      directionsmode: 'driving',
    });
    if (origin) {
      params.set('saddr', `${origin.latitude.toFixed(6)},${origin.longitude.toFixed(6)}`);
    }
    return `comgooglemaps://?${params.toString()}`;
  }
  const params = new URLSearchParams({
    q: dest,
    center: dest,
    zoom: '16',
  });
  return `comgooglemaps://?${params.toString()}`;
}

export async function openInGoogleMaps(options: {
  destination: MapCoordinate;
  origin?: MapCoordinate;
  mode?: 'view' | 'directions';
}): Promise<boolean> {
  if (Platform.OS === 'ios') {
    try {
      const hasGoogleMapsApp = await Linking.canOpenURL('comgooglemaps://');
      if (hasGoogleMapsApp) {
        await Linking.openURL(buildIosGoogleMapsAppUrl(options));
        return true;
      }
    } catch {
      // Fall back to universal HTTPS Google Maps URL when custom scheme check is unavailable.
    }
  }

  const url = buildGoogleMapsUrl(options);
  try {
    await Linking.openURL(url);
    return true;
  } catch {
    return false;
  }
}

export function distanceMetersBetween(a: MapCoordinate, b: MapCoordinate): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earthRadius = 6_371_000;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * earthRadius * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)));
}

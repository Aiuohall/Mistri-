import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { AppLocaleProvider } from '../src/i18n/app-locale';
import {
  buildGoogleMapsUrl,
  distanceMetersBetween,
  openInGoogleMaps,
} from '../src/map/google-maps';
import { buildLeafletMapHtml } from '../src/map/leaflet-html';
import { MapProvider } from '../src/map/map-provider';

describe('zero-cost maps and Google Maps redirect', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  it('builds free universal Google Maps URLs for viewing and turn-by-turn directions', () => {
    expect(
      buildGoogleMapsUrl({
        destination: { latitude: 23.7525, longitude: 90.3742 },
        mode: 'view',
      }),
    ).toBe('https://www.google.com/maps/search/?api=1&query=23.752500%2C90.374200');

    expect(
      buildGoogleMapsUrl({
        destination: { latitude: 23.7525, longitude: 90.3742 },
        origin: { latitude: 23.75, longitude: 90.37 },
        mode: 'directions',
      }),
    ).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=23.752500%2C90.374200&travelmode=driving&origin=23.750000%2C90.370000',
    );
  });

  it('opens Google Maps via Linking when tapping the map redirect button', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const ui = await render(
      <AppLocaleProvider initialLanguage="en">
        <MapProvider
          center={{ latitude: 23.7525, longitude: 90.3742 }}
          pins={[
            {
              id: 'pickup',
              coordinate: { latitude: 23.7525, longitude: 90.3742 },
              title: 'Pickup point',
              kind: 'pickup',
            },
          ]}
          title="Customer pickup location"
          attribution="Free map"
          googleMapsMode="directions"
          googleMapsLabel="Navigate in Google Maps"
          liveStatus="Live GPS tracking active · 520 m away"
        />
      </AppLocaleProvider>,
    );

    expect(ui.getByText('Customer pickup location')).toBeOnTheScreen();
    expect(ui.getByText('Live GPS tracking active · 520 m away')).toBeOnTheScreen();

    await fireEvent.press(ui.getByRole('button', { name: 'Navigate in Google Maps' }));
    await waitFor(() =>
      expect(openURL).toHaveBeenCalledWith(
        'https://www.google.com/maps/dir/?api=1&destination=23.752500%2C90.374200&travelmode=driving',
      ),
    );
  });

  it('handles openInGoogleMaps gracefully when Linking rejects', async () => {
    jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('No maps handler'));
    await expect(
      openInGoogleMaps({ destination: { latitude: 23.7525, longitude: 90.3742 } }),
    ).resolves.toBe(false);
  });

  it('computes accurate straight-line distance in meters and generates Leaflet HTML with OSM fallback', () => {
    const dist = distanceMetersBetween(
      { latitude: 23.75, longitude: 90.37 },
      { latitude: 23.7525, longitude: 90.3742 },
    );
    expect(dist).toBeGreaterThan(450);
    expect(dist).toBeLessThan(560);

    const html = buildLeafletMapHtml({
      center: { latitude: 23.7525, longitude: 90.3742 },
      pins: [],
    });
    expect(html).toContain('basemaps.cartocdn.com');
    expect(html).toContain('tile.openstreetmap.org');
    expect(html).toContain('window.updateMistriMap');
  });
});

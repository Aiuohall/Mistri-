import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { Linking, Platform, Text } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import {
  ALERT_MIN_DURATION_MS,
  JOB_CALLS_CHANNEL_ID,
  JOB_MESSAGES_CHANNEL_ID,
} from '../src/alert-sound';
import { AppLocaleProvider } from '../src/i18n/app-locale';
import {
  buildGoogleMapsUrl,
  buildIosGoogleMapsAppUrl,
  distanceMetersBetween,
  openInGoogleMaps,
} from '../src/map/google-maps';
import { buildLeafletMapHtml } from '../src/map/leaflet-html';
import { MapProvider } from '../src/map/map-provider';
import { Screen } from '../src/ui';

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
    jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(false);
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
    jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(false);
    jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('No maps handler'));
    await expect(
      openInGoogleMaps({ destination: { latitude: 23.7525, longitude: 90.3742 } }),
    ).resolves.toBe(false);
  });

  it('launches native comgooglemaps:// on iOS when the Google Maps app is installed', async () => {
    const originalOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    try {
      expect(
        buildIosGoogleMapsAppUrl({
          destination: { latitude: 23.7525, longitude: 90.3742 },
          origin: { latitude: 23.75, longitude: 90.37 },
          mode: 'directions',
        }),
      ).toBe(
        'comgooglemaps://?daddr=23.752500%2C90.374200&directionsmode=driving&saddr=23.750000%2C90.370000',
      );
      expect(
        buildIosGoogleMapsAppUrl({
          destination: { latitude: 23.7525, longitude: 90.3742 },
          mode: 'view',
        }),
      ).toBe('comgooglemaps://?q=23.752500%2C90.374200&center=23.752500%2C90.374200&zoom=16');

      jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(true);
      const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
      await expect(
        openInGoogleMaps({
          destination: { latitude: 23.7525, longitude: 90.3742 },
          mode: 'directions',
        }),
      ).resolves.toBe(true);
      expect(openURL).toHaveBeenCalledWith(
        'comgooglemaps://?daddr=23.752500%2C90.374200&directionsmode=driving',
      );
    } finally {
      Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
    }
  });

  it('renders Screen cleanly inside iOS SafeAreaInsetsContext', async () => {
    const ui = await render(
      <SafeAreaInsetsContext.Provider value={{ top: 59, bottom: 34, left: 0, right: 0 }}>
        <Screen>
          <Text>iOS safe content</Text>
        </Screen>
      </SafeAreaInsetsContext.Provider>,
    );
    expect(ui.getByText('iOS safe content')).toBeOnTheScreen();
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
    expect(html).toContain('tile.openstreetmap.org');
    expect(html).toContain('server.arcgisonline.com');
    expect(html).not.toContain('cartocdn.com');
    expect(html).toContain('window.updateMistriMap');
  });

  it('configures at least a 10-second mechanic job alert duration and dedicated chat channel', () => {
    expect(ALERT_MIN_DURATION_MS).toBeGreaterThanOrEqual(10_000);
    expect(JOB_CALLS_CHANNEL_ID).toBe('job-calls-v2');
    expect(JOB_MESSAGES_CHANNEL_ID).toBe('job-messages');
  });
});

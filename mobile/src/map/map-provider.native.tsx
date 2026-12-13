import { useEffect, useMemo, useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { openInGoogleMaps } from './google-maps';
import { buildLeafletMapHtml, serializeLeafletState } from './leaflet-html';
import type { MapProviderProps } from './types';

export function MapProvider({
  center,
  radiusMeters,
  pins = [],
  route,
  title,
  attribution,
  googleMapsTarget,
  googleMapsOrigin,
  googleMapsMode = 'view',
  googleMapsLabel = 'Open in Google Maps',
  liveStatus,
  height = 250,
}: MapProviderProps) {
  const webViewRef = useRef<WebView<object> | null>(null);
  const loadedRef = useRef(false);

  const initialHtml = useMemo(
    () =>
      buildLeafletMapHtml({
        center,
        radiusMeters,
        pins,
        route,
      }),
    // Build initial HTML once so live location updates inject smoothly without reloading tiles.
    [],
  );

  useEffect(() => {
    if (!loadedRef.current) return;
    const payload = serializeLeafletState({ center, radiusMeters, pins, route });
    webViewRef.current?.injectJavaScript(
      `window.updateMistriMap && window.updateMistriMap(${payload}); true;`,
    );
  }, [center, radiusMeters, pins, route]);

  const target = googleMapsTarget ?? center;

  return (
    <View accessibilityLabel={title} style={mapStyles.container}>
      <View style={mapStyles.header}>
        <Text style={mapStyles.title}>{title}</Text>
        {liveStatus && <Text style={mapStyles.liveBadge}>{liveStatus}</Text>}
      </View>
      <View style={[mapStyles.mapWrap, { height }]}>
        <WebView<object>
          ref={webViewRef}
          originWhitelist={['*']}
          source={{ html: initialHtml, baseUrl: 'https://mistri.app/' }}
          style={mapStyles.map}
          javaScriptEnabled
          domStorageEnabled
          nestedScrollEnabled
          scrollEnabled
          onLoadEnd={() => {
            loadedRef.current = true;
            const payload = serializeLeafletState({ center, radiusMeters, pins, route });
            webViewRef.current?.injectJavaScript(
              `window.updateMistriMap && window.updateMistriMap(${payload}); true;`,
            );
          }}
        />
      </View>
      <View style={mapStyles.footer}>
        <Text style={mapStyles.coords}>
          {target.latitude.toFixed(5)}, {target.longitude.toFixed(5)}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={googleMapsLabel}
          onPress={() =>
            void openInGoogleMaps({
              destination: target,
              origin: googleMapsOrigin,
              mode: googleMapsMode,
            })
          }
          style={mapStyles.mapsButton}
        >
          <Text style={mapStyles.mapsButtonText}>{googleMapsLabel}</Text>
        </Pressable>
        <Text style={mapStyles.attribution}>{attribution}</Text>
      </View>
    </View>
  );
}

const mapStyles = StyleSheet.create({
  container: {
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
  },
  header: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 8,
    gap: 4,
  },
  title: {
    fontSize: 15,
    fontWeight: '800',
    color: '#111827',
  },
  liveBadge: {
    alignSelf: 'flex-start',
    fontSize: 12,
    fontWeight: '700',
    color: '#0F5C47',
    backgroundColor: '#E8F8F2',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
    overflow: 'hidden',
  },
  mapWrap: {
    width: '100%',
    backgroundColor: '#E9F2EE',
  },
  map: {
    flex: 1,
    backgroundColor: '#E9F2EE',
  },
  footer: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 8,
  },
  coords: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280',
  },
  mapsButton: {
    backgroundColor: '#1A73E8',
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  mapsButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  attribution: {
    fontSize: 11,
    color: '#6B7280',
  },
});

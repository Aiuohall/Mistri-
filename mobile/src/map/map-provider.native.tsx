import { useEffect, useMemo, useRef } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import MapView, { Circle, Marker, Polyline } from 'react-native-maps';
import { WebView } from 'react-native-webview';
import { openInGoogleMaps } from './google-maps';
import { buildLeafletMapHtml, serializeLeafletState } from './leaflet-html';
import type { MapCoordinate, MapPin, MapProviderProps } from './types';

function computeRegion(
  center: MapCoordinate,
  pins: MapPin[],
  route?: { from: MapCoordinate; to: MapCoordinate },
  radiusMeters?: number,
) {
  const points: MapCoordinate[] = [center, ...pins.map((p) => p.coordinate)];
  if (route) {
    points.push(route.from, route.to);
  }
  if (points.length >= 2) {
    const lats = points.map((p) => p.latitude);
    const lngs = points.map((p) => p.longitude);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    return {
      latitude: (minLat + maxLat) / 2,
      longitude: (minLng + maxLng) / 2,
      latitudeDelta: Math.max(0.012, (maxLat - minLat) * 1.8),
      longitudeDelta: Math.max(0.012, (maxLng - minLng) * 1.8),
    };
  }
  const delta = radiusMeters
    ? Math.max(0.015, Math.min(0.4, (radiusMeters / 111_000) * 2.4))
    : 0.012;
  return {
    latitude: center.latitude,
    longitude: center.longitude,
    latitudeDelta: delta,
    longitudeDelta: delta,
  };
}

function pinColor(kind?: MapPin['kind']): string {
  if (kind === 'mechanic') return '#0F5C47';
  if (kind === 'user') return '#1A73E8';
  return '#E5482B';
}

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
  const useNativeIosMap = Platform.OS === 'ios';

  const initialHtml = useMemo(
    () =>
      useNativeIosMap
        ? ''
        : buildLeafletMapHtml({
            center,
            radiusMeters,
            pins,
            route,
          }),
    // Build initial HTML once so live location updates inject smoothly without reloading tiles.
    [],
  );

  useEffect(() => {
    if (useNativeIosMap || !loadedRef.current) return;
    const payload = serializeLeafletState({ center, radiusMeters, pins, route });
    webViewRef.current?.injectJavaScript(
      `window.updateMistriMap && window.updateMistriMap(${payload}); true;`,
    );
  }, [useNativeIosMap, center, radiusMeters, pins, route]);

  const target = googleMapsTarget ?? center;
  const region = computeRegion(center, pins, route, radiusMeters);

  return (
    <View accessibilityLabel={title} style={mapStyles.container}>
      <View style={mapStyles.header}>
        <Text style={mapStyles.title}>{title}</Text>
        {liveStatus && <Text style={mapStyles.liveBadge}>{liveStatus}</Text>}
      </View>
      <View style={[mapStyles.mapWrap, { height }]}>
        {useNativeIosMap ? (
          <MapView style={mapStyles.map} initialRegion={region} region={region}>
            {radiusMeters && radiusMeters > 0 && (
              <Circle
                center={center}
                radius={radiusMeters}
                strokeColor="rgba(15, 92, 71, 0.75)"
                fillColor="rgba(16, 185, 129, 0.14)"
              />
            )}
            {route && (
              <Polyline
                coordinates={[route.from, route.to]}
                strokeColor="#0F5C47"
                strokeWidth={4}
                lineDashPattern={[8, 6]}
              />
            )}
            {pins.map((pin) => (
              <Marker
                key={pin.id}
                coordinate={pin.coordinate}
                title={pin.title}
                description={pin.description}
                pinColor={pinColor(pin.kind)}
              />
            ))}
          </MapView>
        ) : (
          <WebView<object>
            ref={webViewRef}
            originWhitelist={['*']}
            source={{ html: initialHtml, baseUrl: 'https://mistri.app/' }}
            style={mapStyles.map}
            javaScriptEnabled
            domStorageEnabled
            nestedScrollEnabled
            scrollEnabled
            bounces={false}
            overScrollMode="never"
            allowsBackForwardNavigationGestures={false}
            onLoadEnd={() => {
              loadedRef.current = true;
              const payload = serializeLeafletState({ center, radiusMeters, pins, route });
              webViewRef.current?.injectJavaScript(
                `window.updateMistriMap && window.updateMistriMap(${payload}); true;`,
              );
            }}
          />
        )}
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

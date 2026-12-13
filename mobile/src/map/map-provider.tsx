import { useEffect, useMemo, useRef } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { openInGoogleMaps } from './google-maps';
import { buildLeafletMapHtml } from './leaflet-html';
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
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const initialHtml = useMemo(() => buildLeafletMapHtml({ center, radiusMeters, pins, route }), []);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    iframeRef.current?.contentWindow?.postMessage(
      { type: 'MISTRI_MAP_UPDATE', state: { center, radiusMeters, pins, route } },
      '*',
    );
  }, [center, radiusMeters, pins, route]);

  const target = googleMapsTarget ?? center;

  return (
    <View accessibilityLabel={title} style={mapStyles.container}>
      <View style={mapStyles.header}>
        <Text style={mapStyles.title}>{title}</Text>
        {liveStatus && <Text style={mapStyles.liveBadge}>{liveStatus}</Text>}
      </View>
      {Platform.OS === 'web' ? (
        <iframe
          ref={iframeRef}
          title={title}
          srcDoc={initialHtml}
          style={{ width: '100%', height, border: 0, display: 'block', background: '#e9f2ee' }}
          sandbox="allow-scripts allow-same-origin"
        />
      ) : (
        <View style={mapStyles.fallback}>
          <Text style={mapStyles.coords}>
            {target.latitude.toFixed(5)}, {target.longitude.toFixed(5)}
            {radiusMeters ? ` · ${(radiusMeters / 1000).toFixed(1)} km` : ''}
          </Text>
          {pins.map((pin) => (
            <Text key={pin.id} style={mapStyles.pin}>
              {pin.title}
              {pin.description ? ` — ${pin.description}` : ''}
            </Text>
          ))}
        </View>
      )}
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
  fallback: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 6,
    backgroundColor: '#F8FAFC',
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
  pin: {
    fontSize: 13,
    color: '#374151',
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

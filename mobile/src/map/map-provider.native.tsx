import Constants from 'expo-constants';
import { Platform, StyleSheet, Text, View } from 'react-native';
import MapView, { Circle, Marker } from 'react-native-maps';
import type { MapProviderProps } from './types';

function deltaForRadius(radiusMeters?: number): number {
  if (!radiusMeters) return 0.015;
  return Math.max(0.015, Math.min(0.4, (radiusMeters / 111_000) * 2.4));
}

function isNativeMapEnabled(): boolean {
  if (Platform.OS === 'ios') return true;
  return Constants.expoConfig?.extra?.mapsConfigured === true;
}

export function MapProvider({
  center,
  radiusMeters,
  pins = [],
  title,
  attribution,
}: MapProviderProps) {
  const delta = deltaForRadius(radiusMeters);
  const showNativeMap = isNativeMapEnabled();
  return (
    <View accessibilityLabel={title} style={mapStyles.container}>
      <Text style={mapStyles.title}>{title}</Text>
      {showNativeMap ? (
        <MapView
          style={mapStyles.map}
          initialRegion={{
            latitude: center.latitude,
            longitude: center.longitude,
            latitudeDelta: delta,
            longitudeDelta: delta,
          }}
          region={{
            latitude: center.latitude,
            longitude: center.longitude,
            latitudeDelta: delta,
            longitudeDelta: delta,
          }}
        >
          {radiusMeters && (
            <Circle
              center={center}
              radius={radiusMeters}
              strokeColor="rgba(23, 98, 78, 0.7)"
              fillColor="rgba(23, 98, 78, 0.12)"
            />
          )}
          {pins.map((pin) => (
            <Marker
              key={pin.id}
              coordinate={pin.coordinate}
              title={pin.title}
              description={pin.description}
            />
          ))}
        </MapView>
      ) : (
        <View style={mapStyles.fallback}>
          <Text style={mapStyles.coords}>
            {center.latitude.toFixed(5)}, {center.longitude.toFixed(5)}
            {radiusMeters ? ` (${Math.round(radiusMeters / 1000)} km)` : ''}
          </Text>
          {pins.map((pin) => (
            <Text key={pin.id} style={mapStyles.pinText}>
              • {pin.title}
              {pin.description ? ` — ${pin.description}` : ''}
            </Text>
          ))}
        </View>
      )}
      <Text style={mapStyles.attribution}>{attribution}</Text>
    </View>
  );
}

const mapStyles = StyleSheet.create({
  container: {
    borderWidth: 1,
    borderColor: '#b7cbc1',
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#f3f8f5',
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
    color: '#123b32',
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 6,
  },
  map: {
    width: '100%',
    height: 220,
  },
  fallback: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 6,
    backgroundColor: '#e8f1ec',
  },
  coords: {
    fontSize: 13,
    fontWeight: '600',
    color: '#17624e',
  },
  pinText: {
    fontSize: 13,
    color: '#123b32',
  },
  attribution: {
    fontSize: 12,
    color: '#5a6e66',
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
});

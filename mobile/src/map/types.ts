export type MapCoordinate = {
  latitude: number;
  longitude: number;
};

export type MapPinKind = 'pickup' | 'mechanic' | 'user';

export type MapPin = {
  id: string;
  coordinate: MapCoordinate;
  title: string;
  description?: string;
  kind?: MapPinKind;
};

export type MapProviderProps = {
  center: MapCoordinate;
  radiusMeters?: number;
  pins?: MapPin[];
  route?: {
    from: MapCoordinate;
    to: MapCoordinate;
  };
  title: string;
  attribution: string;
  googleMapsTarget?: MapCoordinate;
  googleMapsOrigin?: MapCoordinate;
  googleMapsMode?: 'view' | 'directions';
  googleMapsLabel?: string;
  liveStatus?: string;
  height?: number;
};

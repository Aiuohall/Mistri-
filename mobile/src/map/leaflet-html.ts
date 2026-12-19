import type { MapCoordinate, MapPin } from './types';

export type LeafletMapState = {
  center: MapCoordinate;
  radiusMeters?: number;
  pins: MapPin[];
  route?: {
    from: MapCoordinate;
    to: MapCoordinate;
  };
};

export function serializeLeafletState(state: LeafletMapState): string {
  return JSON.stringify(state).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
}

export function buildLeafletMapHtml(initialState: LeafletMapState): string {
  const initialJson = serializeLeafletState(initialState);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css" integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" crossorigin="" />
<style>
  html, body, #map {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    background: #e9f2ee;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    overflow: hidden;
  }
  .mistri-pin {
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 9999px;
    border: 3px solid #ffffff;
    box-shadow: 0 3px 10px rgba(0, 0, 0, 0.35);
    color: #ffffff;
    font-weight: 700;
    font-size: 13px;
  }
  .mistri-pin-pickup {
    width: 32px;
    height: 32px;
    background: #d9381e;
  }
  .mistri-pin-mechanic {
    width: 34px;
    height: 34px;
    background: #123b32;
    position: relative;
  }
  .mistri-pin-user {
    width: 20px;
    height: 20px;
    background: #1a73e8;
    box-shadow: 0 0 0 8px rgba(26, 115, 232, 0.25), 0 2px 6px rgba(0, 0, 0, 0.3);
  }
  .mistri-offline {
    position: absolute;
    inset: 0;
    display: none;
    align-items: center;
    justify-content: center;
    text-align: center;
    padding: 16px;
    color: #123b32;
    font-size: 13px;
    background: #e9f2ee;
    z-index: 9999;
  }
</style>
</head>
<body>
<div id="map"></div>
<div id="offline" class="mistri-offline">Live map tiles loading… Tap Google Maps below for navigation.</div>
<script src="https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js" integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin=""></script>
<script>
(function () {
  var initial = ${initialJson};
  if (typeof L === 'undefined') {
    document.getElementById('offline').style.display = 'flex';
    return;
  }
  var map = L.map('map', {
    zoomControl: true,
    attributionControl: true
  }).setView([initial.center.latitude, initial.center.longitude], 15);

  var osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors'
  });
  var esriFallbackAdded = false;
  osm.on('tileerror', function () {
    if (!esriFallbackAdded) {
      esriFallbackAdded = true;
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
        maxZoom: 19,
        attribution: 'Tiles &copy; Esri &mdash; OpenStreetMap'
      }).addTo(map);
    }
  });
  osm.addTo(map);

  var layerGroup = L.layerGroup().addTo(map);
  var hasFitted = false;

  function escapeHtml(text) {
    return String(text || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function iconForKind(kind) {
    if (kind === 'mechanic') {
      return L.divIcon({
        className: '',
        html: '<div class="mistri-pin mistri-pin-mechanic">M</div>',
        iconSize: [34, 34],
        iconAnchor: [17, 17]
      });
    }
    if (kind === 'user') {
      return L.divIcon({
        className: '',
        html: '<div class="mistri-pin mistri-pin-user"></div>',
        iconSize: [20, 20],
        iconAnchor: [10, 10]
      });
    }
    return L.divIcon({
      className: '',
      html: '<div class="mistri-pin mistri-pin-pickup">P</div>',
      iconSize: [32, 32],
      iconAnchor: [16, 16]
    });
  }

  function renderState(state) {
    layerGroup.clearLayers();
    var bounds = [];

    if (state.radiusMeters && state.radiusMeters > 0) {
      var circle = L.circle([state.center.latitude, state.center.longitude], {
        radius: state.radiusMeters,
        color: '#17624e',
        weight: 2,
        fillColor: '#17624e',
        fillOpacity: 0.12
      }).addTo(layerGroup);
      bounds.push(circle.getBounds().getNorthEast());
      bounds.push(circle.getBounds().getSouthWest());
    }

    if (state.route && state.route.from && state.route.to) {
      var fromLatLng = [state.route.from.latitude, state.route.from.longitude];
      var toLatLng = [state.route.to.latitude, state.route.to.longitude];
      L.polyline([fromLatLng, toLatLng], {
        color: '#17624e',
        weight: 4,
        opacity: 0.85,
        dashArray: '8, 8'
      }).addTo(layerGroup);
      bounds.push(fromLatLng);
      bounds.push(toLatLng);
    }

    var pins = Array.isArray(state.pins) ? state.pins : [];
    for (var i = 0; i < pins.length; i++) {
      var pin = pins[i];
      if (!pin || !pin.coordinate) continue;
      var latLng = [pin.coordinate.latitude, pin.coordinate.longitude];
      var marker = L.marker(latLng, { icon: iconForKind(pin.kind) }).addTo(layerGroup);
      var popup = '<strong>' + escapeHtml(pin.title) + '</strong>' +
        (pin.description ? '<br/>' + escapeHtml(pin.description) : '');
      marker.bindPopup(popup);
      bounds.push(latLng);
    }

    if (bounds.length >= 2) {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 16, animate: hasFitted });
    } else if (state.center) {
      var zoom = state.radiusMeters ? 13 : 16;
      if (hasFitted) {
        map.panTo([state.center.latitude, state.center.longitude], { animate: true });
      } else {
        map.setView([state.center.latitude, state.center.longitude], zoom);
      }
    }
    hasFitted = true;
  }

  window.updateMistriMap = function (nextState) {
    try {
      renderState(nextState);
    } catch (e) {}
  };

  window.addEventListener('message', function (event) {
    try {
      var payload = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
      if (payload && payload.type === 'MISTRI_MAP_UPDATE' && payload.state) {
        renderState(payload.state);
      }
    } catch (e) {}
  });

  renderState(initial);
})();
</script>
</body>
</html>`;
}

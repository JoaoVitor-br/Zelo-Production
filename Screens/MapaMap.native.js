import React, { useRef, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

export default function MapaMap({
  style,
  loadingLocation,
  permissionDenied,
  region,
  locations,
  routeCoordinates,
  onRegionChange,
  onOpenRoute,
}) {
  const webViewRef = useRef(null);

  const hasUserLocation =
    Number.isFinite(region?.latitude) && Number.isFinite(region?.longitude);
  const lat = hasUserLocation ? region.latitude : 0;
  const lon = hasUserLocation ? region.longitude : 0;

  // Atualiza a posição da câmera e os marcadores dentro do Leaflet OpenStreetMap
  useEffect(() => {
    if (webViewRef.current) {
      const locationsJson = JSON.stringify(locations || []).replace(/</g, '\\u003c');
      const script = `
        if (typeof window.atualizarMapa === 'function') {
          window.atualizarMapa(${hasUserLocation ? lat : 'null'}, ${hasUserLocation ? lon : 'null'}, ${locationsJson});
        }
        true;
      `;
      webViewRef.current.injectJavaScript(script);
    }
  }, [lat, lon, locations]);

  // Atualiza ou desenha a rota quando as coordenadas da rota mudarem
  useEffect(() => {
    if (webViewRef.current) {
      const routeJson = JSON.stringify(routeCoordinates || null).replace(/</g, '\\u003c');
      const script = `
        if (typeof window.desenharRota === 'function') {
          window.desenharRota(${routeJson});
        }
        true;
      `;
      webViewRef.current.injectJavaScript(script);
    }
  }, [routeCoordinates]);

  // Recebe cliques de botões disparados de dentro dos popups do Leaflet
  const handleMessage = (event) => {
    try {
      const data = JSON.parse(event.nativeEvent.data);
      if (data.type === 'SELECT_LOCATION' && data.locationId != null) {
        const location = locations.find((item) => item.id === data.locationId);
        if (location) onOpenRoute(location);
      }
    } catch (error) {
      console.error('Mensagem inválida recebida do mapa:', error);
    }
  };

  const htmlContent = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body, #map { width: 100%; height: 100%; overflow: hidden; background: #e5e3df; }
    .custom-pin {
      width: 30px;
      height: 30px;
      border-radius: 50%;
      border: 2px solid #ffffff;
      box-shadow: 0 2px 6px rgba(0,0,0,0.35);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 15px;
      color: white;
      font-weight: bold;
    }
    .pin-farmacia { background-color: #0084C8; }
    .pin-hospital { background-color: #DC2626; }
    .pin-user {
      width: 18px;
      height: 18px;
      background-color: #2563EB;
      border: 3px solid #ffffff;
      border-radius: 50%;
      box-shadow: 0 0 0 5px rgba(37,99,235,0.35);
    }
    .leaflet-popup-content-wrapper {
      border-radius: 12px;
      padding: 4px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .popup-box { padding: 4px; }
    .popup-title { font-weight: bold; font-size: 14px; color: #1E293B; margin-bottom: 2px; }
    .popup-sub { font-size: 12px; color: #64748B; margin-bottom: 8px; }
    .popup-btn {
      display: block;
      width: 100%;
      border: 0;
      background: #0084C8;
      color: white;
      text-align: center;
      padding: 7px 12px;
      border-radius: 8px;
      text-decoration: none;
      font-size: 12px;
      font-weight: bold;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    var map = L.map('map', {
      zoomControl: true,
      attributionControl: false
    }).setView([${lat}, ${lon}], ${hasUserLocation ? 14 : 2});

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19
    }).addTo(map);

    var userMarker = ${hasUserLocation ? `L.marker([${lat}, ${lon}], {
      icon: L.divIcon({ className: '', html: '<div class="pin-user"></div>', iconSize: [18, 18], iconAnchor: [9, 9] })
    }).addTo(map)` : 'null'};

    var markersLayer = L.layerGroup().addTo(map);
    var routeLayer = null;

    window.atualizarMapa = function(newLat, newLon, locs) {
      if (newLat !== null && Number.isFinite(newLat) && Number.isFinite(newLon)) {
        if (!userMarker) {
          userMarker = L.marker([newLat, newLon], {
            icon: L.divIcon({ className: '', html: '<div class="pin-user"></div>', iconSize: [18, 18], iconAnchor: [9, 9] })
          }).addTo(map);
        }
        userMarker.setLatLng([newLat, newLon]);
        if (!routeLayer) map.setView([newLat, newLon], map.getZoom());
      }
      markersLayer.clearLayers();

      if (locs && locs.length > 0) {
        locs.forEach(function(item) {
          if (!Number.isFinite(item.latitude) || !Number.isFinite(item.longitude)) return;
          var isFarm = (item.tipo === 'farmacia');
          var iconEmoji = isFarm ? '💊' : '🏥';
          var pinClass = isFarm ? 'pin-farmacia' : 'pin-hospital';
          var iconHtml = '<div class="custom-pin ' + pinClass + '">' + iconEmoji + '</div>';

          var customIcon = L.divIcon({
            className: '',
            html: iconHtml,
            iconSize: [30, 30],
            iconAnchor: [15, 15],
            popupAnchor: [0, -15]
          });

          var marker = L.marker([item.latitude, item.longitude], { icon: customIcon });
          var popupContent = document.createElement('div');
          popupContent.className = 'popup-box';
          var title = document.createElement('div');
          title.className = 'popup-title';
          title.textContent = item.nome || '';
          var subtitle = document.createElement('div');
          subtitle.className = 'popup-sub';
          subtitle.textContent = (item.endereco || '') + ' • ' + (item.distancia || '');
          var button = document.createElement('button');
          button.className = 'popup-btn';
          button.type = 'button';
          button.textContent = 'Traçar Rota no App';
          button.addEventListener('click', function() {
            window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'SELECT_LOCATION', locationId: item.id }));
          });
          popupContent.append(title, subtitle, button);
          marker.bindPopup(popupContent);
          markersLayer.addLayer(marker);
        });
      }
    };

    // Desenha a rota na tela e ajusta a visão para enquadrar todo o trajeto
    window.desenharRota = function(coords) {
      if (routeLayer) {
        map.removeLayer(routeLayer);
        routeLayer = null;
      }

      if (!coords || coords.length === 0) {
        map.setView([${lat}, ${lon}], 14);
        return;
      }

      // GeoJSON vem em [lon, lat] -> Leaflet usa [lat, lon]
      var latLngs = coords.map(function(c) {
        return [c[1], c[0]];
      });

      routeLayer = L.polyline(latLngs, {
        color: '#0084C8',
        weight: 6,
        opacity: 0.9,
        lineJoin: 'round',
        lineCap: 'round'
      }).addTo(map);

      map.fitBounds(routeLayer.getBounds(), { padding: [35, 35] });
    };

    window.atualizarMapa(${hasUserLocation ? lat : 'null'}, ${hasUserLocation ? lon : 'null'}, ${JSON.stringify(locations || []).replace(/</g, '\\u003c')});
    if (${JSON.stringify(routeCoordinates || null).replace(/</g, '\\u003c')}) {
      window.desenharRota(${JSON.stringify(routeCoordinates || null).replace(/</g, '\\u003c')});
    }
  </script>
</body>
</html>
  `;

  return (
    <View style={style}>
      <WebView
        ref={webViewRef}
        originWhitelist={['*']}
        source={{ html: htmlContent }}
        style={styles.webView}
        javaScriptEnabled={true}
        domStorageEnabled={true}
        onMessage={handleMessage}
        scrollEnabled={false}
        bounces={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  webView: {
    flex: 1,
    backgroundColor: '#E5E3DF',
    borderRadius: 18,
  },
});

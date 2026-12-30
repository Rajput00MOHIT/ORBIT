import React, { useMemo, useState } from 'react';
import {
  GestureResponderEvent,
  Image,
  LayoutChangeEvent,
  Linking,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, RADIUS } from '../theme';

const TILE_SIZE = 256;

function latLngToWorldPx(lat: number, lng: number, zoom: number) {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const x = ((lng + 180) / 360) * scale;
  const latRad = (clampedLat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * scale;
  return { x, y };
}

function worldPxToLatLng(wx: number, wy: number, zoom: number) {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const lng = (wx / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * wy) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return { lat, lng };
}

export function OsmMapPreview({
  lat,
  lng,
  label,
  distanceKm,
  etaMinutes,
  height = 200,
  initialZoom = 15,
  interactive = false,
  onSelectLocation,
  secondaryPoint,
}: {
  lat: number;
  lng: number;
  label: string;
  distanceKm?: number | null;
  etaMinutes?: number | null;
  height?: number;
  initialZoom?: number;
  interactive?: boolean;
  onSelectLocation?: (newLat: number, newLng: number) => void;
  secondaryPoint?: { lat: number; lng: number; label?: string } | null;
}) {
  const [zoom, setZoom] = useState(initialZoom);
  const [failedTiles, setFailedTiles] = useState<Record<string, boolean>>({});
  const [boxSize, setBoxSize] = useState({ width: 340, height });

  const centerWorld = useMemo(() => latLngToWorldPx(lat, lng, zoom), [lat, lng, zoom]);
  const maxTileIdx = Math.pow(2, zoom) - 1;

  const tiles = useMemo(() => {
    const cxTile = Math.floor(centerWorld.x / TILE_SIZE);
    const cyTile = Math.floor(centerWorld.y / TILE_SIZE);
    const list: Array<{ key: string; tx: number; ty: number; left: number; top: number; url: string }> = [];

    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const tx = ((cxTile + dx) % (maxTileIdx + 1) + (maxTileIdx + 1)) % (maxTileIdx + 1);
        const ty = cyTile + dy;
        if (ty < 0 || ty > maxTileIdx) continue;
        const left = (cxTile + dx) * TILE_SIZE - centerWorld.x + boxSize.width / 2;
        const top = (cyTile + dy) * TILE_SIZE - centerWorld.y + boxSize.height / 2;
        const key = `${zoom}-${tx}-${ty}`;
        list.push({
          key,
          tx,
          ty,
          left,
          top,
          url: `https://tile.openstreetmap.org/${zoom}/${tx}/${ty}.png`,
        });
      }
    }
    return list;
  }, [centerWorld, zoom, maxTileIdx, boxSize.width, boxSize.height]);

  const secondaryPos = useMemo(() => {
    if (!secondaryPoint) return null;
    const sw = latLngToWorldPx(secondaryPoint.lat, secondaryPoint.lng, zoom);
    return {
      left: sw.x - centerWorld.x + boxSize.width / 2,
      top: sw.y - centerWorld.y + boxSize.height / 2,
    };
  }, [secondaryPoint, centerWorld, zoom, boxSize.width, boxSize.height]);

  const handleLayout = (e: LayoutChangeEvent) => {
    const { width, height: h } = e.nativeEvent.layout;
    if (width > 0 && h > 0) setBoxSize({ width, height: h });
  };

  const handleMapTap = (e: GestureResponderEvent) => {
    if (!interactive || !onSelectLocation) return;
    const { locationX, locationY } = e.nativeEvent;
    const worldX = centerWorld.x + (locationX - boxSize.width / 2);
    const worldY = centerWorld.y + (locationY - boxSize.height / 2);
    const next = worldPxToLatLng(worldX, worldY, zoom);
    onSelectLocation(Number(next.lat.toFixed(6)), Number(next.lng.toFixed(6)));
  };

  const allFailed = tiles.length > 0 && tiles.every((t) => failedTiles[t.key]);

  return (
    <View style={[s.wrap, { height }]} onLayout={handleLayout}>
      <TouchableOpacity
        activeOpacity={interactive ? 0.92 : 1}
        disabled={!interactive}
        onPress={handleMapTap}
        style={StyleSheet.absoluteFill}
      >
        {allFailed ? (
          <View style={s.fallbackGrid}>
            <Ionicons name="map-outline" size={32} color={COLORS.primary} />
            <Text style={s.fallbackTxt}>Live GPS Coordinates Active</Text>
          </View>
        ) : (
          tiles.map((t) =>
            failedTiles[t.key] ? null : (
              <Image
                key={t.key}
                source={{
                  uri: t.url,
                  headers: { 'User-Agent': 'ORBIT-BuyerApp/1.0 (https://orbit.app)' },
                }}
                style={{
                  position: 'absolute',
                  width: TILE_SIZE,
                  height: TILE_SIZE,
                  left: t.left,
                  top: t.top,
                }}
                resizeMode="cover"
                onError={() => setFailedTiles((prev) => ({ ...prev, [t.key]: true }))}
              />
            ),
          )
        )}

        {/* Secondary Marker (Store / Destination) */}
        {secondaryPos ? (
          <View
            style={[
              s.secondaryPinWrap,
              {
                left: Math.min(boxSize.width - 20, Math.max(20, secondaryPos.left)),
                top: Math.min(boxSize.height - 56, Math.max(20, secondaryPos.top)),
              },
            ]}
          >
            <View style={s.secondaryPin}>
              <Ionicons name="storefront" size={13} color="#FFFFFF" />
            </View>
          </View>
        ) : null}

        {/* Center Primary Pin */}
        <View style={[s.pinWrap, { left: boxSize.width / 2, top: boxSize.height / 2 }]}>
          <View style={s.pinCircle}>
            <Ionicons name="location" size={18} color="#FFFFFF" />
          </View>
        </View>
      </TouchableOpacity>

      {/* Interactive Zoom Controls */}
      <View style={s.zoomControls}>
        <TouchableOpacity
          style={s.zoomBtn}
          onPress={() => setZoom((z) => Math.min(18, z + 1))}
          accessibilityLabel="Zoom in"
        >
          <Ionicons name="add" size={18} color={COLORS.text} />
        </TouchableOpacity>
        <TouchableOpacity
          style={s.zoomBtn}
          onPress={() => setZoom((z) => Math.max(12, z - 1))}
          accessibilityLabel="Zoom out"
        >
          <Ionicons name="remove" size={18} color={COLORS.text} />
        </TouchableOpacity>
      </View>

      {interactive ? (
        <View style={s.hintPill}>
          <Text style={s.hintTxt}>Tap map to move pin</Text>
        </View>
      ) : null}

      <View style={s.overlayBottom}>
        <View style={{ flex: 1 }}>
          <Text style={s.labelTxt} numberOfLines={1}>
            {label}
          </Text>
          <Text style={s.coordTxt}>
            {lat.toFixed(5)}, {lng.toFixed(5)}
            {distanceKm != null ? ` • ${distanceKm.toFixed(1)} km` : ''}
            {etaMinutes != null ? ` • ${etaMinutes} mins` : ''}
          </Text>
        </View>
        <TouchableOpacity
          style={s.openBtn}
          onPress={() =>
            Linking.openURL(`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=${zoom}/${lat}/${lng}`)
          }
        >
          <Ionicons name="open-outline" size={14} color={COLORS.primaryDark} />
          <Text style={s.openTxt}>Open</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: {
    borderRadius: RADIUS.md,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: '#E5ECF4',
    position: 'relative',
    marginBottom: 12,
  },
  fallbackGrid: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F4F4F5',
    gap: 6,
  },
  fallbackTxt: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  pinWrap: {
    position: 'absolute',
    marginLeft: -16,
    marginTop: -32,
  },
  pinCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.primary,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 4,
  },
  secondaryPinWrap: {
    position: 'absolute',
    marginLeft: -13,
    marginTop: -26,
  },
  secondaryPin: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: COLORS.success,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 3,
  },
  zoomControls: {
    position: 'absolute',
    right: 8,
    top: 8,
    gap: 6,
  },
  zoomBtn: {
    width: 30,
    height: 30,
    borderRadius: RADIUS.sm,
    backgroundColor: 'rgba(255,255,255,0.95)',
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hintPill: {
    position: 'absolute',
    left: 8,
    top: 8,
    backgroundColor: 'rgba(23,23,23,0.78)',
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  hintTxt: { color: '#FFFFFF', fontSize: 10, fontWeight: '700' },
  overlayBottom: {
    position: 'absolute',
    left: 8,
    right: 8,
    bottom: 8,
    backgroundColor: 'rgba(255,255,255,0.95)',
    borderRadius: RADIUS.sm,
    paddingHorizontal: 10,
    paddingVertical: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
  },
  labelTxt: { fontSize: 12, fontWeight: '800', color: COLORS.text },
  coordTxt: { fontSize: 11, color: COLORS.textSecondary, marginTop: 1 },
  openBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.primaryLight,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: RADIUS.sm,
  },
  openTxt: { fontSize: 11, fontWeight: '800', color: COLORS.primaryDark },
});

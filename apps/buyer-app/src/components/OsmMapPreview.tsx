import React, { useState } from 'react';
import { Image, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, RADIUS } from '../theme';

function latLngToTile(lat: number, lng: number, zoom = 15) {
  const n = Math.pow(2, zoom);
  const xFloat = ((lng + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const yFloat = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return {
    x: Math.floor(xFloat),
    y: Math.floor(yFloat),
    fracX: xFloat - Math.floor(xFloat),
    fracY: yFloat - Math.floor(yFloat),
    zoom,
  };
}

export function OsmMapPreview({
  lat,
  lng,
  label,
  distanceKm,
  etaMinutes,
  height = 160,
}: {
  lat: number;
  lng: number;
  label: string;
  distanceKm?: number | null;
  etaMinutes?: number | null;
  height?: number;
}) {
  const [tileError, setTileError] = useState(false);
  const tile = latLngToTile(lat, lng, 15);
  const tileUrl = `https://tile.openstreetmap.org/${tile.zoom}/${tile.x}/${tile.y}.png`;

  return (
    <View style={[s.wrap, { height }]}>
      {!tileError ? (
        <Image
          source={{
            uri: tileUrl,
            headers: { 'User-Agent': 'ORBIT-BuyerApp/1.0' },
          }}
          style={s.img}
          resizeMode="cover"
          onError={() => setTileError(true)}
        />
      ) : (
        <View style={s.fallbackGrid}>
          <Ionicons name="map-outline" size={32} color={COLORS.primary} />
          <Text style={s.fallbackTxt}>Live GPS Pin Active</Text>
        </View>
      )}
      <View
        style={[
          s.pinWrap,
          {
            left: `${Math.min(86, Math.max(14, tile.fracX * 100))}%`,
            top: `${Math.min(82, Math.max(18, tile.fracY * 100))}%`,
          },
        ]}
      >
        <View style={s.pinCircle}>
          <Ionicons name="location" size={18} color="#FFFFFF" />
        </View>
      </View>

      <View style={s.overlayBottom}>
        <View style={{ flex: 1 }}>
          <Text style={s.labelTxt} numberOfLines={1}>{label}</Text>
          <Text style={s.coordTxt}>
            {lat.toFixed(4)}, {lng.toFixed(4)}
            {distanceKm != null ? ` • ${distanceKm.toFixed(1)} km` : ''}
            {etaMinutes != null ? ` • ${etaMinutes} mins` : ''}
          </Text>
        </View>
        <TouchableOpacity
          style={s.openBtn}
          onPress={() => Linking.openURL(`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}`)}
        >
          <Ionicons name="open-outline" size={14} color={COLORS.primaryDark} />
          <Text style={s.openTxt}>Map</Text>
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
  img: { width: '100%', height: '100%' },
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

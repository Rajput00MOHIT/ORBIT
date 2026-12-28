import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BRAND_CONFIG } from '../config/brand';
import { COLORS, RADIUS } from '../theme';
import { StoreMatch } from '../types';

export function HeaderBar({
  store,
  locationLabel,
  unreadNotifications,
  minsLabel = 'mins',
  searchPlaceholder = 'Search milk, atta, apples, chips, electronics...',
  onOpenLocation,
  onOpenNotifications,
  onOpenAccount,
  onOpenSearch,
}: {
  store: StoreMatch | null;
  locationLabel: string;
  unreadNotifications: number;
  minsLabel?: string;
  searchPlaceholder?: string;
  onOpenLocation: () => void;
  onOpenNotifications: () => void;
  onOpenAccount: () => void;
  onOpenSearch: () => void;
}) {
  const etaText = store ? `${store.slaMinutes} ${minsLabel}` : 'Checking area...';
  const distText = store?.distanceKm != null ? ` • ${store.distanceKm.toFixed(1)} km` : '';

  return (
    <View style={s.header}>
      <View style={s.topRow}>
        <TouchableOpacity style={s.locBlock} onPress={onOpenLocation} activeOpacity={0.8}>
          <View style={s.etaRow}>
            <View style={s.storeDot} />
            <Text style={s.etaText}>{etaText}</Text>
            <View style={s.brandBadge}>
              <Text style={s.brandBadgeText}>{store ? `${BRAND_CONFIG.appName} • ${store.code}` : BRAND_CONFIG.appName}</Text>
            </View>
          </View>
          <View style={s.addrRow}>
            <Text style={s.addrText} numberOfLines={1}>
              {locationLabel}
              {distText}
            </Text>
            <Ionicons name="chevron-down" size={14} color={COLORS.textSecondary} />
          </View>
        </TouchableOpacity>

        <View style={s.actions}>
          <TouchableOpacity style={s.iconBtn} onPress={onOpenNotifications}>
            <Ionicons name="notifications-outline" size={20} color={COLORS.text} />
            {unreadNotifications > 0 ? (
              <View style={s.badge}>
                <Text style={s.badgeTxt}>{unreadNotifications > 9 ? '9+' : unreadNotifications}</Text>
              </View>
            ) : null}
          </TouchableOpacity>

          <TouchableOpacity style={s.iconBtn} onPress={onOpenAccount}>
            <Ionicons name="person-circle-outline" size={22} color={COLORS.text} />
          </TouchableOpacity>
        </View>
      </View>

      <TouchableOpacity style={s.searchBar} onPress={onOpenSearch} activeOpacity={0.85}>
        <Ionicons name="search" size={17} color={COLORS.textSecondary} />
        <Text style={s.searchPlaceholder}>{searchPlaceholder}</Text>
        <Ionicons name="mic-outline" size={17} color={COLORS.primary} />
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  header: {
    backgroundColor: COLORS.surface,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  locBlock: { flex: 1, marginRight: 10 },
  storeDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: COLORS.success },
  etaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  etaText: { fontSize: 18, fontWeight: '900', color: COLORS.text, letterSpacing: -0.3 },
  brandBadge: {
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADIUS.sm,
    marginLeft: 2,
  },
  brandBadgeText: { fontSize: 10, fontWeight: '800', color: COLORS.primaryDark },
  addrRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  addrText: { fontSize: 12, color: COLORS.textSecondary, fontWeight: '600', flexShrink: 1 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.bg,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  badge: {
    position: 'absolute',
    top: 4,
    right: 4,
    minWidth: 15,
    height: 15,
    borderRadius: 8,
    backgroundColor: COLORS.error,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  badgeTxt: { color: '#FFFFFF', fontSize: 9, fontWeight: '800' },
  searchBar: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.bg,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  searchPlaceholder: { flex: 1, fontSize: 13, color: COLORS.textSecondary, fontWeight: '500' },
});

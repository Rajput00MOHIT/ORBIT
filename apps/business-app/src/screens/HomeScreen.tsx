import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { businessApi } from '../api';
import { colors, radius, sharedStyles } from '../theme';

interface SellerProfileResponse {
  seller: {
    id: string;
    code: string;
    legalName: string;
    displayName: string;
    status: string;
    onboardingStatus: string;
  };
  allocatedStores: Array<{ id: string; code: string; name: string; city: string; slaMinutes: number }>;
  categories: Array<{ id: string; name: string }>;
}

interface SalesResponse {
  summary: {
    totalUnits: number;
    grossGmvInr: number;
    commissionInr: number;
  };
  lines: Array<{ id: string; orderNumber: string }>;
}

export function HomeScreen({
  token,
  onNavigate,
}: {
  token: string;
  onNavigate: (tab: 'products' | 'stock' | 'orders' | 'more') => void;
}) {
  const [profile, setProfile] = useState<SellerProfileResponse['seller'] | null>(null);
  const [sales, setSales] = useState<SalesResponse | null>(null);
  const [expiryCount, setExpiryCount] = useState<number | null>(null);
  const [orderCount, setOrderCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    setError(null);
    try {
      const [prof, sl, exp, ord] = await Promise.all([
        businessApi<SellerProfileResponse>('/api/v1/seller/profile', { token }),
        businessApi<SalesResponse>('/api/v1/seller/sales', { token }),
        businessApi<unknown[]>('/api/v1/seller/inventory/expiry', { token }),
        businessApi<SalesResponse>('/api/v1/seller/orders', { token }),
      ]);
      // P02: Consume nested seller object verbatim — never fabricate 'active' or fallback merchant identity
      setProfile(prof.seller);
      setSales(sl);
      setExpiryCount(Array.isArray(exp) ? exp.length : 0);
      const uniqueOrders = new Set((ord.lines ?? []).map((l) => l.orderNumber));
      setOrderCount(uniqueOrders.size);
    } catch (e) {
      // BC04: Surface unavailable state instead of silently rendering ₹0
      setError(e instanceof Error ? e.message : 'Unable to load merchant overview.');
      setSales(null);
      setExpiryCount(null);
      setOrderCount(null);
    } finally {
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <ScrollView
      style={sharedStyles.root}
      contentContainerStyle={sharedStyles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load()} tintColor={colors.primary} />}
    >
      <View style={s.hero}>
        <Text style={s.heroLabel}>{profile?.code ?? 'UNAVAILABLE'}</Text>
        <Text style={s.heroTitle}>{profile?.displayName ?? profile?.legalName ?? 'Profile unavailable'}</Text>
        <Text style={s.heroSub}>Status: {profile?.status ?? 'unavailable'}</Text>
      </View>

      {error ? (
        <View style={sharedStyles.errorBox}>
          <Text style={sharedStyles.errorText}>{error}</Text>
        </View>
      ) : null}

      <View style={s.grid}>
        <TouchableOpacity style={s.kpiCard} onPress={() => onNavigate('orders')}>
          <Ionicons name="receipt-outline" size={20} color={colors.primary} />
          <Text style={s.kpiVal}>{orderCount === null ? '—' : orderCount}</Text>
          <Text style={sharedStyles.muted}>Seller Orders</Text>
        </TouchableOpacity>

        <TouchableOpacity style={s.kpiCard} onPress={() => onNavigate('stock')}>
          <Ionicons name="alert-circle-outline" size={20} color={(expiryCount ?? 0) > 0 ? colors.danger : colors.success} />
          <Text style={s.kpiVal}>{expiryCount === null ? '—' : expiryCount}</Text>
          <Text style={sharedStyles.muted}>Expiry Alerts</Text>
        </TouchableOpacity>

        <TouchableOpacity style={s.kpiCard} onPress={() => onNavigate('more')}>
          <Ionicons name="cash-outline" size={20} color={colors.success} />
          <Text style={s.kpiVal}>
            {sales ? `₹${Number(sales.summary.grossGmvInr).toFixed(0)}` : '—'}
          </Text>
          <Text style={sharedStyles.muted}>Booked GMV</Text>
        </TouchableOpacity>

        <TouchableOpacity style={s.kpiCard} onPress={() => onNavigate('more')}>
          <Ionicons name="wallet-outline" size={20} color={colors.primaryDark} />
          <Text style={s.kpiVal}>
            {sales ? `₹${Math.max(0, sales.summary.grossGmvInr - sales.summary.commissionInr).toFixed(0)}` : '—'}
          </Text>
          <Text style={sharedStyles.muted}>Est. Net (ex. comm.)</Text>
        </TouchableOpacity>
      </View>

      <View style={sharedStyles.card}>
        <Text style={sharedStyles.sectionTitle}>Quick Actions</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TouchableOpacity style={[sharedStyles.btnPrimary, { flex: 1 }]} onPress={() => onNavigate('products')}>
            <Ionicons name="add-circle-outline" size={18} color="#FFFFFF" />
            <Text style={sharedStyles.btnPrimaryText}>Products</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[sharedStyles.btnSecondary, { flex: 1 }]} onPress={() => onNavigate('stock')}>
            <Ionicons name="cube-outline" size={18} color={colors.textSecondary} />
            <Text style={sharedStyles.btnSecondaryText}>Stock & ASNs</Text>
          </TouchableOpacity>
        </View>
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  hero: {
    backgroundColor: colors.text,
    borderRadius: radius.lg,
    padding: 16,
    marginBottom: 12,
  },
  heroLabel: { color: colors.primary, fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  heroTitle: { color: '#FFFFFF', fontSize: 20, fontWeight: '800', marginTop: 4 },
  heroSub: { color: '#D1D5DB', fontSize: 12, marginTop: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 12 },
  kpiCard: {
    width: '48%',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    gap: 4,
  },
  kpiVal: { fontSize: 22, fontWeight: '800', color: colors.text },
});

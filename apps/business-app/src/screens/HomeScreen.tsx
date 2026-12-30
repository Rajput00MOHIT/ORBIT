import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { businessApi } from '../api';
import { colors, radius, sharedStyles } from '../theme';

interface ProfileData {
  displayName?: string;
  legalName?: string;
  code?: string;
  status?: string;
}

interface SalesData {
  totalOrders?: number;
  grossRevenueInr?: number;
  netPayableInr?: number;
}

export function HomeScreen({
  token,
  onNavigate,
}: {
  token: string;
  onNavigate: (tab: 'products' | 'stock' | 'orders' | 'more') => void;
}) {
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [sales, setSales] = useState<SalesData | null>(null);
  const [expiryCount, setExpiryCount] = useState(0);
  const [ordersCount, setOrdersCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    setError(null);
    try {
      const [prof, sl, exp, ord] = await Promise.all([
        businessApi<ProfileData>('/api/v1/seller/profile', { token }).catch(() => null),
        businessApi<SalesData>('/api/v1/seller/sales', { token }).catch(() => null),
        businessApi<unknown[]>('/api/v1/seller/inventory/expiry', { token }).catch(() => []),
        businessApi<unknown[]>('/api/v1/seller/orders', { token }).catch(() => []),
      ]);
      setProfile(prof);
      setSales(sl);
      setExpiryCount(Array.isArray(exp) ? exp.length : 0);
      setOrdersCount(Array.isArray(ord) ? ord.length : 0);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load merchant overview.');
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
        <Text style={s.heroLabel}>{profile?.code ?? 'MERCHANT'}</Text>
        <Text style={s.heroTitle}>{profile?.displayName ?? profile?.legalName ?? 'ORBIT Merchant'}</Text>
        <Text style={s.heroSub}>Status: {profile?.status ?? 'active'}</Text>
      </View>

      {error ? (
        <View style={sharedStyles.errorBox}>
          <Text style={sharedStyles.errorText}>{error}</Text>
        </View>
      ) : null}

      <View style={s.grid}>
        <TouchableOpacity style={s.kpiCard} onPress={() => onNavigate('orders')}>
          <Ionicons name="receipt-outline" size={20} color={colors.primary} />
          <Text style={s.kpiVal}>{ordersCount}</Text>
          <Text style={sharedStyles.muted}>Seller Orders</Text>
        </TouchableOpacity>

        <TouchableOpacity style={s.kpiCard} onPress={() => onNavigate('stock')}>
          <Ionicons name="alert-circle-outline" size={20} color={expiryCount > 0 ? colors.danger : colors.success} />
          <Text style={s.kpiVal}>{expiryCount}</Text>
          <Text style={sharedStyles.muted}>Expiry Alerts</Text>
        </TouchableOpacity>

        <TouchableOpacity style={s.kpiCard} onPress={() => onNavigate('more')}>
          <Ionicons name="cash-outline" size={20} color={colors.success} />
          <Text style={s.kpiVal}>₹{Number(sales?.grossRevenueInr ?? 0).toFixed(0)}</Text>
          <Text style={sharedStyles.muted}>Gross Sales</Text>
        </TouchableOpacity>

        <TouchableOpacity style={s.kpiCard} onPress={() => onNavigate('more')}>
          <Ionicons name="wallet-outline" size={20} color={colors.primaryDark} />
          <Text style={s.kpiVal}>₹{Number(sales?.netPayableInr ?? 0).toFixed(0)}</Text>
          <Text style={sharedStyles.muted}>Net Payable</Text>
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

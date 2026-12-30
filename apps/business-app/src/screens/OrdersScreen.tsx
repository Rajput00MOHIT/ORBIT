import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { businessApi } from '../api';
import { colors, sharedStyles } from '../theme';

interface SellerOrderRow {
  id: string;
  orderNumber?: string;
  status?: string;
  paymentMode?: string;
  totalInr?: number | string;
  placedAt?: string;
}

export function OrdersScreen({ token }: { token: string }) {
  const [orders, setOrders] = useState<SellerOrderRow[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setRefreshing(true);
    setError(null);
    try {
      const data = await businessApi<SellerOrderRow[]>('/api/v1/seller/orders', { token });
      setOrders(Array.isArray(data) ? data : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load orders.');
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
      {error ? (
        <View style={sharedStyles.errorBox}>
          <Text style={sharedStyles.errorText}>{error}</Text>
        </View>
      ) : null}

      {orders.length === 0 ? (
        <View style={sharedStyles.card}>
          <Text style={sharedStyles.muted}>No orders found for this merchant.</Text>
        </View>
      ) : (
        orders.map((o) => (
          <View key={o.id} style={sharedStyles.card}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={sharedStyles.cardTitle}>{o.orderNumber ?? o.id.slice(0, 8)}</Text>
              <View style={sharedStyles.badge}>
                <Text style={sharedStyles.badgeText}>{o.status ?? 'new'}</Text>
              </View>
            </View>
            <Text style={sharedStyles.muted}>
              {(o.paymentMode ?? 'cod').toUpperCase()} • ₹{Number(o.totalInr ?? 0).toFixed(2)}
            </Text>
          </View>
        ))
      )}
    </ScrollView>
  );
}

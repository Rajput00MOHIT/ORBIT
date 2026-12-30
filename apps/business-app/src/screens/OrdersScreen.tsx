import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { businessApi } from '../api';
import { colors, sharedStyles } from '../theme';

interface SellerOrderLine {
  id: string;
  orderNumber: string;
  orderStatus: string;
  storeCode: string;
  skuCode: string;
  productName: string;
  qtyOrdered: number;
  unitPriceInr: number;
  commissionAmountInr: number;
  placedAt: string;
}

interface SellerOrdersResponse {
  summary: { totalUnits: number; grossGmvInr: number; commissionInr: number };
  lines: SellerOrderLine[];
}

interface GroupedOrder {
  orderNumber: string;
  orderStatus: string;
  storeCode: string;
  placedAt: string;
  lines: SellerOrderLine[];
  sellerTotalInr: number;
}

export function OrdersScreen({ token }: { token: string }) {
  const [groups, setGroups] = useState<GroupedOrder[]>([]);
  const [summary, setSummary] = useState<SellerOrdersResponse['summary'] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setRefreshing(true);
    setError(null);
    try {
      // BC03: Parse real { summary, lines } contract and group lines by orderNumber
      const data = await businessApi<SellerOrdersResponse>('/api/v1/seller/orders', { token });
      setSummary(data.summary);
      const map = new Map<string, GroupedOrder>();
      for (const ln of data.lines ?? []) {
        const existing = map.get(ln.orderNumber);
        const lineAmt = Number(ln.unitPriceInr) * Number(ln.qtyOrdered);
        if (existing) {
          existing.lines.push(ln);
          existing.sellerTotalInr = Math.round((existing.sellerTotalInr + lineAmt) * 100) / 100;
        } else {
          map.set(ln.orderNumber, {
            orderNumber: ln.orderNumber,
            orderStatus: ln.orderStatus,
            storeCode: ln.storeCode,
            placedAt: ln.placedAt,
            lines: [ln],
            sellerTotalInr: Math.round(lineAmt * 100) / 100,
          });
        }
      }
      setGroups(Array.from(map.values()));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load orders.');
      setGroups([]);
      setSummary(null);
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
      {summary ? (
        <View style={sharedStyles.card}>
          <Text style={sharedStyles.muted}>
            {groups.length} order(s) • {summary.totalUnits} unit(s) • Booked GMV ₹{Number(summary.grossGmvInr).toFixed(2)}
          </Text>
        </View>
      ) : null}

      {error ? (
        <View style={sharedStyles.errorBox}>
          <Text style={sharedStyles.errorText}>{error}</Text>
        </View>
      ) : null}

      {!error && groups.length === 0 ? (
        <View style={sharedStyles.card}>
          <Text style={sharedStyles.muted}>No orders found for this merchant.</Text>
        </View>
      ) : (
        groups.map((o) => (
          <View key={o.orderNumber} style={sharedStyles.card}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={sharedStyles.cardTitle}>{o.orderNumber}</Text>
              <View style={sharedStyles.badge}>
                <Text style={sharedStyles.badgeText}>{o.orderStatus}</Text>
              </View>
            </View>
            <Text style={[sharedStyles.muted, { marginTop: 2 }]}>
              {o.storeCode} • Seller Total: ₹{o.sellerTotalInr.toFixed(2)} • {o.lines.length} line(s)
            </Text>
            {o.lines.map((ln) => (
              <Text key={ln.id} style={[sharedStyles.muted, { marginTop: 3 }]}>
                • {ln.productName} ({ln.skuCode}) × {ln.qtyOrdered} — ₹{(ln.unitPriceInr * ln.qtyOrdered).toFixed(2)}
              </Text>
            ))}
          </View>
        ))
      )}
    </ScrollView>
  );
}

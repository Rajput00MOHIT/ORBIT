import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { businessApi } from '../api';
import { colors, sharedStyles } from '../theme';

interface InvRow {
  productId?: string;
  skuCode?: string;
  productName?: string;
  warehouseCode?: string;
  availableQty?: number;
  reservedQty?: number;
}

interface ExpiryRow {
  skuCode?: string;
  productName?: string;
  batchNumber?: string;
  expiryDate?: string;
  onHandQty?: number;
}

interface AsnRow {
  id: string;
  asnNumber?: string;
  status?: string;
  expectedDate?: string;
}

export function StockScreen({ token }: { token: string }) {
  const [tab, setTab] = useState<'stock' | 'expiry' | 'asn'>('stock');
  const [stock, setStock] = useState<InvRow[]>([]);
  const [expiry, setExpiry] = useState<ExpiryRow[]>([]);
  const [asns, setAsns] = useState<AsnRow[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setRefreshing(true);
    setError(null);
    try {
      const [sRes, eRes, aRes] = await Promise.all([
        businessApi<InvRow[]>('/api/v1/seller/inventory', { token }).catch(() => []),
        businessApi<ExpiryRow[]>('/api/v1/seller/inventory/expiry', { token }).catch(() => []),
        businessApi<AsnRow[]>('/api/v1/seller/asns', { token }).catch(() => []),
      ]);
      setStock(Array.isArray(sRes) ? sRes : []);
      setExpiry(Array.isArray(eRes) ? eRes : []);
      setAsns(Array.isArray(aRes) ? aRes : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load inventory.');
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
      <View style={{ flexDirection: 'row', gap: 6, marginBottom: 12 }}>
        {([
          ['stock', `Stock (${stock.length})`],
          ['expiry', `Expiry (${expiry.length})`],
          ['asn', `ASNs (${asns.length})`],
        ] as const).map(([key, label]) => (
          <TouchableOpacity
            key={key}
            style={[tab === key ? sharedStyles.btnPrimary : sharedStyles.btnSecondary, { flex: 1, minHeight: 40, paddingVertical: 8 }]}
            onPress={() => setTab(key)}
          >
            <Text style={tab === key ? sharedStyles.btnPrimaryText : sharedStyles.btnSecondaryText}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {error ? (
        <View style={sharedStyles.errorBox}>
          <Text style={sharedStyles.errorText}>{error}</Text>
        </View>
      ) : null}

      {tab === 'stock' &&
        (stock.length === 0 ? (
          <View style={sharedStyles.card}><Text style={sharedStyles.muted}>No stock balances yet.</Text></View>
        ) : (
          stock.map((row, idx) => (
            <View key={`${row.skuCode ?? idx}-${idx}`} style={sharedStyles.card}>
              <Text style={sharedStyles.cardTitle}>{row.productName ?? row.skuCode ?? 'SKU'}</Text>
              <Text style={sharedStyles.muted}>
                {row.skuCode ?? '-'} • {row.warehouseCode ?? 'Store'}
              </Text>
              <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text, marginTop: 4 }}>
                Available: {row.availableQty ?? 0} • Reserved: {row.reservedQty ?? 0}
              </Text>
            </View>
          ))
        ))}

      {tab === 'expiry' &&
        (expiry.length === 0 ? (
          <View style={sharedStyles.card}><Text style={sharedStyles.muted}>No near-expiry lots flagged.</Text></View>
        ) : (
          expiry.map((row, idx) => (
            <View key={`${row.batchNumber ?? idx}-${idx}`} style={sharedStyles.card}>
              <Text style={sharedStyles.cardTitle}>{row.productName ?? row.skuCode ?? 'Lot'}</Text>
              <Text style={sharedStyles.muted}>Batch: {row.batchNumber ?? '-'} • Exp: {row.expiryDate ?? '-'}</Text>
              <Text style={{ fontSize: 13, fontWeight: '700', color: colors.danger, marginTop: 4 }}>
                Qty On Hand: {row.onHandQty ?? 0}
              </Text>
            </View>
          ))
        ))}

      {tab === 'asn' &&
        (asns.length === 0 ? (
          <View style={sharedStyles.card}><Text style={sharedStyles.muted}>No ASNs scheduled.</Text></View>
        ) : (
          asns.map((a) => (
            <View key={a.id} style={sharedStyles.card}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={sharedStyles.cardTitle}>{a.asnNumber ?? a.id.slice(0, 8)}</Text>
                <View style={sharedStyles.badge}><Text style={sharedStyles.badgeText}>{a.status ?? 'scheduled'}</Text></View>
              </View>
              <Text style={sharedStyles.muted}>Expected: {a.expectedDate ?? '-'}</Text>
            </View>
          ))
        ))}
    </ScrollView>
  );
}

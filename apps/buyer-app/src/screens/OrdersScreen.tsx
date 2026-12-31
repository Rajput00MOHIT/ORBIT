import React, { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { EmptyState } from '../components/EmptyState';
import { COLORS, RADIUS, styles } from '../theme';
import { BuyerOrderSummary } from '../types';

type FilterTab = 'all' | 'active' | 'delivered' | 'cancelled';

export function OrdersScreen({
  orders,
  isAuthenticated,
  refreshing,
  onRefresh,
  onOpenOrder,
  onReorder,
  onRequireLogin,
  onBrowseHome,
}: {
  orders: BuyerOrderSummary[];
  isAuthenticated: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  onOpenOrder: (orderId: string) => void;
  onReorder: (orderId: string) => void;
  onRequireLogin: () => void;
  onBrowseHome: () => void;
}) {
  const [tab, setTab] = useState<FilterTab>('all');

  const filtered = useMemo(() => {
    if (tab === 'all') return orders;
    if (tab === 'delivered') return orders.filter((o) => o.status === 'delivered');
    if (tab === 'cancelled') return orders.filter((o) => o.status.includes('cancel'));
    return orders.filter((o) => o.status !== 'delivered' && !o.status.includes('cancel'));
  }, [orders, tab]);

  if (!isAuthenticated) {
    return (
      <View style={[styles.root, { justifyContent: 'center' }]}>
        <EmptyState
          icon="receipt-outline"
          title="Sign in to view your orders"
          subtitle="Track live deliveries, view order summaries, and reorder your favorites in one tap."
          actionLabel="Login with Mobile OTP"
          onAction={onRequireLogin}
        />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      {/* Sub-tabs */}
      <View style={s.tabStrip}>
        {(
          [
            ['all', 'All'],
            ['active', 'Active'],
            ['delivered', 'Delivered'],
            ['cancelled', 'Cancelled'],
          ] as const
        ).map(([k, label]) => (
          <TouchableOpacity
            key={k}
            style={[s.chip, tab === k && s.chipActive]}
            onPress={() => setTab(k)}
          >
            <Text style={[s.chipTxt, tab === k && s.chipTxtActive]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 14, paddingBottom: 110 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.primary} />}
      >
        {filtered.length === 0 ? (
          <EmptyState
            icon="bag-handle-outline"
            title={tab === 'all' ? 'No orders yet' : `No ${tab} orders`}
            subtitle="Explore 110+ groceries & essentials from your nearby dark store."
            actionLabel="Start Shopping"
            onAction={onBrowseHome}
          />
        ) : (
          filtered.map((o) => {
            const isActive = o.status !== 'delivered' && !o.status.includes('cancel');
            const isCancelled = o.status.includes('cancel');
            return (
              <TouchableOpacity
                key={o.id}
                style={styles.card}
                activeOpacity={0.85}
                onPress={() => onOpenOrder(o.id)}
              >
                <View style={s.topRow}>
                  <View>
                    <Text style={s.orderNum}>Order #{o.orderNumber}</Text>
                    <Text style={styles.muted}>
                      {new Date(o.placedAt).toLocaleString()} • {o.itemCount} items
                    </Text>
                  </View>
                  <View
                    style={[
                      s.statusPill,
                      {
                        backgroundColor: isCancelled
                          ? COLORS.dangerLight
                          : isActive
                            ? COLORS.primaryLight
                            : COLORS.successLight,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        s.statusTxt,
                        {
                          color: isCancelled
                            ? COLORS.error
                            : isActive
                              ? COLORS.primaryDark
                              : COLORS.success,
                        },
                      ]}
                    >
                      {o.status.replace(/_/g, ' ').toUpperCase()}
                    </Text>
                  </View>
                </View>

                <View style={s.midRow}>
                  <Text style={s.total}>₹{o.grandTotalInr}</Text>
                  <Text style={styles.muted}>
                    {o.paymentMode} • {isActive ? `ETA ${o.slaTargetMinutes} mins` : o.paymentStatus.toUpperCase()}
                  </Text>
                </View>

                <View style={s.btnRow}>
                  <TouchableOpacity
                    style={[styles.secondaryBtn, { flex: 1 }]}
                    onPress={() => onOpenOrder(o.id)}
                  >
                    <Text style={styles.secondaryBtnText}>
                      {isActive ? 'Track Live Order' : 'View Details'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.primaryBtn, { flex: 1, flexDirection: 'row', gap: 5 }]}
                    onPress={() => onReorder(o.id)}
                  >
                    <Ionicons name="refresh" size={14} color="#FFFFFF" />
                    <Text style={styles.primaryBtnText}>Reorder</Text>
                  </TouchableOpacity>
                </View>
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  tabStrip: {
    flexDirection: 'row',
    backgroundColor: COLORS.surface,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipTxt: { fontSize: 12, fontWeight: '700', color: COLORS.textSecondary },
  chipTxtActive: { color: '#FFFFFF' },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  orderNum: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  statusPill: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: RADIUS.sm },
  statusTxt: { fontSize: 10, fontWeight: '800' },
  midRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 },
  total: { fontSize: 16, fontWeight: '900', color: COLORS.text },
  btnRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
});

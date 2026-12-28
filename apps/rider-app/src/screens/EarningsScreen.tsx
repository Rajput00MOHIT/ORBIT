import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, sharedStyles } from '../theme';
import type { RiderEarnings } from '../types';

interface EarningsScreenProps {
  earnings: RiderEarnings | null;
  refreshing: boolean;
  onRefresh: () => void;
}

export function EarningsScreen({ earnings, refreshing, onRefresh }: EarningsScreenProps) {
  const cod = earnings?.codToDepositInr ?? 0;
  const limit = Math.max(1, earnings?.codLimitInr ?? 5000);
  const pct = Math.min(100, Math.round((cod / limit) * 100));
  const nearCap = pct >= 80;

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
    >
      <Text style={sharedStyles.sectionTitle}>Today's Shift Summary</Text>

      <View style={styles.kpiRow}>
        <View style={[sharedStyles.card, styles.kpiCard]}>
          <Ionicons name="checkmark-done-outline" size={22} color={colors.success} />
          <Text style={styles.kpiValue}>{earnings?.deliveriesToday ?? 0}</Text>
          <Text style={sharedStyles.muted}>Deliveries</Text>
        </View>
        <View style={[sharedStyles.card, styles.kpiCard]}>
          <Ionicons name="wallet-outline" size={22} color={colors.primary} />
          <Text style={styles.kpiValue}>₹{earnings?.todayTotalPayoutInr ?? earnings?.tipsTodayInr ?? 0}</Text>
          <Text style={sharedStyles.muted}>Today Payout</Text>
        </View>
      </View>

      <View style={sharedStyles.card}>
        <View style={styles.rowBetween}>
          <Text style={sharedStyles.cardTitle}>7-Day Earnings Summary</Text>
          <Text style={{ fontSize: 16, fontWeight: '800', color: colors.success }}>
            ₹{earnings?.weekTotalPayoutInr ?? 0}
          </Text>
        </View>
        <Text style={[sharedStyles.muted, { marginTop: 4 }]}>
          {earnings?.deliveriesWeek ?? 0} deliveries • Base ₹{earnings?.basePayPerOrderInr ?? 25}/order + tips (₹{earnings?.tipsTodayInr ?? 0} today)
        </Text>
      </View>

      {(earnings?.recentOrders ?? []).length > 0 && (
        <View style={sharedStyles.card}>
          <Text style={[sharedStyles.cardTitle, { marginBottom: 8 }]}>Recent Order Payouts</Text>
          {(earnings?.recentOrders ?? []).map((o) => (
            <View key={o.orderId} style={styles.payoutRow}>
              <View style={{ flex: 1 }}>
                <Text style={sharedStyles.cardTitle}>{o.orderNumber}</Text>
                <Text style={sharedStyles.muted}>
                  Base ₹{o.basePayInr}{o.tipInr > 0 ? ` + Tip ₹${o.tipInr}` : ''}
                  {o.codCollectedInr > 0 ? ` • COD ₹${o.codCollectedInr}` : ''}
                </Text>
              </View>
              <Text style={{ fontSize: 14, fontWeight: '800', color: colors.success }}>+₹{o.totalPayoutInr}</Text>
            </View>
          ))}
        </View>
      )}

      <View style={sharedStyles.card}>
        <View style={styles.rowBetween}>
          <Text style={sharedStyles.cardTitle}>Cash-on-Delivery (COD) Hand-In</Text>
          <View style={[sharedStyles.badge, nearCap && styles.warnBadge]}>
            <Text style={[sharedStyles.badgeText, nearCap && { color: colors.danger }]}>
              {pct}% of cap
            </Text>
          </View>
        </View>
        <Text style={styles.codAmount}>
          ₹{cod.toFixed(0)} <Text style={styles.codLimit}>/ ₹{limit.toFixed(0)} limit</Text>
        </Text>
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: nearCap ? colors.danger : colors.primary }]} />
        </View>
        <Text style={[sharedStyles.muted, { marginTop: 8 }]}>
          {nearCap
            ? 'Deposit collected cash at your dark store counter to avoid dispatch blocks.'
            : 'Deposit collected COD cash at shift end with your Store Manager.'}
        </Text>
      </View>

      <View style={sharedStyles.card}>
        <Text style={sharedStyles.cardTitle}>Shift Status</Text>
        <Text style={[sharedStyles.muted, { marginTop: 4 }]}>
          Current status: <Text style={{ fontWeight: '700', color: colors.text }}>{(earnings?.shiftStatus ?? 'off_shift').toUpperCase()}</Text>
        </Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 14, paddingBottom: 28 },
  kpiRow: { flexDirection: 'row', gap: 10 },
  kpiCard: { flex: 1, alignItems: 'center', gap: 4, paddingVertical: 18 },
  kpiValue: { fontSize: 26, fontWeight: '800', color: colors.text },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  codAmount: { fontSize: 22, fontWeight: '800', color: colors.text, marginTop: 10 },
  codLimit: { fontSize: 13, fontWeight: '600', color: colors.textMuted },
  progressTrack: {
    height: 10,
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.full,
    overflow: 'hidden',
    marginTop: 10,
  },
  progressFill: { height: '100%', borderRadius: radius.full },
  warnBadge: { backgroundColor: colors.dangerSoft, borderColor: colors.dangerBorder },
  payoutRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
});

import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { riderApi } from '../api';
import { ProofPhotoModal } from '../components/ProofPhotoModal';
import {
  clearPendingJobAction,
  markPendingJobNeedsReview,
  recordPendingJobAction,
} from '../services/pendingActions';
import { colors, radius, sharedStyles } from '../theme';
import type { DeliveryOrder } from '../types';

interface DeliveriesScreenProps {
  token: string;
  deliveries: DeliveryOrder[];
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  onRefresh: () => void;
}

const FAIL_REASONS: Array<{ code: string; label: string }> = [
  { code: 'buyer_unreachable', label: 'Buyer unreachable / phone off' },
  { code: 'wrong_address', label: 'Address incomplete or incorrect' },
  { code: 'customer_refused', label: 'Customer refused delivery' },
  { code: 'damaged_in_transit', label: 'Item damaged in transit' },
];

export function DeliveriesScreen({
  token,
  deliveries,
  loading,
  refreshing,
  error,
  onRefresh,
}: DeliveriesScreenProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [otpMap, setOtpMap] = useState<Record<string, string>>({});
  const [codMap, setCodMap] = useState<Record<string, string>>({});
  const [proofMap, setProofMap] = useState<Record<string, string>>({});
  const [proofOrder, setProofOrder] = useState<DeliveryOrder | null>(null);
  const [failOrder, setFailOrder] = useState<DeliveryOrder | null>(null);

  const openMap = (d: DeliveryOrder) => {
    if (d.lat === null || d.lng === null) return;
    const label = encodeURIComponent(d.orderNumber);
    const url =
      Platform.OS === 'ios'
        ? `http://maps.apple.com/?daddr=${d.lat},${d.lng}&q=${label}`
        : `geo:${d.lat},${d.lng}?q=${d.lat},${d.lng}(${label})`;
    void Linking.openURL(url).catch(() => {
      void Linking.openURL(`https://www.openstreetmap.org/?mlat=${d.lat}&mlon=${d.lng}#map=17/${d.lat}/${d.lng}`);
    });
  };

  const handlePickupScan = async (d: DeliveryOrder) => {
    const riderScope = token.slice(-12) || 'rider';
    setBusyId(`pickup-${d.id}`);
    setLocalError(null);
    const op = await recordPendingJobAction({ riderId: riderScope, orderId: d.id, action: 'pickup' });
    try {
      const nextBag = d.bagsScanned + 1;
      const res = await riderApi<{ bagsScanned: number; bagCount: number; status: string }>(
        `/api/v1/rider/deliveries/${d.id}/pickup-scan`,
        {
          method: 'POST',
          token,
          body: { bagNumber: nextBag },
        },
      );
      await clearPendingJobAction(riderScope, op.operationId);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert(
        res.status === 'out_for_delivery' ? 'All Bags Handed Over' : 'Bag Scanned',
        `${res.bagsScanned} of ${res.bagCount} bag(s) scanned.`,
      );
      onRefresh();
    } catch (e) {
      await markPendingJobNeedsReview(riderScope, op.operationId);
      setLocalError(e instanceof Error ? e.message : 'Bag scan failed.');
    } finally {
      setBusyId(null);
    }
  };

  const submitDelivery = async (d: DeliveryOrder, codCollected: number) => {
    const riderScope = token.slice(-12) || 'rider';
    const otp = (otpMap[d.id] ?? '').trim();
    const proofFileId = proofMap[d.id];
    setBusyId(`deliver-${d.id}`);
    setLocalError(null);
    const op = await recordPendingJobAction({ riderId: riderScope, orderId: d.id, action: 'deliver' });
    try {
      const res = await riderApi<{ shortfallInr?: number; alreadyDelivered?: boolean }>(
        `/api/v1/rider/deliveries/${d.id}/deliver`,
        {
          method: 'POST',
          token,
          body: {
            ...(otp.length >= 4 ? { otp } : {}),
            ...(proofFileId ? { proofFileId } : {}),
            codCollectedInr: codCollected,
          },
        },
      );
      await clearPendingJobAction(riderScope, op.operationId);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (res.shortfallInr && res.shortfallInr > 0) {
        Alert.alert(
          'Delivered — COD Shortfall Recorded',
          `Order ${d.orderNumber} marked delivered with ₹${res.shortfallInr} pending for cashier review.`,
        );
      } else {
        Alert.alert('Delivered!', `Order ${d.orderNumber} confirmed by server.`);
      }
      onRefresh();
    } catch (e) {
      await markPendingJobNeedsReview(riderScope, op.operationId);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      const msg = e instanceof Error ? e.message : 'Could not complete delivery.';
      // R3: Explicitly tell rider to refresh status on uncertain network failure before retrying
      setLocalError(`${msg} (Pull to refresh to confirm server status before retrying.)`);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeliver = async (d: DeliveryOrder) => {
    const otp = (otpMap[d.id] ?? '').trim();
    const proofFileId = proofMap[d.id];
    if (otp.length < 4 && !proofFileId) {
      setLocalError('Enter the 4-digit buyer delivery OTP or capture a doorstep proof photo.');
      return;
    }
    const rawCod = (codMap[d.id] ?? '').trim();
    if (d.paymentMode === 'cod' && rawCod.length === 0) {
      setLocalError(`Confirm exact cash collected (due ₹${d.codAmountInr}) before completing delivery.`);
      return;
    }
    const codCollected = d.paymentMode === 'cod' ? Number(rawCod) : 0;
    if (d.paymentMode === 'cod' && (Number.isNaN(codCollected) || codCollected < 0 || codCollected > d.codAmountInr)) {
      setLocalError(`Enter a valid cash amount between ₹0 and ₹${d.codAmountInr}.`);
      return;
    }
    if (d.paymentMode === 'cod' && codCollected < d.codAmountInr) {
      const shortfall = Math.round((d.codAmountInr - codCollected) * 100) / 100;
      Alert.alert(
        'Confirm COD Shortfall',
        `Expected ₹${d.codAmountInr}, entered ₹${codCollected}. Record ₹${shortfall} shortfall for supervisor review?`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Confirm & Deliver', onPress: () => void submitDelivery(d, codCollected) },
        ],
      );
      return;
    }
    await submitDelivery(d, codCollected);
  };

  const handleFail = async (d: DeliveryOrder, reason: string) => {
    setBusyId(`fail-${d.id}`);
    setLocalError(null);
    setFailOrder(null);
    try {
      await riderApi(`/api/v1/rider/deliveries/${d.id}/fail`, {
        method: 'POST',
        token,
        body: { reason },
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      onRefresh();
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : 'Could not mark delivery failed.');
    } finally {
      setBusyId(null);
    }
  };

  const displayError = localError || error;

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
    >
      <View style={styles.pollRow}>
        <View style={styles.liveDot} />
        <Text style={sharedStyles.muted}>Live dispatch feed • Auto-refresh every 5s • GPS ping 10s</Text>
      </View>

      {displayError ? (
        <View style={sharedStyles.errorBanner}>
          <Ionicons name="alert-circle" size={18} color={colors.danger} />
          <Text style={sharedStyles.errorBannerText}>{displayError}</Text>
        </View>
      ) : null}

      <Text style={sharedStyles.sectionTitle}>Assigned Deliveries ({deliveries.length})</Text>

      {loading ? (
        <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 40 }} />
      ) : deliveries.length === 0 ? (
        <View style={sharedStyles.emptyBox}>
          <Ionicons name="checkmark-done-circle-outline" size={40} color={colors.textSubtle} />
          <Text style={sharedStyles.cardTitle}>No Active Deliveries</Text>
          <Text style={sharedStyles.muted}>Check in at your dark store to receive new orders.</Text>
        </View>
      ) : (
        deliveries.map((d) => {
          const outForDel = d.status === 'out_for_delivery';
          const cod = d.paymentMode === 'cod';
          return (
            <View key={d.id} style={[sharedStyles.card, outForDel && styles.activeCard]}>
              <View style={styles.rowBetween}>
                <Text style={sharedStyles.cardTitle}>{d.orderNumber} — {d.buyerFirstName}</Text>
                <View style={[sharedStyles.badge, outForDel ? styles.outBadge : styles.readyBadge]}>
                  <Text style={[sharedStyles.badgeText, outForDel ? { color: colors.success } : { color: colors.warning }]}>
                    {outForDel ? 'OUT FOR DELIVERY' : 'PICKUP READY'}
                  </Text>
                </View>
              </View>

              <Text style={[styles.addr, { marginTop: 6 }]}>
                {d.deliveryAddressSummary || d.deliveryArea || 'Local hyperlocal delivery'}
              </Text>

              <View style={styles.metaRow}>
                <View style={sharedStyles.badge}>
                  <Text style={sharedStyles.badgeText}>Bags: {d.bagsScanned}/{Math.max(1, d.bagCount)}</Text>
                </View>
                <View style={[sharedStyles.badge, cod && styles.codBadge]}>
                  <Text style={[sharedStyles.badgeText, cod && { color: colors.primary }]}>
                    {cod ? `Collect COD ₹${d.codAmountInr}` : 'Prepaid'}
                  </Text>
                </View>
              </View>

              {d.status === 'ready_for_dispatch' && (
                <TouchableOpacity
                  style={[sharedStyles.btnPrimary, { marginTop: 12 }, busyId === `pickup-${d.id}` && sharedStyles.btnDisabled]}
                  disabled={busyId === `pickup-${d.id}`}
                  onPress={() => void handlePickupScan(d)}
                >
                  {busyId === `pickup-${d.id}` ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <Ionicons name="bag-check-outline" size={17} color="#FFFFFF" />
                      <Text style={sharedStyles.btnPrimaryText}>
                        Scan Bag {d.bagsScanned + 1} for Handover
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
              )}

              {outForDel && (
                <View style={styles.deliveryControls}>
                  <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                    {d.lat !== null && d.lng !== null && (
                      <TouchableOpacity style={[sharedStyles.btnSecondary, { flex: 1 }]} onPress={() => openMap(d)}>
                        <Ionicons name="navigate-outline" size={16} color={colors.primary} />
                        <Text style={[sharedStyles.btnSecondaryText, { color: colors.primary }]}>Navigate</Text>
                      </TouchableOpacity>
                    )}
                    {d.buyerPhone ? (
                      <TouchableOpacity
                        style={[sharedStyles.btnSecondary, { flex: 1 }]}
                        onPress={() => void Linking.openURL(`tel:${d.buyerPhone}`)}
                      >
                        <Ionicons name="call-outline" size={16} color={colors.success} />
                        <Text style={[sharedStyles.btnSecondaryText, { color: colors.success }]}>Call Buyer</Text>
                      </TouchableOpacity>
                    ) : null}
                    <TouchableOpacity
                      style={[sharedStyles.btnSecondary, { flex: 1 }]}
                      onPress={() => setProofOrder(d)}
                    >
                      <Ionicons
                        name={proofMap[d.id] ? 'checkmark-circle' : 'camera-outline'}
                        size={16}
                        color={proofMap[d.id] ? colors.success : colors.textSecondary}
                      />
                      <Text style={[sharedStyles.btnSecondaryText, proofMap[d.id] ? { color: colors.success } : undefined]}>
                        {proofMap[d.id] ? 'Photo OK' : 'Proof'}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  <Text style={styles.label}>Buyer Delivery OTP</Text>
                  <TextInput
                    style={sharedStyles.input}
                    placeholder="4-digit OTP"
                    placeholderTextColor={colors.textSubtle}
                    value={otpMap[d.id] ?? ''}
                    onChangeText={(v) => setOtpMap((m) => ({ ...m, [d.id]: v }))}
                    keyboardType="number-pad"
                    maxLength={6}
                  />

                  {cod && (
                    <>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                        <Text style={styles.label}>Cash Collected (Due ₹{d.codAmountInr})</Text>
                        <TouchableOpacity
                          onPress={() => setCodMap((m) => ({ ...m, [d.id]: String(d.codAmountInr) }))}
                        >
                          <Text style={{ fontSize: 12, fontWeight: '700', color: colors.primary }}>
                            Full ₹{d.codAmountInr} Received
                          </Text>
                        </TouchableOpacity>
                      </View>
                      <TextInput
                        style={sharedStyles.input}
                        placeholder={`Enter actual cash received (₹${d.codAmountInr})`}
                        placeholderTextColor={colors.textSubtle}
                        value={codMap[d.id] ?? ''}
                        onChangeText={(v) => setCodMap((m) => ({ ...m, [d.id]: v }))}
                        keyboardType="numeric"
                      />
                    </>
                  )}

                  <View style={styles.actionRow}>
                    <TouchableOpacity
                      style={[sharedStyles.btnPrimary, { flex: 1 }, busyId === `deliver-${d.id}` && sharedStyles.btnDisabled]}
                      disabled={busyId === `deliver-${d.id}`}
                      onPress={() => void handleDeliver(d)}
                    >
                      {busyId === `deliver-${d.id}` ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <>
                          <Ionicons name="checkmark-circle-outline" size={17} color="#FFFFFF" />
                          <Text style={sharedStyles.btnPrimaryText}>Complete Delivery</Text>
                        </>
                      )}
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={sharedStyles.btnDanger}
                      disabled={busyId === `fail-${d.id}`}
                      onPress={() => setFailOrder(d)}
                    >
                      <Ionicons name="close-circle-outline" size={17} color="#FFFFFF" />
                      <Text style={sharedStyles.btnPrimaryText}>Fail</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>
          );
        })
      )}

      <ProofPhotoModal
        visible={proofOrder !== null}
        orderNumber={proofOrder?.orderNumber ?? ''}
        onConfirm={(proofRef) => {
          if (proofOrder) {
            setProofMap((m) => ({ ...m, [proofOrder.id]: proofRef }));
          }
        }}
        onClose={() => setProofOrder(null)}
      />

      <Modal visible={failOrder !== null} transparent animationType="slide" onRequestClose={() => setFailOrder(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.rowBetween}>
              <Text style={sharedStyles.sectionTitle}>Report Delivery Issue</Text>
              <TouchableOpacity onPress={() => setFailOrder(null)}>
                <Ionicons name="close" size={22} color={colors.text} />
              </TouchableOpacity>
            </View>
            <Text style={[sharedStyles.muted, { marginBottom: 12 }]}>
              Select reason for returning {failOrder?.orderNumber} to dark store:
            </Text>
            {FAIL_REASONS.map((r) => (
              <TouchableOpacity
                key={r.code}
                style={[sharedStyles.card, styles.reasonCard]}
                onPress={() => failOrder && void handleFail(failOrder, r.code)}
              >
                <Text style={sharedStyles.cardTitle}>{r.label}</Text>
                <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 14, paddingBottom: 28 },
  pollRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.success },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  activeCard: { borderColor: colors.successBorder, borderWidth: 1.5 },
  outBadge: { backgroundColor: colors.successSoft, borderColor: colors.successBorder },
  readyBadge: { backgroundColor: colors.warningSoft, borderColor: colors.warningBorder },
  codBadge: { backgroundColor: colors.primarySoft, borderColor: colors.primaryBorder },
  addr: { fontSize: 13, color: colors.textSecondary, lineHeight: 18 },
  metaRow: { flexDirection: 'row', gap: 8, marginTop: 8, flexWrap: 'wrap' },
  deliveryControls: { marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border },
  label: { fontSize: 11, fontWeight: '600', color: colors.textMuted, marginBottom: 4 },
  actionRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 18,
    paddingBottom: 30,
  },
  reasonCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14 },
});

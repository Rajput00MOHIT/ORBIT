import React, { useEffect, useState } from 'react';
import {
  Linking,
  Modal,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BRAND_CONFIG } from '../config/brand';
import { OsmMapPreview } from './OsmMapPreview';
import { COLORS, RADIUS, styles } from '../theme';
import { BuyerOrderDetail } from '../types';

const STAGES = [
  { key: 'placed', label: 'Order Placed' },
  { key: 'payment_confirmed', label: 'Payment Confirmed' },
  { key: 'accepted', label: 'Order Accepted' },
  { key: 'picking', label: 'Picking Started' },
  { key: 'packed', label: 'Items Packed' },
  { key: 'ready_for_dispatch', label: 'Ready for Dispatch' },
  { key: 'rider_assigned', label: 'Rider Assigned' },
  { key: 'picked_up', label: 'Picked Up' },
  { key: 'out_for_delivery', label: 'Out for Delivery' },
  { key: 'delivered', label: 'Delivered' },
];

const CANCEL_REASONS = [
  'Ordered by mistake',
  'Delivery taking too long',
  'Need to change delivery address',
  'Found better price elsewhere',
];

const ISSUE_CATEGORIES = [
  'Item missing',
  'Wrong item delivered',
  'Damaged product',
  'Expired product',
  'Quality issue',
  'Delivery issue',
  'Payment issue',
];

export function OrderTrackingModal({
  visible,
  order,
  onClose,
  onRefresh,
  onCancelOrder,
  onReportIssue,
  onRateOrder,
  onRespondSubstitution,
  onReorder,
}: {
  visible: boolean;
  order: BuyerOrderDetail | null;
  onClose: () => void;
  onRefresh: () => void;
  onCancelOrder: (orderId: string, reason: string) => Promise<void>;
  onReportIssue: (orderId: string, category: string, description: string) => Promise<void>;
  onRateOrder: (orderId: string, stars: number) => Promise<void>;
  onRespondSubstitution: (orderId: string, subId: string, decision: 'accept' | 'reject') => Promise<void>;
  onReorder: (orderId: string) => void;
}) {
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState(CANCEL_REASONS[0]!);
  const [issueOpen, setIssueOpen] = useState(false);
  const [issueCat, setIssueCat] = useState(ISSUE_CATEGORIES[0]!);
  const [issueDesc, setIssueDesc] = useState('');
  const [chatMsg, setChatMsg] = useState('');
  const [chatLog, setChatLog] = useState<string[]>([]);
  const [invoiceOpen, setInvoiceOpen] = useState(false);

  const isTerminal = !order || order.status === 'delivered' || order.status.includes('cancel');
  useEffect(() => {
    if (!visible || isTerminal) return;
    const id = setInterval(() => {
      onRefresh();
    }, 5000);
    return () => clearInterval(id);
  }, [visible, isTerminal, order?.id, onRefresh]);

  if (!order) return null;

  const isCancelled = order.status.includes('cancel');
  const isDelivered = order.status === 'delivered';
  const pendingSubs = (order.substitutions ?? []).filter((sub) => sub.status === 'pending');
  const stageIdx = Math.max(
    0,
    STAGES.findIndex((st) => st.key === order.status || order.status.includes(st.key)),
  );

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalWrap}>
        <View style={styles.modalHeader}>
          <Text style={styles.modalTitle}>Order #{order.orderNumber}</Text>
          <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
            <TouchableOpacity onPress={onRefresh}>
              <Ionicons name="refresh" size={20} color={COLORS.primary} />
            </TouchableOpacity>
            <TouchableOpacity onPress={onClose}>
              <Text style={styles.closeText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>

        <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 60 }}>
          {/* Status Banner */}
          <View style={[s.heroCard, isCancelled && { backgroundColor: COLORS.error }]}>
            <Text style={s.heroStatus}>{order.status.replace(/_/g, ' ').toUpperCase()}</Text>
            <Text style={s.heroSub}>
              {isDelivered
                ? 'Delivered safely to your doorstep'
                : isCancelled
                  ? 'Order cancelled • Refund initiated to original method'
                  : order.rider?.etaMinutes != null
                    ? `Arriving in ${order.rider.etaMinutes} mins (${order.rider.distanceKm?.toFixed(1)} km away)`
                    : `Estimated delivery in ${order.slaTargetMinutes} mins`}
            </Text>
          </View>

          {/* Pending Substitution Approval Requests */}
          {pendingSubs.map((sub) => (
            <View key={sub.id} style={[styles.card, { borderColor: COLORS.warning, backgroundColor: COLORS.warnBg }]}>
              <Text style={{ fontSize: 13, fontWeight: '800', color: COLORS.warnText }}>
                Substitution Requested
              </Text>
              <Text style={{ fontSize: 13, color: COLORS.text, marginTop: 4 }}>
                <Text style={{ fontWeight: '700' }}>{sub.originalName}</Text> is out of stock. Replace with{' '}
                <Text style={{ fontWeight: '700' }}>{sub.suggestedName ?? 'similar item'}</Text>
                {sub.suggestedPriceInr != null ? ` (₹${sub.suggestedPriceInr})` : ''}?
              </Text>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                <TouchableOpacity
                  style={[styles.primaryBtn, { flex: 1, paddingVertical: 9 }]}
                  onPress={() => onRespondSubstitution(order.id, sub.id, 'accept')}
                >
                  <Text style={styles.primaryBtnText}>Accept</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.dangerBtn, { flex: 1, paddingVertical: 9 }]}
                  onPress={() => onRespondSubstitution(order.id, sub.id, 'reject')}
                >
                  <Text style={styles.dangerBtnText}>Reject & Refund</Text>
                </TouchableOpacity>
              </View>
            </View>
          ))}

          {/* Delivery OTP */}
          {order.deliveryOtp && !isDelivered && !isCancelled ? (
            <View style={s.otpCard}>
              <Text style={s.otpLabel}>SHARE DELIVERY OTP WITH RIDER</Text>
              <Text style={s.otpVal}>{order.deliveryOtp}</Text>
            </View>
          ) : null}

          {/* Rider Card + Live Map */}
          {order.rider ? (
            <View style={styles.card}>
              {order.rider.lat != null && order.rider.lng != null ? (
                <OsmMapPreview
                  lat={order.rider.lat}
                  lng={order.rider.lng}
                  label={`${order.rider.firstName} (Live Rider Location)`}
                  distanceKm={order.rider.distanceKm}
                  etaMinutes={order.rider.etaMinutes}
                  height={150}
                />
              ) : null}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={s.riderAvatar}>
                  <Ionicons name="bicycle" size={24} color={COLORS.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '800', fontSize: 15, color: COLORS.text }}>
                    {order.rider.firstName} • Delivery Partner
                  </Text>
                  <Text style={styles.muted}>
                    {order.rider.distanceKm != null
                      ? `${order.rider.distanceKm.toFixed(1)} km away • ETA ${order.rider.etaMinutes ?? order.slaTargetMinutes} mins`
                      : 'Heading to your location'}
                  </Text>
                </View>
                {order.rider.phone ? (
                  <TouchableOpacity
                    style={s.callBtn}
                    onPress={() => Linking.openURL(`tel:${order.rider!.phone}`)}
                  >
                    <Ionicons name="call" size={18} color="#FFFFFF" />
                  </TouchableOpacity>
                ) : null}
              </View>

              {/* Quick In-App Chat with Rider */}
              <View style={{ marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: COLORS.border }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.textSecondary, marginBottom: 6 }}>
                  Message Rider
                </Text>
                {chatLog.map((m, idx) => (
                  <Text key={idx} style={{ fontSize: 12, color: COLORS.primaryDark, marginBottom: 3 }}>
                    You: {m}
                  </Text>
                ))}
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <TextInput
                    style={[styles.input, { flex: 1, marginBottom: 0, paddingVertical: 8 }]}
                    value={chatMsg}
                    onChangeText={setChatMsg}
                    placeholder="e.g. Please ring the bell..."
                    placeholderTextColor={COLORS.textSecondary}
                  />
                  <TouchableOpacity
                    style={[styles.primaryBtn, { paddingVertical: 8 }]}
                    onPress={() => {
                      if (!chatMsg.trim()) return;
                      setChatLog((prev) => [...prev, chatMsg.trim()]);
                      setChatMsg('');
                    }}
                  >
                    <Text style={styles.primaryBtnText}>Send</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          ) : null}

          {/* 10-Stage Progress Timeline */}
          <View style={styles.card}>
            <Text style={s.secHead}>Live Order Timeline</Text>
            {STAGES.map((st, idx) => {
              const done = !isCancelled && idx <= stageIdx;
              const event = order.timeline.find((t) => t.status === st.key);
              return (
                <View key={st.key} style={s.tlRow}>
                  <View style={[s.tlDot, done && s.tlDotDone]} />
                  <View style={{ flex: 1 }}>
                    <Text style={[s.tlText, done && { color: COLORS.text, fontWeight: '800' }]}>
                      {st.label}
                    </Text>
                    {event ? (
                      <Text style={styles.muted}>{new Date(event.at).toLocaleTimeString()}</Text>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </View>

          {/* Items & Bill */}
          <View style={styles.card}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <Text style={s.secHead}>Order Summary ({order.lines.length} items)</Text>
              <TouchableOpacity onPress={() => setInvoiceOpen((v) => !v)}>
                <Text style={styles.closeText}>{invoiceOpen ? 'Hide Invoice' : 'GST Invoice'}</Text>
              </TouchableOpacity>
            </View>
            {order.lines.map((l) => (
              <View key={l.id} style={s.lineRow}>
                <Text style={{ flex: 1, fontSize: 13, color: COLORS.text }}>{l.name} × {l.qty}</Text>
                <Text style={{ fontWeight: '700', color: COLORS.text }}>₹{l.unitPriceInr * l.qty}</Text>
              </View>
            ))}
            <View style={s.totalRow}>
              <Text style={{ fontWeight: '900', color: COLORS.text }}>Total Paid ({order.paymentMode})</Text>
              <Text style={{ fontWeight: '900', fontSize: 16, color: COLORS.text }}>₹{order.bill.grandTotalInr}</Text>
            </View>

            {invoiceOpen ? (
              <View style={s.invoiceBox}>
                <Text style={{ fontWeight: '800', fontSize: 12, color: COLORS.text }}>
                  TAX INVOICE • {BRAND_CONFIG.legalEntityName}
                </Text>
                <Text style={styles.muted}>Dark Store: DS-IDR-01 Vijay Nagar, Indore 452010</Text>
                <Text style={styles.muted}>GSTIN: {BRAND_CONFIG.gstin} • FSSAI: {BRAND_CONFIG.fssaiLicense}</Text>
                <Text style={styles.muted}>Item Total: ₹{order.bill.itemTotalInr} • Discount: -₹{order.bill.discountInr}</Text>
                <Text style={styles.muted}>Delivery: ₹{order.bill.deliveryFeeInr} • Handling: ₹{order.bill.handlingFeeInr}</Text>
                <Text style={styles.muted}>Payment: {order.paymentMode.toUpperCase()} ({order.paymentStatus.toUpperCase()})</Text>
                <Text style={styles.muted}>{BRAND_CONFIG.grievanceOfficer}</Text>
                <TouchableOpacity
                  style={[styles.secondaryBtn, { marginTop: 8, paddingVertical: 8 }]}
                  onPress={() =>
                    Share.share({
                      message: [
                        `TAX INVOICE — ${BRAND_CONFIG.legalEntityName}`,
                        `Order: #${order.orderNumber}`,
                        `Store: DS-IDR-01 Vijay Nagar, Indore 452010`,
                        `GSTIN: ${BRAND_CONFIG.gstin}`,
                        `FSSAI Lic: ${BRAND_CONFIG.fssaiLicense}`,
                        ...order.lines.map((l) => `- ${l.name} x${l.qty}: ₹${l.unitPriceInr * l.qty}`),
                        `Item Total: ₹${order.bill.itemTotalInr}`,
                        `Discount: -₹${order.bill.discountInr}`,
                        `Delivery: ₹${order.bill.deliveryFeeInr} | Handling: ₹${order.bill.handlingFeeInr}`,
                        `Total Paid: ₹${order.bill.grandTotalInr} (${order.paymentMode} / ${order.paymentStatus})`,
                        `Support: ${BRAND_CONFIG.supportEmail} | ${BRAND_CONFIG.supportPhone}`,
                      ].join('\n'),
                    })
                  }
                >
                  <Text style={styles.secondaryBtnText}>Share / Save Invoice</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>

          {/* Rating */}
          {isDelivered ? (
            <View style={styles.card}>
              <Text style={s.secHead}>Rate Your Delivery</Text>
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
                {[1, 2, 3, 4, 5].map((st) => (
                  <TouchableOpacity key={st} onPress={() => onRateOrder(order.id, st)}>
                    <Ionicons
                      name={(order.ratingStars ?? 0) >= st ? 'star' : 'star-outline'}
                      size={28}
                      color={COLORS.warning}
                    />
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          ) : null}

          {/* Refund Tracking when cancelled */}
          {isCancelled ? (
            <View style={styles.card}>
              <Text style={s.secHead}>Refund Status</Text>
              <Text style={{ fontSize: 13, fontWeight: '700', color: COLORS.success, marginTop: 4 }}>
                ₹{order.bill.grandTotalInr} Refund Initiated
              </Text>
              <Text style={styles.muted}>
                To {order.paymentMode} • Expected in 2-4 business days (instant for Wallet).
              </Text>
            </View>
          ) : null}

          {/* Actions */}
          <View style={{ gap: 8 }}>
            <TouchableOpacity style={styles.primaryBtn} onPress={() => onReorder(order.id)}>
              <Text style={styles.primaryBtnText}>Reorder All Items</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.secondaryBtn} onPress={() => setIssueOpen((v) => !v)}>
              <Text style={styles.secondaryBtnText}>Report an Issue / Request Refund</Text>
            </TouchableOpacity>

            {!isDelivered && !isCancelled ? (
              <TouchableOpacity style={styles.dangerBtn} onPress={() => setCancelOpen((v) => !v)}>
                <Text style={styles.dangerBtnText}>Cancel Order</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          {/* Cancel Drawer */}
          {cancelOpen ? (
            <View style={[styles.card, { marginTop: 12 }]}>
              <Text style={s.secHead}>Select Cancellation Reason</Text>
              <Text style={[styles.muted, { marginBottom: 8 }]}>
                100% refund is issued before picking starts; partial cancellation fee may apply after packing.
              </Text>
              {CANCEL_REASONS.map((r) => (
                <TouchableOpacity
                  key={r}
                  style={[s.optRow, cancelReason === r && s.optRowActive]}
                  onPress={() => setCancelReason(r)}
                >
                  <Text style={{ fontSize: 13, color: COLORS.text }}>{r}</Text>
                </TouchableOpacity>
              ))}
              <TouchableOpacity
                style={styles.dangerBtn}
                onPress={async () => {
                  await onCancelOrder(order.id, cancelReason);
                  setCancelOpen(false);
                }}
              >
                <Text style={styles.dangerBtnText}>Confirm Cancellation</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {/* Issue Drawer */}
          {issueOpen ? (
            <View style={[styles.card, { marginTop: 12 }]}>
              <Text style={s.secHead}>Report Order Issue</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginVertical: 8 }}>
                {ISSUE_CATEGORIES.map((c) => (
                  <TouchableOpacity
                    key={c}
                    style={[s.catPill, issueCat === c && s.catPillActive]}
                    onPress={() => setIssueCat(c)}
                  >
                    <Text style={[s.catPillTxt, issueCat === c && { color: '#FFFFFF' }]}>{c}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
              <TextInput
                style={styles.input}
                value={issueDesc}
                onChangeText={setIssueDesc}
                placeholder="Describe what happened..."
                placeholderTextColor={COLORS.textSecondary}
              />
              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={async () => {
                  if (!issueDesc.trim()) return;
                  await onReportIssue(order.id, issueCat, issueDesc.trim());
                  setIssueDesc('');
                  setIssueOpen(false);
                }}
              >
                <Text style={styles.primaryBtnText}>Submit Support Ticket</Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </ScrollView>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  heroCard: {
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.lg,
    padding: 16,
    marginBottom: 12,
  },
  heroStatus: { color: '#FFFFFF', fontSize: 18, fontWeight: '900' },
  heroSub: { color: 'rgba(255,255,255,0.9)', fontSize: 13, marginTop: 4 },
  otpCard: {
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: '#BFE0FA',
    borderRadius: RADIUS.md,
    padding: 12,
    alignItems: 'center',
    marginBottom: 12,
  },
  otpLabel: { fontSize: 10, fontWeight: '800', color: COLORS.primaryDark },
  otpVal: { fontSize: 26, fontWeight: '900', color: COLORS.primaryDark, letterSpacing: 6, marginTop: 2 },
  riderAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  callBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.success,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secHead: { fontSize: 14, fontWeight: '800', color: COLORS.text, marginBottom: 6 },
  tlRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 5 },
  tlDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: COLORS.border },
  tlDotDone: { backgroundColor: COLORS.success },
  tlText: { fontSize: 12, color: COLORS.textSecondary },
  lineRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 8,
    marginTop: 6,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  invoiceBox: {
    marginTop: 10,
    backgroundColor: COLORS.bg,
    padding: 10,
    borderRadius: RADIUS.sm,
    gap: 2,
  },
  optRow: {
    padding: 10,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 6,
  },
  optRowActive: { borderColor: COLORS.error, backgroundColor: COLORS.dangerLight },
  catPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  catPillActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  catPillTxt: { fontSize: 11, fontWeight: '700', color: COLORS.text },
});

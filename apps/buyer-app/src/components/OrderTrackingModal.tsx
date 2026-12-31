import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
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
import { OsmMapPreview } from './OsmMapPreview';
import { COLORS, RADIUS, SHADOWS, styles } from '../theme';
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

const QUICK_STEPS: Array<{ key: string; label: string; icon: keyof typeof Ionicons.glyphMap; maxStage: number }> = [
  { key: 'placed', label: 'Placed', icon: 'receipt-outline', maxStage: 1 },
  { key: 'packing', label: 'Packing', icon: 'cube-outline', maxStage: 5 },
  { key: 'way', label: 'On the way', icon: 'bicycle-outline', maxStage: 8 },
  { key: 'delivered', label: 'Delivered', icon: 'checkmark-circle-outline', maxStage: 9 },
];

const QUICK_MESSAGES = [
  'Ring the bell',
  'Leave at door',
  'Call on arrival',
  'Avoid honking',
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

// Default hub coordinates when rider GPS is not yet broadcasting
const DEFAULT_HUB_COORDS = { lat: 22.7533, lng: 75.8937 };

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
  const [timelineExpanded, setTimelineExpanded] = useState(false);

  const pulse = useRef(new Animated.Value(1)).current;
  const isTerminal = !order || order.status === 'delivered' || order.status.includes('cancel');

  useEffect(() => {
    if (!visible || isTerminal) return;
    const id = setInterval(() => {
      onRefresh();
    }, 5000);
    return () => clearInterval(id);
  }, [visible, isTerminal, order?.id, onRefresh]);

  useEffect(() => {
    if (!visible || isTerminal) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.3, duration: 750, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 750, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [visible, isTerminal, pulse]);

  if (!order) return null;

  const isCancelled = order.status.includes('cancel');
  const isDelivered = order.status === 'delivered';
  const pendingSubs = (order.substitutions ?? []).filter((sub) => sub.status === 'pending');
  const stageIdx = Math.max(
    0,
    STAGES.findIndex((st) => st.key === order.status || order.status.includes(st.key)),
  );
  const activeStepIdx = isDelivered ? 3 : stageIdx >= 6 ? 2 : stageIdx >= 2 ? 1 : 0;

  const hasRiderGps = order.rider?.lat != null && order.rider?.lng != null;
  const mapLat = hasRiderGps ? order.rider!.lat! : DEFAULT_HUB_COORDS.lat;
  const mapLng = hasRiderGps ? order.rider!.lng! : DEFAULT_HUB_COORDS.lng;
  const mapLabel = hasRiderGps
    ? `${order.rider!.firstName} • Live Rider`
    : 'Dark Store Hub • Preparing order';

  const etaNumber = order.rider?.etaMinutes ?? order.slaTargetMinutes;
  const headline = isDelivered
    ? 'Delivered'
    : isCancelled
      ? 'Order Cancelled'
      : `Arriving in ${etaNumber} mins`;

  const subline = isDelivered
    ? 'Delivered safely to your doorstep'
    : isCancelled
      ? 'Refund initiated to your original payment method'
      : order.rider?.distanceKm != null
        ? `${order.rider.firstName} is ${order.rider.distanceKm.toFixed(1)} km away`
        : stageIdx >= 4
          ? 'Your bag is packed and waiting for pickup'
          : stageIdx >= 2
            ? 'Our dark store team is packing your items'
            : 'Order confirmed • Assigning dark store picker';

  const sendQuickMsg = (msg: string) => {
    setChatLog((prev) => [...prev, msg]);
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.modalWrap, { backgroundColor: COLORS.bg }]}>
        {/* Crisp Floating-Style Top Header */}
        <View style={s.topHeader}>
          <TouchableOpacity onPress={onClose} style={s.iconBtn} accessibilityLabel="Close tracking">
            <Ionicons name="chevron-back" size={22} color={COLORS.text} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={s.topTitle}>Order #{order.orderNumber}</Text>
            <Text style={s.topSub}>
              {order.lines.length} item{order.lines.length === 1 ? '' : 's'} • ₹{order.bill.grandTotalInr}
            </Text>
          </View>
          <TouchableOpacity onPress={onRefresh} style={s.iconBtn} accessibilityLabel="Refresh order">
            <Ionicons name="refresh" size={19} color={COLORS.text} />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={{ paddingBottom: 56 }} showsVerticalScrollIndicator={false}>
          {/* Hero Live Tracker Map (Blinkit / Zepto Style — ALWAYS visible post-order) */}
          <View style={s.mapContainer}>
            <OsmMapPreview
              lat={mapLat}
              lng={mapLng}
              label={mapLabel}
              distanceKm={hasRiderGps ? (order.rider?.distanceKm ?? null) : null}
              etaMinutes={!isDelivered && !isCancelled ? etaNumber : null}
              height={230}
              initialZoom={hasRiderGps ? 15 : 14}
            />
            {!isTerminal ? (
              <View style={s.liveBadge}>
                <Animated.View style={[s.liveDot, { opacity: pulse }]} />
                <Text style={s.liveBadgeTxt}>LIVE</Text>
              </View>
            ) : null}
          </View>

          {/* Overlapping ETA + 4-Step Progress Card */}
          <View style={s.bodyPad}>
            <View style={[s.etaCard, isCancelled && s.etaCardCancelled]}>
              <View style={s.etaTopRow}>
                <View style={{ flex: 1 }}>
                  <Text style={s.etaEyebrow}>
                    {order.status.replace(/_/g, ' ').toUpperCase()}
                  </Text>
                  <Text style={[s.etaHeadline, isCancelled && { color: COLORS.danger }]}>
                    {headline}
                  </Text>
                  <Text style={s.etaSub}>{subline}</Text>
                </View>
                <View style={[s.etaIconCircle, isCancelled && { backgroundColor: COLORS.dangerLight }]}>
                  <Ionicons
                    name={
                      isDelivered
                        ? 'checkmark-done'
                        : isCancelled
                          ? 'close'
                          : activeStepIdx >= 2
                            ? 'bicycle'
                            : 'bag-check'
                    }
                    size={26}
                    color={isCancelled ? COLORS.danger : COLORS.success}
                  />
                </View>
              </View>

              {/* 4-Step Horizontal Stepper */}
              {!isCancelled ? (
                <View style={s.stepperWrap}>
                  {QUICK_STEPS.map((step, idx) => {
                    const done = idx <= activeStepIdx;
                    const active = idx === activeStepIdx && !isDelivered;
                    return (
                      <View key={step.key} style={s.stepCol}>
                        <View style={s.stepTrackRow}>
                          {idx > 0 ? (
                            <View style={[s.stepLine, idx <= activeStepIdx && s.stepLineDone]} />
                          ) : (
                            <View style={{ flex: 1 }} />
                          )}
                          <View
                            style={[
                              s.stepCircle,
                              done && s.stepCircleDone,
                              active && s.stepCircleActive,
                            ]}
                          >
                            <Ionicons
                              name={done && idx < activeStepIdx ? 'checkmark' : step.icon}
                              size={13}
                              color={done ? '#FFFFFF' : COLORS.muted}
                            />
                          </View>
                          {idx < QUICK_STEPS.length - 1 ? (
                            <View style={[s.stepLine, idx < activeStepIdx && s.stepLineDone]} />
                          ) : (
                            <View style={{ flex: 1 }} />
                          )}
                        </View>
                        <Text
                          style={[
                            s.stepLabel,
                            done && { color: COLORS.text, fontWeight: '800' },
                          ]}
                          numberOfLines={1}
                        >
                          {step.label}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              ) : null}
            </View>

            {/* Pending Substitution Requests */}
            {pendingSubs.map((sub) => (
              <View key={sub.id} style={[styles.card, { borderColor: COLORS.warning, backgroundColor: COLORS.warnBg }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Ionicons name="swap-horizontal" size={16} color={COLORS.warnText} />
                  <Text style={{ fontSize: 13, fontWeight: '800', color: COLORS.warnText }}>
                    Action needed: Substitution
                  </Text>
                </View>
                <Text style={{ fontSize: 13, color: COLORS.text, marginTop: 6, lineHeight: 19 }}>
                  <Text style={{ fontWeight: '700' }}>{sub.originalName}</Text> is out of stock. Replace with{' '}
                  <Text style={{ fontWeight: '700' }}>{sub.suggestedName ?? 'similar item'}</Text>
                  {sub.suggestedPriceInr != null ? ` (₹${sub.suggestedPriceInr})` : ''}?
                </Text>
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                  <TouchableOpacity
                    style={[styles.primaryBtn, { flex: 1, paddingVertical: 10 }]}
                    onPress={() => onRespondSubstitution(order.id, sub.id, 'accept')}
                  >
                    <Text style={styles.primaryBtnText}>Accept</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.dangerBtn, { flex: 1, paddingVertical: 10 }]}
                    onPress={() => onRespondSubstitution(order.id, sub.id, 'reject')}
                  >
                    <Text style={styles.dangerBtnText}>Reject & Refund</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}

            {/* High-Contrast 4-Box Delivery OTP */}
            {order.deliveryOtp && !isDelivered && !isCancelled ? (
              <View style={s.otpCard}>
                <View style={{ flex: 1 }}>
                  <Text style={s.otpLabel}>DELIVERY OTP</Text>
                  <Text style={s.otpHint}>Share this PIN with your delivery partner</Text>
                </View>
                <View style={s.otpBoxes}>
                  {order.deliveryOtp.split('').map((digit, i) => (
                    <View key={i} style={s.otpBox}>
                      <Text style={s.otpDigit}>{digit}</Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            {/* Rider Card + 1-Tap Quick Instructions */}
            {order.rider ? (
              <View style={styles.card}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <View style={s.riderAvatar}>
                    <Ionicons name="bicycle" size={24} color={COLORS.success} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <Text style={{ fontWeight: '800', fontSize: 15, color: COLORS.text }}>
                        {order.rider.firstName}
                      </Text>
                      <Ionicons name="checkmark-circle" size={15} color={COLORS.success} />
                    </View>
                    <Text style={s.riderSub}>
                      {order.rider.distanceKm != null
                        ? `${order.rider.distanceKm.toFixed(1)} km away • ETA ${order.rider.etaMinutes ?? order.slaTargetMinutes} mins`
                        : 'Assigned delivery partner'}
                    </Text>
                  </View>
                  {order.rider.phone ? (
                    <TouchableOpacity
                      style={s.callBtn}
                      onPress={() => Linking.openURL(`tel:${order.rider!.phone}`)}
                      accessibilityLabel="Call delivery partner"
                    >
                      <Ionicons name="call" size={18} color="#FFFFFF" />
                    </TouchableOpacity>
                  ) : null}
                </View>

                {/* Quick Instruction Chips */}
                <View style={{ marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: COLORS.border }}>
                  <Text style={s.miniLabel}>Delivery Instructions</Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 6, marginBottom: 8 }}
                  >
                    {QUICK_MESSAGES.map((msg) => (
                      <TouchableOpacity key={msg} style={s.chipBtn} onPress={() => sendQuickMsg(msg)}>
                        <Text style={s.chipTxt}>{msg}</Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                  {chatLog.map((m, idx) => (
                    <View key={idx} style={s.chatBubble}>
                      <Text style={s.chatBubbleTxt}>You: {m}</Text>
                    </View>
                  ))}
                  <View style={{ flexDirection: 'row', gap: 6, marginTop: 4 }}>
                    <TextInput
                      style={[styles.input, { flex: 1, marginBottom: 0, paddingVertical: 9 }]}
                      value={chatMsg}
                      onChangeText={setChatMsg}
                      placeholder="Add custom instruction..."
                      placeholderTextColor={COLORS.muted}
                    />
                    <TouchableOpacity
                      style={[styles.primaryBtn, { paddingVertical: 9, paddingHorizontal: 14 }]}
                      onPress={() => {
                        if (!chatMsg.trim()) return;
                        sendQuickMsg(chatMsg.trim());
                        setChatMsg('');
                      }}
                    >
                      <Ionicons name="send" size={16} color="#FFFFFF" />
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            ) : null}

            {/* Collapsible 10-Stage Detailed Timeline */}
            <View style={styles.card}>
              <TouchableOpacity
                style={s.collapseHead}
                onPress={() => setTimelineExpanded((v) => !v)}
              >
                <Text style={s.secHead}>Detailed Timeline ({stageIdx + 1}/{STAGES.length})</Text>
                <Ionicons
                  name={timelineExpanded ? 'chevron-up' : 'chevron-down'}
                  size={18}
                  color={COLORS.textSecondary}
                />
              </TouchableOpacity>
              {timelineExpanded
                ? STAGES.map((st, idx) => {
                    const done = !isCancelled && idx <= stageIdx;
                    const event = order.timeline.find((t) => t.status === st.key);
                    return (
                      <View key={st.key} style={s.tlRow}>
                        <View style={[s.tlDot, done && s.tlDotDone]} />
                        <View style={{ flex: 1 }}>
                          <Text style={[s.tlText, done && { color: COLORS.text, fontWeight: '700' }]}>
                            {st.label}
                          </Text>
                          {event ? (
                            <Text style={{ fontSize: 11, color: COLORS.muted }}>
                              {new Date(event.at).toLocaleTimeString()}
                            </Text>
                          ) : null}
                        </View>
                      </View>
                    );
                  })
                : null}
            </View>

            {/* Bill & Order Summary */}
            <View style={styles.card}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <Text style={s.secHead}>Order Summary ({order.lines.length} items)</Text>
                <TouchableOpacity onPress={() => setInvoiceOpen((v) => !v)}>
                  <Text style={s.linkTxt}>{invoiceOpen ? 'Hide bill' : 'View bill'}</Text>
                </TouchableOpacity>
              </View>
              {order.lines.map((l) => (
                <View key={l.id} style={s.lineRow}>
                  <Text style={{ flex: 1, fontSize: 13, color: COLORS.text }}>
                    {l.name} <Text style={{ color: COLORS.muted }}>× {l.qty}</Text>
                  </Text>
                  <Text style={{ fontWeight: '700', color: COLORS.text }}>₹{l.unitPriceInr * l.qty}</Text>
                </View>
              ))}
              <View style={s.totalRow}>
                <Text style={{ fontWeight: '800', color: COLORS.text }}>
                  Total ({order.paymentMode.toUpperCase()})
                </Text>
                <Text style={{ fontWeight: '900', fontSize: 17, color: COLORS.text }}>
                  ₹{order.bill.grandTotalInr}
                </Text>
              </View>

              {invoiceOpen ? (
                <View style={s.invoiceBox}>
                  <Text style={s.billLine}>Item Total: ₹{order.bill.itemTotalInr} • Discount: -₹{order.bill.discountInr}</Text>
                  <Text style={s.billLine}>Delivery: ₹{order.bill.deliveryFeeInr} • Handling: ₹{order.bill.handlingFeeInr}</Text>
                  <Text style={s.billLine}>Payment: {order.paymentMode.toUpperCase()} ({order.paymentStatus.toUpperCase()})</Text>
                  <TouchableOpacity
                    style={[styles.secondaryBtn, { marginTop: 10, paddingVertical: 9 }]}
                    onPress={() =>
                      Share.share({
                        message: [
                          'ORDER SUMMARY',
                          `Order: #${order.orderNumber}`,
                          ...order.lines.map((l) => `- ${l.name} x${l.qty}: ₹${l.unitPriceInr * l.qty}`),
                          `Item Total: ₹${order.bill.itemTotalInr}`,
                          `Discount: -₹${order.bill.discountInr}`,
                          `Delivery: ₹${order.bill.deliveryFeeInr} | Handling: ₹${order.bill.handlingFeeInr}`,
                          `Order total: ₹${order.bill.grandTotalInr} (${order.paymentMode} / ${order.paymentStatus})`,
                        ].join('\n'),
                      })
                    }
                  >
                    <Text style={styles.secondaryBtnText}>Share Summary</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>

            {/* Rating */}
            {isDelivered ? (
              <View style={styles.card}>
                <Text style={s.secHead}>Rate Your Delivery</Text>
                <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
                  {[1, 2, 3, 4, 5].map((st) => (
                    <TouchableOpacity key={st} onPress={() => onRateOrder(order.id, st)}>
                      <Ionicons
                        name={(order.ratingStars ?? 0) >= st ? 'star' : 'star-outline'}
                        size={30}
                        color={COLORS.warning}
                      />
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            ) : null}

            {/* Refund Status */}
            {isCancelled ? (
              <View style={styles.card}>
                <Text style={s.secHead}>Refund Status</Text>
                <Text style={{ fontSize: 14, fontWeight: '800', color: COLORS.success, marginTop: 4 }}>
                  ₹{order.bill.grandTotalInr} Refund Initiated
                </Text>
                <Text style={{ fontSize: 12, color: COLORS.muted, marginTop: 2 }}>
                  To {order.paymentMode} • Expected in 2-4 business days (instant for Wallet).
                </Text>
              </View>
            ) : null}

            {/* Primary Actions */}
            <View style={{ gap: 8, marginTop: 4 }}>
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
                <Text style={{ fontSize: 12, color: COLORS.muted, marginBottom: 10 }}>
                  100% refund is issued before picking starts; partial fee may apply after packing.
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
                  placeholderTextColor={COLORS.muted}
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
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topTitle: { fontSize: 15, fontWeight: '800', color: COLORS.text, letterSpacing: -0.2 },
  topSub: { fontSize: 12, color: COLORS.muted, fontWeight: '600' },
  mapContainer: { position: 'relative', backgroundColor: '#E5ECF4' },
  liveBadge: {
    position: 'absolute',
    top: 12,
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(20,23,31,0.88)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
  },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#22C55E' },
  liveBadgeTxt: { color: '#FFFFFF', fontSize: 10, fontWeight: '900', letterSpacing: 0.8 },
  bodyPad: { paddingHorizontal: 14, marginTop: -22 },
  etaCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.xl,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOWS.floating,
  },
  etaCardCancelled: { borderColor: COLORS.dangerBorder },
  etaTopRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  etaEyebrow: { fontSize: 10, fontWeight: '800', color: COLORS.muted, letterSpacing: 0.7 },
  etaHeadline: { fontSize: 22, fontWeight: '900', color: COLORS.success, letterSpacing: -0.5, marginTop: 2 },
  etaSub: { fontSize: 13, color: COLORS.textSecondary, marginTop: 3 },
  etaIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: COLORS.successLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperWrap: { flexDirection: 'row', marginTop: 16, paddingTop: 14, borderTopWidth: 1, borderTopColor: COLORS.border },
  stepCol: { flex: 1, alignItems: 'center' },
  stepTrackRow: { flexDirection: 'row', alignItems: 'center', width: '100%' },
  stepLine: { flex: 1, height: 2.5, backgroundColor: COLORS.border },
  stepLineDone: { backgroundColor: COLORS.success },
  stepCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: COLORS.bg,
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepCircleDone: { backgroundColor: COLORS.success, borderColor: COLORS.success },
  stepCircleActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  stepLabel: { fontSize: 10, fontWeight: '600', color: COLORS.muted, marginTop: 5 },
  otpCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.primaryBorder,
    borderRadius: RADIUS.lg,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
    ...SHADOWS.card,
  },
  otpLabel: { fontSize: 11, fontWeight: '900', color: COLORS.primaryDark, letterSpacing: 0.6 },
  otpHint: { fontSize: 11, color: COLORS.muted, marginTop: 2 },
  otpBoxes: { flexDirection: 'row', gap: 6 },
  otpBox: {
    width: 34,
    height: 40,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  otpDigit: { fontSize: 20, fontWeight: '900', color: COLORS.primaryDark },
  riderAvatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: COLORS.successLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  riderSub: { fontSize: 12, color: COLORS.muted, marginTop: 2 },
  callBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: COLORS.success,
    alignItems: 'center',
    justifyContent: 'center',
    ...SHADOWS.card,
  },
  miniLabel: { fontSize: 12, fontWeight: '700', color: COLORS.textSecondary, marginBottom: 8 },
  chipBtn: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
  },
  chipTxt: { fontSize: 12, fontWeight: '600', color: COLORS.text },
  chatBubble: {
    alignSelf: 'flex-end',
    backgroundColor: COLORS.primaryLight,
    borderRadius: RADIUS.md,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 5,
  },
  chatBubbleTxt: { fontSize: 12, fontWeight: '600', color: COLORS.primaryDark },
  collapseHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  secHead: { fontSize: 14, fontWeight: '800', color: COLORS.text },
  linkTxt: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  tlRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  tlDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: COLORS.borderStrong },
  tlDotDone: { backgroundColor: COLORS.success },
  tlText: { fontSize: 12, color: COLORS.muted },
  lineRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 5 },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 10,
    marginTop: 6,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  invoiceBox: {
    marginTop: 10,
    backgroundColor: COLORS.bg,
    padding: 12,
    borderRadius: RADIUS.md,
    gap: 3,
  },
  billLine: { fontSize: 12, color: COLORS.textSecondary },
  optRow: {
    padding: 11,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 6,
  },
  optRowActive: { borderColor: COLORS.danger, backgroundColor: COLORS.dangerLight },
  catPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  catPillActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  catPillTxt: { fontSize: 11, fontWeight: '700', color: COLORS.text },
});

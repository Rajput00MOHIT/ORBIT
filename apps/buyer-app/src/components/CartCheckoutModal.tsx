import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { EmptyState } from './EmptyState';
import { BRAND_CONFIG } from '../config/brand';
import { COLORS, RADIUS, styles } from '../theme';
import { BuyerAddress, BuyerOrderDetail, CartSummary, CouponOffer, ProductItem } from '../types';

type PaymentMethod = 'UPI' | 'CARD' | 'NETBANKING' | 'WALLET' | 'COD';

const INSTRUCTIONS_PRESETS = [
  'Leave at door',
  'Call upon arrival',
  'Hand over personally',
  'Leave with security guard',
];

export function CartCheckoutModal({
  visible,
  cart,
  allProducts,
  savedForLater,
  addresses,
  selectedAddressId,
  couponCode,
  coupons,
  slaMinutes,
  storeLabel,
  isAuthenticated,
  walletBalanceInr,
  onClose,
  onUpdateQty,
  onSaveForLater,
  onMoveToCart,
  onAddProduct,
  onApplyCoupon,
  onSelectAddress,
  onOpenAddressModal,
  onPlaceOrder,
  onRequireLogin,
  onTrackOrder,
}: {
  visible: boolean;
  cart: CartSummary;
  allProducts: ProductItem[];
  savedForLater: ProductItem[];
  addresses: BuyerAddress[];
  selectedAddressId: string | null;
  couponCode: string;
  coupons: CouponOffer[];
  slaMinutes: number;
  storeLabel?: string | undefined;
  isAuthenticated: boolean;
  walletBalanceInr: number;
  onClose: () => void;
  onUpdateQty: (productId: string, qty: number) => void;
  onSaveForLater: (productId: string) => void;
  onMoveToCart: (item: ProductItem) => void;
  onAddProduct: (item: ProductItem) => void;
  onApplyCoupon: (code: string) => void;
  onSelectAddress: (id: string) => void;
  onOpenAddressModal: () => void;
  onPlaceOrder: (opts: {
    paymentMode: 'UPI' | 'COD';
    paymentLabel: string;
    instructions: string;
    deliveryPref: 'express' | 'scheduled';
    tipInr: number;
  }) => Promise<BuyerOrderDetail | null>;
  onRequireLogin: () => void;
  onTrackOrder: (orderId: string) => void;
}) {
  const [couponInput, setCouponInput] = useState(couponCode);
  const [showCoupons, setShowCoupons] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('COD');
  const [deliveryPref, setDeliveryPref] = useState<'express' | 'scheduled'>('express');
  const [instruction, setInstruction] = useState('Call upon arrival');
  const [customNote, setCustomNote] = useState('');
  const [tipInr, setTipInr] = useState(0);
  const [placing, setPlacing] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [placedOrder, setPlacedOrder] = useState<BuyerOrderDetail | null>(null);

  const fbtAddons = useMemo(() => {
    const inCart = new Set(cart.items.map((i) => i.productId));
    return allProducts.filter((p) => !inCart.has(p.id) && p.availableQty > 0 && p.sellingPriceInr <= 100).slice(0, 6);
  }, [allProducts, cart.items]);

  const itemTotal = cart.bill.itemTotalInr;
  const quoted = cart.bill.freeDeliveryAboveInr != null;
  const freeThreshold = cart.bill.freeDeliveryAboveInr ?? 0;
  const freeRemaining =
    cart.bill.freeDeliveryRemainingInr ?? Math.max(0, Math.round((freeThreshold - itemTotal) * 100) / 100);
  const progressPct = freeThreshold > 0 ? Math.min(100, Math.round((itemTotal / freeThreshold) * 100)) : 100;

  async function handleCheckout() {
    if (!isAuthenticated) {
      onRequireLogin();
      return;
    }
    setPlacing(true);
    setPayError(null);
    try {
      const apiMode: 'UPI' | 'COD' = paymentMethod === 'COD' ? 'COD' : 'UPI';
      const note = customNote.trim() ? `${instruction} (${customNote.trim()})` : instruction;
      const order = await onPlaceOrder({
        paymentMode: apiMode,
        paymentLabel: paymentMethod,
        instructions: note,
        deliveryPref,
        tipInr,
      });
      if (order) setPlacedOrder(order);
    } catch (e) {
      setPayError(e instanceof Error ? e.message : 'Payment or checkout failed. Please retry.');
    } finally {
      setPlacing(false);
    }
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={() => {
        setPlacedOrder(null);
        onClose();
      }}
    >
      <View style={styles.modalWrap}>
        <View style={styles.modalHeader}>
          <Text style={styles.modalTitle}>{placedOrder ? 'Order Confirmed' : 'Your Cart & Checkout'}</Text>
          <TouchableOpacity
            onPress={() => {
              setPlacedOrder(null);
              onClose();
            }}
          >
            <Text style={styles.closeText}>Close</Text>
          </TouchableOpacity>
        </View>

        {placedOrder ? (
          <ScrollView contentContainerStyle={s.successWrap}>
            <View style={s.successCircle}>
              <Ionicons name="checkmark" size={44} color="#FFFFFF" />
            </View>
            <Text style={s.successTitle}>Order Placed Successfully!</Text>
            <Text style={s.successSub}>
              Order #{placedOrder.orderNumber} • Arriving in ~{placedOrder.slaTargetMinutes} mins
            </Text>

            <View style={[styles.card, { width: '100%', marginTop: 18 }]}>
              <Text style={s.secHead}>Payment Status</Text>
              <Text style={styles.muted}>
                {placedOrder.paymentMode} • {placedOrder.paymentStatus.toUpperCase()} • ₹{placedOrder.bill.grandTotalInr}
              </Text>
              <Text style={[s.secHead, { marginTop: 10 }]}>Delivery Address</Text>
              <Text style={styles.muted}>{placedOrder.deliveryAddressSummary ?? 'Selected Delivery Location'}</Text>
              <Text style={[s.secHead, { marginTop: 10 }]}>Items ({placedOrder.lines.length})</Text>
              {placedOrder.lines.map((l) => (
                <Text key={l.id} style={styles.muted}>
                  • {l.name} × {l.qty} (₹{l.unitPriceInr * l.qty})
                </Text>
              ))}
            </View>

            <TouchableOpacity
              style={[styles.primaryBtn, { width: '100%', marginTop: 10 }]}
              onPress={() => {
                const oid = placedOrder.id;
                setPlacedOrder(null);
                onClose();
                onTrackOrder(oid);
              }}
            >
              <Text style={styles.primaryBtnText}>Track Live Order</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.secondaryBtn, { width: '100%', marginTop: 10 }]}
              onPress={() => {
                setPlacedOrder(null);
                onClose();
              }}
            >
              <Text style={styles.secondaryBtnText}>Continue Shopping</Text>
            </TouchableOpacity>
          </ScrollView>
        ) : cart.items.length === 0 ? (
          <ScrollView contentContainerStyle={{ padding: 14 }}>
            <EmptyState
              icon="cart-outline"
              title="Your cart is empty"
              subtitle="Add fresh groceries and daily essentials for rapid doorstep delivery."
              actionLabel="Browse Products"
              onAction={onClose}
            />

            {savedForLater.length > 0 ? (
              <View style={styles.card}>
                <Text style={s.secHead}>Saved For Later ({savedForLater.length})</Text>
                {savedForLater.map((item) => (
                  <View key={item.id} style={s.savedRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontWeight: '700', color: COLORS.text }}>{item.name}</Text>
                      <Text style={styles.muted}>₹{item.sellingPriceInr} • {item.packSize}</Text>
                    </View>
                    <TouchableOpacity style={styles.secondaryBtn} onPress={() => onMoveToCart(item)}>
                      <Text style={styles.secondaryBtnText}>Move to Cart</Text>
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            ) : null}
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
            {/* Fulfilling Dark Store Badge */}
            {storeLabel ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  backgroundColor: COLORS.primaryLight,
                  borderRadius: RADIUS.sm,
                  paddingHorizontal: 10,
                  paddingVertical: 7,
                  marginBottom: 10,
                  borderWidth: 1,
                  borderColor: '#BFE0FA',
                }}
              >
                <Ionicons name="storefront-outline" size={15} color={COLORS.primaryDark} />
                <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.primaryDark, flex: 1 }} numberOfLines={1}>
                  Fulfilled by: {storeLabel}
                </Text>
              </View>
            ) : null}

            {/* Free Delivery Progress */}
            {quoted && <View style={s.freeBarCard}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Ionicons
                  name={freeRemaining === 0 ? 'checkmark-circle' : 'bicycle-outline'}
                  size={18}
                  color={freeRemaining === 0 ? COLORS.success : COLORS.primary}
                />
                <Text style={s.freeBarText}>
                  {freeRemaining === 0
                    ? 'Yay! You unlocked FREE delivery on this order!'
                    : `Add ₹${freeRemaining} more for FREE delivery`}
                </Text>
              </View>
              <View style={s.track}>
                <View style={[s.fill, { width: `${progressPct}%`, backgroundColor: freeRemaining === 0 ? COLORS.success : COLORS.primary }]} />
              </View>
            </View>}

            {cart.removedNotices.map((n, i) => (
              <View key={`rem-${i}`} style={styles.warnBox}>
                <Text style={styles.warnText}>{n}</Text>
              </View>
            ))}

            {/* Cart Items */}
            <View style={styles.card}>
              <Text style={s.secHead}>Delivery in {slaMinutes} mins ({cart.items.length} items)</Text>
              {cart.items.map((item) => (
                <View key={item.productId} style={s.itemRow}>
                  {item.images[0] ? (
                    <Image source={{ uri: item.images[0] }} style={s.thumb} />
                  ) : (
                    <View style={s.thumb} />
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={s.itemName} numberOfLines={2}>{item.name}</Text>
                    <Text style={styles.muted}>{item.packSize ?? 'Unit'} • ₹{item.unitPriceInr}</Text>
                    <TouchableOpacity onPress={() => onSaveForLater(item.productId)}>
                      <Text style={s.saveLater}>Save for later</Text>
                    </TouchableOpacity>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 6 }}>
                    <View style={s.stepper}>
                      <TouchableOpacity onPress={() => onUpdateQty(item.productId, item.qty - 1)}>
                        <Text style={s.stepBtn}>−</Text>
                      </TouchableOpacity>
                      <Text style={s.stepVal}>{item.qty}</Text>
                      <TouchableOpacity onPress={() => onUpdateQty(item.productId, item.qty + 1)}>
                        <Text style={s.stepBtn}>+</Text>
                      </TouchableOpacity>
                    </View>
                    <Text style={s.lineTotal}>₹{item.lineTotalInr}</Text>
                  </View>
                </View>
              ))}
            </View>

            {/* Quick Add-ons */}
            {fbtAddons.length > 0 ? (
              <View style={{ marginBottom: 12 }}>
                <Text style={[s.secHead, { marginBottom: 8 }]}>Before You Checkout</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                  {fbtAddons.map((p) => (
                    <View key={p.id} style={s.addonCard}>
                      {p.images[0] ? <Image source={{ uri: p.images[0] }} style={s.addonImg} /> : null}
                      <Text style={s.addonName} numberOfLines={1}>{p.name}</Text>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                        <Text style={{ fontWeight: '800', fontSize: 12 }}>₹{p.sellingPriceInr}</Text>
                        <TouchableOpacity style={s.miniAdd} onPress={() => onAddProduct(p)}>
                          <Text style={s.miniAddTxt}>+ ADD</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}
                </ScrollView>
              </View>
            ) : null}

            {/* Coupons */}
            <View style={styles.card}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <Text style={s.secHead}>Offers & Coupons</Text>
                <TouchableOpacity onPress={() => setShowCoupons((v) => !v)}>
                  <Text style={styles.closeText}>{showCoupons ? 'Hide Offers' : 'View All Offers'}</Text>
                </TouchableOpacity>
              </View>

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TextInput
                  style={[styles.input, { flex: 1, marginBottom: 0 }]}
                  value={couponInput}
                  onChangeText={setCouponInput}
                  autoCapitalize="characters"
                  placeholder="Enter coupon code"
                  placeholderTextColor={COLORS.textSecondary}
                />
                <TouchableOpacity
                  style={[styles.primaryBtn, { paddingHorizontal: 18 }]}
                  onPress={() => onApplyCoupon(couponInput.trim().toUpperCase())}
                >
                  <Text style={styles.primaryBtnText}>Apply</Text>
                </TouchableOpacity>
              </View>

              {cart.couponCode ? (
                <View style={s.appliedRow}>
                  <Text style={s.appliedTxt}>✓ Coupon {cart.couponCode} applied! Saving ₹{cart.bill.discountInr}</Text>
                  <TouchableOpacity
                    onPress={() => {
                      setCouponInput('');
                      onApplyCoupon('');
                    }}
                  >
                    <Text style={{ color: COLORS.error, fontSize: 12, fontWeight: '700' }}>Remove</Text>
                  </TouchableOpacity>
                </View>
              ) : null}

              {showCoupons ? (
                <View style={{ marginTop: 10, gap: 8 }}>
                  {coupons.length === 0 ? (
                    <Text style={styles.muted}>No active coupons for this store right now.</Text>
                  ) : (
                    coupons.map((c) => {
                    const eligible = itemTotal >= c.minOrderInr;
                    return (
                      <TouchableOpacity
                        key={c.code}
                        style={[s.couponCard, !eligible && { opacity: 0.6 }]}
                        onPress={() => {
                          if (!eligible) return;
                          setCouponInput(c.code);
                          onApplyCoupon(c.code);
                          setShowCoupons(false);
                        }}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={s.couponCode}>{c.code} • <Text style={{ color: COLORS.primary }}>{c.tag}</Text></Text>
                          <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.text }}>{c.title}</Text>
                          <Text style={styles.muted}>
                            {eligible ? c.description : `Add ₹${c.minOrderInr - itemTotal} more to unlock`}
                          </Text>
                        </View>
                        <Text style={{ fontWeight: '800', color: eligible ? COLORS.primary : COLORS.textSecondary, fontSize: 12 }}>
                          {eligible ? 'APPLY' : 'LOCKED'}
                        </Text>
                      </TouchableOpacity>
                    );
                    })
                  )}
                </View>
              ) : null}
            </View>

            {/* Delivery Address & Instructions */}
            <View style={styles.card}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <Text style={s.secHead}>Delivery Address</Text>
                <TouchableOpacity onPress={onOpenAddressModal}>
                  <Text style={styles.closeText}>+ Add / Manage</Text>
                </TouchableOpacity>
              </View>

              {addresses.length === 0 ? (
                <Text style={styles.muted}>Delivering to your current selected GPS location (or add a saved address).</Text>
              ) : (
                addresses.map((addr) => {
                  const active = addr.id === selectedAddressId;
                  return (
                    <TouchableOpacity
                      key={addr.id}
                      style={[s.addrPick, active && s.addrPickActive]}
                      onPress={() => onSelectAddress(addr.id)}
                    >
                      <Ionicons
                        name={active ? 'radio-button-on' : 'radio-button-off'}
                        size={18}
                        color={active ? COLORS.primary : COLORS.textSecondary}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontWeight: '800', fontSize: 13, color: COLORS.text }}>
                          {addr.label} • {addr.receiverName}
                        </Text>
                        <Text style={styles.muted} numberOfLines={2}>
                          {addr.flatFloor}, {addr.addressLine} ({addr.pincode})
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })
              )}

              <Text style={[s.subLabel, { marginTop: 12 }]}>Delivery Speed</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
                {(
                  [
                    ['express', `Express (${slaMinutes} mins)`],
                    ['scheduled', 'Scheduled Slot'],
                  ] as const
                ).map(([k, label]) => (
                  <TouchableOpacity
                    key={k}
                    style={[s.prefChip, deliveryPref === k && s.prefChipActive]}
                    onPress={() => setDeliveryPref(k)}
                  >
                    <Text style={[s.prefTxt, deliveryPref === k && { color: COLORS.primaryDark }]}>{label}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={[s.subLabel, { marginTop: 12 }]}>Delivery Instructions</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginTop: 6 }}>
                {INSTRUCTIONS_PRESETS.map((ins) => (
                  <TouchableOpacity
                    key={ins}
                    style={[s.prefChip, instruction === ins && s.prefChipActive]}
                    onPress={() => setInstruction(ins)}
                  >
                    <Text style={[s.prefTxt, instruction === ins && { color: COLORS.primaryDark }]}>{ins}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
              <TextInput
                style={[styles.input, { marginTop: 8, marginBottom: 0 }]}
                value={customNote}
                onChangeText={setCustomNote}
                placeholder="Floor / Gate / Landmark note (optional)"
                placeholderTextColor={COLORS.textSecondary}
              />
            </View>

            {/* Tip Rider */}
            <View style={styles.card}>
              <Text style={s.secHead}>Tip Your Delivery Partner</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                {[0, 10, 20, 30, 50].map((t) => (
                  <TouchableOpacity
                    key={t}
                    style={[s.prefChip, tipInr === t && s.prefChipActive]}
                    onPress={() => setTipInr(t)}
                  >
                    <Text style={[s.prefTxt, tipInr === t && { color: COLORS.primaryDark }]}>
                      {t === 0 ? 'No Tip' : `₹${t}`}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {/* Payment Method */}
            <View style={styles.card}>
              <Text style={s.secHead}>Payment Method</Text>
              {(
                [
                  ['COD', 'Cash on Delivery', 'cash-outline', true],
                  ['UPI', 'UPI — Unavailable (Gateway Setup Pending)', 'flash-outline', false],
                  ['CARD', 'Credit / Debit Card — Unavailable', 'card-outline', false],
                  ['NETBANKING', 'Net Banking — Unavailable', 'business-outline', false],
                  ['WALLET', `ORBIT Wallet (₹${walletBalanceInr}) — Unavailable`, 'wallet-outline', false],
                ] as const
              ).map(([key, label, icon, enabled]) => (
                <TouchableOpacity
                  key={key}
                  disabled={!enabled}
                  style={[
                    s.payRow,
                    paymentMethod === key && s.payRowActive,
                    !enabled && { opacity: 0.45 },
                  ]}
                  onPress={() => enabled && setPaymentMethod(key)}
                >
                  <Ionicons name={icon} size={19} color={paymentMethod === key ? COLORS.primary : COLORS.textSecondary} />
                  <Text style={[s.payTxt, paymentMethod === key && { color: COLORS.primaryDark, fontWeight: '800' }]}>
                    {label}
                  </Text>
                  <Ionicons
                    name={paymentMethod === key ? 'checkmark-circle' : 'ellipse-outline'}
                    size={19}
                    color={paymentMethod === key ? COLORS.primary : COLORS.textSecondary}
                  />
                </TouchableOpacity>
              ))}
            </View>

            {/* Bill Breakdown */}
            <View style={styles.card}>
              <Text style={s.secHead}>Bill Details</Text>
              <BillLine label="Item Total" val={`₹${cart.bill.itemTotalInr}`} />
              {quoted ? <>
              {cart.bill.discountInr > 0 ? (
                <BillLine label="Coupon / Promo Discount" val={`-₹${cart.bill.discountInr}`} green />
              ) : null}
              <BillLine
                label="Delivery Fee"
                val={cart.bill.deliveryFeeInr === 0 ? 'FREE' : `₹${cart.bill.deliveryFeeInr}`}
                green={cart.bill.deliveryFeeInr === 0}
              />
              <BillLine label="Handling Charge" val={`₹${cart.bill.handlingFeeInr}`} />
              {cart.bill.smallCartFeeInr > 0 ? (
                <BillLine label="Small Cart Fee" val={`₹${cart.bill.smallCartFeeInr}`} />
              ) : null}
              {tipInr > 0 ? <BillLine label="Rider Tip" val={`₹${tipInr}`} /> : null}
              <BillLine label="Taxes & Charges" val={`₹${cart.bill.taxInr}`} />
              <View style={s.totalRow}>
                <Text style={s.totalLabel}>To Pay</Text>
                <Text style={s.totalVal}>₹{quoted ? cart.bill.grandTotalInr + tipInr : itemTotal}</Text>
              </View>
              </> : <Text style={styles.muted}>Delivery fees and offers appear after your cart is verified.</Text>}
            </View>

            {payError ? (
              <View style={styles.dangerBtn}>
                <Text style={styles.dangerBtnText}>{payError}</Text>
              </View>
            ) : null}
          </ScrollView>
        )}

        {/* Sticky Place Order Footer */}
        {!placedOrder && cart.items.length > 0 ? (
          <View style={s.footer}>
            <View>
              <Text style={{ fontSize: 18, fontWeight: '900', color: COLORS.text }}>
                ₹{quoted ? cart.bill.grandTotalInr + tipInr : itemTotal}
              </Text>
              <Text style={styles.muted}>{quoted ? paymentMethod + ' • Total payable' : 'Item subtotal'}</Text>
            </View>
            <TouchableOpacity
              style={[styles.successBtn, { paddingHorizontal: 24 }]}
              onPress={handleCheckout}
              disabled={placing}
            >
              {placing ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.primaryBtnText}>
                  {isAuthenticated ? (quoted ? 'Place Order' : 'Refresh total') : 'Login to Checkout'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

function BillLine({ label, val, green }: { label: string; val: string; green?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 }}>
      <Text style={styles.muted}>{label}</Text>
      <Text style={{ fontSize: 13, fontWeight: '700', color: green ? COLORS.success : COLORS.text }}>{val}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  freeBarCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  freeBarText: { fontSize: 12, fontWeight: '700', color: COLORS.text, flex: 1 },
  track: { height: 6, backgroundColor: '#EAEEF4', borderRadius: 3, marginTop: 8, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3 },
  secHead: { fontSize: 14, fontWeight: '800', color: COLORS.text },
  subLabel: { fontSize: 12, fontWeight: '700', color: COLORS.textSecondary },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  thumb: { width: 52, height: 52, borderRadius: RADIUS.sm, backgroundColor: '#F3F5F8' },
  itemName: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  saveLater: { fontSize: 11, fontWeight: '700', color: COLORS.primary, marginTop: 3 },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 8,
    paddingVertical: 4,
    gap: 10,
  },
  stepBtn: { color: '#FFFFFF', fontWeight: '900', fontSize: 15 },
  stepVal: { color: '#FFFFFF', fontWeight: '800', fontSize: 12 },
  lineTotal: { fontSize: 13, fontWeight: '800', color: COLORS.text },
  savedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  addonCard: {
    width: 130,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
    padding: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  addonImg: { width: '100%', height: 64, borderRadius: RADIUS.sm, marginBottom: 5 },
  addonName: { fontSize: 11, fontWeight: '700', color: COLORS.text },
  miniAdd: {
    borderWidth: 1,
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primaryLight,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  miniAddTxt: { fontSize: 10, fontWeight: '800', color: COLORS.primaryDark },
  appliedRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
    backgroundColor: COLORS.successLight,
    padding: 8,
    borderRadius: RADIUS.sm,
  },
  appliedTxt: { fontSize: 12, fontWeight: '700', color: COLORS.success, flex: 1 },
  couponCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
    gap: 8,
  },
  couponCode: { fontSize: 12, fontWeight: '900', color: COLORS.text },
  addrPick: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 6,
  },
  addrPickActive: { borderColor: COLORS.primary, backgroundColor: COLORS.primaryLight },
  prefChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
  },
  prefChipActive: { borderColor: COLORS.primary, backgroundColor: COLORS.primaryLight },
  prefTxt: { fontSize: 12, fontWeight: '700', color: COLORS.text },
  payRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginTop: 8,
  },
  payRowActive: { borderColor: COLORS.primary, backgroundColor: COLORS.primaryLight },
  payTxt: { flex: 1, fontSize: 13, fontWeight: '600', color: COLORS.text },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 10,
    marginTop: 6,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  totalLabel: { fontSize: 15, fontWeight: '900', color: COLORS.text },
  totalVal: { fontSize: 17, fontWeight: '900', color: COLORS.text },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  successWrap: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 20 },
  successCircle: {
    width: 82,
    height: 82,
    borderRadius: 41,
    backgroundColor: COLORS.success,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  successTitle: { fontSize: 22, fontWeight: '900', color: COLORS.text },
  successSub: { fontSize: 13, color: COLORS.textSecondary, marginTop: 4, textAlign: 'center' },
});

import React, { useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { EmptyState } from '../components/EmptyState';
import { ProductCard } from '../components/ProductCard';
import { BRAND_CONFIG } from '../config/brand';
import { COLORS, RADIUS, styles } from '../theme';
import {
  BuyerAddress,
  BuyerProfile,
  BuyerWallet,
  CouponOffer,
  ProductItem,
  SupportTicket,
} from '../types';

type SubView =
  | null
  | 'edit_profile'
  | 'wishlist'
  | 'wallet'
  | 'rewards'
  | 'membership'
  | 'coupons'
  | 'support'
  | 'settings';

const FAQS = [
  { q: 'How is delivery ETA calculated?', a: 'ETA is dynamically calculated from the real haversine distance between your selected location and our nearest active dark store (DS-IDR-01 Vijay Nagar).' },
  { q: 'What is the free delivery threshold?', a: `Orders above ₹${BRAND_CONFIG.freeDeliveryThresholdInr} qualify for free delivery.` },
  { q: 'How do refunds work for cancelled orders?', a: 'Wallet refunds are instant. UPI/Card refunds settle to your original payment method within 2–4 business days.' },
  { q: 'What if an item is missing or damaged?', a: 'Open Orders -> View Details -> Report an Issue within 48 hours of delivery for instant review.' },
];

export function AccountScreen({
  isAuthenticated,
  profile,
  wallet,
  addresses,
  wishlist,
  loyaltyPoints,
  membershipActive,
  supportTickets,
  coupons,
  qtyFor,
  onRequireLogin,
  onSaveProfile,
  onToggleLanguage,
  onOpenAddresses,
  onOpenNotifications,
  onOpenOrders,
  onOpenProduct,
  onAdd,
  onInc,
  onDec,
  onToggleWishlist,
  onToggleMembership,
  onCreateTicket,
  onDeleteAccount,
  onLogout,
  onCopyCoupon,
}: {
  isAuthenticated: boolean;
  profile: BuyerProfile | null;
  wallet: BuyerWallet | null;
  addresses: BuyerAddress[];
  wishlist: ProductItem[];
  loyaltyPoints: number;
  membershipActive: boolean;
  supportTickets: SupportTicket[];
  coupons: CouponOffer[];
  qtyFor: (id: string) => number;
  onRequireLogin: () => void;
  onSaveProfile: (name: string, email: string) => Promise<void>;
  onToggleLanguage: (lang: 'en' | 'hi') => void;
  onOpenAddresses: () => void;
  onOpenNotifications: () => void;
  onOpenOrders: () => void;
  onOpenProduct: (p: ProductItem) => void;
  onAdd: (p: ProductItem) => void;
  onInc: (p: ProductItem) => void;
  onDec: (p: ProductItem) => void;
  onToggleWishlist: (p: ProductItem) => void;
  onToggleMembership: (active: boolean) => void;
  onCreateTicket: (category: string, subject: string, description: string) => void;
  onDeleteAccount: () => Promise<void>;
  onLogout: () => void;
  onCopyCoupon: (code: string) => void;
}) {
  const [sub, setSub] = useState<SubView>(null);
  const [editName, setEditName] = useState(profile?.name ?? '');
  const [editEmail, setEditEmail] = useState(profile?.email ?? '');
  const [tktCategory, setTktCategory] = useState('Orders');
  const [tktSubject, setTktSubject] = useState('');
  const [tktDesc, setTktDesc] = useState('');
  const [pushOn, setPushOn] = useState(profile?.notifyPush ?? true);
  const [smsOn, setSmsOn] = useState(profile?.notifySms ?? true);

  const wishlistIds = new Set(wishlist.map((w) => w.id));

  return (
    <ScrollView style={styles.root} contentContainerStyle={{ padding: 14, paddingBottom: 110 }}>
      {/* Profile Header */}
      <View style={s.profileCard}>
        <View style={s.avatar}>
          <Ionicons name="person" size={28} color={COLORS.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.name}>
            {isAuthenticated ? profile?.name || 'ORBIT Buyer' : 'Guest Shopper'}
          </Text>
          <Text style={styles.muted}>
            {isAuthenticated ? profile?.phoneMasked : 'Sign in for wallet, rewards & saved addresses'}
          </Text>
          {membershipActive ? (
            <View style={s.passBadge}>
              <Text style={s.passTxt}>ORBIT PASS ACTIVE</Text>
            </View>
          ) : null}
        </View>
        {isAuthenticated ? (
          <TouchableOpacity
            style={styles.secondaryBtn}
            onPress={() => {
              setEditName(profile?.name ?? '');
              setEditEmail(profile?.email ?? '');
              setSub('edit_profile');
            }}
          >
            <Text style={styles.secondaryBtnText}>Edit</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity style={styles.primaryBtn} onPress={onRequireLogin}>
            <Text style={styles.primaryBtnText}>Login</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Quick Stats */}
      <View style={s.statGrid}>
        <TouchableOpacity style={s.statTile} onPress={() => setSub('wallet')}>
          <Ionicons name="wallet-outline" size={20} color={COLORS.primary} />
          <Text style={s.statVal}>₹{wallet?.balanceInr ?? 0}</Text>
          <Text style={styles.muted}>Wallet</Text>
        </TouchableOpacity>
        <TouchableOpacity style={s.statTile} onPress={() => setSub('rewards')}>
          <Ionicons name="gift-outline" size={20} color={COLORS.success} />
          <Text style={s.statVal}>{loyaltyPoints}</Text>
          <Text style={styles.muted}>Points</Text>
        </TouchableOpacity>
        <TouchableOpacity style={s.statTile} onPress={() => setSub('wishlist')}>
          <Ionicons name="heart-outline" size={20} color={COLORS.error} />
          <Text style={s.statVal}>{wishlist.length}</Text>
          <Text style={styles.muted}>Wishlist</Text>
        </TouchableOpacity>
      </View>

      {/* Menu List */}
      <View style={styles.card}>
        <MenuRow icon="receipt-outline" label="My Orders & Reorder" onPress={onOpenOrders} />
        <MenuRow icon="location-outline" label={`Saved Addresses (${addresses.length})`} onPress={onOpenAddresses} />
        <MenuRow icon="heart-outline" label={`Wishlist (${wishlist.length})`} onPress={() => setSub('wishlist')} />
        <MenuRow icon="wallet-outline" label="Wallet & Transaction History" onPress={() => setSub('wallet')} />
        <MenuRow icon="trophy-outline" label="Rewards & Referral" onPress={() => setSub('rewards')} />
        <MenuRow icon="pricetag-outline" label="Coupons & Offers Wallet" onPress={() => setSub('coupons')} />
        <MenuRow icon="sparkles-outline" label="ORBIT Pass Membership" onPress={() => setSub('membership')} />
        <MenuRow icon="notifications-outline" label="Notification Centre" onPress={onOpenNotifications} />
        <MenuRow icon="help-buoy-outline" label="Help Centre & Support Tickets" onPress={() => setSub('support')} />
        <MenuRow icon="settings-outline" label="Settings, Language & Privacy" onPress={() => setSub('settings')} last />
      </View>

      {isAuthenticated ? (
        <TouchableOpacity style={styles.dangerBtn} onPress={onLogout}>
          <Text style={styles.dangerBtnText}>Log Out</Text>
        </TouchableOpacity>
      ) : null}

      {/* Sub-view Modal */}
      <Modal visible={sub !== null} animationType="slide" onRequestClose={() => setSub(null)}>
        <View style={styles.modalWrap}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>
              {sub === 'edit_profile'
                ? 'Edit Profile'
                : sub === 'wishlist'
                  ? 'My Wishlist'
                  : sub === 'wallet'
                    ? 'ORBIT Wallet'
                    : sub === 'rewards'
                      ? 'Rewards & Loyalty'
                      : sub === 'membership'
                        ? 'ORBIT Pass'
                        : sub === 'coupons'
                          ? 'Available Coupons'
                          : sub === 'support'
                            ? 'Help Centre & Support'
                            : 'Settings & Privacy'}
            </Text>
            <TouchableOpacity onPress={() => setSub(null)}>
              <Text style={styles.closeText}>Close</Text>
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 60 }}>
            {sub === 'edit_profile' ? (
              <View style={styles.card}>
                <Text style={s.label}>Full Name</Text>
                <TextInput style={styles.input} value={editName} onChangeText={setEditName} placeholder="Full Name" />
                <Text style={s.label}>Email Address</Text>
                <TextInput style={styles.input} value={editEmail} onChangeText={setEditEmail} keyboardType="email-address" autoCapitalize="none" placeholder="Email" />
                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={async () => {
                    await onSaveProfile(editName.trim(), editEmail.trim());
                    setSub(null);
                  }}
                >
                  <Text style={styles.primaryBtnText}>Save Changes</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {sub === 'wishlist' ? (
              wishlist.length === 0 ? (
                <EmptyState icon="heart-outline" title="Your wishlist is empty" subtitle="Tap the heart icon on any product to save it here." />
              ) : (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
                  {wishlist.map((item) => (
                    <ProductCard
                      key={item.id}
                      item={item}
                      qty={qtyFor(item.id)}
                      isWishlisted={wishlistIds.has(item.id)}
                      onPress={() => {
                        setSub(null);
                        onOpenProduct(item);
                      }}
                      onAdd={() => onAdd(item)}
                      onInc={() => onInc(item)}
                      onDec={() => onDec(item)}
                      onToggleWishlist={() => onToggleWishlist(item)}
                    />
                  ))}
                </View>
              )
            ) : null}

            {sub === 'wallet' ? (
              <View>
                <View style={[s.heroBox, { backgroundColor: COLORS.primary }]}>
                  <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 12, fontWeight: '700' }}>AVAILABLE BALANCE</Text>
                  <Text style={{ color: '#FFFFFF', fontSize: 32, fontWeight: '900', marginTop: 4 }}>₹{wallet?.balanceInr ?? 0}</Text>
                  <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 12, marginTop: 4 }}>
                    Includes refund credits & promotional wallet balance
                  </Text>
                </View>
                <Text style={[styles.sectionTitle, { marginBottom: 8 }]}>Transaction History</Text>
                {(wallet?.ledger ?? []).length === 0 ? (
                  <EmptyState icon="wallet-outline" title="No wallet transactions yet" subtitle="Refunds and wallet credits will appear here." />
                ) : (
                  wallet!.ledger.map((tx) => (
                    <View key={tx.id} style={styles.card}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                        <Text style={{ fontWeight: '800', color: COLORS.text }}>{tx.description}</Text>
                        <Text style={{ fontWeight: '900', color: tx.txType === 'credit' ? COLORS.success : COLORS.error }}>
                          {tx.txType === 'credit' ? '+' : '-'}₹{tx.amountInr}
                        </Text>
                      </View>
                      <Text style={styles.muted}>{new Date(tx.createdAt).toLocaleString()}</Text>
                    </View>
                  ))
                )}
              </View>
            ) : null}

            {sub === 'rewards' ? (
              <View>
                <View style={[s.heroBox, { backgroundColor: COLORS.success }]}>
                  <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 12, fontWeight: '700' }}>LOYALTY POINTS</Text>
                  <Text style={{ color: '#FFFFFF', fontSize: 32, fontWeight: '900', marginTop: 4 }}>{loyaltyPoints} pts</Text>
                  <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 12, marginTop: 4 }}>
                    Earn 1 point per ₹10 spent • Refer friends with code INDORE-VIP
                  </Text>
                </View>
                <View style={styles.card}>
                  <Text style={{ fontWeight: '800', fontSize: 14, color: COLORS.text }}>Refer & Earn ₹50</Text>
                  <Text style={[styles.muted, { marginTop: 4 }]}>Share code INDORE-VIP with friends. They get 20% OFF and you earn 50 loyalty points on their first order.</Text>
                </View>
              </View>
            ) : null}

            {sub === 'membership' ? (
              <View style={styles.card}>
                <Text style={{ fontSize: 18, fontWeight: '900', color: COLORS.text }}>ORBIT Pass • ₹99 / month</Text>
                <Text style={[styles.muted, { marginTop: 6, lineHeight: 19 }]}>
                  • Free delivery on orders above ₹99 (normally ₹199){'\n'}
                  • Priority picking at Vijay Nagar Dark Store{'\n'}
                  • Exclusive member-only deals on Dairy & Produce
                </Text>
                <TouchableOpacity
                  style={[membershipActive ? styles.dangerBtn : styles.primaryBtn, { marginTop: 14 }]}
                  onPress={() => onToggleMembership(!membershipActive)}
                >
                  <Text style={membershipActive ? styles.dangerBtnText : styles.primaryBtnText}>
                    {membershipActive ? 'Cancel Membership' : 'Activate ORBIT Pass'}
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {sub === 'coupons' ? (
              coupons.length === 0 ? (
                <EmptyState icon="pricetag-outline" title="No active coupons" subtitle="Check back soon for new store offers." />
              ) : (
                coupons.map((c) => (
                <View key={c.code} style={styles.card}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ fontSize: 15, fontWeight: '900', color: COLORS.primaryDark }}>{c.code}</Text>
                    <TouchableOpacity
                      style={styles.secondaryBtn}
                      onPress={() => {
                        onCopyCoupon(c.code);
                        setSub(null);
                      }}
                    >
                      <Text style={styles.secondaryBtnText}>Use in Cart</Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={{ fontWeight: '700', color: COLORS.text, marginTop: 4 }}>{c.title}</Text>
                  <Text style={styles.muted}>{c.description}</Text>
                </View>
                ))
              )
            ) : null}

            {sub === 'support' ? (
              <View>
                <View style={styles.card}>
                  <Text style={s.label}>Frequently Asked Questions</Text>
                  {FAQS.map((f) => (
                    <View key={f.q} style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: COLORS.border }}>
                      <Text style={{ fontWeight: '800', fontSize: 13, color: COLORS.text }}>{f.q}</Text>
                      <Text style={[styles.muted, { marginTop: 3 }]}>{f.a}</Text>
                    </View>
                  ))}
                </View>

                <View style={styles.card}>
                  <Text style={s.label}>Create Support Ticket</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginVertical: 8 }}>
                    {['Orders', 'Payments', 'Refunds', 'Delivery', 'Account'].map((c) => (
                      <TouchableOpacity
                        key={c}
                        style={[s.chip, tktCategory === c && s.chipActive]}
                        onPress={() => setTktCategory(c)}
                      >
                        <Text style={[s.chipTxt, tktCategory === c && { color: '#FFFFFF' }]}>{c}</Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                  <TextInput style={styles.input} value={tktSubject} onChangeText={setTktSubject} placeholder="Subject *" />
                  <TextInput style={styles.input} value={tktDesc} onChangeText={setTktDesc} placeholder="Describe your issue *" multiline />
                  <TouchableOpacity
                    style={styles.primaryBtn}
                    onPress={() => {
                      if (!tktSubject.trim() || !tktDesc.trim()) return;
                      onCreateTicket(tktCategory, tktSubject.trim(), tktDesc.trim());
                      setTktSubject('');
                      setTktDesc('');
                    }}
                  >
                    <Text style={styles.primaryBtnText}>Submit Ticket</Text>
                  </TouchableOpacity>
                </View>

                {supportTickets.map((t) => (
                  <View key={t.id} style={styles.card}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      <Text style={{ fontWeight: '800', color: COLORS.text }}>{t.id} • {t.category}</Text>
                      <Text style={{ fontWeight: '800', color: COLORS.success, fontSize: 12 }}>{t.status}</Text>
                    </View>
                    <Text style={{ fontWeight: '700', color: COLORS.text, marginTop: 4 }}>{t.subject}</Text>
                    {t.messages.map((m, idx) => (
                      <Text key={idx} style={[styles.muted, { marginTop: 3 }]}>
                        {m.sender === 'user' ? 'You: ' : 'Support: '}
                        {m.text}
                      </Text>
                    ))}
                  </View>
                ))}
              </View>
            ) : null}

            {sub === 'settings' ? (
              <View>
                <View style={styles.card}>
                  <Text style={s.label}>App Language</Text>
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                    {(['en', 'hi'] as const).map((lang) => (
                      <TouchableOpacity
                        key={lang}
                        style={[s.chip, (profile?.preferredLanguage ?? 'en') === lang && s.chipActive]}
                        onPress={() => onToggleLanguage(lang)}
                      >
                        <Text style={[s.chipTxt, (profile?.preferredLanguage ?? 'en') === lang && { color: '#FFFFFF' }]}>
                          {lang === 'en' ? 'English' : 'हिन्दी (Hindi)'}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  <View style={s.switchRow}>
                    <Text style={{ fontWeight: '700', color: COLORS.text }}>Push Notifications</Text>
                    <Switch value={pushOn} onValueChange={setPushOn} />
                  </View>
                  <View style={s.switchRow}>
                    <Text style={{ fontWeight: '700', color: COLORS.text }}>SMS Order Alerts</Text>
                    <Switch value={smsOn} onValueChange={setSmsOn} />
                  </View>
                </View>

                <View style={styles.card}>
                  <Text style={s.label}>About {BRAND_CONFIG.appName}</Text>
                  <Text style={styles.muted}>Version 2.0.0 • Indore Hyperlocal Dark Store Network (DS-IDR-01)</Text>
                  <Text style={[styles.muted, { marginTop: 4 }]}>Support: {BRAND_CONFIG.supportEmail} • {BRAND_CONFIG.supportPhone}</Text>
                </View>

                {isAuthenticated ? (
                  <TouchableOpacity
                    style={styles.dangerBtn}
                    onPress={async () => {
                      await onDeleteAccount();
                      setSub(null);
                    }}
                  >
                    <Text style={styles.dangerBtnText}>Request DPDP Account Deletion</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}
          </ScrollView>
        </View>
      </Modal>
    </ScrollView>
  );
}

function MenuRow({
  icon,
  label,
  onPress,
  last,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  last?: boolean;
}) {
  return (
    <TouchableOpacity style={[s.menuRow, !last && s.menuBorder]} onPress={onPress}>
      <Ionicons name={icon} size={20} color={COLORS.primary} />
      <Text style={s.menuTxt}>{label}</Text>
      <Ionicons name="chevron-forward" size={18} color={COLORS.textSecondary} />
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  avatar: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: COLORS.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { fontSize: 17, fontWeight: '900', color: COLORS.text },
  passBadge: {
    alignSelf: 'flex-start',
    backgroundColor: COLORS.successLight,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADIUS.pill,
    marginTop: 4,
  },
  passTxt: { fontSize: 10, fontWeight: '800', color: COLORS.success },
  statGrid: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  statTile: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
    padding: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 3,
  },
  statVal: { fontSize: 16, fontWeight: '900', color: COLORS.text },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13 },
  menuBorder: { borderBottomWidth: 1, borderBottomColor: COLORS.border },
  menuTxt: { flex: 1, fontSize: 14, fontWeight: '700', color: COLORS.text },
  label: { fontSize: 13, fontWeight: '800', color: COLORS.text, marginBottom: 6 },
  heroBox: { borderRadius: RADIUS.lg, padding: 18, marginBottom: 14 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipTxt: { fontSize: 12, fontWeight: '700', color: COLORS.text },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 14,
    marginTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
});

import React, { useMemo, useState } from 'react';
import {
  Image,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { EmptyState } from '../components/EmptyState';
import { ProductCard } from '../components/ProductCard';
import { SkeletonCard } from '../components/SkeletonCard';
import { COLORS, RADIUS, styles } from '../theme';
import { CategoryItem, ProductItem, StoreMatch } from '../types';

const BANNERS = [
  {
    id: 'b1',
    bg: '#0F172A',
    pill: 'ORBIT INDORE • DS-IDR-01',
    title: 'Flat ₹50 OFF on ₹249+',
    sub: 'Use code INDORE50 • Live inventory from Vijay Nagar Dark Store',
    coupon: 'INDORE50',
  },
  {
    id: 'b2',
    bg: '#1677FF',
    pill: 'EXPRESS FULFILMENT',
    title: 'Free Delivery above ₹199',
    sub: 'Plus extra 10% OFF on daily essentials with SAVE10',
    coupon: 'SAVE10',
  },
  {
    id: 'b3',
    bg: '#15803D',
    pill: 'FRESH HARVEST',
    title: 'Farm Produce & Dairy',
    sub: 'Cold-chain packed every morning • Up to 28% OFF',
    coupon: 'WELCOME20',
  },
];

const FEATURED_BRANDS = ['Amul', 'Aashirvaad', 'Tata Sampann', 'Haldirams', 'Fortune', 'Sanchi', 'boAt', 'Dove'];

const SPECIAL_COLLECTIONS = [
  { id: 'c1', title: 'Morning Breakfast', sub: 'Milk, Bread, Eggs', icon: 'sunny-outline' as const, bg: '#FFF7ED', color: '#C2410C', query: 'Milk' },
  { id: 'c2', title: 'Indori Evening', sub: 'Sev, Chai, Snacks', icon: 'cafe-outline' as const, bg: '#EFF6FF', color: '#1D4ED8', query: 'Sev' },
  { id: 'c3', title: 'Home Essentials', sub: 'Cleaning & Kitchen', icon: 'home-outline' as const, bg: '#ECFDF5', color: '#047857', query: 'Detergent' },
  { id: 'c4', title: 'Quick Tech & Needs', sub: 'Cables, Bulbs, First Aid', icon: 'flash-outline' as const, bg: '#F5F3FF', color: '#6D28D9', query: 'boAt' },
];

export function HomeScreen({
  store,
  loading,
  refreshing,
  categories,
  allProducts,
  recentlyViewed,
  wishlistIds,
  qtyFor,
  onRefresh,
  onSelectCategory,
  onOpenSearchWithQuery,
  onOpenProduct,
  onAdd,
  onInc,
  onDec,
  onToggleWishlist,
  onJoinWaitlist,
  onChangeLocation,
}: {
  store: StoreMatch | null;
  loading: boolean;
  refreshing: boolean;
  categories: CategoryItem[];
  allProducts: ProductItem[];
  recentlyViewed: ProductItem[];
  wishlistIds: Set<string>;
  qtyFor: (id: string) => number;
  onRefresh: () => void;
  onSelectCategory: (catId: string) => void;
  onOpenSearchWithQuery: (q: string) => void;
  onOpenProduct: (item: ProductItem) => void;
  onAdd: (item: ProductItem) => void;
  onInc: (item: ProductItem) => void;
  onDec: (item: ProductItem) => void;
  onToggleWishlist: (item: ProductItem) => void;
  onJoinWaitlist: (phone: string, pincode: string) => Promise<void>;
  onChangeLocation: () => void;
}) {
  const [waitlistPhone, setWaitlistPhone] = useState('');
  const [waitlistPincode, setWaitlistPincode] = useState('452010');
  const [waitlistBusy, setWaitlistBusy] = useState(false);
  const sections = useMemo(() => {
    const deals = [...allProducts].filter((p) => p.discountPct >= 15).slice(0, 10);
    const bestsellers = allProducts.slice(0, 10);
    const frequent = allProducts.filter((p) =>
      ['Milk', 'Tomatoes', 'Onions', 'Bread', 'Atta', 'Butter', 'Curd'].some((k) => p.name.includes(k)),
    );
    const recommended = [...allProducts].sort((a, b) => b.discountPct - a.discountPct).slice(0, 10);
    const produce = allProducts.filter((p) => p.categoryName?.toLowerCase().includes('fruit'));
    const dairy = allProducts.filter((p) => p.categoryName?.toLowerCase().includes('dairy'));
    const snacks = allProducts.filter(
      (p) => p.categoryName?.toLowerCase().includes('snack') || p.categoryName?.toLowerCase().includes('drink'),
    );
    const personal = allProducts.filter(
      (p) => p.categoryName?.toLowerCase().includes('personal') || p.categoryName?.toLowerCase().includes('bath'),
    );
    const household = allProducts.filter(
      (p) => p.categoryName?.toLowerCase().includes('household') || p.categoryName?.toLowerCase().includes('kitchen'),
    );
    const beauty = allProducts.filter(
      (p) => p.categoryName?.toLowerCase().includes('beauty') || p.categoryName?.toLowerCase().includes('health'),
    );
    const electronics = allProducts.filter((p) => p.categoryName?.toLowerCase().includes('electronic'));
    const trending = [...allProducts].slice(12, 22);
    const newArrivals = [...allProducts].slice(-10).reverse();
    const sponsored = allProducts.filter((p) => ['Amul', 'boAt', 'Aashirvaad', 'Tata Sampann'].includes(p.brand ?? '')).slice(0, 8);

    return {
      deals,
      bestsellers,
      frequent,
      recommended,
      produce,
      dairy,
      snacks,
      personal,
      household,
      beauty,
      electronics,
      trending,
      newArrivals,
      sponsored,
    };
  }, [allProducts]);

  if (!loading && !store) {
    return (
      <ScrollView style={styles.root} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 20 }}>
        <EmptyState
          icon="location-outline"
          title="We’re not in your area yet"
          subtitle="Select a serviceable Indore location (e.g. Vijay Nagar 452010) or enter your mobile number to join the launch waitlist."
          actionLabel="Change Delivery Location"
          onAction={onChangeLocation}
        />
        <View style={[styles.card, { marginTop: 12 }]}>
          <Text style={[styles.sectionTitle, { fontSize: 14, marginBottom: 8 }]}>Notify Me When Available</Text>
          <TextInput
            style={styles.input}
            value={waitlistPhone}
            onChangeText={setWaitlistPhone}
            keyboardType="phone-pad"
            maxLength={13}
            placeholder="Mobile number (+919876543210)"
            placeholderTextColor={COLORS.textSecondary}
          />
          <TextInput
            style={styles.input}
            value={waitlistPincode}
            onChangeText={setWaitlistPincode}
            keyboardType="number-pad"
            maxLength={6}
            placeholder="Pincode (e.g. 452010)"
            placeholderTextColor={COLORS.textSecondary}
          />
          <TouchableOpacity
            style={styles.secondaryBtn}
            disabled={waitlistBusy}
            onPress={async () => {
              setWaitlistBusy(true);
              try {
                await onJoinWaitlist(waitlistPhone.trim(), waitlistPincode.trim());
              } finally {
                setWaitlistBusy(false);
              }
            }}
          >
            <Text style={styles.secondaryBtnText}>
              {waitlistBusy ? 'Joining...' : 'Join Launch Waitlist'}
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    );
  }

  const renderStrip = (title: string, items: ProductItem[], catId?: string, badge?: string) => {
    if (items.length === 0) return null;
    return (
      <View style={s.sectionWrap}>
        <View style={s.secHead}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={styles.sectionTitle}>{title}</Text>
            {badge ? (
              <View style={s.secBadge}>
                <Text style={s.secBadgeTxt}>{badge}</Text>
              </View>
            ) : null}
          </View>
          {catId ? (
            <TouchableOpacity onPress={() => onSelectCategory(catId)}>
              <Text style={s.seeAll}>See all</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingRight: 14 }}>
          {items.map((item) => (
            <ProductCard
              key={`${title}-${item.id}`}
              item={item}
              width={156}
              qty={qtyFor(item.id)}
              isWishlisted={wishlistIds.has(item.id)}
              onPress={() => onOpenProduct(item)}
              onAdd={() => onAdd(item)}
              onInc={() => onInc(item)}
              onDec={() => onDec(item)}
              onToggleWishlist={() => onToggleWishlist(item)}
            />
          ))}
        </ScrollView>
      </View>
    );
  };

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={s.scrollContent}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.primary} />}
    >
      {/* Hero Banners */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.bannerStrip}>
        {BANNERS.map((b) => (
          <TouchableOpacity
            key={b.id}
            style={[s.bannerCard, { backgroundColor: b.bg }]}
            activeOpacity={0.9}
            onPress={() => onOpenSearchWithQuery('')}
          >
            <View style={s.bannerPill}>
              <Text style={s.bannerPillTxt}>{b.pill}</Text>
            </View>
            <Text style={s.bannerTitle}>{b.title}</Text>
            <Text style={s.bannerSub}>{b.sub}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {loading && allProducts.length === 0 ? (
        <View style={s.skelGrid}>
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </View>
      ) : null}

      {/* Shop by Category */}
      {categories.length > 0 ? (
        <View style={s.sectionWrap}>
          <View style={s.secHead}>
            <Text style={styles.sectionTitle}>Shop by Category</Text>
            <TouchableOpacity onPress={() => onSelectCategory(categories[0]!.id)}>
              <Text style={s.seeAll}>All {categories.length}</Text>
            </TouchableOpacity>
          </View>
          <View style={s.catGrid}>
            {categories.slice(0, 12).map((cat) => (
              <TouchableOpacity
                key={cat.id}
                style={s.catTile}
                onPress={() => onSelectCategory(cat.id)}
                activeOpacity={0.85}
              >
                <View style={s.catImgBox}>
                  {cat.imageUrl ? (
                    <Image source={{ uri: cat.imageUrl }} style={s.catImg} resizeMode="cover" />
                  ) : (
                    <Ionicons name="grid-outline" size={22} color={COLORS.primary} />
                  )}
                </View>
                <Text style={s.catName} numberOfLines={2}>
                  {cat.name}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      ) : null}

      {/* Special Collections */}
      <View style={s.sectionWrap}>
        <Text style={[styles.sectionTitle, { marginBottom: 10 }]}>Curated Collections</Text>
        <View style={s.collGrid}>
          {SPECIAL_COLLECTIONS.map((col) => (
            <TouchableOpacity
              key={col.id}
              style={[s.collCard, { backgroundColor: col.bg }]}
              onPress={() => onOpenSearchWithQuery(col.query)}
              activeOpacity={0.85}
            >
              <Ionicons name={col.icon} size={22} color={col.color} />
              <Text style={[s.collTitle, { color: col.color }]}>{col.title}</Text>
              <Text style={s.collSub}>{col.sub}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {renderStrip("Today's Top Deals", sections.deals, undefined, 'HOT')}
      {renderStrip('Bestsellers in Indore', sections.bestsellers)}
      {renderStrip('Frequently Bought', sections.frequent)}
      {recentlyViewed.length > 0 ? renderStrip('Recently Viewed', recentlyViewed) : null}
      {renderStrip('Recommended For You', sections.recommended)}
      {renderStrip('Fresh Fruits & Vegetables', sections.produce, categories.find((c) => c.slug.includes('fruit'))?.id)}
      {renderStrip('Dairy & Breakfast', sections.dairy, categories.find((c) => c.slug.includes('dairy'))?.id)}
      {renderStrip('Snacks & Cold Drinks', sections.snacks, categories.find((c) => c.slug.includes('snack'))?.id)}
      {renderStrip('Personal Care & Bath', sections.personal, categories.find((c) => c.slug.includes('personal'))?.id)}
      {renderStrip('Household & Kitchen', sections.household, categories.find((c) => c.slug.includes('household'))?.id)}
      {renderStrip('Beauty & Wellness', sections.beauty, categories.find((c) => c.slug.includes('beauty'))?.id)}
      {renderStrip('Electronics & Accessories', sections.electronics, categories.find((c) => c.slug.includes('electronic'))?.id)}
      {renderStrip('Trending Near You', sections.trending)}
      {renderStrip('New Arrivals', sections.newArrivals, undefined, 'NEW')}
      {renderStrip('Sponsored Brands', sections.sponsored, undefined, 'AD')}

      {/* Featured Brands */}
      <View style={s.sectionWrap}>
        <Text style={[styles.sectionTitle, { marginBottom: 10 }]}>Featured Brands</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {FEATURED_BRANDS.map((brand) => (
            <TouchableOpacity
              key={brand}
              style={s.brandChip}
              onPress={() => onOpenSearchWithQuery(brand)}
            >
              <Text style={s.brandChipTxt}>{brand}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* Full Dark Store Catalog Grid */}
      {allProducts.length > 0 ? (
        <View style={[s.sectionWrap, { paddingRight: 14 }]}>
          <View style={s.secHead}>
            <Text style={styles.sectionTitle}>Explore Full Store ({allProducts.length})</Text>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
            {allProducts.slice(0, 24).map((item) => (
              <ProductCard
                key={`all-${item.id}`}
                item={item}
                qty={qtyFor(item.id)}
                isWishlisted={wishlistIds.has(item.id)}
                onPress={() => onOpenProduct(item)}
                onAdd={() => onAdd(item)}
                onInc={() => onInc(item)}
                onDec={() => onDec(item)}
                onToggleWishlist={() => onToggleWishlist(item)}
              />
            ))}
          </View>
        </View>
      ) : null}

      <View style={{ height: 110 }} />
    </ScrollView>
  );
}

const s = StyleSheet.create({
  scrollContent: { paddingTop: 12 },
  bannerStrip: { paddingHorizontal: 14, gap: 10, paddingBottom: 6 },
  bannerCard: {
    width: 300,
    borderRadius: RADIUS.lg,
    padding: 16,
    justifyContent: 'center',
  },
  bannerPill: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.pill,
    marginBottom: 8,
  },
  bannerPillTxt: { color: '#FFFFFF', fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  bannerTitle: { color: '#FFFFFF', fontSize: 18, fontWeight: '900' },
  bannerSub: { color: 'rgba(255,255,255,0.86)', fontSize: 12, marginTop: 4, lineHeight: 17 },
  skelGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', paddingHorizontal: 14, marginTop: 10 },
  sectionWrap: { marginTop: 16, paddingLeft: 14 },
  secHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingRight: 14,
    marginBottom: 10,
  },
  secBadge: {
    backgroundColor: COLORS.error,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  secBadgeTxt: { color: '#FFFFFF', fontSize: 9, fontWeight: '900' },
  seeAll: { fontSize: 13, fontWeight: '700', color: COLORS.primary },
  catGrid: { flexDirection: 'row', flexWrap: 'wrap', paddingRight: 14, gap: 8 },
  catTile: {
    width: '23%',
    alignItems: 'center',
    marginBottom: 8,
  },
  catImgBox: {
    width: 68,
    height: 68,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 5,
  },
  catImg: { width: '100%', height: '100%' },
  catName: { fontSize: 11, fontWeight: '700', color: COLORS.text, textAlign: 'center', lineHeight: 14 },
  collGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingRight: 14 },
  collCard: {
    width: '48%',
    borderRadius: RADIUS.md,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  collTitle: { fontSize: 13, fontWeight: '800', marginTop: 6 },
  collSub: { fontSize: 11, color: COLORS.textSecondary, marginTop: 2 },
  brandChip: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 16,
    paddingVertical: 9,
  },
  brandChipTxt: { fontSize: 13, fontWeight: '700', color: COLORS.text },
});

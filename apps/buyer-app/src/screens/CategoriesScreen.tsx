import React, { useMemo, useState } from 'react';
import {
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { EmptyState } from '../components/EmptyState';
import { ProductCard } from '../components/ProductCard';
import { COLORS, RADIUS, styles } from '../theme';
import { CategoryItem, ProductItem } from '../types';

type SortOption = 'recommended' | 'price_asc' | 'price_desc' | 'discount';
type VegFilter = 'all' | 'veg' | 'non_veg';

export function CategoriesScreen({
  categories,
  activeCategoryId,
  products,
  wishlistIds,
  qtyFor,
  onSelectCategory,
  onOpenProduct,
  onAdd,
  onInc,
  onDec,
  onToggleWishlist,
}: {
  categories: CategoryItem[];
  activeCategoryId: string | null;
  products: ProductItem[];
  wishlistIds: Set<string>;
  qtyFor: (id: string) => number;
  onSelectCategory: (id: string) => void;
  onOpenProduct: (item: ProductItem) => void;
  onAdd: (item: ProductItem) => void;
  onInc: (item: ProductItem) => void;
  onDec: (item: ProductItem) => void;
  onToggleWishlist: (item: ProductItem) => void;
}) {
  const [sortBy, setSortBy] = useState<SortOption>('recommended');
  const [vegFilter, setVegFilter] = useState<VegFilter>('all');
  const [selectedBrand, setSelectedBrand] = useState<string | null>(null);
  const [minDiscount, setMinDiscount] = useState<number>(0);
  const [maxPrice, setMaxPrice] = useState<number | null>(null);
  const [inStockOnly, setInStockOnly] = useState<boolean>(true);
  const [filterOpen, setFilterOpen] = useState(false);

  const activeCategory = useMemo(
    () => categories.find((c) => c.id === activeCategoryId) ?? categories[0] ?? null,
    [categories, activeCategoryId],
  );

  const brands = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.brand) set.add(p.brand);
    });
    return Array.from(set).sort();
  }, [products]);

  const filtered = useMemo(() => {
    let list = products.filter((p) => (!activeCategory ? true : p.categoryId === activeCategory.id));
    if (vegFilter !== 'all') list = list.filter((p) => p.vegFlag === vegFilter);
    if (selectedBrand) list = list.filter((p) => p.brand === selectedBrand);
    if (minDiscount > 0) list = list.filter((p) => p.discountPct >= minDiscount);
    if (maxPrice != null) list = list.filter((p) => p.sellingPriceInr <= maxPrice);
    if (inStockOnly) list = list.filter((p) => p.availableQty > 0);

    if (sortBy === 'price_asc') list = [...list].sort((a, b) => a.sellingPriceInr - b.sellingPriceInr);
    if (sortBy === 'price_desc') list = [...list].sort((a, b) => b.sellingPriceInr - a.sellingPriceInr);
    if (sortBy === 'discount') list = [...list].sort((a, b) => b.discountPct - a.discountPct);
    return list;
  }, [products, activeCategory, vegFilter, selectedBrand, minDiscount, maxPrice, inStockOnly, sortBy]);

  const activeFiltersCount =
    (vegFilter !== 'all' ? 1 : 0) +
    (selectedBrand ? 1 : 0) +
    (minDiscount > 0 ? 1 : 0) +
    (maxPrice != null ? 1 : 0) +
    (!inStockOnly ? 1 : 0);

  return (
    <View style={s.container}>
      {/* Left Vertical Rail */}
      <ScrollView style={s.rail} showsVerticalScrollIndicator={false}>
        {categories.map((cat) => {
          const active = activeCategory?.id === cat.id;
          return (
            <TouchableOpacity
              key={cat.id}
              style={[s.railItem, active && s.railItemActive]}
              onPress={() => {
                setSelectedBrand(null);
                onSelectCategory(cat.id);
              }}
            >
              <View style={[s.railImgBox, active && s.railImgBoxActive]}>
                {cat.imageUrl ? (
                  <Image source={{ uri: cat.imageUrl }} style={s.railImg} />
                ) : (
                  <Ionicons name="grid-outline" size={18} color={COLORS.primary} />
                )}
              </View>
              <Text style={[s.railText, active && s.railTextActive]} numberOfLines={2}>
                {cat.name}
              </Text>
            </TouchableOpacity>
          );
        })}
        <View style={{ height: 100 }} />
      </ScrollView>

      {/* Right Product Grid */}
      <View style={s.rightPane}>
        <View style={s.toolbar}>
          <View style={{ flex: 1 }}>
            <Text style={s.catHeading} numberOfLines={1}>
              {activeCategory?.name ?? 'All Products'}
            </Text>
            <Text style={styles.muted}>{filtered.length} products available</Text>
          </View>

          <TouchableOpacity style={s.filterBtn} onPress={() => setFilterOpen(true)}>
            <Ionicons name="options-outline" size={15} color={COLORS.primary} />
            <Text style={s.filterBtnTxt}>
              Filter{activeFiltersCount > 0 ? ` (${activeFiltersCount})` : ''}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Quick Sort Strip */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.sortStrip} contentContainerStyle={{ gap: 6, paddingHorizontal: 10 }}>
          {(
            [
              ['recommended', 'Recommended'],
              ['price_asc', 'Price: Low-High'],
              ['price_desc', 'Price: High-Low'],
              ['discount', 'Best Discount'],
            ] as const
          ).map(([key, label]) => (
            <TouchableOpacity
              key={key}
              style={[s.sortChip, sortBy === key && s.sortChipActive]}
              onPress={() => setSortBy(key)}
            >
              <Text style={[s.sortChipTxt, sortBy === key && s.sortChipTxtActive]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <ScrollView contentContainerStyle={s.gridWrap} showsVerticalScrollIndicator={false}>
          {filtered.length === 0 ? (
            <EmptyState
              icon="filter-outline"
              title="No matching products"
              subtitle="Try clearing your active filters or pick another category."
              actionLabel="Reset Filters"
              onAction={() => {
                setVegFilter('all');
                setSelectedBrand(null);
                setMinDiscount(0);
                setMaxPrice(null);
                setInStockOnly(true);
              }}
            />
          ) : (
            <View style={s.grid}>
              {filtered.map((item) => (
                <ProductCard
                  key={item.id}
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
          )}
          <View style={{ height: 110 }} />
        </ScrollView>
      </View>

      {/* Filter Bottom Sheet Modal */}
      <Modal visible={filterOpen} animationType="slide" transparent onRequestClose={() => setFilterOpen(false)}>
        <View style={s.modalBackdrop}>
          <View style={s.sheet}>
            <View style={s.sheetHead}>
              <Text style={styles.modalTitle}>Filter Products</Text>
              <TouchableOpacity onPress={() => setFilterOpen(false)}>
                <Text style={styles.closeText}>Done</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 420 }}>
              <Text style={s.filterLabel}>Dietary Preference</Text>
              <View style={s.chipRow}>
                {(['all', 'veg', 'non_veg'] as const).map((v) => (
                  <TouchableOpacity
                    key={v}
                    style={[s.optChip, vegFilter === v && s.optChipActive]}
                    onPress={() => setVegFilter(v)}
                  >
                    <Text style={[s.optTxt, vegFilter === v && s.optTxtActive]}>
                      {v === 'all' ? 'All' : v === 'veg' ? 'Veg Only' : 'Non-Veg'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={s.filterLabel}>Price Under</Text>
              <View style={s.chipRow}>
                {[null, 50, 100, 200, 500].map((p) => (
                  <TouchableOpacity
                    key={String(p)}
                    style={[s.optChip, maxPrice === p && s.optChipActive]}
                    onPress={() => setMaxPrice(p)}
                  >
                    <Text style={[s.optTxt, maxPrice === p && s.optTxtActive]}>
                      {p == null ? 'Any' : `Under ₹${p}`}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={s.filterLabel}>Minimum Discount</Text>
              <View style={s.chipRow}>
                {[0, 10, 15, 20].map((d) => (
                  <TouchableOpacity
                    key={d}
                    style={[s.optChip, minDiscount === d && s.optChipActive]}
                    onPress={() => setMinDiscount(d)}
                  >
                    <Text style={[s.optTxt, minDiscount === d && s.optTxtActive]}>
                      {d === 0 ? 'Any' : `${d}%+ OFF`}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {brands.length > 0 ? (
                <>
                  <Text style={s.filterLabel}>Brand</Text>
                  <View style={s.chipRow}>
                    <TouchableOpacity
                      style={[s.optChip, !selectedBrand && s.optChipActive]}
                      onPress={() => setSelectedBrand(null)}
                    >
                      <Text style={[s.optTxt, !selectedBrand && s.optTxtActive]}>All Brands</Text>
                    </TouchableOpacity>
                    {brands.slice(0, 14).map((b) => (
                      <TouchableOpacity
                        key={b}
                        style={[s.optChip, selectedBrand === b && s.optChipActive]}
                        onPress={() => setSelectedBrand(b)}
                      >
                        <Text style={[s.optTxt, selectedBrand === b && s.optTxtActive]}>{b}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </>
              ) : null}

              <TouchableOpacity
                style={s.stockRow}
                onPress={() => setInStockOnly((v) => !v)}
              >
                <Ionicons
                  name={inStockOnly ? 'checkbox' : 'square-outline'}
                  size={20}
                  color={COLORS.primary}
                />
                <Text style={s.stockTxt}>Show In-Stock Products Only</Text>
              </TouchableOpacity>
            </ScrollView>

            <View style={s.sheetActions}>
              <TouchableOpacity
                style={[styles.secondaryBtn, { flex: 1 }]}
                onPress={() => {
                  setVegFilter('all');
                  setSelectedBrand(null);
                  setMinDiscount(0);
                  setMaxPrice(null);
                  setInStockOnly(true);
                }}
              >
                <Text style={styles.secondaryBtnText}>Clear All</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.primaryBtn, { flex: 1 }]} onPress={() => setFilterOpen(false)}>
                <Text style={styles.primaryBtnText}>Apply ({filtered.length})</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, flexDirection: 'row', backgroundColor: COLORS.bg },
  rail: {
    width: 84,
    maxWidth: 84,
    backgroundColor: COLORS.surface,
    borderRightWidth: 1,
    borderRightColor: COLORS.border,
  },
  railItem: {
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderLeftWidth: 3,
    borderLeftColor: 'transparent',
  },
  railItemActive: {
    backgroundColor: COLORS.primaryLight,
    borderLeftColor: COLORS.primary,
  },
  railImgBox: {
    width: 44,
    height: 44,
    borderRadius: 22,
    overflow: 'hidden',
    backgroundColor: COLORS.bg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  railImgBoxActive: { borderWidth: 1.5, borderColor: COLORS.primary },
  railImg: { width: '100%', height: '100%' },
  railText: { fontSize: 10, fontWeight: '600', color: COLORS.textSecondary, textAlign: 'center', lineHeight: 13 },
  railTextActive: { color: COLORS.primaryDark, fontWeight: '800' },
  rightPane: { flex: 1 },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 10,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  catHeading: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  filterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.primaryLight,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.sm,
  },
  filterBtnTxt: { fontSize: 12, fontWeight: '700', color: COLORS.primaryDark },
  sortStrip: { maxHeight: 44, backgroundColor: COLORS.surface, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  sortChip: {
    alignSelf: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
  },
  sortChipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  sortChipTxt: { fontSize: 11, fontWeight: '700', color: COLORS.textSecondary },
  sortChipTxtActive: { color: '#FFFFFF' },
  gridWrap: { padding: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: RADIUS.xl,
    borderTopRightRadius: RADIUS.xl,
    padding: 16,
  },
  sheetHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  filterLabel: { fontSize: 13, fontWeight: '800', color: COLORS.text, marginTop: 12, marginBottom: 8 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  optChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
  },
  optChipActive: { backgroundColor: COLORS.primaryLight, borderColor: COLORS.primary },
  optTxt: { fontSize: 12, fontWeight: '600', color: COLORS.text },
  optTxtActive: { color: COLORS.primaryDark, fontWeight: '800' },
  stockRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 16, marginBottom: 8 },
  stockTxt: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  sheetActions: { flexDirection: 'row', gap: 10, marginTop: 12 },
});

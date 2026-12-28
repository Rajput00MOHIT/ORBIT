import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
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
import { COLORS, RADIUS, styles } from '../theme';
import { CategoryItem, ProductItem } from '../types';

const TRENDING_SEARCHES = ['Milk', 'Onions', 'Paneer', 'Atta', 'Ratlami Sev', 'Cold Coffee', 'Ice Cream', 'USB-C Cable'];
const POPULAR_BRANDS = ['Amul', 'Sanchi', 'Aashirvaad', 'Tata Sampann', 'Haldirams', 'Lays', 'boAt', 'Dove'];

export function SearchModal({
  visible,
  initialQuery = '',
  allProducts,
  categories,
  recentSearches,
  wishlistIds,
  qtyFor,
  onClose,
  onSearchSubmit,
  onClearHistory,
  onOpenProduct,
  onAdd,
  onInc,
  onDec,
  onToggleWishlist,
  onSelectCategory,
  remoteSearch,
}: {
  visible: boolean;
  initialQuery?: string;
  allProducts: ProductItem[];
  categories: CategoryItem[];
  recentSearches: string[];
  wishlistIds: Set<string>;
  qtyFor: (id: string) => number;
  onClose: () => void;
  onSearchSubmit: (q: string) => void;
  onClearHistory: () => void;
  onOpenProduct: (item: ProductItem) => void;
  onAdd: (item: ProductItem) => void;
  onInc: (item: ProductItem) => void;
  onDec: (item: ProductItem) => void;
  onToggleWishlist: (item: ProductItem) => void;
  onSelectCategory: (catId: string) => void;
  remoteSearch: (q: string) => Promise<ProductItem[]>;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [sort, setSort] = useState<'rel' | 'asc' | 'desc'>('rel');
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [remoteResults, setRemoteResults] = useState<ProductItem[] | null>(null);
  const debounceRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    if (visible) {
      setQuery(initialQuery);
      setSearchError(null);
      if (initialQuery.trim()) {
        void runQuery(initialQuery);
      } else {
        setRemoteResults(null);
      }
    }
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [visible, initialQuery]);

  async function runQuery(q: string) {
    const clean = q.trim();
    setQuery(q);
    if (!clean) {
      setRemoteResults(null);
      setSearchError(null);
      return;
    }
    onSearchSubmit(clean);
    setLoading(true);
    setSearchError(null);
    try {
      const items = await remoteSearch(clean);
      setRemoteResults(Array.isArray(items) ? items : []);
    } catch (e) {
      setRemoteResults(null);
      setSearchError(e instanceof Error ? e.message : 'Search failed — showing local matches.');
    } finally {
      setLoading(false);
    }
  }

  // Prefer live backend results; fallback to instant typo-tolerant local match
  const results = useMemo(() => {
    const clean = query.trim().toLowerCase();
    if (!clean) return [];
    let list: ProductItem[];
    if (remoteResults && remoteResults.length > 0) {
      list = remoteResults;
    } else {
      const tokens = clean.split(/\s+/).filter(Boolean);
      list = allProducts.filter((p) => {
        const hay = `${p.name} ${p.brand ?? ''} ${p.categoryName ?? ''} ${p.packSize ?? ''}`.toLowerCase();
        return tokens.some((t) => hay.includes(t) || (t.length >= 4 && hay.includes(t.slice(0, -1))));
      });
    }

    if (sort === 'asc') list = [...list].sort((a, b) => a.sellingPriceInr - b.sellingPriceInr);
    if (sort === 'desc') list = [...list].sort((a, b) => b.sellingPriceInr - a.sellingPriceInr);
    return list;
  }, [query, remoteResults, allProducts, sort]);

  const suggestions = useMemo(() => {
    const clean = query.trim().toLowerCase();
    if (!clean || clean.length < 2) return [];
    return allProducts
      .filter((p) => p.name.toLowerCase().includes(clean) || (p.brand ?? '').toLowerCase().includes(clean))
      .slice(0, 5);
  }, [query, allProducts]);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalWrap}>
        {/* Search Header */}
        <View style={s.header}>
          <TouchableOpacity onPress={onClose} style={s.backBtn}>
            <Ionicons name="arrow-back" size={22} color={COLORS.text} />
          </TouchableOpacity>
          <View style={s.inputBox}>
            <Ionicons name="search" size={17} color={COLORS.textSecondary} />
            <TextInput
              style={s.input}
              value={query}
              onChangeText={(t) => {
                setQuery(t);
                if (debounceRef.current) clearTimeout(debounceRef.current);
                if (!t.trim()) {
                  setRemoteResults(null);
                  setSearchError(null);
                  return;
                }
                debounceRef.current = setTimeout(() => {
                  void runQuery(t);
                }, 350);
              }}
              onSubmitEditing={() => runQuery(query)}
              placeholder="Search 110+ products, brands..."
              placeholderTextColor={COLORS.textSecondary}
              autoFocus
              returnKeyType="search"
            />
            {query.length > 0 ? (
              <TouchableOpacity
                onPress={() => {
                  setQuery('');
                  setRemoteResults(null);
                }}
              >
                <Ionicons name="close-circle" size={18} color={COLORS.textSecondary} />
              </TouchableOpacity>
            ) : null}
          </View>
          <TouchableOpacity style={s.goBtn} onPress={() => runQuery(query)}>
            <Text style={s.goTxt}>Go</Text>
          </TouchableOpacity>
        </View>

        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 14 }} keyboardShouldPersistTaps="handled">
          {query.trim().length === 0 ? (
            <>
              {recentSearches.length > 0 ? (
                <View style={s.block}>
                  <View style={s.blockHead}>
                    <Text style={styles.sectionTitle}>Recent Searches</Text>
                    <TouchableOpacity onPress={onClearHistory}>
                      <Text style={s.clearTxt}>Clear</Text>
                    </TouchableOpacity>
                  </View>
                  <View style={s.chipRow}>
                    {recentSearches.map((q) => (
                      <TouchableOpacity key={q} style={s.chip} onPress={() => runQuery(q)}>
                        <Ionicons name="time-outline" size={13} color={COLORS.textSecondary} />
                        <Text style={s.chipTxt}>{q}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              ) : null}

              <View style={s.block}>
                <Text style={[styles.sectionTitle, { marginBottom: 10 }]}>Trending in Indore</Text>
                <View style={s.chipRow}>
                  {TRENDING_SEARCHES.map((q) => (
                    <TouchableOpacity key={q} style={[s.chip, s.trendChip]} onPress={() => runQuery(q)}>
                      <Ionicons name="trending-up" size={13} color={COLORS.primary} />
                      <Text style={[s.chipTxt, { color: COLORS.primaryDark }]}>{q}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              <View style={s.block}>
                <Text style={[styles.sectionTitle, { marginBottom: 10 }]}>Popular Brands</Text>
                <View style={s.chipRow}>
                  {POPULAR_BRANDS.map((b) => (
                    <TouchableOpacity key={b} style={s.chip} onPress={() => runQuery(b)}>
                      <Text style={s.chipTxt}>{b}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            </>
          ) : (
            <>
              {/* Auto-suggestions */}
              {suggestions.length > 0 && !remoteResults ? (
                <View style={s.suggestBox}>
                  {suggestions.map((p) => (
                    <TouchableOpacity key={p.id} style={s.suggestRow} onPress={() => onOpenProduct(p)}>
                      <Ionicons name="search-outline" size={15} color={COLORS.textSecondary} />
                      <Text style={s.suggestTxt} numberOfLines={1}>
                        {p.name} <Text style={styles.muted}>({p.packSize})</Text>
                      </Text>
                      <Text style={s.suggestPrice}>₹{p.sellingPriceInr}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}

              <View style={s.resBar}>
                <Text style={styles.muted}>{results.length} results for "{query.trim()}"</Text>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {(['rel', 'asc', 'desc'] as const).map((k) => (
                    <TouchableOpacity
                      key={k}
                      style={[s.miniSort, sort === k && s.miniSortActive]}
                      onPress={() => setSort(k)}
                    >
                      <Text style={[s.miniSortTxt, sort === k && { color: '#FFFFFF' }]}>
                        {k === 'rel' ? 'Relevant' : k === 'asc' ? '₹ Low' : '₹ High'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              {loading ? <ActivityIndicator color={COLORS.primary} style={{ marginVertical: 14 }} /> : null}

              {results.length === 0 && !loading ? (
                <View>
                  <EmptyState
                    icon="search-outline"
                    title={`No results for "${query.trim()}"`}
                    subtitle="Try checking spelling or browse popular categories below."
                  />
                  <View style={s.chipRow}>
                    {categories.slice(0, 6).map((c) => (
                      <TouchableOpacity
                        key={c.id}
                        style={s.chip}
                        onPress={() => {
                          onClose();
                          onSelectCategory(c.id);
                        }}
                      >
                        <Text style={s.chipTxt}>{c.name}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              ) : (
                <View style={s.grid}>
                  {results.map((item) => (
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
            </>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    gap: 8,
  },
  backBtn: { padding: 4 },
  inputBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.bg,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 8,
  },
  input: { flex: 1, fontSize: 14, color: COLORS.text, padding: 0 },
  goBtn: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: RADIUS.md,
  },
  goTxt: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },
  block: { marginBottom: 20 },
  blockHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  clearTxt: { fontSize: 12, fontWeight: '700', color: COLORS.error },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  trendChip: { backgroundColor: COLORS.primaryLight, borderColor: '#BFE0FA' },
  chipTxt: { fontSize: 12, fontWeight: '700', color: COLORS.text },
  suggestBox: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 12,
  },
  suggestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  suggestTxt: { flex: 1, fontSize: 13, fontWeight: '600', color: COLORS.text },
  suggestPrice: { fontSize: 13, fontWeight: '800', color: COLORS.primary },
  resBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  miniSort: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  miniSortActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  miniSortTxt: { fontSize: 11, fontWeight: '700', color: COLORS.textSecondary },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
});

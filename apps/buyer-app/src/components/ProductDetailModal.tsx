import React, { useEffect, useMemo, useState } from 'react';
import {
  Image,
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
import { ProductCard, VegBadge } from './ProductCard';
import { apiRequest } from '../api';
import type { ProductReview } from '../services/localStore';
import { COLORS, RADIUS, styles } from '../theme';
import { ProductDetail, ProductItem } from '../types';

export function ProductDetailModal({
  token,
  visible,
  product,
  allProducts,
  slaMinutes,
  isWishlisted,
  wishlistIds,
  qtyFor,
  onClose,
  onSelectProduct,
  onAdd,
  onInc,
  onDec,
  onToggleWishlist,
  onReportIssue,
}: {
  token:string|null;
  visible: boolean;
  product: ProductDetail | ProductItem | null;
  allProducts: ProductItem[];
  slaMinutes: number;
  isWishlisted: boolean;
  wishlistIds: Set<string>;
  qtyFor: (id: string) => number;
  onClose: () => void;
  onSelectProduct: (item: ProductItem) => void;
  onAdd: (item: ProductItem) => void;
  onInc: (item: ProductItem) => void;
  onDec: (item: ProductItem) => void;
  onToggleWishlist: (item: ProductItem) => void;
  onReportIssue: (item: ProductItem, msg: string) => void;
}) {
  const [reviewText, setReviewText] = useState('');
  const [reviewStars, setReviewStars] = useState(5);
  const [reviewsTick, setReviewsTick] = useState(0);
  const [issueOpen, setIssueOpen] = useState(false);
  const [issueMsg, setIssueMsg] = useState('');

  const variants = useMemo(() => {
    if (!product) return [];
    const baseName = product.name.split('(')[0]!.trim().toLowerCase();
    return allProducts.filter((p) => p.name.split('(')[0]!.trim().toLowerCase() === baseName && p.brand === product.brand);
  }, [product, allProducts]);

  const similar = useMemo(() => {
    if (!product) return [];
    return allProducts.filter((p) => p.categoryId === product.categoryId && p.id !== product.id).slice(0, 6);
  }, [product, allProducts]);

  const fbt = useMemo(() => {
    if (!product) return [];
    return allProducts.filter((p) => p.id !== product.id && p.sellingPriceInr <= 120).slice(0, 5);
  }, [product, allProducts]);

  const [reviews,setReviews]=useState<ProductReview[]>([]);
  const [reviewError,setReviewError]=useState('');
  const [savingReview,setSavingReview]=useState(false);
  useEffect(()=>{
    let current=true;
    if(!visible || !product)return;
    setReviewError('');
    apiRequest<ProductReview[]>(`/buyer/products/${product.id}/reviews`).then(rows=>{if(current)setReviews(rows)}).catch(()=>{if(current)setReviewError('Could not load reviews.')});
    return ()=>{current=false};
  },[visible, product?.id,reviewsTick]);

  if (!product) return null;

  const detail = product as Partial<ProductDetail>;
  const qty = qtyFor(product.id);
  const nutritionEntries = Object.entries(detail.nutrition ?? {});

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalWrap}>
        {/* Header */}
        <View style={styles.modalHeader}>
          <TouchableOpacity onPress={onClose} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name="arrow-back" size={22} color={COLORS.text} />
            <Text style={styles.modalTitle}>Product Details</Text>
          </TouchableOpacity>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <TouchableOpacity onPress={() => onToggleWishlist(product)}>
              <Ionicons
                name={isWishlisted ? 'heart' : 'heart-outline'}
                size={22}
                color={isWishlisted ? COLORS.error : COLORS.text}
              />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() =>
                Share.share({
                  message: `Check out ${product.name} (${product.packSize ?? ''}) for ₹${product.sellingPriceInr} on ORBIT!`,
                })
              }
            >
              <Ionicons name="share-social-outline" size={21} color={COLORS.text} />
            </TouchableOpacity>
          </View>
        </View>

        <ScrollView contentContainerStyle={{ paddingBottom: 110 }}>
          {/* Image Gallery */}
          <View style={s.gallery}>
            {product.images[0] ? (
              <Image source={{ uri: product.images[0] }} style={s.heroImg} resizeMode="cover" />
            ) : (
              <Ionicons name="basket-outline" size={64} color={COLORS.textSecondary} />
            )}
            {product.discountPct > 0 ? (
              <View style={s.discPill}>
                <Text style={s.discTxt}>{product.discountPct}% OFF</Text>
              </View>
            ) : null}
          </View>

          <View style={s.body}>
            {/* Title & Rating */}
            <View style={s.metaRow}>
              <VegBadge flag={product.vegFlag} />
              <Text style={s.brand}>{product.brand ?? 'ORBIT Assured'}</Text>
              <View style={s.etaChip}>
                <Ionicons name="flash" size={12} color={COLORS.primary} />
                <Text style={s.etaTxt}>{slaMinutes} mins</Text>
              </View>
            </View>

            <Text style={s.title}>{product.name}</Text>
            <Text style={s.pack}>{product.packSize ?? 'Standard Pack'}</Text>

            <View style={s.ratingRow}>
              <View style={s.starBadge}>
                <Ionicons name="star" size={12} color="#FFFFFF" />
                <Text style={s.starTxt}>
                  {reviews.length > 0
                    ? (reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length).toFixed(1)
                    : 'NEW'}
                </Text>
              </View>
              <Text style={styles.muted}>
                {reviews.length > 0 ? `(${reviews.length} ratings)` : '(No ratings yet)'}
              </Text>
              <Text style={[s.stockTag, product.availableQty <= 5 && { color: COLORS.warning }]}>
                {product.availableQty <= 0
                  ? '• Out of Stock'
                  : product.availableQty <= 5
                    ? `• Only ${product.availableQty} left`
                    : '• In Stock'}
              </Text>
            </View>

            {/* Variants */}
            {variants.length > 1 ? (
              <View style={s.sec}>
                <Text style={s.secTitle}>Select Pack Size / Variant</Text>
                <View style={s.variantRow}>
                  {variants.map((v) => {
                    const active = v.id === product.id;
                    return (
                      <TouchableOpacity
                        key={v.id}
                        style={[s.varChip, active && s.varChipActive]}
                        onPress={() => onSelectProduct(v)}
                      >
                        <Text style={[s.varPack, active && { color: COLORS.primaryDark }]}>
                          {v.packSize ?? 'Unit'}
                        </Text>
                        <Text style={[s.varPrice, active && { color: COLORS.primaryDark }]}>
                          ₹{v.sellingPriceInr}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            ) : null}

            {/* Specifications & Freshness */}
            <View style={s.infoCard}>
              <Text style={s.secTitle}>Product Highlights</Text>
              <Text style={s.desc}>
                {detail.description ??
                  `${product.brand ?? ''} ${product.name} (${product.packSize ?? ''}) stored in ${product.storageCondition} zone at the store.`}
              </Text>

              <View style={s.specGrid}>
                <View style={s.specItem}>
                  <Text style={s.specLabel}>Storage</Text>
                  <Text style={s.specVal}>{product.storageCondition.toUpperCase()}</Text>
                </View>
                <View style={s.specItem}>
                  <Text style={s.specLabel}>Origin</Text>
                  <Text style={s.specVal}>{detail.countryOfOrigin ?? 'Not provided'}</Text>
                </View>
                <View style={s.specItem}>
                  <Text style={s.specLabel}>Freshness</Text>
                  <Text style={s.specVal}>Quality Checked</Text>
                </View>
              </View>

              {detail.ingredients ? (
                <View style={{ marginTop: 10 }}>
                  <Text style={s.specLabel}>Ingredients</Text>
                  <Text style={s.specBody}>{detail.ingredients}</Text>
                </View>
              ) : null}

              {nutritionEntries.length > 0 ? (
                <View style={{ marginTop: 10 }}>
                  <Text style={s.specLabel}>Nutritional & Pack Info</Text>
                  <View style={s.nutriBox}>
                    {nutritionEntries.map(([k, v]) => (
                      <View key={k} style={s.nutriRow}>
                        <Text style={styles.muted}>{k}</Text>
                        <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.text }}>{String(v)}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              ) : null}

              <View style={{ marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: COLORS.border }}>
                <Text style={s.specLabel}>Regulatory & Legal Metrology</Text>
                <View style={s.nutriBox}>
                  <View style={s.nutriRow}>
                    <Text style={styles.muted}>MRP (incl. all taxes)</Text>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.text }}>₹{product.mrpInr}</Text>
                  </View>
                  <View style={s.nutriRow}>
                    <Text style={styles.muted}>Net Quantity</Text>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.text }}>{product.packSize ?? '1 Unit'}</Text>
                  </View>
                  <View style={s.nutriRow}>
                    <Text style={styles.muted}>Manufacturer / Brand</Text>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.text }}>{product.brand ?? 'Not provided'}</Text>
                  </View>
                  <View style={s.nutriRow}>
                    <Text style={styles.muted}>Country of Origin</Text>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.text }}>{detail.countryOfOrigin ?? 'Not provided'}</Text>
                  </View>
                </View>
              </View>
            </View>

            {/* Report Product Issue */}
            <TouchableOpacity style={s.reportRow} onPress={() => setIssueOpen((v) => !v)}>
              <Ionicons name="flag-outline" size={16} color={COLORS.textSecondary} />
              <Text style={s.reportTxt}>Incorrect details or product issue? Report here</Text>
            </TouchableOpacity>

            {issueOpen ? (
              <View style={styles.card}>
                <TextInput
                  style={styles.input}
                  value={issueMsg}
                  onChangeText={setIssueMsg}
                  placeholder="Describe the issue (wrong price, image, pack size)..."
                  placeholderTextColor={COLORS.textSecondary}
                />
                <TouchableOpacity
                  style={styles.secondaryBtn}
                  onPress={() => {
                    if (!issueMsg.trim()) return;
                    onReportIssue(product, issueMsg.trim());
                    setIssueMsg('');
                    setIssueOpen(false);
                  }}
                >
                  <Text style={styles.secondaryBtnText}>Submit Report</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {/* Reviews */}
            <View style={s.infoCard}>
              <Text style={s.secTitle}>Customer Reviews</Text>
              {reviewError ? <Text accessibilityRole="alert">{reviewError}</Text> : reviews.length === 0 ? (
                <Text style={[styles.muted, { marginBottom: 6 }]}>No reviews yet — share your experience below.</Text>
              ) : (
                reviews.slice(0, 3).map((r) => (
                  <View key={r.id} style={s.revRow}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      <Text style={{ fontWeight: '700', fontSize: 13, color: COLORS.text }}>{r.author}</Text>
                      <Text style={{ fontSize: 12, fontWeight: '800', color: COLORS.success }}>★ {r.rating}</Text>
                    </View>
                    <Text style={{ fontSize: 12, color: COLORS.textSecondary, marginTop: 3 }}>{r.comment}</Text>
                  </View>
                ))
              )}

              <View style={s.addRevBox}>
                <View style={{ flexDirection: 'row', gap: 6, marginBottom: 8 }}>
                  {[1, 2, 3, 4, 5].map((st) => (
                    <TouchableOpacity key={st} onPress={() => setReviewStars(st)}>
                      <Ionicons
                        name={st <= reviewStars ? 'star' : 'star-outline'}
                        size={20}
                        color={COLORS.warning}
                      />
                    </TouchableOpacity>
                  ))}
                </View>
                <TextInput
                  style={styles.input}
                  value={reviewText}
                  onChangeText={setReviewText}
                  placeholder="Write a review..."
                  placeholderTextColor={COLORS.textSecondary}
                />
                <TouchableOpacity
                  style={styles.secondaryBtn}
                  disabled={savingReview}
                  onPress={async () => {
                    if(!token){setReviewError('Sign in to post a review.');return;}
                    if(reviewText.trim().length<2){setReviewError('Write at least two characters.');return;}
                    setSavingReview(true);
                    try {
                      const rows=await apiRequest<ProductReview[]>(`/buyer/products/${product.id}/reviews`,{method:'POST',token,body:{rating:reviewStars,comment:reviewText.trim()}});
                      setReviews(rows);setReviewText('');setReviewError('');setReviewsTick(t=>t+1);
                    } catch(e){setReviewError(e instanceof Error?e.message:'Review not posted.');}
                    finally{setSavingReview(false)}
                  }}
                >
                  <Text style={styles.secondaryBtnText}>Post Review</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Similar Products */}
            {similar.length > 0 ? (
              <View style={s.sec}>
                <Text style={s.secTitle}>Similar Products</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                  {similar.map((item) => (
                    <ProductCard
                      key={item.id}
                      item={item}
                      width={150}
                      qty={qtyFor(item.id)}
                      isWishlisted={wishlistIds.has(item.id)}
                      onPress={() => onSelectProduct(item)}
                      onAdd={() => onAdd(item)}
                      onInc={() => onInc(item)}
                      onDec={() => onDec(item)}
                      onToggleWishlist={() => onToggleWishlist(item)}
                    />
                  ))}
                </ScrollView>
              </View>
            ) : null}

            {/* Frequently Bought Together */}
            {fbt.length > 0 ? (
              <View style={s.sec}>
                <Text style={s.secTitle}>Frequently Bought Together</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                  {fbt.map((item) => (
                    <ProductCard
                      key={`fbt-${item.id}`}
                      item={item}
                      width={150}
                      qty={qtyFor(item.id)}
                      isWishlisted={wishlistIds.has(item.id)}
                      onPress={() => onSelectProduct(item)}
                      onAdd={() => onAdd(item)}
                      onInc={() => onInc(item)}
                      onDec={() => onDec(item)}
                      onToggleWishlist={() => onToggleWishlist(item)}
                    />
                  ))}
                </ScrollView>
              </View>
            ) : null}
          </View>
        </ScrollView>

        {/* Sticky Bottom Add Bar */}
        <View style={s.bottomBar}>
          <View>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
              <Text style={s.bottomPrice}>₹{product.sellingPriceInr}</Text>
              {product.mrpInr > product.sellingPriceInr ? (
                <Text style={s.bottomMrp}>₹{product.mrpInr}</Text>
              ) : null}
            </View>
            <Text style={styles.muted}>Inclusive of all taxes</Text>
          </View>

          {product.availableQty <= 0 ? (
            <View style={[styles.primaryBtn, { backgroundColor: COLORS.textSecondary }]}>
              <Text style={styles.primaryBtnText}>Out of Stock</Text>
            </View>
          ) : qty === 0 ? (
            <TouchableOpacity style={[styles.primaryBtn, { paddingHorizontal: 28 }]} onPress={() => onAdd(product)}>
              <Text style={styles.primaryBtnText}>Add to Cart</Text>
            </TouchableOpacity>
          ) : (
            <View style={s.stepper}>
              <TouchableOpacity onPress={() => onDec(product)}>
                <Text style={s.stepBtn}>−</Text>
              </TouchableOpacity>
              <Text style={s.stepVal}>{qty}</Text>
              <TouchableOpacity onPress={() => onInc(product)}>
                <Text style={s.stepBtn}>+</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  gallery: {
    height: 240,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  heroImg: { width: '100%', height: '100%' },
  discPill: {
    position: 'absolute',
    bottom: 12,
    left: 14,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.sm,
  },
  discTxt: { color: '#FFFFFF', fontWeight: '800', fontSize: 12 },
  body: { padding: 16 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  brand: { fontSize: 12, fontWeight: '700', color: COLORS.primaryDark, flex: 1 },
  etaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.primaryLight,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.pill,
  },
  etaTxt: { fontSize: 11, fontWeight: '800', color: COLORS.primaryDark },
  title: { fontSize: 20, fontWeight: '900', color: COLORS.text },
  pack: { fontSize: 13, color: COLORS.textSecondary, marginTop: 3 },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  starBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: COLORS.success,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  starTxt: { color: '#FFFFFF', fontWeight: '800', fontSize: 11 },
  stockTag: { fontSize: 12, fontWeight: '700', color: COLORS.success },
  sec: { marginTop: 18 },
  secTitle: { fontSize: 15, fontWeight: '800', color: COLORS.text, marginBottom: 8 },
  variantRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  varChip: {
    borderWidth: 1.5,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
    paddingHorizontal: 14,
    paddingVertical: 8,
    alignItems: 'center',
  },
  varChipActive: { borderColor: COLORS.primary, backgroundColor: COLORS.primaryLight },
  varPack: { fontSize: 12, fontWeight: '700', color: COLORS.text },
  varPrice: { fontSize: 13, fontWeight: '900', color: COLORS.text, marginTop: 2 },
  infoCard: {
    marginTop: 16,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  desc: { fontSize: 13, color: COLORS.textSecondary, lineHeight: 19 },
  specGrid: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12, gap: 8 },
  specItem: { flex: 1, backgroundColor: COLORS.bg, padding: 8, borderRadius: RADIUS.sm },
  specLabel: { fontSize: 11, fontWeight: '700', color: COLORS.textSecondary },
  specVal: { fontSize: 12, fontWeight: '800', color: COLORS.text, marginTop: 2 },
  specBody: { fontSize: 12, color: COLORS.text, marginTop: 3, lineHeight: 17 },
  nutriBox: { marginTop: 6, gap: 4 },
  nutriRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  reportRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 14, paddingVertical: 6 },
  reportTxt: { fontSize: 12, color: COLORS.textSecondary, textDecorationLine: 'underline' },
  revRow: { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  addRevBox: { marginTop: 12 },
  bottomBar: {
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
  bottomPrice: { fontSize: 20, fontWeight: '900', color: COLORS.text },
  bottomMrp: { fontSize: 13, color: COLORS.textSecondary, textDecorationLine: 'line-through' },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.md,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 16,
  },
  stepBtn: { color: '#FFFFFF', fontSize: 18, fontWeight: '900' },
  stepVal: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
});

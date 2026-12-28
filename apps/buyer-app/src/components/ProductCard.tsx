import React, { useState } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, RADIUS, SHADOWS } from '../theme';
import { ProductItem } from '../types';

export function VegBadge({ flag }: { flag: 'veg' | 'non_veg' | 'na' }) {
  if (flag === 'na') return null;
  const color = flag === 'veg' ? COLORS.success : COLORS.error;
  return (
    <View style={[s.vegBox, { borderColor: color }]}>
      <View style={[s.vegDot, { backgroundColor: color }]} />
    </View>
  );
}

export function ProductCard({
  item,
  qty,
  isWishlisted,
  onPress,
  onAdd,
  onInc,
  onDec,
  onToggleWishlist,
  width,
  addLabel = 'ADD',
}: {
  item: ProductItem;
  qty: number;
  isWishlisted?: boolean;
  onPress: () => void;
  onAdd: () => void;
  onInc: () => void;
  onDec: () => void;
  onToggleWishlist?: () => void;
  width?: number | `${number}%`;
  addLabel?: string;
}) {
  const outOfStock = item.availableQty <= 0;
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <TouchableOpacity
      style={[s.card, width ? { width } : { width: '48.5%' }]}
      activeOpacity={0.86}
      onPress={onPress}
    >
      <View style={s.imgWrap}>
        {item.images[0] && !imgFailed ? (
          <Image
            source={{ uri: item.images[0] }}
            style={s.img}
            resizeMode="cover"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <View style={s.imgFallback}>
            <Ionicons name="basket-outline" size={28} color={COLORS.textSecondary} />
          </View>
        )}

        {item.discountPct > 0 ? (
          <View style={s.discountTag}>
            <Text style={s.discountTxt}>{item.discountPct}% OFF</Text>
          </View>
        ) : null}

        {onToggleWishlist ? (
          <TouchableOpacity
            style={s.heartBtn}
            onPress={(e) => {
              e.stopPropagation?.();
              onToggleWishlist();
            }}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons
              name={isWishlisted ? 'heart' : 'heart-outline'}
              size={16}
              color={isWishlisted ? COLORS.error : COLORS.textSecondary}
            />
          </TouchableOpacity>
        ) : null}

        {outOfStock ? (
          <View style={s.oosOverlay}>
            <Text style={s.oosText}>OUT OF STOCK</Text>
          </View>
        ) : null}
      </View>

      <View style={s.metaRow}>
        <VegBadge flag={item.vegFlag} />
        <Text style={s.pack} numberOfLines={1}>
          {item.packSize ?? '1 unit'}
        </Text>
      </View>

      <Text style={s.title} numberOfLines={2}>
        {item.name}
      </Text>

      {item.brand ? (
        <Text style={s.brand} numberOfLines={1}>
          {item.brand}
        </Text>
      ) : null}

      {item.lowStockLabel && !outOfStock ? (
        <Text style={s.lowStock}>{item.lowStockLabel}</Text>
      ) : null}

      <View style={s.priceRow}>
        <View>
          <Text style={s.priceNow}>₹{item.sellingPriceInr}</Text>
          {item.mrpInr > item.sellingPriceInr ? (
            <Text style={s.priceMrp}>₹{item.mrpInr}</Text>
          ) : null}
        </View>

        {outOfStock ? (
          <View style={s.oosBtn}>
            <Text style={s.oosBtnTxt}>Notify</Text>
          </View>
        ) : qty === 0 ? (
          <TouchableOpacity
            style={s.addBtn}
            onPress={(e) => {
              e.stopPropagation?.();
              onAdd();
            }}
          >
            <Text style={s.addBtnTxt}>{addLabel}</Text>
          </TouchableOpacity>
        ) : (
          <View style={s.stepper}>
            <TouchableOpacity
              onPress={(e) => {
                e.stopPropagation?.();
                onDec();
              }}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 4 }}
            >
              <Text style={s.stepperBtn}>−</Text>
            </TouchableOpacity>
            <Text style={s.stepperVal}>{qty}</Text>
            <TouchableOpacity
              onPress={(e) => {
                e.stopPropagation?.();
                onInc();
              }}
              hitSlop={{ top: 8, bottom: 8, left: 4, right: 8 }}
            >
              <Text style={s.stepperBtn}>+</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
    padding: 10,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    ...SHADOWS.card,
  },
  imgWrap: {
    height: 104,
    borderRadius: RADIUS.sm,
    backgroundColor: '#F3F5F8',
    overflow: 'hidden',
    marginBottom: 8,
    position: 'relative',
  },
  img: { width: '100%', height: '100%' },
  imgFallback: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  discountTag: {
    position: 'absolute',
    top: 6,
    left: 6,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  discountTxt: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  heartBtn: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(255,255,255,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  oosOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(255,255,255,0.75)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  oosText: { fontSize: 10, fontWeight: '900', color: COLORS.error, letterSpacing: 0.5 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 4 },
  vegBox: {
    width: 12,
    height: 12,
    borderRadius: 2,
    borderWidth: 1.4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  vegDot: { width: 6, height: 6, borderRadius: 3 },
  pack: { fontSize: 11, color: COLORS.textSecondary, flex: 1 },
  title: { fontSize: 13, fontWeight: '700', color: COLORS.text, minHeight: 34, lineHeight: 17 },
  brand: { fontSize: 11, color: COLORS.textSecondary, marginTop: 1 },
  lowStock: { fontSize: 10, color: COLORS.warning, fontWeight: '800', marginTop: 2 },
  priceRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 },
  priceNow: { fontSize: 14, fontWeight: '800', color: COLORS.text },
  priceMrp: { fontSize: 11, color: COLORS.textSecondary, textDecorationLine: 'line-through' },
  addBtn: {
    borderWidth: 1.5,
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primaryLight,
    paddingHorizontal: 13,
    paddingVertical: 5,
    borderRadius: RADIUS.sm,
  },
  addBtnTxt: { color: COLORS.primaryDark, fontWeight: '800', fontSize: 12 },
  oosBtn: {
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.sm,
  },
  oosBtnTxt: { color: COLORS.textSecondary, fontWeight: '700', fontSize: 11 },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 6,
    paddingVertical: 4,
    gap: 7,
  },
  stepperBtn: { color: '#FFFFFF', fontWeight: '900', fontSize: 15, paddingHorizontal: 3 },
  stepperVal: { color: '#FFFFFF', fontWeight: '800', fontSize: 12 },
});

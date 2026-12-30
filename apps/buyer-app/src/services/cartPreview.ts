import type { CartSummary, CouponOffer, ProductItem } from '../types';
import { BRAND_CONFIG } from '../config/brand';

// Display estimate only. Checkout uses the server quote.
export const EMPTY_CART: CartSummary = {
  warehouseId: null,
  items: [],
  removedNotices: [],
  priceChangedNotices: [],
  couponCode: null,
  bill: {
    itemTotalInr: 0,
    discountInr: 0,
    deliveryFeeInr: 0,
    smallCartFeeInr: 0,
    handlingFeeInr: 0,
    tipInr: 0,
    taxInr: 0,
    grandTotalInr: 0,
    minOrderValueInr: 99,
  },
  ageRestrictedPresent: false,
};

export function computeLocalCart(
  items: Array<{ product: ProductItem; qty: number }>,
  warehouseId: string | null,
  couponCode: string,
  liveCoupons: CouponOffer[] = [],
): CartSummary {
  const cartItems = items
    .filter((i) => i.qty > 0)
    .map((i) => ({
      productId: i.product.id,
      name: i.product.name,
      qty: i.qty,
      availableQty: i.product.availableQty,
      mrpInr: i.product.mrpInr,
      unitPriceInr: i.product.sellingPriceInr,
      lineTotalInr: Math.round(i.product.sellingPriceInr * i.qty * 100) / 100,
      images: i.product.images,
      packSize: i.product.packSize,
      ageRestricted: i.product.ageRestricted,
    }));

  const itemTotal = Math.round(cartItems.reduce((acc, it) => acc + it.lineTotalInr, 0) * 100) / 100;
  let discount = 0;
  const code = couponCode.trim().toUpperCase();
  const matchedCoupon = liveCoupons.find((c) => c.code.toUpperCase() === code);
  if (matchedCoupon && itemTotal >= matchedCoupon.minOrderInr) {
    discount = Math.min(itemTotal, matchedCoupon.maxDiscountInr);
  } else if (code === 'WELCOME20' && itemTotal >= 149)
    discount = Math.min(80, Math.round(itemTotal * 0.2));
  else if (code === 'INDORE50' && itemTotal >= 249) discount = 50;
  else if (code === 'SAVE10' && itemTotal >= 149)
    discount = Math.min(40, Math.round(itemTotal * 0.1));
  else if (code === 'QUICK25' && itemTotal >= 199) discount = 25;
  else if (code === 'FRESH15' && itemTotal >= 399)
    discount = Math.min(75, Math.round(itemTotal * 0.15));

  const deliveryFee =
    itemTotal === 0 || itemTotal >= BRAND_CONFIG.freeDeliveryThresholdInr ? 0 : 25;
  const smallCartFee = itemTotal > 0 && itemTotal < 99 ? 15 : 0;
  const handlingFee = itemTotal > 0 ? BRAND_CONFIG.handlingFeeInr : 0;
  const tax = Math.round(itemTotal * 0.02);
  const grandTotal = Math.max(
    0,
    Math.round((itemTotal - discount + deliveryFee + smallCartFee + handlingFee + tax) * 100) / 100,
  );

  return {
    warehouseId,
    items: cartItems,
    removedNotices: [],
    priceChangedNotices: [],
    couponCode: discount > 0 ? code : null,
    bill: {
      itemTotalInr: itemTotal,
      discountInr: discount,
      deliveryFeeInr: deliveryFee,
      smallCartFeeInr: smallCartFee,
      handlingFeeInr: handlingFee,
      tipInr: 0,
      taxInr: tax,
      grandTotalInr: grandTotal,
      minOrderValueInr: 99,
    },
    ageRestrictedPresent: cartItems.some((c) => c.ageRestricted),
  };
}

import type { CartSummary, ProductItem } from '../types';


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
  // Until a server quote arrives, show the item subtotal only.
  return {
    ...EMPTY_CART, warehouseId, items:cartItems,
    bill:{...EMPTY_CART.bill,itemTotalInr:itemTotal,grandTotalInr:itemTotal},
    ageRestrictedPresent:cartItems.some(item=>item.ageRestricted),
  };
}

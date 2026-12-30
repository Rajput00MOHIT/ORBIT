export type TabKey = 'home' | 'categories' | 'orders' | 'account';

export interface StoreMatch {
  storeId: string;
  code: string;
  name: string;
  city: string;
  slaMinutes: number;
  distanceKm: number | null;
}

export interface ProductItem {
  id: string;
  skuCode: string;
  name: string;
  brand: string | null;
  packSize: string | null;
  mrpInr: number;
  sellingPriceInr: number;
  discountPct: number;
  images: string[];
  vegFlag: 'veg' | 'non_veg' | 'na';
  storageCondition: string;
  maxOrderQty: number;
  categoryId: string | null;
  categoryName: string | null;
  ageRestricted: boolean;
  availableQty: number;
  lowStockLabel: string | null;
}

export interface ProductDetail extends ProductItem {
  description: string | null;
  ingredients: string | null;
  nutrition: Record<string, unknown>;
  allergens: string | null;
  countryOfOrigin: string;
}

export interface CategoryItem {
  id: string;
  parentId: string | null;
  name: string;
  slug: string;
  imageUrl: string | null;
  liveProductCount?: number;
}

export interface CartItem {
  productId: string;
  name: string;
  qty: number;
  availableQty: number;
  mrpInr: number;
  unitPriceInr: number;
  lineTotalInr: number;
  images: string[];
  packSize: string | null;
  ageRestricted: boolean;
}

export interface CartSummary {
  warehouseId: string | null;
  items: CartItem[];
  removedNotices: string[];
  priceChangedNotices: string[];
  couponCode: string | null;
  bill: {
    itemTotalInr: number;
    discountInr: number;
    deliveryFeeInr: number;
    smallCartFeeInr: number;
    handlingFeeInr: number;
    tipInr: number;
    taxInr: number;
    grandTotalInr: number;
    minOrderValueInr: number;
    freeDeliveryAboveInr?: number;
    freeDeliveryRemainingInr?: number;
  };
  ageRestrictedPresent: boolean;
}

export interface BuyerAddress {
  id: string;
  label: 'Home' | 'Work' | 'Other';
  flatFloor: string;
  landmark: string | null;
  addressLine: string;
  pincode: string;
  city: string | null;
  lat: number;
  lng: number;
  receiverName: string;
  receiverPhone: string;
  isDefault: boolean;
}

export interface BuyerOrderSummary {
  id: string;
  orderNumber: string;
  status: string;
  paymentMode: string;
  paymentStatus: string;
  grandTotalInr: number;
  slaTargetMinutes: number;
  itemCount: number;
  placedAt: string;
  deliveredAt: string | null;
}

export interface BuyerOrderDetail {
  id: string;
  orderNumber: string;
  status: string;
  paymentMode: string;
  paymentStatus: string;
  bill: {
    itemTotalInr: number;
    discountInr: number;
    deliveryFeeInr: number;
    smallCartFeeInr: number;
    handlingFeeInr: number;
    tipInr: number;
    grandTotalInr: number;
  };
  slaTargetMinutes: number;
  deliveryAddressSummary: string | null;
  deliveryOtp: string | null;
  rider: {
    firstName: string;
    phone?: string | null;
    lat: number | null;
    lng: number | null;
    distanceKm: number | null;
    etaMinutes: number | null;
    lastPingAt: string | null;
  } | null;
  substitutions?: Array<{
    id: string;
    orderLineId: string;
    originalName: string;
    suggestedName: string | null;
    suggestedPriceInr: number | null;
    status: string;
    expiresAt: string;
  }>;
  lines: Array<{ id: string; productId: string; name: string; qty: number; unitPriceInr: number; status: string }>;
  timeline: Array<{ status: string; note: string | null; at: string }>;
  placedAt: string;
  deliveredAt: string | null;
  ratingStars: number | null;
}

export interface BuyerWallet {
  balanceInr: number;
  updatedAt: string;
  ledger: Array<{
    id: string;
    txType: 'credit' | 'debit';
    amountInr: number;
    balanceAfterInr: number;
    description: string;
    createdAt: string;
  }>;
}

export interface BuyerProfile {
  id: string;
  phoneMasked: string;
  name: string | null;
  email: string | null;
  status: string;
  preferredLanguage: 'en' | 'hi';
  notifyPush: boolean;
  notifySms: boolean;
}

export interface NotificationItem {
  id: string;
  category: 'orders' | 'payments' | 'offers' | 'rewards' | 'account';
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
  targetOrderId?: string;
}

export interface SupportTicket {
  id: string;
  category: string;
  subject: string;
  description: string;
  orderId?: string;
  status: 'Open' | 'In Review' | 'Resolved';
  createdAt: string;
  messages: Array<{ sender: 'user' | 'support'; text: string; at: string }>;
}

export interface CouponOffer {
  code: string;
  title: string;
  description: string;
  minOrderInr: number;
  maxDiscountInr: number;
  tag: string;
}

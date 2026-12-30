import AsyncStorage from '@react-native-async-storage/async-storage';
import { CouponOffer, NotificationItem, ProductItem, SupportTicket } from '../types';

export interface ProductReview {
  id: string;
  author: string;
  rating: number;
  comment: string;
  createdAt: string;
}

export const AVAILABLE_COUPONS: CouponOffer[] = [
  {
    code: 'WELCOME20',
    title: '20% OFF on your first order',
    description: 'Save up to ₹80 on orders above ₹149',
    minOrderInr: 149,
    maxDiscountInr: 80,
    tag: 'FIRST ORDER',
  },
  {
    code: 'INDORE50',
    title: 'Flat ₹50 OFF in Indore',
    description: 'Valid on orders above ₹249 across Vijay Nagar & nearby areas',
    minOrderInr: 249,
    maxDiscountInr: 50,
    tag: 'INDORE SPECIAL',
  },
  {
    code: 'SAVE10',
    title: '10% Instant Discount',
    description: 'Save up to ₹40 on daily groceries above ₹149',
    minOrderInr: 149,
    maxDiscountInr: 40,
    tag: 'DAILY DEAL',
  },
  {
    code: 'QUICK25',
    title: 'Flat ₹25 OFF Express',
    description: 'Valid on quick basket orders above ₹199',
    minOrderInr: 199,
    maxDiscountInr: 25,
    tag: 'EXPRESS',
  },
  {
    code: 'FRESH15',
    title: '15% OFF Mega Basket',
    description: 'Save up to ₹75 on orders above ₹399',
    minOrderInr: 399,
    maxDiscountInr: 75,
    tag: 'MEGA SAVE',
  },
];

export const INITIAL_NOTIFICATIONS: NotificationItem[] = [
  {
    id: 'n-welcome',
    category: 'offers',
    title: 'Welcome to ORBIT Express Indore!',
    body: 'Use code INDORE50 for flat ₹50 OFF on orders above ₹249.',
    createdAt: new Date(Date.now() - 3600_000 * 2).toISOString(),
    read: false,
  },
  {
    id: 'n-store',
    category: 'account',
    title: 'Vijay Nagar Dark Store Live',
    body: '110+ essentials stocked and ready for rapid delivery from DS-IDR-01.',
    createdAt: new Date(Date.now() - 3600_000 * 6).toISOString(),
    read: false,
  },
  {
    id: 'n-rewards',
    category: 'rewards',
    title: '120 Loyalty Points Credited',
    body: 'Earn 1 point per ₹10 spent and redeem on your next order.',
    createdAt: new Date(Date.now() - 86400_000).toISOString(),
    read: true,
  },
];

const PERSIST_KEYS = [
  'wishlist',
  'saved_later',
  'recently_viewed',
  'recent_searches',
  'notifications',
  'loyalty_points',
  'membership_active',
  'support_tickets',
  'reviews',
  'language',
] as const;

const memoryCache: Record<string, unknown> = {};

function storageKey(key: string) {
  return `orbit_buyer_${key}`;
}

function readPersist<T>(key: string, fallback: T): T {
  if (key in memoryCache) return memoryCache[key] as T;
  memoryCache[key] = fallback;
  return fallback;
}

function writePersist<T>(key: string, value: T): T {
  memoryCache[key] = value;
  void AsyncStorage.setItem(storageKey(key), JSON.stringify(value)).catch(() => {
    // Non-fatal persistence error; in-memory state stays updated
  });
  return value;
}

export const localStore = {
  /** Hydrates all persisted buyer preferences & lists from native AsyncStorage on app boot. */
  async hydrate(): Promise<void> {
    try {
      const pairs = await AsyncStorage.multiGet(PERSIST_KEYS.map((k) => storageKey(k)));
      for (const [fullKey, raw] of pairs) {
        if (!raw) continue;
        const shortKey = fullKey.replace(/^orbit_buyer_/, '');
        try {
          memoryCache[shortKey] = JSON.parse(raw);
        } catch {
          // ignore malformed entry
        }
      }
    } catch {
      // Fall back gracefully to in-memory defaults
    }
  },

  getLanguage: () => readPersist<'en' | 'hi'>('language', 'en'),
  setLanguage: (lang: 'en' | 'hi') => writePersist('language', lang),

  getWishlist: () => readPersist<ProductItem[]>('wishlist', []),
  toggleWishlist: (item: ProductItem): ProductItem[] => {
    const cur = readPersist<ProductItem[]>('wishlist', []);
    const exists = cur.some((p) => p.id === item.id);
    const next = exists ? cur.filter((p) => p.id !== item.id) : [item, ...cur];
    return writePersist('wishlist', next);
  },
  isWishlisted: (productId: string) => readPersist<ProductItem[]>('wishlist', []).some((p) => p.id === productId),

  getSavedForLater: () => readPersist<ProductItem[]>('saved_later', []),
  addSavedForLater: (item: ProductItem): ProductItem[] => {
    const cur = readPersist<ProductItem[]>('saved_later', []);
    if (cur.some((p) => p.id === item.id)) return cur;
    return writePersist('saved_later', [item, ...cur]);
  },
  removeSavedForLater: (productId: string): ProductItem[] => {
    const cur = readPersist<ProductItem[]>('saved_later', []);
    return writePersist('saved_later', cur.filter((p) => p.id !== productId));
  },

  getRecentlyViewed: () => readPersist<ProductItem[]>('recently_viewed', []),
  pushRecentlyViewed: (item: ProductItem): ProductItem[] => {
    const cur = readPersist<ProductItem[]>('recently_viewed', []);
    const next = [item, ...cur.filter((p) => p.id !== item.id)].slice(0, 12);
    return writePersist('recently_viewed', next);
  },

  getRecentSearches: () => readPersist<string[]>('recent_searches', ['Milk', 'Onions', 'Paneer', 'Atta', 'Chips']),
  pushRecentSearch: (query: string): string[] => {
    const q = query.trim();
    if (!q) return readPersist<string[]>('recent_searches', []);
    const cur = readPersist<string[]>('recent_searches', ['Milk', 'Onions', 'Paneer']);
    const next = [q, ...cur.filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 8);
    return writePersist('recent_searches', next);
  },
  clearRecentSearches: () => writePersist('recent_searches', [] as string[]),

  getNotifications: () => readPersist<NotificationItem[]>('notifications', INITIAL_NOTIFICATIONS),
  pushNotification: (n: Omit<NotificationItem, 'id' | 'createdAt' | 'read'>): NotificationItem[] => {
    const cur = readPersist<NotificationItem[]>('notifications', INITIAL_NOTIFICATIONS);
    const item: NotificationItem = {
      ...n,
      id: `n-${Date.now()}`,
      createdAt: new Date().toISOString(),
      read: false,
    };
    return writePersist('notifications', [item, ...cur].slice(0, 30));
  },
  markNotificationRead: (id: string): NotificationItem[] => {
    const cur = readPersist<NotificationItem[]>('notifications', INITIAL_NOTIFICATIONS);
    return writePersist('notifications', cur.map((n) => (n.id === id ? { ...n, read: true } : n)));
  },
  markAllNotificationsRead: (): NotificationItem[] => {
    const cur = readPersist<NotificationItem[]>('notifications', INITIAL_NOTIFICATIONS);
    return writePersist('notifications', cur.map((n) => ({ ...n, read: true })));
  },

  getLoyaltyPoints: () => readPersist<number>('loyalty_points', 120),
  addLoyaltyPoints: (pts: number) => {
    const cur = readPersist<number>('loyalty_points', 120);
    return writePersist('loyalty_points', Math.max(0, cur + pts));
  },

  getMembershipActive: () => readPersist<boolean>('membership_active', false),
  setMembershipActive: (active: boolean) => writePersist('membership_active', active),

  getSupportTickets: () => readPersist<SupportTicket[]>('support_tickets', []),
  createSupportTicket: (ticket: Omit<SupportTicket, 'id' | 'status' | 'createdAt' | 'messages'>): SupportTicket[] => {
    const cur = readPersist<SupportTicket[]>('support_tickets', []);
    const nextTicket: SupportTicket = {
      ...ticket,
      id: `TKT-${Math.floor(100000 + Math.random() * 900000)}`,
      status: 'Open',
      createdAt: new Date().toISOString(),
      messages: [
        { sender: 'user', text: ticket.description, at: new Date().toISOString() },
        {
          sender: 'support',
          text: 'Thanks for reaching out! Our Indore support desk has received your request and will respond shortly.',
          at: new Date().toISOString(),
        },
      ],
    };
    return writePersist('support_tickets', [nextTicket, ...cur]);
  },

  getProductReviews: (productId: string): ProductReview[] => {
    const all = readPersist<Record<string, ProductReview[]>>('reviews', {});
    return all[productId] ?? [];
  },
  addProductReview: (productId: string, review: Omit<ProductReview, 'id' | 'createdAt'>): ProductReview[] => {
    const all = readPersist<Record<string, ProductReview[]>>('reviews', {});
    const existing = localStore.getProductReviews(productId);
    const updated = [{ ...review, id: `rev-${Date.now()}`, createdAt: 'Just now' }, ...existing];
    writePersist('reviews', { ...all, [productId]: updated });
    return updated;
  },

  // B2: Scoped durable checkout attempt storage across app kill/restart (never shared across buyers)
  async getCheckoutAttempt(
    scopeId: string,
  ): Promise<{ signature: string; key: string; createdAt: string } | null> {
    try {
      const raw = await AsyncStorage.getItem(storageKey(`checkout_attempt_${scopeId}`));
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { signature?: string; key?: string; createdAt?: string };
      if (!parsed.signature || !parsed.key || !parsed.createdAt) return null;
      return { signature: parsed.signature, key: parsed.key, createdAt: parsed.createdAt };
    } catch {
      return null;
    }
  },
  async saveCheckoutAttempt(
    scopeId: string,
    attempt: { signature: string; key: string; createdAt: string },
  ): Promise<void> {
    try {
      await AsyncStorage.setItem(storageKey(`checkout_attempt_${scopeId}`), JSON.stringify(attempt));
    } catch {
      // Non-fatal fallback to in-memory ref
    }
  },
  async clearCheckoutAttempt(scopeId: string): Promise<void> {
    try {
      await AsyncStorage.removeItem(storageKey(`checkout_attempt_${scopeId}`));
    } catch {
      // Ignore cleanup errors
    }
  },
};

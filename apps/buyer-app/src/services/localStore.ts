import {target} from '../../../apiTarget';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ProductItem } from '../types';

export interface ProductReview {
  id: string;
  author: string;
  rating: number;
  comment: string;
  createdAt: string;
}



const PERSIST_KEYS = [
  'saved_later',
  'recently_viewed',
  'recent_searches',
  'language',
] as const;

const memoryCache: Record<string, unknown> = {};

function storageKey(key: string) {
  return (target.mock ? 'orbit_mock_buyer_' : 'orbit_buyer_') + key;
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
        const shortKey = fullKey.slice(storageKey('').length);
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

  getRecentSearches: () => readPersist<string[]>('recent_searches', []),
  pushRecentSearch: (query: string): string[] => {
    const q = query.trim();
    if (!q) return readPersist<string[]>('recent_searches', []);
    const cur = readPersist<string[]>('recent_searches', []);
    const next = [q, ...cur.filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 8);
    return writePersist('recent_searches', next);
  },
  clearRecentSearches: () => writePersist('recent_searches', [] as string[]),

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

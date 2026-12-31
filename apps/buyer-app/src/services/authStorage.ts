import {target} from '../../../apiTarget';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

const ACCESS_KEY = (target.mock ? 'mock_' : '') + 'orbit_buyer_access_token';
const REFRESH_KEY = (target.mock ? 'mock_' : '') + 'orbit_buyer_refresh_token';

export interface StoredTokens {
  accessToken: string;
  refreshToken: string | null;
}

const memoryFallback: Record<string, string> = {};

async function setItem(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    memoryFallback[key] = value;
    try {
      globalThis.localStorage?.setItem(key, value);
    } catch {
      // ignore web storage errors
    }
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

async function getItem(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    try {
      return globalThis.localStorage?.getItem(key) ?? memoryFallback[key] ?? null;
    } catch {
      return memoryFallback[key] ?? null;
    }
  }
  return SecureStore.getItemAsync(key);
}

async function deleteItem(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    delete memoryFallback[key];
    try {
      globalThis.localStorage?.removeItem(key);
    } catch {
      // ignore
    }
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

export const authStorage = {
  async saveTokens(accessToken: string, refreshToken?: string | null): Promise<void> {
    await setItem(ACCESS_KEY, accessToken);
    if (refreshToken) {
      await setItem(REFRESH_KEY, refreshToken);
    }
  },

  async loadTokens(): Promise<StoredTokens | null> {
    try {
      const accessToken = await getItem(ACCESS_KEY);
      if (!accessToken) return null;
      const refreshToken = await getItem(REFRESH_KEY);
      return { accessToken, refreshToken };
    } catch {
      return null;
    }
  },

  async clearTokens(): Promise<void> {
    await Promise.allSettled([deleteItem(ACCESS_KEY), deleteItem(REFRESH_KEY)]);
  },
};

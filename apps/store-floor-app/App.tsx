import {target} from '../apiTarget';
import {useAutoOtaUpdate} from '../useAutoOtaUpdate';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as SecureStore from 'expo-secure-store';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { InventoryScreen } from './src/screens/InventoryScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { OrdersDispatchScreen } from './src/screens/OrdersDispatchScreen';
import { PutawayScreen } from './src/screens/PutawayScreen';
import { ReceiveScreen } from './src/screens/ReceiveScreen';
import { colors } from './src/theme';
import type { FloorTab, StaffUser } from './src/types';

const TOKEN_KEY = (target.mock ? 'mock_' : '') + 'orbit_store_floor_token';
const USER_KEY = (target.mock ? 'mock_' : '') + 'orbit_store_floor_user';
const STORE_KEY = (target.mock ? 'mock_' : '') + 'orbit_store_floor_code';

const TABS: Array<{ key: FloorTab; label: string; icon: keyof typeof Ionicons.glyphMap; activeIcon: keyof typeof Ionicons.glyphMap }> = [
  { key: 'receive', label: 'Receive', icon: 'download-outline', activeIcon: 'download' },
  { key: 'putaway', label: 'Putaway', icon: 'layers-outline', activeIcon: 'layers' },
  { key: 'orders', label: 'Orders', icon: 'receipt-outline', activeIcon: 'receipt' },
  { key: 'stock', label: 'Stock', icon: 'cube-outline', activeIcon: 'cube' },
];

function StoreFloorShell() {
  useAutoOtaUpdate();
  const insets = useSafeAreaInsets();
  const [booting, setBooting] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<StaffUser | null>(null);
  const [storeCode, setStoreCode] = useState<string | undefined>(undefined);
  const [tab, setTab] = useState<FloorTab>('orders');

  useEffect(() => {
    void (async () => {
      try {
        const [savedToken, savedUser, savedStore] = await Promise.all([
          SecureStore.getItemAsync(TOKEN_KEY),
          SecureStore.getItemAsync(USER_KEY),
          SecureStore.getItemAsync(STORE_KEY),
        ]);
        if (savedToken) setToken(savedToken);
        if (savedUser) setUser(JSON.parse(savedUser) as StaffUser);
        if (savedStore) setStoreCode(savedStore);
      } catch {
        // Ignore storage read errors on fresh boot
      } finally {
        setBooting(false);
      }
    })();
  }, []);

  const handleLoginSuccess = async (newToken: string, staff?: StaffUser, code?: string) => {
    setToken(newToken);
    setUser(staff ?? null);
    setStoreCode(code);
    await Promise.all([
      SecureStore.setItemAsync(TOKEN_KEY, newToken).catch(() => undefined),
      staff ? SecureStore.setItemAsync(USER_KEY, JSON.stringify(staff)).catch(() => undefined) : Promise.resolve(),
      code ? SecureStore.setItemAsync(STORE_KEY, code).catch(() => undefined) : Promise.resolve(),
    ]);
  };

  const handleLogout = () => {
    Alert.alert('Sign Out', 'End your Store Floor shift session on this device?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            await Promise.all([
              SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => undefined),
              SecureStore.deleteItemAsync(USER_KEY).catch(() => undefined),
              SecureStore.deleteItemAsync(STORE_KEY).catch(() => undefined),
            ]);
            setToken(null);
            setUser(null);
            setStoreCode(undefined);
          })();
        },
      },
    ]);
  };

  if (booting) {
    return (
      <View style={styles.bootWrap}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (!token) {
    return (
      <View style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <StatusBar style="dark" />
        <LoginScreen onSuccess={(tok, staff, code) => void handleLoginSuccess(tok, staff, code)} />
      </View>
    );
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <View style={styles.logoDot}>
            <Ionicons name="cube" size={16} color="#FFFFFF" />
          </View>
          <View>
            <Text style={styles.brand}>ORBIT Store Floor</Text>
            <Text style={styles.subText}>
              {storeCode ? `${storeCode} • ` : ''}
              {user?.fullName || user?.email || 'Store Staff'}
            </Text>
          </View>
        </View>
        <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Ionicons name="log-out-outline" size={20} color={colors.textSecondary} />
        </TouchableOpacity>
      </View>

      <View style={styles.body}>
        {tab === 'receive' && <ReceiveScreen token={token} />}
        {tab === 'putaway' && <PutawayScreen token={token} />}
        {tab === 'orders' && <OrdersDispatchScreen token={token} />}
        {tab === 'stock' && <InventoryScreen token={token} />}
      </View>

      <View style={[styles.tabBar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
        {TABS.map((t) => {
          const active = tab === t.key;
          return (
            <TouchableOpacity key={t.key} style={styles.tabItem} onPress={() => setTab(t.key)}>
              <Ionicons
                name={active ? t.activeIcon : t.icon}
                size={22}
                color={active ? colors.primary : colors.textMuted}
              />
              <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{t.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <StoreFloorShell />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  bootWrap: { flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logoDot: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brand: { fontSize: 15, fontWeight: '800', color: colors.text },
  subText: { fontSize: 11, color: colors.textMuted },
  logoutBtn: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.border,
  },
  body: { flex: 1, backgroundColor: colors.bg },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 8,
  },
  tabItem: { flex: 1, alignItems: 'center', gap: 3 },
  tabLabel: { fontSize: 11, fontWeight: '600', color: colors.textMuted },
  tabLabelActive: { color: colors.primary, fontWeight: '700' },
});

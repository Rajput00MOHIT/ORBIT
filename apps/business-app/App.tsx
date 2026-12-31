import {target} from '../apiTarget';
import {useAutoOtaUpdate} from '../useAutoOtaUpdate';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as SecureStore from 'expo-secure-store';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { COPY, Lang } from './src/i18n';
import { LoginScreen } from './src/screens/LoginScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import { ProductsScreen } from './src/screens/ProductsScreen';
import { StockScreen } from './src/screens/StockScreen';
import { OrdersScreen } from './src/screens/OrdersScreen';
import { MoreScreen } from './src/screens/MoreScreen';
import { colors } from './src/theme';

const SESSION_KEY = (target.mock ? 'mock_' : '') + 'orbit_business_session_v1';

interface Session {
  token: string;
  email: string;
  fullName: string;
  roles: string[];
}

type TabKey = 'home' | 'products' | 'stock' | 'orders' | 'more';

function BusinessShell() {
  useAutoOtaUpdate();
  const insets = useSafeAreaInsets();
  const [booting, setBooting] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [tab, setTab] = useState<TabKey>('home');
  const [lang, setLang] = useState<Lang>('en');

  useEffect(() => {
    void (async () => {
      try {
        const raw = await SecureStore.getItemAsync(SESSION_KEY);
        if (raw) setSession(JSON.parse(raw) as Session);
      } catch {
        // Ignore corrupted session
      } finally {
        setBooting(false);
      }
    })();
  }, []);

  const handleLoggedIn = async (next: Session) => {
    setSession(next);
    await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(next)).catch(() => undefined);
  };

  const handleLogout = async () => {
    setSession(null);
    await SecureStore.deleteItemAsync(SESSION_KEY).catch(() => undefined);
  };

  if (booting) {
    return (
      <View style={s.center}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (!session) {
    return (
      <>
        <StatusBar style="dark" />
        <LoginScreen onLoggedIn={handleLoggedIn} />
      </>
    );
  }

  const t = COPY[lang];
  const tabs: Array<{ key: TabKey; label: string; icon: keyof typeof Ionicons.glyphMap }> = [
    { key: 'home', label: t.tabs.home, icon: 'home-outline' },
    { key: 'products', label: t.tabs.products, icon: 'pricetags-outline' },
    { key: 'stock', label: t.tabs.stock, icon: 'cube-outline' },
    { key: 'orders', label: t.tabs.orders, icon: 'receipt-outline' },
    { key: 'more', label: t.tabs.more, icon: 'ellipsis-horizontal-circle-outline' },
  ];

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <StatusBar style="dark" />
      <View style={s.header}>
        <Text style={s.headerTitle}>ORBIT Business</Text>
        <Text style={s.headerSub}>{t.tabs[tab]}</Text>
      </View>

      <View style={{ flex: 1 }}>
        {tab === 'home' && <HomeScreen token={session.token} onNavigate={(next) => setTab(next)} />}
        {tab === 'products' && <ProductsScreen token={session.token} />}
        {tab === 'stock' && <StockScreen token={session.token} />}
        {tab === 'orders' && <OrdersScreen token={session.token} />}
        {tab === 'more' && (
          <MoreScreen
            token={session.token}
            userEmail={session.email}
            userName={session.fullName}
            lang={lang}
            onToggleLang={() => setLang((prev) => (prev === 'en' ? 'hi' : 'en'))}
            onLogout={() => void handleLogout()}
          />
        )}
      </View>

      <View style={[s.tabBar, { paddingBottom: Math.max(8, insets.bottom) }]}>
        {tabs.map((item) => {
          const active = tab === item.key;
          return (
            <TouchableOpacity key={item.key} style={s.tabBtn} onPress={() => setTab(item.key)}>
              <Ionicons name={item.icon} size={21} color={active ? colors.primary : colors.textMuted} />
              <Text style={[s.tabTxt, active && { color: colors.primary, fontWeight: '700' }]}>
                {item.label}
              </Text>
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
      <BusinessShell />
    </SafeAreaProvider>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.bg,
  },
  headerTitle: { fontSize: 17, fontWeight: '800', color: colors.text },
  headerSub: { fontSize: 12, fontWeight: '600', color: colors.textMuted },
  tabBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.bg,
    paddingTop: 8,
  },
  tabBtn: { flex: 1, alignItems: 'center', gap: 2, minHeight: 44 },
  tabTxt: { fontSize: 11, color: colors.textMuted, fontWeight: '500' },
});

import {target} from '../apiTarget';
import {useAutoOtaUpdate} from '../useAutoOtaUpdate';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as Location from 'expo-location';
import * as SecureStore from 'expo-secure-store';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { riderApi } from './src/api';
import { DeliveriesScreen } from './src/screens/DeliveriesScreen';
import { EarningsScreen } from './src/screens/EarningsScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { enqueueOfflineAction, flushOfflineQueue } from './src/services/offlineQueue';
import { colors } from './src/theme';
import type { DeliveryOrder, RiderEarnings, RiderTab } from './src/types';

const TOKEN_KEY = (target.mock ? 'mock_' : '') + 'orbit_rider_token';

function RiderShell() {
  useAutoOtaUpdate();
  const insets = useSafeAreaInsets();
  const [booting, setBooting] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [tab, setTab] = useState<RiderTab>('deliveries');

  const [deliveries, setDeliveries] = useState<DeliveryOrder[]>([]);
  const [earnings, setEarnings] = useState<RiderEarnings | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shiftBusy, setShiftBusy] = useState(false);

  const deliveriesRef = useRef<DeliveryOrder[]>([]);
  deliveriesRef.current = deliveries;
  const prevDeliveryCountRef = useRef<number | null>(null);

  useEffect(() => {
    void SecureStore.getItemAsync(TOKEN_KEY)
      .then((saved) => {
        if (saved) setToken(saved);
      })
      .catch(() => undefined)
      .finally(() => setBooting(false));
  }, []);

  const refresh = useCallback(async (silent = false) => {
    if (!token) return;
    if (!silent) setLoading(true);
    try {
      await flushOfflineQueue(token).catch(() => undefined);
      const [d, e] = await Promise.all([
        riderApi<DeliveryOrder[]>('/api/v1/rider/deliveries', { token }),
        riderApi<RiderEarnings>('/api/v1/rider/earnings', { token }),
      ]);
      const nextList = Array.isArray(d) ? d : [];
      if (prevDeliveryCountRef.current !== null && nextList.length > prevDeliveryCountRef.current) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      }
      prevDeliveryCountRef.current = nextList.length;
      setDeliveries(nextList);
      setEarnings(e);
      if (!silent) setError(null);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Unable to refresh deliveries.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  // Initial fetch + 5-second auto-polling + 10-second live GPS ping (uses ref to avoid stale closure)
  useEffect(() => {
    if (!token) return;
    void refresh(false);

    const pollTimer = setInterval(() => {
      void refresh(true);
    }, 5000);

    const gpsTimer = setInterval(() => {
      void (async () => {
        const active = deliveriesRef.current.find((d) => d.status === 'out_for_delivery');
        if (!active) return;
        try {
          const perm = await Location.getForegroundPermissionsAsync();
          if (!perm.granted) return;
          const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
          const payload = { orderId: active.id, lat: pos.coords.latitude, lng: pos.coords.longitude };
          try {
            await riderApi('/api/v1/rider/location', { method: 'POST', token, body: payload });
          } catch {
            await enqueueOfflineAction({ path: '/api/v1/rider/location', method: 'POST', body: payload });
          }
        } catch {
          // Ignore transient GPS failures
        }
      })();
    }, 10000);

    return () => {
      clearInterval(pollTimer);
      clearInterval(gpsTimer);
    };
  }, [token, refresh]);

  const handleLogin = async (newToken: string) => {
    setToken(newToken);
    await SecureStore.setItemAsync(TOKEN_KEY, newToken).catch(() => undefined);
  };

  const handleLogout = () => {
    Alert.alert('Sign Out', 'Sign out from ORBIT Rider on this device?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => undefined);
            setToken(null);
            setDeliveries([]);
            setEarnings(null);
          })();
        },
      },
    ]);
  };

  const handleCheckIn = async () => {
    if (!token) return;
    setShiftBusy(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission Required', 'Location permission is needed for 100m store check-in.');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      await riderApi('/api/v1/rider/shift/check-in', {
        method: 'POST',
        token,
        body: { lat: pos.coords.latitude, lng: pos.coords.longitude },
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert('Checked In', 'You are now Available for instant deliveries.');
      await refresh(true);
    } catch (e) {
      Alert.alert('Check-In Blocked', e instanceof Error ? e.message : 'Unable to check in.');
    } finally {
      setShiftBusy(false);
    }
  };

  const handleCheckOut = async () => {
    if (!token) return;
    setShiftBusy(true);
    try {
      await riderApi('/api/v1/rider/shift/check-out', { method: 'POST', token });
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      Alert.alert('Checked Out', 'Your shift has ended.');
      await refresh(true);
    } catch (e) {
      Alert.alert('Check-Out Blocked', e instanceof Error ? e.message : 'Unable to check out.');
    } finally {
      setShiftBusy(false);
    }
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
        <LoginScreen onSuccess={(tok) => void handleLogin(tok)} />
      </View>
    );
  }

  const onShift = earnings?.shiftStatus && earnings.shiftStatus !== 'off_shift';

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <View style={styles.logoDot}>
            <Ionicons name="bicycle" size={16} color="#FFFFFF" />
          </View>
          <View>
            <Text style={styles.brand}>{earnings?.riderName || 'ORBIT Rider'}</Text>
            <Text style={styles.subText}>
              Shift: {(earnings?.shiftStatus ?? 'off_shift').toUpperCase()}
            </Text>
          </View>
        </View>
        <View style={styles.headerActions}>
          <TouchableOpacity
            style={[styles.shiftBtn, onShift ? styles.shiftBtnOut : styles.shiftBtnIn]}
            disabled={shiftBusy}
            onPress={() => void (onShift ? handleCheckOut() : handleCheckIn())}
          >
            {shiftBusy ? (
              <ActivityIndicator size="small" color={onShift ? colors.textSecondary : '#FFFFFF'} />
            ) : (
              <Text style={[styles.shiftBtnText, onShift && { color: colors.textSecondary }]}>
                {onShift ? 'Check Out' : 'Check In'}
              </Text>
            )}
          </TouchableOpacity>
          <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="log-out-outline" size={19} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.body}>
        {tab === 'deliveries' ? (
          <DeliveriesScreen
            token={token}
            deliveries={deliveries}
            loading={loading}
            refreshing={refreshing}
            error={error}
            onRefresh={() => {
              setRefreshing(true);
              void refresh(true);
            }}
          />
        ) : (
          <EarningsScreen
            earnings={earnings}
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void refresh(true);
            }}
          />
        )}
      </View>

      <View style={[styles.tabBar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
        <TouchableOpacity style={styles.tabItem} onPress={() => setTab('deliveries')}>
          <Ionicons
            name={tab === 'deliveries' ? 'navigate' : 'navigate-outline'}
            size={22}
            color={tab === 'deliveries' ? colors.primary : colors.textMuted}
          />
          <Text style={[styles.tabLabel, tab === 'deliveries' && styles.tabLabelActive]}>
            Deliveries ({deliveries.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.tabItem} onPress={() => setTab('earnings')}>
          <Ionicons
            name={tab === 'earnings' ? 'wallet' : 'wallet-outline'}
            size={22}
            color={tab === 'earnings' ? colors.primary : colors.textMuted}
          />
          <Text style={[styles.tabLabel, tab === 'earnings' && styles.tabLabelActive]}>Earnings & COD</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <RiderShell />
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
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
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
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  shiftBtn: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, minWidth: 74, alignItems: 'center' },
  shiftBtnIn: { backgroundColor: colors.primary },
  shiftBtnOut: { backgroundColor: colors.surfaceAlt, borderWidth: 1, borderColor: colors.border },
  shiftBtnText: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },
  logoutBtn: {
    padding: 7,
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

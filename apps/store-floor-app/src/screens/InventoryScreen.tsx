import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { storeApi } from '../api';
import { colors, radius, sharedStyles } from '../theme';
import type { InventoryRow, LocationRow } from '../types';

interface InventoryScreenProps {
  token: string;
}

export function InventoryScreen({ token }: InventoryScreenProps) {
  const [items, setItems] = useState<InventoryRow[]>([]);
  const [locations, setLocations] = useState<LocationRow[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Temp log state
  const [selectedZoneId, setSelectedZoneId] = useState<string>('');
  const [tempC, setTempC] = useState('');
  const [tempNotes, setTempNotes] = useState('');
  const [loggingTemp, setLoggingTemp] = useState(false);

  // Store pause state
  const [storePaused, setStorePaused] = useState(false);
  const [togglingPause, setTogglingPause] = useState(false);
  const [shiftActive, setShiftActive] = useState(false);
  const [shiftBusy, setShiftBusy] = useState(false);

  // Cycle count / shrinkage modal state
  const [modalItem, setModalItem] = useState<InventoryRow | null>(null);
  const [modalMode, setModalMode] = useState<'count' | 'shrinkage'>('count');
  const [modalQty, setModalQty] = useState('');
  const [shrinkReason, setShrinkReason] = useState<'damaged' | 'expired' | 'missing' | 'spoilage'>('damaged');
  const [modalNotes, setModalNotes] = useState('');
  const [savingAdj, setSavingAdj] = useState(false);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const [inv, locs, status, shift] = await Promise.all([
        storeApi<InventoryRow[]>('/api/v1/store/inventory', { token }),
        storeApi<LocationRow[]>('/api/v1/store/locations', { token }),
        storeApi<{ isPaused: boolean } | null>('/api/v1/store/status', { token }).catch(() => null),
        storeApi<{ active: boolean } | null>('/api/v1/store/staff/shift/current', { token }).catch(() => null),
      ]);
      if (status) {
        setStorePaused(Boolean(status.isPaused));
      }
      if (shift) {
        setShiftActive(Boolean(shift.active));
      }
      setItems(Array.isArray(inv) ? inv : []);
      const locArr = Array.isArray(locs) ? locs : [];
      setLocations(locArr);
      if (!selectedZoneId && locArr[0]) {
        setSelectedZoneId(locArr[0].zoneId);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load store inventory.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token, selectedZoneId]);

  useEffect(() => {
    void load();
  }, [load]);

  const zones = useMemo(() => {
    const map = new Map<string, { zoneId: string; zoneCode: string; environmentType: string }>();
    for (const l of locations) {
      if (!map.has(l.zoneId)) {
        map.set(l.zoneId, { zoneId: l.zoneId, zoneCode: l.zoneCode, environmentType: l.environmentType });
      }
    }
    return Array.from(map.values());
  }, [locations]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items.slice(0, 60);
    return items.filter(
      (i) =>
        i.productName.toLowerCase().includes(q) ||
        i.skuCode.toLowerCase().includes(q) ||
        i.locationCode.toLowerCase().includes(q),
    );
  }, [items, search]);

  const submitTempLog = async () => {
    if (!selectedZoneId) {
      setError('Select a storage zone first.');
      return;
    }
    if (tempC.trim() === '' || Number.isNaN(Number(tempC))) {
      setError('Enter a valid temperature reading in °C.');
      return;
    }
    setLoggingTemp(true);
    setError(null);
    try {
      const res = await storeApi<{ tempC: number; inRange: boolean }>('/api/v1/store/temperature-logs', {
        method: 'POST',
        token,
        body: {
          warehouseId: undefined,
          zoneId: selectedZoneId,
          tempC: Number(tempC),
          ...(tempNotes.trim() ? { notes: tempNotes.trim() } : {}),
        },
      });
      void Haptics.notificationAsync(
        res.inRange ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning,
      );
      Alert.alert(
        res.inRange ? 'Temperature Logged (OK)' : 'Alert: Out of Range',
        `Recorded ${res.tempC}°C. ${res.inRange ? 'Within safe zone limits.' : 'Please inspect cooling unit immediately!'}`,
      );
      setTempC('');
      setTempNotes('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to log temperature. Ensure your account has zone access.');
    } finally {
      setLoggingTemp(false);
    }
  };

  const handleTogglePause = async (nextVal: boolean) => {
    setTogglingPause(true);
    setError(null);
    try {
      await storeApi('/api/v1/store/pause', {
        method: 'POST',
        token,
        body: {
          paused: nextVal,
          reason: nextVal ? 'Paused from Store Floor handheld' : undefined,
        },
      });
      setStorePaused(nextVal);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Store pause requires store manager role.');
    } finally {
      setTogglingPause(false);
    }
  };

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={colors.primary} />}
    >
      {error ? (
        <View style={sharedStyles.errorBanner}>
          <Ionicons name="alert-circle" size={18} color={colors.danger} />
          <Text style={sharedStyles.errorBannerText}>{error}</Text>
        </View>
      ) : null}

      {/* Staff Shift Clock-In / Clock-Out */}
      <View style={sharedStyles.card}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <Text style={sharedStyles.cardTitle}>My Shift Attendance</Text>
            <Text style={sharedStyles.muted}>
              {shiftActive ? 'Clocked in — shift active' : 'Clocked out — start shift to log hours'}
            </Text>
          </View>
          <TouchableOpacity
            style={[shiftActive ? sharedStyles.btnSecondary : sharedStyles.btnPrimary, shiftBusy && sharedStyles.btnDisabled]}
            disabled={shiftBusy}
            onPress={() => {
              void (async () => {
                setShiftBusy(true);
                try {
                  if (shiftActive) {
                    await storeApi('/api/v1/store/staff/shift/clock-out', { method: 'POST', token });
                    setShiftActive(false);
                  } else {
                    await storeApi('/api/v1/store/staff/shift/clock-in', { method: 'POST', token });
                    setShiftActive(true);
                  }
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                } catch (e) {
                  setError(e instanceof Error ? e.message : 'Unable to update shift.');
                } finally {
                  setShiftBusy(false);
                }
              })();
            }}
          >
            <Ionicons name={shiftActive ? 'stop-circle-outline' : 'play-circle-outline'} size={16} color={shiftActive ? colors.textSecondary : '#FFFFFF'} />
            <Text style={shiftActive ? sharedStyles.btnSecondaryText : sharedStyles.btnPrimaryText}>
              {shiftActive ? 'Clock Out' : 'Clock In'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Store Status Toggle */}
      <View style={sharedStyles.card}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <Text style={sharedStyles.cardTitle}>Store Intake Status</Text>
            <Text style={sharedStyles.muted}>
              {storePaused ? 'Paused — blocking new buyer orders' : 'Active — accepting instant orders'}
            </Text>
          </View>
          <Switch
            value={!storePaused}
            disabled={togglingPause}
            onValueChange={(active) => void handleTogglePause(!active)}
            trackColor={{ false: colors.dangerBorder, true: colors.successBorder }}
            thumbColor={storePaused ? colors.danger : colors.success}
          />
        </View>
      </View>

      {/* Cold-Chain Temp Log */}
      <View style={sharedStyles.card}>
        <Text style={sharedStyles.sectionTitle}>Cold-Chain Temperature Log</Text>
        <View style={styles.zoneWrap}>
          {zones.map((z) => {
            const active = selectedZoneId === z.zoneId;
            return (
              <TouchableOpacity
                key={z.zoneId}
                style={[styles.zoneChip, active && styles.zoneChipActive]}
                onPress={() => setSelectedZoneId(z.zoneId)}
              >
                <Text style={[styles.zoneChipText, active && { color: colors.primary }]}>
                  {z.zoneCode} ({z.environmentType})
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <View style={styles.tempRow}>
          <TextInput
            style={[sharedStyles.input, { width: 105, marginBottom: 0 }]}
            placeholder="Temp °C"
            placeholderTextColor={colors.textSubtle}
            value={tempC}
            onChangeText={setTempC}
            keyboardType="numbers-and-punctuation"
          />
          <TextInput
            style={[sharedStyles.input, { flex: 1, marginBottom: 0 }]}
            placeholder="Notes (optional)"
            placeholderTextColor={colors.textSubtle}
            value={tempNotes}
            onChangeText={setTempNotes}
          />
        </View>
        <TouchableOpacity
          style={[sharedStyles.btnPrimary, { marginTop: 10 }, loggingTemp && sharedStyles.btnDisabled]}
          disabled={loggingTemp}
          onPress={() => void submitTempLog()}
        >
          {loggingTemp ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <>
              <Ionicons name="thermometer-outline" size={16} color="#FFFFFF" />
              <Text style={sharedStyles.btnPrimaryText}>Log Zone Temperature</Text>
            </>
          )}
        </TouchableOpacity>
      </View>

      {/* Live Inventory List */}
      <Text style={sharedStyles.sectionTitle}>Live Stock Balances ({items.length})</Text>
      <TextInput
        style={sharedStyles.input}
        placeholder="Search SKU, product name, or bin..."
        placeholderTextColor={colors.textSubtle}
        value={search}
        onChangeText={setSearch}
      />

      {loading ? (
        <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 24 }} />
      ) : filteredItems.length === 0 ? (
        <View style={sharedStyles.emptyBox}>
          <Ionicons name="cube-outline" size={34} color={colors.textSubtle} />
          <Text style={sharedStyles.cardTitle}>No Stock Found</Text>
        </View>
      ) : (
        filteredItems.map((i) => (
          <View key={i.balanceId} style={sharedStyles.card}>
            <View style={styles.rowBetween}>
              <Text style={[sharedStyles.cardTitle, { flex: 1 }]}>{i.productName}</Text>
              <View style={[sharedStyles.badge, i.availableQty <= 5 && styles.lowBadge]}>
                <Text style={[sharedStyles.badgeText, i.availableQty <= 5 && { color: colors.danger }]}>
                  {i.availableQty} avail
                </Text>
              </View>
            </View>
            <Text style={[sharedStyles.muted, { marginTop: 4 }]}>
              {i.skuCode} • Bin: {i.locationCode} ({i.zoneCode}) • On-hand: {i.onHandQty} / Reserved: {i.reservedQty}
            </Text>
            {i.expiryDate ? <Text style={sharedStyles.muted}>Batch: {i.batchNumber ?? '-'} • Exp: {i.expiryDate}</Text> : null}
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
              <TouchableOpacity
                style={[sharedStyles.btnSecondary, { flex: 1 }]}
                onPress={() => {
                  setModalItem(i);
                  setModalMode('count');
                  setModalQty(String(i.onHandQty));
                  setModalNotes('');
                }}
              >
                <Ionicons name="calculator-outline" size={15} color={colors.primary} />
                <Text style={[sharedStyles.btnSecondaryText, { color: colors.primary }]}>Cycle Count</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[sharedStyles.btnSecondary, { flex: 1 }]}
                onPress={() => {
                  setModalItem(i);
                  setModalMode('shrinkage');
                  setModalQty('1');
                  setShrinkReason('damaged');
                  setModalNotes('');
                }}
              >
                <Ionicons name="trash-outline" size={15} color={colors.danger} />
                <Text style={[sharedStyles.btnSecondaryText, { color: colors.danger }]}>Shrinkage</Text>
              </TouchableOpacity>
            </View>
          </View>
        ))
      )}

      <Modal visible={modalItem !== null} transparent animationType="slide" onRequestClose={() => setModalItem(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.rowBetween}>
              <Text style={sharedStyles.sectionTitle}>
                {modalMode === 'count' ? 'Cycle Count' : 'Report Shrinkage'} • {modalItem?.skuCode}
              </Text>
              <TouchableOpacity onPress={() => setModalItem(null)}>
                <Ionicons name="close" size={22} color={colors.text} />
              </TouchableOpacity>
            </View>
            <Text style={[sharedStyles.muted, { marginBottom: 10 }]}>
              {modalItem?.productName} • On-hand: {modalItem?.onHandQty} (Reserved: {modalItem?.reservedQty})
            </Text>

            {modalMode === 'shrinkage' && (
              <View style={styles.zoneWrap}>
                {(['damaged', 'expired', 'missing', 'spoilage'] as const).map((r) => (
                  <TouchableOpacity
                    key={r}
                    style={[styles.zoneChip, shrinkReason === r && styles.zoneChipActive]}
                    onPress={() => setShrinkReason(r)}
                  >
                    <Text style={[styles.zoneChipText, shrinkReason === r && { color: colors.primary }]}>
                      {r.toUpperCase()}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            <TextInput
              style={sharedStyles.input}
              placeholder={modalMode === 'count' ? 'Physical Counted Qty' : 'Write-off Qty'}
              placeholderTextColor={colors.textSubtle}
              value={modalQty}
              onChangeText={setModalQty}
              keyboardType="numeric"
            />
            <TextInput
              style={sharedStyles.input}
              placeholder="Notes (optional)"
              placeholderTextColor={colors.textSubtle}
              value={modalNotes}
              onChangeText={setModalNotes}
            />
            <TouchableOpacity
              style={[sharedStyles.btnPrimary, savingAdj && sharedStyles.btnDisabled]}
              disabled={savingAdj}
              onPress={() => {
                if (!modalItem) return;
                void (async () => {
                  setSavingAdj(true);
                  try {
                    const qtyNum = Number(modalQty);
                    if (Number.isNaN(qtyNum) || qtyNum < 0) {
                      Alert.alert('Invalid Qty', 'Enter a valid non-negative number.');
                      return;
                    }
                    if (modalMode === 'count') {
                      const res = await storeApi<{ varianceQty: number; adjusted: boolean }>(
                        '/api/v1/store/inventory/cycle-count',
                        {
                          method: 'POST',
                          token,
                          body: { balanceId: modalItem.balanceId, countedQty: qtyNum, ...(modalNotes.trim() ? { notes: modalNotes.trim() } : {}) },
                        },
                      );
                      Alert.alert('Cycle Count Saved', res.adjusted ? `Stock adjusted by ${res.varianceQty > 0 ? '+' : ''}${res.varianceQty}.` : 'Count matched system stock (0 variance).');
                    } else {
                      await storeApi('/api/v1/store/inventory/shrinkage', {
                        method: 'POST',
                        token,
                        body: { balanceId: modalItem.balanceId, qty: qtyNum, reason: shrinkReason, ...(modalNotes.trim() ? { notes: modalNotes.trim() } : {}) },
                      });
                      Alert.alert('Shrinkage Logged', `Wrote off ${qtyNum} unit(s) (${shrinkReason}).`);
                    }
                    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                    setModalItem(null);
                    await load(true);
                  } catch (e) {
                    Alert.alert('Update Failed', e instanceof Error ? e.message : 'Unable to save adjustment.');
                  } finally {
                    setSavingAdj(false);
                  }
                })();
              }}
            >
              {savingAdj ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={sharedStyles.btnPrimaryText}>
                  {modalMode === 'count' ? 'Save Cycle Count' : 'Log Shrinkage Write-Off'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 14, paddingBottom: 28 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  zoneWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  zoneChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.border,
  },
  zoneChipActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primaryBorder,
  },
  zoneChipText: { fontSize: 11, fontWeight: '700', color: colors.textSecondary },
  tempRow: { flexDirection: 'row', gap: 8 },
  lowBadge: { backgroundColor: colors.dangerSoft, borderColor: colors.dangerBorder },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 18,
    paddingBottom: 30,
  },
});

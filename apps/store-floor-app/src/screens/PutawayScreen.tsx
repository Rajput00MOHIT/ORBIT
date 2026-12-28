import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { storeApi } from '../api';
import { ScannerModal } from '../components/ScannerModal';
import { colors, radius, sharedStyles } from '../theme';
import type { PutawaySuggestion, PutawayTask } from '../types';

interface PutawayScreenProps {
  token: string;
}

export function PutawayScreen({ token }: PutawayScreenProps) {
  const [tasks, setTasks] = useState<PutawayTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [activeTask, setActiveTask] = useState<PutawayTask | null>(null);
  const [suggestions, setSuggestions] = useState<PutawaySuggestion[]>([]);
  const [selectedLocId, setSelectedLocId] = useState('');
  const [selectedLocCode, setSelectedLocCode] = useState('');
  const [qty, setQty] = useState('');
  const [scanOpen, setScanOpen] = useState(false);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const data = await storeApi<PutawayTask[]>('/api/v1/store/putaway/tasks', { token });
      setTasks(Array.isArray(data) ? data : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load putaway queue.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const openTask = async (task: PutawayTask) => {
    setBusyId(task.id);
    setError(null);
    try {
      const sug = await storeApi<PutawaySuggestion[]>(`/api/v1/store/putaway/tasks/${task.id}/suggestions`, { token });
      setActiveTask(task);
      setSuggestions(Array.isArray(sug) ? sug : []);
      const remaining = Math.max(1, task.targetQty - (task.placedQty ?? 0));
      setQty(String(remaining));
      if (sug[0]) {
        setSelectedLocId(sug[0].locationId);
        setSelectedLocCode(sug[0].locationCode);
      } else {
        setSelectedLocId('');
        setSelectedLocCode('');
      }
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load bin suggestions.');
    } finally {
      setBusyId(null);
    }
  };

  const confirmPutaway = async () => {
    if (!activeTask) return;
    if (!selectedLocId) {
      setError('Select or scan a destination bin first.');
      return;
    }
    const parsedQty = Math.max(1, Number(qty || 0));
    setBusyId('confirm');
    setError(null);
    try {
      const res = await storeApi<{ locationCode: string; placedQty: number }>(
        `/api/v1/store/putaway/tasks/${activeTask.id}/confirm`,
        {
          method: 'POST',
          token,
          body: { locationId: selectedLocId, qty: parsedQty },
        },
      );
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert('Putaway Complete', `Placed ${res.placedQty} unit(s) into ${res.locationCode}.`);
      setActiveTask(null);
      await load(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to confirm putaway.');
    } finally {
      setBusyId(null);
    }
  };

  const handleScanBin = (code: string) => {
    const match = suggestions.find((s) => s.locationCode.toUpperCase() === code.toUpperCase());
    if (match) {
      setSelectedLocId(match.locationId);
      setSelectedLocCode(match.locationCode);
    } else {
      Alert.alert('Bin Check', `Scanned "${code}" is not in top-3 suggested bins. Select a valid zone bin.`);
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

      {activeTask ? (
        <View>
          <View style={styles.headerRow}>
            <TouchableOpacity style={sharedStyles.btnSecondary} onPress={() => setActiveTask(null)}>
              <Ionicons name="arrow-back" size={16} color={colors.textSecondary} />
              <Text style={sharedStyles.btnSecondaryText}>Back</Text>
            </TouchableOpacity>
            <TouchableOpacity style={sharedStyles.btnSecondary} onPress={() => setScanOpen(true)}>
              <Ionicons name="scan-outline" size={16} color={colors.primary} />
              <Text style={[sharedStyles.btnSecondaryText, { color: colors.primary }]}>Scan Bin</Text>
            </TouchableOpacity>
          </View>

          <View style={sharedStyles.card}>
            <Text style={sharedStyles.cardTitle}>{activeTask.taskNumber} — {activeTask.productName}</Text>
            <Text style={[sharedStyles.muted, { marginTop: 4 }]}>
              Target: {activeTask.targetQty} • Zone: {activeTask.storageCondition.toUpperCase()} • Dock: {activeTask.dockAgeMinutes}m
            </Text>
          </View>

          <Text style={sharedStyles.sectionTitle}>Top-3 Suggested Bins</Text>
          {suggestions.map((s) => {
            const active = selectedLocId === s.locationId;
            return (
              <TouchableOpacity
                key={s.locationId}
                style={[sharedStyles.card, active && styles.activeBin]}
                onPress={() => {
                  setSelectedLocId(s.locationId);
                  setSelectedLocCode(s.locationCode);
                }}
              >
                <View style={styles.rowBetween}>
                  <Text style={sharedStyles.cardTitle}>{s.locationCode}</Text>
                  <Ionicons
                    name={active ? 'radio-button-on' : 'radio-button-off'}
                    size={20}
                    color={active ? colors.primary : colors.textSubtle}
                  />
                </View>
                <Text style={sharedStyles.muted}>
                  Zone: {s.zoneCode} • Reason: {s.reason}
                  {s.sameSkuQty > 0 ? ` (${s.sameSkuQty} on shelf)` : ''}
                </Text>
              </TouchableOpacity>
            );
          })}

          <View style={sharedStyles.card}>
            <Text style={styles.label}>Selected Bin</Text>
            <Text style={[sharedStyles.cardTitle, { color: colors.primary, marginBottom: 10 }]}>
              {selectedLocCode || 'None selected'}
            </Text>
            <Text style={styles.label}>Quantity to Place</Text>
            <TextInput
              style={sharedStyles.input}
              value={qty}
              onChangeText={setQty}
              keyboardType="numeric"
              placeholder="Quantity"
              placeholderTextColor={colors.textSubtle}
            />
            <TouchableOpacity
              style={[sharedStyles.btnPrimary, busyId === 'confirm' && sharedStyles.btnDisabled]}
              disabled={busyId === 'confirm'}
              onPress={() => void confirmPutaway()}
            >
              {busyId === 'confirm' ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Ionicons name="checkmark-done-outline" size={18} color="#FFFFFF" />
                  <Text style={sharedStyles.btnPrimaryText}>Confirm Putaway</Text>
                </>
              )}
            </TouchableOpacity>
          </View>

          <ScannerModal
            visible={scanOpen}
            title="Scan Putaway Bin"
            hint="Scan the destination shelf/bin barcode"
            onScan={handleScanBin}
            onClose={() => setScanOpen(false)}
          />
        </View>
      ) : (
        <View>
          <Text style={sharedStyles.sectionTitle}>Putaway Queue — Cold-Chain First ({tasks.length})</Text>
          {loading ? (
            <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 40 }} />
          ) : tasks.length === 0 ? (
            <View style={sharedStyles.emptyBox}>
              <Ionicons name="layers-outline" size={36} color={colors.textSubtle} />
              <Text style={sharedStyles.cardTitle}>Dock is Clear</Text>
              <Text style={sharedStyles.muted}>All received items have been shelved.</Text>
            </View>
          ) : (
            tasks.map((t) => {
              const urgent = t.dockAgeMinutes >= 10 || t.storageCondition === 'frozen' || t.storageCondition === 'chilled';
              return (
                <View key={t.id} style={[sharedStyles.card, urgent && styles.warnCard]}>
                  <View style={styles.rowBetween}>
                    <Text style={[sharedStyles.cardTitle, { flex: 1 }]}>{t.productName}</Text>
                    <View style={[sharedStyles.badge, urgent && styles.urgentBadge]}>
                      <Text style={[sharedStyles.badgeText, urgent && { color: colors.warning }]}>
                        {t.storageCondition.toUpperCase()}
                      </Text>
                    </View>
                  </View>
                  <Text style={[sharedStyles.muted, { marginTop: 4, marginBottom: 10 }]}>
                    {t.taskNumber} • Qty: {t.targetQty} • Dock age: {t.dockAgeMinutes} min
                  </Text>
                  <TouchableOpacity
                    style={[sharedStyles.btnPrimary, busyId === t.id && sharedStyles.btnDisabled]}
                    disabled={busyId === t.id}
                    onPress={() => void openTask(t)}
                  >
                    {busyId === t.id ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <>
                        <Ionicons name="navigate-outline" size={16} color="#FFFFFF" />
                        <Text style={sharedStyles.btnPrimaryText}>Get Bin Suggestions</Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>
              );
            })
          )}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 14, paddingBottom: 28 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  warnCard: { borderColor: colors.warningBorder, borderWidth: 1.5 },
  urgentBadge: { backgroundColor: colors.warningSoft, borderColor: colors.warningBorder },
  activeBin: { borderColor: colors.primary, borderWidth: 1.5, backgroundColor: colors.primarySoft },
  label: { fontSize: 11, fontWeight: '600', color: colors.textMuted, marginBottom: 4 },
});

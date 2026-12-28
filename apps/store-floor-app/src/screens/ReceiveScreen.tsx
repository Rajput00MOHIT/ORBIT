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
import type { ArrivalRow, ReceiptDetail } from '../types';

interface ReceiveScreenProps {
  token: string;
}

export function ReceiveScreen({ token }: ReceiveScreenProps) {
  const [arrivals, setArrivals] = useState<ArrivalRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [activeReceipt, setActiveReceipt] = useState<ReceiptDetail | null>(null);
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null);
  const [goodQty, setGoodQty] = useState('');
  const [damagedQty, setDamagedQty] = useState('0');
  const [tempC, setTempC] = useState('');
  const [scanOpen, setScanOpen] = useState(false);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const data = await storeApi<ArrivalRow[]>('/api/v1/store/arrivals', { token });
      setArrivals(Array.isArray(data) ? data : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load arrivals.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const openReceipt = async (arrival: ArrivalRow) => {
    setBusyId(arrival.id);
    setError(null);
    try {
      const rec = arrival.receiptId
        ? await storeApi<ReceiptDetail>(`/api/v1/store/receipts/${arrival.receiptId}`, { token })
        : await storeApi<ReceiptDetail>(`/api/v1/store/asns/${arrival.id}/arrive`, { method: 'POST', token });
      setActiveReceipt(rec);
      const first = rec.lines[0];
      if (first) {
        setSelectedLineId(first.id);
        setGoodQty(String(first.goodQty > 0 ? first.goodQty : first.expectedQty));
        setDamagedQty(String(first.damagedQty ?? 0));
        setTempC(first.measuredTempC != null ? String(first.measuredTempC) : '');
      }
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to open receipt.');
    } finally {
      setBusyId(null);
    }
  };

  const saveLine = async (lineId: string) => {
    if (!activeReceipt) return;
    setBusyId(lineId);
    setError(null);
    try {
      const parsedGood = Math.max(0, Number(goodQty || 0));
      const parsedDamaged = Math.max(0, Number(damagedQty || 0));
      const updated = await storeApi<ReceiptDetail>(`/api/v1/store/receipts/${activeReceipt.id}/lines/${lineId}`, {
        method: 'PUT',
        token,
        body: {
          goodQty: parsedGood,
          damagedQty: parsedDamaged,
          rejectedExpiryQty: 0,
          rejectedTempQty: 0,
          excessQty: 0,
          ...(tempC.trim() !== '' ? { measuredTempC: Number(tempC) } : {}),
        },
      });
      setActiveReceipt(updated);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save line count.');
    } finally {
      setBusyId(null);
    }
  };

  const confirmGrn = async () => {
    if (!activeReceipt) return;
    setBusyId('confirm');
    setError(null);
    try {
      await storeApi(`/api/v1/store/receipts/${activeReceipt.id}/confirm`, { method: 'POST', token });
      let stickerMsg = 'GRN confirmed and putaway tasks queued.';
      try {
        const stickers = await storeApi<{ count?: number; labels?: unknown[] }>(
          `/api/v1/store/receipts/${activeReceipt.id}/stickers/print`,
          { method: 'POST', token, body: { format: 'zpl' } },
        );
        const cnt = stickers.count ?? stickers.labels?.length ?? 0;
        stickerMsg = `GRN confirmed. ${cnt} unit sticker(s) queued (50×25mm ZPL).`;
      } catch {
        // Stickers optional if already printed
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert('Receiving Complete', stickerMsg);
      setActiveReceipt(null);
      await load(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to confirm GRN.');
    } finally {
      setBusyId(null);
    }
  };

  const handleScanSku = (code: string) => {
    if (!activeReceipt) return;
    const match = activeReceipt.lines.find((l) => l.skuCode.toUpperCase() === code.toUpperCase());
    if (match) {
      setSelectedLineId(match.id);
      setGoodQty(String(match.goodQty > 0 ? match.goodQty : match.expectedQty));
      setDamagedQty(String(match.damagedQty ?? 0));
      setTempC(match.measuredTempC != null ? String(match.measuredTempC) : '');
    } else {
      Alert.alert('SKU Not in Receipt', `Scanned "${code}" does not match any line on this receipt.`);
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

      {activeReceipt ? (
        <View>
          <View style={styles.recHeader}>
            <TouchableOpacity style={sharedStyles.btnSecondary} onPress={() => setActiveReceipt(null)}>
              <Ionicons name="arrow-back" size={16} color={colors.textSecondary} />
              <Text style={sharedStyles.btnSecondaryText}>Back to Arrivals</Text>
            </TouchableOpacity>
            <TouchableOpacity style={sharedStyles.btnSecondary} onPress={() => setScanOpen(true)}>
              <Ionicons name="scan-outline" size={16} color={colors.primary} />
              <Text style={[sharedStyles.btnSecondaryText, { color: colors.primary }]}>Scan SKU</Text>
            </TouchableOpacity>
          </View>

          <Text style={sharedStyles.sectionTitle}>
            Receipt Counting {activeReceipt.receiptNumber ? `• ${activeReceipt.receiptNumber}` : ''}
          </Text>

          {activeReceipt.lines.map((l) => {
            const isSelected = selectedLineId === l.id;
            const cold = l.storageCondition === 'chilled' || l.storageCondition === 'frozen';
            return (
              <TouchableOpacity
                key={l.id}
                style={[sharedStyles.card, isSelected && styles.selectedCard, l.tempOutOfRange && styles.tempBadCard]}
                activeOpacity={0.85}
                onPress={() => {
                  setSelectedLineId(l.id);
                  setGoodQty(String(l.goodQty > 0 ? l.goodQty : l.expectedQty));
                  setDamagedQty(String(l.damagedQty ?? 0));
                  setTempC(l.measuredTempC != null ? String(l.measuredTempC) : '');
                }}
              >
                <View style={styles.rowBetween}>
                  <Text style={[sharedStyles.cardTitle, { flex: 1 }]}>{l.productName}</Text>
                  <View style={[sharedStyles.badge, cold && styles.coldBadge]}>
                    <Text style={[sharedStyles.badgeText, cold && { color: colors.warning }]}>
                      {l.storageCondition.toUpperCase()}
                    </Text>
                  </View>
                </View>
                <Text style={sharedStyles.muted}>
                  SKU: {l.skuCode} • Expected: {l.expectedQty} • Good: {l.goodQty}
                  {l.damagedQty > 0 ? ` • Dmg: ${l.damagedQty}` : ''}
                  {l.tempOutOfRange ? ' • TEMP REJECTED' : ''}
                </Text>

                {isSelected && (
                  <View style={styles.lineEditor}>
                    <View style={styles.qtyRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.inputLabel}>Good Qty</Text>
                        <TextInput
                          style={[sharedStyles.input, { marginBottom: 0 }]}
                          value={goodQty}
                          onChangeText={setGoodQty}
                          keyboardType="numeric"
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.inputLabel}>Damaged</Text>
                        <TextInput
                          style={[sharedStyles.input, { marginBottom: 0 }]}
                          value={damagedQty}
                          onChangeText={setDamagedQty}
                          keyboardType="numeric"
                        />
                      </View>
                      {cold && (
                        <View style={{ flex: 1 }}>
                          <Text style={styles.inputLabel}>Temp °C</Text>
                          <TextInput
                            style={[sharedStyles.input, { marginBottom: 0 }]}
                            placeholder="e.g. 4"
                            placeholderTextColor={colors.textSubtle}
                            value={tempC}
                            onChangeText={setTempC}
                            keyboardType="numbers-and-punctuation"
                          />
                        </View>
                      )}
                    </View>
                    <TouchableOpacity
                      style={[sharedStyles.btnPrimary, { marginTop: 10 }, busyId === l.id && sharedStyles.btnDisabled]}
                      disabled={busyId === l.id}
                      onPress={() => void saveLine(l.id)}
                    >
                      {busyId === l.id ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <>
                          <Ionicons name="checkmark-circle-outline" size={16} color="#FFFFFF" />
                          <Text style={sharedStyles.btnPrimaryText}>Save Line Count</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                )}
              </TouchableOpacity>
            );
          })}

          <TouchableOpacity
            style={[sharedStyles.btnPrimary, { marginTop: 6 }, busyId === 'confirm' && sharedStyles.btnDisabled]}
            disabled={busyId === 'confirm'}
            onPress={() => void confirmGrn()}
          >
            {busyId === 'confirm' ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <>
                <Ionicons name="print-outline" size={18} color="#FFFFFF" />
                <Text style={sharedStyles.btnPrimaryText}>Confirm GRN & Print Stickers</Text>
              </>
            )}
          </TouchableOpacity>

          <ScannerModal
            visible={scanOpen}
            title="Scan Received SKU"
            hint="Match an item on this receipt"
            onScan={handleScanSku}
            onClose={() => setScanOpen(false)}
          />
        </View>
      ) : (
        <View>
          <Text style={sharedStyles.sectionTitle}>Today's Inbound Arrivals ({arrivals.length})</Text>
          {loading ? (
            <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 40 }} />
          ) : arrivals.length === 0 ? (
            <View style={sharedStyles.emptyBox}>
              <Ionicons name="boat-outline" size={36} color={colors.textSubtle} />
              <Text style={sharedStyles.cardTitle}>No Pending Arrivals</Text>
              <Text style={sharedStyles.muted}>Pull down to refresh inbound ASNs.</Text>
            </View>
          ) : (
            arrivals.map((a) => (
              <View key={a.id} style={sharedStyles.card}>
                <View style={styles.rowBetween}>
                  <Text style={[sharedStyles.cardTitle, { flex: 1 }]}>
                    {a.asnNumber} — {a.sellerName || a.clientName || 'Supplier'}
                  </Text>
                  <View style={sharedStyles.badge}>
                    <Text style={sharedStyles.badgeText}>{a.status.toUpperCase()}</Text>
                  </View>
                </View>
                <Text style={[sharedStyles.muted, { marginTop: 4, marginBottom: 10 }]}>
                  {a.vehicleNumber ? `Vehicle: ${a.vehicleNumber} • ` : ''}
                  {a.expectedUnits != null ? `${a.expectedUnits} units expected` : 'Inbound delivery'}
                </Text>
                <TouchableOpacity
                  style={[sharedStyles.btnPrimary, busyId === a.id && sharedStyles.btnDisabled]}
                  disabled={busyId === a.id}
                  onPress={() => void openReceipt(a)}
                >
                  {busyId === a.id ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <Ionicons name="clipboard-outline" size={16} color="#FFFFFF" />
                      <Text style={sharedStyles.btnPrimaryText}>{a.receiptId ? 'Continue Counting' : 'Mark Arrived & Count'}</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            ))
          )}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 14, paddingBottom: 28 },
  recHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12, gap: 8 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  selectedCard: { borderColor: colors.primary, borderWidth: 1.5 },
  tempBadCard: { borderColor: colors.danger, backgroundColor: colors.dangerSoft },
  coldBadge: { backgroundColor: colors.warningSoft, borderColor: colors.warningBorder },
  lineEditor: { marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border },
  qtyRow: { flexDirection: 'row', gap: 8 },
  inputLabel: { fontSize: 11, fontWeight: '600', color: colors.textMuted, marginBottom: 4 },
});

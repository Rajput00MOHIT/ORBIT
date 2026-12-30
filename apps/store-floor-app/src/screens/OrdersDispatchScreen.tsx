import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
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
import type { OrderCard, PickLine, RiderRow } from '../types';

interface OrdersDispatchScreenProps {
  token: string;
}

type StageFilter = 'new' | 'picking' | 'packing' | 'ready_for_dispatch' | 'delivery_failed';

const STAGES: Array<{ key: StageFilter; label: string }> = [
  { key: 'new', label: 'New' },
  { key: 'picking', label: 'Pick' },
  { key: 'packing', label: 'Pack' },
  { key: 'ready_for_dispatch', label: 'Disp' },
  { key: 'delivery_failed', label: 'RTO' },
];

function formatSlaTimer(placedAt: string, slaTargetMinutes: number, nowMs: number) {
  const targetSec = Math.max(60, slaTargetMinutes * 60);
  const elapsedSec = Math.max(0, Math.floor((nowMs - new Date(placedAt).getTime()) / 1000));
  const diffSec = targetSec - elapsedSec;
  const abs = Math.abs(diffSec);
  const mm = String(Math.floor(abs / 60)).padStart(2, '0');
  const ss = String(abs % 60).padStart(2, '0');
  if (diffSec < 0) return { label: `+${mm}:${ss} OVER`, level: 'red' as const };
  if (elapsedSec >= targetSec * 0.6) return { label: `${mm}:${ss} LEFT`, level: 'amber' as const };
  return { label: `${mm}:${ss} LEFT`, level: 'ok' as const };
}

export function OrdersDispatchScreen({ token }: OrdersDispatchScreenProps) {
  const [stage, setStage] = useState<StageFilter>('new');
  const [orders, setOrders] = useState<OrderCard[]>([]);
  const [riders, setRiders] = useState<RiderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Pick Task modal/view state
  const [activeOrder, setActiveOrder] = useState<OrderCard | null>(null);
  const [pickLines, setPickLines] = useState<PickLine[]>([]);
  const [scanBin, setScanBin] = useState('');
  const [scanSku, setScanSku] = useState('');
  const [scanBatch, setScanBatch] = useState('');
  const [bagCount, setBagCount] = useState('1');
  const [bagSealCode, setBagSealCode] = useState('');
  const [packAuditChecked, setPackAuditChecked] = useState(false);
  const [scanTarget, setScanTarget] = useState<'bin' | 'sku' | 'batch' | 'bag' | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Assign Rider modal state
  const [assignOrder, setAssignOrder] = useState<OrderCard | null>(null);
  const [subLine, setSubLine] = useState<PickLine | null>(null);
  const [manualLine, setManualLine] = useState<PickLine | null>(null);
  const [manualQty, setManualQty] = useState('');
  const [manualReason, setManualReason] = useState('');
  const [subAlts, setSubAlts] = useState<Array<{ productId: string; skuCode: string; productName: string; sellingPrice: number; priceDiff: number; availableQty: number }>>([]);
  const [loadingAlts, setLoadingAlts] = useState(false);
  const [newOrderAlert, setNewOrderAlert] = useState<number>(0);
  const prevNewCountRef = useRef<number | null>(null);

  const loadBoard = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [board, riderList] = await Promise.all([
        storeApi<OrderCard[]>('/api/v1/store/orders/board', { token }),
        storeApi<RiderRow[]>('/api/v1/store/riders', { token }).catch(() => [] as RiderRow[]),
      ]);
      const nextBoard = Array.isArray(board) ? board : [];
      const newCount = nextBoard.filter((o) => o.status === 'new').length;
      if (prevNewCountRef.current !== null && newCount > prevNewCountRef.current) {
        const added = newCount - prevNewCountRef.current;
        setNewOrderAlert(added);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      } else if (newCount === 0) {
        setNewOrderAlert(0);
      }
      prevNewCountRef.current = newCount;
      setOrders(nextBoard);
      setRiders(Array.isArray(riderList) ? riderList : []);
      if (!silent) setError(null);
    } catch (e) {
      if (!silent) setError(e instanceof Error ? e.message : 'Unable to load orders board.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  // Initial load + 5-second auto-polling + 1-second SLA ticker
  useEffect(() => {
    void loadBoard(false);
    const id = setInterval(() => {
      void loadBoard(true);
    }, 5000);
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      clearInterval(id);
      clearInterval(tick);
    };
  }, [loadBoard]);

  const openPickTask = async (order: OrderCard) => {
    setBusyId(order.id);
    setError(null);
    try {
      if (order.status === 'new') {
        await storeApi(`/api/v1/store/orders/${order.id}/accept`, { method: 'POST', token });
      }
      const lines = await storeApi<PickLine[]>(`/api/v1/store/pick-tasks/${order.id}`, { token });
      setActiveOrder(order);
      setPickLines(Array.isArray(lines) ? lines : []);
      setBagCount(String(Math.max(1, order.bagCount || 1)));
      setBagSealCode(`SEAL-${order.orderNumber.slice(-5)}-B1`);
      setPackAuditChecked(false);
      setScanBin('');
      setScanSku('');
      setScanBatch('');
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to open pick list.');
    } finally {
      setBusyId(null);
    }
  };

  const scanPickLine = async (
    line: PickLine,
    mode: 'scan' | 'manual' = 'scan',
    opts?: { qtyPicked?: number; manualReason?: string },
  ) => {
    if (!activeOrder) return;
    // F1: Never silently fall back to expected bin/SKU in scan mode
    if (mode === 'scan') {
      if (line.locationCode && !scanBin.trim()) {
        setError(`Scan bin "${line.locationCode}" first, or use "Manual".`);
        return;
      }
      if (!scanSku.trim()) {
        setError(`Scan SKU/barcode "${line.skuCode}" first, or use "Manual".`);
        return;
      }
    }
    const qtyToPick = opts?.qtyPicked ?? line.qtyOrdered;
    const reason = opts?.manualReason?.trim() || 'Manual shelf count verified';
    setBusyId(line.id);
    setError(null);
    try {
      await storeApi(`/api/v1/store/pick-tasks/${activeOrder.id}/scan`, {
        method: 'POST',
        token,
        body: {
          lineId: line.id,
          scannedLocationCode: mode === 'scan' ? scanBin.trim() : line.locationCode || 'MANUAL',
          scannedEanOrSku: mode === 'scan' ? scanSku.trim() : line.skuCode,
          ...(scanBatch.trim() ? { scannedBatchNumber: scanBatch.trim() } : {}),
          qtyPicked: qtyToPick,
          verificationMethod: mode,
          ...(mode === 'manual' ? { manualReason: reason } : {}),
          ...(qtyToPick < line.qtyOrdered ? { shortReason: `Partial pick: ${qtyToPick}/${line.qtyOrdered}` } : {}),
        },
      });
      const updated = await storeApi<PickLine[]>(`/api/v1/store/pick-tasks/${activeOrder.id}`, { token });
      setPickLines(Array.isArray(updated) ? updated : []);
      setScanBin('');
      setScanSku('');
      setScanBatch('');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Scan pick failed.');
    } finally {
      setBusyId(null);
    }
  };

  const markUnavailable = (line: PickLine) => {
    if (!activeOrder) return;
    setSubLine(line);
    setSubAlts([]);
    setLoadingAlts(true);
    void storeApi<typeof subAlts>(`/api/v1/store/orders/${activeOrder.id}/items/${line.id}/alternatives`, { token })
      .then((res) => setSubAlts(Array.isArray(res) ? res : []))
      .catch(() => setSubAlts([]))
      .finally(() => setLoadingAlts(false));
  };

  const confirmPlainUnavailable = async (line: PickLine) => {
    if (!activeOrder) return;
    setBusyId(line.id);
    setError(null);
    setSubLine(null);
    try {
      await storeApi(`/api/v1/store/orders/${activeOrder.id}/items/${line.id}/unavailable`, {
        method: 'POST',
        token,
        body: { reason: 'Short pick on store floor' },
      });
      const updated = await storeApi<PickLine[]>(`/api/v1/store/pick-tasks/${activeOrder.id}`, { token });
      setPickLines(Array.isArray(updated) ? updated : []);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to flag unavailable item.');
    } finally {
      setBusyId(null);
    }
  };

  const sendSubstitution = async (line: PickLine, suggestedProductId: string, name: string) => {
    if (!activeOrder) return;
    setBusyId(line.id);
    setError(null);
    setSubLine(null);
    try {
      await storeApi(`/api/v1/store/orders/${activeOrder.id}/items/${line.id}/substitute`, {
        method: 'POST',
        token,
        body: { suggestedProductId },
      });
      const updated = await storeApi<PickLine[]>(`/api/v1/store/pick-tasks/${activeOrder.id}`, { token });
      setPickLines(Array.isArray(updated) ? updated : []);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert('Substitution Sent', `Offered "${name}" to buyer for 1-tap approval.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to send substitution.');
    } finally {
      setBusyId(null);
    }
  };

  const packActiveOrder = async () => {
    if (!activeOrder) return;
    setBusyId('pack');
    setError(null);
    try {
      const res = await storeApi<{
        status?: string;
        cancelledAllShort?: boolean;
        shortageCount?: number;
        totalInr?: number;
      }>(`/api/v1/store/orders/${activeOrder.id}/pack`, {
        method: 'POST',
        token,
        body: { bagCount: Math.max(1, Number(bagCount || 1)) },
      });
      if (res.cancelledAllShort || res.status === 'cancelled') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        Alert.alert(
          'Order Cancelled (All Items Short)',
          `${activeOrder.orderNumber} was cancelled because zero units remained available. No bag was created.`,
        );
        setActiveOrder(null);
        setStage('new');
        await loadBoard(true);
        return;
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert(
        'Order Packed',
        res.shortageCount && res.shortageCount > 0
          ? `${activeOrder.orderNumber} moved to Ready (${res.shortageCount} short line(s), revised ₹${res.totalInr ?? '-'}).`
          : `${activeOrder.orderNumber} moved to Ready for Dispatch.`,
      );
      setActiveOrder(null);
      setStage('ready_for_dispatch');
      await loadBoard(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to pack order.');
    } finally {
      setBusyId(null);
    }
  };

  const handleAssignRider = async (orderId: string, riderId?: string) => {
    setBusyId(riderId ?? 'auto');
    setError(null);
    try {
      const res = await storeApi<{ riderName: string }>(`/api/v1/store/orders/${orderId}/assign-rider`, {
        method: 'POST',
        token,
        body: riderId ? { riderId } : { auto: true },
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert('Rider Assigned', `${res.riderName} assigned for pickup.`);
      setAssignOrder(null);
      await loadBoard(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to assign rider.');
    } finally {
      setBusyId(null);
    }
  };

  const handlePickupScan = async (order: OrderCard) => {
    setBusyId(`pickup-${order.id}`);
    setError(null);
    try {
      const nextBag = Math.min(order.bagCount || 1, (order.bagsScanned || 0) + 1);
      const res = await storeApi<{ message: string; status: string }>(
        `/api/v1/store/orders/${order.id}/pickup-scan`,
        {
          method: 'POST',
          token,
          body: { bagNumber: nextBag },
        },
      );
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert('Bag Handover', res.message);
      await loadBoard(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Pickup scan failed.');
    } finally {
      setBusyId(null);
    }
  };

  const stageCounts: Record<StageFilter, number> = {
    new: orders.filter((o) => o.status === 'new').length,
    picking: orders.filter((o) => o.status === 'picking').length,
    packing: orders.filter((o) => o.status === 'packing').length,
    ready_for_dispatch: orders.filter((o) => o.status === 'ready_for_dispatch').length,
    delivery_failed: orders.filter((o) => o.status === 'delivery_failed').length,
  };

  const filtered = orders.filter((o) => o.status === stage);

  if (activeOrder) {
    return (
      <ScrollView style={styles.root} contentContainerStyle={styles.content}>
        <View style={styles.headerRow}>
          <TouchableOpacity style={sharedStyles.btnSecondary} onPress={() => { setActiveOrder(null); void loadBoard(true); }}>
            <Ionicons name="arrow-back" size={16} color={colors.textSecondary} />
            <Text style={sharedStyles.btnSecondaryText}>Board</Text>
          </TouchableOpacity>
          <View style={styles.scanRow}>
            <TouchableOpacity style={sharedStyles.btnSecondary} onPress={() => setScanTarget('bin')}>
              <Ionicons name="scan-outline" size={15} color={colors.primary} />
              <Text style={[sharedStyles.btnSecondaryText, { color: colors.primary }]}>Bin</Text>
            </TouchableOpacity>
            <TouchableOpacity style={sharedStyles.btnSecondary} onPress={() => setScanTarget('sku')}>
              <Ionicons name="barcode-outline" size={15} color={colors.primary} />
              <Text style={[sharedStyles.btnSecondaryText, { color: colors.primary }]}>SKU</Text>
            </TouchableOpacity>
            <TouchableOpacity style={sharedStyles.btnSecondary} onPress={() => setScanTarget('batch')}>
              <Ionicons name="pricetag-outline" size={15} color={colors.primary} />
              <Text style={[sharedStyles.btnSecondaryText, { color: colors.primary }]}>Batch</Text>
            </TouchableOpacity>
          </View>
        </View>

        {error ? (
          <View style={sharedStyles.errorBanner}>
            <Ionicons name="alert-circle" size={18} color={colors.danger} />
            <Text style={sharedStyles.errorBannerText}>{error}</Text>
          </View>
        ) : null}

        {(() => {
          const sla = formatSlaTimer(activeOrder.placedAt, activeOrder.slaTargetMinutes, nowMs);
          const slaStyle = sla.level === 'red' ? styles.slaRed : sla.level === 'amber' ? styles.slaAmber : styles.slaOk;
          return (
            <View style={[styles.rowBetween, { marginBottom: 8 }]}>
              <Text style={[sharedStyles.sectionTitle, { marginBottom: 0 }]}>
                Picking {activeOrder.orderNumber} • {activeOrder.buyerFirstName}
              </Text>
              <View style={[sharedStyles.badge, slaStyle]}>
                <Text style={[sharedStyles.badgeText, sla.level === 'red' && { color: colors.danger }, sla.level === 'amber' && { color: colors.warning }, sla.level === 'ok' && { color: colors.success }]}>
                  {sla.label}
                </Text>
              </View>
            </View>
          );
        })()}

        <View style={styles.scanInputs}>
          <TextInput
            style={[sharedStyles.input, { flex: 1 }]}
            placeholder="Bin Code"
            placeholderTextColor={colors.textSubtle}
            value={scanBin}
            onChangeText={setScanBin}
            autoCapitalize="characters"
          />
          <TextInput
            style={[sharedStyles.input, { flex: 1 }]}
            placeholder="SKU / EAN"
            placeholderTextColor={colors.textSubtle}
            value={scanSku}
            onChangeText={setScanSku}
            autoCapitalize="characters"
          />
        </View>
        <TextInput
          style={sharedStyles.input}
          placeholder="Batch / Lot # (optional — FEFO verified)"
          placeholderTextColor={colors.textSubtle}
          value={scanBatch}
          onChangeText={setScanBatch}
          autoCapitalize="characters"
        />

        {pickLines.map((l) => {
          const picked = l.status === 'picked' || l.status === 'packed';
          const unavail = l.status === 'unavailable' || l.status === 'short' || l.status === 'cancelled';
          return (
            <View
              key={l.id}
              style={[
                sharedStyles.card,
                picked && styles.pickedCard,
                unavail && styles.unavailCard,
              ]}
            >
              <View style={styles.rowBetween}>
                <Text style={[sharedStyles.cardTitle, { flex: 1 }]}>
                  {l.productName} × {l.qtyOrdered}
                </Text>
                <View style={sharedStyles.badge}>
                  <Text style={sharedStyles.badgeText}>{l.status.toUpperCase()}</Text>
                </View>
              </View>
              <Text style={[sharedStyles.muted, { marginTop: 4 }]}>
                Bin: {l.locationCode ?? '-'} • SKU: {l.skuCode}
                {l.batchNumber ? ` • Batch: ${l.batchNumber}` : ''}
                {l.expiryDate ? ` • Exp: ${l.expiryDate}` : ''}
              </Text>
              {l.status === 'pending' && (
                <View style={styles.lineActions}>
                  <TouchableOpacity
                    style={[sharedStyles.btnPrimary, { flex: 1 }, busyId === l.id && sharedStyles.btnDisabled]}
                    disabled={busyId === l.id}
                    onPress={() => void scanPickLine(l, 'scan')}
                  >
                    <Ionicons name="barcode-outline" size={16} color="#FFFFFF" />
                    <Text style={sharedStyles.btnPrimaryText}>Scan Pick</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[sharedStyles.btnSecondary, busyId === l.id && sharedStyles.btnDisabled]}
                    disabled={busyId === l.id}
                    onPress={() => {
                      setManualLine(l);
                      setManualQty(String(l.qtyOrdered));
                      setManualReason('');
                    }}
                  >
                    <Text style={sharedStyles.btnSecondaryText}>Manual</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[sharedStyles.btnDanger, busyId === l.id && sharedStyles.btnDisabled]}
                    disabled={busyId === l.id}
                    onPress={() => markUnavailable(l)}
                  >
                    <Ionicons name="swap-horizontal-outline" size={16} color="#FFFFFF" />
                    <Text style={sharedStyles.btnPrimaryText}>OOS / Sub</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          );
        })}

        <View style={sharedStyles.card}>
          <Text style={sharedStyles.sectionTitle}>Packing Audit & Bag Seal</Text>
          {(() => {
            const totalLines = pickLines.length;
            const pendingLines = pickLines.filter((x) => x.status === 'pending').length;
            const pickedLines = pickLines.filter((x) => x.status === 'picked' || x.status === 'packed').length;
            return (
              <Text style={[sharedStyles.muted, { marginBottom: 8 }]}>
                Items verified: {pickedLines}/{totalLines}
                {pendingLines > 0 ? ` • ${pendingLines} line(s) still pending pick` : ' • All items ready to seal'}
              </Text>
            );
          })()}

          <Text style={styles.label}>Tamper-Evident Bag Seal / QR ID</Text>
          <TextInput
            style={sharedStyles.input}
            value={bagSealCode}
            onChangeText={setBagSealCode}
            placeholder="e.g. SEAL-12345-B1"
            placeholderTextColor={colors.textSubtle}
            autoCapitalize="characters"
          />

          <Text style={styles.label}>Packed Bag Count</Text>
          <TextInput
            style={sharedStyles.input}
            value={bagCount}
            onChangeText={setBagCount}
            keyboardType="number-pad"
          />

          <TouchableOpacity
            style={styles.auditRow}
            onPress={() => {
              setPackAuditChecked((v) => !v);
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            }}
          >
            <Ionicons
              name={packAuditChecked ? 'checkbox' : 'square-outline'}
              size={22}
              color={packAuditChecked ? colors.success : colors.textMuted}
            />
            <Text style={styles.auditText}>
              I verified item count, expiry/temp integrity & sealed the bag(s).
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[sharedStyles.btnPrimary, (!packAuditChecked || busyId === 'pack') && sharedStyles.btnDisabled]}
            disabled={!packAuditChecked || busyId === 'pack'}
            onPress={() => void packActiveOrder()}
          >
            {busyId === 'pack' ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <>
                <Ionicons name="bag-check-outline" size={18} color="#FFFFFF" />
                <Text style={sharedStyles.btnPrimaryText}>Mark Packed → Ready for Dispatch</Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        <ScannerModal
          visible={scanTarget !== null}
          title={scanTarget === 'bin' ? 'Scan Shelf / Bin' : scanTarget === 'batch' ? 'Scan Batch / Lot Code' : 'Scan Product SKU / EAN'}
          onScan={(code) => {
            if (scanTarget === 'bin') setScanBin(code);
            else if (scanTarget === 'sku') setScanSku(code);
            else if (scanTarget === 'batch') setScanBatch(code);
          }}
          onClose={() => setScanTarget(null)}
        />

        <Modal visible={manualLine !== null} transparent animationType="slide" onRequestClose={() => setManualLine(null)}>
          <View style={styles.modalBackdrop}>
            <View style={styles.modalSheet}>
              <View style={styles.rowBetween}>
                <Text style={sharedStyles.sectionTitle}>Manual Count Verification</Text>
                <TouchableOpacity onPress={() => setManualLine(null)}>
                  <Ionicons name="close" size={22} color={colors.text} />
                </TouchableOpacity>
              </View>
              {manualLine ? (
                <>
                  <Text style={[sharedStyles.muted, { marginBottom: 8 }]}>
                    {manualLine.productName} ({manualLine.skuCode}) • Ordered: {manualLine.qtyOrdered} • Bin: {manualLine.locationCode ?? '-'}
                  </Text>
                  <TextInput
                    style={sharedStyles.input}
                    value={manualQty}
                    onChangeText={setManualQty}
                    keyboardType="number-pad"
                    placeholder={`Actual qty found (1-${manualLine.qtyOrdered})`}
                    placeholderTextColor={colors.textSubtle}
                  />
                  <TextInput
                    style={sharedStyles.input}
                    value={manualReason}
                    onChangeText={setManualReason}
                    placeholder="Reason (e.g. barcode damaged / short pick) *"
                    placeholderTextColor={colors.textSubtle}
                  />
                  <View style={styles.lineActions}>
                    <TouchableOpacity style={[sharedStyles.btnSecondary, { flex: 1 }]} onPress={() => setManualLine(null)}>
                      <Text style={sharedStyles.btnSecondaryText}>Cancel</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[sharedStyles.btnPrimary, { flex: 1 }]}
                      onPress={() => {
                        const q = Number(manualQty.trim());
                        if (Number.isNaN(q) || q < 1 || q > manualLine.qtyOrdered) {
                          setError(`Enter a valid quantity between 1 and ${manualLine.qtyOrdered}.`);
                          return;
                        }
                        if (manualReason.trim().length < 3) {
                          setError('Enter a manual verification reason (min 3 characters).');
                          return;
                        }
                        const target = manualLine;
                        setManualLine(null);
                        void scanPickLine(target, 'manual', { qtyPicked: q, manualReason: manualReason.trim() });
                      }}
                    >
                      <Text style={sharedStyles.btnPrimaryText}>Confirm Count</Text>
                    </TouchableOpacity>
                  </View>
                </>
              ) : null}
            </View>
          </View>
        </Modal>

        <Modal visible={subLine !== null} transparent animationType="slide" onRequestClose={() => setSubLine(null)}>
          <View style={styles.modalBackdrop}>
            <View style={styles.modalSheet}>
              <View style={styles.rowBetween}>
                <Text style={sharedStyles.sectionTitle}>Suggest Substitute • {subLine?.skuCode}</Text>
                <TouchableOpacity onPress={() => setSubLine(null)}>
                  <Ionicons name="close" size={22} color={colors.text} />
                </TouchableOpacity>
              </View>
              <Text style={[sharedStyles.muted, { marginBottom: 10 }]}>
                Missing: {subLine?.productName} — choose an in-stock alternative for buyer approval:
              </Text>
              {loadingAlts ? (
                <ActivityIndicator color={colors.primary} style={{ marginVertical: 20 }} />
              ) : subAlts.length === 0 ? (
                <Text style={[sharedStyles.muted, { marginBottom: 12 }]}>No similar in-stock alternatives found.</Text>
              ) : (
                <ScrollView style={{ maxHeight: 240 }}>
                  {subAlts.map((a) => (
                    <TouchableOpacity
                      key={a.productId}
                      style={sharedStyles.card}
                      onPress={() => subLine && void sendSubstitution(subLine, a.productId, a.productName)}
                    >
                      <View style={styles.rowBetween}>
                        <Text style={[sharedStyles.cardTitle, { flex: 1 }]}>{a.productName}</Text>
                        <Text style={{ fontWeight: '700', color: colors.primary }}>₹{a.sellingPrice}</Text>
                      </View>
                      <Text style={sharedStyles.muted}>
                        {a.skuCode} • Stock: {a.availableQty} • Price diff: {a.priceDiff >= 0 ? `+₹${a.priceDiff}` : `-₹${Math.abs(a.priceDiff)}`}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}
              <TouchableOpacity
                style={[sharedStyles.btnDanger, { marginTop: 10 }]}
                onPress={() => subLine && void confirmPlainUnavailable(subLine)}
              >
                <Text style={sharedStyles.btnPrimaryText}>Mark Unavailable Without Substitute</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      </ScrollView>
    );
  }

  return (
    <View style={styles.root}>
      <View style={styles.subTabBar}>
        {STAGES.map((s) => {
          const active = stage === s.key;
          return (
            <TouchableOpacity
              key={s.key}
              style={[styles.subTab, active && styles.subTabActive]}
              onPress={() => setStage(s.key)}
            >
              <Text style={[styles.subTabText, active && styles.subTabTextActive]}>
                {s.label} ({stageCounts[s.key]})
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <ScrollView
        style={styles.root}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadBoard(true);
            }}
            tintColor={colors.primary}
          />
        }
      >
        <View style={styles.pollRow}>
          <View style={styles.liveDot} />
          <Text style={sharedStyles.muted}>Live board • Auto-refresh every 5s</Text>
        </View>

        {newOrderAlert > 0 ? (
          <TouchableOpacity
            style={styles.newAlertBanner}
            onPress={() => {
              setStage('new');
              setNewOrderAlert(0);
            }}
          >
            <Ionicons name="notifications" size={18} color={colors.warning} />
            <Text style={styles.newAlertText}>
              {newOrderAlert} new order{newOrderAlert > 1 ? 's' : ''} arrived! Tap to view.
            </Text>
          </TouchableOpacity>
        ) : null}

        {error ? (
          <View style={sharedStyles.errorBanner}>
            <Ionicons name="alert-circle" size={18} color={colors.danger} />
            <Text style={sharedStyles.errorBannerText}>{error}</Text>
          </View>
        ) : null}

        {loading ? (
          <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 40 }} />
        ) : filtered.length === 0 ? (
          <View style={sharedStyles.emptyBox}>
            <Ionicons name="receipt-outline" size={36} color={colors.textSubtle} />
            <Text style={sharedStyles.cardTitle}>No Orders in {STAGES.find((x) => x.key === stage)?.label}</Text>
            <Text style={sharedStyles.muted}>New buyer orders will appear here automatically.</Text>
          </View>
        ) : (
          filtered.map((o) => {
            const sla = formatSlaTimer(o.placedAt, o.slaTargetMinutes, nowMs);
            const slaStyle =
              sla.level === 'red'
                ? styles.slaRed
                : sla.level === 'amber'
                ? styles.slaAmber
                : styles.slaOk;
            return (
              <View key={o.id} style={sharedStyles.card}>
                <View style={styles.rowBetween}>
                  <Text style={sharedStyles.cardTitle}>{o.orderNumber}</Text>
                  <View style={[sharedStyles.badge, slaStyle]}>
                    <Text style={[sharedStyles.badgeText, sla.level === 'red' && { color: colors.danger }, sla.level === 'amber' && { color: colors.warning }, sla.level === 'ok' && { color: colors.success }]}>
                      {sla.label}
                    </Text>
                  </View>
                </View>

                <Text style={[sharedStyles.muted, { marginTop: 4 }]}>
                  {o.buyerFirstName} • {o.deliveryArea} • {o.itemCount} item(s) • ₹{o.totalInr.toFixed(0)} ({o.paymentMode.toUpperCase()})
                </Text>

                {o.zones.length > 0 && (
                  <View style={styles.zoneRow}>
                    {o.zones.map((z) => (
                      <View key={z} style={sharedStyles.badge}>
                        <Text style={sharedStyles.badgeText}>{z.toUpperCase()}</Text>
                      </View>
                    ))}
                  </View>
                )}

                {stage === 'delivery_failed' ? (
                  <View style={{ marginTop: 10, gap: 8 }}>
                    <Text style={sharedStyles.muted}>
                      Failed Delivery (RTO) • Choose return disposition:
                    </Text>
                    <View style={styles.lineActions}>
                      <TouchableOpacity
                        style={[sharedStyles.btnPrimary, { flex: 1 }, busyId === `rto-${o.id}` && sharedStyles.btnDisabled]}
                        disabled={busyId === `rto-${o.id}`}
                        onPress={() => {
                          void (async () => {
                            setBusyId(`rto-${o.id}`);
                            try {
                              await storeApi(`/api/v1/store/rto/${o.id}/process`, {
                                method: 'POST',
                                token,
                                body: { disposition: 'restock' },
                              });
                              void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                              Alert.alert('RTO Restocked', `${o.orderNumber} items released back to available stock.`);
                              await loadBoard(true);
                            } catch (e) {
                              setError(e instanceof Error ? e.message : 'RTO restock failed.');
                            } finally {
                              setBusyId(null);
                            }
                          })();
                        }}
                      >
                        <Ionicons name="refresh-outline" size={16} color="#FFFFFF" />
                        <Text style={sharedStyles.btnPrimaryText}>Restock</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[sharedStyles.btnDanger, { flex: 1 }, busyId === `rto-${o.id}` && sharedStyles.btnDisabled]}
                        disabled={busyId === `rto-${o.id}`}
                        onPress={() => {
                          void (async () => {
                            setBusyId(`rto-${o.id}`);
                            try {
                              await storeApi(`/api/v1/store/rto/${o.id}/process`, {
                                method: 'POST',
                                token,
                                body: { disposition: 'damage' },
                              });
                              void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
                              Alert.alert('RTO Written Off', `${o.orderNumber} marked damaged/perishable write-off.`);
                              await loadBoard(true);
                            } catch (e) {
                              setError(e instanceof Error ? e.message : 'RTO write-off failed.');
                            } finally {
                              setBusyId(null);
                            }
                          })();
                        }}
                      >
                        <Ionicons name="trash-outline" size={16} color="#FFFFFF" />
                        <Text style={sharedStyles.btnPrimaryText}>Damage</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : stage === 'ready_for_dispatch' ? (
                  <View style={{ marginTop: 10, gap: 8 }}>
                    <Text style={sharedStyles.muted}>
                      Rider: {o.riderName ? `${o.riderName} (assigned)` : 'Unassigned'} • Bags scanned: {o.bagsScanned}/{o.bagCount}
                    </Text>
                    <View style={styles.lineActions}>
                      <TouchableOpacity
                        style={[sharedStyles.btnSecondary, { flex: 1 }]}
                        onPress={() => setAssignOrder(o)}
                      >
                        <Ionicons name="bicycle-outline" size={16} color={colors.textSecondary} />
                        <Text style={sharedStyles.btnSecondaryText}>{o.riderName ? 'Change Rider' : 'Assign Rider'}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[sharedStyles.btnPrimary, { flex: 1 }, (!o.assignedRiderId || busyId === `pickup-${o.id}`) && sharedStyles.btnDisabled]}
                        disabled={!o.assignedRiderId || busyId === `pickup-${o.id}`}
                        onPress={() => void handlePickupScan(o)}
                      >
                        <Ionicons name="qr-code-outline" size={16} color="#FFFFFF" />
                        <Text style={sharedStyles.btnPrimaryText}>Handover Bag</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : (
                  <TouchableOpacity
                    style={[sharedStyles.btnPrimary, { marginTop: 10 }, busyId === o.id && sharedStyles.btnDisabled]}
                    disabled={busyId === o.id}
                    onPress={() => void openPickTask(o)}
                  >
                    {busyId === o.id ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <>
                        <Ionicons name="play-outline" size={16} color="#FFFFFF" />
                        <Text style={sharedStyles.btnPrimaryText}>
                          {o.status === 'new' ? 'Accept & Pick' : o.status === 'packing' ? 'Verify & Pack' : 'Open Pick List'}
                        </Text>
                      </>
                    )}
                  </TouchableOpacity>
                )}
              </View>
            );
          })
        )}
      </ScrollView>

      <Modal visible={assignOrder !== null} transparent animationType="slide" onRequestClose={() => setAssignOrder(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.rowBetween}>
              <Text style={sharedStyles.sectionTitle}>Assign Rider • {assignOrder?.orderNumber}</Text>
              <TouchableOpacity onPress={() => setAssignOrder(null)}>
                <Ionicons name="close" size={22} color={colors.text} />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={[sharedStyles.btnPrimary, { marginBottom: 12 }]}
              onPress={() => assignOrder && void handleAssignRider(assignOrder.id)}
            >
              <Ionicons name="flash-outline" size={16} color="#FFFFFF" />
              <Text style={sharedStyles.btnPrimaryText}>Auto-Assign Best Available Rider</Text>
            </TouchableOpacity>

            <ScrollView style={{ maxHeight: 280 }}>
              {riders.length === 0 ? (
                <Text style={sharedStyles.muted}>No active riders found for this dark store.</Text>
              ) : (
                riders.map((r) => (
                  <TouchableOpacity
                    key={r.id}
                    style={sharedStyles.card}
                    onPress={() => assignOrder && void handleAssignRider(assignOrder.id, r.id)}
                  >
                    <View style={styles.rowBetween}>
                      <Text style={sharedStyles.cardTitle}>{r.fullName}</Text>
                      <View style={sharedStyles.badge}>
                        <Text style={sharedStyles.badgeText}>{r.shiftStatus.toUpperCase()}</Text>
                      </View>
                    </View>
                    <Text style={sharedStyles.muted}>
                      {r.phone} • Active: {r.activeOrdersCount}/3 • COD: ₹{r.codCollectedInr}/{r.codLimitInr}
                    </Text>
                  </TouchableOpacity>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 14, paddingBottom: 28 },
  subTabBar: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingHorizontal: 8,
    paddingVertical: 8,
    gap: 6,
  },
  subTab: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: radius.md,
    alignItems: 'center',
    backgroundColor: colors.surfaceAlt,
  },
  subTabActive: {
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  subTabText: { fontSize: 11, fontWeight: '700', color: colors.textMuted },
  subTabTextActive: { color: colors.primary },
  pollRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.success },
  newAlertBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.warningSoft,
    borderColor: colors.warningBorder,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: 10,
    marginBottom: 10,
  },
  newAlertText: { fontSize: 13, fontWeight: '700', color: colors.warning, flex: 1 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 },
  scanRow: { flexDirection: 'row', gap: 8 },
  scanInputs: { flexDirection: 'row', gap: 8, marginBottom: 6 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  zoneRow: { flexDirection: 'row', gap: 6, marginTop: 8, flexWrap: 'wrap' },
  lineActions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  pickedCard: { borderColor: colors.successBorder, backgroundColor: colors.successSoft },
  unavailCard: { borderColor: colors.dangerBorder, backgroundColor: colors.dangerSoft },
  slaOk: { backgroundColor: colors.successSoft, borderColor: colors.successBorder },
  slaAmber: { backgroundColor: colors.warningSoft, borderColor: colors.warningBorder },
  slaRed: { backgroundColor: colors.dangerSoft, borderColor: colors.dangerBorder },
  label: { fontSize: 11, fontWeight: '600', color: colors.textMuted, marginBottom: 4 },
  auditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 10,
  },
  auditText: { fontSize: 12, fontWeight: '600', color: colors.textSecondary, flex: 1 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 18,
    paddingBottom: 30,
  },
});

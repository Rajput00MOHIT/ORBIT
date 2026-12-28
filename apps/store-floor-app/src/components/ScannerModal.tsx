import React, { useEffect, useState } from 'react';
import { Modal, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { colors, radius, sharedStyles } from '../theme';

interface ScannerModalProps {
  visible: boolean;
  title: string;
  hint?: string;
  onScan: (value: string) => void;
  onClose: () => void;
}

export function ScannerModal({ visible, title, hint, onScan, onClose }: ScannerModalProps) {
  const [permission, requestPermission] = useCameraPermissions();
  const [manualValue, setManualValue] = useState('');
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    if (visible) {
      setLocked(false);
      setManualValue('');
      if (permission && !permission.granted && permission.canAskAgain) {
        void requestPermission();
      }
    }
  }, [visible, permission, requestPermission]);

  const handleDetected = ({ data }: { data: string }) => {
    if (locked || !data) return;
    setLocked(true);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onScan(data.trim());
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.root}>
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{title}</Text>
            {hint ? <Text style={styles.hint}>{hint}</Text> : null}
          </View>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="close" size={24} color={colors.text} />
          </TouchableOpacity>
        </View>

        <View style={styles.cameraWrap}>
          {permission?.granted ? (
            <>
              <CameraView
                style={StyleSheet.absoluteFill}
                facing="back"
                barcodeScannerSettings={{
                  barcodeTypes: ['qr', 'ean13', 'ean8', 'code128', 'code39', 'upc_a', 'upc_e'],
                }}
                onBarcodeScanned={handleDetected}
              />
              <View style={styles.reticleOverlay}>
                <View style={styles.reticle} />
                <Text style={styles.reticleText}>Align barcode or QR inside frame</Text>
              </View>
            </>
          ) : (
            <View style={styles.permBox}>
              <Ionicons name="camera-outline" size={44} color={colors.primary} />
              <Text style={styles.permTitle}>Camera Permission Needed</Text>
              <Text style={styles.permDesc}>
                Allow camera access to scan bins, SKUs, and dispatch bag labels — or type the code below.
              </Text>
              <TouchableOpacity style={sharedStyles.btnPrimary} onPress={() => void requestPermission()}>
                <Ionicons name="camera" size={18} color="#FFFFFF" />
                <Text style={sharedStyles.btnPrimaryText}>Enable Camera</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        <View style={styles.manualBox}>
          <Text style={styles.manualLabel}>Manual Entry Fallback</Text>
          <View style={styles.manualRow}>
            <TextInput
              style={[sharedStyles.input, { flex: 1, marginBottom: 0 }]}
              placeholder="Enter barcode / bin / SKU..."
              placeholderTextColor={colors.textSubtle}
              value={manualValue}
              onChangeText={setManualValue}
              autoCapitalize="characters"
              returnKeyType="done"
              onSubmitEditing={() => {
                if (manualValue.trim()) {
                  onScan(manualValue.trim());
                  onClose();
                }
              }}
            />
            <TouchableOpacity
              style={[sharedStyles.btnPrimary, !manualValue.trim() && sharedStyles.btnDisabled]}
              disabled={!manualValue.trim()}
              onPress={() => {
                if (manualValue.trim()) {
                  onScan(manualValue.trim());
                  onClose();
                }
              }}
            >
              <Text style={sharedStyles.btnPrimaryText}>Use</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 52,
    paddingBottom: 14,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  title: { fontSize: 17, fontWeight: '700', color: colors.text },
  hint: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
  closeBtn: { padding: 6, borderRadius: radius.full, backgroundColor: colors.surfaceAlt },
  cameraWrap: { flex: 1, backgroundColor: '#111827', justifyContent: 'center', alignItems: 'center' },
  reticleOverlay: { alignItems: 'center', justifyContent: 'center', gap: 14 },
  reticle: {
    width: 240,
    height: 170,
    borderWidth: 3,
    borderColor: colors.primary,
    borderRadius: 16,
    backgroundColor: 'rgba(255,124,0,0.06)',
  },
  reticleText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.full,
    overflow: 'hidden',
  },
  permBox: {
    backgroundColor: colors.surface,
    margin: 24,
    padding: 24,
    borderRadius: radius.lg,
    alignItems: 'center',
    gap: 10,
  },
  permTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  permDesc: { fontSize: 13, color: colors.textMuted, textAlign: 'center', marginBottom: 6 },
  manualBox: {
    backgroundColor: colors.surface,
    padding: 16,
    paddingBottom: 28,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  manualLabel: { fontSize: 12, fontWeight: '700', color: colors.textMuted, marginBottom: 8 },
  manualRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
});

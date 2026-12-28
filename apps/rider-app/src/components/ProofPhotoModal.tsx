import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { colors, radius, sharedStyles } from '../theme';

interface ProofPhotoModalProps {
  visible: boolean;
  orderNumber: string;
  onConfirm: (proofRef: string, localUri: string) => void;
  onClose: () => void;
}

export function ProofPhotoModal({ visible, orderNumber, onConfirm, onClose }: ProofPhotoModalProps) {
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView | null>(null);
  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);

  useEffect(() => {
    if (visible) {
      setPreviewUri(null);
      if (permission && !permission.granted && permission.canAskAgain) {
        void requestPermission();
      }
    }
  }, [visible, permission, requestPermission]);

  const handleCapture = async () => {
    if (!cameraRef.current || capturing) return;
    setCapturing(true);
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.45 });
      if (photo?.uri) {
        setPreviewUri(photo.uri);
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      }
    } catch {
      // Ignore camera capture error gracefully
    } finally {
      setCapturing(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.root}>
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Delivery Proof Photo</Text>
            <Text style={styles.hint}>Order {orderNumber} • Doorstep / leave-at-door proof</Text>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <Ionicons name="close" size={24} color={colors.text} />
          </TouchableOpacity>
        </View>

        <View style={styles.cameraWrap}>
          {previewUri ? (
            <Image source={{ uri: previewUri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
          ) : permission?.granted ? (
            <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing="back" />
          ) : (
            <View style={styles.permBox}>
              <Ionicons name="camera-outline" size={44} color={colors.primary} />
              <Text style={styles.permTitle}>Camera Permission Needed</Text>
              <Text style={styles.permDesc}>
                Allow camera access to capture doorstep proof when the buyer opts for leave-at-door delivery.
              </Text>
              <TouchableOpacity style={sharedStyles.btnPrimary} onPress={() => void requestPermission()}>
                <Text style={sharedStyles.btnPrimaryText}>Enable Camera</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        <View style={styles.footer}>
          {previewUri ? (
            <View style={styles.footerRow}>
              <TouchableOpacity style={[sharedStyles.btnSecondary, { flex: 1 }]} onPress={() => setPreviewUri(null)}>
                <Ionicons name="refresh-outline" size={18} color={colors.textSecondary} />
                <Text style={sharedStyles.btnSecondaryText}>Retake</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[sharedStyles.btnPrimary, { flex: 1 }]}
                onPress={() => {
                  const ref = `proof_${orderNumber}_${Date.now()}`;
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                  onConfirm(ref, previewUri);
                  onClose();
                }}
              >
                <Ionicons name="checkmark-circle-outline" size={18} color="#FFFFFF" />
                <Text style={sharedStyles.btnPrimaryText}>Use Proof Photo</Text>
              </TouchableOpacity>
            </View>
          ) : permission?.granted ? (
            <TouchableOpacity style={sharedStyles.btnPrimary} disabled={capturing} onPress={() => void handleCapture()}>
              {capturing ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <>
                  <Ionicons name="camera" size={20} color="#FFFFFF" />
                  <Text style={sharedStyles.btnPrimaryText}>Capture Proof Photo</Text>
                </>
              )}
            </TouchableOpacity>
          ) : null}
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
  permBox: { backgroundColor: colors.surface, margin: 24, padding: 24, borderRadius: radius.lg, alignItems: 'center', gap: 10 },
  permTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  permDesc: { fontSize: 13, color: colors.textMuted, textAlign: 'center', marginBottom: 6 },
  footer: { backgroundColor: colors.surface, padding: 16, paddingBottom: 30, borderTopWidth: 1, borderTopColor: colors.border },
  footerRow: { flexDirection: 'row', gap: 10 },
});

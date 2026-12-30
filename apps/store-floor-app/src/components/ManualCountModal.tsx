import React, { useState } from 'react';
import { Modal, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, sharedStyles } from '../theme';
import { styles } from '../screens/OrdersDispatch.styles';
import type { PickLine } from '../types';

export function ManualCountModal({
  manualLine,
  onClose,
  onConfirm,
}: {
  manualLine: PickLine;
  onClose: () => void;
  onConfirm: (quantity: number, reason: string) => void;
}) {
  const [manualQty, setManualQty] = useState(String(manualLine.qtyOrdered));
  const [manualReason, setManualReason] = useState('');
  const [error, setError] = useState('');
  return (
    <Modal visible transparent animationType="slide" onRequestClose={() => onClose()}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalSheet}>
          <View style={styles.rowBetween}>
            <Text style={sharedStyles.sectionTitle}>Manual Count Verification</Text>
            <TouchableOpacity onPress={() => onClose()}>
              <Ionicons name="close" size={22} color={colors.text} />
            </TouchableOpacity>
          </View>

          <>
            <Text style={[sharedStyles.muted, { marginBottom: 8 }]}>
              {manualLine.productName} ({manualLine.skuCode}) • Ordered: {manualLine.qtyOrdered} •
              Bin: {manualLine.locationCode ?? '-'}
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
            {error && <Text style={{ color: colors.danger }}>{error}</Text>}
            <View style={styles.lineActions}>
              <TouchableOpacity
                style={[sharedStyles.btnSecondary, { flex: 1 }]}
                onPress={() => onClose()}
              >
                <Text style={sharedStyles.btnSecondaryText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[sharedStyles.btnPrimary, { flex: 1 }]}
                onPress={() => {
                  const q = Number(manualQty.trim());
                  if (!Number.isInteger(q) || q < 1 || q > manualLine.qtyOrdered) {
                    setError(`Enter a valid quantity between 1 and ${manualLine.qtyOrdered}.`);
                    return;
                  }
                  if (manualReason.trim().length < 3) {
                    setError('Enter a manual verification reason (min 3 characters).');
                    return;
                  }

                  onConfirm(q, manualReason.trim());
                }}
              >
                <Text style={sharedStyles.btnPrimaryText}>Confirm Count</Text>
              </TouchableOpacity>
            </View>
          </>
        </View>
      </View>
    </Modal>
  );
}

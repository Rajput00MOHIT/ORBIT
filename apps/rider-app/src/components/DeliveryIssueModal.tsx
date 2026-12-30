import React from 'react';
import { Modal, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, sharedStyles } from '../theme';
import { styles } from '../screens/Deliveries.styles';

const FAIL_REASONS: Array<{ code: string; label: string }> = [
  { code: 'buyer_unreachable', label: 'Buyer unreachable / phone off' },
  { code: 'wrong_address', label: 'Address incomplete or incorrect' },
  { code: 'customer_refused', label: 'Customer refused delivery' },
  { code: 'damaged_in_transit', label: 'Item damaged in transit' },
];

export function DeliveryIssueModal({
  orderNumber,
  onClose,
  onSelect,
}: {
  orderNumber: string;
  onClose: () => void;
  onSelect: (code: string) => void;
}) {
  return (
    <Modal visible transparent animationType="slide" onRequestClose={() => onClose()}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalSheet}>
          <View style={styles.rowBetween}>
            <Text style={sharedStyles.sectionTitle}>Report Delivery Issue</Text>
            <TouchableOpacity onPress={() => onClose()}>
              <Ionicons name="close" size={22} color={colors.text} />
            </TouchableOpacity>
          </View>
          <Text style={[sharedStyles.muted, { marginBottom: 12 }]}>
            Select reason for returning {orderNumber} to dark store:
          </Text>
          {FAIL_REASONS.map((r) => (
            <TouchableOpacity
              key={r.code}
              style={[sharedStyles.card, styles.reasonCard]}
              onPress={() => onSelect(r.code)}
            >
              <Text style={sharedStyles.cardTitle}>{r.label}</Text>
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          ))}
        </View>
      </View>
    </Modal>
  );
}

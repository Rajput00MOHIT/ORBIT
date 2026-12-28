import React, { useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { EmptyState } from './EmptyState';
import { COLORS, RADIUS, styles } from '../theme';
import { NotificationItem } from '../types';

export function NotificationsModal({
  visible,
  notifications,
  onClose,
  onMarkRead,
  onMarkAllRead,
  onOpenOrder,
}: {
  visible: boolean;
  notifications: NotificationItem[];
  onClose: () => void;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onOpenOrder: (orderId: string) => void;
}) {
  const [cat, setCat] = useState<'all' | NotificationItem['category']>('all');
  const filtered = cat === 'all' ? notifications : notifications.filter((n) => n.category === cat);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalWrap}>
        <View style={styles.modalHeader}>
          <Text style={styles.modalTitle}>Notifications</Text>
          <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
            <TouchableOpacity onPress={onMarkAllRead}>
              <Text style={styles.closeText}>Mark all read</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={onClose}>
              <Text style={styles.closeText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={s.strip}
          contentContainerStyle={{ gap: 6, paddingHorizontal: 14 }}
        >
          {(['all', 'orders', 'offers', 'rewards', 'account'] as const).map((k) => (
            <TouchableOpacity key={k} style={[s.chip, cat === k && s.chipActive]} onPress={() => setCat(k)}>
              <Text style={[s.chipTxt, cat === k && { color: '#FFFFFF' }]}>{k.toUpperCase()}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <ScrollView contentContainerStyle={{ padding: 14 }}>
          {filtered.length === 0 ? (
            <EmptyState icon="notifications-off-outline" title="No notifications" subtitle="You're all caught up!" />
          ) : (
            filtered.map((n) => (
              <TouchableOpacity
                key={n.id}
                style={[styles.card, !n.read && s.unread]}
                onPress={() => {
                  onMarkRead(n.id);
                  if (n.targetOrderId) {
                    onClose();
                    onOpenOrder(n.targetOrderId);
                  }
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Ionicons
                    name={n.read ? 'notifications-outline' : 'notifications'}
                    size={18}
                    color={n.read ? COLORS.textSecondary : COLORS.primary}
                  />
                  <Text style={s.title}>{n.title}</Text>
                  {!n.read ? <View style={s.dot} /> : null}
                </View>
                <Text style={[styles.muted, { marginTop: 4 }]}>{n.body}</Text>
                <Text style={s.time}>{new Date(n.createdAt).toLocaleString()}</Text>
              </TouchableOpacity>
            ))
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  strip: {
    maxHeight: 48,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  chip: {
    alignSelf: 'center',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipTxt: { fontSize: 11, fontWeight: '700', color: COLORS.textSecondary },
  unread: { borderColor: COLORS.primary, backgroundColor: COLORS.primaryLight },
  title: { flex: 1, fontSize: 14, fontWeight: '800', color: COLORS.text },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: COLORS.primary },
  time: { fontSize: 10, color: COLORS.textSecondary, marginTop: 6 },
});

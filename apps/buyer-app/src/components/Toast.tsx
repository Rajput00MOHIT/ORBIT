import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, RADIUS } from '../theme';

export type ToastKind = 'success' | 'error' | 'info';

export function Toast({
  message,
  kind = 'success',
  bottomOffset = 82,
}: {
  message: string | null;
  kind?: ToastKind;
  bottomOffset?: number;
}) {
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (message) {
      Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true }).start();
    } else {
      Animated.timing(opacity, { toValue: 0, duration: 150, useNativeDriver: true }).start();
    }
  }, [message, opacity]);

  if (!message) return null;

  const bg = kind === 'error' ? COLORS.error : kind === 'info' ? COLORS.text : COLORS.success;
  const icon = kind === 'error' ? 'alert-circle' : kind === 'info' ? 'information-circle' : 'checkmark-circle';

  return (
    <Animated.View style={[s.wrap, { bottom: bottomOffset, opacity }]} pointerEvents="none">
      <View style={[s.pill, { backgroundColor: bg }]}>
        <Ionicons name={icon} size={16} color="#FFFFFF" />
        <Text style={s.txt} numberOfLines={2}>{message}</Text>
      </View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
    zIndex: 999,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: RADIUS.pill,
    shadowColor: '#000',
    shadowOpacity: 0.16,
    shadowRadius: 8,
    elevation: 6,
  },
  txt: { color: '#FFFFFF', fontSize: 13, fontWeight: '700', flexShrink: 1 },
});

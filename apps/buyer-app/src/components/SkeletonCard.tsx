import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { COLORS, RADIUS } from '../theme';

export function SkeletonCard({ width = '48.5%' }: { width?: number | `${number}%` }) {
  const pulse = useRef(new Animated.Value(0.45)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.9, duration: 650, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.45, duration: 650, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <Animated.View style={[s.card, { width, opacity: pulse }]}>
      <View style={s.img} />
      <View style={s.lineLg} />
      <View style={s.lineSm} />
      <View style={s.row}>
        <View style={s.price} />
        <View style={s.btn} />
      </View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
    padding: 10,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  img: { height: 96, borderRadius: RADIUS.sm, backgroundColor: '#EAEEF4', marginBottom: 8 },
  lineLg: { height: 14, borderRadius: 4, backgroundColor: '#EAEEF4', marginBottom: 6, width: '88%' },
  lineSm: { height: 10, borderRadius: 4, backgroundColor: '#EAEEF4', marginBottom: 12, width: '50%' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  price: { height: 16, width: 42, borderRadius: 4, backgroundColor: '#EAEEF4' },
  btn: { height: 28, width: 54, borderRadius: RADIUS.sm, backgroundColor: '#EAEEF4' },
});

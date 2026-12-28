import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, RADIUS } from '../theme';

interface State {
  hasError: boolean;
  message: string | null;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  public override state: State = { hasError: false, message: null };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || 'Unexpected error occurred.' };
  }

  public override componentDidCatch(_error: Error): void {
    // Hook Sentry.captureException(_error) here when SENTRY_DSN is configured
  }

  private handleReset = () => {
    this.setState({ hasError: false, message: null });
  };

  public override render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <View style={s.wrap}>
        <View style={s.iconCircle}>
          <Ionicons name="alert-circle-outline" size={38} color={COLORS.error} />
        </View>
        <Text style={s.title}>Something went wrong</Text>
        <Text style={s.sub}>{this.state.message}</Text>
        <TouchableOpacity style={s.btn} onPress={this.handleReset}>
          <Text style={s.btnText}>Reload Screen</Text>
        </TouchableOpacity>
      </View>
    );
  }
}

const s = StyleSheet.create({
  wrap: {
    flex: 1,
    backgroundColor: COLORS.bg,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  iconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: COLORS.dangerLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  title: { fontSize: 18, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 13, color: COLORS.muted, textAlign: 'center', marginTop: 6, marginBottom: 18 },
  btn: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: RADIUS.md,
  },
  btnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
});

import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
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
import { colors, radius, sharedStyles } from '../theme';
import type { StaffUser } from '../types';

interface LoginScreenProps {
  onSuccess: (token: string, user?: StaffUser, storeCode?: string) => void;
}

type AuthMode = 'pin' | 'password';

export function LoginScreen({ onSuccess }: LoginScreenProps) {
  const [mode, setMode] = useState<AuthMode>('pin');
  const [storeCode, setStoreCode] = useState('DS-IDR-01');
  const [email, setEmail] = useState('indore.manager@ops.local');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectPreset = (code: string, presetEmail: string) => {
    setStoreCode(code);
    setEmail(presetEmail);
    setError(null);
  };

  const handleSubmit = async () => {
    setError(null);
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Enter a valid staff email address.');
      return;
    }

    if (mode === 'password') {
      if (!password) {
        setError('Enter your password.');
        return;
      }
      setLoading(true);
      try {
        const res = await storeApi<{ bearerToken?: string; user?: StaffUser }>('/api/v1/auth/login', {
          method: 'POST',
          body: { email: trimmedEmail, password },
        });
        if (!res.bearerToken) throw new Error('Missing session token in response.');
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        onSuccess(res.bearerToken, res.user, storeCode.trim().toUpperCase() || undefined);
      } catch (e) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setError(e instanceof Error ? e.message : 'Login failed.');
      } finally {
        setLoading(false);
      }
      return;
    }

    const code = storeCode.trim();
    if (!code) {
      setError('Enter your dark store code (e.g. DS-IDR-01).');
      return;
    }
    if (pin.trim().length < 4) {
      setError('Enter your 4–6 digit staff PIN.');
      return;
    }
    setLoading(true);
    try {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(code);
      const res = await storeApi<{ bearerToken?: string; rawToken?: string; user?: StaffUser }>('/api/v1/auth/pin-login', {
        method: 'POST',
        body: {
          ...(isUuid ? { warehouseId: code } : { storeCode: code.toUpperCase() }),
          email: trimmedEmail,
          pin: pin.trim(),
        },
      });
      const tok = res.bearerToken ?? res.rawToken;
      if (!tok) throw new Error('Missing session token in PIN response.');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onSuccess(tok, res.user, isUuid ? undefined : code.toUpperCase());
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(e instanceof Error ? e.message : 'PIN login failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.logoWrap}>
          <View style={styles.logoIcon}>
            <Ionicons name="cube" size={28} color="#FFFFFF" />
          </View>
          <Text style={styles.brand}>ORBIT Store Floor</Text>
          <Text style={styles.tagline}>Dark-Store Receiving, Putaway, Pick & Dispatch</Text>
        </View>

        <View style={styles.card}>
          <View style={styles.modeSwitch}>
            <TouchableOpacity
              style={[styles.modeBtn, mode === 'pin' && styles.modeBtnActive]}
              onPress={() => {
                setMode('pin');
                setError(null);
              }}
            >
              <Ionicons name="keypad-outline" size={16} color={mode === 'pin' ? colors.primary : colors.textMuted} />
              <Text style={[styles.modeText, mode === 'pin' && styles.modeTextActive]}>Quick PIN</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.modeBtn, mode === 'password' && styles.modeBtnActive]}
              onPress={() => {
                setMode('password');
                setError(null);
              }}
            >
              <Ionicons name="lock-closed-outline" size={16} color={mode === 'password' ? colors.primary : colors.textMuted} />
              <Text style={[styles.modeText, mode === 'password' && styles.modeTextActive]}>Password</Text>
            </TouchableOpacity>
          </View>

          {error ? (
            <View style={sharedStyles.errorBanner}>
              <Ionicons name="alert-circle" size={18} color={colors.danger} />
              <Text style={sharedStyles.errorBannerText}>{error}</Text>
            </View>
          ) : null}

          {mode === 'pin' && (
            <>
              <Text style={styles.label}>Store Code</Text>
              <TextInput
                style={sharedStyles.input}
                placeholder="e.g. DS-IDR-01"
                placeholderTextColor={colors.textSubtle}
                value={storeCode}
                onChangeText={setStoreCode}
                autoCapitalize="characters"
              />
            </>
          )}

          <Text style={styles.label}>Staff Email</Text>
          <TextInput
            style={sharedStyles.input}
            placeholder="staff@ops.local"
            placeholderTextColor={colors.textSubtle}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
          />

          {mode === 'pin' ? (
            <>
              <Text style={styles.label}>4–6 Digit PIN</Text>
              <TextInput
                style={sharedStyles.input}
                placeholder="Enter PIN (dev: 1234)"
                placeholderTextColor={colors.textSubtle}
                value={pin}
                onChangeText={setPin}
                keyboardType="number-pad"
                secureTextEntry
                maxLength={6}
              />
            </>
          ) : (
            <>
              <Text style={styles.label}>Password</Text>
              <View style={styles.passRow}>
                <TextInput
                  style={[sharedStyles.input, { flex: 1, marginBottom: 0 }]}
                  placeholder="Enter password"
                  placeholderTextColor={colors.textSubtle}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPass}
                />
                <TouchableOpacity style={styles.eyeBtn} onPress={() => setShowPass((v) => !v)}>
                  <Ionicons name={showPass ? 'eye-off-outline' : 'eye-outline'} size={20} color={colors.textMuted} />
                </TouchableOpacity>
              </View>
            </>
          )}

          <TouchableOpacity
            style={[sharedStyles.btnPrimary, { marginTop: 14 }, loading && sharedStyles.btnDisabled]}
            disabled={loading}
            onPress={() => void handleSubmit()}
          >
            {loading ? (
              <ActivityIndicator color="#FFFFFF" size="small" />
            ) : (
              <>
                <Ionicons name="log-in-outline" size={18} color="#FFFFFF" />
                <Text style={sharedStyles.btnPrimaryText}>{mode === 'pin' ? 'Sign In with PIN' : 'Sign In'}</Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        <View style={styles.presetCard}>
          <Text style={styles.presetTitle}>Quick Dev Store Presets (PIN: 1234)</Text>
          <View style={styles.presetRow}>
            <TouchableOpacity style={styles.presetChip} onPress={() => selectPreset('DS-IDR-01', 'indore.manager@ops.local')}>
              <Text style={styles.presetCode}>DS-IDR-01</Text>
              <Text style={styles.presetSub}>Indore</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.presetChip} onPress={() => selectPreset('DS-BLR-01', 'manager@ops.local')}>
              <Text style={styles.presetCode}>DS-BLR-01</Text>
              <Text style={styles.presetSub}>Bengaluru</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.presetChip} onPress={() => selectPreset('DS-BLR-01', 'picker@ops.local')}>
              <Text style={styles.presetCode}>Picker</Text>
              <Text style={styles.presetSub}>DS-BLR-01</Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  scroll: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  logoWrap: { alignItems: 'center', marginBottom: 24 },
  logoIcon: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  brand: { fontSize: 22, fontWeight: '800', color: colors.text },
  tagline: { fontSize: 13, color: colors.textMuted, marginTop: 4, textAlign: 'center' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 18,
  },
  modeSwitch: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.md,
    padding: 4,
    marginBottom: 16,
    gap: 4,
  },
  modeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: radius.sm,
  },
  modeBtnActive: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modeText: { fontSize: 13, fontWeight: '600', color: colors.textMuted },
  modeTextActive: { color: colors.primary, fontWeight: '700' },
  label: { fontSize: 12, fontWeight: '600', color: colors.textSecondary, marginBottom: 4, marginTop: 4 },
  passRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  eyeBtn: {
    padding: 10,
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  presetCard: { marginTop: 18, alignItems: 'center' },
  presetTitle: { fontSize: 12, fontWeight: '600', color: colors.textMuted, marginBottom: 8 },
  presetRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', justifyContent: 'center' },
  presetChip: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: 8,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  presetCode: { fontSize: 12, fontWeight: '700', color: colors.primary },
  presetSub: { fontSize: 11, color: colors.textMuted },
});

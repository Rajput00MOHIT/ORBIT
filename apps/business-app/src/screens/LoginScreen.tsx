import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { businessApi } from '../api';
import { colors, radius, sharedStyles } from '../theme';

export function LoginScreen({
  onLoggedIn,
}: {
  onLoggedIn: (session: { token: string; email: string; fullName: string; roles: string[] }) => Promise<void>;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setError('Enter your merchant email and password.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const data = await businessApi<{
        bearerToken?: string;
        user: { email: string; fullName: string; roles: string[] };
      }>('/api/v1/auth/login', {
        method: 'POST',
        body: { email: cleanEmail, password },
      });
      // BC01: Auth route returns bearerToken directly inside data envelope
      const token = data.bearerToken;
      if (!token) throw new Error('Server did not return a bearerToken session.');
      await onLoggedIn({
        token,
        email: data.user.email,
        fullName: data.user.fullName,
        roles: data.user.roles,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={s.wrap}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={s.logoCircle}>
        <Ionicons name="storefront" size={30} color="#FFFFFF" />
      </View>
      <Text style={s.brand}>ORBIT Business</Text>
      <Text style={s.sub}>Merchant Control Panel • Catalog, Stock, Orders & Cash</Text>

      <View style={[sharedStyles.card, { width: '100%', marginTop: 24 }]}>
        <Text style={sharedStyles.sectionTitle}>Merchant Sign In</Text>
        <TextInput
          style={sharedStyles.input}
          value={email}
          onChangeText={setEmail}
          placeholder="Email (e.g. seller@ops.local)"
          placeholderTextColor={colors.textSubtle}
          autoCapitalize="none"
          keyboardType="email-address"
        />
        <TextInput
          style={sharedStyles.input}
          value={password}
          onChangeText={setPassword}
          placeholder="Password"
          placeholderTextColor={colors.textSubtle}
          secureTextEntry
        />
        {error ? (
          <View style={sharedStyles.errorBox}>
            <Text style={sharedStyles.errorText}>{error}</Text>
          </View>
        ) : null}
        <TouchableOpacity
          style={[sharedStyles.btnPrimary, busy && sharedStyles.btnDisabled]}
          disabled={busy}
          onPress={() => void handleLogin()}
        >
          {busy ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={sharedStyles.btnPrimaryText}>Sign In</Text>
          )}
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  wrap: {
    flex: 1,
    backgroundColor: colors.surfaceLow,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  logoCircle: {
    width: 60,
    height: 60,
    borderRadius: radius.lg,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  brand: { fontSize: 26, fontWeight: '800', color: colors.text },
  sub: { fontSize: 13, color: colors.textMuted, textAlign: 'center', marginTop: 4 },
});

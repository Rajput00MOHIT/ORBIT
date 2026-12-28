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
import { riderApi } from '../api';
import { colors, radius, sharedStyles } from '../theme';

interface LoginScreenProps {
  onSuccess: (token: string, phone: string) => void;
}

export function LoginScreen({ onSuccess }: LoginScreenProps) {
  const [phone, setPhone] = useState('+919900112244');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sendOtp = async () => {
    setError(null);
    const cleaned = phone.trim();
    if (cleaned.length < 10) {
      setError('Enter your registered mobile number (e.g. +919900112244).');
      return;
    }
    setLoading(true);
    try {
      const res = await riderApi<{ devOtp?: string }>('/api/v1/rider/auth/otp', {
        method: 'POST',
        body: { phone: cleaned },
      });
      setOtpSent(true);
      if (res.devOtp) setOtp(res.devOtp);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(e instanceof Error ? e.message : 'Unable to send OTP.');
    } finally {
      setLoading(false);
    }
  };

  const verifyOtp = async () => {
    setError(null);
    if (otp.trim().length < 4) {
      setError('Enter the 6-digit OTP.');
      return;
    }
    setLoading(true);
    try {
      const res = await riderApi<{ accessToken: string }>('/api/v1/rider/auth/verify', {
        method: 'POST',
        body: { phone: phone.trim(), otp: otp.trim(), platform: Platform.OS === 'ios' ? 'ios' : 'android' },
      });
      if (!res.accessToken) throw new Error('Missing access token in verify response.');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onSuccess(res.accessToken, phone.trim());
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(e instanceof Error ? e.message : 'Invalid OTP. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.logoWrap}>
          <View style={styles.logoIcon}>
            <Ionicons name="bicycle" size={28} color="#FFFFFF" />
          </View>
          <Text style={styles.brand}>ORBIT Rider</Text>
          <Text style={styles.tagline}>Last-Mile Hyperlocal Delivery Partner App</Text>
        </View>

        <View style={styles.card}>
          {error ? (
            <View style={sharedStyles.errorBanner}>
              <Ionicons name="alert-circle" size={18} color={colors.danger} />
              <Text style={sharedStyles.errorBannerText}>{error}</Text>
            </View>
          ) : null}

          <Text style={styles.label}>Registered Mobile Number</Text>
          <TextInput
            style={sharedStyles.input}
            placeholder="+919900112244"
            placeholderTextColor={colors.textSubtle}
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            editable={!otpSent}
          />

          {otpSent && (
            <>
              <Text style={styles.label}>6-Digit OTP</Text>
              <TextInput
                style={sharedStyles.input}
                placeholder="Enter OTP"
                placeholderTextColor={colors.textSubtle}
                value={otp}
                onChangeText={setOtp}
                keyboardType="number-pad"
                maxLength={6}
              />
            </>
          )}

          <TouchableOpacity
            style={[sharedStyles.btnPrimary, { marginTop: 10 }, loading && sharedStyles.btnDisabled]}
            disabled={loading}
            onPress={() => void (otpSent ? verifyOtp() : sendOtp())}
          >
            {loading ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <>
                <Ionicons name={otpSent ? 'checkmark-circle-outline' : 'chatbubble-ellipses-outline'} size={18} color="#FFFFFF" />
                <Text style={sharedStyles.btnPrimaryText}>{otpSent ? 'Verify & Start Shift' : 'Send OTP'}</Text>
              </>
            )}
          </TouchableOpacity>

          {otpSent && (
            <TouchableOpacity
              style={styles.changeBtn}
              onPress={() => {
                setOtpSent(false);
                setOtp('');
                setError(null);
              }}
            >
              <Text style={styles.changeText}>Change Mobile Number</Text>
            </TouchableOpacity>
          )}
        </View>

        <View style={styles.presetBox}>
          <Text style={styles.presetTitle}>Dev Test Rider (DS-IDR-01)</Text>
          <TouchableOpacity
            style={styles.presetChip}
            onPress={() => {
              setPhone('+919900112244');
              setOtpSent(false);
              setError(null);
            }}
          >
            <Text style={styles.presetCode}>Arjun Patidar</Text>
            <Text style={styles.presetSub}>+919900112244</Text>
          </TouchableOpacity>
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
  label: { fontSize: 12, fontWeight: '600', color: colors.textSecondary, marginBottom: 4, marginTop: 4 },
  changeBtn: { marginTop: 14, alignItems: 'center' },
  changeText: { fontSize: 13, fontWeight: '600', color: colors.primary },
  presetBox: { marginTop: 18, alignItems: 'center' },
  presetTitle: { fontSize: 12, fontWeight: '600', color: colors.textMuted, marginBottom: 8 },
  presetChip: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: 8,
    paddingHorizontal: 18,
    alignItems: 'center',
  },
  presetCode: { fontSize: 13, fontWeight: '700', color: colors.primary },
  presetSub: { fontSize: 11, color: colors.textMuted },
});

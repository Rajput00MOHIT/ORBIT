import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BRAND_CONFIG } from '../config/brand';
import { COLORS, RADIUS, styles } from '../theme';

type Stage = 'welcome' | 'phone' | 'otp' | 'profile' | 'location';

export function OnboardingScreen({
  initialStage = 'welcome',
  onRequestOtp,
  onVerifyOtp,
  onSaveProfile,
  onUseCurrentLocation,
  onManualLocation,
  onBrowseGuest,
  onClose,
}: {
  initialStage?: Stage;
  onRequestOtp: (phone: string) => Promise<{ devOtpPreview?: string }>;
  onVerifyOtp: (phone: string, otp: string) => Promise<boolean>;
  onSaveProfile: (name: string, email: string) => Promise<void>;
  onUseCurrentLocation: () => Promise<void>;
  onManualLocation: () => void;
  onBrowseGuest: () => void;
  onClose?: () => void;
}) {
  const [stage, setStage] = useState<Stage>(initialStage);
  const [phone, setPhone] = useState('9876543210');
  const [otp, setOtp] = useState('');
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [countdown, setCountdown] = useState(0);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (countdown <= 0) return;
    const t = setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [countdown]);

  async function sendOtp() {
    const digits = phone.replace(/\D/g, '').slice(-10);
    if (digits.length !== 10) {
      setErr('Please enter a valid 10-digit mobile number.');
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const res = await onRequestOtp(`+91${digits}`);
      setDevOtp(res.devOtpPreview ?? null);
      setCountdown(30);
      setStage('otp');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to send OTP');
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    if (otp.trim().length !== 6) {
      setErr('Enter the 6-digit verification code.');
      return;
    }
    const digits = phone.replace(/\D/g, '').slice(-10);
    setBusy(true);
    setErr(null);
    try {
      const needsProfile = await onVerifyOtp(`+91${digits}`, otp.trim());
      if (needsProfile) {
        setStage('profile');
      } else {
        setStage('location');
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Invalid OTP');
    } finally {
      setBusy(false);
    }
  }

  async function saveProfileStep() {
    if (!name.trim()) {
      setErr('Please enter your full name.');
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await onSaveProfile(name.trim(), email.trim());
      setStage('location');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save profile');
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView style={s.wrap} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      {onClose ? (
        <TouchableOpacity style={s.closeBtn} onPress={onClose}>
          <Ionicons name="close" size={22} color={COLORS.textSecondary} />
        </TouchableOpacity>
      ) : null}

      {stage === 'welcome' ? (
        <View style={s.hero}>
          <View style={s.logoCircle}>
            <Ionicons name="flash" size={38} color="#FFFFFF" />
          </View>
          <Text style={s.brand}>{BRAND_CONFIG.appName}</Text>
          <Text style={s.tagline}>{BRAND_CONFIG.tagline}</Text>

          <View style={s.featureList}>
            <View style={s.featRow}>
              <Ionicons name="checkmark-circle" size={18} color={COLORS.success} />
              <Text style={s.featText}>110+ groceries, fresh produce & daily essentials</Text>
            </View>
            <View style={s.featRow}>
              <Ionicons name="checkmark-circle" size={18} color={COLORS.success} />
              <Text style={s.featText}>Real-time distance ETA & live rider tracking</Text>
            </View>
            <View style={s.featRow}>
              <Ionicons name="checkmark-circle" size={18} color={COLORS.success} />
              <Text style={s.featText}>Transparent pricing & instant UPI / COD checkout</Text>
            </View>
          </View>

          <TouchableOpacity style={[styles.primaryBtn, { width: '100%', marginTop: 22 }]} onPress={() => setStage('phone')}>
            <Text style={styles.primaryBtnText}>Get Started / Login</Text>
          </TouchableOpacity>

          <TouchableOpacity style={[styles.secondaryBtn, { width: '100%', marginTop: 10 }]} onPress={onBrowseGuest}>
            <Text style={styles.secondaryBtnText}>Browse as Guest</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {stage === 'phone' ? (
        <View style={s.card}>
          <Text style={s.title}>Sign in with Mobile</Text>
          <Text style={s.sub}>We’ll send a 6-digit OTP to verify your account.</Text>

          <View style={s.phoneRow}>
            <View style={s.ccBox}>
              <Text style={s.ccText}>🇮🇳 +91</Text>
            </View>
            <TextInput
              style={[styles.input, { flex: 1, marginBottom: 0 }]}
              value={phone}
              onChangeText={(t) => {
                setErr(null);
                setPhone(t);
              }}
              keyboardType="phone-pad"
              maxLength={10}
              placeholder="10-digit mobile number"
              placeholderTextColor={COLORS.textSecondary}
            />
          </View>

          {err ? <Text style={s.errText}>{err}</Text> : null}

          <TouchableOpacity style={[styles.primaryBtn, { marginTop: 14 }]} onPress={sendOtp} disabled={busy}>
            {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryBtnText}>Continue</Text>}
          </TouchableOpacity>

          <Text style={s.legal}>By continuing, you agree to ORBIT Terms of Service & Privacy Policy.</Text>
        </View>
      ) : null}

      {stage === 'otp' ? (
        <View style={s.card}>
          <Text style={s.title}>Verify OTP</Text>
          <Text style={s.sub}>
            Sent to +91 {phone.replace(/\D/g, '').slice(-10)}{' '}
            <Text style={s.editLink} onPress={() => setStage('phone')}>
              Edit
            </Text>
          </Text>

          {devOtp ? (
            <View style={s.devOtpBox}>
              <Text style={s.devOtpLabel}>DEV OTP CODE</Text>
              <Text style={s.devOtpCode}>{devOtp}</Text>
            </View>
          ) : null}

          <TextInput
            style={[styles.input, s.otpInput]}
            value={otp}
            onChangeText={(t) => {
              setErr(null);
              setOtp(t.replace(/\D/g, '').slice(0, 6));
            }}
            keyboardType="number-pad"
            maxLength={6}
            placeholder="● ● ● ● ● ●"
            placeholderTextColor={COLORS.textSecondary}
          />

          {err ? <Text style={s.errText}>{err}</Text> : null}

          <TouchableOpacity style={[styles.primaryBtn, { marginTop: 10 }]} onPress={verify} disabled={busy}>
            {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryBtnText}>Verify & Proceed</Text>}
          </TouchableOpacity>

          <TouchableOpacity
            disabled={countdown > 0 || busy}
            onPress={sendOtp}
            style={{ alignItems: 'center', marginTop: 14 }}
          >
            <Text style={[s.resendText, countdown > 0 && { color: COLORS.textSecondary }]}>
              {countdown > 0 ? `Resend OTP in ${countdown}s` : 'Resend OTP'}
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {stage === 'profile' ? (
        <View style={s.card}>
          <Text style={s.title}>Complete Your Profile</Text>
          <Text style={s.sub}>Tell us what to call you on delivery updates.</Text>

          <TextInput
            style={styles.input}
            value={name}
            onChangeText={setName}
            placeholder="Full Name *"
            placeholderTextColor={COLORS.textSecondary}
          />
          <TextInput
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            placeholder="Email Address (for GST invoices)"
            placeholderTextColor={COLORS.textSecondary}
          />

          {err ? <Text style={s.errText}>{err}</Text> : null}

          <TouchableOpacity style={styles.primaryBtn} onPress={saveProfileStep} disabled={busy}>
            {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryBtnText}>Save & Continue</Text>}
          </TouchableOpacity>
        </View>
      ) : null}

      {stage === 'location' ? (
        <View style={s.card}>
          <View style={s.locIcon}>
            <Ionicons name="location" size={32} color={COLORS.primary} />
          </View>
          <Text style={[s.title, { textAlign: 'center' }]}>Where should we deliver?</Text>
          <Text style={[s.sub, { textAlign: 'center' }]}>
            We check live inventory & calculate exact delivery time from your nearest dark store.
          </Text>

          <TouchableOpacity
            style={[styles.primaryBtn, { marginTop: 16 }]}
            onPress={async () => {
              setBusy(true);
              try {
                await onUseCurrentLocation();
              } finally {
                setBusy(false);
              }
            }}
            disabled={busy}
          >
            {busy ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryBtnText}>Enable GPS & Detect Location</Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity style={[styles.secondaryBtn, { marginTop: 10 }]} onPress={onManualLocation}>
            <Text style={styles.secondaryBtnText}>Search Address Manually</Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: COLORS.bg },
  content: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  closeBtn: { position: 'absolute', top: 16, right: 16, padding: 8, zIndex: 10 },
  hero: { alignItems: 'center' },
  logoCircle: {
    width: 78,
    height: 78,
    borderRadius: 24,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  brand: { fontSize: 28, fontWeight: '900', color: COLORS.text, letterSpacing: 0.5 },
  tagline: { fontSize: 14, color: COLORS.textSecondary, marginTop: 4, textAlign: 'center' },
  featureList: {
    width: '100%',
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    padding: 16,
    marginTop: 22,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 12,
  },
  featRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  featText: { fontSize: 13, color: COLORS.text, fontWeight: '600', flex: 1 },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    padding: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  title: { fontSize: 20, fontWeight: '900', color: COLORS.text },
  sub: { fontSize: 13, color: COLORS.textSecondary, marginTop: 6, marginBottom: 14, lineHeight: 19 },
  phoneRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  ccBox: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 13,
  },
  ccText: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  editLink: { color: COLORS.primary, fontWeight: '700' },
  devOtpBox: {
    backgroundColor: COLORS.primaryLight,
    borderRadius: RADIUS.md,
    padding: 10,
    alignItems: 'center',
    marginBottom: 12,
  },
  devOtpLabel: { fontSize: 10, fontWeight: '800', color: COLORS.primaryDark },
  devOtpCode: { fontSize: 22, fontWeight: '900', color: COLORS.primaryDark, letterSpacing: 5, marginTop: 2 },
  otpInput: { textAlign: 'center', fontSize: 20, fontWeight: '800', letterSpacing: 8 },
  errText: { color: COLORS.error, fontSize: 12, fontWeight: '700', marginTop: 6 },
  resendText: { color: COLORS.primary, fontSize: 13, fontWeight: '700' },
  legal: { fontSize: 11, color: COLORS.textSecondary, textAlign: 'center', marginTop: 14, lineHeight: 16 },
  locIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: COLORS.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 12,
  },
});

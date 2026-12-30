import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { OsmMapPreview } from './OsmMapPreview';
import { COLORS, RADIUS, styles } from '../theme';
import { BuyerAddress, StoreMatch } from '../types';

export interface GeoCandidate {
  displayName: string;
  lat: number;
  lng: number;
  postcode?: string;
}

export function LocationModal({
  visible,
  currentCoords,
  currentLabel,
  store,
  addresses,
  selectedAddressId,
  isAuthenticated,
  onClose,
  onUseGps,
  onSearchGeo,
  onPickCoords,
  onSelectSavedAddress,
  onSaveAddress,
  onDeleteAddress,
}: {
  visible: boolean;
  currentCoords: { lat: number; lng: number };
  currentLabel: string;
  store: StoreMatch | null;
  addresses: BuyerAddress[];
  selectedAddressId: string | null;
  isAuthenticated: boolean;
  onClose: () => void;
  onUseGps: () => Promise<void>;
  onSearchGeo: (q: string) => Promise<GeoCandidate[]>;
  onPickCoords: (lat: number, lng: number, label: string, pincode?: string) => Promise<void>;
  onSelectSavedAddress: (addr: BuyerAddress) => Promise<void>;
  onSaveAddress: (addr: {
    label: 'Home' | 'Work' | 'Other';
    flatFloor: string;
    landmark: string;
    addressLine: string;
    pincode: string;
    city: string;
    receiverName: string;
    receiverPhone: string;
  }) => Promise<void>;
  onDeleteAddress: (id: string) => Promise<void>;
}) {
  const [geoQuery, setGeoQuery] = useState('');
  const [results, setResults] = useState<GeoCandidate[]>([]);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [addFormOpen, setAddFormOpen] = useState(false);

  const [label, setLabel] = useState<'Home' | 'Work' | 'Other'>('Home');
  const [flatFloor, setFlatFloor] = useState('');
  const [landmark, setLandmark] = useState('');
  const [addressLine, setAddressLine] = useState('Vijay Nagar, Indore, MP');
  const [pincode, setPincode] = useState('452010');
  const [city, setCity] = useState('Indore');
  const [receiverName, setReceiverName] = useState('');
  const [receiverPhone, setReceiverPhone] = useState('');

  async function searchPlaces() {
    if (!geoQuery.trim()) return;
    setBusy(true);
    setFormError(null);
    try {
      const items = await onSearchGeo(geoQuery.trim());
      setResults(items);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'Unable to search location');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalWrap}>
        <View style={styles.modalHeader}>
          <Text style={styles.modalTitle}>Select Delivery Location</Text>
          <TouchableOpacity onPress={onClose}>
            <Text style={styles.closeText}>Close</Text>
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
          <OsmMapPreview
            lat={currentCoords.lat}
            lng={currentCoords.lng}
            label={currentLabel}
            distanceKm={store?.distanceKm ?? null}
            etaMinutes={store?.slaMinutes ?? null}
            height={220}
            interactive
            onSelectLocation={async (newLat, newLng) => {
              setBusy(true);
              try {
                await onPickCoords(newLat, newLng, `${newLat.toFixed(4)}, ${newLng.toFixed(4)}`);
              } finally {
                setBusy(false);
              }
            }}
          />

          {/* GPS Button */}
          <TouchableOpacity
            style={s.gpsBtn}
            onPress={async () => {
              setBusy(true);
              setFormError(null);
              try {
                await onUseGps();
                onClose();
              } catch (e) {
                setFormError(e instanceof Error ? e.message : 'Could not detect GPS location');
              } finally {
                setBusy(false);
              }
            }}
          >
            <Ionicons name="locate" size={20} color={COLORS.primary} />
            <View style={{ flex: 1 }}>
              <Text style={s.gpsTitle}>Use Current GPS Location</Text>
              <Text style={styles.muted}>Auto-detects your area & nearest dark store</Text>
            </View>
            {busy ? <ActivityIndicator color={COLORS.primary} /> : <Ionicons name="chevron-forward" size={18} color={COLORS.primary} />}
          </TouchableOpacity>

          {/* OSM Address Search */}
          <View style={styles.card}>
            <Text style={s.secHead}>Search Area, Street or Pincode</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
              <TextInput
                style={[styles.input, { flex: 1, marginBottom: 0 }]}
                value={geoQuery}
                onChangeText={setGeoQuery}
                onSubmitEditing={searchPlaces}
                placeholder="e.g. Vijay Nagar, Palasia, 452010..."
                placeholderTextColor={COLORS.textSecondary}
              />
              <TouchableOpacity style={styles.primaryBtn} onPress={searchPlaces}>
                <Text style={styles.primaryBtnText}>Find</Text>
              </TouchableOpacity>
            </View>

            {results.map((r, idx) => (
              <TouchableOpacity
                key={`${r.lat}-${idx}`}
                style={s.resRow}
                onPress={async () => {
                  await onPickCoords(r.lat, r.lng, r.displayName, r.postcode);
                  onClose();
                }}
              >
                <Ionicons name="location-outline" size={18} color={COLORS.primary} />
                <Text style={s.resTxt} numberOfLines={2}>{r.displayName}</Text>
              </TouchableOpacity>
            ))}

            {/* Indore Dark Store Zones */}
            <Text style={{ fontSize: 11, fontWeight: '700', color: COLORS.textSecondary, marginTop: 10, marginBottom: 6 }}>
              Indore Serviceable Zones
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {[
                { label: 'Vijay Nagar (452010)', lat: 22.7533, lng: 75.8937, pin: '452010', full: 'Vijay Nagar, Indore, MP 452010' },
                { label: 'Palasia (452001)', lat: 22.7244, lng: 75.8839, pin: '452001', full: 'Old Palasia, Indore, MP 452001' },
                { label: 'Bhawarkua (452014)', lat: 22.6889, lng: 75.8622, pin: '452014', full: 'Bhawarkua Square, Indore, MP 452014' },
                { label: 'Sudama Nagar (452009)', lat: 22.6952, lng: 75.8336, pin: '452009', full: 'Sudama Nagar, Indore, MP 452009' },
                { label: 'Rajwada (452002)', lat: 22.7196, lng: 75.8577, pin: '452002', full: 'Rajwada, Indore, MP 452002' },
              ].map((z) => (
                <TouchableOpacity
                  key={z.pin}
                  style={s.presetBtn}
                  onPress={async () => {
                    await onPickCoords(z.lat, z.lng, z.full, z.pin);
                    onClose();
                  }}
                >
                  <Ionicons name="pin" size={14} color={COLORS.success} />
                  <Text style={s.presetTxt}>{z.label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>

          {/* Saved Addresses */}
          <View style={styles.card}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <Text style={s.secHead}>Saved Addresses ({addresses.length})</Text>
              {isAuthenticated ? (
                <TouchableOpacity onPress={() => setAddFormOpen((v) => !v)}>
                  <Text style={styles.closeText}>{addFormOpen ? 'Cancel' : '+ Add New'}</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {addFormOpen ? (
              <View style={s.formBox}>
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                  {(['Home', 'Work', 'Other'] as const).map((l) => (
                    <TouchableOpacity
                      key={l}
                      style={[s.labelChip, label === l && s.labelChipActive]}
                      onPress={() => setLabel(l)}
                    >
                      <Text style={[s.labelTxt, label === l && { color: '#FFFFFF' }]}>{l}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <TextInput style={styles.input} value={receiverName} onChangeText={setReceiverName} placeholder="Receiver Full Name *" placeholderTextColor={COLORS.textSecondary} />
                <TextInput style={styles.input} value={receiverPhone} onChangeText={setReceiverPhone} keyboardType="phone-pad" placeholder="Phone Number *" placeholderTextColor={COLORS.textSecondary} />
                <TextInput style={styles.input} value={flatFloor} onChangeText={setFlatFloor} placeholder="Flat / House No / Building *" placeholderTextColor={COLORS.textSecondary} />
                <TextInput style={styles.input} value={addressLine} onChangeText={setAddressLine} placeholder="Street / Area *" placeholderTextColor={COLORS.textSecondary} />
                <TextInput style={styles.input} value={landmark} onChangeText={setLandmark} placeholder="Landmark (optional)" placeholderTextColor={COLORS.textSecondary} />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TextInput style={[styles.input, { flex: 1 }]} value={city} onChangeText={setCity} placeholder="City" placeholderTextColor={COLORS.textSecondary} />
                  <TextInput style={[styles.input, { flex: 1 }]} value={pincode} onChangeText={setPincode} keyboardType="number-pad" placeholder="Pincode" placeholderTextColor={COLORS.textSecondary} />
                </View>
                {formError ? (
                  <View style={styles.warnBox}>
                    <Text style={styles.warnText}>{formError}</Text>
                  </View>
                ) : null}
                <TouchableOpacity
                  style={[styles.primaryBtn, saving && { opacity: 0.65 }]}
                  disabled={saving}
                  onPress={async () => {
                    const cleanName = receiverName.trim();
                    const cleanPhone = receiverPhone.trim();
                    const cleanFlat = flatFloor.trim();
                    const cleanAddr = addressLine.trim();
                    const cleanPin = pincode.trim();

                    if (!cleanFlat || cleanAddr.length < 3) {
                      setFormError('Please enter Flat/House No. and Street/Area (min 3 characters).');
                      return;
                    }
                    if (cleanPhone && cleanPhone.replace(/\D/g, '').length < 8) {
                      setFormError('Please enter a valid phone number (at least 8 digits).');
                      return;
                    }
                    if (cleanPin && cleanPin.length < 4) {
                      setFormError('Please enter a valid pincode.');
                      return;
                    }

                    setSaving(true);
                    setFormError(null);
                    try {
                      await onSaveAddress({
                        label,
                        flatFloor: cleanFlat,
                        landmark: landmark.trim(),
                        addressLine: cleanAddr,
                        pincode: cleanPin || '452010',
                        city: city.trim() || 'Indore',
                        receiverName: cleanName || 'Buyer',
                        receiverPhone: cleanPhone || '+919876543210',
                      });
                      setAddFormOpen(false);
                    } catch (e) {
                      setFormError(e instanceof Error ? e.message : 'Failed to save address. Please try again.');
                    } finally {
                      setSaving(false);
                    }
                  }}
                >
                  {saving ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Save Address</Text>
                  )}
                </TouchableOpacity>
              </View>
            ) : null}

            {addresses.length === 0 ? (
              <Text style={styles.muted}>
                {isAuthenticated ? 'No saved addresses yet.' : 'Login to save Home, Office & Other delivery addresses.'}
              </Text>
            ) : (
              addresses.map((addr) => {
                const active = addr.id === selectedAddressId;
                return (
                  <View key={addr.id} style={[s.savedCard, active && s.savedCardActive]}>
                    <TouchableOpacity
                      style={{ flex: 1 }}
                      onPress={async () => {
                        await onSelectSavedAddress(addr);
                        onClose();
                      }}
                    >
                      <Text style={{ fontWeight: '800', fontSize: 13, color: COLORS.text }}>
                        {addr.label} • {addr.receiverName}
                      </Text>
                      <Text style={styles.muted}>
                        {addr.flatFloor}, {addr.addressLine} - {addr.pincode}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={async () => {
                        setFormError(null);
                        try {
                          await onDeleteAddress(addr.id);
                        } catch (e) {
                          setFormError(e instanceof Error ? e.message : 'Could not delete address');
                        }
                      }}
                      style={{ padding: 6 }}
                    >
                      <Ionicons name="trash-outline" size={17} color={COLORS.error} />
                    </TouchableOpacity>
                  </View>
                );
              })
            )}
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  gpsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: '#BFE0FA',
    borderRadius: RADIUS.md,
    padding: 14,
    marginBottom: 12,
  },
  gpsTitle: { fontSize: 14, fontWeight: '800', color: COLORS.primaryDark },
  secHead: { fontSize: 14, fontWeight: '800', color: COLORS.text },
  resRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  resTxt: { flex: 1, fontSize: 12, color: COLORS.text },
  presetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    padding: 10,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.successLight,
  },
  presetTxt: { fontSize: 12, fontWeight: '700', color: COLORS.success },
  formBox: { marginBottom: 12, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  labelChip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
  },
  labelChipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  labelTxt: { fontSize: 12, fontWeight: '700', color: COLORS.text },
  savedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 8,
  },
  savedCardActive: { borderColor: COLORS.primary, backgroundColor: COLORS.primaryLight },
});

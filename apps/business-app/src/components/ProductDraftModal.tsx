import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { businessApi } from '../api';
import { colors, sharedStyles } from '../theme';
import type { CategoryOption } from '../seller';

interface Props {
  visible: boolean;
  token: string;
  categories: CategoryOption[];
  onClose: () => void;
  onCreated: () => Promise<void>;
}

export function ProductDraftModal({ visible, token, categories, onClose, onCreated }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [skuCode, setSkuCode] = useState('');
  const [brand, setBrand] = useState('');
  const [packSize, setPackSize] = useState('');
  const [mrp, setMrp] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');

  const [categoryId, setCategoryId] = useState('');
  const [catQuery, setCatQuery] = useState('');
  const [saving, setSaving] = useState(false);

  const handleCreate = async () => {
    if (!name.trim() || !skuCode.trim()) {
      setError('Product name and SKU code are required.');
      return;
    }
    // BC02: Require scoped category selection (no raw UUID entry)
    if (!categoryId) {
      setError('Select a product category before saving.');
      return;
    }
    const mrpNum = Number(mrp || sellingPrice || 0);
    const spNum = Number(sellingPrice || mrp || 0);
    if (!Number.isFinite(mrpNum) || !Number.isFinite(spNum) || spNum <= 0 || spNum > mrpNum) {
      setError('Enter valid prices (selling price > 0 and <= MRP).');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await businessApi('/api/v1/seller/products', {
        method: 'POST',
        token,
        body: {
          name: name.trim(),
          skuCode: skuCode.trim().toUpperCase(),
          categoryId,
          brand: brand.trim() || undefined,
          packSize: packSize.trim() || '1 unit',
          mrp: mrpNum,
          sellingPrice: spNum,
          baseUom: 'unit',
        },
      });
      onClose();
      setName('');
      setSkuCode('');
      setBrand('');
      setPackSize('');
      setMrp('');
      setSellingPrice('');
      setCategoryId('');
      setCatQuery('');
      await onCreated();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create product.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={() => onClose()}>
      <View style={[sharedStyles.root, { padding: 16, paddingTop: 48 }]}>
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 14,
          }}
        >
          <Text style={sharedStyles.title}>Add Product Draft</Text>
          <TouchableOpacity onPress={() => onClose()}>
            <Text style={{ fontSize: 14, fontWeight: '700', color: colors.primary }}>Close</Text>
          </TouchableOpacity>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled">
          <TextInput
            style={sharedStyles.input}
            value={name}
            onChangeText={setName}
            placeholder="Display Name *"
            placeholderTextColor={colors.textSubtle}
          />
          <TextInput
            style={sharedStyles.input}
            value={skuCode}
            onChangeText={setSkuCode}
            placeholder="SKU Code *"
            autoCapitalize="characters"
            placeholderTextColor={colors.textSubtle}
          />
          <TextInput
            style={sharedStyles.input}
            value={brand}
            onChangeText={setBrand}
            placeholder="Brand"
            placeholderTextColor={colors.textSubtle}
          />
          <TextInput
            style={sharedStyles.input}
            value={packSize}
            onChangeText={setPackSize}
            placeholder="Pack Size (e.g. 500 g, 1 L)"
            placeholderTextColor={colors.textSubtle}
          />
          <TextInput
            style={sharedStyles.input}
            value={catQuery}
            onChangeText={setCatQuery}
            placeholder="Search category *"
            placeholderTextColor={colors.textSubtle}
          />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 6, marginBottom: 10 }}
          >
            {categories
              .filter(
                (c) =>
                  !catQuery.trim() || c.name.toLowerCase().includes(catQuery.trim().toLowerCase()),
              )
              .slice(0, 12)
              .map((c) => (
                <TouchableOpacity
                  key={c.id}
                  style={[
                    categoryId === c.id ? sharedStyles.btnPrimary : sharedStyles.btnSecondary,
                    { minHeight: 38, paddingVertical: 6, paddingHorizontal: 10 },
                  ]}
                  onPress={() => setCategoryId(c.id)}
                >
                  <Text
                    style={
                      categoryId === c.id
                        ? sharedStyles.btnPrimaryText
                        : sharedStyles.btnSecondaryText
                    }
                  >
                    {c.name}
                  </Text>
                </TouchableOpacity>
              ))}
          </ScrollView>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TextInput
              style={[sharedStyles.input, { flex: 1 }]}
              value={mrp}
              onChangeText={setMrp}
              placeholder="MRP (₹) *"
              keyboardType="numeric"
              placeholderTextColor={colors.textSubtle}
            />
            <TextInput
              style={[sharedStyles.input, { flex: 1 }]}
              value={sellingPrice}
              onChangeText={setSellingPrice}
              placeholder="Sale Price (₹) *"
              keyboardType="numeric"
              placeholderTextColor={colors.textSubtle}
            />
          </View>
          {error ? (
            <View style={sharedStyles.errorBox}>
              <Text style={sharedStyles.errorText}>{error}</Text>
            </View>
          ) : null}
          <TouchableOpacity
            style={[sharedStyles.btnPrimary, saving && sharedStyles.btnDisabled]}
            disabled={saving}
            onPress={() => void handleCreate()}
          >
            {saving ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={sharedStyles.btnPrimaryText}>Save Product Draft</Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      </View>
    </Modal>
  );
}

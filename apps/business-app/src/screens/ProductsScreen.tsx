import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { businessApi } from '../api';
import { colors, sharedStyles } from '../theme';

interface SellerProduct {
  id: string;
  skuCode?: string;
  name: string;
  brand?: string | null;
  packSize?: string | null;
  mrp?: number | string | null;
  sellingPrice?: number | string | null;
  approvalStatus?: string;
}

interface CategoryOption {
  id: string;
  name: string;
}

export function ProductsScreen({ token }: { token: string }) {
  const [items, setItems] = useState<SellerProduct[]>([]);
  const [query, setQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  const [name, setName] = useState('');
  const [skuCode, setSkuCode] = useState('');
  const [brand, setBrand] = useState('');
  const [packSize, setPackSize] = useState('');
  const [mrp, setMrp] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [categoryId, setCategoryId] = useState('');
  const [catQuery, setCatQuery] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    setError(null);
    try {
      // P02: Load seller-scoped categories directly from /api/v1/seller/profile (never admin route or silent [])
      const [data, prof] = await Promise.all([
        businessApi<SellerProduct[]>('/api/v1/seller/products', { token }),
        businessApi<{ categories: CategoryOption[] }>('/api/v1/seller/profile', { token }),
      ]);
      setItems(Array.isArray(data) ? data : []);
      setCategories(Array.isArray(prof.categories) ? prof.categories : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load products.');
    } finally {
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = items.filter((p) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      (p.skuCode ?? '').toLowerCase().includes(q) ||
      (p.brand ?? '').toLowerCase().includes(q)
    );
  });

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
    if (Number.isNaN(mrpNum) || Number.isNaN(spNum) || spNum <= 0 || spNum > mrpNum) {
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
      setAddOpen(false);
      setName('');
      setSkuCode('');
      setBrand('');
      setPackSize('');
      setMrp('');
      setSellingPrice('');
      setCategoryId('');
      setCatQuery('');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create product.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={sharedStyles.root}>
      <ScrollView
        contentContainerStyle={sharedStyles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load()} tintColor={colors.primary} />}
      >
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
          <TextInput
            style={[sharedStyles.input, { flex: 1, marginBottom: 0 }]}
            value={query}
            onChangeText={setQuery}
            placeholder="Search name, SKU or brand..."
            placeholderTextColor={colors.textSubtle}
          />
          <TouchableOpacity style={sharedStyles.btnPrimary} onPress={() => setAddOpen(true)}>
            <Ionicons name="add" size={20} color="#FFFFFF" />
            <Text style={sharedStyles.btnPrimaryText}>Add</Text>
          </TouchableOpacity>
        </View>

        {error ? (
          <View style={sharedStyles.errorBox}>
            <Text style={sharedStyles.errorText}>{error}</Text>
          </View>
        ) : null}

        {filtered.length === 0 ? (
          <View style={sharedStyles.card}>
            <Text style={sharedStyles.muted}>No products found.</Text>
          </View>
        ) : (
          filtered.map((p) => (
            <View key={p.id} style={sharedStyles.card}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <Text style={sharedStyles.cardTitle}>{p.name}</Text>
                  <Text style={sharedStyles.muted}>
                    {p.skuCode ?? '-'} • {p.brand ?? 'Generic'} • {p.packSize ?? '-'}
                  </Text>
                </View>
                <View style={sharedStyles.badge}>
                  <Text style={sharedStyles.badgeText}>{p.approvalStatus ?? 'draft'}</Text>
                </View>
              </View>
              <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text, marginTop: 6 }}>
                ₹{Number(p.sellingPrice ?? 0).toFixed(0)}{' '}
                <Text style={[sharedStyles.muted, { textDecorationLine: 'line-through' }]}>
                  ₹{Number(p.mrp ?? 0).toFixed(0)}
                </Text>
              </Text>
            </View>
          ))
        )}
      </ScrollView>

      <Modal visible={addOpen} animationType="slide" onRequestClose={() => setAddOpen(false)}>
        <View style={[sharedStyles.root, { padding: 16, paddingTop: 48 }]}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <Text style={sharedStyles.title}>Add Product Draft</Text>
            <TouchableOpacity onPress={() => setAddOpen(false)}>
              <Text style={{ fontSize: 14, fontWeight: '700', color: colors.primary }}>Close</Text>
            </TouchableOpacity>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled">
            <TextInput style={sharedStyles.input} value={name} onChangeText={setName} placeholder="Display Name *" placeholderTextColor={colors.textSubtle} />
            <TextInput style={sharedStyles.input} value={skuCode} onChangeText={setSkuCode} placeholder="SKU Code *" autoCapitalize="characters" placeholderTextColor={colors.textSubtle} />
            <TextInput style={sharedStyles.input} value={brand} onChangeText={setBrand} placeholder="Brand" placeholderTextColor={colors.textSubtle} />
            <TextInput style={sharedStyles.input} value={packSize} onChangeText={setPackSize} placeholder="Pack Size (e.g. 500 g, 1 L)" placeholderTextColor={colors.textSubtle} />
            <TextInput style={sharedStyles.input} value={catQuery} onChangeText={setCatQuery} placeholder="Search category *" placeholderTextColor={colors.textSubtle} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginBottom: 10 }}>
              {categories
                .filter((c) => !catQuery.trim() || c.name.toLowerCase().includes(catQuery.trim().toLowerCase()))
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
                    <Text style={categoryId === c.id ? sharedStyles.btnPrimaryText : sharedStyles.btnSecondaryText}>
                      {c.name}
                    </Text>
                  </TouchableOpacity>
                ))}
            </ScrollView>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TextInput style={[sharedStyles.input, { flex: 1 }]} value={mrp} onChangeText={setMrp} placeholder="MRP (₹) *" keyboardType="numeric" placeholderTextColor={colors.textSubtle} />
              <TextInput style={[sharedStyles.input, { flex: 1 }]} value={sellingPrice} onChangeText={setSellingPrice} placeholder="Sale Price (₹) *" keyboardType="numeric" placeholderTextColor={colors.textSubtle} />
            </View>
            {error ? (
              <View style={sharedStyles.errorBox}>
                <Text style={sharedStyles.errorText}>{error}</Text>
              </View>
            ) : null}
            <TouchableOpacity style={[sharedStyles.btnPrimary, saving && sharedStyles.btnDisabled]} disabled={saving} onPress={() => void handleCreate()}>
              {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={sharedStyles.btnPrimaryText}>Save Product Draft</Text>}
            </TouchableOpacity>
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { businessApi } from '../api';
import { Lang } from '../i18n';
import { colors, sharedStyles } from '../theme';

interface TeamMember {
  id: string;
  fullName?: string;
  email?: string;
  roles?: string[];
}

interface SettlementRow {
  id: string;
  settlementNumber?: string;
  status?: string;
  netPayoutInr: number;
}

export function MoreScreen({
  token,
  userEmail,
  userName,
  lang,
  onToggleLang,
  onLogout,
}: {
  token: string;
  userEmail: string;
  userName: string;
  lang: Lang;
  onToggleLang: () => void;
  onLogout: () => void;
}) {
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [settlements, setSettlements] = useState<SettlementRow[]>([]);
  const [error,setError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const [tRes, sRes] = await Promise.all([
        businessApi<TeamMember[]>('/api/v1/seller/team', { token }),
        businessApi<SettlementRow[]>('/api/v1/seller/settlements', { token }),
      ]);
      setTeam(Array.isArray(tRes) ? tRes : []);
      setSettlements(Array.isArray(sRes) ? sRes : []);
      setError(false);
    } catch {setError(true);} finally {
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <ScrollView
      style={sharedStyles.root}
      contentContainerStyle={sharedStyles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load()} tintColor={colors.primary} />}
    >
      {error && <Text style={sharedStyles.errorText}>Refresh failed. Pull down to retry.</Text>}
      <View style={sharedStyles.card}>
        <Text style={sharedStyles.sectionTitle}>Account</Text>
        <Text style={sharedStyles.cardTitle}>{userName}</Text>
        <Text style={sharedStyles.muted}>{userEmail}</Text>
      </View>

      <View style={sharedStyles.card}>
        <Text style={sharedStyles.sectionTitle}>Settlements ({settlements.length})</Text>
        {error && !settlements.length ? null : settlements.length === 0 ? (
          <Text style={sharedStyles.muted}>No settlements posted yet.</Text>
        ) : (
          settlements.slice(0, 5).map((st) => (
            <Text key={st.id} style={sharedStyles.muted}>
              {st.settlementNumber ?? `#${st.id.slice(0, 8)}`} • ₹{Number(st.netPayoutInr ?? 0).toFixed(2)} • {st.status ?? 'pending'}
            </Text>
          ))
        )}
      </View>

      <View style={sharedStyles.card}>
        <Text style={sharedStyles.sectionTitle}>Team ({team.length})</Text>
        {error && !team.length ? null : team.length === 0 ? (
          <Text style={sharedStyles.muted}>No additional team members listed.</Text>
        ) : (
          team.slice(0, 5).map((m) => (
            <Text key={m.id} style={sharedStyles.muted}>
              {m.fullName ?? m.email} • {(m.roles ?? []).join(', ')}
            </Text>
          ))
        )}
      </View>

      <View style={sharedStyles.card}>
        <TouchableOpacity style={sharedStyles.btnSecondary} onPress={onToggleLang}>
          <Ionicons name="language-outline" size={18} color={colors.textSecondary} />
          <Text style={sharedStyles.btnSecondaryText}>
            Language: {lang === 'en' ? 'English → हिंदी' : 'हिंदी → English'}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity style={[sharedStyles.btnPrimary, { backgroundColor: colors.danger, marginTop: 10 }]} onPress={onLogout}>
          <Ionicons name="log-out-outline" size={18} color="#FFFFFF" />
          <Text style={sharedStyles.btnPrimaryText}>Logout</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

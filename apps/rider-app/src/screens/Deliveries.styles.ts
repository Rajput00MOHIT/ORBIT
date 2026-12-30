import { StyleSheet } from 'react-native';
import { colors } from '../theme';

export const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 14, paddingBottom: 28 },
  pollRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.success },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  activeCard: { borderColor: colors.successBorder, borderWidth: 1.5 },
  outBadge: { backgroundColor: colors.successSoft, borderColor: colors.successBorder },
  readyBadge: { backgroundColor: colors.warningSoft, borderColor: colors.warningBorder },
  codBadge: { backgroundColor: colors.primarySoft, borderColor: colors.primaryBorder },
  addr: { fontSize: 13, color: colors.textSecondary, lineHeight: 18 },
  metaRow: { flexDirection: 'row', gap: 8, marginTop: 8, flexWrap: 'wrap' },
  deliveryControls: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  label: { fontSize: 11, fontWeight: '600', color: colors.textMuted, marginBottom: 4 },
  actionRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 18,
    paddingBottom: 30,
  },
  reasonCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
  },
});

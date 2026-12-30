export function statusTone(status: string): 'success' | 'warning' | 'danger' | 'neutral' {
  if (status === 'active') return 'success';
  if (status === 'onboarding' || status === 'deletion_pending') return 'warning';
  if (status === 'suspended' || status === 'blocked' || status === 'rejected') return 'danger';
  return 'neutral';
}

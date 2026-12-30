export function slaTone(sev: string): 'success' | 'warning' | 'danger' | 'neutral' {
  if (sev === 'red') return 'danger';
  if (sev === 'amber') return 'warning';
  return 'success';
}

export function orderTone(status: string): 'success' | 'warning' | 'danger' | 'neutral' {
  if (status === 'delivered') return 'success';
  if (status === 'cancelled' || status === 'issue') return 'danger';
  if (status === 'new' || status === 'ready_for_dispatch') return 'warning';
  return 'neutral';
}

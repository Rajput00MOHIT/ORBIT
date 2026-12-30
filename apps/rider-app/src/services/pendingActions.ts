import AsyncStorage from '@react-native-async-storage/async-storage';

export type PendingJobActionType = 'pickup' | 'deliver' | 'fail';

export interface PendingJobAction {
  operationId: string;
  riderId: string;
  orderId: string;
  action: PendingJobActionType;
  status: 'pending_confirmation' | 'needs_review';
  createdAt: string;
}

function keyForRider(riderId: string): string {
  return `orbit_rider_pending_jobs_${riderId}`;
}

/**
 * R3: Durable per-rider pending action tracker (isolated from GPS location queue).
 * Never stores raw OTPs or payment credentials.
 */
export async function getPendingJobActions(riderId: string): Promise<PendingJobAction[]> {
  if (!riderId) return [];
  try {
    const raw = await AsyncStorage.getItem(keyForRider(riderId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as PendingJobAction[]) : [];
  } catch {
    return [];
  }
}

export async function recordPendingJobAction(input: {
  riderId: string;
  orderId: string;
  action: PendingJobActionType;
}): Promise<PendingJobAction> {
  const existing = await getPendingJobActions(input.riderId);
  const op: PendingJobAction = {
    operationId: `op-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    riderId: input.riderId,
    orderId: input.orderId,
    action: input.action,
    status: 'pending_confirmation',
    createdAt: new Date().toISOString(),
  };
  const next = [
    ...existing.filter((e) => !(e.orderId === input.orderId && e.action === input.action)),
    op,
  ];
  await AsyncStorage.setItem(keyForRider(input.riderId), JSON.stringify(next)).catch(() => undefined);
  return op;
}

export async function clearPendingJobAction(riderId: string, operationId: string): Promise<void> {
  const existing = await getPendingJobActions(riderId);
  const next = existing.filter((e) => e.operationId !== operationId);
  await AsyncStorage.setItem(keyForRider(riderId), JSON.stringify(next)).catch(() => undefined);
}

export async function markPendingJobNeedsReview(riderId: string, operationId: string): Promise<void> {
  const existing = await getPendingJobActions(riderId);
  const next = existing.map((e) =>
    e.operationId === operationId ? { ...e, status: 'needs_review' as const } : e,
  );
  await AsyncStorage.setItem(keyForRider(riderId), JSON.stringify(next)).catch(() => undefined);
}

import {target} from '../../../apiTarget';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { riderApi } from '../api';

const QUEUE_KEY = (target.mock ? 'mock_' : '') + 'orbit_rider_offline_queue_v1';

export interface QueuedAction {
  id: string;
  path: string;
  method: string;
  body: unknown;
  createdAt: string;
  retries: number;
}

export async function getOfflineQueue(): Promise<QueuedAction[]> {
  try {
    const raw = await AsyncStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as QueuedAction[]) : [];
  } catch {
    return [];
  }
}

export async function enqueueOfflineAction(item: Omit<QueuedAction, 'id' | 'createdAt' | 'retries'>): Promise<void> {
  const queue = await getOfflineQueue();
  // Cap queue at 40 items to avoid unbounded growth during long outages
  const trimmed = queue.slice(-39);
  trimmed.push({
    ...item,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
    retries: 0,
  });
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(trimmed)).catch(() => undefined);
}

export async function flushOfflineQueue(token: string): Promise<{ flushed: number; remaining: number }> {
  const queue = await getOfflineQueue();
  if (queue.length === 0) return { flushed: 0, remaining: 0 };

  const remaining: QueuedAction[] = [];
  let flushed = 0;

  for (const item of queue) {
    try {
      await riderApi(item.path, { method: item.method, token, body: item.body });
      flushed += 1;
    } catch {
      if (item.retries < 5) {
        remaining.push({ ...item, retries: item.retries + 1 });
      }
    }
  }

  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(remaining)).catch(() => undefined);
  return { flushed, remaining: remaining.length };
}

const LAN_FALLBACK_BASE = 'http://192.168.0.99:4001';
const API_BASE = process.env.EXPO_PUBLIC_API_URL || LAN_FALLBACK_BASE;

export async function storeApi<T>(
  path: string,
  options: { method?: string; token?: string | null; body?: unknown } = {},
): Promise<T> {
  const bases = API_BASE === LAN_FALLBACK_BASE ? [API_BASE] : [API_BASE, LAN_FALLBACK_BASE];
  let lastErr: Error | null = null;

  for (const base of bases) {
    try {
      const res = await fetch(`${base}${path}`, {
        method: options.method ?? 'GET',
        headers: {
          'Content-Type': 'application/json',
          'bypass-tunnel-reminder': 'true',
          ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
        },
        ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      });
      const rawText = await res.text();
      let json: { success: boolean; data: T; error?: { message: string } };
      try {
        json = JSON.parse(rawText) as { success: boolean; data: T; error?: { message: string } };
      } catch {
        lastErr = new Error(`Tunnel returned non-JSON (${res.status}).`);
        continue;
      }
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || `HTTP ${res.status}`);
      }
      return json.data;
    } catch (e) {
      lastErr = e instanceof Error ? e : new Error('Network error');
      if (!lastErr.message.includes('non-JSON') && !lastErr.message.includes('Network')) {
        throw lastErr;
      }
    }
  }
  throw lastErr ?? new Error('Unable to reach ORBIT Store Floor API');
}

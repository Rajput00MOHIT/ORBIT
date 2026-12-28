const LAN_FALLBACK_BASE = 'http://192.168.0.99:4001';
const API_BASE = process.env.EXPO_PUBLIC_API_URL || LAN_FALLBACK_BASE;

export interface ApiResponse<T> {
  success: boolean;
  data: T;
  error?: { code: string; message: string };
}

type RefreshHandler = () => Promise<string | null>;

let refreshHandler: RefreshHandler | null = null;
let refreshInFlight: Promise<string | null> | null = null;

export function setAuthRefreshHandler(handler: RefreshHandler | null): void {
  refreshHandler = handler;
}

async function fetchWithTimeout(
  baseUrl: string,
  fullPath: string,
  options: {
    method?: string;
    token?: string | null;
    body?: unknown;
    headers?: Record<string, string>;
  },
  timeoutMs = 15000,
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}${fullPath}`, {
      method: options.method ?? 'GET',
      headers: {
        'Content-Type': 'application/json',
        'bypass-tunnel-reminder': 'true',
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
        ...(options.headers ?? {}),
      },
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      signal: controller.signal,
    });
    const rawText = await res.text();
    return { res, rawText };
  } finally {
    clearTimeout(timer);
  }
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    token?: string | null;
    body?: unknown;
    headers?: Record<string, string>;
    _retriedAfterRefresh?: boolean;
  } = {},
): Promise<T> {
  const fullPath = path.startsWith('/api/') ? path : `/api/v1${path}`;
  const bases = API_BASE === LAN_FALLBACK_BASE ? [API_BASE] : [API_BASE, LAN_FALLBACK_BASE];

  let lastErr: Error | null = null;
  for (const base of bases) {
    try {
      const { res, rawText } = await fetchWithTimeout(base, fullPath, options);
      let json: ApiResponse<T>;
      try {
        json = JSON.parse(rawText) as ApiResponse<T>;
      } catch {
        // Tunnel 502/503 HTML page — try LAN fallback if available
        lastErr = new Error(`Server returned non-JSON (${res.status}) from ${base}`);
        continue;
      }

      // Attempt one silent token refresh on 401 when caller passed an auth token
      if (
        res.status === 401 &&
        options.token &&
        !options._retriedAfterRefresh &&
        refreshHandler &&
        !fullPath.includes('/auth/')
      ) {
        if (!refreshInFlight) {
          refreshInFlight = refreshHandler().finally(() => {
            refreshInFlight = null;
          });
        }
        const newAccessToken = await refreshInFlight;
        if (newAccessToken) {
          return apiRequest<T>(path, {
            ...options,
            token: newAccessToken,
            _retriedAfterRefresh: true,
          });
        }
      }

      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || `Request failed (${res.status})`);
      }
      return json.data;
    } catch (e) {
      lastErr = e instanceof Error ? e : new Error('Network error');
      // Only fall back to LAN on network/non-JSON errors, not 4xx API validation errors
      if (
        lastErr.message &&
        !lastErr.message.includes('non-JSON') &&
        !lastErr.message.includes('Network') &&
        !lastErr.message.includes('Aborted')
      ) {
        throw lastErr;
      }
    }
  }

  throw lastErr ?? new Error('Unable to reach ORBIT API');
}

export { API_BASE };

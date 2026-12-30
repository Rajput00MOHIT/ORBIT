export const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_URL || 'https://orbit-api-0weg.onrender.com'
).replace(/\/$/, '');

export interface ApiEnvelope<T> {
  success: boolean;
  data: T;
  error?: { code?: string; message?: string };
}

export async function businessApi<T>(
  path: string,
  options: {
    method?: string;
    token?: string | null;
    body?: unknown;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    method: options.method ?? 'GET',
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });

  const text = await res.text();
  let parsed: ApiEnvelope<T> | null = null;
  try {
    parsed = text ? (JSON.parse(text) as ApiEnvelope<T>) : null;
  } catch {
    throw new Error(`Unexpected response from server (${res.status}).`);
  }

  if (!res.ok || !parsed?.success) {
    throw new Error(parsed?.error?.message || `Request failed (${res.status}).`);
  }

  return parsed.data;
}

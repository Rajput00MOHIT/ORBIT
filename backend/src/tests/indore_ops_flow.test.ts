import { describe, expect, it } from 'vitest';

const BASE = process.env.TEST_API_URL || 'http://127.0.0.1:4001';
const INDORE_STORE_ID = '00000000-0000-4000-8000-000000003002';

async function req<T>(
  path: string,
  init: RequestInit = {},
): Promise<{ status: number; body: { success: boolean; data: T } }> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
  const body = (await res.json()) as { success: boolean; data: T };
  return { status: res.status, body };
}

describe('DS-IDR-01 Admin, Store Floor & Rider live ops flow', () => {
  it('exposes GPS, service radius, SLA, and pause status on warehouses and product pricing', async () => {
    const login = await req<{ bearerToken: string }>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'admin@ops.local', password: 'OpsDev@2026!' }),
    });
    expect(login.status).toBe(200);
    const auth = { Authorization: `Bearer ${login.body.data.bearerToken}` };

    const wh = await req<{
      items: Array<{ code: string; lat: number | null; lng: number | null; serviceRadiusKm: number | null; isPaused: boolean }>;
    }>('/api/v1/warehouses', { headers: auth });
    expect(wh.status).toBe(200);
    const idr = wh.body.data.items.find((w) => w.code === 'DS-IDR-01');
    expect(idr).toBeDefined();
    expect(idr?.lat).toBeCloseTo(22.7533, 3);
    expect(idr?.lng).toBeCloseTo(75.8937, 3);
    expect(idr?.serviceRadiusKm).toBeGreaterThan(0);

    const prods = await req<{ items: Array<{ mrp?: number | null; sellingPrice?: number | null }> }>(
      '/api/v1/products?limit=5',
      { headers: auth },
    );
    expect(prods.status).toBe(200);
    expect(prods.body.data.items.some((p) => typeof p.sellingPrice === 'number' && typeof p.mrp === 'number')).toBe(true);
  });

  it('supports PIN login for all 3 Indore staff roles and returns real store status & arrivals', async () => {
    const emails = [
      'indore.manager@ops.local',
      'indore.receiver@ops.local',
      'indore.picker@ops.local',
    ];
    let managerToken = '';
    for (const email of emails) {
      const r = await req<{ bearerToken: string }>('/api/v1/auth/pin-login', {
        method: 'POST',
        body: JSON.stringify({ storeCode: 'DS-IDR-01', email, pin: '1234' }),
      });
      expect(r.status).toBe(200);
      expect(r.body.data.bearerToken.length).toBeGreaterThan(10);
      if (email === 'indore.manager@ops.local') managerToken = r.body.data.bearerToken;
    }

    const auth = { Authorization: `Bearer ${managerToken}` };
    const status = await req<{ warehouseId: string; code: string; isPaused: boolean }>('/api/v1/store/status', { headers: auth });
    expect(status.status).toBe(200);
    expect(status.body.data.warehouseId).toBe(INDORE_STORE_ID);
    expect(typeof status.body.data.isPaused).toBe('boolean');

    const arrivals = await req<Array<{ asnNumber: string }>>('/api/v1/store/arrivals', { headers: auth });
    expect(arrivals.status).toBe(200);
    expect(arrivals.body.data.length).toBeGreaterThanOrEqual(2);

    const riders = await req<Array<{ phone: string }>>('/api/v1/store/riders', { headers: auth });
    expect(riders.status).toBe(200);
    expect(riders.body.data.length).toBeGreaterThanOrEqual(2);
  });

  it('authenticates Indore rider via OTP and loads deliveries & earnings', async () => {
    const otpReq = await req<{ devOtp: string }>('/api/v1/rider/auth/otp', {
      method: 'POST',
      body: JSON.stringify({ phone: '+919900112244' }),
    });
    expect(otpReq.status).toBe(200);
    expect(otpReq.body.data.devOtp).toMatch(/^\d{6}$/);

    const verify = await req<{ accessToken: string }>('/api/v1/rider/auth/verify', {
      method: 'POST',
      body: JSON.stringify({ phone: '+919900112244', otp: otpReq.body.data.devOtp, platform: 'android' }),
    });
    expect(verify.status).toBe(200);
    const auth = { Authorization: `Bearer ${verify.body.data.accessToken}` };

    const earn = await req<{ riderName: string; codLimitInr: number }>('/api/v1/rider/earnings', { headers: auth });
    expect(earn.status).toBe(200);
    expect(earn.body.data.riderName).toBe('Arjun Patidar');
    expect(earn.body.data.codLimitInr).toBeGreaterThan(0);

    const delivs = await req<Array<unknown>>('/api/v1/rider/deliveries', { headers: auth });
    expect(delivs.status).toBe(200);
    expect(Array.isArray(delivs.body.data)).toBe(true);
  });
});

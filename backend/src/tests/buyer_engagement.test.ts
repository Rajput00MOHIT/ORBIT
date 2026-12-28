import { describe, expect, it } from 'vitest';

const BASE = process.env.TEST_API_URL || 'http://127.0.0.1:4001';
const INDORE_STORE_ID = '00000000-0000-4000-8000-000000003002';

async function req<T>(path: string, init: RequestInit = {}): Promise<{ status: number; body: { success: boolean; data: T } }> {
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

describe('Buyer App live API & engagement flow', () => {
  it('resolves DS-IDR-01 serviceability with real distance ETA', async () => {
    const r = await req<{ serviceable: boolean; store: { code: string; slaMinutes: number } }>(
      '/api/v1/buyer/serviceability?lat=22.7533&lng=75.8937',
    );
    expect(r.status).toBe(200);
    expect(r.body.data.serviceable).toBe(true);
    expect(r.body.data.store.code).toBe('DS-IDR-01');
    expect(r.body.data.store.slaMinutes).toBeGreaterThan(0);
  });

  it('lists live active coupons from PostgreSQL', async () => {
    const r = await req<Array<{ code: string }>>(`/api/v1/buyer/coupons?warehouseId=${INDORE_STORE_ID}`);
    expect(r.status).toBe(200);
    expect(r.body.data.length).toBeGreaterThan(0);
    expect(r.body.data.some((c) => c.code === 'INDORE50')).toBe(true);
  });

  it('persists wishlist, reviews, support tickets, notifications, and loyalty for an authenticated buyer', async () => {
    const phone = '+919876500123';
    const otpReq = await req<{ devOtp: string }>('/api/v1/buyer/auth/otp', {
      method: 'POST',
      body: JSON.stringify({ phone }),
    });
    expect(otpReq.status).toBe(200);
    expect(otpReq.body.data.devOtp).toMatch(/^\d{6}$/);

    const verify = await req<{ accessToken: string }>('/api/v1/buyer/auth/verify', {
      method: 'POST',
      body: JSON.stringify({ phone, otp: otpReq.body.data.devOtp }),
    });
    expect(verify.status).toBe(200);
    const authHeader = { Authorization: `Bearer ${verify.body.data.accessToken}` };

    const home = await req<{ bestsellers: Array<{ id: string }> }>(`/api/v1/buyer/home?warehouseId=${INDORE_STORE_ID}`);
    const productId = home.body.data.bestsellers[0]!.id;

    // Wishlist toggle (works cleanly whether previously wishlisted or not)
    const wishOn = await req<{ wishlisted: boolean; items: Array<{ id: string }> }>('/api/v1/buyer/wishlist/toggle', {
      method: 'POST',
      headers: authHeader,
      body: JSON.stringify({ productId }),
    });
    expect(wishOn.status).toBe(200);
    expect(typeof wishOn.body.data.wishlisted).toBe('boolean');
    expect(wishOn.body.data.items.some((i) => i.id === productId)).toBe(wishOn.body.data.wishlisted);

    // Product review
    const rev = await req<Array<{ rating: number; comment: string }>>(`/api/v1/buyer/products/${productId}/reviews`, {
      method: 'POST',
      headers: authHeader,
      body: JSON.stringify({ rating: 5, comment: 'Fresh and fast delivery!' }),
    });
    expect(rev.status).toBe(200);
    expect(rev.body.data.some((x) => x.comment === 'Fresh and fast delivery!')).toBe(true);

    // Support ticket
    const tkt = await req<Array<{ id: string; subject: string }>>('/api/v1/buyer/support/tickets', {
      method: 'POST',
      headers: authHeader,
      body: JSON.stringify({
        category: 'Orders',
        subject: 'Automated test ticket',
        description: 'Verifying PostgreSQL support ticket persistence.',
      }),
    });
    expect(tkt.status).toBe(200);
    expect(tkt.body.data.some((x) => x.subject === 'Automated test ticket')).toBe(true);

    // Notifications & Loyalty
    const notifs = await req<Array<unknown>>('/api/v1/buyer/notifications', { headers: authHeader });
    expect(notifs.status).toBe(200);
    const loyalty = await req<{ points: number }>('/api/v1/buyer/loyalty', { headers: authHeader });
    expect(loyalty.status).toBe(200);
    expect(typeof loyalty.body.data.points).toBe('number');
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../config/env.js';
import type { DbPool } from '../db/connection.js';
import { OtpAuthService } from '../modules/auth/otp.service.js';

function createMockPool() {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  const pool = {
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      queries.push({ sql, params });
      if (sql.includes('SELECT created_at')) {
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 1 };
    }),
  } as unknown as DbPool;
  return { pool, queries };
}

describe('OtpAuthService Twilio SMS mode', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends OTP via Twilio Messages API with Basic auth and never exposes devOtp', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ sid: 'SM123' }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);

    const config = loadConfig({
      NODE_ENV: 'production',
      JWT_SECRET: 'test-jwt-secret-123456',
      INTEGRATION_SECRET_KEY: 'a'.repeat(64),
      OTP_PROVIDER: 'sms',
      TWILIO_ACCOUNT_SID: 'ACtestaccountsid000000000000000000',
      TWILIO_AUTH_TOKEN: 'test-auth-token-secret',
      TWILIO_FROM_NUMBER: '+15005550006',
    });

    const { pool, queries } = createMockPool();
    const service = new OtpAuthService(pool, config);
    const result = await service.requestOtp('9876500099', 'buyer');

    expect(result).toEqual({
      sent: true,
      expiresInSeconds: 300,
      resendAfterSeconds: 60,
    });
    expect(result.devOtp).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      'https://api.twilio.com/2010-04-01/Accounts/ACtestaccountsid000000000000000000/Messages.json',
    );
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(
      `Basic ${Buffer.from('ACtestaccountsid000000000000000000:test-auth-token-secret').toString('base64')}`,
    );
    expect(headers['Content-Type']).toBe('application/x-www-form-urlencoded');

    const body = new URLSearchParams(String(init.body));
    expect(body.get('To')).toBe('+919876500099');
    expect(body.get('From')).toBe('+15005550006');
    expect(body.get('Body')).toMatch(/^Your ORBIT verification code is \d{6}\. Valid for 5 minutes\.$/);

    expect(queries.some((q) => q.sql.includes('DELETE FROM otp_challenges'))).toBe(false);
  });

  it('throws 503 and deletes challenge when Twilio env vars are missing in sms mode', async () => {
    const config = loadConfig({
      NODE_ENV: 'production',
      JWT_SECRET: 'test-jwt-secret-123456',
      INTEGRATION_SECRET_KEY: 'a'.repeat(64),
      OTP_PROVIDER: 'sms',
    });

    const { pool, queries } = createMockPool();
    const service = new OtpAuthService(pool, config);

    await expect(service.requestOtp('+919876500099', 'buyer')).rejects.toMatchObject({
      statusCode: 503,
      code: 'SERVICE_UNAVAILABLE',
    });
    expect(queries.some((q) => q.sql.includes('DELETE FROM otp_challenges'))).toBe(true);
  });

  it('throws 502 with provider code without leaking secrets when Twilio rejects delivery', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ code: 21608, message: 'Unverified number' }), { status: 400 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const config = loadConfig({
      NODE_ENV: 'production',
      JWT_SECRET: 'test-jwt-secret-123456',
      INTEGRATION_SECRET_KEY: 'a'.repeat(64),
      OTP_PROVIDER: 'sms',
      TWILIO_ACCOUNT_SID: 'ACtestaccountsid000000000000000000',
      TWILIO_AUTH_TOKEN: 'super-secret-token',
      TWILIO_FROM_NUMBER: '+15005550006',
    });

    const { pool, queries } = createMockPool();
    const service = new OtpAuthService(pool, config);

    await expect(service.requestOtp('+919876500099', 'buyer')).rejects.toMatchObject({
      statusCode: 502,
      message: expect.stringContaining('code 21608'),
    });
    expect(queries.some((q) => q.sql.includes('DELETE FROM otp_challenges'))).toBe(true);
  });
});

import { createCipheriv, createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import type { OtpTokenData } from '@ops/contracts';
import type { AppConfig } from '../../config/env.js';
import type { DbPool } from '../../db/connection.js';
import { AppError } from '../../utils/errors.js';
import { signJwtAccessToken } from './jwt.js';

const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_RATE_WINDOW_MS = 10 * 60 * 1000;
const OTP_RATE_MAX_PER_WINDOW = 5;
const OTP_RESEND_COOLDOWN_SECONDS = 60;
const ACCESS_TTL_SECONDS = 15 * 60;
const REFRESH_TTL_DAYS = 30;

export class OtpRateLimitError extends AppError {
  public readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number, message: string) {
    super({ statusCode: 429, code: 'RATE_LIMITED', message });
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function normalizePhone(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, '');
  return digits.startsWith('+') ? digits : `+91${digits}`;
}

function hashPhone(phone: string): string {
  return createHash('sha256').update(phone).digest('hex');
}

function maskPhone(phone: string): string {
  if (phone.length <= 4) return '****';
  return `${phone.slice(0, 3)}****${phone.slice(-4)}`;
}

function encryptPhone(phone: string, secret?: string): string {
  const key = createHash('sha256')
    .update(secret?.trim() || 'wkqc-dev-phone-enc-key')
    .digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(phone, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

function hashSecret(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

async function sendTwilioSms(params: {
  accountSid?: string | undefined;
  authToken?: string | undefined;
  fromNumber?: string | undefined;
  toNumber: string;
  code: string;
}): Promise<void> {
  const accountSid = params.accountSid?.trim();
  const authToken = params.authToken?.trim();
  const fromNumber = params.fromNumber?.trim();

  if (!accountSid || !authToken || !fromNumber) {
    throw new AppError({
      statusCode: 503,
      code: 'SERVICE_UNAVAILABLE',
      message: 'SMS OTP provider is not configured.',
    });
  }

  const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`;
  const basicAuth = Buffer.from(`${accountSid}:${authToken}`).toString('base64');
  const body = new URLSearchParams({
    To: params.toNumber,
    From: fromNumber,
    Body: `Your ORBIT verification code is ${params.code}. Valid for 5 minutes.`,
  });

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });
  } catch {
    throw new AppError({
      statusCode: 502,
      code: 'INTERNAL_ERROR',
      message: 'Failed to reach SMS provider. Please try again.',
    });
  }

  if (!response.ok) {
    let providerCode: number | undefined;
    try {
      const errJson = (await response.json()) as { code?: unknown };
      if (typeof errJson.code === 'number') providerCode = errJson.code;
    } catch {
      // ignore non-JSON error body
    }
    const suffix = providerCode !== undefined ? ` (code ${providerCode})` : '';
    throw new AppError({
      statusCode: 502,
      code: 'INTERNAL_ERROR',
      message: `SMS delivery failed${suffix}. Please verify the phone number and try again.`,
    });
  }
}

export class OtpAuthService {
  constructor(
    private readonly pool: DbPool | null,
    private readonly config: AppConfig,
  ) {}

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database is not configured.',
      });
    }
    return this.pool;
  }

  public async requestOtp(
    rawPhone: string,
    role: 'buyer' | 'rider',
  ): Promise<{ sent: true; expiresInSeconds: number; resendAfterSeconds: number; devOtp?: string }> {
    const pool = this.requirePool();
    const phone = normalizePhone(rawPhone);
    const phoneHash = hashPhone(phone);
    const windowStart = new Date(Date.now() - OTP_RATE_WINDOW_MS).toISOString();

    const recentRes = await pool.query<{ created_at: Date | string }>(
      `SELECT created_at
       FROM otp_challenges
       WHERE phone_hash = $1 AND role = $2 AND created_at >= $3::timestamptz
       ORDER BY created_at ASC`,
      [phoneHash, role, windowStart],
    );

    if (recentRes.rows.length >= OTP_RATE_MAX_PER_WINDOW) {
      const oldestMs = new Date(recentRes.rows[0]!.created_at).getTime();
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldestMs + OTP_RATE_WINDOW_MS - Date.now()) / 1000),
      );
      throw new OtpRateLimitError(
        retryAfterSeconds,
        `Too many OTP requests. Please retry after ${retryAfterSeconds} seconds.`,
      );
    }

    const code = String(randomInt(100000, 1000000));
    const expiresAt = new Date(Date.now() + OTP_TTL_MS).toISOString();
    const challengeId = randomUUID();

    await pool.query(
      `INSERT INTO otp_challenges (id, phone_hash, phone_masked, role, code_hash, expires_at, max_attempts)
       VALUES ($1, $2, $3, $4, $5, $6::timestamptz, 5)`,
      [challengeId, phoneHash, maskPhone(phone), role, hashSecret(code), expiresAt],
    );

    if (this.config.OTP_PROVIDER === 'sms') {
      try {
        await sendTwilioSms({
          accountSid: this.config.TWILIO_ACCOUNT_SID,
          authToken: this.config.TWILIO_AUTH_TOKEN,
          fromNumber: this.config.TWILIO_FROM_NUMBER,
          toNumber: phone,
          code,
        });
      } catch (err) {
        await pool.query(`DELETE FROM otp_challenges WHERE id = $1`, [challengeId]);
        throw err;
      }
    }

    const exposeDevOtp =
      this.config.OTP_PROVIDER === 'dev' &&
      (this.config.NODE_ENV !== 'production' || process.env.ALLOW_DEV_OTP_IN_PROD === 'true');

    return {
      sent: true,
      expiresInSeconds: OTP_TTL_MS / 1000,
      resendAfterSeconds: OTP_RESEND_COOLDOWN_SECONDS,
      ...(exposeDevOtp ? { devOtp: code } : {}),
    };
  }

  public async verifyOtp(input: {
    phone: string;
    otp: string;
    role: 'buyer' | 'rider';
    deviceLabel?: string | undefined;
    platform: 'android' | 'ios' | 'web' | 'handheld';
    pushToken?: string | undefined;
  }): Promise<OtpTokenData> {
    const pool = this.requirePool();
    const phone = normalizePhone(input.phone);
    const phoneHash = hashPhone(phone);

    const res = await pool.query<{
      id: string;
      code_hash: string;
      expires_at: Date | string;
      attempts: number;
      max_attempts: number;
      verified_at: Date | string | null;
    }>(
      `SELECT id, code_hash, expires_at, attempts, max_attempts, verified_at
       FROM otp_challenges
       WHERE phone_hash = $1 AND role = $2
       ORDER BY created_at DESC
       LIMIT 1`,
      [phoneHash, input.role],
    );

    const challenge = res.rows[0];
    if (!challenge || challenge.verified_at || new Date(challenge.expires_at).getTime() < Date.now()) {
      throw new AppError({
        statusCode: 401,
        code: 'AUTHENTICATION_REQUIRED',
        message: 'OTP is missing or expired. Request a new code.',
      });
    }

    if (challenge.attempts >= challenge.max_attempts) {
      throw new AppError({
        statusCode: 429,
        code: 'RATE_LIMITED',
        message: 'Maximum OTP verification attempts exceeded.',
      });
    }

    const expectedBuf = Buffer.from(challenge.code_hash, 'utf8');
    const actualBuf = Buffer.from(hashSecret(input.otp), 'utf8');
    const matches = expectedBuf.length === actualBuf.length && timingSafeEqual(expectedBuf, actualBuf);

    if (!matches) {
      await pool.query(`UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = $1`, [
        challenge.id,
      ]);
      throw new AppError({
        statusCode: 401,
        code: 'AUTHENTICATION_REQUIRED',
        message: 'Invalid OTP code.',
      });
    }

    await pool.query(`UPDATE otp_challenges SET verified_at = NOW() WHERE id = $1`, [challenge.id]);

    let subjectId: string;
    if (input.role === 'buyer') {
      const existingBuyer = await pool.query<{ id: string; status: string }>(
        `SELECT id, status FROM buyers WHERE phone_hash = $1`,
        [phoneHash],
      );
      const buyer = existingBuyer.rows[0];
      if (buyer) {
        if (buyer.status === 'blocked' || buyer.status === 'deleted') {
          throw new AppError({
            statusCode: 403,
            code: 'PERMISSION_DENIED',
            message: 'This buyer account has been blocked or deleted.',
          });
        }
        subjectId = buyer.id;
      } else {
        subjectId = randomUUID();
        await pool.query(
          `INSERT INTO buyers (id, phone_hash, phone_masked, phone_enc, status)
           VALUES ($1, $2, $3, $4, 'active')`,
          [subjectId, phoneHash, maskPhone(phone), encryptPhone(phone, this.config.JWT_SECRET)],
        );
      }
    } else {
      const riderRes = await pool.query<{ id: string; is_active: boolean }>(
        `SELECT id, is_active
         FROM riders
         WHERE RIGHT(REGEXP_REPLACE(phone, '\\D', '', 'g'), 10) = RIGHT(REGEXP_REPLACE($1, '\\D', '', 'g'), 10)
         ORDER BY created_at DESC
         LIMIT 1`,
        [phone],
      );
      const rider = riderRes.rows[0];
      if (!rider || !rider.is_active) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'No active rider account registered for this phone number.',
        });
      }
      subjectId = rider.id;
    }

    const deviceId = randomUUID();
    await pool.query(
      `INSERT INTO devices (id, subject_id, role, push_token, platform, device_label)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        deviceId,
        subjectId,
        input.role,
        input.pushToken ?? null,
        input.platform,
        input.deviceLabel ?? null,
      ],
    );

    const rawRefresh = randomBytes(32).toString('base64url');
    const refreshExpiresAt = new Date(
      Date.now() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000,
    ).toISOString();

    await pool.query(
      `INSERT INTO refresh_tokens (id, subject_id, role, token_hash, device_id, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6::timestamptz)`,
      [randomUUID(), subjectId, input.role, hashSecret(rawRefresh), deviceId, refreshExpiresAt],
    );

    const accessToken = signJwtAccessToken(
      { sub: subjectId, role: input.role, ttlSeconds: ACCESS_TTL_SECONDS },
      this.config.JWT_SECRET,
    );

    return {
      accessToken,
      refreshToken: rawRefresh,
      tokenType: 'Bearer',
      expiresInSeconds: ACCESS_TTL_SECONDS,
      subjectId,
      role: input.role,
    };
  }

  public async refreshTokens(rawRefreshToken: string): Promise<OtpTokenData> {
    const pool = this.requirePool();
    const tokenHash = hashSecret(rawRefreshToken);

    const existing = await pool.query<{
      id: string;
      subject_id: string;
      role: 'buyer' | 'rider';
      device_id: string | null;
      expires_at: Date | string;
      revoked_at: Date | string | null;
    }>(
      `SELECT id, subject_id, role, device_id, expires_at, revoked_at
       FROM refresh_tokens
       WHERE token_hash = $1`,
      [tokenHash],
    );

    const row = existing.rows[0];
    if (!row || row.revoked_at || new Date(row.expires_at).getTime() < Date.now()) {
      throw new AppError({
        statusCode: 401,
        code: 'AUTHENTICATION_REQUIRED',
        message: 'Refresh token is invalid or expired.',
      });
    }

    if (row.role === 'buyer') {
      const buyerRes = await pool.query<{ status: string }>(
        `SELECT status FROM buyers WHERE id = $1`,
        [row.subject_id],
      );
      if (buyerRes.rows[0]?.status === 'blocked' || buyerRes.rows[0]?.status === 'deleted') {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'Buyer account is blocked.',
        });
      }
    }

    await pool.query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1`, [row.id]);

    const nextRefresh = randomBytes(32).toString('base64url');
    const nextExpiresAt = new Date(
      Date.now() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000,
    ).toISOString();

    await pool.query(
      `INSERT INTO refresh_tokens (id, subject_id, role, token_hash, device_id, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6::timestamptz)`,
      [randomUUID(), row.subject_id, row.role, hashSecret(nextRefresh), row.device_id, nextExpiresAt],
    );

    const accessToken = signJwtAccessToken(
      { sub: row.subject_id, role: row.role, ttlSeconds: ACCESS_TTL_SECONDS },
      this.config.JWT_SECRET,
    );

    return {
      accessToken,
      refreshToken: nextRefresh,
      tokenType: 'Bearer',
      expiresInSeconds: ACCESS_TTL_SECONDS,
      subjectId: row.subject_id,
      role: row.role,
    };
  }
}

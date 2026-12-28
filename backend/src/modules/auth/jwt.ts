import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Role } from '@ops/contracts';

const DEFAULT_DEV_JWT_SECRET = 'wkqc-dev-only-jwt-secret-change-in-production-2026';

export interface JwtAccessClaims {
  sub: string;
  role: Extract<Role, 'buyer' | 'rider'>;
  principalType: 'buyer' | 'rider';
  iat: number;
  exp: number;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

export function getJwtSecret(configuredSecret?: string): string {
  return configuredSecret?.trim() || process.env.JWT_SECRET?.trim() || DEFAULT_DEV_JWT_SECRET;
}

export function signJwtAccessToken(
  payload: { sub: string; role: 'buyer' | 'rider'; ttlSeconds?: number },
  secret?: string,
): string {
  const now = Math.floor(Date.now() / 1000);
  const ttl = payload.ttlSeconds ?? 15 * 60;
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const claims: JwtAccessClaims = {
    sub: payload.sub,
    role: payload.role,
    principalType: payload.role,
    iat: now,
    exp: now + ttl,
  };
  const body = base64UrlEncode(JSON.stringify(claims));
  const sig = createHmac('sha256', getJwtSecret(secret))
    .update(`${header}.${body}`)
    .digest('base64url');
  return `${header}.${body}.${sig}`;
}

export function verifyJwtAccessToken(token: string, secret?: string): JwtAccessClaims | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts as [string, string, string];
  const expectedSig = createHmac('sha256', getJwtSecret(secret))
    .update(`${header}.${body}`)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(base64UrlDecode(body)) as Partial<JwtAccessClaims>;
    if (
      typeof parsed.sub !== 'string' ||
      (parsed.role !== 'buyer' && parsed.role !== 'rider') ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (parsed.exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed as JwtAccessClaims;
  } catch {
    return null;
  }
}

import { z } from 'zod';

function isValidIntegrationMasterKey(rawKey: string): boolean {
  const trimmed = rawKey.trim();
  const buf = /^[0-9a-fA-F]{64}$/.test(trimmed)
    ? Buffer.from(trimmed, 'hex')
    : Buffer.from(trimmed, 'base64');
  return buf.length === 32;
}

function parseBooleanFlag(val: unknown, fallback = false): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const normalized = val.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1' || normalized === 'yes') return true;
    if (normalized === 'false' || normalized === '0' || normalized === 'no' || normalized === '') return false;
  }
  return fallback;
}

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    API_HOST: z.string().default('0.0.0.0'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    CORS_ORIGIN: z.string().default('http://localhost:5173'),
    DATABASE_URL: z.string().optional(),
    READ_DATABASE_URL: z.string().optional(),
    CATALOG_DATABASE_URL: z.string().optional(),
    AUTH_DATABASE_URL: z.string().optional(),
    REDIS_URL: z.string().optional(),
    UPSTASH_REDIS_REST_URL: z.string().optional(),
    UPSTASH_REDIS_REST_TOKEN: z.string().optional(),
    MONGODB_URI: z.string().optional(),
    MONGODB_DB: z.string().optional(),
    SEARCH_ENGINE_URL: z.string().optional(),
    SEARCH_ENGINE_API_KEY: z.string().optional(),
    SEARCH_INDEX_PRODUCTS: z.string().optional(),
    KAFKA_BROKERS: z.string().optional(),
    KAFKA_REST_PROXY_URL: z.string().optional(),
    CLICKHOUSE_URL: z.string().optional(),
    CLICKHOUSE_USER: z.string().optional(),
    CLICKHOUSE_PASSWORD: z.string().optional(),
    CLICKHOUSE_DATABASE: z.string().optional(),
    OBJECT_STORAGE_ENDPOINT: z.string().optional(),
    OBJECT_STORAGE_BUCKET: z.string().optional(),
    INTEGRATION_SECRET_KEY: z.string().optional(),
    OUTBOUND_DELIVERY_TIMEOUT_MS: z.coerce.number().int().min(500).max(60000).default(10000),
    FEATURE_3PL_MODULES: z.preprocess((v) => parseBooleanFlag(v, false), z.boolean()).default(false),
    JWT_SECRET: z.string().min(16).optional(),
    OTP_PROVIDER: z.enum(['dev', 'sms']).default('dev'),
    SMS_API_KEY: z.string().optional(),
    TWILIO_ACCOUNT_SID: z.string().optional(),
    TWILIO_AUTH_TOKEN: z.string().optional(),
    TWILIO_FROM_NUMBER: z.string().optional(),
    WHATSAPP_API_KEY: z.string().optional(),
    PAYMENT_GATEWAY_KEY_ID: z.string().optional(),
    PAYMENT_GATEWAY_KEY_SECRET: z.string().optional(),
    PAYMENT_WEBHOOK_SECRET: z.string().optional(),
    MAPS_API_KEY: z.string().optional(),
    FCM_SERVER_KEY: z.string().optional(),
  })
  .superRefine((val, ctx) => {
    const raw = val.INTEGRATION_SECRET_KEY?.trim();
    if (val.NODE_ENV === 'production' && (!raw || raw.length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['INTEGRATION_SECRET_KEY'],
        message: 'INTEGRATION_SECRET_KEY is required in production.',
      });
      return;
    }
    if (raw && raw.length > 0 && !isValidIntegrationMasterKey(raw)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['INTEGRATION_SECRET_KEY'],
        message: 'INTEGRATION_SECRET_KEY must be 64 hex chars or base64 decoding to 32 bytes.',
      });
    }
    if (val.NODE_ENV === 'production' && !val.JWT_SECRET?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_SECRET'],
        message: 'JWT_SECRET is required in production.',
      });
    }
  });

export type AppConfig = z.infer<typeof EnvSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return EnvSchema.parse(env);
}

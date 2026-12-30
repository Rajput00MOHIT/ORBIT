import type { AppConfig } from '../config/env.js';
import { createPool, type DbPool } from './connection.js';
import { Pool } from 'pg';

export interface CacheStats {
  backend: 'memory' | 'redis_configured';
  keys: number;
  hits: number;
  misses: number;
}

export class ReadCache {
  private readonly store = new Map<string, { value: unknown; expiresAt: number }>();
  private hits = 0;
  private misses = 0;

  constructor(private readonly redisUrl?: string) {}

  public get<T>(key: string): T | null {
    const entry = this.store.get(key);
    if (!entry) {
      this.misses++;
      return null;
    }
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      this.misses++;
      return null;
    }
    this.hits++;
    return entry.value as T;
  }

  public set<T>(key: string, value: T, ttlMs: number): void {
    // Simple bounded LRU-style eviction to keep memory safe on free tiers
    if (this.store.size >= 500) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey) this.store.delete(oldestKey);
    }
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  public delByPrefix(prefix: string): void {
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
      }
    }
  }

  public clear(): void {
    this.store.clear();
  }

  public stats(): CacheStats {
    return {
      backend: this.redisUrl ? 'redis_configured' : 'memory',
      keys: this.store.size,
      hits: this.hits,
      misses: this.misses,
    };
  }
}

export interface DbRouter {
  /** Primary ACID PostgreSQL pool: orders, payments, checkout, reservations, refunds */
  tx: DbPool | null;
  /** Read-heavy catalog/discovery pool (falls back to primary when CATALOG_DATABASE_URL/READ_DATABASE_URL unset) */
  catalog: DbPool | null;
  /** Auth/identity/session/OTP pool (falls back to primary when AUTH_DATABASE_URL unset) */
  auth: DbPool | null;
  /** Fast TTL cache for read-heavy endpoints (categories, serviceability, home, fee settings) */
  cache: ReadCache;
  /** Whether each role uses a dedicated database connection string */
  topology: {
    catalogDedicated: boolean;
    authDedicated: boolean;
    redisConfigured: boolean;
  };
  close(): Promise<void>;
}

function createNamedPool(connectionString: string, maxConnections: number): DbPool {
  const requiresSsl =
    connectionString.includes('render.com') ||
    connectionString.includes('sslmode=require') ||
    process.env.DB_SSL === 'true';

  return new Pool({
    connectionString,
    max: maxConnections,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ...(requiresSsl ? { ssl: { rejectUnauthorized: false } } : {}),
  });
}

export function createDbRouter(config: AppConfig, overridePrimaryPool?: DbPool | null): DbRouter {
  const tx = overridePrimaryPool !== undefined ? overridePrimaryPool : createPool(config);

  const catalogUrl = config.CATALOG_DATABASE_URL?.trim() || config.READ_DATABASE_URL?.trim();
  const authUrl = config.AUTH_DATABASE_URL?.trim();

  const useDedicatedCatalog =
    overridePrimaryPool === undefined && Boolean(catalogUrl && catalogUrl !== config.DATABASE_URL);
  const useDedicatedAuth =
    overridePrimaryPool === undefined && Boolean(authUrl && authUrl !== config.DATABASE_URL);

  const catalog = useDedicatedCatalog && catalogUrl ? createNamedPool(catalogUrl, 12) : tx;
  const auth = useDedicatedAuth && authUrl ? createNamedPool(authUrl, 8) : tx;
  const cache = new ReadCache(config.REDIS_URL?.trim());

  const close = async () => {
    const distinct = new Set<DbPool>();
    if (tx) distinct.add(tx);
    if (catalog) distinct.add(catalog);
    if (auth) distinct.add(auth);
    await Promise.all(Array.from(distinct).map((p) => p.end()));
  };

  return {
    tx,
    catalog,
    auth,
    cache,
    topology: {
      catalogDedicated: useDedicatedCatalog,
      authDedicated: useDedicatedAuth,
      redisConfigured: Boolean(config.REDIS_URL?.trim()),
    },
    close,
  };
}

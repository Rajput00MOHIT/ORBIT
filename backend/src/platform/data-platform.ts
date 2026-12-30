import type { AppConfig } from '../config/env.js';

export type DomainEventType =
  | 'OrderCreated'
  | 'StockReserved'
  | 'PickingStarted'
  | 'PickingCompleted'
  | 'ShipmentAssigned'
  | 'OrderDelivered'
  | 'OrderCancelled';

export interface DomainEventPayload {
  type: DomainEventType;
  aggregateId: string;
  warehouseId?: string;
  timestamp: string;
  data: Record<string, unknown>;
}

export interface TierStatus {
  tier: number;
  name: string;
  role: string;
  mode: 'dedicated' | 'fallback';
  provider: string;
}

/** Tier 2: Redis REST adapter (Upstash-compatible) with automatic in-memory fallback */
export class RedisRestClient {
  private readonly url: string | undefined;
  private readonly token: string | undefined;

  constructor(url?: string, token?: string) {
    this.url = url?.replace(/\/$/, '');
    this.token = token;
  }

  public get isConfigured(): boolean {
    return Boolean(this.url && this.token);
  }

  public async get(key: string): Promise<string | null> {
    if (!this.isConfigured) return null;
    try {
      const res = await fetch(`${this.url}/get/${encodeURIComponent(key)}`, {
        headers: { Authorization: `Bearer ${this.token}` },
      });
      if (!res.ok) return null;
      const body = (await res.json()) as { result?: string | null };
      return body.result ?? null;
    } catch {
      return null;
    }
  }

  public async setEx(key: string, ttlSeconds: number, value: string): Promise<boolean> {
    if (!this.isConfigured) return false;
    try {
      const res = await fetch(
        `${this.url}/setex/${encodeURIComponent(key)}/${Math.max(1, Math.floor(ttlSeconds))}`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${this.token}` },
          body: value,
        },
      );
      return res.ok;
    } catch {
      return false;
    }
  }
}

/** Tier 4: OpenSearch / Elasticsearch REST client for typo-tolerant product search */
export class SearchEngineAdapter {
  private readonly baseUrl: string | undefined;
  private readonly apiKey: string | undefined;
  private readonly indexName: string;

  constructor(baseUrl?: string, apiKey?: string, indexName = 'orbit_products') {
    this.baseUrl = baseUrl?.replace(/\/$/, '');
    this.apiKey = apiKey;
    this.indexName = indexName;
  }

  public get isConfigured(): boolean {
    return Boolean(this.baseUrl);
  }

  public async searchProducts(
    query: string,
    warehouseId: string,
    limit = 20,
  ): Promise<string[] | null> {
    if (!this.isConfigured) return null;
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (this.apiKey) headers.Authorization = `ApiKey ${this.apiKey}`;
      const res = await fetch(`${this.baseUrl}/${this.indexName}/_search`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          size: limit,
          _source: false,
          query: {
            bool: {
              must: [
                {
                  multi_match: {
                    query,
                    fields: ['name^3', 'brand^2', 'categoryName', 'skuCode'],
                    fuzziness: 'AUTO',
                  },
                },
              ],
              filter: [{ term: { warehouseIds: warehouseId } }],
            },
          },
        }),
      });
      if (!res.ok) return null;
      const body = (await res.json()) as { hits?: { hits?: Array<{ _id: string }> } };
      return body.hits?.hits?.map((h) => h._id) ?? [];
    } catch {
      return null;
    }
  }
}

/** Tier 5: Apache Kafka event streaming adapter (REST Proxy or non-blocking in-process ring buffer) */
export class EventStreamAdapter {
  private readonly restProxyUrl: string | undefined;
  private readonly brokersConfigured: boolean;
  private readonly recentEvents: DomainEventPayload[] = [];

  constructor(restProxyUrl?: string, brokers?: string) {
    this.restProxyUrl = restProxyUrl?.replace(/\/$/, '');
    this.brokersConfigured = Boolean(brokers?.trim());
  }

  public get isConfigured(): boolean {
    return Boolean(this.restProxyUrl || this.brokersConfigured);
  }

  public getRecentEvents(): DomainEventPayload[] {
    return [...this.recentEvents];
  }

  public publish(event: DomainEventPayload): void {
    if (this.recentEvents.length >= 200) {
      this.recentEvents.shift();
    }
    this.recentEvents.push(event);

    if (!this.restProxyUrl) return;
    const topic = `orbit.${event.type}`;
    // Fire-and-forget HTTP publish so event streaming never adds latency to checkout
    void fetch(`${this.restProxyUrl}/topics/${encodeURIComponent(topic)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/vnd.kafka.json.v2+json' },
      body: JSON.stringify({ records: [{ key: event.aggregateId, value: event }] }),
    }).catch(() => {
      // Never throw inside async event dispatch
    });
  }
}

/** Tier 7: ClickHouse HTTP OLAP adapter for analytical events & store dashboards */
export class ClickHouseAdapter {
  private readonly baseUrl: string | undefined;
  private readonly user: string;
  private readonly password: string;
  private readonly database: string;

  constructor(cfg: { url?: string; user?: string; password?: string; database?: string }) {
    this.baseUrl = cfg.url?.replace(/\/$/, '');
    this.user = cfg.user ?? 'default';
    this.password = cfg.password ?? '';
    this.database = cfg.database ?? 'orbit_analytics';
  }

  public get isConfigured(): boolean {
    return Boolean(this.baseUrl);
  }

  public recordEvent(event: DomainEventPayload): void {
    if (!this.isConfigured) return;
    const row = JSON.stringify({
      event_type: event.type,
      aggregate_id: event.aggregateId,
      warehouse_id: event.warehouseId ?? '',
      event_time: event.timestamp,
      payload_json: JSON.stringify(event.data),
    });
    const url = `${this.baseUrl}/?database=${encodeURIComponent(this.database)}&query=${encodeURIComponent('INSERT INTO order_analytics_events FORMAT JSONEachRow')}`;
    const auth = Buffer.from(`${this.user}:${this.password}`).toString('base64');
    void fetch(url, {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
      body: row,
    }).catch(() => {
      // Non-blocking OLAP ingestion
    });
  }
}

export interface DataPlatformHub {
  redis: RedisRestClient;
  search: SearchEngineAdapter;
  events: EventStreamAdapter;
  analytics: ClickHouseAdapter;
  emitEvent(event: DomainEventPayload): void;
  getSummary(): TierStatus[];
}

export function createDataPlatformHub(config: AppConfig): DataPlatformHub {
  const redis = new RedisRestClient(config.UPSTASH_REDIS_REST_URL, config.UPSTASH_REDIS_REST_TOKEN);
  const search = new SearchEngineAdapter(
    config.SEARCH_ENGINE_URL,
    config.SEARCH_ENGINE_API_KEY,
    config.SEARCH_INDEX_PRODUCTS ?? 'orbit_products',
  );
  const events = new EventStreamAdapter(config.KAFKA_REST_PROXY_URL, config.KAFKA_BROKERS);
  const analytics = new ClickHouseAdapter({
    ...(config.CLICKHOUSE_URL ? { url: config.CLICKHOUSE_URL } : {}),
    ...(config.CLICKHOUSE_USER ? { user: config.CLICKHOUSE_USER } : {}),
    ...(config.CLICKHOUSE_PASSWORD ? { password: config.CLICKHOUSE_PASSWORD } : {}),
    ...(config.CLICKHOUSE_DATABASE ? { database: config.CLICKHOUSE_DATABASE } : {}),
  });

  const emitEvent = (event: DomainEventPayload) => {
    events.publish(event);
    analytics.recordEvent(event);
  };

  const getSummary = (): TierStatus[] => [
    {
      tier: 1,
      name: 'PostgreSQL',
      role: 'Primary ACID transactions (orders, payments, inventory, staff)',
      mode: config.DATABASE_URL ? 'dedicated' : 'fallback',
      provider: config.DATABASE_URL ? 'postgres_primary' : 'unconfigured',
    },
    {
      tier: 2,
      name: 'Redis',
      role: 'Hot caching, rate limits, sessions, short-lived locks',
      mode: redis.isConfigured || Boolean(config.REDIS_URL) ? 'dedicated' : 'fallback',
      provider: redis.isConfigured
        ? 'upstash_redis_rest'
        : config.REDIS_URL
          ? 'redis_url_configured'
          : 'in_process_ttl_cache',
    },
    {
      tier: 3,
      name: 'MongoDB',
      role: 'Flexible product catalog attributes & specs',
      mode: config.MONGODB_URI ? 'dedicated' : 'fallback',
      provider: config.MONGODB_URI ? 'mongodb_uri_configured' : 'postgres_jsonb',
    },
    {
      tier: 4,
      name: 'OpenSearch / Elasticsearch',
      role: 'Typo-tolerant product search, autocomplete & facets',
      mode: search.isConfigured ? 'dedicated' : 'fallback',
      provider: search.isConfigured ? 'opensearch_rest' : 'postgres_sql_search',
    },
    {
      tier: 5,
      name: 'Apache Kafka',
      role: 'Event streaming (OrderCreated, PickingStarted, ShipmentAssigned)',
      mode: events.isConfigured ? 'dedicated' : 'fallback',
      provider: config.KAFKA_REST_PROXY_URL
        ? 'kafka_rest_proxy'
        : config.KAFKA_BROKERS
          ? 'kafka_brokers_configured'
          : 'in_process_event_buffer',
    },
    {
      tier: 6,
      name: 'Amazon S3 / Object Storage',
      role: 'Product images, invoice PDFs, delivery proof photos',
      mode:
        config.OBJECT_STORAGE_ENDPOINT && config.OBJECT_STORAGE_BUCKET ? 'dedicated' : 'fallback',
      provider:
        config.OBJECT_STORAGE_ENDPOINT && config.OBJECT_STORAGE_BUCKET
          ? 's3_compatible_sigv4'
          : 'local_disk_storage',
    },
    {
      tier: 7,
      name: 'ClickHouse',
      role: 'Historical sales, store comparisons & OLAP analytics',
      mode: analytics.isConfigured ? 'dedicated' : 'fallback',
      provider: analytics.isConfigured ? 'clickhouse_http' : 'postgres_aggregations',
    },
  ];

  return { redis, search, events, analytics, emitEvent, getSummary };
}

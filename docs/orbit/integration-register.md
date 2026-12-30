# ORBIT Integration Register

| Integration | Env Vars | Mode Without Creds | Owner / Notes |
|---|---|---|---|
| PostgreSQL (Primary TX) | `DATABASE_URL` | Required | Live on Render (`orbit-postgres`) |
| PostgreSQL (Catalog / Auth) | `CATALOG_DATABASE_URL`, `AUTH_DATABASE_URL` | Falls back to primary | Ready in `backend/src/db/router.ts` |
| Redis | `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | In-process TTL cache | Ready in `backend/src/platform/data-platform.ts` |
| MongoDB | `MONGODB_URI`, `MONGODB_DB` | PostgreSQL `JSONB` | Env slot configured |
| OpenSearch / ES | `SEARCH_ENGINE_URL`, `SEARCH_ENGINE_API_KEY` | PostgreSQL SQL search | Real `_search` REST adapter ready |
| Apache Kafka | `KAFKA_REST_PROXY_URL`, `KAFKA_BROKERS` | In-process ring buffer | Non-blocking publish adapter ready |
| S3 / Object Storage | `OBJECT_STORAGE_*` | Local disk (`ALLOW_LOCAL_STORAGE_IN_PROD`) | Real SigV4 adapter in `storage.adapter.ts` |
| ClickHouse | `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD` | PostgreSQL aggregations | Non-blocking HTTP adapter ready |
| Maps / Geocoding | `MAPS_API_KEY` (optional) | OpenStreetMap Nominatim + 3×3 tiles | Free OSM live; maps-only |
| Payment Gateway | `PREPAID_GATEWAY_ENABLED`, `PAYMENT_GATEWAY_KEY_ID`, `PAYMENT_GATEWAY_KEY_SECRET` | **DISABLED (COD only)** | Server rejects prepaid before order/hold |
| SMS OTP | `OTP_PROVIDER`, `SMS_API_KEY` | Dev OTP flag (`ALLOW_DEV_OTP_IN_PROD`) | Must disable dev OTP flag in real prod |

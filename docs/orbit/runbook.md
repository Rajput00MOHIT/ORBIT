# ORBIT Operations Runbook

## 1. Workspaces
- `@ops/contracts` — Shared Zod schemas & RBAC constants
- `@ops/ui` — Web design tokens & components
- `@ops/api` — Fastify + PostgreSQL API (`DATABASE_URL`, optional `CATALOG_DATABASE_URL`, `AUTH_DATABASE_URL`, `UPSTASH_REDIS_REST_*`, `SEARCH_ENGINE_URL`, `KAFKA_REST_PROXY_URL`, `CLICKHOUSE_URL`, `OBJECT_STORAGE_*`)
- `@ops/web` — Admin / Platform / Seller / Store web dashboard
- `@ops/buyer-app` — Buyer Expo mobile app (`com.orbit.wkqc.buyer`)
- `@ops/store-floor-app` — Store Floor Expo mobile app (`com.orbit.wkqc.storefloor`)
- `@ops/rider-app` — Rider Expo mobile app (`com.orbit.wkqc.rider`)
- `@ops/business-app` — Merchant Control Panel Expo mobile app (`com.orbit.wkqc.business`)
- *Excluded:* `scan-web/`

## 2. Live Staging Endpoints (Render)
- API Base: `https://orbit-api-0weg.onrender.com`
- Health & 7-tier topology: `GET /api/v1/health`
- Data tier readiness: `GET /api/v1/platform/data-tiers`
- Active stores: `GET /api/v1/buyer/stores`

## 3. Indore Dark Stores (`DS-IDR-01` – `DS-IDR-05`)
| Store | Pincode | Covers | Manager Email (PIN `1234`) | Rider Phone |
|---|---|---|---|---|
| `DS-IDR-01` | `452010` | `452010`, `452011`, `452016` | `indore.manager@ops.local` | `+919900112244` |
| `DS-IDR-02` | `452001` | `452001`, `452018`, `452008` | `indore.palasia@ops.local` | `+919900112261` |
| `DS-IDR-03` | `452014` | `452014`, `452012`, `452020` | `indore.bhawarkua@ops.local` | `+919900112262` |
| `DS-IDR-04` | `452009` | `452009`, `452013` | `indore.sudamanagar@ops.local` | `+919900112263` |
| `DS-IDR-05` | `452002` | `452002`, `452007`, `452004` | `indore.rajwada@ops.local` | `+919900112264` |

## 4. Safe Migration & Rollback
1. Always back up PostgreSQL before running migrations against staging/prod.
2. Run migrations: `DATABASE_URL=<url> DB_SSL=true npx tsx backend/src/db/migrate.ts`
3. Pause store intake (`POST /api/v1/store/pause`) during cutover or incident recovery.
4. Never replay captured prepaid payments. Reconcile open `store_orders` and `seller_settlement_lines` against `order_status_events` before resuming.

## 5. Prepaid Safety Gate
- Prepaid checkout is **disabled server-side** by default (`commerce.service.ts`).
- It unlocks only when `PREPAID_GATEWAY_ENABLED=true` OR both `PAYMENT_GATEWAY_KEY_ID` and `PAYMENT_GATEWAY_KEY_SECRET` are set.
- Never enable `ALLOW_DEV_OTP_IN_PROD` or `ALLOW_LOCAL_STORAGE_IN_PROD` in real customer production.

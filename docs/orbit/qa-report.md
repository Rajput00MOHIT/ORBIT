# ORBIT QA & Verification Report

**Starting SHA:** `f2e4ea7d652006dfe209928b9e8c107a1580a3e2`  
**Date:** 31 December 2026  
**Excluded:** `scan-web/` (untouched)

## Executed Commands & Actual Results

| Command | Result |
|---|---|
| `npm run build --workspace=@ops/contracts` | **PASS (`exit 0`)** |
| `npm run build --workspace=@ops/api` | **PASS (`exit 0`)** |
| `npx vitest run backend/src/tests/delivery_finalizer.test.ts` | **PASS (`3/3 tests`, 7ms)** |
| `npm run typecheck --workspace=@ops/buyer-app` | **PASS (`exit 0`)** |
| `npm run typecheck --workspace=@ops/store-floor-app` | **PASS (`exit 0`)** |
| `npm run typecheck --workspace=@ops/rider-app` | **PASS (`exit 0`)** |

## Tests Passed in `delivery_finalizer.test.ts`
1. `deducts only packed units (10->8), releases full hold (3->0), skips unavailable SKU, settles 2 units, and is idempotent on replay` (4ms)
2. `records partially_collected and ₹100 shortfall when ₹400 received on ₹500 COD order, and rejects excess COD` (1ms)
3. `forces ₹0 COD collected on prepaid orders regardless of input` (0ms)

## Release Gate Decisions (Honest Assessment)
| Gate | Decision | Reason / Remaining Evidence Needed |
|---|---|---|
| **Controlled COD Pilot** | **Conditional Go (Staging)** | Shared delivery finalizer, `F2`/`F3`/`R1`/`R2`/`B1`/`B2`/`B3` code & unit checks pass. Needs isolated Postgres end-to-end run + real device smoke test on latest build. |
| **Prepaid Payments** | **NO-GO (Blocked on Keys)** | Server-side gate (`commerce.service.ts`) now safely rejects prepaid before creating orders/holds when gateway credentials are absent. Requires Razorpay sandbox credentials & webhook tests to enable. |
| **Multi-Merchant Rollout** | **NO-GO (Needs Full E2E)** | `@ops/business-app` scaffolded and wired to real `/api/v1/seller/*` endpoints, pending `npm install` workspace link, typecheck, and two-merchant live isolation rehearsal. |

## Unverified / Pending Checks
- `@ops/business-app` typecheck & Expo APK build (requires `npm install` workspace link to register new `@ops/business-app` node_modules).
- `npm run test:db` against a disposable migrated PostgreSQL database (local `:5432`/`:4001` daemons stopped after prior restart).
- Physical device tests for barcode camera denial, offline reconnect after server commit, and Hindi font-scaling overflow.

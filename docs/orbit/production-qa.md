# ORBIT Production QA Report

**Baseline SHA:** `6f1ebd765782006342c63c7dd72cd773d33c2650`  
**Date:** 31 December 2026  
**Excluded:** `scan-web/`

## Executed Verification Commands & Actual Outputs

| Command | Result |
|---|---|
| `npm run build --workspace=@ops/contracts` | **PASS (`exit 0`)** |
| `npm run build --workspace=@ops/api` | **PASS (`exit 0`)** |
| `npx vitest run backend/src/tests/delivery_finalizer.test.ts` | **PASS (`5/5 tests`, 14ms)** |
| `npm run typecheck --workspace=@ops/business-app` | **PASS (`exit 0`)** |
| `npm run typecheck --workspace=@ops/buyer-app` | **PASS (`exit 0`)** |
| `npm run typecheck --workspace=@ops/store-floor-app` | **PASS (`exit 0`)** |
| `npm run typecheck --workspace=@ops/rider-app` | **PASS (`exit 0`)** |

## Passing Regression Tests (`delivery_finalizer.test.ts`)
1. `deducts only packed units (10->8), releases full hold (3->0), skips unavailable SKU, settles 2 units, and is idempotent on replay` (6ms)
2. `records partially_collected and ₹100 shortfall when ₹400 received on ₹500 COD order, and rejects excess COD` (3ms)
3. `forces ₹0 COD collected on prepaid orders regardless of input` (0ms)
4. `BC05: rejects delivery from ready_for_dispatch or incomplete bag handover with zero stock/cash/settlement mutations` (2ms)
5. `P05: releases and deducts EVERY split-bin allocation accurately (Bin A 1->0, Bin B 9->8, total reserved 0)` (1ms)

## Release Gate Decisions
| Release | Decision | Summary |
|---|---|---|
| **Isolated Staging** | **GO** | `P05`, `P02`, `P11`, `BC05` fixed & unit/typecheck verified; safe for staging migration `0089`. |
| **Live COD** | **HOLD** | Requires real migrated PostgreSQL E2E run of `G04–G07`, web `Scan Pick` parity (`P06`), and independent cashier deposit input (`P10`). |
| **Live Prepaid** | **HOLD (Blocked)** | Server rejects prepaid before order/hold when gateway keys absent; `refund_pending` is honest. Requires Razorpay sandbox + webhook tests (`G08`). |
| **Multi-Merchant SaaS** | **HOLD** | Requires two-merchant live isolation rehearsal, `package-lock.json` clean `npm ci` check, and subscription expiry tests (`G09–G10`). |

## Pending External Dependencies
- Razorpay sandbox keys (`PAYMENT_GATEWAY_KEY_ID`, `PAYMENT_GATEWAY_KEY_SECRET`, `PAYMENT_WEBHOOK_SECRET`).
- SMS OTP provider (`SMS_API_KEY`) to disable `ALLOW_DEV_OTP_IN_PROD`.
- Durable S3/R2 object storage (`OBJECT_STORAGE_*`) to disable `ALLOW_LOCAL_STORAGE_IN_PROD`.
- Isolated staging PostgreSQL DB for `npm run test:db` & `G01–G10` browser/device runs.

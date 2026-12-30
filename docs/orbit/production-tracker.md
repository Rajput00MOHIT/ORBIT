# ORBIT Production Implementation Tracker (`P01–P15` & `G01–G10`)

**Baseline SHA:** `6f1ebd765782006342c63c7dd72cd773d33c2650`  
**Date:** 31 December 2026  
**Excluded:** `scan-web/`

| ID | Area | Affected Files | Status | Notes / Evidence |
|---|---|---|---|---|
| **P01** | Repeatable install & env isolation | `apps/*/eas.json`, `package-lock.json` | Partial | 4 apps present; separate staging vs prod API URLs & lockfile regeneration still needed before release |
| **P02** | Business identity & categories contract | `apps/business-app/src/screens/HomeScreen.tsx`, `ProductsScreen.tsx` | Verified (typecheck) | Reads nested `prof.seller` & `prof.categories` from `/api/v1/seller/profile`; no fake `'active'` status |
| **P03** | Admin, seller, tenant & SaaS readiness | `AdminPages.tsx`, `seller.routes.ts` | Partial | 7-tier readiness card live; independent solo-merchant approval & subscription lifecycle unverified |
| **P04** | Business mobile workflows | `apps/business-app/` | Partial | Real data wired for Home, Products, Stock, Orders, More; write workflows beyond Add Product pending |
| **P05** | Multi-bin, expiry & split allocations | `0089_order_line_allocations.sql`, `commerce.service.ts`, `delivery-finalizer.ts`, `delivery_finalizer.test.ts` | Verified (unit) | Additive table created; `1+9` split-bin test passes (`Bin A 1->0`, `Bin B 9->8`, `reserved 0`); needs Postgres E2E |
| **P06** | Store Floor & web picking parity | `OrdersDispatchScreen.tsx`, `StorePages.tsx` | Partial | Mobile manual count modal wired; web Scan Pick shortcut still needs parity update |
| **P07** | Physical handover & return inspection | `store.service.ts`, `riders.service.ts`, `delivery-finalizer.ts` | Partial | BC05 rejects Ready & incomplete bags; return inspection by actual lot/qty still pending |
| **P08** | Buyer serviceability, cart & restart | `commerce.service.ts`, `App.tsx`, `CartCheckoutModal.tsx` | Partial | Server threshold & durable AsyncStorage intent added; clear-after-orderId-save still open |
| **P09** | Rider reconnect & event delivery | `DeliveriesScreen.tsx`, `pendingActions.ts` | Partial | Wired per-action tracking; stable rider ID across token rotation & startup reconcile pending |
| **P10** | COD, deposits & financial close | `delivery-finalizer.ts`, `StorePages.tsx` | Partial | Explicit COD shortfall (`partially_collected`) verified; independent cashier counted deposit input pending |
| **P11** | Prepaid, webhooks & refund obligations | `payments.service.ts`, `commerce.service.ts`, `commerce.routes.ts` | Partial | Pre-tx server gate added; stock-failure now marks **`refund_pending`** (no fake `'refunded'`); live gateway creds blocked |
| **P12** | Reports & seller economics | `seller.service.ts`, `HomeScreen.tsx` | Partial | Booked GMV vs est. net separated; 200-line cap aggregation lift pending |
| **P13** | Support, quality & India readiness | `docs/orbit/merchant-guide.md` | Open | Requires legal/FSSAI/DPDP review + in-app grievance SLA timers |
| **P14** | Integrations & release controls | `backend/src/platform/data-platform.ts`, `docker-compose.data-platform.yml` | Partial | 7-tier adapter hub + `/api/v1/platform/data-tiers` live; cloud creds external |
| **P15** | Final evidence & operator training | `docs/orbit/*` | Partial | Docs created; live Postgres + device rehearsal required before go-live |

| Gate | Status | Notes |
|---|---|---|
| **G01–G03** | Implemented but unverified | Staging API live (`6f1ebd7`); fresh migrated DB & APK install rehearsal pending |
| **G04** | Verified (unit) | `P05` split-bin `1+9` unit test passed; Postgres concurrency test pending |
| **G05–G07** | Partial | `BC05` & delivery replay unit tests passed; full browser/device journeys pending |
| **G08** | Blocked | Awaits real Razorpay sandbox credentials & webhook signature test |
| **G09–G10** | Open | Subscription expiry, load test & restore rehearsal pending |

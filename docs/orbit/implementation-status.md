# ORBIT Implementation Status Tracker

**Starting Commit SHA:** `f2e4ea7d652006dfe209928b9e8c107a1580a3e2`  
**Updated:** 31 December 2026  
**Excluded:** `scan-web/` (left untouched per project scope)

| ID | Area / Title | Key Files | Status | Evidence / Notes |
|---|---|---|---|---|
| **First Change** | Shared Transactional Delivery Finalizer (`F3`, `R2`, `A2`) | `backend/src/modules/commerce/delivery-finalizer.ts`, `store.service.ts`, `riders.service.ts` | In Progress | Unifying store & rider delivery completion |
| **F1** | Partial physical qty, manual reason & audit event | `store.contract.ts`, `store.service.ts`, `OrdersDispatchScreen.tsx` | Partial | Backend & contract complete; wiring floor UI qty/reason inputs |
| **F2** | Canonical `substitution_requests` & unpicked replacement block | `store.service.ts`, `commerce.service.ts` | In Progress | Blocking `substituted` unpicked lines before pack |
| **F3** | Reconcile `item_total_inr`, signed discount & all-short stock release | `store.service.ts`, `commerce.service.ts`, `OrdersDispatchScreen.tsx` | In Progress | Syncing `item_total_inr` + releasing holds on all-short cancel |
| **R1** | Shared physical bag receipt across Store Floor & Rider | `store.service.ts`, `riders.service.ts`, `OrdersDispatchScreen.tsx`, `DeliveriesScreen.tsx` | Partial | Shared receipt-note dedup live; manifest table check pending |
| **R2** | Explicit COD cash collection & variance review | `delivery-finalizer.ts`, `DeliveriesScreen.tsx`, `StorePages.tsx` | Partial | Rider blank input + `Full ₹X` button live; cashier counted deposit pending |
| **R3** | Durable per-rider pending action tracker | `apps/rider-app/src/services/pendingActions.ts`, `DeliveriesScreen.tsx` | Partial | Helper created; wiring into DeliveriesScreen next |
| **A1** | Merchant scope & platform separation | `AdminPages.tsx`, `brand.ts`, `seller.routes.ts` | Partial | 7-tier card live; per-merchant readiness check pending |
| **A2** | Refund cap reconciled with actual collected cash | `commerce.routes.ts` | Partial | `partially_collected` cap live; multi-channel payout separation pending |
| **A3** | Release evidence, isolated DB & subscription checks | `docs/orbit/qa-report.md` | Open | Running full verification suite after edits |
| **B1** | Server-side prepaid gate (before order/hold creation) | `commerce.service.ts`, `payments.routes.ts`, `CartCheckoutModal.tsx` | In Progress | UI gated; adding server-side gate before order creation |
| **B2** | Durable buyer-scoped checkout attempt across restart | `localStore.ts`, `apps/buyer-app/App.tsx` | Partial | `AsyncStorage` persistence live; removing fallback `'default'` scope |
| **B3** | Dynamic server-quoted delivery threshold | `commerce.service.ts`, `types.ts`, `CartCheckoutModal.tsx` | Verified (typecheck) | Server returns `freeDeliveryAboveInr` & `freeDeliveryRemainingInr` |
| **M01–M16** | ORBIT Business Mobile App (`apps/business-app`, `@ops/business-app`) | `apps/business-app/` | Open | Scaffolding merchant control panel reusing `/api/v1/seller` & `/api/v1/store` |

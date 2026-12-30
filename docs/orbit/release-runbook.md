# ORBIT Release & Rollback Runbook

## 1. Pre-Release Checklist
1. Never deploy to production without explicit product owner approval.
2. Back up PostgreSQL before applying migration `0089_order_line_allocations.sql`.
3. Confirm `PREPAID_GATEWAY_ENABLED` is unset/`false` until Razorpay sandbox & webhook tests pass.
4. Confirm `ALLOW_DEV_OTP_IN_PROD` is unset/`false` before real customer traffic.

## 2. Additive Migration (`0089_order_line_allocations.sql`)
- Fully backward-compatible (`CREATE TABLE IF NOT EXISTS`).
- Legacy orders without rows in `store_order_line_allocations` safely fall back to `store_order_lines.location_id` inside `delivery-finalizer.ts`.

## 3. Rollback Procedure
1. Pause intake on affected dark stores (`POST /api/v1/store/pause`).
2. Drain active `out_for_delivery` orders; never replay captured payments.
3. Revert application container to previous known-good SHA; additive table `0089` can remain safely in place.
4. Reconcile `inventory_balances.reserved_qty_base` against open `store_order_line_allocations` (`WHERE released_at IS NULL`) before resuming intake.

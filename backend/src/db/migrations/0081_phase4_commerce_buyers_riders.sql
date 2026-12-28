-- Phase 4: Buyers, Addresses, Carts, Commerce Checkout, Payments, Wallets, Issues, Riders & Deliveries (0081)

ALTER TABLE buyers
  ADD COLUMN IF NOT EXISTS preferred_language VARCHAR(8) NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'hi')),
  ADD COLUMN IF NOT EXISTS notify_push BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS notify_sms BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS deletion_requested_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deletion_scheduled_for TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS buyer_addresses (
  id UUID PRIMARY KEY,
  buyer_id UUID NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
  label VARCHAR(24) NOT NULL DEFAULT 'Home' CHECK (label IN ('Home', 'Work', 'Other')),
  flat_floor VARCHAR(120) NOT NULL,
  landmark VARCHAR(160),
  address_line TEXT NOT NULL,
  pincode VARCHAR(16) NOT NULL,
  city VARCHAR(80),
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  receiver_name VARCHAR(120) NOT NULL,
  receiver_phone VARCHAR(32) NOT NULL,
  is_default BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_buyer_addresses_buyer ON buyer_addresses (buyer_id, is_default DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS carts (
  id UUID PRIMARY KEY,
  buyer_id UUID NOT NULL UNIQUE REFERENCES buyers(id) ON DELETE CASCADE,
  warehouse_id UUID REFERENCES warehouses(id) ON DELETE SET NULL,
  coupon_code VARCHAR(40),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS cart_items (
  id UUID PRIMARY KEY,
  cart_id UUID NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  qty INTEGER NOT NULL CHECK (qty >= 1),
  unit_price_snapshot_inr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (cart_id, product_id)
);

-- Extend store_orders to serve as the unified parent order for both Store Board (Phase 3) and Buyer Commerce (Phase 4)
ALTER TABLE store_orders DROP CONSTRAINT IF EXISTS store_orders_status_check;
ALTER TABLE store_orders
  ADD CONSTRAINT store_orders_status_check CHECK (
    status IN (
      'pending_payment', 'payment_failed', 'new', 'picking', 'packing',
      'ready_for_dispatch', 'out_for_delivery', 'delivered',
      'delivery_failed', 'returned_to_store', 'cancelled', 'issue'
    )
  );

ALTER TABLE store_orders
  ADD COLUMN IF NOT EXISTS address_id UUID REFERENCES buyer_addresses(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS address_snapshot JSONB,
  ADD COLUMN IF NOT EXISTS item_total_inr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS discount_inr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS delivery_fee_inr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS small_cart_fee_inr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS handling_fee_inr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tip_inr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_inr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128),
  ADD COLUMN IF NOT EXISTS coupon_code VARCHAR(40),
  ADD COLUMN IF NOT EXISTS delivery_instructions TEXT,
  ADD COLUMN IF NOT EXISTS delivery_otp_enc TEXT,
  ADD COLUMN IF NOT EXISTS payment_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS rating_stars INTEGER CHECK (rating_stars IS NULL OR (rating_stars >= 1 AND rating_stars <= 5)),
  ADD COLUMN IF NOT EXISTS rating_tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS rating_comment TEXT,
  ADD COLUMN IF NOT EXISTS rated_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS uq_store_orders_buyer_idem
  ON store_orders (buyer_id, idempotency_key)
  WHERE buyer_id IS NOT NULL AND idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_store_orders_buyer_created
  ON store_orders (buyer_id, placed_at DESC)
  WHERE buyer_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS order_status_events (
  id UUID PRIMARY KEY,
  order_id UUID NOT NULL REFERENCES store_orders(id) ON DELETE CASCADE,
  from_status VARCHAR(32),
  to_status VARCHAR(32) NOT NULL,
  actor_type VARCHAR(24) NOT NULL,
  actor_id UUID,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_order_status_events_order ON order_status_events (order_id, created_at ASC);

CREATE TABLE IF NOT EXISTS substitution_requests (
  id UUID PRIMARY KEY,
  order_id UUID NOT NULL REFERENCES store_orders(id) ON DELETE CASCADE,
  order_line_id UUID NOT NULL REFERENCES store_order_lines(id) ON DELETE CASCADE,
  original_product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  suggested_product_id UUID REFERENCES products(id) ON DELETE SET NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected', 'expired')),
  expires_at TIMESTAMPTZ NOT NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS coupons (
  id UUID PRIMARY KEY,
  code VARCHAR(40) NOT NULL UNIQUE,
  discount_type VARCHAR(16) NOT NULL CHECK (discount_type IN ('flat', 'percent')),
  discount_value NUMERIC(12, 2) NOT NULL CHECK (discount_value > 0),
  min_cart_inr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  max_discount_inr NUMERIC(12, 2),
  per_user_limit INTEGER NOT NULL DEFAULT 1,
  funded_by VARCHAR(16) NOT NULL DEFAULT 'platform' CHECK (funded_by IN ('platform', 'seller')),
  warehouse_id UUID REFERENCES warehouses(id) ON DELETE CASCADE,
  valid_from TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  valid_until TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS coupon_redemptions (
  id UUID PRIMARY KEY,
  coupon_id UUID NOT NULL REFERENCES coupons(id) ON DELETE CASCADE,
  buyer_id UUID NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES store_orders(id) ON DELETE CASCADE,
  discount_inr NUMERIC(12, 2) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY,
  order_id UUID NOT NULL REFERENCES store_orders(id) ON DELETE CASCADE,
  buyer_id UUID NOT NULL REFERENCES buyers(id) ON DELETE RESTRICT,
  gateway VARCHAR(32) NOT NULL DEFAULT 'razorpay',
  gateway_order_id VARCHAR(128) NOT NULL,
  gateway_payment_id VARCHAR(128),
  amount_inr NUMERIC(12, 2) NOT NULL CHECK (amount_inr >= 0),
  currency VARCHAR(8) NOT NULL DEFAULT 'INR',
  status VARCHAR(24) NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'authorized', 'captured', 'failed', 'refunded')),
  raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_payments_order ON payments (order_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_gateway_order ON payments (gateway, gateway_order_id);

CREATE TABLE IF NOT EXISTS refunds (
  id UUID PRIMARY KEY,
  payment_id UUID REFERENCES payments(id) ON DELETE SET NULL,
  order_id UUID NOT NULL REFERENCES store_orders(id) ON DELETE CASCADE,
  buyer_id UUID NOT NULL REFERENCES buyers(id) ON DELETE RESTRICT,
  amount_inr NUMERIC(12, 2) NOT NULL CHECK (amount_inr > 0),
  reason TEXT NOT NULL,
  mode VARCHAR(24) NOT NULL DEFAULT 'wallet' CHECK (mode IN ('source', 'wallet')),
  status VARCHAR(24) NOT NULL DEFAULT 'processed' CHECK (status IN ('pending', 'processed', 'failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS wallets (
  buyer_id UUID PRIMARY KEY REFERENCES buyers(id) ON DELETE CASCADE,
  balance_inr NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (balance_inr >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS wallet_ledger (
  id UUID PRIMARY KEY,
  buyer_id UUID NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
  tx_type VARCHAR(16) NOT NULL CHECK (tx_type IN ('credit', 'debit')),
  amount_inr NUMERIC(12, 2) NOT NULL CHECK (amount_inr > 0),
  balance_after_inr NUMERIC(12, 2) NOT NULL,
  reference_type VARCHAR(32) NOT NULL,
  reference_id UUID,
  description TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_wallet_ledger_buyer ON wallet_ledger (buyer_id, created_at DESC);

CREATE TABLE IF NOT EXISTS buyer_issues (
  id UUID PRIMARY KEY,
  order_id UUID NOT NULL REFERENCES store_orders(id) ON DELETE CASCADE,
  order_line_id UUID REFERENCES store_order_lines(id) ON DELETE SET NULL,
  buyer_id UUID NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
  issue_type VARCHAR(24) NOT NULL CHECK (issue_type IN ('missing', 'wrong', 'damaged', 'expired')),
  description TEXT NOT NULL,
  photo_file_id UUID REFERENCES stored_files(id) ON DELETE SET NULL,
  amount_inr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'auto_refunded', 'approved', 'rejected')),
  resolution_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS webhook_events (
  id UUID PRIMARY KEY,
  gateway VARCHAR(32) NOT NULL,
  event_id VARCHAR(128) NOT NULL,
  event_type VARCHAR(64) NOT NULL,
  payload JSONB NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (gateway, event_id)
);

ALTER TABLE riders
  ADD COLUMN IF NOT EXISTS current_lat DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS current_lng DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS last_ping_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS rider_shifts (
  id UUID PRIMARY KEY,
  rider_id UUID NOT NULL REFERENCES riders(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  checked_in_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  checked_out_at TIMESTAMPTZ,
  checkin_lat DOUBLE PRECISION,
  checkin_lng DOUBLE PRECISION
);

CREATE INDEX IF NOT EXISTS idx_rider_shifts_rider ON rider_shifts (rider_id, checked_in_at DESC);

CREATE TABLE IF NOT EXISTS deliveries (
  id UUID PRIMARY KEY,
  order_id UUID NOT NULL UNIQUE REFERENCES store_orders(id) ON DELETE CASCADE,
  rider_id UUID NOT NULL REFERENCES riders(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  picked_up_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  failed_at TIMESTAMPTZ,
  fail_reason VARCHAR(64),
  proof_file_id UUID REFERENCES stored_files(id) ON DELETE SET NULL,
  cod_amount_inr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  cod_collected_inr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  otp_attempts INTEGER NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'assigned' CHECK (status IN ('assigned', 'out_for_delivery', 'delivered', 'failed'))
);

CREATE TABLE IF NOT EXISTS rider_location_pings (
  id UUID PRIMARY KEY,
  rider_id UUID NOT NULL REFERENCES riders(id) ON DELETE CASCADE,
  order_id UUID REFERENCES store_orders(id) ON DELETE SET NULL,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_rider_pings_rider_time ON rider_location_pings (rider_id, created_at DESC);

INSERT INTO scheduled_jobs (job_key, description, interval_ms, enabled, next_run_at)
VALUES
  ('orders.payment_timeout', 'Expire pending_payment orders older than 10 minutes', 60000, true, NOW() + INTERVAL '1 minute'),
  ('payments.reconcile', 'Reconcile gateway payments with store_orders status daily', 86400000, true, NOW() + INTERVAL '1 hour'),
  ('riders.pings_cleanup', 'Delete rider_location_pings older than 7 days', 86400000, true, NOW() + INTERVAL '2 hours')
ON CONFLICT (job_key) DO NOTHING;

-- Migration 0085: Per-dark-store configurable hyperlocal fee & surcharge engine (T-07)
CREATE TABLE IF NOT EXISTS store_fee_settings (
  warehouse_id UUID PRIMARY KEY REFERENCES warehouses(id) ON DELETE CASCADE,
  delivery_fee_inr NUMERIC(10, 2) NOT NULL DEFAULT 25,
  free_delivery_threshold_inr NUMERIC(10, 2) NOT NULL DEFAULT 299,
  handling_fee_inr NUMERIC(10, 2) NOT NULL DEFAULT 5,
  small_cart_fee_inr NUMERIC(10, 2) NOT NULL DEFAULT 15,
  small_cart_threshold_inr NUMERIC(10, 2) NOT NULL DEFAULT 149,
  platform_fee_inr NUMERIC(10, 2) NOT NULL DEFAULT 3,
  surge_fee_inr NUMERIC(10, 2) NOT NULL DEFAULT 20,
  rain_fee_inr NUMERIC(10, 2) NOT NULL DEFAULT 25,
  min_order_value_inr NUMERIC(10, 2) NOT NULL DEFAULT 99,
  surge_mode_enabled BOOLEAN NOT NULL DEFAULT false,
  rain_mode_enabled BOOLEAN NOT NULL DEFAULT false,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed sensible defaults for existing dark stores
INSERT INTO store_fee_settings (warehouse_id)
SELECT id FROM warehouses
ON CONFLICT (warehouse_id) DO NOTHING;

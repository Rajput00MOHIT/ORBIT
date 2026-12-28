-- Phase 3: SKU Velocity, Zone Temperature Logs & Putaway Overrides (0077)

CREATE TABLE IF NOT EXISTS sku_velocity (
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  units_14d NUMERIC(14, 4) NOT NULL DEFAULT 0,
  avg_daily_units NUMERIC(14, 4) NOT NULL DEFAULT 0,
  abc_class CHAR(1) NOT NULL DEFAULT 'C' CHECK (abc_class IN ('A', 'B', 'C')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (warehouse_id, product_id)
);

CREATE TABLE IF NOT EXISTS zone_temperature_logs (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  zone_id UUID NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
  temp_c NUMERIC(6, 2) NOT NULL,
  in_range BOOLEAN NOT NULL DEFAULT true,
  notes TEXT,
  recorded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_zone_temp_logs_wh ON zone_temperature_logs (warehouse_id, zone_id, recorded_at DESC);

ALTER TABLE putaway_tasks
  ADD COLUMN IF NOT EXISTS override_reason VARCHAR(64),
  ADD COLUMN IF NOT EXISTS override_note TEXT,
  ADD COLUMN IF NOT EXISTS dock_received_at TIMESTAMPTZ;

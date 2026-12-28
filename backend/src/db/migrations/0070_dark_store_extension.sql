-- Phase 1: Dark Store Extensions on Warehouses (0070)

ALTER TABLE warehouses DROP CONSTRAINT IF EXISTS chk_warehouses_status;
ALTER TABLE warehouses ADD CONSTRAINT chk_warehouses_status CHECK (
  status IN ('draft', 'active', 'maintenance', 'paused', 'inactive', 'closed')
);

ALTER TABLE warehouses
  ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS lng DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS service_radius_km NUMERIC(8, 2),
  ADD COLUMN IF NOT EXISTS service_area_geojson JSONB,
  ADD COLUMN IF NOT EXISTS service_pincodes TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS sla_minutes INTEGER NOT NULL DEFAULT 15 CHECK (sla_minutes >= 5 AND sla_minutes <= 180),
  ADD COLUMN IF NOT EXISTS max_orders_per_hour INTEGER NOT NULL DEFAULT 250 CHECK (max_orders_per_hour >= 1),
  ADD COLUMN IF NOT EXISTS max_concurrent_riders INTEGER NOT NULL DEFAULT 25 CHECK (max_concurrent_riders >= 1),
  ADD COLUMN IF NOT EXISTS opening_hours JSONB NOT NULL DEFAULT '{"mode":"24x7"}'::jsonb,
  ADD COLUMN IF NOT EXISTS contact_phone VARCHAR(32),
  ADD COLUMN IF NOT EXISTS manager_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS wizard_draft_state JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_warehouses_type_status ON warehouses (warehouse_type, status);
CREATE INDEX IF NOT EXISTS idx_warehouses_pincodes ON warehouses USING GIN (service_pincodes);

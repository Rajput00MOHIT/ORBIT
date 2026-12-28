-- Migration 0087: Store floor staff shift attendance clock-in / clock-out (T-16)
CREATE TABLE IF NOT EXISTS store_staff_shifts (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  clocked_in_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  clocked_out_at TIMESTAMPTZ,
  notes VARCHAR(240),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_store_staff_shifts_active
  ON store_staff_shifts (user_id, warehouse_id)
  WHERE clocked_out_at IS NULL;

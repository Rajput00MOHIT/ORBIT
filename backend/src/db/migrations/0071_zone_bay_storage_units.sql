-- Phase 1: Zone Types, Storage Unit Types, Bays & Location Generator Extensions (0071)

CREATE TABLE IF NOT EXISTS zone_types (
  code VARCHAR(32) PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  requires_temp BOOLEAN NOT NULL DEFAULT false,
  default_temp_min_c NUMERIC(6, 2),
  default_temp_max_c NUMERIC(6, 2),
  default_color VARCHAR(16) NOT NULL DEFAULT '#1677FF',
  is_system BOOLEAN NOT NULL DEFAULT true,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO zone_types (code, name, requires_temp, default_temp_min_c, default_temp_max_c, default_color, is_system)
VALUES
  ('ambient', 'Ambient', false, NULL, NULL, '#1677FF', true),
  ('chilled', 'Chilled', true, 2, 8, '#0EA5E9', true),
  ('frozen', 'Frozen', true, -24, -18, '#6366F1', true),
  ('high_value', 'High Value', false, NULL, NULL, '#F59E0B', true),
  ('hazmat', 'Hazmat', false, NULL, NULL, '#EF4444', true),
  ('bulky', 'Bulky', false, NULL, NULL, '#8B5CF6', true),
  ('fresh_produce', 'Fresh Produce', true, 4, 12, '#10B981', true)
ON CONFLICT (code) DO NOTHING;

ALTER TABLE zones
  ADD COLUMN IF NOT EXISTS zone_type_code VARCHAR(32) REFERENCES zone_types(code),
  ADD COLUMN IF NOT EXISTS temp_min_c NUMERIC(6, 2),
  ADD COLUMN IF NOT EXISTS temp_max_c NUMERIC(6, 2),
  ADD COLUMN IF NOT EXISTS area_sqft NUMERIC(10, 2),
  ADD COLUMN IF NOT EXISTS color VARCHAR(16);

CREATE TABLE IF NOT EXISTS storage_unit_types (
  code VARCHAR(32) PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  default_levels INTEGER NOT NULL DEFAULT 4 CHECK (default_levels >= 1 AND default_levels <= 20),
  default_slots_per_level INTEGER NOT NULL DEFAULT 5 CHECK (default_slots_per_level >= 1 AND default_slots_per_level <= 50),
  default_length_cm NUMERIC(8, 2) NOT NULL DEFAULT 120,
  default_width_cm NUMERIC(8, 2) NOT NULL DEFAULT 60,
  default_height_cm NUMERIC(8, 2) NOT NULL DEFAULT 40,
  default_max_weight_kg NUMERIC(10, 2) NOT NULL DEFAULT 50,
  is_system BOOLEAN NOT NULL DEFAULT true,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO storage_unit_types (code, name, default_levels, default_slots_per_level, default_length_cm, default_width_cm, default_height_cm, default_max_weight_kg, is_system)
VALUES
  ('rack', 'Rack', 4, 5, 120, 60, 45, 80, true),
  ('shelf', 'Shelf', 5, 6, 100, 45, 35, 40, true),
  ('tray', 'Tray', 1, 4, 60, 40, 20, 20, true),
  ('bin', 'Bin', 1, 1, 40, 30, 25, 15, true),
  ('crate', 'Crate', 1, 1, 60, 40, 32, 30, true),
  ('pallet', 'Pallet', 1, 1, 120, 100, 150, 500, true),
  ('freezer_chest', 'Freezer Chest', 2, 4, 150, 75, 80, 100, true),
  ('chiller_door', 'Chiller Door', 5, 4, 70, 60, 35, 35, true),
  ('hanging_rail', 'Hanging Rail', 1, 6, 150, 50, 120, 45, true)
ON CONFLICT (code) DO NOTHING;

ALTER TABLE locations
  ADD COLUMN IF NOT EXISTS pick_sequence INTEGER,
  ADD COLUMN IF NOT EXISTS storage_unit_type_code VARCHAR(32) REFERENCES storage_unit_types(code),
  ADD COLUMN IF NOT EXISTS floor_x INTEGER,
  ADD COLUMN IF NOT EXISTS floor_y INTEGER;

CREATE UNIQUE INDEX IF NOT EXISTS uq_locations_wh_bay_pick_seq
  ON locations (warehouse_id, pick_sequence)
  WHERE level_type = 'aisle' AND pick_sequence IS NOT NULL;

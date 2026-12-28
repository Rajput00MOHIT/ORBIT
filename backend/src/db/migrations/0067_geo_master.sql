-- Phase 0: Geo Master, UOM Master, GST Slabs, HSN Master, and Extensions

CREATE EXTENSION IF NOT EXISTS pg_trgm;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'postgis') THEN
    CREATE EXTENSION IF NOT EXISTS postgis;
  END IF;
EXCEPTION
  WHEN OTHERS THEN
    NULL;
END $$;

CREATE TABLE IF NOT EXISTS states (
  id UUID PRIMARY KEY,
  code VARCHAR(8) NOT NULL UNIQUE,
  name VARCHAR(80) NOT NULL UNIQUE,
  country_code VARCHAR(2) NOT NULL DEFAULT 'IN',
  is_active BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS cities (
  id UUID PRIMARY KEY,
  state_id UUID NOT NULL REFERENCES states(id) ON DELETE RESTRICT,
  code VARCHAR(16) NOT NULL UNIQUE,
  name VARCHAR(80) NOT NULL,
  is_serviceable BOOLEAN NOT NULL DEFAULT false,
  cod_enabled BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (state_id, name)
);

CREATE TABLE IF NOT EXISTS pincodes (
  code VARCHAR(12) PRIMARY KEY,
  city_id UUID NOT NULL REFERENCES cities(id) ON DELETE RESTRICT,
  area_name VARCHAR(120),
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  is_serviceable BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS uom_master (
  code VARCHAR(16) PRIMARY KEY,
  name VARCHAR(48) NOT NULL,
  dimension VARCHAR(24) NOT NULL CHECK (dimension IN ('count', 'weight', 'volume', 'pack')),
  base_unit_code VARCHAR(16),
  conversion_factor NUMERIC(12, 4) NOT NULL DEFAULT 1,
  is_active BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS gst_slabs (
  rate NUMERIC(5, 2) PRIMARY KEY,
  label VARCHAR(32) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS hsn_master (
  code VARCHAR(16) PRIMARY KEY,
  description VARCHAR(240) NOT NULL,
  gst_rate NUMERIC(5, 2) NOT NULL REFERENCES gst_slabs(rate),
  is_active BOOLEAN NOT NULL DEFAULT true
);

INSERT INTO states (id, code, name, country_code, is_active)
VALUES
  ('00000000-0000-4000-8000-000000000301', 'KA', 'Karnataka', 'IN', true),
  ('00000000-0000-4000-8000-000000000302', 'MH', 'Maharashtra', 'IN', true),
  ('00000000-0000-4000-8000-000000000303', 'DL', 'Delhi', 'IN', true),
  ('00000000-0000-4000-8000-000000000304', 'TS', 'Telangana', 'IN', true),
  ('00000000-0000-4000-8000-000000000305', 'TN', 'Tamil Nadu', 'IN', true)
ON CONFLICT (code) DO NOTHING;

INSERT INTO cities (id, state_id, code, name, is_serviceable, cod_enabled)
VALUES
  ('00000000-0000-4000-8000-000000000401', '00000000-0000-4000-8000-000000000301', 'BLR', 'Bengaluru', true, true),
  ('00000000-0000-4000-8000-000000000402', '00000000-0000-4000-8000-000000000302', 'MUM', 'Mumbai', true, true),
  ('00000000-0000-4000-8000-000000000403', '00000000-0000-4000-8000-000000000303', 'DEL', 'New Delhi', true, true),
  ('00000000-0000-4000-8000-000000000404', '00000000-0000-4000-8000-000000000304', 'HYD', 'Hyderabad', false, true),
  ('00000000-0000-4000-8000-000000000405', '00000000-0000-4000-8000-000000000305', 'MAA', 'Chennai', false, true)
ON CONFLICT (code) DO NOTHING;

INSERT INTO pincodes (code, city_id, area_name, lat, lng, is_serviceable)
VALUES
  ('560001', '00000000-0000-4000-8000-000000000401', 'MG Road', 12.9716, 77.5946, true),
  ('560038', '00000000-0000-4000-8000-000000000401', 'Indiranagar', 12.9784, 77.6408, true),
  ('560058', '00000000-0000-4000-8000-000000000401', 'Peenya', 13.0285, 77.5197, true),
  ('400001', '00000000-0000-4000-8000-000000000402', 'Fort', 18.9322, 72.8328, true),
  ('110001', '00000000-0000-4000-8000-000000000403', 'Connaught Place', 28.6315, 77.2167, true)
ON CONFLICT (code) DO NOTHING;

INSERT INTO uom_master (code, name, dimension, base_unit_code, conversion_factor)
VALUES
  ('pcs', 'Pieces', 'count', 'pcs', 1),
  ('g', 'Grams', 'weight', 'g', 1),
  ('kg', 'Kilograms', 'weight', 'g', 1000),
  ('ml', 'Millilitres', 'volume', 'ml', 1),
  ('L', 'Litres', 'volume', 'ml', 1000),
  ('pack', 'Pack', 'pack', 'pcs', 1)
ON CONFLICT (code) DO NOTHING;

INSERT INTO gst_slabs (rate, label)
VALUES
  (0, '0% Exempt'),
  (5, '5% GST'),
  (12, '12% GST'),
  (18, '18% GST'),
  (28, '28% GST')
ON CONFLICT (rate) DO NOTHING;

INSERT INTO hsn_master (code, description, gst_rate)
VALUES
  ('0401', 'Milk and cream, fresh', 0),
  ('1905', 'Bread, biscuits, snacks and bakery', 18),
  ('2105', 'Ice cream and edible ice', 18),
  ('0901', 'Coffee and tea', 5),
  ('3401', 'Soap and personal wash', 18)
ON CONFLICT (code) DO NOTHING;

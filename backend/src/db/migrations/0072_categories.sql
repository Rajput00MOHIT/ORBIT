-- Phase 1: 3-Level Category Master & Store Category-to-Zone Mapping (0072)

CREATE TABLE IF NOT EXISTS categories (
  id UUID PRIMARY KEY,
  parent_id UUID REFERENCES categories(id) ON DELETE RESTRICT,
  level INTEGER NOT NULL CHECK (level IN (1, 2, 3)),
  name VARCHAR(120) NOT NULL,
  slug VARCHAR(140) NOT NULL UNIQUE,
  default_zone_type VARCHAR(32) REFERENCES zone_types(code),
  storage_condition_text VARCHAR(200),
  track_expiry BOOLEAN,
  min_remaining_shelf_life_pct NUMERIC(5, 2) CHECK (min_remaining_shelf_life_pct IS NULL OR (min_remaining_shelf_life_pct >= 0 AND min_remaining_shelf_life_pct <= 100)),
  min_remaining_shelf_life_days INTEGER CHECK (min_remaining_shelf_life_days IS NULL OR min_remaining_shelf_life_days >= 0),
  near_expiry_days INTEGER CHECK (near_expiry_days IS NULL OR near_expiry_days >= 0),
  returnable BOOLEAN,
  return_window_hours INTEGER CHECK (return_window_hours IS NULL OR return_window_hours >= 0),
  age_restricted BOOLEAN,
  hsn_code VARCHAR(16),
  gst_rate NUMERIC(5, 2),
  sticker_mode VARCHAR(24) CHECK (sticker_mode IS NULL OR sticker_mode IN ('per_unit', 'per_case', 'none_if_ean')),
  image_url TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  status VARCHAR(16) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_categories_parent ON categories (parent_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_categories_status ON categories (status, level);

CREATE TABLE IF NOT EXISTS category_zone_map (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  zone_id UUID NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
  preferred_bay_ids UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_category_zone_map_wh_cat UNIQUE (warehouse_id, category_id)
);

-- Seed starter 3-level category tree for WKQC
INSERT INTO categories (id, parent_id, level, name, slug, default_zone_type, storage_condition_text, track_expiry, min_remaining_shelf_life_pct, near_expiry_days, returnable, return_window_hours, age_restricted, hsn_code, gst_rate, sticker_mode, sort_order, status)
VALUES
  ('00000000-0000-4000-8000-000000001001', NULL, 1, 'Dairy & Breakfast', 'dairy-breakfast', 'chilled', 'Keep refrigerated 2-8 C', true, 50, 3, true, 24, false, '0401', 0, 'per_unit', 1, 'active'),
  ('00000000-0000-4000-8000-000000001002', '00000000-0000-4000-8000-000000001001', 2, 'Milk & Curd', 'milk-curd', NULL, NULL, NULL, NULL, 2, NULL, NULL, NULL, NULL, NULL, NULL, 1, 'active'),
  ('00000000-0000-4000-8000-000000001003', '00000000-0000-4000-8000-000000001002', 3, 'Fresh Milk', 'fresh-milk', NULL, NULL, NULL, 60, 1, false, 0, NULL, NULL, NULL, NULL, 1, 'active'),
  ('00000000-0000-4000-8000-000000001004', NULL, 1, 'Frozen Foods', 'frozen-foods', 'frozen', 'Keep frozen <= -18 C', true, 60, 15, false, 0, false, '2105', 18, 'per_unit', 2, 'active'),
  ('00000000-0000-4000-8000-000000001005', '00000000-0000-4000-8000-000000001004', 2, 'Ice Cream & Desserts', 'ice-cream-desserts', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 1, 'active'),
  ('00000000-0000-4000-8000-000000001006', '00000000-0000-4000-8000-000000001005', 3, 'Ice Cream Tubs', 'ice-cream-tubs', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 1, 'active'),
  ('00000000-0000-4000-8000-000000001007', NULL, 1, 'Munchies & Snacks', 'munchies-snacks', 'ambient', 'Cool dry place', true, 50, 30, true, 48, false, '1905', 18, 'none_if_ean', 3, 'active'),
  ('00000000-0000-4000-8000-000000001008', '00000000-0000-4000-8000-000000001007', 2, 'Chips & Crisps', 'chips-crisps', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 1, 'active'),
  ('00000000-0000-4000-8000-000000001009', '00000000-0000-4000-8000-000000001008', 3, 'Potato Chips', 'potato-chips', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 1, 'active')
ON CONFLICT (slug) DO NOTHING;

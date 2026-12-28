-- Phase 2: Seller Catalogue, Category Enforcement, Store Assortment & Price History (0075)

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS category_id UUID REFERENCES categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS brand VARCHAR(120),
  ADD COLUMN IF NOT EXISTS mrp NUMERIC(12, 2),
  ADD COLUMN IF NOT EXISTS selling_price NUMERIC(12, 2),
  ADD COLUMN IF NOT EXISTS gst_rate NUMERIC(5, 2),
  ADD COLUMN IF NOT EXISTS hsn_code VARCHAR(16),
  ADD COLUMN IF NOT EXISTS pack_size VARCHAR(64),
  ADD COLUMN IF NOT EXISTS ean VARCHAR(32),
  ADD COLUMN IF NOT EXISTS internal_barcode VARCHAR(48),
  ADD COLUMN IF NOT EXISTS veg_flag VARCHAR(16) NOT NULL DEFAULT 'na' CHECK (veg_flag IN ('veg', 'non_veg', 'na')),
  ADD COLUMN IF NOT EXISTS country_of_origin VARCHAR(64) NOT NULL DEFAULT 'India',
  ADD COLUMN IF NOT EXISTS ingredients TEXT,
  ADD COLUMN IF NOT EXISTS nutrition JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS allergens TEXT,
  ADD COLUMN IF NOT EXISTS max_order_qty INTEGER CHECK (max_order_qty IS NULL OR max_order_qty >= 1),
  ADD COLUMN IF NOT EXISTS approval_status VARCHAR(24) NOT NULL DEFAULT 'draft' CHECK (
    approval_status IN ('draft', 'submitted', 'approved', 'live', 'inactive', 'rejected')
  ),
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
  ADD COLUMN IF NOT EXISTS parent_product_id UUID REFERENCES products(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS variant_label VARCHAR(80),
  ADD COLUMN IF NOT EXISTS storage_condition VARCHAR(32) NOT NULL DEFAULT 'ambient' CHECK (
    storage_condition IN ('ambient', 'chilled', 'frozen', 'climate_controlled')
  ),
  ADD COLUMN IF NOT EXISTS image_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS bulk_import_batch_id UUID;

ALTER TABLE products DROP CONSTRAINT IF EXISTS chk_products_price_le_mrp;
ALTER TABLE products ADD CONSTRAINT chk_products_price_le_mrp CHECK (
  mrp IS NULL OR selling_price IS NULL OR selling_price <= mrp
);

CREATE INDEX IF NOT EXISTS idx_products_category_id ON products (category_id, approval_status);

CREATE TABLE IF NOT EXISTS store_product_listings (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  is_listed BOOLEAN NOT NULL DEFAULT true,
  store_selling_price NUMERIC(12, 2) CHECK (store_selling_price IS NULL OR store_selling_price >= 0),
  mrp_snapshot NUMERIC(12, 2),
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_store_product_listing UNIQUE (warehouse_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_store_listings_client_wh ON store_product_listings (client_id, warehouse_id, is_listed);

CREATE TABLE IF NOT EXISTS product_price_history (
  id UUID PRIMARY KEY,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  warehouse_id UUID REFERENCES warehouses(id) ON DELETE CASCADE,
  old_price NUMERIC(12, 2),
  new_price NUMERIC(12, 2) NOT NULL,
  changed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

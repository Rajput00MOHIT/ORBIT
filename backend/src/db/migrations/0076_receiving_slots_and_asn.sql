-- Phase 2 & 3: Dark Store Receiving Slots, ASN QR Extensions, Receipt QC & Unit Stickers (0076)

CREATE TABLE IF NOT EXISTS receiving_slots (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  slot_label VARCHAR(64) NOT NULL,
  start_time VARCHAR(5) NOT NULL,
  end_time VARCHAR(5) NOT NULL,
  max_asns_per_slot INTEGER NOT NULL DEFAULT 5 CHECK (max_asns_per_slot >= 1),
  max_units_per_slot INTEGER NOT NULL DEFAULT 5000 CHECK (max_units_per_slot >= 1),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (warehouse_id, start_time, end_time)
);

ALTER TABLE inbound_orders
  ADD COLUMN IF NOT EXISTS receiving_slot_id UUID REFERENCES receiving_slots(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS expected_date DATE,
  ADD COLUMN IF NOT EXISTS driver_name VARCHAR(120),
  ADD COLUMN IF NOT EXISTS driver_phone VARCHAR(32),
  ADD COLUMN IF NOT EXISTS asn_qr_payload TEXT,
  ADD COLUMN IF NOT EXISTS is_walk_in BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS seller_status VARCHAR(24) NOT NULL DEFAULT 'scheduled' CHECK (
    seller_status IN ('draft', 'scheduled', 'arrived', 'counting', 'received', 'closed', 'cancelled')
  );

CREATE INDEX IF NOT EXISTS idx_inbound_orders_slot_date ON inbound_orders (warehouse_id, receiving_slot_id, expected_date);

ALTER TABLE inbound_lines
  ADD COLUMN IF NOT EXISTS batch_number VARCHAR(100),
  ADD COLUMN IF NOT EXISTS mfg_date DATE,
  ADD COLUMN IF NOT EXISTS expiry_date DATE,
  ADD COLUMN IF NOT EXISTS shelf_life_warning BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE receipt_lines
  ADD COLUMN IF NOT EXISTS rejected_expiry_qty NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (rejected_expiry_qty >= 0),
  ADD COLUMN IF NOT EXISTS rejected_temp_qty NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (rejected_temp_qty >= 0),
  ADD COLUMN IF NOT EXISTS excess_qty NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (excess_qty >= 0),
  ADD COLUMN IF NOT EXISTS measured_temp_c NUMERIC(6, 2),
  ADD COLUMN IF NOT EXISTS temp_out_of_range BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS damage_photo_file_id UUID REFERENCES stored_files(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS unit_labels (
  id UUID PRIMARY KEY,
  unit_code VARCHAR(48) NOT NULL UNIQUE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  receipt_id UUID REFERENCES receipts(id) ON DELETE SET NULL,
  receipt_line_id UUID REFERENCES receipt_lines(id) ON DELETE SET NULL,
  batch_number VARCHAR(100),
  expiry_date DATE,
  mrp NUMERIC(12, 2),
  storage_condition VARCHAR(32) NOT NULL DEFAULT 'ambient',
  suggested_location_id UUID REFERENCES locations(id) ON DELETE SET NULL,
  printer_name VARCHAR(80),
  printed_at TIMESTAMPTZ,
  printed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE SEQUENCE IF NOT EXISTS seq_wkqc_unit_label START 100001;
CREATE INDEX IF NOT EXISTS idx_unit_labels_wh_receipt ON unit_labels (warehouse_id, receipt_id);

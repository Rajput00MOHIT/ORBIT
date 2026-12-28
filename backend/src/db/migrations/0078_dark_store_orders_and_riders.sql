-- Phase 3: Dark Store Order Board, FEFO Picking, Packing, Riders & COD Reconciliation (0078)

CREATE TABLE IF NOT EXISTS riders (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  full_name VARCHAR(120) NOT NULL,
  phone VARCHAR(32) NOT NULL,
  vehicle_number VARCHAR(32),
  shift_status VARCHAR(24) NOT NULL DEFAULT 'available' CHECK (
    shift_status IN ('off_shift', 'available', 'assigned', 'on_delivery', 'returning')
  ),
  active_orders_count INTEGER NOT NULL DEFAULT 0 CHECK (active_orders_count >= 0 AND active_orders_count <= 3),
  cod_collected_inr NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (cod_collected_inr >= 0),
  cod_limit_inr NUMERIC(12, 2) NOT NULL DEFAULT 15000,
  cod_reconciled_at TIMESTAMPTZ,
  checked_in_at TIMESTAMPTZ,
  expected_return_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_riders_wh_status ON riders (warehouse_id, shift_status, is_active);

CREATE TABLE IF NOT EXISTS store_orders (
  id UUID PRIMARY KEY,
  order_number VARCHAR(48) NOT NULL UNIQUE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  buyer_id UUID REFERENCES buyers(id) ON DELETE SET NULL,
  buyer_first_name VARCHAR(80) NOT NULL DEFAULT 'Guest',
  delivery_area VARCHAR(120) NOT NULL DEFAULT 'Local Area',
  delivery_address_summary TEXT,
  status VARCHAR(32) NOT NULL DEFAULT 'new' CHECK (
    status IN ('new', 'picking', 'packing', 'ready_for_dispatch', 'out_for_delivery', 'delivered', 'cancelled', 'issue')
  ),
  payment_mode VARCHAR(16) NOT NULL DEFAULT 'prepaid' CHECK (payment_mode IN ('prepaid', 'cod')),
  payment_status VARCHAR(24) NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('pending', 'paid', 'cod_pending', 'collected', 'refunded')),
  subtotal_inr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  total_inr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  cod_collected_inr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  sla_target_minutes INTEGER NOT NULL DEFAULT 10,
  bag_count INTEGER NOT NULL DEFAULT 0 CHECK (bag_count >= 0),
  bags_scanned INTEGER NOT NULL DEFAULT 0 CHECK (bags_scanned >= 0),
  assigned_picker_id UUID REFERENCES users(id) ON DELETE SET NULL,
  assigned_rider_id UUID REFERENCES riders(id) ON DELETE SET NULL,
  rider_assigned_at TIMESTAMPTZ,
  accepted_at TIMESTAMPTZ,
  packed_at TIMESTAMPTZ,
  dispatched_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  delivery_otp_hash VARCHAR(64),
  cancelled_at TIMESTAMPTZ,
  cancel_reason TEXT,
  notes TEXT,
  placed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_store_orders_wh_status ON store_orders (warehouse_id, status, placed_at ASC);

CREATE TABLE IF NOT EXISTS store_order_lines (
  id UUID PRIMARY KEY,
  order_id UUID NOT NULL REFERENCES store_orders(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  sku_code VARCHAR(64) NOT NULL,
  product_name VARCHAR(200) NOT NULL,
  storage_condition VARCHAR(32) NOT NULL DEFAULT 'ambient',
  zone_id UUID REFERENCES zones(id) ON DELETE SET NULL,
  location_id UUID REFERENCES locations(id) ON DELETE SET NULL,
  location_code VARCHAR(64),
  pick_sequence INTEGER,
  batch_number VARCHAR(100),
  expiry_date DATE,
  qty_ordered INTEGER NOT NULL CHECK (qty_ordered >= 1),
  qty_picked INTEGER NOT NULL DEFAULT 0 CHECK (qty_picked >= 0),
  qty_packed INTEGER NOT NULL DEFAULT 0 CHECK (qty_packed >= 0),
  unit_price_inr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  mrp_inr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  commission_pct NUMERIC(5, 2) NOT NULL DEFAULT 10.00,
  commission_amount_inr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'picked', 'packed', 'unavailable', 'substituted', 'cancelled')
  ),
  substitute_product_id UUID REFERENCES products(id) ON DELETE SET NULL,
  short_pick_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_store_order_lines_order ON store_order_lines (order_id);
CREATE INDEX IF NOT EXISTS idx_store_order_lines_seller ON store_order_lines (client_id, created_at DESC);

CREATE TABLE IF NOT EXISTS cod_reconciliations (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  rider_id UUID NOT NULL REFERENCES riders(id) ON DELETE CASCADE,
  expected_inr NUMERIC(12, 2) NOT NULL,
  collected_inr NUMERIC(12, 2) NOT NULL,
  variance_inr NUMERIC(12, 2) NOT NULL,
  notes TEXT,
  reconciled_by UUID REFERENCES users(id) ON DELETE SET NULL,
  reconciled_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

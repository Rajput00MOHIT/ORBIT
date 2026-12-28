-- Phase 2 & 3: Seller Settlements, Disputes & Store Staff PIN Login (0079)

CREATE TABLE IF NOT EXISTS seller_settlements (
  id UUID PRIMARY KEY,
  settlement_number VARCHAR(48) NOT NULL UNIQUE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  cycle_start DATE NOT NULL,
  cycle_end DATE NOT NULL,
  gross_gmv_inr NUMERIC(14, 2) NOT NULL DEFAULT 0,
  commission_inr NUMERIC(14, 2) NOT NULL DEFAULT 0,
  fees_inr NUMERIC(14, 2) NOT NULL DEFAULT 0,
  net_payout_inr NUMERIC(14, 2) NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'paid', 'disputed')),
  bank_reference VARCHAR(120),
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS seller_settlement_lines (
  id UUID PRIMARY KEY,
  settlement_id UUID REFERENCES seller_settlements(id) ON DELETE SET NULL,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  order_id UUID NOT NULL REFERENCES store_orders(id) ON DELETE CASCADE,
  order_line_id UUID NOT NULL REFERENCES store_order_lines(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  line_type VARCHAR(16) NOT NULL DEFAULT 'sale' CHECK (line_type IN ('sale', 'reversal')),
  gross_amount_inr NUMERIC(12, 2) NOT NULL,
  commission_pct NUMERIC(5, 2) NOT NULL,
  commission_amount_inr NUMERIC(12, 2) NOT NULL,
  net_amount_inr NUMERIC(12, 2) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS seller_disputes (
  id UUID PRIMARY KEY,
  settlement_id UUID NOT NULL REFERENCES seller_settlements(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'under_review', 'resolved', 'rejected')),
  resolution_note TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS store_staff_pins (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  pin_hash VARCHAR(64) NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, warehouse_id)
);

-- P05: Durable per-order-line split-bin/lot allocation tracking
-- Prevents reservation leaks & stock over/under-deduction when a single order line spans multiple bins/batches.
CREATE TABLE IF NOT EXISTS store_order_line_allocations (
  id UUID PRIMARY KEY,
  order_id UUID NOT NULL REFERENCES store_orders(id) ON DELETE CASCADE,
  order_line_id UUID NOT NULL REFERENCES store_order_lines(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  balance_id UUID NOT NULL REFERENCES inventory_balances(id),
  product_id UUID NOT NULL REFERENCES products(id),
  location_id UUID NOT NULL REFERENCES locations(id),
  batch_number TEXT,
  expiry_date DATE,
  reserved_qty INTEGER NOT NULL CHECK (reserved_qty > 0),
  fulfilled_qty INTEGER NOT NULL DEFAULT 0 CHECK (fulfilled_qty >= 0 AND fulfilled_qty <= reserved_qty),
  released_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sol_alloc_order_line
  ON store_order_line_allocations (order_line_id);

CREATE INDEX IF NOT EXISTS idx_sol_alloc_order_open
  ON store_order_line_allocations (order_id)
  WHERE released_at IS NULL;

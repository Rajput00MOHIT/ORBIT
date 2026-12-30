-- Performance indexes for high-frequency buyer catalog, serviceability, auth & order queries
CREATE INDEX IF NOT EXISTS idx_store_orders_wh_active_status
  ON store_orders (warehouse_id, status)
  WHERE status IN ('new', 'picking', 'packing', 'ready_for_dispatch', 'out_for_delivery');

CREATE INDEX IF NOT EXISTS idx_store_product_listings_wh_listed
  ON store_product_listings (warehouse_id, is_listed, product_id)
  WHERE is_listed = true;

CREATE INDEX IF NOT EXISTS idx_inventory_balances_wh_avail
  ON inventory_balances (warehouse_id, product_id, stock_state)
  WHERE stock_state = 'available';

CREATE INDEX IF NOT EXISTS idx_warehouses_active_city
  ON warehouses (status, is_paused, city)
  WHERE status = 'active' AND is_paused = false;

CREATE INDEX IF NOT EXISTS idx_pincodes_code_geo
  ON pincodes (code)
  WHERE lat IS NOT NULL AND lng IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_otp_challenges_phone_role_created
  ON otp_challenges (phone_hash, role, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_buyer_addresses_buyer_default
  ON buyer_addresses (buyer_id, is_default DESC, created_at DESC);

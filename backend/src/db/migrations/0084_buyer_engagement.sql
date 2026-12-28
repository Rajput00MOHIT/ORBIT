-- Migration 0084: Persistent Buyer Engagement (Wishlist, Reviews, Support Tickets, Notifications, Loyalty)

CREATE TABLE IF NOT EXISTS buyer_wishlists (
  buyer_id UUID NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (buyer_id, product_id)
);

CREATE TABLE IF NOT EXISTS buyer_product_reviews (
  id UUID PRIMARY KEY,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  buyer_id UUID NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
  author_name VARCHAR(120) NOT NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_buyer_product_reviews_product ON buyer_product_reviews(product_id, created_at DESC);

CREATE TABLE IF NOT EXISTS buyer_support_tickets (
  id UUID PRIMARY KEY,
  ticket_number VARCHAR(32) NOT NULL UNIQUE,
  buyer_id UUID NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
  order_id UUID REFERENCES store_orders(id) ON DELETE SET NULL,
  category VARCHAR(60) NOT NULL,
  subject VARCHAR(160) NOT NULL,
  description TEXT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'In Review', 'Resolved')),
  messages_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_buyer_support_tickets_buyer ON buyer_support_tickets(buyer_id, created_at DESC);

CREATE TABLE IF NOT EXISTS buyer_notifications (
  id UUID PRIMARY KEY,
  buyer_id UUID NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
  category VARCHAR(32) NOT NULL DEFAULT 'account',
  title VARCHAR(160) NOT NULL,
  body TEXT NOT NULL,
  target_order_id UUID REFERENCES store_orders(id) ON DELETE SET NULL,
  is_read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_buyer_notifications_buyer ON buyer_notifications(buyer_id, created_at DESC);

CREATE TABLE IF NOT EXISTS buyer_loyalty_ledger (
  id UUID PRIMARY KEY,
  buyer_id UUID NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
  order_id UUID REFERENCES store_orders(id) ON DELETE SET NULL,
  points_delta INTEGER NOT NULL,
  reason VARCHAR(160) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_buyer_loyalty_ledger_buyer ON buyer_loyalty_ledger(buyer_id, created_at DESC);

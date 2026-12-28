-- Phase 1: Commission Defaults & Versioned Seller Commission Contracts (0074)

CREATE TABLE IF NOT EXISTS commission_defaults (
  id UUID PRIMARY KEY,
  category_id UUID NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  commission_pct NUMERIC(5, 2) NOT NULL CHECK (commission_pct >= 0 AND commission_pct <= 50),
  effective_from DATE NOT NULL DEFAULT CURRENT_DATE,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (category_id)
);

INSERT INTO commission_defaults (id, category_id, commission_pct)
VALUES
  ('00000000-0000-4000-8000-000000002001', '00000000-0000-4000-8000-000000001001', 8.00),
  ('00000000-0000-4000-8000-000000002002', '00000000-0000-4000-8000-000000001004', 15.00),
  ('00000000-0000-4000-8000-000000002003', '00000000-0000-4000-8000-000000001007', 12.00)
ON CONFLICT (category_id) DO NOTHING;

-- Allow seller-level commission contracts where warehouse_id is NULL
ALTER TABLE client_contracts DROP CONSTRAINT IF EXISTS fk_contract_allocation;
ALTER TABLE client_contracts ALTER COLUMN warehouse_id DROP NOT NULL;

ALTER TABLE client_contracts
  ADD COLUMN IF NOT EXISTS contract_kind VARCHAR(24) NOT NULL DEFAULT '3pl_storage' CHECK (contract_kind IN ('3pl_storage', 'commission')),
  ADD COLUMN IF NOT EXISTS auto_renew BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS payout_cycle VARCHAR(24) NOT NULL DEFAULT 'weekly' CHECK (payout_cycle IN ('weekly', 'fortnightly')),
  ADD COLUMN IF NOT EXISTS payment_terms_days INTEGER NOT NULL DEFAULT 2 CHECK (payment_terms_days >= 0),
  ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS accepted_by VARCHAR(120),
  ADD COLUMN IF NOT EXISTS accepted_ip VARCHAR(64),
  ADD COLUMN IF NOT EXISTS signed_file_id UUID REFERENCES stored_files(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS contract_commission_rates (
  id UUID PRIMARY KEY,
  contract_id UUID NOT NULL REFERENCES client_contracts(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  commission_pct NUMERIC(5, 2) NOT NULL CHECK (commission_pct >= 0 AND commission_pct <= 50),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (contract_id, category_id)
);

CREATE TABLE IF NOT EXISTS contract_fees (
  id UUID PRIMARY KEY,
  contract_id UUID NOT NULL REFERENCES client_contracts(id) ON DELETE CASCADE,
  fee_type VARCHAR(32) NOT NULL CHECK (fee_type IN ('listing_per_sku', 'storage_per_bay_month', 'handling_per_line')),
  amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
  unit VARCHAR(32) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (contract_id, fee_type)
);

CREATE INDEX IF NOT EXISTS idx_contract_commission_rates_contract ON contract_commission_rates (contract_id);
CREATE INDEX IF NOT EXISTS idx_client_contracts_seller_kind ON client_contracts (client_id, contract_kind, effective_date DESC, version DESC);

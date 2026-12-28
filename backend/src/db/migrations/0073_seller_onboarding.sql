-- Phase 1: Seller Onboarding, Invitations, Documents, Categories & Waitlist (0073)

ALTER TABLE clients
  ADD COLUMN IF NOT EXISTS brand_names TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS company_type VARCHAR(32) CHECK (company_type IS NULL OR company_type IN ('proprietorship', 'partnership', 'llp', 'pvt_ltd', 'other')),
  ADD COLUMN IF NOT EXISTS gstin VARCHAR(15),
  ADD COLUMN IF NOT EXISTS pan VARCHAR(10),
  ADD COLUMN IF NOT EXISTS fssai_number VARCHAR(20),
  ADD COLUMN IF NOT EXISTS fssai_expiry DATE,
  ADD COLUMN IF NOT EXISTS signatory VARCHAR(120),
  ADD COLUMN IF NOT EXISTS onboarding_status VARCHAR(32) NOT NULL DEFAULT 'draft' CHECK (onboarding_status IN ('draft', 'submitted', 'under_review', 'changes_requested', 'approved', 'rejected')),
  ADD COLUMN IF NOT EXISTS is_trusted BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS bank_account_holder VARCHAR(120),
  ADD COLUMN IF NOT EXISTS bank_account_enc TEXT,
  ADD COLUMN IF NOT EXISTS bank_account_masked VARCHAR(32),
  ADD COLUMN IF NOT EXISTS ifsc VARCHAR(16),
  ADD COLUMN IF NOT EXISTS bank_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS review_comments JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS seller_invites (
  id UUID PRIMARY KEY,
  token_hash VARCHAR(64) NOT NULL UNIQUE,
  invite_code VARCHAR(32) NOT NULL UNIQUE,
  seller_id UUID REFERENCES clients(id) ON DELETE SET NULL,
  company_name VARCHAR(160),
  contact_name VARCHAR(120),
  email VARCHAR(160),
  phone VARCHAR(32),
  prefill JSONB NOT NULL DEFAULT '{}'::jsonb,
  draft_steps JSONB NOT NULL DEFAULT '{}'::jsonb,
  status VARCHAR(32) NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'started', 'submitted', 'under_review', 'approved', 'rejected', 'changes_requested', 'expired', 'revoked')),
  expires_at TIMESTAMPTZ NOT NULL,
  submitted_at TIMESTAMPTZ,
  reminder_day2_sent_at TIMESTAMPTZ,
  reminder_day5_sent_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_seller_invites_status ON seller_invites (status, expires_at);

CREATE TABLE IF NOT EXISTS seller_documents (
  id UUID PRIMARY KEY,
  seller_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  doc_type VARCHAR(48) NOT NULL CHECK (doc_type IN ('gst_certificate', 'pan_card', 'fssai_licence', 'cancelled_cheque', 'brand_authorisation', 'trademark')),
  file_id UUID REFERENCES stored_files(id) ON DELETE SET NULL,
  file_name VARCHAR(255),
  status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'changes_requested')),
  review_comment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (seller_id, doc_type)
);

CREATE TABLE IF NOT EXISTS seller_categories (
  seller_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (seller_id, category_id)
);

CREATE TABLE IF NOT EXISTS waitlist (
  id UUID PRIMARY KEY,
  phone_hash VARCHAR(64) NOT NULL,
  phone_masked VARCHAR(24) NOT NULL,
  pincode VARCHAR(12) NOT NULL,
  city VARCHAR(80),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (phone_hash, pincode)
);

CREATE INDEX IF NOT EXISTS idx_waitlist_pincode ON waitlist (pincode, created_at DESC);

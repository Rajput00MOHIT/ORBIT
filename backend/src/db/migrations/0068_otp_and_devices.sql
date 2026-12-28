-- Phase 0: Mobile OTP Challenges, JWT Refresh Tokens, Devices, and Baseline Buyer Governance Table

CREATE TABLE IF NOT EXISTS buyers (
  id UUID PRIMARY KEY,
  phone_hash VARCHAR(64) NOT NULL UNIQUE,
  phone_masked VARCHAR(24) NOT NULL,
  phone_enc TEXT NOT NULL,
  name VARCHAR(120),
  email VARCHAR(255),
  status VARCHAR(24) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'blocked', 'deletion_pending', 'deleted')),
  blocked_reason TEXT,
  blocked_at TIMESTAMPTZ,
  blocked_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_buyers_status ON buyers (status, created_at DESC);

CREATE TABLE IF NOT EXISTS otp_challenges (
  id UUID PRIMARY KEY,
  phone_hash VARCHAR(64) NOT NULL,
  phone_masked VARCHAR(24) NOT NULL,
  role VARCHAR(24) NOT NULL CHECK (role IN ('buyer', 'rider')),
  code_hash VARCHAR(64) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_otp_challenges_phone ON otp_challenges (phone_hash, role, created_at DESC);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id UUID PRIMARY KEY,
  subject_id UUID NOT NULL,
  role VARCHAR(24) NOT NULL CHECK (role IN ('buyer', 'rider')),
  token_hash VARCHAR(64) NOT NULL UNIQUE,
  device_id UUID,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_subject ON refresh_tokens (subject_id, role, expires_at);

CREATE TABLE IF NOT EXISTS devices (
  id UUID PRIMARY KEY,
  subject_id UUID NOT NULL,
  role VARCHAR(48) NOT NULL,
  push_token TEXT,
  platform VARCHAR(24) NOT NULL CHECK (platform IN ('android', 'ios', 'web', 'handheld')),
  device_label VARCHAR(120),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_devices_subject ON devices (subject_id, role);

-- Phase 0: Platform Roles, Scopes, Governance Actions, and Audit Log Extensions

-- 1. Migrate legacy user_roles to WKQC canonical roles safely (avoiding PK collisions when roles merge)
ALTER TABLE user_roles DROP CONSTRAINT IF EXISTS chk_user_roles_valid;

INSERT INTO user_roles (user_id, role, assigned_by, created_at)
SELECT
  ur.user_id,
  CASE ur.role
    WHEN 'warehouse_admin' THEN 'super_admin'
    WHEN 'warehouse_owner' THEN 'super_admin'
    WHEN 'warehouse_manager' THEN 'store_manager'
    WHEN 'finance_manager' THEN 'finance_admin'
    WHEN 'operations_supervisor' THEN 'store_manager'
    WHEN 'inventory_controller' THEN 'store_manager'
    WHEN 'receiving_operator' THEN 'store_receiver'
    WHEN 'picking_operator' THEN 'store_picker_packer'
    WHEN 'viewer' THEN 'master_data_admin'
    WHEN 'client_user' THEN 'seller_owner'
    ELSE ur.role
  END AS mapped_role,
  ur.assigned_by,
  ur.created_at
FROM user_roles ur
WHERE ur.role IN (
  'warehouse_admin',
  'warehouse_owner',
  'warehouse_manager',
  'finance_manager',
  'operations_supervisor',
  'inventory_controller',
  'receiving_operator',
  'picking_operator',
  'viewer',
  'client_user'
)
ON CONFLICT (user_id, role) DO NOTHING;

DELETE FROM user_roles
WHERE role IN (
  'warehouse_admin',
  'warehouse_owner',
  'warehouse_manager',
  'finance_manager',
  'operations_supervisor',
  'inventory_controller',
  'receiving_operator',
  'picking_operator',
  'viewer',
  'client_user'
);

ALTER TABLE user_roles ADD CONSTRAINT chk_user_roles_valid CHECK (
  role IN (
    'super_admin',
    'master_data_admin',
    'finance_admin',
    'seller_owner',
    'seller_staff',
    'store_manager',
    'store_receiver',
    'store_picker_packer',
    'rider',
    'buyer'
  )
);

-- 2. Seller scope view over user_client_scopes + user fields for MDA region assignment
CREATE OR REPLACE VIEW user_seller_scopes AS
SELECT
  id,
  user_id,
  client_id AS seller_id,
  client_role AS seller_role,
  is_active,
  assigned_by,
  created_at,
  updated_at
FROM user_client_scopes;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS assigned_cities TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS is_read_only BOOLEAN NOT NULL DEFAULT false;

-- 3. Extend audit_logs to support platform-wide (non-warehouse) entries and actor IP
ALTER TABLE audit_logs
  ALTER COLUMN warehouse_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS actor_ip VARCHAR(64);

CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs (entity_type, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs (actor_id, created_at DESC);

-- 4. Governance actions table (BRL-0.01 - BRL-0.03)
CREATE TABLE IF NOT EXISTS governance_actions (
  id UUID PRIMARY KEY,
  actor_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  actor_role VARCHAR(48) NOT NULL,
  actor_ip VARCHAR(64),
  target_type VARCHAR(32) NOT NULL CHECK (target_type IN ('seller', 'buyer', 'store', 'mda', 'setting')),
  target_id UUID NOT NULL,
  action VARCHAR(48) NOT NULL,
  reason TEXT NOT NULL,
  before_status VARCHAR(48),
  after_status VARCHAR(48),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_governance_actions_target ON governance_actions (target_type, target_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_governance_actions_actor ON governance_actions (actor_id, created_at DESC);

-- 5. Extend clients (sellers) and warehouses (stores) for Phase 0 governance
ALTER TABLE clients DROP CONSTRAINT IF EXISTS chk_clients_status;
ALTER TABLE clients ADD CONSTRAINT chk_clients_status CHECK (
  status IN ('onboarding', 'active', 'suspended', 'rejected', 'offboarded')
);

ALTER TABLE clients
  ADD COLUMN IF NOT EXISTS governance_reason TEXT,
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS suspended_by UUID REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE warehouses
  ADD COLUMN IF NOT EXISTS is_paused BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS pause_reason TEXT,
  ADD COLUMN IF NOT EXISTS pause_until TIMESTAMPTZ;

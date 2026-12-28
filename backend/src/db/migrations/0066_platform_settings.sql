-- Phase 0: Versioned Platform Settings, Label Sizes (50x25mm, 100x50mm), and Notification Templates

CREATE TABLE IF NOT EXISTS platform_settings (
  id UUID PRIMARY KEY,
  setting_key VARCHAR(64) NOT NULL,
  value JSONB NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  effective_from TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_platform_settings_key_version UNIQUE (setting_key, version)
);

CREATE INDEX IF NOT EXISTS idx_platform_settings_key_latest
  ON platform_settings (setting_key, version DESC);

INSERT INTO platform_settings (id, setting_key, value, version, reason)
VALUES
  ('00000000-0000-4000-8000-000000000101', 'delivery_fee_rule', '{"mode":"distance_tiered","baseFeeInr":25,"freeAboveInr":499,"tiers":[{"maxKm":2,"feeInr":15},{"maxKm":5,"feeInr":25}]}'::jsonb, 1, 'Initial Phase 0 baseline'),
  ('00000000-0000-4000-8000-000000000102', 'min_order_value', '{"amountInr":99}'::jsonb, 1, 'Initial Phase 0 baseline'),
  ('00000000-0000-4000-8000-000000000103', 'small_cart_fee', '{"feeInr":15,"thresholdInr":149}'::jsonb, 1, 'Initial Phase 0 baseline'),
  ('00000000-0000-4000-8000-000000000104', 'handling_fee', '{"feeInr":5}'::jsonb, 1, 'Initial Phase 0 baseline'),
  ('00000000-0000-4000-8000-000000000105', 'cancellation_window_seconds', '{"seconds":120}'::jsonb, 1, 'Initial Phase 0 baseline'),
  ('00000000-0000-4000-8000-000000000106', 'cod_policy', '{"enabledCities":["BLR","MUM","DEL"],"maxAmountInr":2000}'::jsonb, 1, 'Initial Phase 0 baseline'),
  ('00000000-0000-4000-8000-000000000107', 'payout_cycle', '{"cycle":"weekly","settlementDay":"monday","returnWindowHours":48,"paymentTermsDays":2}'::jsonb, 1, 'Initial Phase 0 baseline'),
  ('00000000-0000-4000-8000-000000000108', 'default_sla_minutes', '{"minutes":15,"pickPackTargetMinutes":4}'::jsonb, 1, 'Initial Phase 0 baseline'),
  ('00000000-0000-4000-8000-000000000109', 'tax_rates', '{"commissionGstPct":18,"tcsPct":1,"tdsPct":1}'::jsonb, 1, 'Initial Phase 0 baseline')
ON CONFLICT (setting_key, version) DO NOTHING;

-- Extend label_templates & label_print_logs for WKQC 50x25mm unit sticker and 100x50mm location label + pdf format
ALTER TABLE label_templates DROP CONSTRAINT IF EXISTS label_templates_entity_type_check;
ALTER TABLE label_templates ADD CONSTRAINT label_templates_entity_type_check
  CHECK (entity_type IN ('location', 'product', 'package', 'equipment', 'gate_pass', 'unit_sticker'));

ALTER TABLE label_templates DROP CONSTRAINT IF EXISTS label_templates_label_size_check;
ALTER TABLE label_templates ADD CONSTRAINT label_templates_label_size_check
  CHECK (label_size IN ('4x6', '4x2', '2x1', '50x25mm', '100x50mm'));

ALTER TABLE label_templates DROP CONSTRAINT IF EXISTS label_templates_format_check;
ALTER TABLE label_templates ADD CONSTRAINT label_templates_format_check
  CHECK (format IN ('svg', 'zpl', 'html', 'pdf'));

ALTER TABLE label_print_logs DROP CONSTRAINT IF EXISTS label_print_logs_entity_type_check;
ALTER TABLE label_print_logs ADD CONSTRAINT label_print_logs_entity_type_check
  CHECK (entity_type IN ('location', 'product', 'package', 'equipment', 'gate_pass', 'unit_sticker'));

ALTER TABLE label_print_logs DROP CONSTRAINT IF EXISTS label_print_logs_label_size_check;
ALTER TABLE label_print_logs ADD CONSTRAINT label_print_logs_label_size_check
  CHECK (label_size IN ('4x6', '4x2', '2x1', '50x25mm', '100x50mm'));

ALTER TABLE label_print_logs DROP CONSTRAINT IF EXISTS label_print_logs_format_check;
ALTER TABLE label_print_logs ADD CONSTRAINT label_print_logs_format_check
  CHECK (format IN ('svg', 'zpl', 'html', 'pdf'));

INSERT INTO label_templates (id, warehouse_id, name, code, entity_type, label_size, format, content_template, is_default, is_active)
VALUES
  (
    '00000000-0000-4000-8000-000000000008',
    NULL,
    'Dark Store Unit Sticker (50x25mm)',
    'SYS-UNIT-50X25MM',
    'unit_sticker',
    '50x25mm',
    'zpl',
    '{"title":"{{productName}}","barcode":"{{unitId}}","mrp":"{{mrp}}","expiry":"{{expiryDate}}","zone":"{{zoneType}}","location":"{{suggestedLocationCode}}"}',
    true,
    true
  ),
  (
    '00000000-0000-4000-8000-000000000009',
    NULL,
    'Dark Store Location Bin Label (100x50mm)',
    'SYS-LOC-100X50MM',
    'location',
    '100x50mm',
    'zpl',
    '{"title":"{{locationCode}}","barcode":"{{barcodeValue}}","qr":"{{qrPayload}}","zone":"{{zoneCode}}"}',
    false,
    true
  )
ON CONFLICT DO NOTHING;

-- Extend notification_templates & outbox for whatsapp channel
ALTER TABLE notification_templates DROP CONSTRAINT IF EXISTS notification_templates_channel_check;
ALTER TABLE notification_templates ADD CONSTRAINT notification_templates_channel_check
  CHECK (channel IN ('in_app', 'email', 'sms', 'whatsapp', 'push'));

ALTER TABLE notification_preferences DROP CONSTRAINT IF EXISTS notification_preferences_channel_check;
ALTER TABLE notification_preferences ADD CONSTRAINT notification_preferences_channel_check
  CHECK (channel IN ('in_app', 'email', 'sms', 'whatsapp', 'push'));

ALTER TABLE notification_outbox DROP CONSTRAINT IF EXISTS notification_outbox_channel_check;
ALTER TABLE notification_outbox ADD CONSTRAINT notification_outbox_channel_check
  CHECK (channel IN ('in_app', 'email', 'sms', 'whatsapp', 'push'));

INSERT INTO notification_templates (id, event_type, channel, subject_template, body_template, is_active)
VALUES
  ('00000000-0000-4000-8000-000000000201', 'mda.invited', 'email', 'Your Warehouse Kinetics Master Data Admin Account', 'Welcome {{fullName}}. Activate your MDA account here: {{actionUrl}}', true),
  ('00000000-0000-4000-8000-000000000202', 'auth.otp', 'sms', NULL, 'Your Warehouse Kinetics verification OTP is {{otp}}. Valid for 5 minutes.', true),
  ('00000000-0000-4000-8000-000000000203', 'seller.governance_changed', 'email', 'Seller Account Status Updated: {{status}}', 'Your seller account status changed to {{status}}. Reason: {{reason}}', true),
  ('00000000-0000-4000-8000-000000000204', 'seller.invite_sent', 'whatsapp', NULL, 'You are invited to sell on Warehouse Kinetics Quick Commerce. Complete onboarding: {{inviteUrl}}', true),
  ('00000000-0000-4000-8000-000000000205', 'order.status_changed', 'push', 'Order {{orderNumber}} Update', 'Your order is now {{status}}.', true)
ON CONFLICT (event_type, channel) DO NOTHING;

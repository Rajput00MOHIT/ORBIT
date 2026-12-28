-- Phase 0: Disable 3PL-only scheduled jobs (no operational data dropped)

UPDATE scheduled_jobs
SET enabled = false, updated_at = NOW()
WHERE job_key IN (
  'gate.dwell_alerts',
  'wh07.replenishment_scan',
  'wh13.storage_snapshot',
  'carrier.tracking_sync',
  'vas.work_order_sla'
);

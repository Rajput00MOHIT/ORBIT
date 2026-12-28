-- WKQC Phase 0-3 Scheduled Jobs (0080)

INSERT INTO scheduled_jobs (job_key, description, interval_ms, enabled, next_run_at)
VALUES
  ('inventory.expiry_sweep', 'Sweep expired batches in inventory_balances and count near-expiry stock', 86400000, true, NOW() + INTERVAL '5 minutes'),
  ('inventory.velocity_refresh', 'Refresh 14-day SKU velocity and ABC classification from store orders', 86400000, true, NOW() + INTERVAL '10 minutes'),
  ('counts.generate_tasks', 'Generate daily ABC cycle-count tasks for fast-moving A items', 86400000, true, NOW() + INTERVAL '15 minutes'),
  ('sellers.fssai_expiry', 'Switch off food store listings for sellers with expired FSSAI licence', 86400000, true, NOW() + INTERVAL '20 minutes'),
  ('contracts.expiry_alerts', 'Check active seller contracts expiring within 30, 15, or 3 days', 86400000, true, NOW() + INTERVAL '25 minutes'),
  ('invites.reminders', 'Identify pending seller invites at 2 and 5 days for reminder dispatch', 86400000, true, NOW() + INTERVAL '30 minutes'),
  ('commission.settlement_run', 'Weekly aggregation of delivered store order lines into seller settlements', 604800000, true, NOW() + INTERVAL '1 hour')
ON CONFLICT (job_key) DO NOTHING;

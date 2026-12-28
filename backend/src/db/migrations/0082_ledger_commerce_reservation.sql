-- Allow buyer/system commerce reservations in inventory_ledger_entries (0082)

ALTER TABLE inventory_ledger_entries
  ALTER COLUMN actor_id DROP NOT NULL;

ALTER TABLE inventory_ledger_entries
  DROP CONSTRAINT IF EXISTS chk_inv_ledger_type;

ALTER TABLE inventory_ledger_entries
  ADD CONSTRAINT chk_inv_ledger_type CHECK (
    movement_type IN (
      'putaway_receipt',
      'state_transfer_out',
      'state_transfer_in',
      'adjustment_in',
      'adjustment_out',
      'cycle_count_variance_in',
      'cycle_count_variance_out',
      'reconciliation_adjustment',
      'reversal',
      'reservation_hold',
      'reservation_release'
    )
  ) NOT VALID;

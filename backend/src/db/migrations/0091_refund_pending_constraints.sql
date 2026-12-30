-- P11: Allow 'refund_pending' in store_orders.payment_status and payments.status
-- Fixes SQLSTATE 23514 when recording durable pending refund obligations awaiting provider confirmation.
ALTER TABLE store_orders
  DROP CONSTRAINT IF EXISTS store_orders_payment_status_check,
  ADD CONSTRAINT store_orders_payment_status_check CHECK (
    payment_status IN (
      'pending',
      'paid',
      'cod_pending',
      'collected',
      'partially_collected',
      'refund_pending',
      'refunded'
    )
  );

ALTER TABLE payments
  DROP CONSTRAINT IF EXISTS payments_status_check,
  ADD CONSTRAINT payments_status_check CHECK (
    status IN (
      'created',
      'authorized',
      'captured',
      'failed',
      'refund_pending',
      'refunded'
    )
  );

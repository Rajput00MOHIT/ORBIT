-- The delivery finalizer records a short COD payment separately from full collection.
ALTER TABLE store_orders
  DROP CONSTRAINT store_orders_payment_status_check,
  ADD CONSTRAINT store_orders_payment_status_check CHECK (
    payment_status IN ('pending', 'paid', 'cod_pending', 'collected', 'refunded', 'partially_collected')
  );

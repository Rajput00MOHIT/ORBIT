import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { expect, it } from 'vitest';
import { runMigrations } from '../src/db/migrator.js';
import { finalizeOrderDelivery } from '../src/modules/commerce/delivery-finalizer.js';

it.skipIf(!process.env.DATABASE_URL)(
  'persists short COD once and preserves the remaining balance on replay',
  async () => {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    const wh = randomUUID();
    const orderId = randomUUID();
    const actorId = randomUUID();
    try {
      await runMigrations(pool);
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const tx = { transactionId: randomUUID(), query: client.query.bind(client) };
        await client.query(
          `INSERT INTO warehouses
        (id, code, name, warehouse_type, working_days, address_line1, city, state, postal_code)
        VALUES ($1,$2,'Test outlet','dark_store','[]','Test','Indore','MP','452001')`,
          [wh, wh],
        );
        await client.query(
          `INSERT INTO store_orders
        (id, order_number, warehouse_id, status, payment_mode, payment_status, total_inr, bag_count, bags_scanned)
        VALUES ($1,$2,$3,'out_for_delivery','cod','cod_pending',500,1,1)`,
          [orderId, orderId, wh],
        );
        const input = { orderId, actorId, actorType: 'staff' as const, codCollectedInr: 400 };
        expect(await finalizeOrderDelivery(tx, input)).toMatchObject({
          paymentStatus: 'partially_collected',
          shortfallInr: 100,
          alreadyDelivered: false,
        });
        expect(await finalizeOrderDelivery(tx, input)).toMatchObject({
          paymentStatus: 'partially_collected',
          shortfallInr: 100,
          alreadyDelivered: true,
        });
        const result = await client.query(
          `SELECT count(*)::int AS n FROM order_status_events WHERE order_id=$1 AND to_status='delivered'`,
          [orderId],
        );
        expect(result.rows[0].n).toBe(1);
      } finally {
        await client.query('ROLLBACK');
        client.release();
      }
    } finally {
      await pool.end();
    }
  },
  30000,
);

import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { withTransaction, type DbPool } from '../../db/connection.js';
import { AppError } from '../../utils/errors.js';
import { buyerOrderBus, CommerceService } from '../commerce/commerce.service.js';
import { storeOrderBus } from '../store/store.service.js';

export class PaymentsService {
  private readonly commerce: CommerceService;

  constructor(
    private readonly pool: DbPool | null,
    private readonly webhookSecret: string | undefined,
    jwtSecret: string,
  ) {
    this.commerce = new CommerceService(pool, jwtSecret);
  }

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({ statusCode: 503, code: 'SERVICE_UNAVAILABLE', message: 'Database is not configured.' });
    }
    return this.pool;
  }

  public verifyRazorpaySignature(rawBody: string, signature: string | undefined): void {
    if (!this.webhookSecret) return; // Allow unsigned webhooks only when secret is not configured in dev
    if (!signature) {
      throw new AppError({ statusCode: 401, code: 'AUTHENTICATION_REQUIRED', message: 'Missing Razorpay signature.' });
    }
    const expected = createHmac('sha256', this.webhookSecret).update(rawBody).digest('hex');
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(signature.trim(), 'utf8');
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new AppError({ statusCode: 401, code: 'AUTHENTICATION_REQUIRED', message: 'Invalid Razorpay signature.' });
    }
  }

  public async processRazorpayEvent(params: {
    eventId: string;
    eventType: string;
    gatewayOrderId: string;
    gatewayPaymentId?: string | undefined;
    payload: Record<string, unknown>;
  }) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      // Deduplicate webhook events
      const dedupe = await tx.query(
        `INSERT INTO webhook_events (id, gateway, event_id, event_type, payload)
         VALUES ($1,'razorpay',$2,$3,$4::jsonb)
         ON CONFLICT (gateway, event_id) DO NOTHING
         RETURNING id`,
        [randomUUID(), params.eventId, params.eventType, JSON.stringify(params.payload)],
      );
      if (!dedupe.rows[0]) {
        return { duplicate: true, eventId: params.eventId };
      }

      const payRes = await tx.query<{
        id: string;
        order_id: string;
        buyer_id: string;
        amount_inr: string;
        status: string;
      }>(
        `SELECT id, order_id, buyer_id, amount_inr::text, status
         FROM payments WHERE gateway = 'razorpay' AND gateway_order_id = $1 FOR UPDATE`,
        [params.gatewayOrderId],
      );
      const payment = payRes.rows[0];
      if (!payment) {
        return { ignored: true, reason: 'Payment order not found' };
      }

      const ordRes = await tx.query<{
        id: string;
        order_number: string;
        warehouse_id: string;
        status: string;
      }>(`SELECT id, order_number, warehouse_id, status FROM store_orders WHERE id = $1 FOR UPDATE`, [payment.order_id]);
      const order = ordRes.rows[0]!;

      if (params.eventType === 'payment.failed') {
        await tx.query(
          `UPDATE payments SET status = 'failed', gateway_payment_id = COALESCE($2, gateway_payment_id), updated_at = NOW() WHERE id = $1`,
          [payment.id, params.gatewayPaymentId ?? null],
        );
        if (order.status === 'pending_payment') {
          await tx.query(`UPDATE store_orders SET status = 'payment_failed', updated_at = NOW() WHERE id = $1`, [order.id]);
          await tx.query(
            `INSERT INTO order_status_events (id, order_id, from_status, to_status, actor_type, note)
             VALUES ($1,$2,'pending_payment','payment_failed','system','Payment failed')`,
            [randomUUID(), order.id],
          );
          buyerOrderBus.emit(`order:${order.id}`, { type: 'order.status', orderId: order.id, status: 'payment_failed' });
        }
        return { status: 'payment_failed', orderId: order.id };
      }

      if (params.eventType === 'payment.captured' || params.eventType === 'order.paid') {
        if (payment.status === 'captured') {
          return { duplicate: true, orderId: order.id, status: order.status };
        }

        const linesRes = await tx.query<{ id: string; product_id: string; qty_ordered: number }>(
          `SELECT id, product_id, qty_ordered FROM store_order_lines WHERE order_id = $1`,
          [order.id],
        );
        const reserved = await this.commerce.reserveOrderStockFefo(
          tx,
          order.warehouse_id,
          order.id,
          linesRes.rows.map((l) => ({ lineId: l.id, productId: l.product_id, qty: l.qty_ordered })),
        );

        if (!reserved) {
          // P11: Out of stock under concurrent checkout -> record durable pending refund obligation (NEVER mark refunded without provider confirmation)
          await tx.query(
            `UPDATE payments SET status = 'refund_pending', gateway_payment_id = COALESCE($2, gateway_payment_id), updated_at = NOW() WHERE id = $1`,
            [payment.id, params.gatewayPaymentId ?? null],
          );
          await tx.query(
            `UPDATE store_orders SET status = 'payment_failed', payment_status = 'refund_pending', cancel_reason = 'Item went out of stock during payment — refund awaiting provider confirmation', updated_at = NOW() WHERE id = $1`,
            [order.id],
          );
          await tx.query(
            `INSERT INTO refunds (id, payment_id, order_id, buyer_id, amount_inr, reason, mode, status)
             VALUES ($1,$2,$3,$4,$5,'Out of stock during concurrent checkout','source','pending')`,
            [randomUUID(), payment.id, order.id, payment.buyer_id, Number(payment.amount_inr)],
          );
          buyerOrderBus.emit(`order:${order.id}`, { type: 'order.status', orderId: order.id, status: 'payment_failed' });
          return { status: 'payment_failed_refund_pending', orderId: order.id };
        }

        await tx.query(
          `UPDATE payments SET status = 'captured', gateway_payment_id = COALESCE($2, gateway_payment_id), updated_at = NOW() WHERE id = $1`,
          [payment.id, params.gatewayPaymentId ?? null],
        );
        await tx.query(
          `UPDATE store_orders SET status = 'new', payment_status = 'paid', updated_at = NOW() WHERE id = $1`,
          [order.id],
        );
        await tx.query(
          `INSERT INTO order_status_events (id, order_id, from_status, to_status, actor_type, note)
           VALUES ($1,$2,'pending_payment','new','system','Payment captured')`,
          [randomUUID(), order.id],
        );
        await tx.query(`DELETE FROM cart_items WHERE cart_id IN (SELECT id FROM carts WHERE buyer_id = $1)`, [payment.buyer_id]);

        storeOrderBus.emit(`store:${order.warehouse_id}`, { type: 'order.created', orderId: order.id, orderNumber: order.order_number });
        buyerOrderBus.emit(`order:${order.id}`, { type: 'order.status', orderId: order.id, status: 'new' });
        return { status: 'placed', orderId: order.id };
      }

      return { ignored: true, eventType: params.eventType };
    });
  }
}

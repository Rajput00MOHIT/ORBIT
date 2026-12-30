import { randomUUID } from 'node:crypto';
import type { TransactionContext } from '../../db/connection.js';
import { AppError } from '../../utils/errors.js';

export interface FinalizeDeliveryInput {
  orderId: string;
  actorType: 'rider' | 'staff';
  actorId: string;
  codCollectedInr?: number | undefined;
  proofFileId?: string | undefined;
  expectedRiderId?: string | undefined;
}

export interface FinalizeDeliveryResult {
  orderId: string;
  warehouseId: string;
  status: 'delivered';
  codCollectedInr: number;
  shortfallInr: number;
  paymentStatus: string;
  fulfilledUnits: number;
  settlementLinesCreated: number;
  alreadyDelivered: boolean;
}

/**
 * Canonical single-source delivery finalizer shared by BOTH
 * Store Floor (`POST /api/v1/store/orders/:id/deliver`) and
 * Rider App (`POST /api/v1/rider/deliveries/:id/deliver`).
 *
 * Guarantees:
 * - Strictly idempotent under concurrent/repeated retries (FOR UPDATE + status guard)
 * - Releases all remaining inventory holds (qty_ordered)
 * - Deducts on-hand ONLY by physically verified fulfilled qty (qty_packed ?? qty_picked)
 * - Zero deduction & zero settlement for unavailable/cancelled lines
 * - Posts immutable seller_settlement_lines once per fulfilled order line
 * - Exact COD validation (prepaid forced to 0, shortfall sets partially_collected)
 */
export async function finalizeOrderDelivery(
  tx: TransactionContext,
  input: FinalizeDeliveryInput,
): Promise<FinalizeDeliveryResult> {
  const oRes = await tx.query<{
    id: string;
    warehouse_id: string;
    assigned_rider_id: string | null;
    status: string;
    bag_count: number;
    bags_scanned: number;
    payment_mode: string;
    payment_status: string;
    total_inr: string;
    cod_collected_inr: string | null;
  }>(
    `SELECT id, warehouse_id, assigned_rider_id, status, bag_count, bags_scanned,
            payment_mode, payment_status, total_inr::text, cod_collected_inr::text
     FROM store_orders
     WHERE id = $1
     FOR UPDATE`,
    [input.orderId],
  );
  const order = oRes.rows[0];
  if (!order) {
    throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Order not found.' });
  }
  if (input.expectedRiderId && order.assigned_rider_id !== input.expectedRiderId) {
    throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Assigned order not found.' });
  }

  // Idempotent replay: return recorded result without double-posting stock, settlement, or cash
  if (order.status === 'delivered') {
    const recordedCod = Math.round(Number(order.cod_collected_inr ?? 0) * 100) / 100;
    const expectedTotal = Math.round(Number(order.total_inr) * 100) / 100;
    return {
      orderId: order.id,
      warehouseId: order.warehouse_id,
      status: 'delivered',
      codCollectedInr: recordedCod,
      shortfallInr:
        order.payment_mode === 'cod' ? Math.max(0, Math.round((expectedTotal - recordedCod) * 100) / 100) : 0,
      paymentStatus: order.payment_status,
      fulfilledUnits: 0,
      settlementLinesCreated: 0,
      alreadyDelivered: true,
    };
  }

  // BC05: Require completed handover (out_for_delivery) and all distinct bags scanned before ordinary delivery
  if (order.status !== 'out_for_delivery') {
    throw new AppError({
      statusCode: 409,
      code: 'CONFLICT',
      message: `Order in status '${order.status}' cannot be delivered. Complete bag handover first.`,
    });
  }
  const requiredBags = Math.max(1, Number(order.bag_count ?? 1));
  if (Number(order.bags_scanned ?? 0) < requiredBags) {
    throw new AppError({
      statusCode: 409,
      code: 'CONFLICT',
      message: `Incomplete bag handover (${order.bags_scanned ?? 0}/${requiredBags} scanned). Scan all bags before delivery.`,
    });
  }

  const expectedTotal = Math.round(Number(order.total_inr) * 100) / 100;
  let actualCod = 0;
  if (order.payment_mode === 'cod') {
    if (input.codCollectedInr === undefined || input.codCollectedInr === null) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: `Explicit COD cash amount is required (due ₹${expectedTotal.toFixed(2)}).`,
      });
    }
    actualCod = Math.round(Number(input.codCollectedInr) * 100) / 100;
    if (Number.isNaN(actualCod) || actualCod < 0 || actualCod > expectedTotal) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: `COD collected must be between ₹0 and ₹${expectedTotal.toFixed(2)}.`,
      });
    }
  }

  const shortfallInr =
    order.payment_mode === 'cod' ? Math.max(0, Math.round((expectedTotal - actualCod) * 100) / 100) : 0;
  const nextPaymentStatus =
    order.payment_mode !== 'cod'
      ? order.payment_status
      : shortfallInr > 0
        ? 'partially_collected'
        : 'collected';

  // Fetch all order lines under lock
  const linesRes = await tx.query<{
    id: string;
    client_id: string;
    product_id: string;
    location_id: string | null;
    batch_number: string | null;
    status: string;
    qty_ordered: number;
    qty_picked: number | null;
    qty_packed: number | null;
    unit_price_inr: string;
    commission_pct: string;
    commission_amount_inr: string;
  }>(
    `SELECT id, client_id, product_id, location_id, batch_number, status,
            qty_ordered, qty_picked, qty_packed, unit_price_inr::text,
            commission_pct::text, commission_amount_inr::text
     FROM store_order_lines
     WHERE order_id = $1
     FOR UPDATE`,
    [order.id],
  );

  let fulfilledUnits = 0;
  let settlementLinesCreated = 0;

  for (const ln of linesRes.rows) {
    const isFulfilledStatus = ln.status === 'packed' || ln.status === 'picked';
    const fulfilledQty = isFulfilledStatus
      ? Math.max(0, Math.min(ln.qty_ordered, Number(ln.qty_packed ?? ln.qty_picked ?? 0)))
      : 0;

    // P05: Prefer exact split-bin allocation rows so multi-bin lines release & deduct EVERY balance accurately
    const allocRes = await tx.query<{
      id: string;
      balance_id: string;
      location_id: string;
      batch_number: string | null;
      reserved_qty: number;
    }>(
      `SELECT id, balance_id, location_id, batch_number, reserved_qty
       FROM store_order_line_allocations
       WHERE order_line_id = $1 AND released_at IS NULL
       ORDER BY expiry_date ASC NULLS LAST, created_at ASC
       FOR UPDATE`,
      [ln.id],
    );

    if (allocRes.rows.length > 0) {
      let remainingFulfill = fulfilledQty;
      for (const alloc of allocRes.rows) {
        const take = Math.min(remainingFulfill, Number(alloc.reserved_qty));
        await tx.query(
          `UPDATE inventory_balances
           SET reserved_qty_base = GREATEST(0, reserved_qty_base - $2),
               on_hand_qty_base = GREATEST(0, on_hand_qty_base - $3),
               updated_at = NOW()
           WHERE id = $1`,
          [alloc.balance_id, Number(alloc.reserved_qty), take],
        );
        await tx.query(
          `UPDATE store_order_line_allocations
           SET fulfilled_qty = $2, released_at = NOW(), updated_at = NOW()
           WHERE id = $1`,
          [alloc.id, take],
        );
        remainingFulfill -= take;
      }
    } else if (ln.location_id) {
      // Legacy fallback for orders created prior to migration 0089
      await tx.query(
        `UPDATE inventory_balances
         SET reserved_qty_base = GREATEST(0, reserved_qty_base - $4),
             on_hand_qty_base = GREATEST(0, on_hand_qty_base - $5),
             updated_at = NOW()
         WHERE warehouse_id = $1 AND product_id = $2 AND location_id = $3
           AND COALESCE(batch_number, '') = COALESCE($6, '')`,
        [order.warehouse_id, ln.product_id, ln.location_id, ln.qty_ordered, fulfilledQty, ln.batch_number],
      );
    }

    if (fulfilledQty > 0) {
      fulfilledUnits += fulfilledQty;
      const existingSettlement = await tx.query<{ id: string }>(
        `SELECT id FROM seller_settlement_lines
         WHERE order_id = $1 AND order_line_id = $2 AND line_type = 'sale'
         LIMIT 1`,
        [order.id, ln.id],
      );
      if (!existingSettlement.rows[0]) {
        const gross = Math.round(Number(ln.unit_price_inr) * fulfilledQty * 100) / 100;
        const origCommPct = Number(ln.commission_pct ?? 0);
        const commAmt =
          ln.qty_ordered > 0
            ? Math.round((Number(ln.commission_amount_inr ?? 0) * (fulfilledQty / ln.qty_ordered)) * 100) / 100
            : Math.round(((gross * origCommPct) / 100) * 100) / 100;
        const netAmt = Math.round((gross - commAmt) * 100) / 100;

        await tx.query(
          `INSERT INTO seller_settlement_lines (
             id, client_id, order_id, order_line_id, product_id, line_type,
             gross_amount_inr, commission_pct, commission_amount_inr, net_amount_inr
           ) VALUES ($1,$2,$3,$4,$5,'sale',$6,$7,$8,$9)`,
          [
            randomUUID(),
            ln.client_id,
            order.id,
            ln.id,
            ln.product_id,
            gross,
            origCommPct,
            commAmt,
            netAmt,
          ],
        );
        settlementLinesCreated += 1;
      }
    }
  }

  await tx.query(
    `UPDATE store_orders
     SET status = 'delivered',
         delivered_at = NOW(),
         cod_collected_inr = $2,
         payment_status = $3,
         updated_at = NOW()
     WHERE id = $1`,
    [order.id, actualCod, nextPaymentStatus],
  );

  await tx.query(
    `UPDATE deliveries
     SET delivered_at = NOW(),
         proof_file_id = COALESCE($2, proof_file_id),
         cod_collected_inr = $3,
         status = 'delivered'
     WHERE order_id = $1`,
    [order.id, input.proofFileId ?? null, actualCod],
  );

  if (order.assigned_rider_id) {
    await tx.query(
      `UPDATE riders
       SET active_orders_count = GREATEST(0, active_orders_count - 1),
           cod_collected_inr = cod_collected_inr + $2,
           shift_status = CASE WHEN active_orders_count <= 1 THEN 'available' ELSE 'on_delivery' END,
           updated_at = NOW()
       WHERE id = $1`,
      [order.assigned_rider_id, actualCod],
    );
  }

  await tx.query(
    `INSERT INTO order_status_events (id, order_id, from_status, to_status, actor_type, actor_id, note)
     VALUES ($1,$2,$3,'delivered',$4,$5,$6)`,
    [
      randomUUID(),
      order.id,
      order.status,
      input.actorType,
      input.actorId,
      shortfallInr > 0
        ? `Delivered with COD shortfall: collected ₹${actualCod}, due ₹${expectedTotal}, variance ₹${shortfallInr}, units=${fulfilledUnits}`
        : `Delivered (${fulfilledUnits} verified unit(s), COD ₹${actualCod})`,
    ],
  );

  return {
    orderId: order.id,
    warehouseId: order.warehouse_id,
    status: 'delivered',
    codCollectedInr: actualCod,
    shortfallInr,
    paymentStatus: nextPaymentStatus,
    fulfilledUnits,
    settlementLinesCreated,
    alreadyDelivered: false,
  };
}

import { createHash, randomUUID } from 'node:crypto';
import { withTransaction, type DbPool } from '../../db/connection.js';
import { AppError } from '../../utils/errors.js';
import { buyerOrderBus } from '../commerce/commerce.service.js';
import { haversineKm } from '../geo/geo.service.js';
import { storeOrderBus } from '../store/store.service.js';

function toIso(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

function hashOtp(otp: string): string {
  return createHash('sha256').update(otp).digest('hex');
}

export class RidersService {
  constructor(private readonly pool: DbPool | null) {}

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({ statusCode: 503, code: 'SERVICE_UNAVAILABLE', message: 'Database is not configured.' });
    }
    return this.pool;
  }

  /** FR-4.50: Check-in at the dark store (100m geofence if store lat/lng configured). */
  public async checkIn(riderId: string, lat: number, lng: number) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const rRes = await tx.query<{
        id: string;
        warehouse_id: string;
        store_lat: number | null;
        store_lng: number | null;
      }>(
        `SELECT r.id, r.warehouse_id, w.lat AS store_lat, w.lng AS store_lng
         FROM riders r
         JOIN warehouses w ON w.id = r.warehouse_id
         WHERE r.id = $1 AND r.is_active = true`,
        [riderId],
      );
      const rider = rRes.rows[0];
      if (!rider) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Rider not found.' });

      if (process.env.RIDER_GEOFENCE_ENABLED !== 'false' && rider.store_lat !== null && rider.store_lng !== null) {
        const distMeters = haversineKm(lat, lng, Number(rider.store_lat), Number(rider.store_lng)) * 1000;
        if (distMeters > 100) {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: `You are ${Math.round(distMeters)}m away from the store. Move within 100m to check in.`,
          });
        }
      }

      const shiftId = randomUUID();
      await tx.query(
        `INSERT INTO rider_shifts (id, rider_id, warehouse_id, checkin_lat, checkin_lng)
         VALUES ($1,$2,$3,$4,$5)`,
        [shiftId, riderId, rider.warehouse_id, lat, lng],
      );
      await tx.query(
        `UPDATE riders
         SET shift_status = 'available', checked_in_at = NOW(), current_lat = $2, current_lng = $3, last_ping_at = NOW(), updated_at = NOW()
         WHERE id = $1`,
        [riderId, lat, lng],
      );
      return { shiftId, riderId, warehouseId: rider.warehouse_id, shiftStatus: 'available' };
    });
  }

  public async checkOut(riderId: string) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const activeRes = await tx.query<{ active_orders_count: number }>(
        `SELECT active_orders_count FROM riders WHERE id = $1`,
        [riderId],
      );
      if ((activeRes.rows[0]?.active_orders_count ?? 0) > 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Complete or return all active deliveries before checking out.',
        });
      }
      await tx.query(
        `UPDATE rider_shifts SET checked_out_at = NOW()
         WHERE id = (SELECT id FROM rider_shifts WHERE rider_id = $1 AND checked_out_at IS NULL ORDER BY checked_in_at DESC LIMIT 1)`,
        [riderId],
      );
      await tx.query(
        `UPDATE riders SET shift_status = 'off_shift', updated_at = NOW() WHERE id = $1`,
        [riderId],
      );
      return { riderId, shiftStatus: 'off_shift' };
    });
  }

  public async listDeliveries(riderId: string) {
    const pool = this.requirePool();
    const res = await pool.query<{
      id: string;
      order_number: string;
      warehouse_id: string;
      status: string;
      buyer_first_name: string;
      delivery_area: string;
      delivery_address_summary: string | null;
      address_snapshot: Record<string, unknown> | null;
      payment_mode: string;
      total_inr: string;
      bag_count: number;
      bags_scanned: number;
      sla_target_minutes: number;
      placed_at: Date | string;
    }>(
      `SELECT id, order_number, warehouse_id, status, buyer_first_name, delivery_area,
              delivery_address_summary, address_snapshot, payment_mode, total_inr::text,
              bag_count, bags_scanned, sla_target_minutes, placed_at
       FROM store_orders
       WHERE assigned_rider_id = $1
         AND status IN ('ready_for_dispatch', 'out_for_delivery')
       ORDER BY placed_at ASC`,
      [riderId],
    );
    return res.rows.map((r) => ({
      id: r.id,
      orderNumber: r.order_number,
      warehouseId: r.warehouse_id,
      status: r.status,
      buyerFirstName: r.buyer_first_name,
      deliveryArea: r.delivery_area,
      deliveryAddressSummary: r.delivery_address_summary,
      lat: typeof r.address_snapshot?.lat === 'number' ? r.address_snapshot.lat : null,
      lng: typeof r.address_snapshot?.lng === 'number' ? r.address_snapshot.lng : null,
      buyerPhone:
        r.status === 'out_for_delivery' && typeof r.address_snapshot?.receiverPhone === 'string'
          ? r.address_snapshot.receiverPhone
          : null,
      paymentMode: r.payment_mode,
      codAmountInr: r.payment_mode === 'cod' ? Number(r.total_inr) : 0,
      bagCount: r.bag_count,
      bagsScanned: r.bags_scanned,
      slaTargetMinutes: r.sla_target_minutes,
      placedAt: toIso(r.placed_at)!,
    }));
  }

  public async pickupScan(riderId: string, orderId: string, bagNumber: number) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const oRes = await tx.query<{
        id: string;
        warehouse_id: string;
        assigned_rider_id: string | null;
        bag_count: number;
        bags_scanned: number;
        payment_mode: string;
        total_inr: string;
      }>(
        `SELECT id, warehouse_id, assigned_rider_id, bag_count, bags_scanned, payment_mode, total_inr::text
         FROM store_orders WHERE id = $1 FOR UPDATE`,
        [orderId],
      );
      const o = oRes.rows[0];
      if (!o || o.assigned_rider_id !== riderId) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Assigned order not found.' });
      }
      if (bagNumber < 1 || bagNumber > Math.max(1, o.bag_count)) {
        throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: `Invalid bag number ${bagNumber}.` });
      }
      // R1: Deduplicate distinct bag scans so scanning Bag #1 twice never completes a 2-bag handover
      const bagNote = `Bag #${bagNumber} verified at rider handover`;
      const dupBag = await tx.query<{ id: string }>(
        `SELECT id FROM order_status_events
         WHERE order_id = $1 AND note = $2
         LIMIT 1`,
        [orderId, bagNote],
      );
      if (dupBag.rows[0]) {
        return {
          orderId,
          bagsScanned: o.bags_scanned,
          bagCount: Math.max(1, o.bag_count),
          duplicateBagIgnored: true,
          status: o.bags_scanned >= Math.max(1, o.bag_count) ? 'out_for_delivery' : 'ready_for_dispatch',
        };
      }

      const nextScanned = Math.min(Math.max(1, o.bag_count), o.bags_scanned + 1);
      const allScanned = nextScanned >= Math.max(1, o.bag_count);

      await tx.query(
        `INSERT INTO order_status_events (id, order_id, from_status, to_status, actor_type, actor_id, note)
         VALUES ($1,$2,'ready_for_dispatch',$3,'rider',$4,$5)`,
        [randomUUID(), orderId, allScanned ? 'out_for_delivery' : 'ready_for_dispatch', riderId, bagNote],
      );

      await tx.query(
        `UPDATE store_orders
         SET bags_scanned = $2,
             status = CASE WHEN $3 THEN 'out_for_delivery' ELSE status END,
             dispatched_at = CASE WHEN $3 THEN NOW() ELSE dispatched_at END,
             updated_at = NOW()
         WHERE id = $1`,
        [orderId, nextScanned, allScanned],
      );

      if (allScanned) {
        await tx.query(`UPDATE riders SET shift_status = 'on_delivery', updated_at = NOW() WHERE id = $1`, [riderId]);
        await tx.query(
          `INSERT INTO deliveries (id, order_id, rider_id, warehouse_id, picked_up_at, cod_amount_inr, status)
           VALUES ($1,$2,$3,$4,NOW(),$5,'out_for_delivery')
           ON CONFLICT (order_id) DO UPDATE
             SET picked_up_at = NOW(), status = 'out_for_delivery'`,
          [randomUUID(), orderId, riderId, o.warehouse_id, o.payment_mode === 'cod' ? Number(o.total_inr) : 0],
        );
        await tx.query(
          `INSERT INTO order_status_events (id, order_id, from_status, to_status, actor_type, actor_id, note)
           VALUES ($1,$2,'ready_for_dispatch','out_for_delivery','rider',$3,'All bags scanned at handover')`,
          [randomUUID(), orderId, riderId],
        );
        storeOrderBus.emit(`store:${o.warehouse_id}`, { type: 'order.out_for_delivery', orderId });
        buyerOrderBus.emit(`order:${orderId}`, { type: 'order.status', orderId, status: 'out_for_delivery' });
      }

      return {
        orderId,
        bagsScanned: nextScanned,
        bagCount: Math.max(1, o.bag_count),
        status: allScanned ? 'out_for_delivery' : 'ready_for_dispatch',
      };
    });
  }

  public async deliverOrder(
    riderId: string,
    orderId: string,
    input: { otp?: string | undefined; proofFileId?: string | undefined; codCollectedInr: number },
  ) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const oRes = await tx.query<{
        id: string;
        warehouse_id: string;
        assigned_rider_id: string | null;
        status: string;
        delivery_otp_hash: string | null;
        payment_mode: string;
        total_inr: string;
        cod_collected_inr: string | null;
      }>(
        `SELECT id, warehouse_id, assigned_rider_id, status, delivery_otp_hash, payment_mode, total_inr::text, cod_collected_inr::text
         FROM store_orders WHERE id = $1 FOR UPDATE`,
        [orderId],
      );
      const o = oRes.rows[0];
      if (!o || o.assigned_rider_id !== riderId) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Assigned order not found.' });
      }

      // R2: Idempotent guard — prevent double-completion from double-counting rider COD cash
      if (o.status === 'delivered') {
        return {
          orderId,
          status: 'delivered',
          codCollectedInr: Number(o.cod_collected_inr ?? 0),
          alreadyDelivered: true,
        };
      }

      if (!input.proofFileId) {
        if (!input.otp || (o.delivery_otp_hash && hashOtp(input.otp) !== o.delivery_otp_hash)) {
          const dRes = await tx.query<{ otp_attempts: number }>(
            `UPDATE deliveries SET otp_attempts = otp_attempts + 1 WHERE order_id = $1 RETURNING otp_attempts`,
            [orderId],
          );
          const attempts = dRes.rows[0]?.otp_attempts ?? 1;
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: attempts >= 3 ? '3 wrong OTP attempts. Please call support.' : 'Invalid delivery OTP.',
          });
        }
      }

      // R2: Prepaid must always record ₹0 COD; COD shortfall stays unresolved ('partially_collected')
      const expectedTotal = Math.round(Number(o.total_inr) * 100) / 100;
      const actualCod = o.payment_mode === 'cod' ? Math.max(0, Math.round(Number(input.codCollectedInr) * 100) / 100) : 0;
      const shortfallInr =
        o.payment_mode === 'cod' ? Math.max(0, Math.round((expectedTotal - actualCod) * 100) / 100) : 0;
      const nextPaymentStatus =
        o.payment_mode !== 'cod'
          ? null
          : shortfallInr > 0
            ? 'partially_collected'
            : 'collected';

      await tx.query(
        `UPDATE store_orders
         SET status = 'delivered',
             delivered_at = NOW(),
             cod_collected_inr = $2,
             payment_status = COALESCE($3, payment_status),
             updated_at = NOW()
         WHERE id = $1`,
        [orderId, actualCod, nextPaymentStatus],
      );

      await tx.query(
        `UPDATE deliveries
         SET delivered_at = NOW(), proof_file_id = COALESCE($2, proof_file_id),
             cod_collected_inr = $3, status = 'delivered'
         WHERE order_id = $1`,
        [orderId, input.proofFileId ?? null, actualCod],
      );

      await tx.query(
        `UPDATE riders
         SET active_orders_count = GREATEST(0, active_orders_count - 1),
             cod_collected_inr = cod_collected_inr + $2,
             shift_status = CASE WHEN active_orders_count <= 1 THEN 'available' ELSE 'on_delivery' END,
             updated_at = NOW()
         WHERE id = $1`,
        [riderId, actualCod],
      );

      await tx.query(
        `INSERT INTO order_status_events (id, order_id, from_status, to_status, actor_type, actor_id, note)
         VALUES ($1,$2,'out_for_delivery','delivered','rider',$3,$4)`,
        [
          randomUUID(),
          orderId,
          riderId,
          shortfallInr > 0
            ? `Delivered with COD shortfall: collected ₹${actualCod}, due ₹${expectedTotal}, variance ₹${shortfallInr}`
            : 'Delivered with OTP/proof',
        ],
      );

      storeOrderBus.emit(`store:${o.warehouse_id}`, { type: 'order.delivered', orderId });
      buyerOrderBus.emit(`order:${orderId}`, { type: 'order.status', orderId, status: 'delivered' });
      return {
        orderId,
        status: 'delivered',
        codCollectedInr: actualCod,
        shortfallInr,
        ...(nextPaymentStatus ? { paymentStatus: nextPaymentStatus } : {}),
      };
    });
  }

  public async failDelivery(riderId: string, orderId: string, reason: string, notes?: string) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const oRes = await tx.query<{ id: string; warehouse_id: string; assigned_rider_id: string | null }>(
        `SELECT id, warehouse_id, assigned_rider_id FROM store_orders WHERE id = $1 FOR UPDATE`,
        [orderId],
      );
      const o = oRes.rows[0];
      if (!o || o.assigned_rider_id !== riderId) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Assigned order not found.' });
      }
      await tx.query(
        `UPDATE store_orders SET status = 'delivery_failed', cancel_reason = $2, updated_at = NOW() WHERE id = $1`,
        [orderId, notes ? `${reason}: ${notes}` : reason],
      );
      await tx.query(
        `UPDATE deliveries SET failed_at = NOW(), fail_reason = $2, status = 'failed' WHERE order_id = $1`,
        [orderId, reason],
      );
      await tx.query(
        `UPDATE riders
         SET active_orders_count = GREATEST(0, active_orders_count - 1),
             shift_status = 'returning',
             updated_at = NOW()
         WHERE id = $1`,
        [riderId],
      );
      await tx.query(
        `INSERT INTO order_status_events (id, order_id, from_status, to_status, actor_type, actor_id, note)
         VALUES ($1,$2,'out_for_delivery','delivery_failed','rider',$3,$4)`,
        [randomUUID(), orderId, riderId, reason],
      );
      storeOrderBus.emit(`store:${o.warehouse_id}`, { type: 'order.delivery_failed', orderId, reason });
      buyerOrderBus.emit(`order:${orderId}`, { type: 'order.status', orderId, status: 'delivery_failed', reason });
      return { orderId, status: 'delivery_failed', reason };
    });
  }

  public async recordLocationPing(riderId: string, input: { orderId?: string | undefined; lat: number; lng: number }) {
    const pool = this.requirePool();
    await pool.query(
      `UPDATE riders SET current_lat = $2, current_lng = $3, last_ping_at = NOW(), updated_at = NOW() WHERE id = $1`,
      [riderId, input.lat, input.lng],
    );
    await pool.query(
      `INSERT INTO rider_location_pings (id, rider_id, order_id, lat, lng) VALUES ($1,$2,$3,$4,$5)`,
      [randomUUID(), riderId, input.orderId ?? null, input.lat, input.lng],
    );
    if (input.orderId) {
      buyerOrderBus.emit(`order:${input.orderId}`, {
        type: 'rider.location',
        orderId: input.orderId,
        lat: input.lat,
        lng: input.lng,
        at: new Date().toISOString(),
      });
    }
    return { ok: true };
  }

  public async getEarnings(riderId: string) {
    const pool = this.requirePool();
    const BASE_PAY_INR = 25;
    const [rRes, statsRes, recentRes] = await Promise.all([
      pool.query<{ full_name: string; shift_status: string; cod_collected_inr: string; cod_limit_inr: string }>(
        `SELECT full_name, shift_status, cod_collected_inr::text, cod_limit_inr::text FROM riders WHERE id = $1`,
        [riderId],
      ),
      pool.query<{
        deliveries_today: string;
        tips_today: string;
        deliveries_week: string;
        tips_week: string;
      }>(
        `SELECT
           COUNT(*) FILTER (WHERE delivered_at >= CURRENT_DATE)::text AS deliveries_today,
           COALESCE(SUM(tip_inr) FILTER (WHERE delivered_at >= CURRENT_DATE), 0)::text AS tips_today,
           COUNT(*) FILTER (WHERE delivered_at >= CURRENT_DATE - INTERVAL '6 days')::text AS deliveries_week,
           COALESCE(SUM(tip_inr) FILTER (WHERE delivered_at >= CURRENT_DATE - INTERVAL '6 days'), 0)::text AS tips_week
         FROM store_orders
         WHERE assigned_rider_id = $1
           AND status = 'delivered'`,
        [riderId],
      ),
      pool.query<{
        id: string;
        order_number: string;
        delivered_at: Date | string;
        tip_inr: string;
        cod_collected_inr: string;
      }>(
        `SELECT id, order_number, delivered_at, COALESCE(tip_inr, 0)::text AS tip_inr, COALESCE(cod_collected_inr, 0)::text AS cod_collected_inr
         FROM store_orders
         WHERE assigned_rider_id = $1 AND status = 'delivered'
         ORDER BY delivered_at DESC
         LIMIT 15`,
        [riderId],
      ),
    ]);
    const r = rRes.rows[0];
    if (!r) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Rider not found.' });
    const deliveriesToday = Number(statsRes.rows[0]?.deliveries_today ?? 0);
    const tipsTodayInr = Number(statsRes.rows[0]?.tips_today ?? 0);
    const deliveriesWeek = Number(statsRes.rows[0]?.deliveries_week ?? 0);
    const tipsWeekInr = Number(statsRes.rows[0]?.tips_week ?? 0);
    const todayBasePayInr = deliveriesToday * BASE_PAY_INR;
    const weekBasePayInr = deliveriesWeek * BASE_PAY_INR;

    return {
      riderName: r.full_name,
      shiftStatus: r.shift_status,
      deliveriesToday,
      tipsTodayInr,
      basePayPerOrderInr: BASE_PAY_INR,
      todayBasePayInr,
      todayTotalPayoutInr: Math.round((todayBasePayInr + tipsTodayInr) * 100) / 100,
      deliveriesWeek,
      weekTotalPayoutInr: Math.round((weekBasePayInr + tipsWeekInr) * 100) / 100,
      codToDepositInr: Number(r.cod_collected_inr),
      codLimitInr: Number(r.cod_limit_inr),
      recentOrders: recentRes.rows.map((o) => {
        const tip = Number(o.tip_inr);
        return {
          orderId: o.id,
          orderNumber: o.order_number,
          deliveredAt: toIso(o.delivered_at)!,
          basePayInr: BASE_PAY_INR,
          tipInr: tip,
          totalPayoutInr: BASE_PAY_INR + tip,
          codCollectedInr: Number(o.cod_collected_inr),
        };
      }),
    };
  }
}

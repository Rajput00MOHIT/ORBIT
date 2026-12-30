import type { FastifyInstance } from 'fastify';
import {
  BUYER_ROLES,
  BuyerCancelOrderSchema,
  BuyerCheckoutSchema,
  BuyerIssueSchema,
  BuyerRatingSchema,
  BuyerSubstitutionResponseSchema,
  PutCartSchema,
} from '@ops/contracts';
import { z } from 'zod';
import type { AppConfig } from '../../config/env.js';
import type { DbPool } from '../../db/connection.js';
import type { ReadCache } from '../../db/router.js';
import { requireRole } from '../../middleware/auth.js';
import { GeoService } from '../geo/geo.service.js';
import { buyerOrderBus, CommerceService } from './commerce.service.js';

export function registerCommerceRoutes(
  app: FastifyInstance,
  config: AppConfig,
  pool: DbPool | null,
  catalogPool?: DbPool | null,
  cache?: ReadCache,
): void {
  const jwtSecret = config.JWT_SECRET?.trim();
  if (config.NODE_ENV === 'production' && !jwtSecret) {
    throw new Error('JWT_SECRET must be configured in production.');
  }
  const readPool = catalogPool !== undefined ? catalogPool : pool;
  const service = new CommerceService(pool, jwtSecret || 'orbit-dev-jwt-secret');
  const readService = readPool === pool ? service : new CommerceService(readPool, jwtSecret || 'orbit-dev-jwt-secret');
  const geo = new GeoService(readPool);
  const buyerGuard = requireRole(BUYER_ROLES);

  app.get('/api/v1/buyer/stores', async (request) => {
    const cacheKey = 'stores:active';
    const cached = cache?.get<unknown[]>(cacheKey);
    if (cached) {
      return { success: true, data: cached, meta: { requestId: request.id, timestamp: new Date().toISOString(), cacheHit: true } };
    }
    if (!readPool) {
      return { success: true, data: [], meta: { requestId: request.id, timestamp: new Date().toISOString() } };
    }
    const res = await readPool.query<{
      id: string;
      code: string;
      name: string;
      city: string;
      postal_code: string | null;
      lat: number | null;
      lng: number | null;
      service_radius_km: string | number | null;
      service_pincodes: string[] | null;
      sla_minutes: number;
    }>(
      `SELECT id, code, name, city, postal_code, lat, lng, service_radius_km, service_pincodes, sla_minutes
       FROM warehouses
       WHERE status = 'active' AND is_paused = false
       ORDER BY code ASC`,
    );
    const data = res.rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      city: r.city,
      postalCode: r.postal_code,
      lat: r.lat !== null ? Number(r.lat) : null,
      lng: r.lng !== null ? Number(r.lng) : null,
      serviceRadiusKm: r.service_radius_km !== null ? Number(r.service_radius_km) : null,
      servicePincodes: Array.isArray(r.service_pincodes) ? r.service_pincodes : [],
      slaMinutes: Number(r.sla_minutes),
    }));
    cache?.set(cacheKey, data, 30_000);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/buyer/serviceability', async (request) => {
    const q = z
      .object({
        lat: z.coerce.number().min(-90).max(90).optional(),
        lng: z.coerce.number().min(-180).max(180).optional(),
        pincode: z.string().trim().optional(),
      })
      .parse(request.query);
    const cacheKey = `svc:${q.lat?.toFixed(3) ?? ''}:${q.lng?.toFixed(3) ?? ''}:${q.pincode ?? ''}`;
    const cached = cache?.get<unknown>(cacheKey);
    if (cached) {
      return { success: true, data: cached, meta: { requestId: request.id, timestamp: new Date().toISOString(), cacheHit: true } };
    }
    const data = await readService.getServiceability(q);
    cache?.set(cacheKey, data, 15_000);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/buyer/geo/search', async (request) => {
    const q = z.object({ q: z.string().trim().min(2) }).parse(request.query);
    const data = await geo.geocodeSearch(q.q);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/buyer/geo/reverse', async (request) => {
    const q = z
      .object({ lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180) })
      .parse(request.query);
    const data = await geo.reverseGeocode(q.lat, q.lng);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/buyer/home', async (request) => {
    const q = z.object({ warehouseId: z.string().uuid() }).parse(request.query);
    const buyerId = request.principal?.buyerId;
    const cacheKey = !buyerId ? `home:${q.warehouseId}` : null;
    if (cacheKey) {
      const cached = cache?.get<unknown>(cacheKey);
      if (cached) {
        return { success: true, data: cached, meta: { requestId: request.id, timestamp: new Date().toISOString(), cacheHit: true } };
      }
    }
    const data = await readService.getHome(q.warehouseId, buyerId);
    if (cacheKey) cache?.set(cacheKey, data, 20_000);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/buyer/categories', async (request) => {
    const q = z.object({ warehouseId: z.string().uuid() }).parse(request.query);
    const data = await service.listCategories(q.warehouseId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/buyer/coupons', async (request) => {
    const q = z.object({ warehouseId: z.string().uuid().optional() }).parse(request.query);
    const data = await service.listActiveCoupons(q.warehouseId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/buyer/categories/:id/products', async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const q = z
      .object({
        warehouseId: z.string().uuid(),
        vegFlag: z.enum(['veg', 'non_veg', 'na']).optional(),
        sort: z.enum(['velocity', 'price_asc', 'price_desc', 'discount']).optional(),
      })
      .parse(request.query);
    const data = await service.listCategoryProducts(q.warehouseId, id, { vegFlag: q.vegFlag, sort: q.sort });
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/buyer/search', async (request) => {
    const q = z.object({ warehouseId: z.string().uuid(), q: z.string().trim().min(1) }).parse(request.query);
    const data = await service.searchProducts(q.warehouseId, q.q);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/buyer/products/:id', async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const q = z.object({ warehouseId: z.string().uuid() }).parse(request.query);
    const data = await service.getProductDetail(q.warehouseId, id);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/buyer/cart', { preHandler: buyerGuard }, async (request) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    const data = await service.getCart(buyerId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.put('/api/v1/buyer/cart', { preHandler: buyerGuard }, async (request) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    const body = PutCartSchema.parse(request.body);
    const data = await service.putCart(buyerId, body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/buyer/checkout', { preHandler: buyerGuard }, async (request) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    const idemKey = String(request.headers['idempotency-key'] ?? '').trim();
    const body = BuyerCheckoutSchema.parse(request.body);
    const data = await service.checkout(buyerId, idemKey, body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/buyer/orders', { preHandler: buyerGuard }, async (request) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    const data = await service.listBuyerOrders(buyerId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/buyer/orders/:id', { preHandler: buyerGuard }, async (request) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const data = await service.getBuyerOrder(buyerId, id);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/buyer/orders/:id/stream', { preHandler: buyerGuard }, async (request, reply) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    await service.getBuyerOrder(buyerId, id); // Verify ownership

    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    reply.raw.write(`data: ${JSON.stringify({ type: 'connected', orderId: id })}\n\n`);

    const onEvent = (evt: unknown) => {
      reply.raw.write(`data: ${JSON.stringify(evt)}\n\n`);
    };
    const channel = `order:${id}`;
    buyerOrderBus.on(channel, onEvent);
    const heartbeat = setInterval(() => {
      reply.raw.write(': keepalive\n\n');
    }, 15000);
    request.raw.on('close', () => {
      clearInterval(heartbeat);
      buyerOrderBus.off(channel, onEvent);
    });
    return reply;
  });

  app.post('/api/v1/buyer/orders/:id/cancel', { preHandler: buyerGuard }, async (request) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = BuyerCancelOrderSchema.parse(request.body ?? {});
    const data = await service.cancelBuyerOrder(buyerId, id, body.reason);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/buyer/orders/:id/refund-request', { preHandler: buyerGuard }, async (request) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = z
      .object({
        lineId: z.string().uuid().optional(),
        reason: z.enum(['item_missing', 'damaged', 'expired', 'wrong_item', 'quality_issue']),
        amountInr: z.number().positive().optional(),
        notes: z.string().trim().max(300).optional(),
      })
      .parse(request.body);
    if (!pool) throw new Error('Database is not configured.');
    const { randomUUID } = await import('node:crypto');
    const { withTransaction } = await import('../../db/connection.js');
    const { AppError } = await import('../../utils/errors.js');

    const data = await withTransaction(pool, async (tx) => {
      const oRes = await tx.query<{
        id: string;
        order_number: string;
        buyer_id: string;
        status: string;
        payment_mode: string;
        payment_status: string;
        total_inr: string;
        cod_collected_inr: string | null;
      }>(
        `SELECT id, order_number, buyer_id, status, payment_mode, payment_status, total_inr::text, cod_collected_inr::text
         FROM store_orders
         WHERE id = $1
         FOR UPDATE`,
        [id],
      );
      const order = oRes.rows[0];
      if (!order || order.buyer_id !== buyerId) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Order not found.' });
      }
      if (!['delivered', 'cancelled'].includes(order.status)) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Partial refunds are available only for delivered or cancelled orders.' });
      }

      const orderTotal = Math.round(Number(order.total_inr) * 100) / 100;
      let collectedCap = orderTotal;

      // A2: Unpaid COD has ₹0 refundable; partially_collected COD caps at actual collected cash
      if (order.payment_mode === 'cod') {
        if (!['collected', 'paid', 'partially_collected'].includes(order.payment_status)) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'No payment was collected for this COD order, so no refund is due.',
          });
        }
        if (order.payment_status === 'partially_collected') {
          collectedCap = Math.min(orderTotal, Math.max(0, Math.round(Number(order.cod_collected_inr ?? 0) * 100) / 100));
        }
      }
      if (collectedCap <= 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'No funds were collected on this order, so no refund is due.',
        });
      }

      // A2: Check cumulative refunds already issued across wallet_ledger for this order
      const prevRes = await tx.query<{ refunded_total: string }>(
        `SELECT COALESCE(SUM(amount_inr), 0)::text AS refunded_total
         FROM wallet_ledger
         WHERE buyer_id = $1 AND reference_type = 'partial_refund' AND reference_id = $2`,
        [buyerId, id],
      );
      const alreadyRefunded = Math.round(Number(prevRes.rows[0]?.refunded_total ?? 0) * 100) / 100;
      const remainingRefundable = Math.max(0, Math.round((collectedCap - alreadyRefunded) * 100) / 100);

      if (remainingRefundable <= 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `This order is already fully refunded (₹${alreadyRefunded.toFixed(2)}).`,
        });
      }

      let refundAmount = body.amountInr ?? 0;
      let lineTag = '';
      if (body.lineId) {
        const dupLine = await tx.query<{ id: string }>(
          `SELECT id FROM wallet_ledger
           WHERE buyer_id = $1 AND reference_type = 'partial_refund' AND reference_id = $2
             AND description LIKE $3
           LIMIT 1`,
          [buyerId, id, `%[line:${body.lineId}]%`],
        );
        if (dupLine.rows[0]) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'A refund has already been issued for this item.',
          });
        }
        const lRes = await tx.query<{ unit_price_inr: string; qty_ordered: number }>(
          `SELECT unit_price_inr::text, qty_ordered FROM store_order_lines WHERE id = $1 AND order_id = $2`,
          [body.lineId, id],
        );
        const ln = lRes.rows[0];
        if (!ln) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Order line not found.' });
        refundAmount = Math.round(Number(ln.unit_price_inr) * ln.qty_ordered * 100) / 100;
        lineTag = ` [line:${body.lineId}]`;
      }
      if (refundAmount <= 0 || refundAmount > remainingRefundable) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: `Invalid refund amount. Maximum remaining refundable is ₹${remainingRefundable.toFixed(2)}.`,
        });
      }

      // Ensure wallet row exists and credit atomically
      await tx.query(
        `INSERT INTO wallets (buyer_id, balance_inr, updated_at) VALUES ($1, 0, NOW()) ON CONFLICT (buyer_id) DO NOTHING`,
        [buyerId],
      );
      const wRes = await tx.query<{ balance_inr: string }>(
        `UPDATE wallets SET balance_inr = balance_inr + $2, updated_at = NOW() WHERE buyer_id = $1 RETURNING balance_inr::text`,
        [buyerId, refundAmount],
      );
      const newBalance = Number(wRes.rows[0]!.balance_inr);
      const ledgerId = randomUUID();
      await tx.query(
        `INSERT INTO wallet_ledger (id, buyer_id, tx_type, amount_inr, balance_after_inr, reference_type, reference_id, description)
         VALUES ($1,$2,'credit',$3,$4,'partial_refund',$5,$6)`,
        [
          ledgerId,
          buyerId,
          refundAmount,
          newBalance,
          id,
          `Refund (${body.reason}) for ${order.order_number}${lineTag}${body.notes ? ': ' + body.notes : ''}`,
        ],
      );
      return {
        refundId: ledgerId,
        orderId: id,
        orderNumber: order.order_number,
        remedyType: 'wallet_credit',
        refundAmountInr: refundAmount,
        alreadyRefundedInr: Math.round((alreadyRefunded + refundAmount) * 100) / 100,
        remainingRefundableInr: Math.round((remainingRefundable - refundAmount) * 100) / 100,
        walletBalanceAfterInr: newBalance,
        reason: body.reason,
        status: 'credited_to_wallet',
      };
    });

    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/buyer/orders/:id/invoice', { preHandler: buyerGuard }, async (request, reply) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const q = z.object({ format: z.enum(['json', 'html']).default('json') }).parse(request.query);
    if (!pool) throw new Error('Database is not configured.');
    const { AppError } = await import('../../utils/errors.js');

    const oRes = await pool.query<{
      id: string;
      order_number: string;
      buyer_id: string;
      buyer_first_name: string;
      delivery_address_summary: string | null;
      status: string;
      payment_mode: string;
      payment_status: string;
      item_total_inr: string | null;
      subtotal_inr: string;
      discount_inr: string | null;
      delivery_fee_inr: string | null;
      handling_fee_inr: string | null;
      small_cart_fee_inr: string | null;
      tax_inr: string | null;
      total_inr: string;
      placed_at: Date | string;
      store_code: string;
      store_name: string;
      store_city: string;
      store_state: string;
      store_address: string;
    }>(
      `SELECT o.id, o.order_number, o.buyer_id, o.buyer_first_name, o.delivery_address_summary,
              o.status, o.payment_mode, o.payment_status, o.item_total_inr::text, o.subtotal_inr::text,
              o.discount_inr::text, o.delivery_fee_inr::text, o.handling_fee_inr::text,
              o.small_cart_fee_inr::text, o.tax_inr::text, o.total_inr::text, o.placed_at,
              w.code AS store_code, w.name AS store_name, w.city AS store_city, w.state AS store_state, w.address_line1 AS store_address
       FROM store_orders o
       JOIN warehouses w ON w.id = o.warehouse_id
       WHERE o.id = $1 LIMIT 1`,
      [id],
    );
    const o = oRes.rows[0];
    if (!o || o.buyer_id !== buyerId) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Order not found.' });
    }

    const linesRes = await pool.query<{
      sku_code: string;
      product_name: string;
      qty_ordered: number;
      unit_price_inr: string;
      mrp_inr: string | null;
    }>(`SELECT sku_code, product_name, qty_ordered, unit_price_inr::text, mrp_inr::text FROM store_order_lines WHERE order_id = $1 AND status <> 'cancelled'`, [id]);

    const gstRate = 0.05; // Standard grocery 5% (2.5% CGST + 2.5% SGST)
    const items = linesRes.rows.map((ln) => {
      const gross = Math.round(Number(ln.unit_price_inr) * ln.qty_ordered * 100) / 100;
      const taxable = Math.round((gross / (1 + gstRate)) * 100) / 100;
      const totalGst = Math.round((gross - taxable) * 100) / 100;
      const cgst = Math.round((totalGst / 2) * 100) / 100;
      const sgst = Math.round((totalGst - cgst) * 100) / 100;
      return {
        skuCode: ln.sku_code,
        name: ln.product_name,
        hsn: '21069099',
        qty: ln.qty_ordered,
        unitPriceInr: Number(ln.unit_price_inr),
        mrpInr: Number(ln.mrp_inr ?? ln.unit_price_inr),
        taxableValueInr: taxable,
        cgstInr: cgst,
        sgstInr: sgst,
        lineTotalInr: gross,
      };
    });

    const invoice = {
      invoiceNumber: `INV-${o.order_number}`,
      orderNumber: o.order_number,
      issuedAt: o.placed_at instanceof Date ? o.placed_at.toISOString() : new Date(o.placed_at).toISOString(),
      store: {
        code: o.store_code,
        name: o.store_name,
        address: `${o.store_address}, ${o.store_city}, ${o.store_state}`,
        gstin: 'UNREGISTERED-DEV-MODE',
        fssaiLicense: '11424999000123',
      },
      buyer: {
        name: o.buyer_first_name,
        address: o.delivery_address_summary ?? o.store_city,
      },
      paymentMode: o.payment_mode,
      paymentStatus: o.payment_status,
      items,
      totals: {
        itemTotalInr: Number(o.item_total_inr ?? o.subtotal_inr),
        discountInr: Number(o.discount_inr ?? 0),
        deliveryFeeInr: Number(o.delivery_fee_inr ?? 0),
        handlingFeeInr: Number(o.handling_fee_inr ?? 0),
        smallCartFeeInr: Number(o.small_cart_fee_inr ?? 0),
        taxIncludedInr: Math.round(items.reduce((s, x) => s + x.cgstInr + x.sgstInr, 0) * 100) / 100,
        grandTotalInr: Number(o.total_inr),
      },
    };

    if (q.format === 'html') {
      const rowsHtml = items
        .map(
          (i) =>
            `<tr><td>${i.name} (${i.skuCode})</td><td>${i.hsn}</td><td>${i.qty}</td><td>₹${i.taxableValueInr.toFixed(2)}</td><td>₹${i.cgstInr.toFixed(2)}</td><td>₹${i.sgstInr.toFixed(2)}</td><td><strong>₹${i.lineTotalInr.toFixed(2)}</strong></td></tr>`,
        )
        .join('');
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>${invoice.invoiceNumber}</title>
<style>body{font-family:system-ui,sans-serif;padding:24px;color:#171717}h1{color:#FF7C00;margin:0}table{width:100%;border-collapse:collapse;margin-top:16px}th,td{border:1px solid #E5E7EB;padding:8px;text-align:left;font-size:13px}th{background:#F9FAFB}.tot{margin-top:16px;text-align:right}</style></head>
<body><h1>ORBIT Tax Invoice</h1><p><strong>${invoice.invoiceNumber}</strong> • Order: ${invoice.orderNumber}<br/>${invoice.store.name} (${invoice.store.address})<br/>FSSAI: ${invoice.store.fssaiLicense} • GSTIN: ${invoice.store.gstin}</p>
<p><strong>Bill To:</strong> ${invoice.buyer.name} — ${invoice.buyer.address}</p>
<table><thead><tr><th>Item</th><th>HSN</th><th>Qty</th><th>Taxable</th><th>CGST 2.5%</th><th>SGST 2.5%</th><th>Total</th></tr></thead><tbody>${rowsHtml}</tbody></table>
<div class="tot"><p>Discount: -₹${invoice.totals.discountInr.toFixed(2)} | Fees: ₹${(invoice.totals.deliveryFeeInr + invoice.totals.handlingFeeInr + invoice.totals.smallCartFeeInr).toFixed(2)} | Included GST: ₹${invoice.totals.taxIncludedInr.toFixed(2)}</p><h2>Grand Total: ₹${invoice.totals.grandTotalInr.toFixed(2)}</h2></div></body></html>`;
      return reply.type('text/html; charset=utf-8').send(html);
    }

    return { success: true, data: invoice, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/buyer/refunds', { preHandler: buyerGuard }, async (request) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    if (!pool) throw new Error('Database is not configured.');
    const res = await pool.query<{
      id: string;
      amount_inr: string;
      balance_after_inr: string;
      reference_id: string | null;
      description: string | null;
      created_at: Date | string;
    }>(
      `SELECT id, amount_inr::text, balance_after_inr::text, reference_id, description, created_at
       FROM wallet_ledger
       WHERE buyer_id = $1 AND tx_type = 'credit' AND reference_type IN ('partial_refund', 'order_cancel_refund')
       ORDER BY created_at DESC
       LIMIT 50`,
      [buyerId],
    );
    return {
      success: true,
      data: res.rows.map((r) => ({
        refundId: r.id,
        orderId: r.reference_id,
        amountInr: Number(r.amount_inr),
        balanceAfterInr: Number(r.balance_after_inr),
        description: r.description,
        createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : new Date(r.created_at).toISOString(),
      })),
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  app.post('/api/v1/buyer/orders/:id/issues', { preHandler: buyerGuard }, async (request) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = BuyerIssueSchema.parse(request.body);
    const data = await service.reportIssue(buyerId, id, body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/buyer/orders/:id/rating', { preHandler: buyerGuard }, async (request) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = BuyerRatingSchema.parse(request.body);
    const data = await service.rateOrder(buyerId, id, body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/buyer/orders/:id/substitutions/:sid', { preHandler: buyerGuard }, async (request) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    const { id, sid } = z.object({ id: z.string().uuid(), sid: z.string().uuid() }).parse(request.params);
    const body = BuyerSubstitutionResponseSchema.parse(request.body);
    const data = await service.respondSubstitution(buyerId, id, sid, body.decision);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });
}

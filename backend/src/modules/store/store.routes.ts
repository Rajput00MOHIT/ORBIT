import type { FastifyInstance } from 'fastify';
import {
  AssignRiderSchema,
  CodReconciliationSchema,
  ConfirmPutawayTaskSchema,
  CountReceiptLineInputSchema,
  CreateReceivingSlotSchema,
  CreateRiderSchema,
  CreateStoreStaffSchema,
  LogZoneTemperatureSchema,
  MarkOrderItemUnavailableSchema,
  PackStoreOrderSchema,
  PickupScanBagSchema,
  PinLoginSchema,
  PlaceDarkStoreOrderSchema,
  PrintReceiptStickersSchema,
  ScanPickLineSchema,
  STORE_MANAGER_ROLES,
  STORE_OPERATIONS_ROLES,
  STORE_PICKPACK_ROLES,
  STORE_RECEIVING_ROLES,
  WalkInAsnInputSchema,
} from '@ops/contracts';
import { z } from 'zod';
import type { AppConfig } from '../../config/env.js';
import type { DbPool } from '../../db/connection.js';
import { requireRole, SESSION_COOKIE_NAME } from '../../middleware/auth.js';
import { StoreService, storeOrderBus } from './store.service.js';

export function registerStoreRoutes(
  app: FastifyInstance,
  config: AppConfig,
  pool: DbPool | null,
): void {
  const service = new StoreService(pool);
  const opsGuard = requireRole(STORE_OPERATIONS_ROLES);
  const recvGuard = requireRole(STORE_RECEIVING_ROLES);
  const pickGuard = requireRole(STORE_PICKPACK_ROLES);
  const mgrGuard = requireRole(STORE_MANAGER_ROLES);

  // Shared-device PIN Login (FR-3.90)
  app.post('/api/v1/auth/pin-login', async (request, reply) => {
    const body = PinLoginSchema.parse(request.body);
    const session = await service.loginWithPin(body);
    reply.setCookie(SESSION_COOKIE_NAME, session.rawToken, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: config.NODE_ENV === 'production',
      expires: new Date(session.expiresAt),
    });
    return {
      success: true,
      data: {
        bearerToken: session.rawToken,
        csrfToken: session.csrfToken,
        expiresAt: session.expiresAt,
        user: { id: session.userId, email: session.email, fullName: session.fullName },
      },
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  // --- Receiving, Temperature Check, GRN & Unit Stickers ---
  app.post('/api/v1/store/replenishment/auto-asn', { preHandler: mgrGuard }, async (request) => {
    const body = z
      .object({
        storeId: z.string().uuid().optional(),
        reorderPoint: z.number().int().min(0).max(500).default(10),
        targetLevel: z.number().int().min(5).max(1000).default(30),
        dryRun: z.boolean().default(true),
      })
      .parse(request.body ?? {});
    const storeId = await service.resolveStoreId(request.principal!, body.storeId);
    if (!pool) throw new Error('Database is not configured.');
    const { randomUUID } = await import('node:crypto');
    const { withTransaction } = await import('../../db/connection.js');

    const lowRes = await pool.query<{
      client_id: string;
      product_id: string;
      sku_code: string;
      name: string;
      base_uom: string;
      avail: string;
    }>(
      `SELECT ib.client_id, ib.product_id, p.sku_code, p.name, p.base_uom,
              SUM(GREATEST(0, ib.on_hand_qty_base - ib.reserved_qty_base))::text AS avail
       FROM inventory_balances ib
       JOIN products p ON p.id = ib.product_id
       WHERE ib.warehouse_id = $1 AND ib.stock_state = 'available' AND p.status = 'active'
       GROUP BY ib.client_id, ib.product_id, p.sku_code, p.name, p.base_uom
       HAVING SUM(GREATEST(0, ib.on_hand_qty_base - ib.reserved_qty_base)) <= $2
       ORDER BY SUM(GREATEST(0, ib.on_hand_qty_base - ib.reserved_qty_base)) ASC
       LIMIT 50`,
      [storeId, body.reorderPoint],
    );

    const grouped = new Map<string, Array<{ productId: string; skuCode: string; name: string; baseUom: string; availableQty: number; orderQty: number }>>();
    for (const r of lowRes.rows) {
      const avail = Math.floor(Number(r.avail));
      const orderQty = Math.max(12, body.targetLevel - avail);
      const list = grouped.get(r.client_id) ?? [];
      list.push({ productId: r.product_id, skuCode: r.sku_code, name: r.name, baseUom: r.base_uom || 'unit', availableQty: avail, orderQty });
      grouped.set(r.client_id, list);
    }

    if (body.dryRun || grouped.size === 0) {
      return {
        success: true,
        data: {
          dryRun: true,
          lowSkuCount: lowRes.rows.length,
          draftAsns: Array.from(grouped.entries()).map(([clientId, lines]) => ({
            clientId,
            lineCount: lines.length,
            totalUnits: lines.reduce((s, l) => s + l.orderQty, 0),
            lines,
          })),
        },
        meta: { requestId: request.id, timestamp: new Date().toISOString() },
      };
    }

    const created = await withTransaction(pool, async (tx) => {
      const out: Array<{ asnId: string; inboundNumber: string; clientId: string; lineCount: number }> = [];
      for (const [clientId, lines] of grouped.entries()) {
        const asnId = randomUUID();
        const num = `AUTO-ASN-${Date.now().toString().slice(-6)}-${asnId.slice(0, 3).toUpperCase()}`;
        await tx.query(
          `INSERT INTO inbound_orders (
             id, warehouse_id, client_id, inbound_number, reference_type, reference_number,
             is_walk_in, status, seller_status, expected_date, created_by
           ) VALUES ($1,$2,$3,$4,'ASN',$4,false,'expected','draft',CURRENT_DATE + INTERVAL '1 day',$5)`,
          [asnId, storeId, clientId, num, request.principal!.userId],
        );
        for (let i = 0; i < lines.length; i += 1) {
          const l = lines[i]!;
          await tx.query(
            `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, is_base)
             VALUES ($1,$2,$3,1,true)
             ON CONFLICT (product_id, uom_code) DO NOTHING`,
            [randomUUID(), l.productId, l.baseUom],
          );
          await tx.query(
            `INSERT INTO inbound_lines (
               id, inbound_order_id, client_id, line_number, product_id,
               expected_uom_code, expected_qty, uom_multiplier_snapshot, expected_base_qty, batch_number
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,1,$7,'AUTO-REPL')`,
            [randomUUID(), asnId, clientId, i + 1, l.productId, l.baseUom, l.orderQty],
          );
        }
        out.push({ asnId, inboundNumber: num, clientId, lineCount: lines.length });
      }
      return out;
    });

    return {
      success: true,
      data: { dryRun: false, lowSkuCount: lowRes.rows.length, createdAsns: created },
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  app.get('/api/v1/store/arrivals', { preHandler: recvGuard }, async (request) => {
    const q = z.object({ storeId: z.string().uuid().optional() }).parse(request.query);
    const data = await service.listArrivals(request.principal!, q.storeId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/store/asns/:id/arrive', { preHandler: recvGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const data = await service.arriveAsnAndOpenReceipt(request.principal!, id);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/store/asns/walk-in', { preHandler: recvGuard }, async (request) => {
    const body = WalkInAsnInputSchema.parse(request.body);
    const data = await service.createWalkInAsn(request.principal!, body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/store/receipts/:id', { preHandler: recvGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const data = await service.getReceiptDetail(id);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.put('/api/v1/store/receipts/:id/lines/:lineId', { preHandler: recvGuard }, async (request) => {
    const { id, lineId } = z.object({ id: z.string().uuid(), lineId: z.string().uuid() }).parse(request.params);
    const body = CountReceiptLineInputSchema.parse(request.body);
    const data = await service.countReceiptLine(request.principal!, id, lineId, body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/store/receipts/:id/confirm', { preHandler: recvGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const data = await service.confirmReceipt(request.principal!, id);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/store/receipts/:id/stickers/print', { preHandler: recvGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = PrintReceiptStickersSchema.parse(request.body ?? {});
    const data = await service.printReceiptStickers(request.principal!, id, body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  // --- Putaway Engine ---
  app.get('/api/v1/store/putaway/tasks', { preHandler: recvGuard }, async (request) => {
    const q = z.object({ storeId: z.string().uuid().optional() }).parse(request.query);
    const data = await service.listPutawayTasks(request.principal!, q.storeId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/store/putaway/tasks/:id/suggestions', { preHandler: recvGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const data = await service.suggestPutawayLocations(id);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/store/putaway/tasks/:id/confirm', { preHandler: recvGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = ConfirmPutawayTaskSchema.parse(request.body);
    const data = await service.confirmPutawayTask(request.principal!, id, body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  // --- Inventory, Locations, Temp Logs & Receiving Slots ---
  app.post('/api/v1/store/products/quick-publish', { preHandler: mgrGuard }, async (request) => {
    const body = z
      .object({
        storeId: z.string().uuid().optional(),
        productId: z.string().uuid(),
        openingQty: z.number().int().min(1).max(10000),
        mrp: z.number().positive().optional(),
        sellingPrice: z.number().positive().optional(),
        locationId: z.string().uuid().optional(),
      })
      .parse(request.body);
    const storeId = await service.resolveStoreId(request.principal!, body.storeId);
    if (!pool) throw new Error('Database is not configured.');
    const { randomUUID } = await import('node:crypto');
    const { withTransaction } = await import('../../db/connection.js');
    const { AppError } = await import('../../utils/errors.js');

    const data = await withTransaction(pool, async (tx) => {
      const pRes = await tx.query<{
        id: string;
        client_id: string;
        sku_code: string;
        name: string;
        base_uom: string;
        storage_condition: string;
      }>(`SELECT id, client_id, sku_code, name, base_uom, storage_condition FROM products WHERE id = $1 LIMIT 1`, [body.productId]);
      const p = pRes.rows[0];
      if (!p) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product not found.' });

      if (body.mrp !== undefined || body.sellingPrice !== undefined) {
        await tx.query(
          `UPDATE products SET mrp = COALESCE($2, mrp), selling_price = COALESCE($3, selling_price), status = 'active', updated_at = NOW() WHERE id = $1`,
          [p.id, body.mrp ?? null, body.sellingPrice ?? null],
        );
      }

      let locationId = body.locationId;
      let locationCode = '';
      if (!locationId) {
        const lRes = await tx.query<{ id: string; location_code: string }>(
          `SELECT l.id, l.location_code
           FROM locations l
           JOIN zones z ON z.id = l.zone_id
           WHERE l.warehouse_id = $1 AND l.is_leaf_storable = true AND l.status = 'active'
           ORDER BY (z.environment_type = $2) DESC, l.location_code ASC
           LIMIT 1`,
          [storeId, p.storage_condition],
        );
        if (!lRes.rows[0]) {
          throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'No active storable bin found in dark store.' });
        }
        locationId = lRes.rows[0].id;
        locationCode = lRes.rows[0].location_code;
      }

      const bRes = await tx.query<{ id: string; on_hand_qty_base: string }>(
        `SELECT id, on_hand_qty_base::text FROM inventory_balances
         WHERE warehouse_id = $1 AND client_id = $2 AND product_id = $3 AND location_id = $4 AND stock_state = 'available' AND batch_number IS NULL
         LIMIT 1 FOR UPDATE`,
        [storeId, p.client_id, p.id, locationId],
      );
      let balanceId: string;
      let newQty: number;
      if (bRes.rows[0]) {
        balanceId = bRes.rows[0].id;
        newQty = Number(bRes.rows[0].on_hand_qty_base) + body.openingQty;
        await tx.query(`UPDATE inventory_balances SET on_hand_qty_base = $2, updated_at = NOW() WHERE id = $1`, [balanceId, newQty]);
      } else {
        balanceId = randomUUID();
        newQty = body.openingQty;
        await tx.query(
          `INSERT INTO inventory_balances (id, warehouse_id, client_id, product_id, location_id, base_uom, stock_state, on_hand_qty_base, reserved_qty_base)
           VALUES ($1,$2,$3,$4,$5,$6,'available',$7,0)`,
          [balanceId, storeId, p.client_id, p.id, locationId, p.base_uom || 'unit', newQty],
        );
      }

      const entryId = randomUUID();
      await tx.query(
        `INSERT INTO inventory_ledger_entries (
           id, entry_number, warehouse_id, client_id, product_id, location_id, balance_id,
           base_uom, stock_state, movement_type, qty_delta_base, balance_after_base,
           source_module, source_entity_type, source_entity_id, reason_code, reason_notes, actor_id, actor_role
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'available','adjustment_in',$9,$10,'admin','quick_publish',$4,'quick_publish_opening','One-click publish to dark store',$11,$12)`,
        [
          entryId,
          `QP-${Date.now().toString().slice(-8)}-${entryId.slice(0, 4).toUpperCase()}`,
          storeId,
          p.client_id,
          p.id,
          locationId,
          balanceId,
          p.base_uom || 'unit',
          body.openingQty,
          newQty,
          request.principal!.userId,
          request.principal!.roles[0] ?? 'store_manager',
        ],
      );

      return {
        productId: p.id,
        skuCode: p.sku_code,
        name: p.name,
        warehouseId: storeId,
        locationId,
        locationCode,
        balanceId,
        openingQtyAdded: body.openingQty,
        newOnHandQty: newQty,
      };
    });

    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/store/inventory', { preHandler: opsGuard }, async (request) => {
    const q = z.object({ storeId: z.string().uuid().optional() }).parse(request.query);
    const data = await service.listStoreInventory(request.principal!, q.storeId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/store/inventory/cycle-count', { preHandler: opsGuard }, async (request) => {
    const body = z
      .object({
        balanceId: z.string().uuid(),
        countedQty: z.number().min(0),
        notes: z.string().trim().max(300).optional(),
      })
      .parse(request.body);
    if (!pool) throw new Error('Database is not configured.');
    const { randomUUID } = await import('node:crypto');
    const { withTransaction } = await import('../../db/connection.js');

    const data = await withTransaction(pool, async (tx) => {
      const bRes = await tx.query<{
        id: string;
        warehouse_id: string;
        client_id: string;
        product_id: string;
        location_id: string;
        base_uom: string;
        stock_state: string;
        batch_number: string | null;
        expiry_date: Date | string | null;
        on_hand_qty_base: string;
        reserved_qty_base: string;
      }>(
        `SELECT id, warehouse_id, client_id, product_id, location_id, base_uom, stock_state,
                batch_number, expiry_date, on_hand_qty_base::text, reserved_qty_base::text
         FROM inventory_balances WHERE id = $1 FOR UPDATE`,
        [body.balanceId],
      );
      const b = bRes.rows[0];
      if (!b) {
        const { AppError } = await import('../../utils/errors.js');
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Inventory balance not found.' });
      }
      await service.resolveStoreId(request.principal!, b.warehouse_id);

      const expected = Number(b.on_hand_qty_base);
      const reserved = Number(b.reserved_qty_base);
      if (body.countedQty < reserved) {
        const { AppError } = await import('../../utils/errors.js');
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: `Counted qty (${body.countedQty}) cannot be less than reserved qty (${reserved}).`,
        });
      }
      const delta = body.countedQty - expected;
      if (delta === 0) {
        return { balanceId: b.id, expectedQty: expected, countedQty: body.countedQty, varianceQty: 0, adjusted: false };
      }

      await tx.query(
        `UPDATE inventory_balances SET on_hand_qty_base = $2, updated_at = NOW() WHERE id = $1`,
        [b.id, body.countedQty],
      );

      const entryId = randomUUID();
      const entryNumber = `CC-${Date.now().toString().slice(-8)}-${entryId.slice(0, 4).toUpperCase()}`;
      const movType = delta > 0 ? 'cycle_count_variance_in' : 'cycle_count_variance_out';
      await tx.query(
        `INSERT INTO inventory_ledger_entries (
           id, entry_number, warehouse_id, client_id, product_id, location_id, balance_id,
           base_uom, stock_state, batch_number, expiry_date, movement_type,
           qty_delta_base, balance_after_base, source_module, source_entity_type, source_entity_id,
           reason_code, reason_notes, actor_id, actor_role
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::date,$12,$13,$14,'store_floor','cycle_count',$1,'floor_cycle_count',$15,$16,$17)`,
        [
          entryId,
          entryNumber,
          b.warehouse_id,
          b.client_id,
          b.product_id,
          b.location_id,
          b.id,
          b.base_uom,
          b.stock_state,
          b.batch_number,
          b.expiry_date ? String(b.expiry_date).slice(0, 10) : null,
          movType,
          delta,
          body.countedQty,
          body.notes ?? null,
          request.principal!.userId,
          request.principal!.roles[0] ?? 'store_manager',
        ],
      );
      return {
        balanceId: b.id,
        expectedQty: expected,
        countedQty: body.countedQty,
        varianceQty: delta,
        adjusted: true,
        ledgerEntryNumber: entryNumber,
      };
    });
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/store/inventory/shrinkage', { preHandler: opsGuard }, async (request) => {
    const body = z
      .object({
        balanceId: z.string().uuid(),
        qty: z.number().positive(),
        reason: z.enum(['damaged', 'expired', 'missing', 'spoilage']),
        notes: z.string().trim().max(300).optional(),
      })
      .parse(request.body);
    if (!pool) throw new Error('Database is not configured.');
    const { randomUUID } = await import('node:crypto');
    const { withTransaction } = await import('../../db/connection.js');

    const data = await withTransaction(pool, async (tx) => {
      const bRes = await tx.query<{
        id: string;
        warehouse_id: string;
        client_id: string;
        product_id: string;
        location_id: string;
        base_uom: string;
        stock_state: string;
        batch_number: string | null;
        expiry_date: Date | string | null;
        on_hand_qty_base: string;
        reserved_qty_base: string;
      }>(
        `SELECT id, warehouse_id, client_id, product_id, location_id, base_uom, stock_state,
                batch_number, expiry_date, on_hand_qty_base::text, reserved_qty_base::text
         FROM inventory_balances WHERE id = $1 FOR UPDATE`,
        [body.balanceId],
      );
      const b = bRes.rows[0];
      if (!b) {
        const { AppError } = await import('../../utils/errors.js');
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Inventory balance not found.' });
      }
      await service.resolveStoreId(request.principal!, b.warehouse_id);

      const onHand = Number(b.on_hand_qty_base);
      const reserved = Number(b.reserved_qty_base);
      const maxWriteOff = Math.max(0, onHand - reserved);
      if (body.qty > maxWriteOff) {
        const { AppError } = await import('../../utils/errors.js');
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: `Cannot write off ${body.qty}. Max available above reserved is ${maxWriteOff}.`,
        });
      }

      const nextQty = onHand - body.qty;
      await tx.query(
        `UPDATE inventory_balances SET on_hand_qty_base = $2, updated_at = NOW() WHERE id = $1`,
        [b.id, nextQty],
      );

      const entryId = randomUUID();
      const entryNumber = `SHR-${Date.now().toString().slice(-8)}-${entryId.slice(0, 4).toUpperCase()}`;
      await tx.query(
        `INSERT INTO inventory_ledger_entries (
           id, entry_number, warehouse_id, client_id, product_id, location_id, balance_id,
           base_uom, stock_state, batch_number, expiry_date, movement_type,
           qty_delta_base, balance_after_base, source_module, source_entity_type, source_entity_id,
           reason_code, reason_notes, actor_id, actor_role
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::date,'adjustment_out',$12,$13,'store_floor','shrinkage',$1,$14,$15,$16,$17)`,
        [
          entryId,
          entryNumber,
          b.warehouse_id,
          b.client_id,
          b.product_id,
          b.location_id,
          b.id,
          b.base_uom,
          b.stock_state,
          b.batch_number,
          b.expiry_date ? String(b.expiry_date).slice(0, 10) : null,
          -body.qty,
          nextQty,
          `shrinkage_${body.reason}`,
          body.notes ?? null,
          request.principal!.userId,
          request.principal!.roles[0] ?? 'store_manager',
        ],
      );
      return {
        balanceId: b.id,
        previousQty: onHand,
        writtenOffQty: body.qty,
        newQty: nextQty,
        reason: body.reason,
        ledgerEntryNumber: entryNumber,
      };
    });
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/store/rto', { preHandler: opsGuard }, async (request) => {
    const q = z.object({ storeId: z.string().uuid().optional() }).parse(request.query);
    const storeId = await service.resolveStoreId(request.principal!, q.storeId);
    if (!pool) throw new Error('Database is not configured.');

    const ordRes = await pool.query<{
      id: string;
      order_number: string;
      buyer_first_name: string;
      delivery_area: string;
      cancel_reason: string | null;
      total_inr: string;
      rider_name: string | null;
      updated_at: Date | string;
    }>(
      `SELECT o.id, o.order_number, o.buyer_first_name, o.delivery_area, o.cancel_reason,
              o.total_inr::text, r.full_name AS rider_name, o.updated_at
       FROM store_orders o
       LEFT JOIN riders r ON r.id = o.assigned_rider_id
       WHERE o.warehouse_id = $1 AND o.status = 'delivery_failed'
       ORDER BY o.updated_at DESC
       LIMIT 50`,
      [storeId],
    );
    const ids = ordRes.rows.map((o) => o.id);
    const linesRes = ids.length
      ? await pool.query<{ order_id: string; id: string; sku_code: string; product_name: string; qty_ordered: number; storage_condition: string }>(
          `SELECT order_id, id, sku_code, product_name, qty_ordered, storage_condition
           FROM store_order_lines WHERE order_id = ANY($1::uuid[])`,
          [ids],
        )
      : { rows: [] };

    const data = ordRes.rows.map((o) => ({
      id: o.id,
      orderNumber: o.order_number,
      buyerFirstName: o.buyer_first_name,
      deliveryArea: o.delivery_area,
      failReason: o.cancel_reason,
      totalInr: Number(o.total_inr),
      riderName: o.rider_name,
      failedAt: o.updated_at instanceof Date ? o.updated_at.toISOString() : new Date(o.updated_at).toISOString(),
      lines: linesRes.rows
        .filter((l) => l.order_id === o.id)
        .map((l) => ({
          id: l.id,
          skuCode: l.sku_code,
          productName: l.product_name,
          qtyOrdered: l.qty_ordered,
          storageCondition: l.storage_condition,
        })),
    }));
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/store/rto/:orderId/process', { preHandler: opsGuard }, async (request) => {
    const { orderId } = z.object({ orderId: z.string().uuid() }).parse(request.params);
    const body = z
      .object({
        disposition: z.enum(['restock', 'damage']),
        notes: z.string().trim().max(300).optional(),
      })
      .parse(request.body);
    if (!pool) throw new Error('Database is not configured.');
    const { randomUUID } = await import('node:crypto');
    const { withTransaction } = await import('../../db/connection.js');
    const { AppError } = await import('../../utils/errors.js');

    const data = await withTransaction(pool, async (tx) => {
      const oRes = await tx.query<{ id: string; warehouse_id: string; status: string }>(
        `SELECT id, warehouse_id, status FROM store_orders WHERE id = $1 FOR UPDATE`,
        [orderId],
      );
      const order = oRes.rows[0];
      if (!order) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Order not found.' });
      await service.resolveStoreId(request.principal!, order.warehouse_id);
      if (order.status !== 'delivery_failed') {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: `Order is in "${order.status}" state, not delivery_failed.` });
      }

      const linesRes = await tx.query<{
        id: string;
        client_id: string;
        product_id: string;
        location_id: string | null;
        batch_number: string | null;
        qty_ordered: number;
      }>(
        `SELECT id, client_id, product_id, location_id, batch_number, qty_ordered
         FROM store_order_lines WHERE order_id = $1 AND status <> 'cancelled'`,
        [orderId],
      );

      for (const ln of linesRes.rows) {
        if (!ln.location_id) continue;
        if (body.disposition === 'restock') {
          await tx.query(
            `UPDATE inventory_balances
             SET reserved_qty_base = GREATEST(0, reserved_qty_base - $4), updated_at = NOW()
             WHERE warehouse_id = $1 AND product_id = $2 AND location_id = $3
               AND COALESCE(batch_number, '') = COALESCE($5, '')`,
            [order.warehouse_id, ln.product_id, ln.location_id, ln.qty_ordered, ln.batch_number],
          );
        } else {
          const balRes = await tx.query<{
            id: string;
            base_uom: string;
            stock_state: string;
            expiry_date: Date | string | null;
            on_hand_qty_base: string;
          }>(
            `UPDATE inventory_balances
             SET reserved_qty_base = GREATEST(0, reserved_qty_base - $4),
                 on_hand_qty_base = GREATEST(0, on_hand_qty_base - $4),
                 updated_at = NOW()
             WHERE warehouse_id = $1 AND product_id = $2 AND location_id = $3
               AND COALESCE(batch_number, '') = COALESCE($5, '')
             RETURNING id, base_uom, stock_state, expiry_date, on_hand_qty_base::text`,
            [order.warehouse_id, ln.product_id, ln.location_id, ln.qty_ordered, ln.batch_number],
          );
          const bal = balRes.rows[0];
          if (bal && ln.qty_ordered > 0) {
            const entryId = randomUUID();
            await tx.query(
              `INSERT INTO inventory_ledger_entries (
                 id, entry_number, warehouse_id, client_id, product_id, location_id, balance_id,
                 base_uom, stock_state, batch_number, expiry_date, movement_type,
                 qty_delta_base, balance_after_base, source_module, source_entity_type, source_entity_id,
                 reason_code, reason_notes, actor_id, actor_role
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::date,'adjustment_out',$12,$13,'store_floor','rto_return',$14,'rto_damaged',$15,$16,$17)`,
              [
                entryId,
                `RTO-${Date.now().toString().slice(-8)}-${entryId.slice(0, 4).toUpperCase()}`,
                order.warehouse_id,
                ln.client_id,
                ln.product_id,
                ln.location_id,
                bal.id,
                bal.base_uom,
                bal.stock_state,
                ln.batch_number,
                bal.expiry_date ? String(bal.expiry_date).slice(0, 10) : null,
                -ln.qty_ordered,
                Number(bal.on_hand_qty_base),
                orderId,
                body.notes ?? 'RTO damaged/perishable write-off',
                request.principal!.userId,
                request.principal!.roles[0] ?? 'store_manager',
              ],
            );
          }
        }
      }

      const reasonNote = `RTO processed (${body.disposition})${body.notes ? ': ' + body.notes : ''}`;
      await tx.query(
        `UPDATE store_orders SET status = 'cancelled', cancel_reason = $2, cancelled_at = NOW(), updated_at = NOW() WHERE id = $1`,
        [orderId, reasonNote],
      );
      await tx.query(
        `UPDATE store_order_lines SET status = 'cancelled', updated_at = NOW() WHERE order_id = $1`,
        [orderId],
      );
      storeOrderBus.emit(`store:${order.warehouse_id}`, { type: 'order.rto_processed', orderId, disposition: body.disposition });
      return { orderId, disposition: body.disposition, status: 'cancelled' };
    });

    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/store/locations', { preHandler: opsGuard }, async (request) => {
    const q = z.object({ storeId: z.string().uuid().optional() }).parse(request.query);
    const data = await service.listStoreLocations(request.principal!, q.storeId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/store/temperature-logs', { preHandler: opsGuard }, async (request) => {
    const body = z
      .object({
        warehouseId: z.string().uuid().optional(),
        zoneId: z.string().uuid(),
        tempC: z.number(),
        notes: z.string().trim().max(500).optional(),
      })
      .parse(request.body);
    const warehouseId = await service.resolveStoreId(request.principal!, body.warehouseId);
    const data = await service.logZoneTemperature(request.principal!, {
      warehouseId,
      zoneId: body.zoneId,
      tempC: body.tempC,
      notes: body.notes,
    });
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/store/receiving-slots', { preHandler: mgrGuard }, async (request) => {
    const body = CreateReceivingSlotSchema.parse(request.body);
    const data = await service.createReceivingSlot(request.principal!, body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  // --- Live Order Board + SSE Stream + Picking + Packing + Riders ---
  app.get('/api/v1/store/orders/board', { preHandler: opsGuard }, async (request) => {
    const q = z.object({ storeId: z.string().uuid().optional() }).parse(request.query);
    const data = await service.getOrderBoard(request.principal!, q.storeId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/store/orders/stream', { preHandler: opsGuard }, async (request, reply) => {
    const q = z.object({ storeId: z.string().uuid().optional() }).parse(request.query);
    const storeId = await service.resolveStoreId(request.principal!, q.storeId);

    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    reply.raw.write(`data: ${JSON.stringify({ type: 'connected', storeId })}\n\n`);

    const onEvent = (evt: unknown) => {
      reply.raw.write(`data: ${JSON.stringify(evt)}\n\n`);
    };
    const channel = `store:${storeId}`;
    storeOrderBus.on(channel, onEvent);
    const heartbeat = setInterval(() => {
      reply.raw.write(': keepalive\n\n');
    }, 15000);
    request.raw.on('close', () => {
      clearInterval(heartbeat);
      storeOrderBus.off(channel, onEvent);
    });
    return reply;
  });

  app.post('/api/v1/store/orders', { preHandler: opsGuard }, async (request) => {
    if (config.NODE_ENV !== 'test' || process.env.ORBIT_LOCAL_MOCK !== '1') {
      const { AppError } = await import('../../utils/errors.js');
      throw new AppError({statusCode:403,code:'PERMISSION_DENIED',message:'Order simulation is only available on the local mock API.'});
    }
    const body = PlaceDarkStoreOrderSchema.parse(request.body);
    const data = await service.placeDarkStoreOrder(request.principal!, body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/store/orders/:id/accept', { preHandler: pickGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const data = await service.acceptOrderForPicking(request.principal!, id);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/store/pick-batches', { preHandler: pickGuard }, async (request) => {
    const body = z
      .object({
        storeId: z.string().uuid().optional(),
        orderIds: z.array(z.string().uuid()).min(1).max(5).optional(),
        maxOrders: z.number().int().min(1).max(5).default(5),
      })
      .parse(request.body ?? {});
    const storeId = await service.resolveStoreId(request.principal!, body.storeId);
    if (!pool) throw new Error('Database is not configured.');

    const ordRes = body.orderIds?.length
      ? await pool.query<{ id: string; order_number: string; status: string; placed_at: Date | string }>(
          `SELECT id, order_number, status, placed_at
           FROM store_orders
           WHERE warehouse_id = $1 AND id = ANY($2::uuid[]) AND status IN ('new','picking')
           ORDER BY placed_at ASC
           LIMIT 5`,
          [storeId, body.orderIds],
        )
      : await pool.query<{ id: string; order_number: string; status: string; placed_at: Date | string }>(
          `SELECT id, order_number, status, placed_at
           FROM store_orders
           WHERE warehouse_id = $1 AND status IN ('new','picking')
           ORDER BY placed_at ASC
           LIMIT $2`,
          [storeId, body.maxOrders],
        );

    const orders = ordRes.rows;
    if (orders.length === 0) {
      return {
        success: true,
        data: { batchId: null, orderCount: 0, orders: [], pickList: [] },
        meta: { requestId: request.id, timestamp: new Date().toISOString() },
      };
    }

    const linesRes = await pool.query<{
      id: string;
      order_id: string;
      product_id: string;
      sku_code: string;
      product_name: string;
      storage_condition: string;
      location_code: string | null;
      pick_sequence: number | null;
      batch_number: string | null;
      qty_ordered: number;
      status: string;
    }>(
      `SELECT id, order_id, product_id, sku_code, product_name, storage_condition,
              location_code, pick_sequence, batch_number, qty_ordered, status
       FROM store_order_lines
       WHERE order_id = ANY($1::uuid[]) AND status = 'pending'
       ORDER BY CASE WHEN storage_condition = 'frozen' THEN 2 WHEN storage_condition = 'chilled' THEN 1 ELSE 0 END ASC,
                pick_sequence ASC NULLS LAST,
                location_code ASC NULLS LAST,
                sku_code ASC`,
      [orders.map((o) => o.id)],
    );

    const orderNumById = new Map(orders.map((o) => [o.id, o.order_number]));
    const grouped = new Map<
      string,
      {
        skuCode: string;
        productName: string;
        productId: string;
        storageCondition: string;
        locationCode: string | null;
        pickSequence: number | null;
        batchNumber: string | null;
        totalQtyToPick: number;
        allocations: Array<{ orderId: string; orderNumber: string; lineId: string; qty: number }>;
      }
    >();

    for (const ln of linesRes.rows) {
      const key = `${ln.location_code ?? 'UNASSIGNED'}|${ln.sku_code}|${ln.batch_number ?? ''}`;
      const existing = grouped.get(key);
      const alloc = {
        orderId: ln.order_id,
        orderNumber: orderNumById.get(ln.order_id) ?? ln.order_id,
        lineId: ln.id,
        qty: ln.qty_ordered,
      };
      if (existing) {
        existing.totalQtyToPick += ln.qty_ordered;
        existing.allocations.push(alloc);
      } else {
        grouped.set(key, {
          skuCode: ln.sku_code,
          productName: ln.product_name,
          productId: ln.product_id,
          storageCondition: ln.storage_condition,
          locationCode: ln.location_code,
          pickSequence: ln.pick_sequence,
          batchNumber: ln.batch_number,
          totalQtyToPick: ln.qty_ordered,
          allocations: [alloc],
        });
      }
    }

    return {
      success: true,
      data: {
        batchId: `BATCH-${Date.now().toString().slice(-6)}`,
        orderCount: orders.length,
        orders: orders.map((o) => ({ id: o.id, orderNumber: o.order_number, status: o.status })),
        pickList: Array.from(grouped.values()),
      },
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  app.get('/api/v1/store/pick-tasks/:orderId', { preHandler: pickGuard }, async (request) => {
    const { orderId } = z.object({ orderId: z.string().uuid() }).parse(request.params);
    const data = await service.getPickTask(orderId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/store/pick-tasks/:orderId/scan', { preHandler: pickGuard }, async (request) => {
    const { orderId } = z.object({ orderId: z.string().uuid() }).parse(request.params);
    const body = ScanPickLineSchema.parse(request.body);
    const data = await service.scanPickLine(request.principal!, orderId, body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/store/orders/:id/pack', { preHandler: pickGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = PackStoreOrderSchema.parse(request.body);
    const data = await service.packOrder(request.principal!, id, body.bagCount);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/store/orders/:id/cancel', { preHandler: opsGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = z.object({ reason: z.string().trim().default('Cancelled') }).parse(request.body ?? {});
    const data = await service.cancelOrder(request.principal!, id, body.reason);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/store/orders/:id/items/:lineId/unavailable', { preHandler: pickGuard }, async (request) => {
    const { id, lineId } = z.object({ id: z.string().uuid(), lineId: z.string().uuid() }).parse(request.params);
    const body = MarkOrderItemUnavailableSchema.parse(request.body ?? {});
    const data = await service.markOrderItemUnavailable(request.principal!, id, lineId, body.reason);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/store/orders/:id/items/:lineId/alternatives', { preHandler: pickGuard }, async (request) => {
    const { id, lineId } = z.object({ id: z.string().uuid(), lineId: z.string().uuid() }).parse(request.params);
    if (!pool) throw new Error('Database is not configured.');
    const { AppError } = await import('../../utils/errors.js');
    const lRes = await pool.query<{
      warehouse_id: string;
      product_id: string;
      category_id: string | null;
      storage_condition: string;
      unit_price_inr: string;
    }>(
      `SELECT o.warehouse_id, ol.product_id, p.category_id, ol.storage_condition, ol.unit_price_inr::text
       FROM store_order_lines ol
       JOIN store_orders o ON o.id = ol.order_id
       JOIN products p ON p.id = ol.product_id
       WHERE ol.id = $1 AND ol.order_id = $2`,
      [lineId, id],
    );
    const line = lRes.rows[0];
    if (!line) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Order line not found.' });
    await service.resolveStoreId(request.principal!, line.warehouse_id);

    const origPrice = Number(line.unit_price_inr);
    const altRes = await pool.query<{
      product_id: string;
      sku_code: string;
      name: string;
      selling_price: string | null;
      mrp: string | null;
      avail: string;
      same_cat: boolean;
    }>(
      `SELECT p.id AS product_id, p.sku_code, p.name, p.selling_price::text, p.mrp::text,
              SUM(GREATEST(0, ib.on_hand_qty_base - ib.reserved_qty_base))::text AS avail,
              (p.category_id IS NOT NULL AND p.category_id = $3) AS same_cat
       FROM inventory_balances ib
       JOIN products p ON p.id = ib.product_id
       WHERE ib.warehouse_id = $1
         AND ib.stock_state = 'available'
         AND p.id <> $2
         AND p.status = 'active'
         AND (ib.on_hand_qty_base - ib.reserved_qty_base) > 0
         AND (p.category_id = $3 OR p.storage_condition = $4)
       GROUP BY p.id, p.sku_code, p.name, p.selling_price, p.mrp, p.category_id
       ORDER BY (p.category_id IS NOT NULL AND p.category_id = $3) DESC,
                ABS(COALESCE(p.selling_price, p.mrp, $5) - $5) ASC
       LIMIT 5`,
      [line.warehouse_id, line.product_id, line.category_id, line.storage_condition, origPrice],
    );

    const data = altRes.rows.map((a) => {
      const price = Number(a.selling_price ?? a.mrp ?? origPrice);
      return {
        productId: a.product_id,
        skuCode: a.sku_code,
        productName: a.name,
        sellingPrice: price,
        priceDiff: Math.round((price - origPrice) * 100) / 100,
        availableQty: Math.floor(Number(a.avail)),
        sameCategory: Boolean(a.same_cat),
      };
    });
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/store/orders/:id/items/:lineId/substitute', { preHandler: pickGuard }, async (request) => {
    const { id, lineId } = z.object({ id: z.string().uuid(), lineId: z.string().uuid() }).parse(request.params);
    const body = z.object({ suggestedProductId: z.string().uuid() }).parse(request.body);
    if (!pool) throw new Error('Database is not configured.');
    const { randomUUID } = await import('node:crypto');
    const { withTransaction } = await import('../../db/connection.js');
    const { AppError } = await import('../../utils/errors.js');

    const data = await withTransaction(pool, async (tx) => {
      const lRes = await tx.query<{ warehouse_id: string; product_id: string }>(
        `SELECT o.warehouse_id, ol.product_id
         FROM store_order_lines ol
         JOIN store_orders o ON o.id = ol.order_id
         WHERE ol.id = $1 AND ol.order_id = $2`,
        [lineId, id],
      );
      const line = lRes.rows[0];
      if (!line) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Order line not found.' });
      await service.resolveStoreId(request.principal!, line.warehouse_id);

      const subId = randomUUID();
      await tx.query(
        `INSERT INTO substitution_requests (id, order_id, order_line_id, original_product_id, suggested_product_id, status, expires_at)
         VALUES ($1,$2,$3,$4,$5,'pending',NOW() + INTERVAL '5 minutes')`,
        [subId, id, lineId, line.product_id, body.suggestedProductId],
      );
      await tx.query(
        `UPDATE store_order_lines SET status = 'unavailable', substitute_product_id = $2, short_pick_reason = 'Substitution sent to buyer', updated_at = NOW() WHERE id = $1`,
        [lineId, body.suggestedProductId],
      );
      storeOrderBus.emit(`store:${line.warehouse_id}`, { type: 'order.substitution_sent', orderId: id, lineId, subId });
      return { substitutionId: subId, orderId: id, lineId, suggestedProductId: body.suggestedProductId, status: 'pending' };
    });
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/store/dispatch/smart-batch', { preHandler: mgrGuard }, async (request) => {
    const body = z
      .object({
        storeId: z.string().uuid().optional(),
        maxClusterKm: z.number().min(0.1).max(3).default(0.5),
        commit: z.boolean().default(false),
      })
      .parse(request.body ?? {});
    const storeId = await service.resolveStoreId(request.principal!, body.storeId);
    if (!pool) throw new Error('Database is not configured.');
    const { haversineKm } = await import('../geo/geo.service.js');

    const [ordRes, riderRes] = await Promise.all([
      pool.query<{
        id: string;
        order_number: string;
        delivery_area: string;
        address_snapshot: Record<string, unknown> | null;
        placed_at: Date | string;
      }>(
        `SELECT id, order_number, delivery_area, address_snapshot, placed_at
         FROM store_orders
         WHERE warehouse_id = $1 AND status = 'ready_for_dispatch' AND assigned_rider_id IS NULL
         ORDER BY placed_at ASC
         LIMIT 50`,
        [storeId],
      ),
      pool.query<{
        id: string;
        full_name: string;
        shift_status: string;
        active_orders_count: number;
        cod_collected_inr: string;
        cod_limit_inr: string;
      }>(
        `SELECT id, full_name, shift_status, active_orders_count, cod_collected_inr::text, cod_limit_inr::text
         FROM riders
         WHERE warehouse_id = $1
           AND is_active = true
           AND shift_status IN ('available', 'returning', 'assigned')
           AND active_orders_count < 3
           AND cod_collected_inr <= cod_limit_inr
         ORDER BY CASE shift_status WHEN 'available' THEN 0 WHEN 'returning' THEN 1 ELSE 2 END,
                  active_orders_count ASC,
                  checked_in_at ASC NULLS LAST`,
        [storeId],
      ),
    ]);

    const pending = ordRes.rows.map((o) => ({
      id: o.id,
      orderNumber: o.order_number,
      deliveryArea: o.delivery_area,
      lat: typeof o.address_snapshot?.lat === 'number' ? o.address_snapshot.lat : null,
      lng: typeof o.address_snapshot?.lng === 'number' ? o.address_snapshot.lng : null,
    }));

    // Build dual-drop clusters (<= maxClusterKm apart, max 2 orders/cluster)
    const used = new Set<string>();
    const clusters: Array<{ orders: typeof pending; clusterDistanceKm: number }> = [];
    for (let i = 0; i < pending.length; i += 1) {
      const a = pending[i]!;
      if (used.has(a.id)) continue;
      used.add(a.id);
      const group = [a];
      let pairDist = 0;
      if (a.lat !== null && a.lng !== null) {
        for (let j = i + 1; j < pending.length; j += 1) {
          const b = pending[j]!;
          if (used.has(b.id) || b.lat === null || b.lng === null) continue;
          const d = haversineKm(a.lat, a.lng, b.lat, b.lng);
          if (d <= body.maxClusterKm) {
            used.add(b.id);
            group.push(b);
            pairDist = Math.round(d * 100) / 100;
            break;
          }
        }
      }
      clusters.push({ orders: group, clusterDistanceKm: pairDist });
    }

    const riders = riderRes.rows;
    const plan: Array<{
      riderId: string | null;
      riderName: string | null;
      clusterDistanceKm: number;
      committed: boolean;
      orders: Array<{ id: string; orderNumber: string; deliveryArea: string }>;
    }> = [];

    for (let idx = 0; idx < clusters.length; idx += 1) {
      const c = clusters[idx]!;
      const r = riders[idx % Math.max(1, riders.length)] ?? null;
      let committed = false;
      if (body.commit && r) {
        for (const o of c.orders) {
          await service.assignRider(request.principal!, o.id, { riderId: r.id });
        }
        committed = true;
      }
      plan.push({
        riderId: r?.id ?? null,
        riderName: r?.full_name ?? null,
        clusterDistanceKm: c.clusterDistanceKm,
        committed,
        orders: c.orders.map((o) => ({ id: o.id, orderNumber: o.orderNumber, deliveryArea: o.deliveryArea })),
      });
    }

    return {
      success: true,
      data: {
        pendingOrders: pending.length,
        availableRiders: riders.length,
        batchCount: plan.length,
        plan,
      },
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  app.get('/api/v1/store/riders', { preHandler: opsGuard }, async (request) => {
    const q = z.object({ storeId: z.string().uuid().optional() }).parse(request.query);
    const data = await service.listRiders(request.principal!, q.storeId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/store/riders', { preHandler: mgrGuard }, async (request) => {
    const body = CreateRiderSchema.parse(request.body);
    const data = await service.createRider(request.principal!, body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/store/orders/:id/assign-rider', { preHandler: mgrGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = AssignRiderSchema.parse(request.body);
    const data = await service.assignRider(request.principal!, id, body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/store/orders/:id/pickup-scan', { preHandler: opsGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = PickupScanBagSchema.parse(request.body);
    const data = await service.pickupScanBag(request.principal!, id, body.bagNumber);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/store/orders/:id/deliver', { preHandler: opsGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = z.object({ otp: z.string().optional(), codCollectedInr: z.number().optional() }).parse(request.body ?? {});
    const data = await service.deliverOrder(request.principal!, id, body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/store/settlements/reconciliation', { preHandler: mgrGuard }, async (request, reply) => {
    const q = z
      .object({
        clientId: z.string().uuid().optional(),
        format: z.enum(['json', 'csv']).default('json'),
      })
      .parse(request.query);
    if (!pool) throw new Error('Database is not configured.');

    const res = await pool.query<{
      client_id: string;
      seller_code: string;
      seller_name: string;
      line_count: string;
      gross_sales_inr: string;
      commission_inr: string;
      net_before_tax_inr: string;
    }>(
      `SELECT c.id AS client_id, c.code AS seller_code, c.display_name AS seller_name,
              COUNT(sl.id)::text AS line_count,
              COALESCE(SUM(sl.gross_amount_inr), 0)::text AS gross_sales_inr,
              COALESCE(SUM(sl.commission_amount_inr), 0)::text AS commission_inr,
              COALESCE(SUM(sl.net_amount_inr), 0)::text AS net_before_tax_inr
       FROM clients c
       LEFT JOIN seller_settlement_lines sl ON sl.client_id = c.id
       WHERE ($1::uuid IS NULL OR c.id = $1::uuid)
       GROUP BY c.id, c.code, c.display_name
       ORDER BY c.display_name ASC`,
      [q.clientId ?? null],
    );

    const dmgRes = await pool.query<{ client_id: string; claim_units: string }>(
      `SELECT client_id, COALESCE(SUM(ABS(qty_delta_base)), 0)::text AS claim_units
       FROM inventory_ledger_entries
       WHERE reason_code IN ('shrinkage_damaged', 'shrinkage_expired', 'rto_damaged')
         AND ($1::uuid IS NULL OR client_id = $1::uuid)
       GROUP BY client_id`,
      [q.clientId ?? null],
    );
    const dmgMap = new Map(dmgRes.rows.map((r) => [r.client_id, Number(r.claim_units)]));

    const rows = res.rows.map((r) => {
      const gross = Math.round(Number(r.gross_sales_inr) * 100) / 100;
      const commission = Math.round(Number(r.commission_inr) * 100) / 100;
      const tcs1Pct = Math.round(gross * 0.01 * 100) / 100;
      const tds1Pct = Math.round(gross * 0.01 * 100) / 100;
      const netPayable = Math.max(0, Math.round((gross - commission - tcs1Pct - tds1Pct) * 100) / 100);
      return {
        clientId: r.client_id,
        sellerCode: r.seller_code,
        sellerName: r.seller_name,
        orderLines: Number(r.line_count),
        grossSalesInr: gross,
        commissionInr: commission,
        tcs1PctInr: tcs1Pct,
        tds194o1PctInr: tds1Pct,
        damageAndRtoClaimUnits: dmgMap.get(r.client_id) ?? 0,
        netPayableAfterDeductionsInr: netPayable,
      };
    });

    if (q.format === 'csv') {
      const header = 'Seller Code,Seller Name,Lines,Gross Sales INR,Commission INR,TCS 1% INR,TDS 194-O 1% INR,Damage/RTO Units,Net Payable INR';
      const lines = rows.map(
        (x) =>
          `${x.sellerCode},"${x.sellerName}",${x.orderLines},${x.grossSalesInr},${x.commissionInr},${x.tcs1PctInr},${x.tds194o1PctInr},${x.damageAndRtoClaimUnits},${x.netPayableAfterDeductionsInr}`,
      );
      return reply
        .type('text/csv; charset=utf-8')
        .header('Content-Disposition', 'attachment; filename="orbit-seller-reconciliation.csv"')
        .send([header, ...lines].join('\n'));
    }

    return { success: true, data: rows, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/store/cod-reconciliations', { preHandler: mgrGuard }, async (request) => {
    const body = CodReconciliationSchema.parse(request.body);
    const data = await service.reconcileCod(request.principal!, body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/store/analytics/live', { preHandler: opsGuard }, async (request) => {
    const q = z.object({ storeId: z.string().uuid().optional() }).parse(request.query);
    const storeId = await service.resolveStoreId(request.principal!, q.storeId);
    if (!pool) throw new Error('Database is not configured.');

    const [storeRes, orderRes, invRes, riderRes, asnRes, putRes] = await Promise.all([
      pool.query<{
        id: string;
        code: string;
        name: string;
        is_paused: boolean;
        pause_reason: string | null;
        sla_minutes: number;
        service_radius_km: string | number | null;
      }>(
        `SELECT id, code, name, is_paused, pause_reason, sla_minutes, service_radius_km FROM warehouses WHERE id = $1`,
        [storeId],
      ),
      pool.query<{
        active_orders: string;
        new_count: string;
        picking_count: string;
        packing_count: string;
        ready_count: string;
        ofd_count: string;
        delivered_today: string;
        cancelled_today: string;
        failed_today: string;
        unassigned_ready: string;
        sla_breached: string;
        avg_pick_pack_min: string | null;
        avg_odt_min: string | null;
        revenue_today: string;
      }>(
        `SELECT
           COUNT(*) FILTER (WHERE status IN ('new','picking','packing','ready_for_dispatch','out_for_delivery'))::text AS active_orders,
           COUNT(*) FILTER (WHERE status = 'new')::text AS new_count,
           COUNT(*) FILTER (WHERE status = 'picking')::text AS picking_count,
           COUNT(*) FILTER (WHERE status = 'packing')::text AS packing_count,
           COUNT(*) FILTER (WHERE status = 'ready_for_dispatch')::text AS ready_count,
           COUNT(*) FILTER (WHERE status = 'out_for_delivery')::text AS ofd_count,
           COUNT(*) FILTER (WHERE status = 'delivered' AND delivered_at >= CURRENT_DATE)::text AS delivered_today,
           COUNT(*) FILTER (WHERE status = 'cancelled' AND cancelled_at >= CURRENT_DATE)::text AS cancelled_today,
           COUNT(*) FILTER (WHERE status = 'delivery_failed' AND updated_at >= CURRENT_DATE)::text AS failed_today,
           COUNT(*) FILTER (WHERE status = 'ready_for_dispatch' AND assigned_rider_id IS NULL)::text AS unassigned_ready,
           COUNT(*) FILTER (
             WHERE status IN ('new','picking','packing','ready_for_dispatch','out_for_delivery')
               AND EXTRACT(EPOCH FROM (NOW() - placed_at)) / 60.0 > sla_target_minutes
           )::text AS sla_breached,
           ROUND(AVG(EXTRACT(EPOCH FROM (packed_at - placed_at)) / 60.0) FILTER (WHERE packed_at IS NOT NULL), 1)::text AS avg_pick_pack_min,
           ROUND(AVG(EXTRACT(EPOCH FROM (delivered_at - placed_at)) / 60.0) FILTER (WHERE delivered_at IS NOT NULL), 1)::text AS avg_odt_min,
           COALESCE(SUM(total_inr) FILTER (WHERE status = 'delivered' AND delivered_at >= CURRENT_DATE), 0)::text AS revenue_today
         FROM store_orders
         WHERE warehouse_id = $1`,
        [storeId],
      ),
      pool.query<{ low_stock: string; out_of_stock: string; total_skus: string }>(
        `SELECT
           COUNT(*)::text AS total_skus,
           COUNT(*) FILTER (WHERE (on_hand_qty_base - reserved_qty_base) <= 5 AND (on_hand_qty_base - reserved_qty_base) > 0)::text AS low_stock,
           COUNT(*) FILTER (WHERE (on_hand_qty_base - reserved_qty_base) <= 0)::text AS out_of_stock
         FROM inventory_balances
         WHERE warehouse_id = $1 AND stock_state = 'available'`,
        [storeId],
      ),
      pool.query<{ total_riders: string; active_riders: string; available_riders: string; on_delivery: string }>(
        `SELECT
           COUNT(*) FILTER (WHERE is_active = true)::text AS total_riders,
           COUNT(*) FILTER (WHERE is_active = true AND shift_status IN ('available','assigned','on_delivery'))::text AS active_riders,
           COUNT(*) FILTER (WHERE is_active = true AND shift_status = 'available')::text AS available_riders,
           COUNT(*) FILTER (WHERE is_active = true AND shift_status = 'on_delivery')::text AS on_delivery
         FROM riders WHERE warehouse_id = $1`,
        [storeId],
      ),
      pool.query<{ pending_arrivals: string }>(
        `SELECT COUNT(*)::text AS pending_arrivals
         FROM inbound_orders
         WHERE warehouse_id = $1 AND status IN ('expected','arrived','receiving')`,
        [storeId],
      ),
      pool.query<{ pending_putaway: string }>(
        `SELECT COUNT(*)::text AS pending_putaway
         FROM putaway_tasks
         WHERE warehouse_id = $1 AND status IN ('pending','in_progress')`,
        [storeId],
      ),
    ]);

    const s = storeRes.rows[0];
    const o = orderRes.rows[0]!;
    const i = invRes.rows[0]!;
    const r = riderRes.rows[0]!;

    return {
      success: true,
      data: {
        store: s
          ? {
              warehouseId: s.id,
              code: s.code,
              name: s.name,
              isPaused: Boolean(s.is_paused),
              pauseReason: s.pause_reason,
              slaMinutes: Number(s.sla_minutes),
              serviceRadiusKm: s.service_radius_km === null ? null : Number(s.service_radius_km),
            }
          : null,
        orders: {
          active: Number(o.active_orders),
          new: Number(o.new_count),
          picking: Number(o.picking_count),
          packing: Number(o.packing_count),
          readyForDispatch: Number(o.ready_count),
          outForDelivery: Number(o.ofd_count),
          deliveredToday: Number(o.delivered_today),
          cancelledToday: Number(o.cancelled_today),
          failedToday: Number(o.failed_today),
          unassignedReady: Number(o.unassigned_ready),
          slaBreached: Number(o.sla_breached),
          avgPickPackMinutes: o.avg_pick_pack_min ? Number(o.avg_pick_pack_min) : null,
          avgOdtMinutes: o.avg_odt_min ? Number(o.avg_odt_min) : null,
          revenueTodayInr: Number(o.revenue_today),
        },
        inventory: {
          totalSkus: Number(i.total_skus),
          lowStock: Number(i.low_stock),
          outOfStock: Number(i.out_of_stock),
        },
        riders: {
          total: Number(r.total_riders),
          active: Number(r.active_riders),
          available: Number(r.available_riders),
          onDelivery: Number(r.on_delivery),
        },
        inbound: {
          pendingArrivals: Number(asnRes.rows[0]?.pending_arrivals ?? 0),
          pendingPutaway: Number(putRes.rows[0]?.pending_putaway ?? 0),
        },
      },
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  app.get('/api/v1/store/fee-settings', { preHandler: opsGuard }, async (request) => {
    const q = z.object({ storeId: z.string().uuid().optional() }).parse(request.query);
    const storeId = await service.resolveStoreId(request.principal!, q.storeId);
    if (!pool) throw new Error('Database is not configured.');
    const res = await pool.query<{
      warehouse_id: string;
      delivery_fee_inr: string;
      free_delivery_threshold_inr: string;
      handling_fee_inr: string;
      small_cart_fee_inr: string;
      small_cart_threshold_inr: string;
      platform_fee_inr: string;
      surge_fee_inr: string;
      rain_fee_inr: string;
      min_order_value_inr: string;
      surge_mode_enabled: boolean;
      rain_mode_enabled: boolean;
    }>(`SELECT * FROM store_fee_settings WHERE warehouse_id = $1 LIMIT 1`, [storeId]);
    const f = res.rows[0];
    return {
      success: true,
      data: f
        ? {
            warehouseId: f.warehouse_id,
            deliveryFeeInr: Number(f.delivery_fee_inr),
            freeDeliveryThresholdInr: Number(f.free_delivery_threshold_inr),
            handlingFeeInr: Number(f.handling_fee_inr),
            smallCartFeeInr: Number(f.small_cart_fee_inr),
            smallCartThresholdInr: Number(f.small_cart_threshold_inr),
            platformFeeInr: Number(f.platform_fee_inr),
            surgeFeeInr: Number(f.surge_fee_inr),
            rainFeeInr: Number(f.rain_fee_inr),
            minOrderValueInr: Number(f.min_order_value_inr),
            surgeModeEnabled: Boolean(f.surge_mode_enabled),
            rainModeEnabled: Boolean(f.rain_mode_enabled),
          }
        : {
            warehouseId: storeId,
            deliveryFeeInr: 25,
            freeDeliveryThresholdInr: 299,
            handlingFeeInr: 5,
            smallCartFeeInr: 15,
            smallCartThresholdInr: 149,
            platformFeeInr: 3,
            surgeFeeInr: 20,
            rainFeeInr: 25,
            minOrderValueInr: 99,
            surgeModeEnabled: false,
            rainModeEnabled: false,
          },
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  app.put('/api/v1/store/fee-settings', { preHandler: mgrGuard }, async (request) => {
    const body = z
      .object({
        warehouseId: z.string().uuid().optional(),
        deliveryFeeInr: z.number().min(0).max(500).default(25),
        freeDeliveryThresholdInr: z.number().min(0).max(10000).default(299),
        handlingFeeInr: z.number().min(0).max(200).default(5),
        smallCartFeeInr: z.number().min(0).max(200).default(15),
        smallCartThresholdInr: z.number().min(0).max(5000).default(149),
        platformFeeInr: z.number().min(0).max(100).default(3),
        surgeFeeInr: z.number().min(0).max(500).default(20),
        rainFeeInr: z.number().min(0).max(500).default(25),
        minOrderValueInr: z.number().min(0).max(5000).default(99),
        surgeModeEnabled: z.boolean().default(false),
        rainModeEnabled: z.boolean().default(false),
      })
      .parse(request.body);
    const storeId = await service.resolveStoreId(request.principal!, body.warehouseId);
    if (!pool) throw new Error('Database is not configured.');
    await pool.query(
      `INSERT INTO store_fee_settings (
         warehouse_id, delivery_fee_inr, free_delivery_threshold_inr, handling_fee_inr,
         small_cart_fee_inr, small_cart_threshold_inr, platform_fee_inr, surge_fee_inr,
         rain_fee_inr, min_order_value_inr, surge_mode_enabled, rain_mode_enabled, updated_by, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,NOW())
       ON CONFLICT (warehouse_id) DO UPDATE SET
         delivery_fee_inr = EXCLUDED.delivery_fee_inr,
         free_delivery_threshold_inr = EXCLUDED.free_delivery_threshold_inr,
         handling_fee_inr = EXCLUDED.handling_fee_inr,
         small_cart_fee_inr = EXCLUDED.small_cart_fee_inr,
         small_cart_threshold_inr = EXCLUDED.small_cart_threshold_inr,
         platform_fee_inr = EXCLUDED.platform_fee_inr,
         surge_fee_inr = EXCLUDED.surge_fee_inr,
         rain_fee_inr = EXCLUDED.rain_fee_inr,
         min_order_value_inr = EXCLUDED.min_order_value_inr,
         surge_mode_enabled = EXCLUDED.surge_mode_enabled,
         rain_mode_enabled = EXCLUDED.rain_mode_enabled,
         updated_by = EXCLUDED.updated_by,
         updated_at = NOW()`,
      [
        storeId,
        body.deliveryFeeInr,
        body.freeDeliveryThresholdInr,
        body.handlingFeeInr,
        body.smallCartFeeInr,
        body.smallCartThresholdInr,
        body.platformFeeInr,
        body.surgeFeeInr,
        body.rainFeeInr,
        body.minOrderValueInr,
        body.surgeModeEnabled,
        body.rainModeEnabled,
        request.principal!.userId,
      ],
    );
    return {
      success: true,
      data: { warehouseId: storeId, ...body },
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  app.get('/api/v1/buyer/products/:productId/variants', async (request) => {
    const { productId } = z.object({ productId: z.string().uuid() }).parse(request.params);
    const q = z.object({ warehouseId: z.string().uuid().optional() }).parse(request.query);
    if (!pool) throw new Error('Database is not configured.');

    const pRes = await pool.query<{ product_group_key: string | null }>(
      `SELECT product_group_key FROM products WHERE id = $1 LIMIT 1`,
      [productId],
    );
    const groupKey = pRes.rows[0]?.product_group_key;
    if (!groupKey) {
      return { success: true, data: { groupKey: null, variants: [] }, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
    }

    const res = await pool.query<{
      id: string;
      sku_code: string;
      name: string;
      mrp: string | null;
      selling_price: string | null;
      base_uom: string;
      avail: string;
    }>(
      `SELECT p.id, p.sku_code, p.name, p.mrp::text, p.selling_price::text, p.base_uom,
              COALESCE(SUM(GREATEST(0, ib.on_hand_qty_base - ib.reserved_qty_base)) FILTER (
                WHERE ($2::uuid IS NULL OR ib.warehouse_id = $2::uuid) AND ib.stock_state = 'available'
              ), 0)::text AS avail
       FROM products p
       LEFT JOIN inventory_balances ib ON ib.product_id = p.id
       WHERE p.product_group_key = $1 AND p.status = 'active'
       GROUP BY p.id, p.sku_code, p.name, p.mrp, p.selling_price, p.base_uom
       ORDER BY COALESCE(p.selling_price, p.mrp, 0) ASC, p.sku_code ASC`,
      [groupKey, q.warehouseId ?? null],
    );

    const variants = res.rows.map((v) => {
      const avail = Math.floor(Number(v.avail));
      const sellingPrice = Number(v.selling_price ?? v.mrp ?? 0);
      const mrp = Number(v.mrp ?? sellingPrice);
      return {
        productId: v.id,
        skuCode: v.sku_code,
        name: v.name,
        baseUom: v.base_uom,
        mrp,
        sellingPrice,
        availableQty: avail,
        inStock: avail > 0,
        isCurrent: v.id === productId,
      };
    });

    return {
      success: true,
      data: { groupKey, variants },
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  app.post('/api/v1/buyer/cart/quote', async (request) => {
    const body = z
      .object({
        warehouseId: z.string().uuid(),
        items: z
          .array(
            z.object({
              productId: z.string().uuid(),
              quantity: z.number().int().min(1).max(50),
            }),
          )
          .min(1)
          .max(100),
        couponCode: z.string().trim().max(40).optional(),
      })
      .parse(request.body);
    if (!pool) throw new Error('Database is not configured.');

    const productIds = body.items.map((i) => i.productId);
    const [whRes, feeRes, prodRes, stockRes] = await Promise.all([
      pool.query<{ sla_minutes: number; is_paused: boolean }>(
        `SELECT sla_minutes, is_paused FROM warehouses WHERE id = $1 LIMIT 1`,
        [body.warehouseId],
      ),
      pool.query<{
        delivery_fee_inr: string;
        free_delivery_threshold_inr: string;
        handling_fee_inr: string;
        small_cart_fee_inr: string;
        small_cart_threshold_inr: string;
        platform_fee_inr: string;
        surge_fee_inr: string;
        rain_fee_inr: string;
        min_order_value_inr: string;
        surge_mode_enabled: boolean;
        rain_mode_enabled: boolean;
      }>(`SELECT * FROM store_fee_settings WHERE warehouse_id = $1 LIMIT 1`, [body.warehouseId]),
      pool.query<{ id: string; sku_code: string; name: string; mrp: string | null; selling_price: string | null; status: string }>(
        `SELECT id, sku_code, name, mrp::text, selling_price::text, status FROM products WHERE id = ANY($1::uuid[])`,
        [productIds],
      ),
      pool.query<{ product_id: string; avail: string }>(
        `SELECT product_id, SUM(GREATEST(0, on_hand_qty_base - reserved_qty_base))::text AS avail
         FROM inventory_balances
         WHERE warehouse_id = $1 AND product_id = ANY($2::uuid[]) AND stock_state = 'available'
         GROUP BY product_id`,
        [body.warehouseId, productIds],
      ),
    ]);

    const f = feeRes.rows[0];
    const cfg = {
      deliveryFee: f ? Number(f.delivery_fee_inr) : 25,
      freeDeliveryThreshold: f ? Number(f.free_delivery_threshold_inr) : 299,
      handlingFee: f ? Number(f.handling_fee_inr) : 5,
      smallCartFee: f ? Number(f.small_cart_fee_inr) : 15,
      smallCartThreshold: f ? Number(f.small_cart_threshold_inr) : 149,
      platformFee: f ? Number(f.platform_fee_inr) : 3,
      surgeFee: f && f.surge_mode_enabled ? Number(f.surge_fee_inr) : 0,
      rainFee: f && f.rain_mode_enabled ? Number(f.rain_fee_inr) : 0,
      minOrderValue: f ? Number(f.min_order_value_inr) : 99,
    };

    const prodMap = new Map(prodRes.rows.map((p) => [p.id, p]));
    const stockMap = new Map(stockRes.rows.map((s) => [s.product_id, Math.floor(Number(s.avail))]));

    let mrpTotal = 0;
    let itemTotal = 0;
    let allInStock = true;
    const quotedItems = body.items.map((reqItem) => {
      const p = prodMap.get(reqItem.productId);
      const avail = stockMap.get(reqItem.productId) ?? 0;
      const inStock = Boolean(p && p.status === 'active' && avail >= reqItem.quantity);
      if (!inStock) allInStock = false;
      const sellingPrice = p ? Number(p.selling_price ?? p.mrp ?? 0) : 0;
      const mrp = p ? Number(p.mrp ?? sellingPrice) : 0;
      const lineTotal = Math.round(sellingPrice * reqItem.quantity * 100) / 100;
      itemTotal += lineTotal;
      mrpTotal += mrp * reqItem.quantity;
      return {
        productId: reqItem.productId,
        skuCode: p?.sku_code ?? null,
        name: p?.name ?? 'Unavailable Item',
        requestedQty: reqItem.quantity,
        availableQty: avail,
        inStock,
        mrp,
        sellingPrice,
        lineTotal,
      };
    });

    itemTotal = Math.round(itemTotal * 100) / 100;
    const productDiscount = Math.max(0, Math.round((mrpTotal - itemTotal) * 100) / 100);

    // Live coupon validation
    let coupon: { applied: boolean; code: string | null; discountInr: number; reason?: string } = {
      applied: false,
      code: null,
      discountInr: 0,
    };
    if (body.couponCode?.trim()) {
      const code = body.couponCode.trim().toUpperCase();
      const cRes = await pool.query<{
        code: string;
        discount_type: 'flat' | 'percent';
        discount_value: string;
        min_cart_inr: string;
        max_discount_inr: string | null;
        is_active: boolean;
      }>(`SELECT code, discount_type, discount_value::text, min_cart_inr::text, max_discount_inr::text, is_active FROM coupons WHERE UPPER(code) = $1 LIMIT 1`, [code]);
      const c = cRes.rows[0];
      if (!c || !c.is_active) {
        coupon = { applied: false, code, discountInr: 0, reason: 'Invalid or expired coupon code.' };
      } else if (itemTotal < Number(c.min_cart_inr)) {
        coupon = {
          applied: false,
          code,
          discountInr: 0,
          reason: `Add ₹${Math.ceil(Number(c.min_cart_inr) - itemTotal)} more to apply ${code}.`,
        };
      } else {
        let disc = c.discount_type === 'flat' ? Number(c.discount_value) : (itemTotal * Number(c.discount_value)) / 100;
        if (c.max_discount_inr) disc = Math.min(disc, Number(c.max_discount_inr));
        disc = Math.min(itemTotal, Math.round(disc * 100) / 100);
        coupon = { applied: true, code: c.code, discountInr: disc };
      }
    }

    const deliveryFee = itemTotal >= cfg.freeDeliveryThreshold ? 0 : cfg.deliveryFee;
    const smallCartFee = itemTotal < cfg.smallCartThreshold ? cfg.smallCartFee : 0;
    const totalPayable = Math.max(
      0,
      Math.round((itemTotal - coupon.discountInr + deliveryFee + cfg.handlingFee + smallCartFee + cfg.platformFee + cfg.surgeFee + cfg.rainFee) * 100) / 100,
    );

    return {
      success: true,
      data: {
        warehouseId: body.warehouseId,
        storePaused: Boolean(whRes.rows[0]?.is_paused),
        etaMinutes: Number(whRes.rows[0]?.sla_minutes ?? 12),
        allInStock,
        meetsMinOrder: itemTotal >= cfg.minOrderValue,
        minOrderShortfallInr: Math.max(0, Math.round((cfg.minOrderValue - itemTotal) * 100) / 100),
        freeDeliveryShortfallInr: Math.max(0, Math.round((cfg.freeDeliveryThreshold - itemTotal) * 100) / 100),
        items: quotedItems,
        coupon,
        bill: {
          itemTotalInr: itemTotal,
          productDiscountInr: productDiscount,
          couponDiscountInr: coupon.discountInr,
          deliveryFeeInr: deliveryFee,
          handlingFeeInr: cfg.handlingFee,
          smallCartFeeInr: smallCartFee,
          platformFeeInr: cfg.platformFee,
          surgeFeeInr: cfg.surgeFee,
          rainFeeInr: cfg.rainFee,
          totalPayableInr: totalPayable,
        },
      },
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  app.get('/api/v1/buyer/stores/:warehouseId/fees', async (request) => {
    const { warehouseId } = z.object({ warehouseId: z.string().uuid() }).parse(request.params);
    if (!pool) throw new Error('Database is not configured.');
    const res = await pool.query<{
      delivery_fee_inr: string;
      free_delivery_threshold_inr: string;
      handling_fee_inr: string;
      small_cart_fee_inr: string;
      small_cart_threshold_inr: string;
      platform_fee_inr: string;
      surge_fee_inr: string;
      rain_fee_inr: string;
      min_order_value_inr: string;
      surge_mode_enabled: boolean;
      rain_mode_enabled: boolean;
    }>(`SELECT * FROM store_fee_settings WHERE warehouse_id = $1 LIMIT 1`, [warehouseId]);
    const f = res.rows[0];
    return {
      success: true,
      data: f
        ? {
            warehouseId,
            deliveryFeeInr: Number(f.delivery_fee_inr),
            freeDeliveryThresholdInr: Number(f.free_delivery_threshold_inr),
            handlingFeeInr: Number(f.handling_fee_inr),
            smallCartFeeInr: Number(f.small_cart_fee_inr),
            smallCartThresholdInr: Number(f.small_cart_threshold_inr),
            platformFeeInr: Number(f.platform_fee_inr),
            surgeFeeInr: f.surge_mode_enabled ? Number(f.surge_fee_inr) : 0,
            rainFeeInr: f.rain_mode_enabled ? Number(f.rain_fee_inr) : 0,
            minOrderValueInr: Number(f.min_order_value_inr),
            surgeModeEnabled: Boolean(f.surge_mode_enabled),
            rainModeEnabled: Boolean(f.rain_mode_enabled),
          }
        : {
            warehouseId,
            deliveryFeeInr: 25,
            freeDeliveryThresholdInr: 299,
            handlingFeeInr: 5,
            smallCartFeeInr: 15,
            smallCartThresholdInr: 149,
            platformFeeInr: 3,
            surgeFeeInr: 0,
            rainFeeInr: 0,
            minOrderValueInr: 99,
            surgeModeEnabled: false,
            rainModeEnabled: false,
          },
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  app.get('/api/v1/store/status', { preHandler: opsGuard }, async (request) => {
    const q = z.object({ storeId: z.string().uuid().optional() }).parse(request.query);
    const storeId = await service.resolveStoreId(request.principal!, q.storeId);
    if (!pool) {
      throw new Error('Database is not configured.');
    }
    const res = await pool.query<{
      id: string;
      code: string;
      name: string;
      is_paused: boolean;
      pause_reason: string | null;
      sla_minutes: number;
      lat: string | number | null;
      lng: string | number | null;
      service_radius_km: string | number | null;
    }>(
      `SELECT id, code, name, is_paused, pause_reason, sla_minutes, lat, lng, service_radius_km
       FROM warehouses WHERE id = $1 LIMIT 1`,
      [storeId],
    );
    const w = res.rows[0];
    return {
      success: true,
      data: w
        ? {
            warehouseId: w.id,
            code: w.code,
            name: w.name,
            isPaused: Boolean(w.is_paused),
            pauseReason: w.pause_reason,
            slaMinutes: Number(w.sla_minutes),
            lat: w.lat === null ? null : Number(w.lat),
            lng: w.lng === null ? null : Number(w.lng),
            serviceRadiusKm: w.service_radius_km === null ? null : Number(w.service_radius_km),
          }
        : null,
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  app.post('/api/v1/store/pause', { preHandler: mgrGuard }, async (request) => {
    const body = z
      .object({ warehouseId: z.string().uuid().optional(), paused: z.boolean(), reason: z.string().optional() })
      .parse(request.body);
    const warehouseId = await service.resolveStoreId(request.principal!, body.warehouseId);
    const data = await service.toggleStorePause(request.principal!, warehouseId, body.paused, body.reason);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.patch('/api/v1/store/riders/:riderId', { preHandler: mgrGuard }, async (request) => {
    const { riderId } = z.object({ riderId: z.string().uuid() }).parse(request.params);
    const body = z
      .object({
        warehouseId: z.string().uuid().optional(),
        isActive: z.boolean().optional(),
        vehicleNumber: z.string().trim().max(32).optional(),
        codLimitInr: z.number().min(0).max(200000).optional(),
      })
      .parse(request.body ?? {});
    const storeId = await service.resolveStoreId(request.principal!, body.warehouseId);
    if (!pool) throw new Error('Database is not configured.');
    const res = await pool.query<{
      id: string;
      full_name: string;
      phone: string;
      vehicle_number: string | null;
      is_active: boolean;
      cod_limit_inr: string | number;
      shift_status: string;
    }>(
      `UPDATE riders
       SET is_active = COALESCE($3, is_active),
           vehicle_number = COALESCE($4, vehicle_number),
           cod_limit_inr = COALESCE($5, cod_limit_inr),
           updated_at = NOW()
       WHERE id = $1 AND warehouse_id = $2
       RETURNING id, full_name, phone, vehicle_number, is_active, cod_limit_inr, shift_status`,
      [riderId, storeId, body.isActive ?? null, body.vehicleNumber ?? null, body.codLimitInr ?? null],
    );
    const r = res.rows[0];
    return {
      success: true,
      data: r
        ? {
            id: r.id,
            fullName: r.full_name,
            phone: r.phone,
            vehicleNumber: r.vehicle_number,
            isActive: r.is_active,
            codLimitInr: Number(r.cod_limit_inr),
            shiftStatus: r.shift_status,
          }
        : null,
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  app.get('/api/v1/store/staff/shift/current', { preHandler: opsGuard }, async (request) => {
    const q = z.object({ storeId: z.string().uuid().optional() }).parse(request.query);
    const storeId = await service.resolveStoreId(request.principal!, q.storeId);
    if (!pool) throw new Error('Database is not configured.');
    const res = await pool.query<{ id: string; clocked_in_at: Date | string; notes: string | null }>(
      `SELECT id, clocked_in_at, notes FROM store_staff_shifts
       WHERE user_id = $1 AND warehouse_id = $2 AND clocked_out_at IS NULL
       ORDER BY clocked_in_at DESC LIMIT 1`,
      [request.principal!.userId, storeId],
    );
    const s = res.rows[0];
    return {
      success: true,
      data: s
        ? {
            shiftId: s.id,
            active: true,
            clockedInAt: s.clocked_in_at instanceof Date ? s.clocked_in_at.toISOString() : new Date(s.clocked_in_at).toISOString(),
            notes: s.notes,
          }
        : { shiftId: null, active: false, clockedInAt: null, notes: null },
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  app.post('/api/v1/store/staff/shift/clock-in', { preHandler: opsGuard }, async (request) => {
    const body = z.object({ warehouseId: z.string().uuid().optional(), notes: z.string().trim().max(240).optional() }).parse(request.body ?? {});
    const storeId = await service.resolveStoreId(request.principal!, body.warehouseId);
    if (!pool) throw new Error('Database is not configured.');
    const { randomUUID } = await import('node:crypto');
    const existing = await pool.query<{ id: string }>(
      `SELECT id FROM store_staff_shifts WHERE user_id = $1 AND warehouse_id = $2 AND clocked_out_at IS NULL LIMIT 1`,
      [request.principal!.userId, storeId],
    );
    if (existing.rows[0]) {
      return {
        success: true,
        data: { shiftId: existing.rows[0].id, active: true, alreadyClockedIn: true },
        meta: { requestId: request.id, timestamp: new Date().toISOString() },
      };
    }
    const id = randomUUID();
    await pool.query(
      `INSERT INTO store_staff_shifts (id, user_id, warehouse_id, notes) VALUES ($1,$2,$3,$4)`,
      [id, request.principal!.userId, storeId, body.notes ?? null],
    );
    return {
      success: true,
      data: { shiftId: id, active: true, clockedInAt: new Date().toISOString() },
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  app.post('/api/v1/store/staff/shift/clock-out', { preHandler: opsGuard }, async (request) => {
    const body = z.object({ warehouseId: z.string().uuid().optional() }).parse(request.body ?? {});
    const storeId = await service.resolveStoreId(request.principal!, body.warehouseId);
    if (!pool) throw new Error('Database is not configured.');
    await pool.query(
      `UPDATE store_staff_shifts SET clocked_out_at = NOW()
       WHERE user_id = $1 AND warehouse_id = $2 AND clocked_out_at IS NULL`,
      [request.principal!.userId, storeId],
    );
    return {
      success: true,
      data: { active: false, clockedOutAt: new Date().toISOString() },
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  app.get('/api/v1/store/staff', { preHandler: mgrGuard }, async (request) => {
    const q = z.object({ storeId: z.string().uuid().optional() }).parse(request.query);
    const data = await service.listStoreStaff(request.principal!, q.storeId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/store/staff', { preHandler: mgrGuard }, async (request) => {
    const body = CreateStoreStaffSchema.parse(request.body);
    const data = await service.createStoreStaff(request.principal!, body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.patch('/api/v1/store/staff/:userId', { preHandler: mgrGuard }, async (request) => {
    const { userId } = z.object({ userId: z.string().uuid() }).parse(request.params);
    const body = z
      .object({
        warehouseId: z.string().uuid().optional(),
        pin: z.string().regex(/^\d{4,6}$/).optional(),
        isActive: z.boolean().optional(),
      })
      .parse(request.body ?? {});
    const storeId = await service.resolveStoreId(request.principal!, body.warehouseId);
    if (!pool) throw new Error('Database is not configured.');
    if (body.pin) {
      const { createHash } = await import('node:crypto');
      const pinHash = createHash('sha256').update(`wkqc-pin:${body.pin.trim()}`).digest('hex');
      await pool.query(
        `INSERT INTO store_staff_pins (user_id, warehouse_id, pin_hash)
         VALUES ($1,$2,$3)
         ON CONFLICT (user_id, warehouse_id) DO UPDATE SET pin_hash = EXCLUDED.pin_hash, updated_at = NOW()`,
        [userId, storeId, pinHash],
      );
    }
    if (body.isActive !== undefined) {
      await pool.query(`UPDATE users SET is_active = $2 WHERE id = $1`, [userId, body.isActive]);
    }
    return {
      success: true,
      data: { userId, warehouseId: storeId, pinUpdated: Boolean(body.pin), isActive: body.isActive },
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });
}

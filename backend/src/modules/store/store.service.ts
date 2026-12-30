import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { withTransaction, type DbPool, type SqlQueryable } from '../../db/connection.js';
import { assertWarehouseScope, type RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import { hashPassword } from '../auth/password.js';
import { CategoriesService } from '../categories/categories.service.js';
import { MasterDataService } from '../masterData/masterData.service.js';

export const storeOrderBus = new EventEmitter();
storeOrderBus.setMaxListeners(100);

function toIso(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

function toDateOnly(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  if (val instanceof Date) {
    const yyyy = val.getFullYear();
    const mm = String(val.getMonth() + 1).padStart(2, '0');
    const dd = String(val.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }
  return String(val).slice(0, 10);
}

function hashPin(pin: string): string {
  return createHash('sha256').update(`wkqc-pin:${pin.trim()}`).digest('hex');
}

function checkTempRange(storageCondition: string, tempC: number): { valid: boolean; reason?: string } {
  if (storageCondition === 'frozen') {
    if (tempC > -15) {
      return { valid: false, reason: `Frozen temperature ${tempC}°C exceeds max threshold (-15°C)` };
    }
  } else if (storageCondition === 'chilled') {
    if (tempC < 0 || tempC > 8) {
      return { valid: false, reason: `Chilled temperature ${tempC}°C outside 0–8°C threshold` };
    }
  }
  return { valid: true };
}

export class StoreService {
  private readonly categories: CategoriesService;
  private readonly masterData: MasterDataService;

  constructor(private readonly pool: DbPool | null) {
    this.categories = new CategoriesService(pool);
    this.masterData = new MasterDataService(pool);
  }

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database is not configured.',
      });
    }
    return this.pool;
  }

  public async resolveStoreId(principal: RequestPrincipal, requestedStoreId?: string): Promise<string> {
    const pool = this.requirePool();
    if (requestedStoreId) {
      if (
        !principal.hasGlobalWarehouseAccess &&
        !principal.roles.includes('super_admin') &&
        !principal.roles.includes('master_data_admin') &&
        !principal.warehouseIds.includes(requestedStoreId)
      ) {
        throw new AppError({
          statusCode: 403,
          code: 'FORBIDDEN_SCOPE',
          message: `Access denied for dark store ${requestedStoreId}.`,
        });
      }
      return requestedStoreId;
    }
    if (principal.warehouseIds.length > 0) {
      return principal.warehouseIds[0]!;
    }
    const res = await pool.query<{ id: string }>(
      `SELECT id FROM warehouses WHERE status = 'active' ORDER BY created_at DESC LIMIT 1`,
    );
    if (!res.rows[0]) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'No active dark store found.' });
    }
    return res.rows[0].id;
  }

  /** Ensures receiving_staging and quarantine staging bins exist on the store. */
  private async ensureStagingLocations(tx: SqlQueryable, warehouseId: string): Promise<{ receivingLocId: string; quarantineLocId: string }> {
    let zoneRes = await tx.query<{ id: string }>(
      `SELECT id FROM zones WHERE warehouse_id = $1 ORDER BY created_at ASC LIMIT 1`,
      [warehouseId],
    );
    let zoneId = zoneRes.rows[0]?.id;
    if (!zoneId) {
      zoneId = randomUUID();
      await tx.query(
        `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status)
         VALUES ($1,$2,'RECV','Receiving Staging','ambient','non_hazardous','shared','active')`,
        [zoneId, warehouseId],
      );
    }

    const findOrMake = async (code: string, locType: 'receiving' | 'quarantine') => {
      const existing = await tx.query<{ id: string }>(
        `SELECT id FROM locations WHERE warehouse_id = $1 AND location_code = $2`,
        [warehouseId, code],
      );
      if (existing.rows[0]) return existing.rows[0].id;
      const locId = randomUUID();
      await tx.query(
        `INSERT INTO locations (
           id, warehouse_id, zone_id, parent_location_id, location_code, barcode_value, qr_payload,
           level_type, location_type, is_leaf_storable,
           is_putaway_eligible, is_picking_eligible, is_replenishment_eligible, is_receiving_eligible, is_dispatch_eligible,
           capacity_enforcement, status
         ) VALUES ($1,$2,$3,NULL,$4,$4,$5,'floor_bay',$6,true,true,false,false,true,false,'none','active')`,
        [locId, warehouseId, zoneId, code, JSON.stringify({ kind: 'location', locationCode: code }), locType],
      );
      return locId;
    };

    const receivingLocId = await findOrMake('RECV-DOCK-01', 'receiving');
    const quarantineLocId = await findOrMake('QUAR-DOCK-01', 'quarantine');
    return { receivingLocId, quarantineLocId };
  }

  private async upsertBalanceAndLedger(
    tx: SqlQueryable,
    params: {
      warehouseId: string;
      clientId: string;
      productId: string;
      locationId: string;
      baseUom: string;
      stockState: 'available' | 'quarantined' | 'blocked' | 'damaged';
      batchNumber: string | null;
      expiryDate: string | null;
      qtyDelta: number;
      movementType: string;
      sourceEntityType: string;
      sourceEntityId: string;
      reasonCode: string;
      actorId: string;
      actorRole: string;
    },
  ) {
    const existing = await tx.query<{ id: string; on_hand_qty_base: string; reserved_qty_base: string }>(
      `SELECT id, on_hand_qty_base, reserved_qty_base
       FROM inventory_balances
       WHERE warehouse_id = $1 AND client_id = $2 AND product_id = $3 AND location_id = $4
         AND stock_state = $5 AND COALESCE(batch_number, '') = COALESCE($6, '')
         AND expiry_date IS NOT DISTINCT FROM $7::date
         AND serial_number IS NULL
       FOR UPDATE`,
      [
        params.warehouseId,
        params.clientId,
        params.productId,
        params.locationId,
        params.stockState,
        params.batchNumber,
        params.expiryDate,
      ],
    );

    let balanceId: string;
    let afterQty: number;
    if (existing.rows[0]) {
      balanceId = existing.rows[0].id;
      const current = Number(existing.rows[0].on_hand_qty_base);
      afterQty = Math.round((current + params.qtyDelta) * 10000) / 10000;
      if (afterQty < 0) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Insufficient stock balance for movement.' });
      }
      await tx.query(
        `UPDATE inventory_balances
         SET on_hand_qty_base = $2, last_movement_at = NOW(), updated_at = NOW()
         WHERE id = $1`,
        [balanceId, afterQty],
      );
    } else {
      if (params.qtyDelta < 0) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Balance not found for debit movement.' });
      }
      balanceId = randomUUID();
      afterQty = params.qtyDelta;
      await tx.query(
        `INSERT INTO inventory_balances (
           id, warehouse_id, client_id, product_id, location_id, base_uom, stock_state,
           batch_number, expiry_date, on_hand_qty_base, reserved_qty_base, first_received_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::date,$10,0,NOW())`,
        [
          balanceId,
          params.warehouseId,
          params.clientId,
          params.productId,
          params.locationId,
          params.baseUom,
          params.stockState,
          params.batchNumber,
          params.expiryDate,
          afterQty,
        ],
      );
    }

    const ledgerId = randomUUID();
    const entryNum = `LED-${Date.now().toString().slice(-6)}-${randomUUID().slice(0, 6).toUpperCase()}`;
    await tx.query(
      `INSERT INTO inventory_ledger_entries (
         id, entry_number, warehouse_id, client_id, product_id, location_id, balance_id,
         base_uom, stock_state, batch_number, expiry_date, movement_type,
         qty_delta_base, balance_after_base, source_module, source_entity_type, source_entity_id,
         reason_code, actor_id, actor_role, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::date,$12,$13,$14,'store',$15,$16,$17,$18,$19,NOW())`,
      [
        ledgerId,
        entryNum,
        params.warehouseId,
        params.clientId,
        params.productId,
        params.locationId,
        balanceId,
        params.baseUom,
        params.stockState,
        params.batchNumber,
        params.expiryDate,
        params.movementType,
        params.qtyDelta,
        afterQty,
        params.sourceEntityType,
        params.sourceEntityId,
        params.reasonCode,
        params.actorId,
        params.actorRole,
      ],
    );

    return { balanceId, afterQty, ledgerId };
  }

  // =========================================================================
  // 1. Arrivals, Receiving, Temperature Quarantine & Unit Stickers (AC-3.01, AC-3.02)
  // =========================================================================
  public async listArrivals(principal: RequestPrincipal, requestedStoreId?: string) {
    const pool = this.requirePool();
    const storeId = await this.resolveStoreId(principal, requestedStoreId);
    const res = await pool.query<{
      id: string;
      inbound_number: string;
      client_id: string;
      seller_name: string;
      seller_status: string;
      status: string;
      expected_date: Date | string | null;
      slot_label: string | null;
      vehicle_number: string | null;
      driver_name: string | null;
      is_walk_in: boolean;
      receipt_id: string | null;
      receipt_status: string | null;
      grn_number: string | null;
    }>(
      `SELECT o.id, o.inbound_number, o.client_id, c.display_name AS seller_name,
              o.seller_status, o.status, o.expected_date, s.slot_label, o.vehicle_number, o.driver_name,
              o.is_walk_in, r.id AS receipt_id, r.status AS receipt_status, r.grn_number
       FROM inbound_orders o
       JOIN clients c ON c.id = o.client_id
       LEFT JOIN receiving_slots s ON s.id = o.receiving_slot_id
       LEFT JOIN receipts r ON r.inbound_order_id = o.id
       WHERE o.warehouse_id = $1 AND o.status <> 'cancelled'
       ORDER BY o.expected_date DESC NULLS LAST, o.created_at DESC
       LIMIT 100`,
      [storeId],
    );
    return res.rows.map((r) => ({
      id: r.id,
      asnNumber: r.inbound_number,
      clientId: r.client_id,
      sellerName: r.seller_name,
      sellerStatus: r.seller_status,
      status: r.status,
      expectedDate: r.expected_date ? String(r.expected_date).slice(0, 10) : null,
      slotLabel: r.slot_label,
      vehicleNumber: r.vehicle_number,
      driverName: r.driver_name,
      isWalkIn: r.is_walk_in,
      receiptId: r.receipt_id,
      receiptStatus: r.receipt_status,
      grnNumber: r.grn_number,
    }));
  }

  public async arriveAsnAndOpenReceipt(principal: RequestPrincipal, asnId: string) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const asnRes = await tx.query<{
        id: string;
        warehouse_id: string;
        client_id: string;
        inbound_number: string;
        vehicle_number: string | null;
        carrier_name: string | null;
      }>(
        `SELECT id, warehouse_id, client_id, inbound_number, vehicle_number, carrier_name
         FROM inbound_orders WHERE id = $1`,
        [asnId],
      );
      const asn = asnRes.rows[0];
      if (!asn) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'ASN not found.' });
      await this.resolveStoreId(principal, asn.warehouse_id);

      await tx.query(
        `UPDATE inbound_orders SET status = 'receiving', seller_status = 'counting', arrived_at = COALESCE(arrived_at, NOW()), checked_in_by = COALESCE(checked_in_by, $2), updated_at = NOW() WHERE id = $1`,
        [asnId, principal.userId],
      );

      let recRes = await tx.query<{ id: string; grn_number: string }>(
        `SELECT id, grn_number FROM receipts WHERE inbound_order_id = $1`,
        [asnId],
      );
      let receiptId = recRes.rows[0]?.id;
      let grnNumber = recRes.rows[0]?.grn_number;

      if (!receiptId) {
        const { receivingLocId, quarantineLocId } = await this.ensureStagingLocations(tx, asn.warehouse_id);
        receiptId = randomUUID();
        grnNumber = `GRN-${Date.now().toString().slice(-6)}-${receiptId.slice(0, 4).toUpperCase()}`;
        await tx.query(
          `INSERT INTO receipts (
             id, warehouse_id, client_id, inbound_order_id, grn_number,
             receiving_location_id, quarantine_location_id, vehicle_number, carrier_name,
             arrived_at, status, received_by
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW(),'in_progress',$10)`,
          [
            receiptId,
            asn.warehouse_id,
            asn.client_id,
            asnId,
            grnNumber,
            receivingLocId,
            quarantineLocId,
            asn.vehicle_number,
            asn.carrier_name,
            principal.userId,
          ],
        );

        const linesRes = await tx.query<{
          id: string;
          product_id: string;
          expected_uom_code: string;
          expected_qty: string | number;
          batch_number: string | null;
          expiry_date: Date | string | null;
        }>(
          `SELECT id, product_id, expected_uom_code, expected_qty, batch_number, expiry_date
           FROM inbound_lines WHERE inbound_order_id = $1 ORDER BY line_number ASC`,
          [asnId],
        );

        for (const ln of linesRes.rows) {
          const lineId = randomUUID();
          await tx.query(
            `INSERT INTO receipt_lines (
               id, receipt_id, inbound_line_id, client_id, product_id, counted_uom_code,
               uom_multiplier_snapshot, counted_qty, accepted_qty, damaged_qty, rejected_qty,
               accepted_base_qty, damaged_base_qty, rejected_base_qty, recorded_by
             ) VALUES ($1,$2,$3,$4,$5,$6,1,0,0,0,0,0,0,0,$7)`,
            [lineId, receiptId, ln.id, asn.client_id, ln.product_id, ln.expected_uom_code, principal.userId],
          );
        }
      }

      return this.getReceiptDetail(receiptId, tx);
    });
  }

  public async getReceiptDetail(receiptId: string, db?: SqlQueryable) {
    const queryable = db ?? this.requirePool();
    const recRes = await queryable.query<{
      id: string;
      warehouse_id: string;
      client_id: string;
      inbound_order_id: string | null;
      grn_number: string;
      status: string;
      receiving_location_id: string;
      quarantine_location_id: string | null;
      completed_at: Date | string | null;
    }>(`SELECT * FROM receipts WHERE id = $1`, [receiptId]);
    const rec = recRes.rows[0];
    if (!rec) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Receipt not found.' });

    const linesRes = await queryable.query<{
      id: string;
      inbound_line_id: string | null;
      product_id: string;
      sku_code: string;
      product_name: string;
      storage_condition: string;
      expected_qty: string | number | null;
      counted_qty: string | number;
      accepted_qty: string | number;
      damaged_qty: string | number;
      rejected_qty: string | number;
      rejected_expiry_qty: string | number;
      rejected_temp_qty: string | number;
      excess_qty: string | number;
      measured_temp_c: string | number | null;
      temp_out_of_range: boolean;
      batch_number: string | null;
      expiry_date: Date | string | null;
    }>(
      `SELECT rl.*, p.sku_code, p.name AS product_name, p.storage_condition,
              il.expected_qty, il.batch_number, il.expiry_date
       FROM receipt_lines rl
       JOIN products p ON p.id = rl.product_id
       LEFT JOIN inbound_lines il ON il.id = rl.inbound_line_id
       WHERE rl.receipt_id = $1
       ORDER BY p.name ASC`,
      [receiptId],
    );

    const stickersRes = await queryable.query<{ unit_code: string; product_id: string; storage_condition: string }>(
      `SELECT unit_code, product_id, storage_condition FROM unit_labels WHERE receipt_id = $1 ORDER BY created_at ASC`,
      [receiptId],
    );

    return {
      id: rec.id,
      warehouseId: rec.warehouse_id,
      clientId: rec.client_id,
      inboundOrderId: rec.inbound_order_id,
      grnNumber: rec.grn_number,
      status: rec.status,
      completedAt: toIso(rec.completed_at),
      lines: linesRes.rows.map((l) => ({
        id: l.id,
        productId: l.product_id,
        skuCode: l.sku_code,
        productName: l.product_name,
        storageCondition: l.storage_condition,
        expectedQty: l.expected_qty == null ? 0 : Number(l.expected_qty),
        countedQty: Number(l.counted_qty),
        goodQty: Number(l.accepted_qty),
        damagedQty: Number(l.damaged_qty),
        rejectedQty: Number(l.rejected_qty),
        rejectedExpiryQty: Number(l.rejected_expiry_qty),
        rejectedTempQty: Number(l.rejected_temp_qty),
        excessQty: Number(l.excess_qty),
        measuredTempC: l.measured_temp_c == null ? null : Number(l.measured_temp_c),
        tempOutOfRange: l.temp_out_of_range,
        dispositionStatus: l.temp_out_of_range ? 'Rejected – temperature' : Number(l.accepted_qty) > 0 ? 'Good' : 'Pending',
        batchNumber: l.batch_number,
        expiryDate: l.expiry_date ? String(l.expiry_date).slice(0, 10) : null,
      })),
      unitStickers: stickersRes.rows.map((s) => ({
        unitCode: s.unit_code,
        productId: s.product_id,
        storageCondition: s.storage_condition,
      })),
    };
  }

  public async createWalkInAsn(
    principal: RequestPrincipal,
    input: {
      warehouseId: string;
      clientId: string;
      vehicleNumber: string;
      driverName: string;
      driverPhone: string;
      lines: Array<{ productId: string; quantity: number; batchNumber?: string | undefined; expiryDate?: string | undefined }>;
    },
  ) {
    const pool = this.requirePool();
    await this.resolveStoreId(principal, input.warehouseId);
    const asnId = await withTransaction(pool, async (tx) => {
      const id = randomUUID();
      const num = `WALK-${Date.now().toString().slice(-6)}`;
      await tx.query(
        `INSERT INTO inbound_orders (
           id, warehouse_id, client_id, inbound_number, reference_type, reference_number,
           vehicle_number, driver_name, driver_phone, is_walk_in, status, seller_status,
           arrived_at, created_by, checked_in_by
         ) VALUES ($1,$2,$3,$4,'ASN',$4,$5,$6,$7,true,'arrived','arrived',NOW(),$8,$8)`,
        [id, input.warehouseId, input.clientId, num, input.vehicleNumber, input.driverName, input.driverPhone, principal.userId],
      );
      for (let i = 0; i < input.lines.length; i += 1) {
        const l = input.lines[i]!;
        const pRes = await tx.query<{ base_uom: string }>(`SELECT base_uom FROM products WHERE id = $1`, [l.productId]);
        await tx.query(
          `INSERT INTO inbound_lines (
             id, inbound_order_id, client_id, line_number, product_id,
             expected_uom_code, expected_qty, uom_multiplier_snapshot, expected_base_qty, batch_number, expiry_date
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,1,$7,$8,$9::date)`,
          [randomUUID(), id, input.clientId, i + 1, l.productId, pRes.rows[0]?.base_uom ?? 'unit', l.quantity, l.batchNumber ?? 'WALK', l.expiryDate ?? null],
        );
      }
      return id;
    });
    return this.arriveAsnAndOpenReceipt(principal, asnId);
  }

  public async countReceiptLine(
    principal: RequestPrincipal,
    receiptId: string,
    lineId: string,
    input: {
      goodQty: number;
      damagedQty: number;
      rejectedExpiryQty: number;
      rejectedTempQty: number;
      excessQty: number;
      batchNumber?: string | undefined;
      expiryDate?: string | undefined;
      measuredTempC?: number | undefined;
      damagePhotoFileId?: string | undefined;
    },
  ) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const rowRes = await tx.query<{
        id: string;
        warehouse_id: string;
        storage_condition: string;
        inbound_line_id: string | null;
      }>(
        `SELECT rl.id, r.warehouse_id, p.storage_condition, rl.inbound_line_id
         FROM receipt_lines rl
         JOIN receipts r ON r.id = rl.receipt_id
         JOIN products p ON p.id = rl.product_id
         WHERE rl.id = $1 AND rl.receipt_id = $2`,
        [lineId, receiptId],
      );
      const row = rowRes.rows[0];
      if (!row) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Receipt line not found.' });
      await this.resolveStoreId(principal, row.warehouse_id);

      let goodQty = input.goodQty;
      let rejectedTempQty = input.rejectedTempQty;
      let tempOutOfRange = false;

      // AC-3.02: Chilled / Frozen out-of-range temperature rejects entire counted cold qty to Quarantine
      if (input.measuredTempC !== undefined) {
        const tempCheck = checkTempRange(row.storage_condition, input.measuredTempC);
        if (!tempCheck.valid) {
          tempOutOfRange = true;
          rejectedTempQty = rejectedTempQty + goodQty;
          goodQty = 0;
        }
      }

      const rejectedTotal = input.rejectedExpiryQty + rejectedTempQty;
      const countedTotal = goodQty + input.damagedQty + rejectedTotal;

      await tx.query(
        `UPDATE receipt_lines
         SET counted_qty = $2,
             accepted_qty = $3,
             damaged_qty = $4,
             rejected_qty = $5,
             accepted_base_qty = $3,
             damaged_base_qty = $4,
             rejected_base_qty = $5,
             rejected_expiry_qty = $6,
             rejected_temp_qty = $7,
             excess_qty = $8,
             measured_temp_c = $9,
             temp_out_of_range = $10,
             damage_photo_file_id = COALESCE($11::uuid, damage_photo_file_id),
             updated_at = NOW()
         WHERE id = $1`,
        [
          lineId,
          countedTotal,
          goodQty,
          input.damagedQty,
          rejectedTotal,
          input.rejectedExpiryQty,
          rejectedTempQty,
          input.excessQty,
          input.measuredTempC ?? null,
          tempOutOfRange,
          input.damagePhotoFileId ?? null,
        ],
      );

      if (row.inbound_line_id && (input.batchNumber || input.expiryDate)) {
        await tx.query(
          `UPDATE inbound_lines
           SET batch_number = COALESCE($2, batch_number),
               expiry_date = COALESCE($3::date, expiry_date),
               updated_at = NOW()
           WHERE id = $1`,
          [row.inbound_line_id, input.batchNumber ?? null, input.expiryDate ?? null],
        );
      }

      return this.getReceiptDetail(receiptId, tx);
    });
  }

  public async confirmReceipt(principal: RequestPrincipal, receiptId: string) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const recRes = await tx.query<{
        id: string;
        warehouse_id: string;
        warehouse_code: string;
        client_id: string;
        inbound_order_id: string | null;
        receiving_location_id: string;
        quarantine_location_id: string | null;
        status: string;
      }>(
        `SELECT r.*, w.code AS warehouse_code
         FROM receipts r
         JOIN warehouses w ON w.id = r.warehouse_id
         WHERE r.id = $1 FOR UPDATE`,
        [receiptId],
      );
      const rec = recRes.rows[0];
      if (!rec) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Receipt not found.' });
      await this.resolveStoreId(principal, rec.warehouse_id);
      if (rec.status === 'completed') {
        return this.getReceiptDetail(receiptId, tx);
      }

      const linesRes = await tx.query<{
        id: string;
        product_id: string;
        counted_uom_code: string;
        accepted_qty: string;
        damaged_qty: string;
        rejected_temp_qty: string;
        rejected_expiry_qty: string;
        mrp: string | null;
        storage_condition: string;
        batch_number: string | null;
        expiry_date: Date | string | null;
      }>(
        `SELECT rl.*, p.mrp, p.storage_condition, il.batch_number, il.expiry_date
         FROM receipt_lines rl
         JOIN products p ON p.id = rl.product_id
         LEFT JOIN inbound_lines il ON il.id = rl.inbound_line_id
         WHERE rl.receipt_id = $1
         ORDER BY CASE WHEN p.storage_condition = 'frozen' THEN 0 WHEN p.storage_condition = 'chilled' THEN 1 ELSE 2 END, rl.created_at ASC`,
        [receiptId],
      );

      let totalGood = 0;
      let totalDamaged = 0;
      let totalQuarantined = 0;

      for (const line of linesRes.rows) {
        const goodQty = Number(line.accepted_qty);
        const dmgQty = Number(line.damaged_qty);
        const quarQty = Number(line.rejected_temp_qty) + Number(line.rejected_expiry_qty);
        const expiryStr = toDateOnly(line.expiry_date);
        totalGood += goodQty;
        totalDamaged += dmgQty;
        totalQuarantined += quarQty;

        if (goodQty > 0) {
          await this.upsertBalanceAndLedger(tx, {
            warehouseId: rec.warehouse_id,
            clientId: rec.client_id,
            productId: line.product_id,
            locationId: rec.receiving_location_id,
            baseUom: line.counted_uom_code,
            stockState: 'available',
            batchNumber: line.batch_number,
            expiryDate: expiryStr,
            qtyDelta: goodQty,
            movementType: 'putaway_receipt',
            sourceEntityType: 'receipt_line',
            sourceEntityId: line.id,
            reasonCode: 'asn_receive',
            actorId: principal.userId,
            actorRole: principal.roles[0] ?? 'store_receiver',
          });

          // FR-3.10 / FR-3.14: Generate N unique platform unit labels (Frozen first)
          const unitQty = Math.round(goodQty);
          for (let u = 0; u < unitQty; u += 1) {
            const seqRes = await tx.query<{ seq: string }>(`SELECT nextval('seq_wkqc_unit_label')::text AS seq`);
            const unitCode = `U-${rec.warehouse_code}-${seqRes.rows[0]!.seq}`;
            await tx.query(
              `INSERT INTO unit_labels (
                 id, unit_code, warehouse_id, client_id, product_id, receipt_id, receipt_line_id,
                 batch_number, expiry_date, mrp, storage_condition
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::date,$10,$11)`,
              [
                randomUUID(),
                unitCode,
                rec.warehouse_id,
                rec.client_id,
                line.product_id,
                rec.id,
                line.id,
                line.batch_number,
                expiryStr,
                line.mrp ? Number(line.mrp) : null,
                line.storage_condition,
              ],
            );
          }

          // Create putaway task with cold-chain priority
          const taskNum = `PUT-${Date.now().toString().slice(-6)}-${randomUUID().slice(0, 4).toUpperCase()}`;
          await tx.query(
            `INSERT INTO putaway_tasks (
               id, task_number, warehouse_id, client_id, receipt_id, receipt_line_id,
               source_location_id, status, priority, target_qty_base, created_by, dock_received_at
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,'pending',$8,$9,$10,NOW())`,
            [
              randomUUID(),
              taskNum,
              rec.warehouse_id,
              rec.client_id,
              rec.id,
              line.id,
              rec.receiving_location_id,
              line.storage_condition === 'frozen' || line.storage_condition === 'chilled' ? 'urgent' : 'normal',
              goodQty,
              principal.userId,
            ],
          );

          await tx.query(
            `UPDATE receipt_lines SET putaway_handoff_status = 'awaiting_putaway' WHERE id = $1`,
            [line.id],
          );
        }

        if (dmgQty > 0 && rec.quarantine_location_id) {
          await this.upsertBalanceAndLedger(tx, {
            warehouseId: rec.warehouse_id,
            clientId: rec.client_id,
            productId: line.product_id,
            locationId: rec.quarantine_location_id,
            baseUom: line.counted_uom_code,
            stockState: 'damaged',
            batchNumber: line.batch_number,
            expiryDate: expiryStr,
            qtyDelta: dmgQty,
            movementType: 'putaway_receipt',
            sourceEntityType: 'receipt_line_damaged',
            sourceEntityId: line.id,
            reasonCode: 'damaged_on_arrival',
            actorId: principal.userId,
            actorRole: principal.roles[0] ?? 'store_receiver',
          });
        }

        if (quarQty > 0 && rec.quarantine_location_id) {
          await this.upsertBalanceAndLedger(tx, {
            warehouseId: rec.warehouse_id,
            clientId: rec.client_id,
            productId: line.product_id,
            locationId: rec.quarantine_location_id,
            baseUom: line.counted_uom_code,
            stockState: 'quarantined',
            batchNumber: line.batch_number,
            expiryDate: expiryStr,
            qtyDelta: quarQty,
            movementType: 'putaway_receipt',
            sourceEntityType: 'receipt_line_quarantine',
            sourceEntityId: line.id,
            reasonCode: 'temp_or_expiry_reject',
            actorId: principal.userId,
            actorRole: principal.roles[0] ?? 'store_receiver',
          });
        }
      }

      await tx.query(
        `UPDATE receipts SET status = 'completed', has_discrepancies = false, completed_at = NOW(), updated_at = NOW() WHERE id = $1`,
        [rec.id],
      );

      if (rec.inbound_order_id) {
        await tx.query(
          `UPDATE inbound_orders SET status = 'completed', seller_status = 'received', completed_at = NOW(), updated_at = NOW() WHERE id = $1`,
          [rec.inbound_order_id],
        );
      }

      const detail = await this.getReceiptDetail(rec.id, tx);
      return {
        ...detail,
        summary: {
          goodCounted: totalGood,
          damagedCounted: totalDamaged,
          quarantinedCounted: totalQuarantined,
          stickersGenerated: Math.round(totalGood),
        },
      };
    });
  }

  // =========================================================================
  // 2. Putaway Engine with Smart Top-3 Suggestions & Strict Zone Block (AC-3.03, AC-3.04)
  // =========================================================================
  public async listPutawayTasks(principal: RequestPrincipal, requestedStoreId?: string) {
    const pool = this.requirePool();
    const storeId = await this.resolveStoreId(principal, requestedStoreId);
    const res = await pool.query<{
      id: string;
      task_number: string;
      status: string;
      priority: string;
      target_qty_base: string;
      placed_qty_base: string;
      dock_received_at: Date | string | null;
      product_id: string;
      sku_code: string;
      product_name: string;
      storage_condition: string;
      batch_number: string | null;
    }>(
      `SELECT pt.id, pt.task_number, pt.status, pt.priority, pt.target_qty_base, pt.placed_qty_base, pt.dock_received_at,
              rl.product_id, p.sku_code, p.name AS product_name, p.storage_condition, il.batch_number
       FROM putaway_tasks pt
       JOIN receipt_lines rl ON rl.id = pt.receipt_line_id
       JOIN products p ON p.id = rl.product_id
       LEFT JOIN inbound_lines il ON il.id = rl.inbound_line_id
       WHERE pt.warehouse_id = $1 AND pt.status IN ('pending', 'assigned', 'in_progress')
       ORDER BY CASE WHEN pt.priority = 'urgent' THEN 0 ELSE 1 END, pt.created_at ASC`,
      [storeId],
    );
    return res.rows.map((r) => {
      const dockMin = r.dock_received_at ? Math.round((Date.now() - new Date(r.dock_received_at).getTime()) / 60000) : 0;
      return {
        id: r.id,
        taskNumber: r.task_number,
        status: r.status,
        priority: r.priority,
        productId: r.product_id,
        skuCode: r.sku_code,
        productName: r.product_name,
        storageCondition: r.storage_condition,
        batchNumber: r.batch_number,
        remainingQty: Math.max(0, Number(r.target_qty_base) - Number(r.placed_qty_base)),
        dockElapsedMinutes: dockMin,
        coldChainAlert:
          (r.storage_condition === 'frozen' || r.storage_condition === 'chilled') && dockMin >= 15
            ? 'critical'
            : (r.storage_condition === 'frozen' || r.storage_condition === 'chilled') && dockMin >= 10
              ? 'warning'
              : null,
      };
    });
  }

  public async suggestPutawayLocations(taskId: string) {
    const pool = this.requirePool();
    const tRes = await pool.query<{
      id: string;
      warehouse_id: string;
      product_id: string;
      category_id: string | null;
      storage_condition: string;
    }>(
      `SELECT pt.id, pt.warehouse_id, rl.product_id, p.category_id, p.storage_condition
       FROM putaway_tasks pt
       JOIN receipt_lines rl ON rl.id = pt.receipt_line_id
       JOIN products p ON p.id = rl.product_id
       WHERE pt.id = $1`,
      [taskId],
    );
    const task = tRes.rows[0];
    if (!task) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Putaway task not found.' });

    // Step 1: Mapped zone + preferred bays
    let mappedZoneId: string | null = null;
    let preferredBays: string[] = [];
    if (task.category_id) {
      const mRes = await pool.query<{ zone_id: string; preferred_bay_ids: string[] }>(
        `SELECT zone_id, preferred_bay_ids FROM category_zone_map WHERE warehouse_id = $1 AND category_id = $2`,
        [task.warehouse_id, task.category_id],
      );
      if (mRes.rows[0]) {
        mappedZoneId = mRes.rows[0].zone_id;
        preferredBays = mRes.rows[0].preferred_bay_ids ?? [];
      }
    }

    if (!mappedZoneId) {
      const zRes = await pool.query<{ id: string }>(
        `SELECT id FROM zones WHERE warehouse_id = $1 AND environment_type = $2 AND status = 'active' LIMIT 1`,
        [task.warehouse_id, task.storage_condition],
      );
      mappedZoneId = zRes.rows[0]?.id ?? null;
    }

    if (!mappedZoneId) {
      return [];
    }

    // Step 2: Candidate leaf storable bins in the mapped zone with same-SKU qty & bay info
    const binsRes = await pool.query<{
      id: string;
      location_code: string;
      zone_id: string;
      zone_code: string;
      bay_id: string | null;
      bay_pick_seq: number | null;
      same_sku_qty: string;
      total_units_qty: string;
      max_units: number | null;
    }>(
      `SELECT l.id, l.location_code, l.zone_id, z.code AS zone_code,
              bay.id AS bay_id, bay.pick_sequence AS bay_pick_seq,
              COALESCE((SELECT SUM(ib.on_hand_qty_base) FROM inventory_balances ib WHERE ib.location_id = l.id AND ib.product_id = $3 AND ib.on_hand_qty_base > 0), 0)::text AS same_sku_qty,
              COALESCE((SELECT SUM(ib.on_hand_qty_base) FROM inventory_balances ib WHERE ib.location_id = l.id AND ib.on_hand_qty_base > 0), 0)::text AS total_units_qty,
              l.max_units
       FROM locations l
       JOIN zones z ON z.id = l.zone_id
       LEFT JOIN locations sh ON sh.id = l.parent_location_id
       LEFT JOIN locations rk ON rk.id = sh.parent_location_id
       LEFT JOIN locations bay ON bay.id = COALESCE(rk.parent_location_id, sh.parent_location_id, l.parent_location_id)
       WHERE l.warehouse_id = $1 AND l.zone_id = $2
         AND l.is_leaf_storable = true AND l.status = 'active'
         AND l.location_type IN ('storage', 'picking')
         AND l.location_code NOT LIKE 'RECV-%' AND l.location_code NOT LIKE 'QUAR-%'
       LIMIT 200`,
      [task.warehouse_id, mappedZoneId, task.product_id],
    );

    const prefSet = new Set(preferredBays);
    const ranked = binsRes.rows
      .filter((b) => b.max_units == null || Number(b.total_units_qty) < b.max_units)
      .map((b) => {
        const hasSameSku = Number(b.same_sku_qty) > 0;
        const inPreferredBay = b.bay_id ? prefSet.has(b.bay_id) : false;
        const isEmpty = Number(b.total_units_qty) === 0;
        let score = 100;
        let reason: 'same SKU' | 'preferred bay' | 'empty' = 'empty';
        if (hasSameSku && inPreferredBay) {
          score = 1;
          reason = 'same SKU';
        } else if (hasSameSku) {
          score = 2;
          reason = 'same SKU';
        } else if (inPreferredBay && isEmpty) {
          score = 3;
          reason = 'preferred bay';
        } else if (inPreferredBay) {
          score = 4;
          reason = 'preferred bay';
        } else if (isEmpty) {
          score = 5;
          reason = 'empty';
        }
        return {
          locationId: b.id,
          locationCode: b.location_code,
          zoneId: b.zone_id,
          zoneCode: b.zone_code,
          reason,
          sameSkuQty: Number(b.same_sku_qty),
          pickSequence: b.bay_pick_seq ?? 9999,
          score,
        };
      })
      .sort((a, b) => a.score - b.score || a.pickSequence - b.pickSequence || a.locationCode.localeCompare(b.locationCode));

    return ranked.slice(0, 3).map(({ score: _s, ...rest }) => rest);
  }

  public async confirmPutawayTask(
    principal: RequestPrincipal,
    taskId: string,
    input: { locationId: string; qty: number; overrideReason?: string | undefined; overrideNote?: string | undefined },
  ) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const tRes = await tx.query<{
        id: string;
        warehouse_id: string;
        client_id: string;
        source_location_id: string;
        receipt_line_id: string;
        target_qty_base: string;
        placed_qty_base: string;
        product_id: string;
        base_uom: string;
        storage_condition: string;
        batch_number: string | null;
        expiry_date: Date | string | null;
      }>(
        `SELECT pt.*, rl.product_id, rl.counted_uom_code AS base_uom, p.storage_condition,
                il.batch_number, il.expiry_date
         FROM putaway_tasks pt
         JOIN receipt_lines rl ON rl.id = pt.receipt_line_id
         JOIN products p ON p.id = rl.product_id
         LEFT JOIN inbound_lines il ON il.id = rl.inbound_line_id
         WHERE pt.id = $1 FOR UPDATE OF pt`,
        [taskId],
      );
      const task = tRes.rows[0];
      if (!task) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Putaway task not found.' });
      await this.resolveStoreId(principal, task.warehouse_id);

      // Strict Zone Guard (AC-3.04)
      const locRes = await tx.query<{ id: string; location_code: string; is_leaf_storable: boolean; environment_type: string; zone_name: string }>(
        `SELECT l.id, l.location_code, l.is_leaf_storable, z.environment_type, z.name AS zone_name
         FROM locations l
         JOIN zones z ON z.id = l.zone_id
         WHERE l.id = $1 AND l.warehouse_id = $2`,
        [input.locationId, task.warehouse_id],
      );
      const targetLoc = locRes.rows[0];
      if (!targetLoc) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Destination location not found in store.' });
      if (!targetLoc.is_leaf_storable) {
        throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'Destination location is structural and cannot hold stock.' });
      }
      if (targetLoc.environment_type !== task.storage_condition) {
        const label = task.storage_condition.charAt(0).toUpperCase() + task.storage_condition.slice(1);
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: `This product needs a ${label} location`,
        });
      }

      const remaining = Number(task.target_qty_base) - Number(task.placed_qty_base);
      if (input.qty > remaining) {
        throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: `Putaway qty exceeds remaining (${remaining}).` });
      }

      const expiryStr = toDateOnly(task.expiry_date);
      await this.upsertBalanceAndLedger(tx, {
        warehouseId: task.warehouse_id,
        clientId: task.client_id,
        productId: task.product_id,
        locationId: task.source_location_id,
        baseUom: task.base_uom,
        stockState: 'available',
        batchNumber: task.batch_number,
        expiryDate: expiryStr,
        qtyDelta: -input.qty,
        movementType: 'internal_transfer_out',
        sourceEntityType: 'putaway_task',
        sourceEntityId: task.id,
        reasonCode: 'putaway_place',
        actorId: principal.userId,
        actorRole: principal.roles[0] ?? 'store_receiver',
      });

      const inLedger = await this.upsertBalanceAndLedger(tx, {
        warehouseId: task.warehouse_id,
        clientId: task.client_id,
        productId: task.product_id,
        locationId: input.locationId,
        baseUom: task.base_uom,
        stockState: 'available',
        batchNumber: task.batch_number,
        expiryDate: expiryStr,
        qtyDelta: input.qty,
        movementType: 'internal_transfer_in',
        sourceEntityType: 'putaway_task',
        sourceEntityId: task.id,
        reasonCode: 'putaway_place',
        actorId: principal.userId,
        actorRole: principal.roles[0] ?? 'store_receiver',
      });

      const placementId = randomUUID();
      await tx.query(
        `INSERT INTO putaway_placements (
           id, task_id, receipt_line_id, warehouse_id, client_id, product_id,
           source_location_id, actual_location_id, placed_uom_code, uom_multiplier_snapshot,
           placed_qty, placed_base_qty, wh06_posting_status, wh06_posted_at, wh06_ledger_ref_id, placed_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,1,$10,$10,'posted',NOW(),$11,$12)`,
        [
          placementId,
          task.id,
          task.receipt_line_id,
          task.warehouse_id,
          task.client_id,
          task.product_id,
          task.source_location_id,
          input.locationId,
          task.base_uom,
          input.qty,
          inLedger.ledgerId,
          principal.userId,
        ],
      );

      const newPlaced = Number(task.placed_qty_base) + input.qty;
      const done = newPlaced >= Number(task.target_qty_base);
      await tx.query(
        `UPDATE putaway_tasks
         SET placed_qty_base = $2,
             status = CASE WHEN $3::boolean THEN 'completed' ELSE 'in_progress' END,
             completed_at = CASE WHEN $3::boolean THEN NOW() ELSE completed_at END,
             override_reason = COALESCE($4, override_reason),
             override_note = COALESCE($5, override_note),
             updated_at = NOW()
         WHERE id = $1`,
        [task.id, newPlaced, done, input.overrideReason ?? null, input.overrideNote ?? null],
      );

      return { taskId: task.id, locationCode: targetLoc.location_code, placedQty: input.qty, completed: done };
    });
  }

  // =========================================================================
  // 3. Store Inventory, Temp Logs, Movements & Receiving Slots
  // =========================================================================
  public async listStoreInventory(principal: RequestPrincipal, requestedStoreId?: string) {
    const pool = this.requirePool();
    const storeId = await this.resolveStoreId(principal, requestedStoreId);
    const res = await pool.query<{
      balance_id: string;
      client_id: string;
      seller_name: string;
      product_id: string;
      sku_code: string;
      product_name: string;
      storage_condition: string;
      location_id: string;
      location_code: string;
      zone_code: string;
      stock_state: string;
      batch_number: string | null;
      expiry_date: Date | string | null;
      on_hand: string;
      reserved: string;
    }>(
      `SELECT ib.id AS balance_id, ib.client_id, c.display_name AS seller_name,
              ib.product_id, p.sku_code, p.name AS product_name, p.storage_condition,
              ib.location_id, l.location_code, z.code AS zone_code, ib.stock_state,
              ib.batch_number, ib.expiry_date, ib.on_hand_qty_base::text AS on_hand, ib.reserved_qty_base::text AS reserved
       FROM inventory_balances ib
       JOIN products p ON p.id = ib.product_id
       JOIN clients c ON c.id = ib.client_id
       JOIN locations l ON l.id = ib.location_id
       JOIN zones z ON z.id = l.zone_id
       WHERE ib.warehouse_id = $1 AND ib.on_hand_qty_base > 0
       ORDER BY p.name ASC, ib.expiry_date ASC NULLS LAST`,
      [storeId],
    );
    return res.rows.map((r) => ({
      balanceId: r.balance_id,
      clientId: r.client_id,
      sellerName: r.seller_name,
      productId: r.product_id,
      skuCode: r.sku_code,
      productName: r.product_name,
      storageCondition: r.storage_condition,
      locationId: r.location_id,
      locationCode: r.location_code,
      zoneCode: r.zone_code,
      stockState: r.stock_state,
      batchNumber: r.batch_number,
      expiryDate: r.expiry_date ? String(r.expiry_date).slice(0, 10) : null,
      onHandQty: Number(r.on_hand),
      reservedQty: Number(r.reserved),
      availableQty: Math.max(0, Number(r.on_hand) - Number(r.reserved)),
    }));
  }

  public async listStoreLocations(principal: RequestPrincipal, requestedStoreId?: string) {
    const pool = this.requirePool();
    const storeId = await this.resolveStoreId(principal, requestedStoreId);
    const res = await pool.query<{ id: string; location_code: string; zone_id: string; zone_code: string; environment_type: string }>(
      `SELECT l.id, l.location_code, l.zone_id, z.code AS zone_code, z.environment_type
       FROM locations l
       JOIN zones z ON z.id = l.zone_id
       WHERE l.warehouse_id = $1 AND l.is_leaf_storable = true AND l.status = 'active'
       ORDER BY l.location_code ASC LIMIT 200`,
      [storeId],
    );
    return res.rows.map((r) => ({
      id: r.id,
      locationCode: r.location_code,
      zoneId: r.zone_id,
      zoneCode: r.zone_code,
      environmentType: r.environment_type,
    }));
  }

  public async logZoneTemperature(
    principal: RequestPrincipal,
    input: { warehouseId: string; zoneId: string; tempC: number; notes?: string | undefined },
  ) {
    const pool = this.requirePool();
    await this.resolveStoreId(principal, input.warehouseId);
    const zRes = await pool.query<{ environment_type: string; temp_min_c: string | null; temp_max_c: string | null }>(
      `SELECT environment_type, temp_min_c, temp_max_c FROM zones WHERE id = $1 AND warehouse_id = $2`,
      [input.zoneId, input.warehouseId],
    );
    const z = zRes.rows[0];
    if (!z) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Zone not found in dark store.' });

    const inRange =
      z.temp_min_c != null && z.temp_max_c != null
        ? input.tempC >= Number(z.temp_min_c) && input.tempC <= Number(z.temp_max_c)
        : checkTempRange(z.environment_type, input.tempC).valid;

    const id = randomUUID();
    await pool.query(
      `INSERT INTO zone_temperature_logs (id, warehouse_id, zone_id, temp_c, in_range, notes, recorded_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [id, input.warehouseId, input.zoneId, input.tempC, inRange, input.notes ?? null, principal.userId],
    );
    return { id, zoneId: input.zoneId, tempC: input.tempC, inRange };
  }

  public async createReceivingSlot(
    principal: RequestPrincipal,
    input: {
      warehouseId: string;
      slotLabel: string;
      startTime: string;
      endTime: string;
      maxAsnsPerSlot: number;
      maxUnitsPerSlot: number;
    },
  ) {
    const pool = this.requirePool();
    await this.resolveStoreId(principal, input.warehouseId);
    const id = randomUUID();
    await pool.query(
      `INSERT INTO receiving_slots (id, warehouse_id, slot_label, start_time, end_time, max_asns_per_slot, max_units_per_slot)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (warehouse_id, start_time, end_time) DO UPDATE
       SET slot_label = EXCLUDED.slot_label, max_asns_per_slot = EXCLUDED.max_asns_per_slot`,
      [id, input.warehouseId, input.slotLabel, input.startTime, input.endTime, input.maxAsnsPerSlot, input.maxUnitsPerSlot],
    );
    return { id, ...input };
  }

  // =========================================================================
  // 4. Live Order Board, FEFO Reserve, Picking, Packing & Rider Dispatch
  // =========================================================================
  public async placeDarkStoreOrder(
    principal: RequestPrincipal,
    input: {
      warehouseId: string;
      buyerFirstName: string;
      deliveryArea: string;
      deliveryAddressSummary?: string | undefined;
      paymentMode: 'prepaid' | 'cod';
      notes?: string | undefined;
      lines: Array<{ productId: string; quantity: number }>;
    },
  ) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const storeRes = await tx.query<{ id: string; code: string; sla_minutes: number; is_paused: boolean }>(
        `SELECT id, code, sla_minutes, is_paused FROM warehouses WHERE id = $1`,
        [input.warehouseId],
      );
      if (!storeRes.rows[0]) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Dark store not found.' });
      if (storeRes.rows[0].is_paused) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Store is currently paused for new orders.' });
      }

      const orderId = randomUUID();
      const orderNumber = `ORD-${storeRes.rows[0].code}-${Date.now().toString().slice(-5)}`;
      let subtotal = 0;

      // Sort lines deterministically by productId to avoid lock deadlocks (NFR-03)
      const sortedLines = [...input.lines].sort((a, b) => a.productId.localeCompare(b.productId));
      const preparedOrderLines: Array<{
        clientId: string;
        productId: string;
        skuCode: string;
        productName: string;
        storageCondition: string;
        zoneId: string;
        locationId: string;
        locationCode: string;
        pickSequence: number | null;
        batchNumber: string | null;
        expiryDate: string | null;
        qtyOrdered: number;
        unitPriceInr: number;
        mrpInr: number;
        commissionPct: number;
      }> = [];

      for (const reqLine of sortedLines) {
        const pRes = await tx.query<{
          id: string;
          client_id: string;
          sku_code: string;
          name: string;
          storage_condition: string;
          category_id: string | null;
          mrp: string | null;
          selling_price: string | null;
        }>(`SELECT id, client_id, sku_code, name, storage_condition, category_id, mrp, selling_price FROM products WHERE id = $1`, [reqLine.productId]);
        const prod = pRes.rows[0];
        if (!prod) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: `Product ${reqLine.productId} not found.` });

        // FEFO reservation on non-expired available balances (BRL-3.01, FR-3.31)
        const balRes = await tx.query<{
          id: string;
          location_id: string;
          location_code: string;
          zone_id: string;
          batch_number: string | null;
          expiry_date: Date | string | null;
          on_hand_qty_base: string;
          reserved_qty_base: string;
          pick_sequence: number | null;
        }>(
          `SELECT ib.id, ib.location_id, l.location_code, l.zone_id, ib.batch_number, ib.expiry_date,
                  ib.on_hand_qty_base, ib.reserved_qty_base, bay.pick_sequence
           FROM inventory_balances ib
           JOIN locations l ON l.id = ib.location_id
           LEFT JOIN locations sh ON sh.id = l.parent_location_id
           LEFT JOIN locations rk ON rk.id = sh.parent_location_id
           LEFT JOIN locations bay ON bay.id = COALESCE(rk.parent_location_id, sh.parent_location_id, l.parent_location_id)
           WHERE ib.warehouse_id = $1 AND ib.product_id = $2
             AND ib.stock_state = 'available'
             AND (ib.on_hand_qty_base - ib.reserved_qty_base) > 0
             AND (ib.expiry_date IS NULL OR ib.expiry_date >= CURRENT_DATE)
             AND l.location_code NOT LIKE 'RECV-%'
           ORDER BY ib.expiry_date ASC NULLS LAST, bay.pick_sequence ASC NULLS LAST
           FOR UPDATE OF ib`,
          [input.warehouseId, reqLine.productId],
        );

        let needed = reqLine.quantity;
        const unitPrice = prod.selling_price ? Number(prod.selling_price) : prod.mrp ? Number(prod.mrp) : 50;
        const mrp = prod.mrp ? Number(prod.mrp) : unitPrice;
        let commPct = 10;
        if (prod.category_id) {
          const resolvedComm = await this.masterData.resolveCommissionPct({
            sellerId: prod.client_id,
            categoryId: prod.category_id,
          });
          commPct = resolvedComm.commissionPct;
        }

        for (const bal of balRes.rows) {
          if (needed <= 0) break;
          const avail = Number(bal.on_hand_qty_base) - Number(bal.reserved_qty_base);
          if (avail <= 0) continue;
          const take = Math.min(needed, Math.floor(avail));
          if (take <= 0) continue;

          await tx.query(
            `UPDATE inventory_balances SET reserved_qty_base = reserved_qty_base + $2, updated_at = NOW() WHERE id = $1`,
            [bal.id, take],
          );
          needed -= take;
          subtotal += unitPrice * take;
          preparedOrderLines.push({
            clientId: prod.client_id,
            productId: prod.id,
            skuCode: prod.sku_code,
            productName: prod.name,
            storageCondition: prod.storage_condition,
            zoneId: bal.zone_id,
            locationId: bal.location_id,
            locationCode: bal.location_code,
            pickSequence: bal.pick_sequence,
            batchNumber: bal.batch_number,
            expiryDate: toDateOnly(bal.expiry_date),
            qtyOrdered: take,
            unitPriceInr: unitPrice,
            mrpInr: mrp,
            commissionPct: commPct,
          });
        }

        if (needed > 0) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: `Insufficient available non-expired stock for SKU "${prod.sku_code}".`,
          });
        }
      }

      const otpCode = String(Math.floor(1000 + Math.random() * 9000));
      const otpHash = createHash('sha256').update(otpCode).digest('hex');

      await tx.query(
        `INSERT INTO store_orders (
           id, order_number, warehouse_id, buyer_first_name, delivery_area, delivery_address_summary,
           status, payment_mode, payment_status, subtotal_inr, total_inr,
           sla_target_minutes, delivery_otp_hash, notes
         ) VALUES ($1,$2,$3,$4,$5,$6,'new',$7,$8,$9,$9,$10,$11,$12)`,
        [
          orderId,
          orderNumber,
          input.warehouseId,
          input.buyerFirstName,
          input.deliveryArea,
          input.deliveryAddressSummary ?? null,
          input.paymentMode,
          input.paymentMode === 'prepaid' ? 'paid' : 'cod_pending',
          Math.round(subtotal * 100) / 100,
          storeRes.rows[0].sla_minutes,
          otpHash,
          input.notes ?? null,
        ],
      );

      for (const ol of preparedOrderLines) {
        const commAmt = Math.round(ol.unitPriceInr * ol.qtyOrdered * (ol.commissionPct / 100) * 100) / 100;
        await tx.query(
          `INSERT INTO store_order_lines (
             id, order_id, client_id, product_id, sku_code, product_name, storage_condition,
             zone_id, location_id, location_code, pick_sequence, batch_number, expiry_date,
             qty_ordered, unit_price_inr, mrp_inr, commission_pct, commission_amount_inr
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::date,$14,$15,$16,$17,$18)`,
          [
            randomUUID(),
            orderId,
            ol.clientId,
            ol.productId,
            ol.skuCode,
            ol.productName,
            ol.storageCondition,
            ol.zoneId,
            ol.locationId,
            ol.locationCode,
            ol.pickSequence,
            ol.batchNumber,
            ol.expiryDate,
            ol.qtyOrdered,
            ol.unitPriceInr,
            ol.mrpInr,
            ol.commissionPct,
            commAmt,
          ],
        );
      }

      storeOrderBus.emit(`store:${input.warehouseId}`, { type: 'order.placed', orderId, orderNumber, status: 'new' });
      return { id: orderId, orderNumber, status: 'new', totalInr: Math.round(subtotal * 100) / 100, deliveryOtp: otpCode };
    });
  }

  public async getOrderBoard(principal: RequestPrincipal, requestedStoreId?: string) {
    const pool = this.requirePool();
    const storeId = await this.resolveStoreId(principal, requestedStoreId);
    const ordersRes = await pool.query<{
      id: string;
      order_number: string;
      buyer_first_name: string;
      delivery_area: string;
      status: string;
      payment_mode: string;
      total_inr: string | number;
      sla_target_minutes: number;
      bag_count: number;
      bags_scanned: number;
      assigned_rider_id: string | null;
      rider_name: string | null;
      placed_at: Date | string;
    }>(
      `SELECT o.*, r.full_name AS rider_name
       FROM store_orders o
       LEFT JOIN riders r ON r.id = o.assigned_rider_id
       WHERE o.warehouse_id = $1
       ORDER BY o.placed_at ASC
       LIMIT 150`,
      [storeId],
    );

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
      expiry_date: Date | string | null;
      qty_ordered: number;
      qty_picked: number;
      qty_packed: number;
      status: string;
    }>(
      `SELECT * FROM store_order_lines WHERE order_id = ANY($1::uuid[])
       ORDER BY CASE WHEN storage_condition IN ('frozen','chilled') THEN 1 ELSE 0 END ASC, pick_sequence ASC NULLS LAST, sku_code ASC`,
      [ordersRes.rows.map((o) => o.id)],
    );

    return ordersRes.rows.map((o) => {
      const lines = linesRes.rows.filter((l) => l.order_id === o.id);
      const elapsedMinutes = Math.max(0, Math.round((Date.now() - new Date(o.placed_at).getTime()) / 60000));
      return {
        id: o.id,
        orderNumber: o.order_number,
        buyerFirstName: o.buyer_first_name,
        deliveryArea: o.delivery_area,
        status: o.status,
        paymentMode: o.payment_mode,
        totalInr: Number(o.total_inr),
        slaTargetMinutes: o.sla_target_minutes,
        elapsedMinutes,
        slaSeverity: elapsedMinutes >= 4 ? 'red' : elapsedMinutes >= 2.8 ? 'amber' : 'ok',
        bagCount: o.bag_count,
        bagsScanned: o.bags_scanned,
        assignedRiderId: o.assigned_rider_id,
        riderName: o.rider_name,
        zones: Array.from(new Set(lines.map((l) => l.storage_condition))),
        itemCount: lines.reduce((sum, l) => sum + l.qty_ordered, 0),
        placedAt: toIso(o.placed_at)!,
        lines: lines.map((l) => ({
          id: l.id,
          productId: l.product_id,
          skuCode: l.sku_code,
          productName: l.product_name,
          storageCondition: l.storage_condition,
          locationCode: l.location_code,
          pickSequence: l.pick_sequence,
          batchNumber: l.batch_number,
          expiryDate: toDateOnly(l.expiry_date),
          qtyOrdered: l.qty_ordered,
          qtyPicked: l.qty_picked,
          qtyPacked: l.qty_packed,
          status: l.status,
        })),
      };
    });
  }

  public async acceptOrderForPicking(principal: RequestPrincipal, orderId: string) {
    const pool = this.requirePool();
    const res = await pool.query<{ warehouse_id: string }>(
      `UPDATE store_orders SET status = 'picking', accepted_at = NOW(), assigned_picker_id = $2, updated_at = NOW()
       WHERE id = $1 AND status = 'new' RETURNING warehouse_id`,
      [orderId, principal.userId],
    );
    if (!res.rows[0]) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Order not found or not in new state.' });
    storeOrderBus.emit(`store:${res.rows[0].warehouse_id}`, { type: 'order.updated', orderId, status: 'picking' });
    return { orderId, status: 'picking' };
  }

  public async getPickTask(orderId: string) {
    const pool = this.requirePool();
    const linesRes = await pool.query<{
      id: string;
      product_id: string;
      sku_code: string;
      product_name: string;
      storage_condition: string;
      location_code: string | null;
      pick_sequence: number | null;
      batch_number: string | null;
      expiry_date: Date | string | null;
      qty_ordered: number;
      qty_picked: number;
      status: string;
    }>(
      `SELECT id, product_id, sku_code, product_name, storage_condition, location_code,
              pick_sequence, batch_number, expiry_date, qty_ordered, qty_picked, status
       FROM store_order_lines
       WHERE order_id = $1
       ORDER BY CASE WHEN storage_condition = 'frozen' THEN 2 WHEN storage_condition = 'chilled' THEN 1 ELSE 0 END ASC,
                pick_sequence ASC NULLS LAST,
                location_code ASC`,
      [orderId],
    );
    return linesRes.rows.map((l) => ({
      id: l.id,
      productId: l.product_id,
      skuCode: l.sku_code,
      productName: l.product_name,
      storageCondition: l.storage_condition,
      locationCode: l.location_code,
      pickSequence: l.pick_sequence,
      batchNumber: l.batch_number,
      expiryDate: toDateOnly(l.expiry_date),
      qtyOrdered: l.qty_ordered,
      qtyPicked: l.qty_picked,
      status: l.status,
    }));
  }

  public async scanPickLine(
    principal: RequestPrincipal,
    orderId: string,
    input: {
      lineId: string;
      scannedLocationCode: string;
      scannedBatchNumber?: string | undefined;
      scannedEanOrSku?: string | undefined;
      qtyPicked: number;
      verificationMethod?: 'scan' | 'manual' | undefined;
      manualReason?: string | undefined;
      shortReason?: string | undefined;
    },
  ) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const lRes = await tx.query<{
        id: string;
        warehouse_id: string;
        product_id: string;
        sku_code: string;
        location_code: string | null;
        batch_number: string | null;
        expiry_date: Date | string | null;
        qty_ordered: number;
      }>(
        `SELECT ol.id, o.warehouse_id, ol.product_id, ol.sku_code, ol.location_code,
                ol.batch_number, ol.expiry_date, ol.qty_ordered
         FROM store_order_lines ol
         JOIN store_orders o ON o.id = ol.order_id
         WHERE ol.id = $1 AND ol.order_id = $2`,
        [input.lineId, orderId],
      );
      const line = lRes.rows[0];
      if (!line) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pick line not found.' });

      if (line.location_code && input.scannedLocationCode.trim().toUpperCase() !== line.location_code.toUpperCase()) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: `Wrong bin scanned. Scan ${line.location_code}.`,
        });
      }

      if (input.scannedEanOrSku && input.scannedEanOrSku.trim().toUpperCase() !== line.sku_code.toUpperCase()) {
        const matchEan = await tx.query<{ id: string }>(
          `SELECT id FROM products WHERE id = $1 AND (UPPER(ean) = UPPER($2) OR UPPER(internal_barcode) = UPPER($2))`,
          [line.product_id, input.scannedEanOrSku.trim()],
        );
        if (!matchEan.rows[0]) {
          throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: `Wrong SKU scanned. Expected ${line.sku_code}.` });
        }
      }

      // AC-3.06 Strict FEFO Enforcement: reject later-expiring batch if an earlier expiring batch is available/reserved
      if (input.scannedBatchNumber && line.batch_number && input.scannedBatchNumber.trim() !== line.batch_number) {
        const scannedBatchRes = await tx.query<{ expiry_date: Date | string | null }>(
          `SELECT MIN(expiry_date) AS expiry_date FROM inventory_balances
           WHERE warehouse_id = $1 AND product_id = $2 AND batch_number = $3`,
          [line.warehouse_id, line.product_id, input.scannedBatchNumber.trim()],
        );
        const reservedExpiryStr = toDateOnly(line.expiry_date);
        const scannedExpiry = toDateOnly(scannedBatchRes.rows[0]?.expiry_date);
        if (reservedExpiryStr && (!scannedExpiry || scannedExpiry > reservedExpiryStr)) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: `Pick batch expiring ${reservedExpiryStr} first`,
          });
        }
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Pick allocated batch ${line.batch_number} first.`,
        });
      }

      const method = input.verificationMethod ?? 'scan';
      if (input.qtyPicked < 1 || input.qtyPicked > line.qty_ordered) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: `Picked quantity must be between 1 and ${line.qty_ordered}.`,
        });
      }
      if (method === 'manual' && (!input.manualReason || input.manualReason.trim().length < 3)) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Manual count requires a reason (minimum 3 characters).',
        });
      }
      const shortQty = Math.max(0, line.qty_ordered - input.qtyPicked);
      const shortNote = shortQty > 0 ? input.shortReason?.trim() || `Partial pick: ${input.qtyPicked}/${line.qty_ordered}` : null;

      await tx.query(
        `UPDATE store_order_lines
         SET qty_picked = $2,
             status = 'picked',
             short_pick_reason = COALESCE($3, short_pick_reason),
             updated_at = NOW()
         WHERE id = $1`,
        [line.id, input.qtyPicked, shortNote],
      );

      await tx.query(
        `INSERT INTO order_status_events (id, order_id, from_status, to_status, actor_type, actor_id, note)
         VALUES ($1,$2,'picking','picking','staff',$3,$4)`,
        [
          randomUUID(),
          orderId,
          principal.userId,
          `Line ${line.sku_code}: ${input.qtyPicked}/${line.qty_ordered} verified via ${method}${method === 'manual' ? ` (${input.manualReason!.trim()})` : ''}${shortQty > 0 ? ` • short ${shortQty}` : ''}`,
        ],
      );

      // Check if all lines picked -> move order to packing
      const pendingRes = await tx.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM store_order_lines WHERE order_id = $1 AND status = 'pending'`,
        [orderId],
      );
      let nextOrderStatus = 'picking';
      if (Number(pendingRes.rows[0]?.cnt ?? 0) === 0) {
        nextOrderStatus = 'packing';
        await tx.query(`UPDATE store_orders SET status = 'packing', updated_at = NOW() WHERE id = $1`, [orderId]);
        storeOrderBus.emit(`store:${line.warehouse_id}`, { type: 'order.updated', orderId, status: 'packing' });
      }

      return {
        orderId,
        lineId: line.id,
        status: 'picked',
        qtyPicked: input.qtyPicked,
        shortQty,
        verificationMethod: method,
        orderStatus: nextOrderStatus,
      };
    });
  }

  public async packOrder(principal: RequestPrincipal, orderId: string, bagCount: number) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const oRes = await tx.query<{
        id: string;
        warehouse_id: string;
        status: string;
        payment_mode: string;
        subtotal_inr: string;
        total_inr: string;
      }>(
        `SELECT id, warehouse_id, status, payment_mode, subtotal_inr::text, total_inr::text
         FROM store_orders
         WHERE id = $1
         FOR UPDATE`,
        [orderId],
      );
      const order = oRes.rows[0];
      if (!order) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Order not found for packing.' });
      }
      if (!['picking', 'packing'].includes(order.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Order in status '${order.status}' cannot be packed. Accept order for picking first.`,
        });
      }

      // F2: Query canonical substitution_requests table — never swallow DB errors as zero count
      const pendingSubRes = await tx.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM substitution_requests
         WHERE order_id = $1 AND status = 'pending' AND expires_at > NOW()`,
        [orderId],
      );
      if (Number(pendingSubRes.rows[0]?.cnt ?? 0) > 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Resolve pending buyer substitution approval before marking order Ready.',
        });
      }

      // F2: Inspect actual line states — never overwrite unavailable/short lines with ordered qty
      const linesRes = await tx.query<{
        id: string;
        status: string;
        qty_ordered: number;
        qty_picked: number | null;
        unit_price_inr: string;
      }>(
        `SELECT id, status, qty_ordered, qty_picked, unit_price_inr::text
         FROM store_order_lines
         WHERE order_id = $1
         FOR UPDATE`,
        [orderId],
      );

      const unresolved = linesRes.rows.filter((l) => l.status === 'pending');
      if (unresolved.length > 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `${unresolved.length} item(s) still unresolved. Scan/count or mark unavailable before packing.`,
        });
      }

      const fulfilledLines = linesRes.rows.filter(
        (l) => l.status !== 'unavailable' && l.status !== 'cancelled' && Number(l.qty_picked ?? 0) > 0,
      );
      const totalPackedQty = fulfilledLines.reduce((sum, l) => sum + Number(l.qty_picked ?? 0), 0);

      // F3: If zero units remain after shortages, cancel order instead of creating an empty bag
      if (totalPackedQty === 0) {
        await tx.query(
          `UPDATE store_orders
           SET status = 'cancelled', cancel_reason = 'All items unavailable during packing', cancelled_at = NOW(), updated_at = NOW()
           WHERE id = $1`,
          [orderId],
        );
        storeOrderBus.emit(`store:${order.warehouse_id}`, {
          type: 'order.cancelled',
          orderId,
          status: 'cancelled',
        });
        return {
          orderId,
          status: 'cancelled',
          bagCount: 0,
          cancelledAllShort: true,
        };
      }

      // Preserve unavailable/short lines & mark only fulfilled lines as packed with ACTUAL picked qty
      for (const line of fulfilledLines) {
        await tx.query(
          `UPDATE store_order_lines
           SET qty_packed = $2, status = 'packed', updated_at = NOW()
           WHERE id = $1`,
          [line.id, Number(line.qty_picked ?? line.qty_ordered)],
        );
      }

      const shortageLines = linesRes.rows.filter(
        (l) => l.status === 'unavailable' || Number(l.qty_picked ?? 0) < l.qty_ordered,
      );
      let revisedTotal = Number(order.total_inr);
      if (shortageLines.length > 0) {
        const fulfilledSubtotal = fulfilledLines.reduce(
          (sum, l) => sum + Number(l.qty_picked ?? 0) * Number(l.unit_price_inr),
          0,
        );
        // F3: Preserve signed delta (fees minus discounts) so fixed discounts stay applied on shortages
        const nonGoodsDelta = Math.round((Number(order.total_inr) - Number(order.subtotal_inr)) * 100) / 100;
        revisedTotal = Math.max(0, Math.round((fulfilledSubtotal + nonGoodsDelta) * 100) / 100);
        await tx.query(
          `UPDATE store_orders
           SET status = 'ready_for_dispatch',
               bag_count = $2,
               bags_scanned = 0,
               subtotal_inr = $3,
               total_inr = $4,
               packed_at = NOW(),
               updated_at = NOW()
           WHERE id = $1`,
          [orderId, bagCount, fulfilledSubtotal, revisedTotal],
        );
      } else {
        await tx.query(
          `UPDATE store_orders
           SET status = 'ready_for_dispatch',
               bag_count = $2,
               bags_scanned = 0,
               packed_at = NOW(),
               updated_at = NOW()
           WHERE id = $1`,
          [orderId, bagCount],
        );
      }

      storeOrderBus.emit(`store:${order.warehouse_id}`, {
        type: 'order.packed',
        orderId,
        status: 'ready_for_dispatch',
        bagCount,
        totalInr: revisedTotal,
        shortageCount: shortageLines.length,
      });
      return {
        orderId,
        status: 'ready_for_dispatch',
        bagCount,
        totalInr: revisedTotal,
        shortageCount: shortageLines.length,
        packedQty: totalPackedQty,
      };
    });
  }

  public async cancelOrder(principal: RequestPrincipal, orderId: string, reason: string) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const oRes = await tx.query<{ id: string; warehouse_id: string; status: string }>(
        `SELECT id, warehouse_id, status FROM store_orders WHERE id = $1 FOR UPDATE`,
        [orderId],
      );
      const order = oRes.rows[0];
      if (!order) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Order not found.' });
      if (order.status === 'delivered') {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Cannot cancel an already delivered order.' });
      }

      // AC-3.09: Release reserved stock immediately if cancelled before dispatch
      if (['new', 'picking', 'packing', 'ready_for_dispatch'].includes(order.status)) {
        const linesRes = await tx.query<{ product_id: string; location_id: string | null; batch_number: string | null; qty_ordered: number }>(
          `SELECT product_id, location_id, batch_number, qty_ordered FROM store_order_lines WHERE order_id = $1 AND status <> 'cancelled'`,
          [orderId],
        );
        for (const ln of linesRes.rows) {
          if (!ln.location_id) continue;
          await tx.query(
            `UPDATE inventory_balances
             SET reserved_qty_base = GREATEST(0, reserved_qty_base - $4), updated_at = NOW()
             WHERE warehouse_id = $1 AND product_id = $2 AND location_id = $3
               AND COALESCE(batch_number, '') = COALESCE($5, '')`,
            [order.warehouse_id, ln.product_id, ln.location_id, ln.qty_ordered, ln.batch_number],
          );
        }
      }

      await tx.query(
        `UPDATE store_orders SET status = 'cancelled', cancel_reason = $2, cancelled_at = NOW(), updated_at = NOW() WHERE id = $1`,
        [orderId, reason],
      );
      await tx.query(`UPDATE store_order_lines SET status = 'cancelled', updated_at = NOW() WHERE order_id = $1`, [orderId]);

      storeOrderBus.emit(`store:${order.warehouse_id}`, { type: 'order.cancelled', orderId, status: 'cancelled' });
      return { orderId, status: 'cancelled', reservationReleased: true };
    });
  }

  public async listRiders(principal: RequestPrincipal, requestedStoreId?: string) {
    const pool = this.requirePool();
    const storeId = await this.resolveStoreId(principal, requestedStoreId);
    const res = await pool.query<{
      id: string;
      full_name: string;
      phone: string;
      vehicle_number: string | null;
      shift_status: string;
      active_orders_count: number;
      cod_collected_inr: string | number;
      cod_limit_inr: string | number;
    }>(
      `SELECT id, full_name, phone, vehicle_number, shift_status, active_orders_count, cod_collected_inr, cod_limit_inr
       FROM riders WHERE warehouse_id = $1 AND is_active = true
       ORDER BY CASE WHEN shift_status = 'available' THEN 0 ELSE 1 END, full_name ASC`,
      [storeId],
    );
    return res.rows.map((r) => ({
      id: r.id,
      fullName: r.full_name,
      phone: r.phone,
      vehicleNumber: r.vehicle_number,
      shiftStatus: r.shift_status,
      activeOrdersCount: r.active_orders_count,
      codCollectedInr: Number(r.cod_collected_inr),
      codLimitInr: Number(r.cod_limit_inr),
    }));
  }

  public async createRider(
    principal: RequestPrincipal,
    input: { warehouseId: string; fullName: string; phone: string; vehicleNumber?: string | undefined },
  ) {
    const pool = this.requirePool();
    await this.resolveStoreId(principal, input.warehouseId);
    const id = randomUUID();
    await pool.query(
      `INSERT INTO riders (id, warehouse_id, full_name, phone, vehicle_number, shift_status, checked_in_at)
       VALUES ($1,$2,$3,$4,$5,'available',NOW())`,
      [id, input.warehouseId, input.fullName, input.phone, input.vehicleNumber ?? null],
    );
    return { id, ...input, shiftStatus: 'available', activeOrdersCount: 0 };
  }

  public async assignRider(principal: RequestPrincipal, orderId: string, opts: { riderId?: string | undefined; auto?: boolean | undefined }) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const oRes = await tx.query<{ id: string; warehouse_id: string; status: string }>(
        `SELECT id, warehouse_id, status FROM store_orders WHERE id = $1 FOR UPDATE`,
        [orderId],
      );
      const order = oRes.rows[0];
      if (!order) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Order not found.' });

      let riderRow: { id: string; full_name: string; active_orders_count: number; cod_collected_inr: string; cod_limit_inr: string } | undefined;
      if (opts.riderId) {
        const rRes = await tx.query<{ id: string; full_name: string; active_orders_count: number; cod_collected_inr: string; cod_limit_inr: string }>(
          `SELECT id, full_name, active_orders_count, cod_collected_inr, cod_limit_inr
           FROM riders WHERE id = $1 AND warehouse_id = $2 FOR UPDATE`,
          [opts.riderId, order.warehouse_id],
        );
        riderRow = rRes.rows[0];
      } else {
        const rRes = await tx.query<{ id: string; full_name: string; active_orders_count: number; cod_collected_inr: string; cod_limit_inr: string }>(
          `SELECT id, full_name, active_orders_count, cod_collected_inr, cod_limit_inr
           FROM riders
           WHERE warehouse_id = $1 AND is_active = true
             AND shift_status IN ('available', 'assigned')
             AND active_orders_count < 3
             AND cod_collected_inr <= cod_limit_inr
           ORDER BY CASE WHEN shift_status = 'available' THEN 0 ELSE 1 END, active_orders_count ASC, checked_in_at ASC NULLS LAST
           LIMIT 1 FOR UPDATE`,
          [order.warehouse_id],
        );
        riderRow = rRes.rows[0];
      }

      if (!riderRow) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'No eligible rider available for assignment.' });
      }
      if (riderRow.active_orders_count >= 3) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Rider already holds the maximum of 3 orders (BRL-3.06).' });
      }
      if (Number(riderRow.cod_collected_inr) > Number(riderRow.cod_limit_inr)) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Rider exceeds unreconciled COD cap (BRL-3.06).' });
      }

      await tx.query(
        `UPDATE store_orders SET assigned_rider_id = $2, rider_assigned_at = NOW(), updated_at = NOW() WHERE id = $1`,
        [orderId, riderRow.id],
      );
      await tx.query(
        `UPDATE riders SET active_orders_count = active_orders_count + 1, shift_status = 'assigned', updated_at = NOW() WHERE id = $1`,
        [riderRow.id],
      );

      storeOrderBus.emit(`store:${order.warehouse_id}`, {
        type: 'order.rider_assigned',
        orderId,
        riderId: riderRow.id,
        riderName: riderRow.full_name,
      });
      return { orderId, riderId: riderRow.id, riderName: riderRow.full_name, status: order.status };
    });
  }

  public async pickupScanBag(principal: RequestPrincipal, orderId: string, bagNumber: number) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const oRes = await tx.query<{
        id: string;
        warehouse_id: string;
        status: string;
        bag_count: number;
        bags_scanned: number;
        assigned_rider_id: string | null;
      }>(`SELECT id, warehouse_id, status, bag_count, bags_scanned, assigned_rider_id FROM store_orders WHERE id = $1 FOR UPDATE`, [orderId]);
      const order = oRes.rows[0];
      if (!order) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Order not found.' });
      if (!order.assigned_rider_id) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Assign a rider before bag handover scan.' });
      }
      if (bagNumber < 1 || bagNumber > Math.max(1, order.bag_count)) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: `Order only has ${Math.max(1, order.bag_count)} bag(s).`,
        });
      }

      // R1: Shared canonical bag receipt across Store Floor & Rider apps (prevents Bag #1 x2 => 2/2)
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
          bagsScanned: order.bags_scanned,
          bagCount: Math.max(1, order.bag_count),
          duplicateBagIgnored: true,
          status: order.status,
        };
      }

      const distinctRes = await tx.query<{ cnt: string }>(
        `SELECT COUNT(DISTINCT note)::text AS cnt
         FROM order_status_events
         WHERE order_id = $1 AND note LIKE 'Bag #% verified at rider handover'`,
        [orderId],
      );
      const scannedCount = Math.min(Math.max(1, order.bag_count), Number(distinctRes.rows[0]?.cnt ?? 0) + 1);
      const allScanned = scannedCount >= Math.max(1, order.bag_count);
      const nextStatus = allScanned ? 'out_for_delivery' : 'ready_for_dispatch';

      await tx.query(
        `INSERT INTO order_status_events (id, order_id, from_status, to_status, actor_type, actor_id, note)
         VALUES ($1,$2,'ready_for_dispatch',$3,'staff',$4,$5)`,
        [randomUUID(), orderId, nextStatus, principal.userId, bagNote],
      );

      await tx.query(
        `UPDATE store_orders
         SET bags_scanned = $2,
             status = $3,
             dispatched_at = CASE WHEN $4::boolean THEN NOW() ELSE dispatched_at END,
             updated_at = NOW()
         WHERE id = $1`,
        [orderId, scannedCount, nextStatus, allScanned],
      );

      if (allScanned) {
        await tx.query(
          `UPDATE riders SET shift_status = 'on_delivery', updated_at = NOW() WHERE id = $1`,
          [order.assigned_rider_id],
        );
      }

      storeOrderBus.emit(`store:${order.warehouse_id}`, {
        type: 'order.pickup_scan',
        orderId,
        bagsScanned: scannedCount,
        bagCount: order.bag_count,
        status: nextStatus,
      });

      return {
        orderId,
        bagsScanned: scannedCount,
        bagCount: order.bag_count,
        status: nextStatus,
        message: `${scannedCount} of ${order.bag_count} bags scanned`,
      };
    });
  }

  public async deliverOrder(
    principal: RequestPrincipal,
    orderId: string,
    input: { otp?: string | undefined; codCollectedInr?: number | undefined },
  ) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const oRes = await tx.query<{
        id: string;
        warehouse_id: string;
        status: string;
        payment_mode: string;
        total_inr: string;
        assigned_rider_id: string | null;
      }>(`SELECT id, warehouse_id, status, payment_mode, total_inr, assigned_rider_id FROM store_orders WHERE id = $1 FOR UPDATE`, [orderId]);
      const order = oRes.rows[0];
      if (!order) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Order not found.' });

      const codAmount = order.payment_mode === 'cod' ? input.codCollectedInr ?? Number(order.total_inr) : 0;
      await tx.query(
        `UPDATE store_orders
         SET status = 'delivered',
             payment_status = CASE WHEN payment_mode = 'cod' THEN 'collected' ELSE payment_status END,
             cod_collected_inr = $2,
             delivered_at = NOW(),
             updated_at = NOW()
         WHERE id = $1`,
        [orderId, codAmount],
      );

      // Deduct reserved & on-hand inventory + post immutable commission lines
      const linesRes = await tx.query<{
        id: string;
        client_id: string;
        product_id: string;
        location_id: string | null;
        batch_number: string | null;
        qty_ordered: number;
        unit_price_inr: string;
        commission_pct: string;
        commission_amount_inr: string;
      }>(`SELECT * FROM store_order_lines WHERE order_id = $1 AND status <> 'cancelled'`, [orderId]);

      for (const ln of linesRes.rows) {
        if (ln.location_id) {
          await tx.query(
            `UPDATE inventory_balances
             SET reserved_qty_base = GREATEST(0, reserved_qty_base - $4),
                 on_hand_qty_base = GREATEST(0, on_hand_qty_base - $4),
                 updated_at = NOW()
             WHERE warehouse_id = $1 AND product_id = $2 AND location_id = $3
               AND COALESCE(batch_number, '') = COALESCE($5, '')`,
            [order.warehouse_id, ln.product_id, ln.location_id, ln.qty_ordered, ln.batch_number],
          );
        }
        const gross = Number(ln.unit_price_inr) * ln.qty_ordered;
        const commAmt = Number(ln.commission_amount_inr);
        await tx.query(
          `INSERT INTO seller_settlement_lines (
             id, client_id, order_id, order_line_id, product_id, line_type,
             gross_amount_inr, commission_pct, commission_amount_inr, net_amount_inr
           ) VALUES ($1,$2,$3,$4,$5,'sale',$6,$7,$8,$9)`,
          [randomUUID(), ln.client_id, orderId, ln.id, ln.product_id, gross, Number(ln.commission_pct), commAmt, Math.round((gross - commAmt) * 100) / 100],
        );
      }

      if (order.assigned_rider_id) {
        await tx.query(
          `UPDATE riders
           SET active_orders_count = GREATEST(0, active_orders_count - 1),
               cod_collected_inr = cod_collected_inr + $2,
               shift_status = CASE WHEN active_orders_count <= 1 THEN 'available' ELSE 'on_delivery' END,
               updated_at = NOW()
           WHERE id = $1`,
          [order.assigned_rider_id, codAmount],
        );
      }

      storeOrderBus.emit(`store:${order.warehouse_id}`, { type: 'order.delivered', orderId, status: 'delivered' });
      return { orderId, status: 'delivered', codCollectedInr: codAmount };
    });
  }

  public async reconcileCod(
    principal: RequestPrincipal,
    input: { warehouseId: string; riderId: string; collectedInr: number; notes?: string | undefined },
  ) {
    const pool = this.requirePool();
    await this.resolveStoreId(principal, input.warehouseId);
    return withTransaction(pool, async (tx) => {
      const rRes = await tx.query<{ cod_collected_inr: string }>(
        `SELECT cod_collected_inr FROM riders WHERE id = $1 AND warehouse_id = $2 FOR UPDATE`,
        [input.riderId, input.warehouseId],
      );
      if (!rRes.rows[0]) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Rider not found.' });
      const expected = Number(rRes.rows[0].cod_collected_inr);
      const variance = Math.round((input.collectedInr - expected) * 100) / 100;
      const id = randomUUID();
      await tx.query(
        `INSERT INTO cod_reconciliations (id, warehouse_id, rider_id, expected_inr, collected_inr, variance_inr, notes, reconciled_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [id, input.warehouseId, input.riderId, expected, input.collectedInr, variance, input.notes ?? null, principal.userId],
      );
      await tx.query(
        `UPDATE riders SET cod_collected_inr = 0, cod_reconciled_at = NOW(), updated_at = NOW() WHERE id = $1`,
        [input.riderId],
      );
      return { id, expectedInr: expected, collectedInr: input.collectedInr, varianceInr: variance };
    });
  }

  public async toggleStorePause(principal: RequestPrincipal, warehouseId: string, paused: boolean, reason?: string) {
    const pool = this.requirePool();
    await this.resolveStoreId(principal, warehouseId);
    await pool.query(
      `UPDATE warehouses SET is_paused = $2, pause_reason = $3, updated_at = NOW() WHERE id = $1`,
      [warehouseId, paused, paused ? reason ?? 'Store temporarily overloaded' : null],
    );
    return { warehouseId, isPaused: paused };
  }

  public async listStoreStaff(principal: RequestPrincipal, requestedStoreId?: string) {
    const pool = this.requirePool();
    const storeId = await this.resolveStoreId(principal, requestedStoreId);
    const res = await pool.query<{ id: string; email: string; full_name: string; role: string; has_pin: boolean }>(
      `SELECT u.id, u.email, u.full_name, MIN(ur.role) AS role,
              EXISTS (SELECT 1 FROM store_staff_pins p WHERE p.user_id = u.id AND p.warehouse_id = $1) AS has_pin
       FROM users u
       JOIN user_warehouse_scopes s ON s.user_id = u.id
       JOIN user_roles ur ON ur.user_id = u.id
       WHERE s.warehouse_id = $1 AND u.is_active = true
       GROUP BY u.id, u.email, u.full_name
       ORDER BY u.full_name ASC`,
      [storeId],
    );
    return res.rows.map((r) => ({
      id: r.id,
      email: r.email,
      fullName: r.full_name,
      role: r.role,
      hasPin: r.has_pin,
    }));
  }

  public async createStoreStaff(
    principal: RequestPrincipal,
    input: { warehouseId: string; fullName: string; email: string; role: 'store_manager' | 'store_receiver' | 'store_picker_packer' | 'rider'; pin: string; password: string },
  ) {
    const pool = this.requirePool();
    await this.resolveStoreId(principal, input.warehouseId);
    return withTransaction(pool, async (tx) => {
      const existing = await tx.query<{ id: string }>(`SELECT id FROM users WHERE LOWER(email) = LOWER($1)`, [input.email]);
      const userId = existing.rows[0]?.id ?? randomUUID();
      if (!existing.rows[0]) {
        await tx.query(
          `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
           VALUES ($1,$2,$3,$4,true,false)`,
          [userId, input.email.toLowerCase(), await hashPassword(input.password), input.fullName],
        );
      }
      await tx.query(`INSERT INTO user_roles (user_id, role) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [userId, input.role]);
      await tx.query(
        `INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`,
        [userId, input.warehouseId],
      );
      await tx.query(
        `INSERT INTO store_staff_pins (user_id, warehouse_id, pin_hash)
         VALUES ($1,$2,$3)
         ON CONFLICT (user_id, warehouse_id) DO UPDATE SET pin_hash = EXCLUDED.pin_hash, updated_at = NOW()`,
        [userId, input.warehouseId, hashPin(input.pin)],
      );
      return { id: userId, email: input.email.toLowerCase(), fullName: input.fullName, role: input.role, hasPin: true };
    });
  }

  public async loginWithPin(input: { warehouseId?: string | undefined; storeCode?: string | undefined; email: string; pin: string }) {
    const pool = this.requirePool();
    let warehouseId = input.warehouseId;
    if (!warehouseId && input.storeCode) {
      const wRes = await pool.query<{ id: string }>(
        `SELECT id FROM warehouses WHERE UPPER(code) = UPPER($1) LIMIT 1`,
        [input.storeCode.trim()],
      );
      warehouseId = wRes.rows[0]?.id;
    }
    if (!warehouseId) {
      throw new AppError({ statusCode: 401, code: 'AUTHENTICATION_REQUIRED', message: 'Invalid store code or ID.' });
    }
    const res = await pool.query<{ id: string; email: string; full_name: string; pin_hash: string }>(
      `SELECT u.id, u.email, u.full_name, p.pin_hash
       FROM users u
       JOIN store_staff_pins p ON p.user_id = u.id
       WHERE LOWER(u.email) = LOWER($1) AND p.warehouse_id = $2 AND u.is_active = true`,
      [input.email, warehouseId],
    );
    const u = res.rows[0];
    if (!u || u.pin_hash !== hashPin(input.pin)) {
      throw new AppError({ statusCode: 401, code: 'AUTHENTICATION_REQUIRED', message: 'Invalid store email or PIN.' });
    }
    const rawToken = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const csrfToken = randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();
    await pool.query(
      `INSERT INTO sessions (id, user_id, token_hash, csrf_token, expires_at)
       VALUES ($1,$2,$3,$4,$5::timestamptz)`,
      [randomUUID(), u.id, tokenHash, csrfToken, expiresAt],
    );
    return { rawToken, expiresAt, csrfToken, userId: u.id, email: u.email, fullName: u.full_name };
  }

  /** FR-3.10–3.13: Print or reprint 50x25mm unit stickers for a confirmed receipt and log to label_print_logs. */
  public async printReceiptStickers(
    principal: RequestPrincipal,
    receiptId: string,
    input: {
      unitCodes?: string[] | undefined;
      format?: 'zpl' | 'html' | 'svg' | undefined;
      printerName?: string | undefined;
      isReprint?: boolean | undefined;
      reprintReason?: string | undefined;
    },
  ) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const rRes = await tx.query<{ id: string; warehouse_id: string; warehouse_code: string }>(
        `SELECT r.id, r.warehouse_id, w.code AS warehouse_code
         FROM receipts r
         JOIN warehouses w ON w.id = r.warehouse_id
         WHERE r.id = $1`,
        [receiptId],
      );
      const receipt = rRes.rows[0];
      if (!receipt) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Receipt not found.' });
      }
      assertWarehouseScope(principal, receipt.warehouse_id);

      const unitRes = await tx.query<{
        id: string;
        unit_code: string;
        product_id: string;
        sku_code: string;
        product_name: string;
        batch_number: string | null;
        expiry_date: Date | string | null;
        mrp: string | null;
        storage_condition: string;
        seller_code: string;
      }>(
        `SELECT ul.id, ul.unit_code, ul.product_id, p.sku_code, p.name AS product_name,
                ul.batch_number, ul.expiry_date, ul.mrp::text AS mrp, ul.storage_condition,
                c.code AS seller_code
         FROM unit_labels ul
         JOIN products p ON p.id = ul.product_id
         JOIN clients c ON c.id = ul.client_id
         WHERE ul.receipt_id = $1
           AND ($2::text[] IS NULL OR ul.unit_code = ANY($2::text[]))
         ORDER BY CASE ul.storage_condition WHEN 'frozen' THEN 1 WHEN 'chilled' THEN 2 ELSE 3 END, ul.created_at ASC`,
        [receiptId, input.unitCodes && input.unitCodes.length > 0 ? input.unitCodes : null],
      );

      if (unitRes.rows.length === 0) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'No unit labels found for this receipt.' });
      }

      const format = input.format ?? 'zpl';
      const stickers = unitRes.rows.map((u) => {
        const exp = toDateOnly(u.expiry_date) ?? 'N/A';
        const mrpText = u.mrp ? `MRP Rs.${u.mrp}` : '';
        const zpl = [
          '^XA',
          '^PW400^LL200',
          `^FO16,12^A0N,20,20^FD${u.product_name.slice(0, 26)}^FS`,
          `^FO16,38^A0N,16,16^FD${u.seller_code} | ${u.sku_code} | ${u.storage_condition.toUpperCase()}^FS`,
          `^FO16,60^BY2,2,56^BCN,56,Y,N,N^FD${u.unit_code}^FS`,
          `^FO16,144^A0N,16,16^FDBatch:${u.batch_number ?? '-'} Exp:${exp} ${mrpText}^FS`,
          '^XZ',
        ].join('\n');
        return {
          unitCode: u.unit_code,
          productId: u.product_id,
          skuCode: u.sku_code,
          productName: u.product_name,
          storageCondition: u.storage_condition,
          batchNumber: u.batch_number,
          expiryDate: exp === 'N/A' ? null : exp,
          mrp: u.mrp ? Number(u.mrp) : null,
          zpl,
        };
      });

      const unitIds = unitRes.rows.map((r) => r.id);
      await tx.query(
        `UPDATE unit_labels
         SET printed_at = NOW(), printed_by = $2, printer_name = COALESCE($3, printer_name)
         WHERE id = ANY($1::uuid[])`,
        [unitIds, principal.userId, input.printerName ?? null],
      );

      await tx.query(
        `INSERT INTO label_print_logs (
           id, warehouse_id, entity_type, entity_id, entity_reference, format, label_size,
           copies, printed_by, is_reprint, reprint_reason, metadata
         ) VALUES ($1,$2,'product',$3,$4,$5,'2x1',$6,$7,$8,$9,$10::jsonb)`,
        [
          randomUUID(),
          receipt.warehouse_id,
          receiptId,
          receipt.warehouse_code,
          format,
          Math.min(100, stickers.length),
          principal.userId,
          Boolean(input.isReprint),
          input.isReprint ? (input.reprintReason ?? 'other') : null,
          JSON.stringify({ totalStickers: stickers.length, printerName: input.printerName ?? null }),
        ],
      );

      return {
        receiptId,
        warehouseId: receipt.warehouse_id,
        count: stickers.length,
        format,
        stickers,
        zplBatch: stickers.map((s) => s.zpl).join('\n'),
      };
    });
  }

  /** FR-3.43 / FR-3.54: Mark a pick line unavailable, create a cycle count task for that bin, and advance/cancel order. */
  public async markOrderItemUnavailable(
    principal: RequestPrincipal,
    orderId: string,
    lineId: string,
    reason: string,
  ) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const lRes = await tx.query<{
        id: string;
        warehouse_id: string;
        client_id: string;
        product_id: string;
        location_id: string | null;
        batch_number: string | null;
        expiry_date: Date | string | null;
        qty_ordered: number;
        status: string;
      }>(
        `SELECT ol.id, o.warehouse_id, ol.client_id, ol.product_id, ol.location_id,
                ol.batch_number, ol.expiry_date, ol.qty_ordered, ol.status
         FROM store_order_lines ol
         JOIN store_orders o ON o.id = ol.order_id
         WHERE ol.id = $1 AND ol.order_id = $2`,
        [lineId, orderId],
      );
      const line = lRes.rows[0];
      if (!line) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Order line not found.' });
      }
      assertWarehouseScope(principal, line.warehouse_id);

      await tx.query(
        `UPDATE store_order_lines
         SET status = 'unavailable', short_pick_reason = $2, updated_at = NOW()
         WHERE id = $1`,
        [line.id, reason],
      );

      // FR-3.54: Create a cycle count task for that location if location_id is known
      let cycleCountSessionId: string | null = null;
      if (line.location_id) {
        cycleCountSessionId = randomUUID();
        const countNumber = `CC-SP-${Date.now().toString().slice(-6)}-${randomUUID().slice(0, 4).toUpperCase()}`;
        await tx.query(
          `INSERT INTO cycle_count_sessions (
             id, count_number, warehouse_id, client_id, scope_type, is_blind, status, created_by
           ) VALUES ($1,$2,$3,$4,'location',true,'draft',$5)`,
          [cycleCountSessionId, countNumber, line.warehouse_id, line.client_id, principal.userId],
        );
        await tx.query(
          `INSERT INTO cycle_count_lines (
             id, session_id, warehouse_id, client_id, product_id, location_id, stock_state,
             batch_number, expiry_date, system_qty_snapshot, line_status
           ) VALUES ($1,$2,$3,$4,$5,$6,'available',$7,$8::date,$9,'pending')`,
          [
            randomUUID(),
            cycleCountSessionId,
            line.warehouse_id,
            line.client_id,
            line.product_id,
            line.location_id,
            line.batch_number,
            toDateOnly(line.expiry_date),
            line.qty_ordered,
          ],
        );
      }

      const countsRes = await tx.query<{ pending_cnt: string; picked_cnt: string }>(
        `SELECT
           COUNT(*) FILTER (WHERE status = 'pending')::text AS pending_cnt,
           COUNT(*) FILTER (WHERE status = 'picked')::text AS picked_cnt
         FROM store_order_lines
         WHERE order_id = $1`,
        [orderId],
      );
      const pendingCnt = Number(countsRes.rows[0]?.pending_cnt ?? 0);
      const pickedCnt = Number(countsRes.rows[0]?.picked_cnt ?? 0);
      let orderStatus = 'picking';
      if (pendingCnt === 0) {
        orderStatus = pickedCnt > 0 ? 'packing' : 'cancelled';
        await tx.query(
          `UPDATE store_orders SET status = $2, updated_at = NOW() WHERE id = $1`,
          [orderId, orderStatus],
        );
        storeOrderBus.emit(`store:${line.warehouse_id}`, { type: 'order.updated', orderId, status: orderStatus });
      } else {
        storeOrderBus.emit(`store:${line.warehouse_id}`, {
          type: 'order.line_unavailable',
          orderId,
          lineId: line.id,
          reason,
        });
      }

      return { orderId, lineId: line.id, status: 'unavailable', cycleCountSessionId, orderStatus };
    });
  }
}

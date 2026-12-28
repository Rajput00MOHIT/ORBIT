import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { computeGstinCheckDigit } from '@ops/contracts';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import { hashPassword } from '../src/modules/auth/password.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('Phase 2 & 3 — Seller Portal & Dark Store Operations', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let mdaToken: string;
  let storeMgrToken: string;
  let sellerToken: string;
  let storeId: string;
  let sellerId: string;
  let ambZoneId: string;
  let frzZoneId: string;
  let ambBinId: string;
  let frzBayId: string;
  let frzBinId: string;
  let slotId: string;
  let frozenProdId: string;
  let ambientProdId: string;
  const suffix = String(Date.now()).slice(-6);

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! })!;
    await runMigrations(pool);
    app = await buildApp({
      config: { NODE_ENV: 'test', DATABASE_URL: DATABASE_URL!, FEATURE_3PL_MODULES: false, OTP_PROVIDER: 'dev' },
      pool,
    });

    const pwHash = await hashPassword('Phase23Pass@2026!');
    const mdaId = randomUUID();
    const mgrId = randomUUID();
    const sellerUserId = randomUUID();
    storeId = randomUUID();
    sellerId = randomUUID();

    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, timezone, working_days, shifts, address_line1, city, state, postal_code, country, dock_count, sla_minutes)
       VALUES ($1,$2,'Phase23 Dark Store','fulfilment_centre','active','Asia/Kolkata','["mon"]'::jsonb,'[]'::jsonb,'100 Ft Rd','Bengaluru','KA','560038','IN',2,10)`,
      [storeId, `P23-${suffix}`],
    );

    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES
         ($1, $4, $7, 'P23 MDA', true, true),
         ($2, $5, $7, 'P23 StoreMgr', true, false),
         ($3, $6, $7, 'P23 SellerOwner', true, false)`,
      [mdaId, mgrId, sellerUserId, `p23mda-${suffix}@ops.local`, `p23mgr-${suffix}@ops.local`, `p23slr-${suffix}@ops.local`, pwHash],
    );

    await pool.query(
      `INSERT INTO user_roles (user_id, role) VALUES ($1,'master_data_admin'), ($2,'store_manager'), ($3,'seller_owner')`,
      [mdaId, mgrId, sellerUserId],
    );
    await pool.query(`INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES ($1,$2)`, [mgrId, storeId]);

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, onboarding_status, billing_email, billing_address, currency, is_trusted)
       VALUES ($1,$2,'P23 Fresh Pvt Ltd','P23 Fresh','active','approved',$3,'BLR','INR',true)`,
      [sellerId, `SLR23-${suffix}`, `p23slr-${suffix}@ops.local`],
    );
    await pool.query(
      `INSERT INTO user_client_scopes (id, user_id, client_id, client_role, is_active) VALUES ($1,$2,$3,'admin',true)`,
      [randomUUID(), sellerUserId, sellerId],
    );
    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, ownership_rule, is_active) VALUES ($1,$2,$3,'shared_allowed',true)`,
      [randomUUID(), sellerId, storeId],
    );

    ambZoneId = randomUUID();
    frzZoneId = randomUUID();
    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status, zone_type_code, temp_min_c, temp_max_c)
       VALUES
         ($1,$3,'AMB','Ambient','ambient','non_hazardous','shared','active','ambient',NULL,NULL),
         ($2,$3,'FRZ','Freezer','frozen','non_hazardous','shared','active','frozen',-24,-18)`,
      [ambZoneId, frzZoneId, storeId],
    );

    frzBayId = randomUUID();
    const ambBayId = randomUUID();
    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, parent_location_id, location_code, barcode_value, qr_payload, level_type, location_type, is_leaf_storable, capacity_enforcement, status, pick_sequence)
       VALUES
         ($1,$3,$4,NULL,'AMB-B01','AMB-B01','{}','aisle','picking',false,'none','active',1),
         ($2,$3,$5,NULL,'FRZ-F01','FRZ-F01','{}','aisle','picking',false,'none','active',10)`,
      [ambBayId, frzBayId, storeId, ambZoneId, frzZoneId],
    );

    ambBinId = randomUUID();
    frzBinId = randomUUID();
    const frzBin2Id = randomUUID();
    await pool.query(
      `INSERT INTO locations (id, warehouse_id, zone_id, parent_location_id, location_code, barcode_value, qr_payload, level_type, location_type, is_leaf_storable, is_putaway_eligible, is_picking_eligible, capacity_enforcement, status)
       VALUES
         ($1,$4,$5,$7,$9,$9,'{}','bin','storage',true,true,true,'advisory','active'),
         ($2,$4,$6,$8,$10,$10,'{}','bin','storage',true,true,true,'advisory','active'),
         ($3,$4,$6,$8,$11,$11,'{}','bin','storage',true,true,true,'advisory','active')`,
      [ambBinId, frzBinId, frzBin2Id, storeId, ambZoneId, frzZoneId, ambBayId, frzBayId, `AMB-B01-01-${suffix}`, `FRZ-F01-01-${suffix}`, `FRZ-F01-02-${suffix}`],
    );

    // Map Frozen category (1004) -> frzZoneId + preferred frzBayId
    await pool.query(
      `INSERT INTO category_zone_map (id, warehouse_id, category_id, zone_id, preferred_bay_ids)
       VALUES ($1,$2,'00000000-0000-4000-8000-000000001004',$3,$4::uuid[])`,
      [randomUUID(), storeId, frzZoneId, [frzBayId]],
    );

    slotId = randomUUID();
    await pool.query(
      `INSERT INTO receiving_slots (id, warehouse_id, slot_label, start_time, end_time, max_asns_per_slot)
       VALUES ($1,$2,'07:00 - 11:00','07:00','11:00',1)`,
      [slotId, storeId],
    );

    const loginMda = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: `p23mda-${suffix}@ops.local`, password: 'Phase23Pass@2026!' } });
    mdaToken = loginMda.json().data.bearerToken;
    const loginMgr = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: `p23mgr-${suffix}@ops.local`, password: 'Phase23Pass@2026!' } });
    storeMgrToken = loginMgr.json().data.bearerToken;
    const loginSlr = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: `p23slr-${suffix}@ops.local`, password: 'Phase23Pass@2026!' } });
    sellerToken = loginSlr.json().data.bearerToken;
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('AC-2.01 & AC-2.02: validates GSTIN checksum during self-onboarding and submits seller to MDA queue', async () => {
    const invRes = await app.inject({
      method: 'POST',
      url: '/api/v1/master-data/seller-invites',
      headers: { authorization: `Bearer ${mdaToken}` },
      payload: { companyName: 'Zest Dairy Co', email: `zest-${suffix}@seller.local`, expiryDays: 7 },
    });
    expect(invRes.statusCode).toBe(200);
    const token = invRes.json().data.token;

    const badGstin = await app.inject({
      method: 'PUT',
      url: `/api/v1/public/seller-invites/${token}/steps/company`,
      payload: {
        legalName: 'Zest Dairy Co',
        companyType: 'pvt_ltd',
        registeredAddress: 'BLR',
        gstin: 'BADGSTIN123',
        pan: 'ABCDE1234F',
        signatory: 'Zest Founder',
      },
    });
    expect(badGstin.statusCode).toBe(400);
    expect(badGstin.payload).toContain('Enter a valid 15-character GSTIN');

    const check = computeGstinCheckDigit('29ABCDE1234F1Z');
    const goodCompany = await app.inject({
      method: 'PUT',
      url: `/api/v1/public/seller-invites/${token}/steps/company`,
      payload: {
        legalName: `Zest Dairy ${suffix}`,
        companyType: 'pvt_ltd',
        registeredAddress: 'BLR 560038',
        gstin: `29ABCDE1234F1Z${check}`,
        pan: 'ABCDE1234F',
        fssaiNumber: '11223344556677',
        fssaiExpiry: '2029-12-31',
        signatory: 'Zest Founder',
      },
    });
    expect(goodCompany.statusCode).toBe(200);

    const submitRes = await app.inject({ method: 'POST', url: `/api/v1/public/seller-invites/${token}/submit`, payload: {} });
    expect(submitRes.statusCode).toBe(200);
    expect(submitRes.json().data.onboardingStatus).toBe('under_review');
  });

  it('AC-2.03, AC-2.04, AC-2.07: locks Frozen category storage, blocks sellingPrice > MRP, and supports partial-success bulk import', async () => {
    const overMrp = await app.inject({
      method: 'POST',
      url: '/api/v1/seller/products',
      headers: { authorization: `Bearer ${sellerToken}` },
      payload: {
        name: 'Overpriced Tub',
        categoryId: '00000000-0000-4000-8000-000000001006',
        mrp: 100,
        sellingPrice: 120,
      },
    });
    expect(overMrp.statusCode).toBe(400);
    expect(overMrp.payload).toContain("Selling price can't exceed MRP");

    const frozenOk = await app.inject({
      method: 'POST',
      url: '/api/v1/seller/products',
      headers: { authorization: `Bearer ${sellerToken}` },
      payload: {
        skuCode: `ICE-${suffix}`,
        name: 'Belgian Vanilla Ice Cream Tub',
        categoryId: '00000000-0000-4000-8000-000000001006',
        mrp: 200,
        sellingPrice: 180,
        submitForApproval: true,
      },
    });
    expect(frozenOk.statusCode).toBe(200);
    expect(frozenOk.json().data.storageCondition).toBe('frozen');
    expect(frozenOk.json().data.trackExpiry).toBe(true);
    frozenProdId = frozenOk.json().data.id;

    const ambOk = await app.inject({
      method: 'POST',
      url: '/api/v1/seller/products',
      headers: { authorization: `Bearer ${sellerToken}` },
      payload: {
        skuCode: `CHP-${suffix}`,
        name: 'Classic Potato Chips',
        categoryId: '00000000-0000-4000-8000-000000001009',
        mrp: 40,
        sellingPrice: 35,
        submitForApproval: true,
      },
    });
    expect(ambOk.statusCode).toBe(200);
    ambientProdId = ambOk.json().data.id;

    const bulkRes = await app.inject({
      method: 'POST',
      url: '/api/v1/seller/products/import',
      headers: { authorization: `Bearer ${sellerToken}` },
      payload: {
        rows: [
          { name: `Bulk Chips 1 ${suffix}`, categoryId: '00000000-0000-4000-8000-000000001009', mrp: 50, sellingPrice: 45 },
          { name: `Bulk Chips 2 ${suffix}`, categoryId: '00000000-0000-4000-8000-000000001009', mrp: 60, sellingPrice: 55 },
          { name: 'Invalid Bad Price', categoryId: '00000000-0000-4000-8000-000000001009', mrp: 50, sellingPrice: 80 },
        ],
      },
    });
    expect(bulkRes.statusCode).toBe(200);
    expect(bulkRes.json().data.createdCount).toBe(2);
    expect(bulkRes.json().data.failedCount).toBe(1);
    expect(bulkRes.json().data.errors[0].row).toBe(3);
  });

  it('AC-2.05, AC-2.06, AC-3.01 - AC-3.04: slot capacity check, temp quarantine, sticker printing & strict-zone putaway', async () => {
    const expDate = '2026-12-25';
    const asnRes = await app.inject({
      method: 'POST',
      url: '/api/v1/seller/asns',
      headers: { authorization: `Bearer ${sellerToken}` },
      payload: {
        warehouseId: storeId,
        receivingSlotId: slotId,
        expectedDate: expDate,
        vehicleNumber: 'KA01AB9999',
        driverName: 'Manoj',
        driverPhone: '9880112233',
        lines: [
          { productId: frozenProdId, quantity: 10, batchNumber: 'FRZ-DEC-18', expiryDate: '2026-12-18' },
          { productId: ambientProdId, quantity: 5, batchNumber: 'AMB-MAR-01', expiryDate: '2027-03-01' },
        ],
      },
    });
    expect(asnRes.statusCode).toBe(200);
    const asnId = asnRes.json().data.id;
    expect(asnRes.json().data.asnQrPayload).toContain(asnId);

    // AC-2.05: Second ASN in slot with maxAsnsPerSlot=1 must fail with 409
    const fullRes = await app.inject({
      method: 'POST',
      url: '/api/v1/seller/asns',
      headers: { authorization: `Bearer ${sellerToken}` },
      payload: {
        warehouseId: storeId,
        receivingSlotId: slotId,
        expectedDate: expDate,
        vehicleNumber: 'KA01AB8888',
        driverName: 'Kumar',
        driverPhone: '9880112244',
        lines: [{ productId: ambientProdId, quantity: 2 }],
      },
    });
    expect(fullRes.statusCode).toBe(409);

    // Store receives ASN
    const arrRes = await app.inject({
      method: 'POST',
      url: `/api/v1/store/asns/${asnId}/arrive`,
      headers: { authorization: `Bearer ${storeMgrToken}` },
    });
    expect(arrRes.statusCode).toBe(200);
    const receipt = arrRes.json().data;
    const frzLine = receipt.lines.find((l: { productId: string }) => l.productId === frozenProdId);
    const ambLine = receipt.lines.find((l: { productId: string }) => l.productId === ambientProdId);

    // AC-3.02: Frozen line at -10C -> quarantined & "Rejected – temperature"
    const badTemp = await app.inject({
      method: 'PUT',
      url: `/api/v1/store/receipts/${receipt.id}/lines/${frzLine.id}`,
      headers: { authorization: `Bearer ${storeMgrToken}` },
      payload: { goodQty: 10, damagedQty: 0, measuredTempC: -10 },
    });
    expect(badTemp.statusCode).toBe(200);
    const updFrz = badTemp.json().data.lines.find((l: { id: string }) => l.id === frzLine.id);
    expect(updFrz.dispositionStatus).toBe('Rejected – temperature');
    expect(updFrz.rejectedTempQty).toBe(10);

    // Re-count Frozen within safe range (-20C, 8 good + 2 damaged) & count Ambient 5 good
    await app.inject({
      method: 'PUT',
      url: `/api/v1/store/receipts/${receipt.id}/lines/${frzLine.id}`,
      headers: { authorization: `Bearer ${storeMgrToken}` },
      payload: { goodQty: 8, damagedQty: 2, measuredTempC: -20 },
    });
    await app.inject({
      method: 'PUT',
      url: `/api/v1/store/receipts/${receipt.id}/lines/${ambLine.id}`,
      headers: { authorization: `Bearer ${storeMgrToken}` },
      payload: { goodQty: 5, damagedQty: 0 },
    });

    // AC-3.01: Confirm GRN -> generates exact 8+5=13 unit stickers (Frozen first!)
    const confRes = await app.inject({
      method: 'POST',
      url: `/api/v1/store/receipts/${receipt.id}/confirm`,
      headers: { authorization: `Bearer ${storeMgrToken}` },
    });
    expect(confRes.statusCode).toBe(200);
    expect(confRes.json().data.summary.stickersGenerated).toBe(13);
    expect(confRes.json().data.unitStickers[0].storageCondition).toBe('frozen');

    // Pre-seed 5 units of frozenProdId in frzBinId so AC-3.03 suggests frzBinId ("same SKU") FIRST!
    await pool.query(
      `INSERT INTO inventory_balances (id, warehouse_id, client_id, product_id, location_id, base_uom, stock_state, batch_number, expiry_date, on_hand_qty_base, reserved_qty_base)
       VALUES ($1,$2,$3,$4,$5,'unit','available','FRZ-DEC-20','2026-12-20',5,0)`,
      [randomUUID(), storeId, sellerId, frozenProdId, frzBinId],
    );

    const tasksRes = await app.inject({
      method: 'GET',
      url: `/api/v1/store/putaway/tasks?storeId=${storeId}`,
      headers: { authorization: `Bearer ${storeMgrToken}` },
    });
    const frzTask = tasksRes.json().data.find((t: { productId: string }) => t.productId === frozenProdId);
    const sugRes = await app.inject({
      method: 'GET',
      url: `/api/v1/store/putaway/tasks/${frzTask.id}/suggestions`,
      headers: { authorization: `Bearer ${storeMgrToken}` },
    });
    expect(sugRes.json().data[0].locationId).toBe(frzBinId);
    expect(sugRes.json().data[0].reason).toBe('same SKU');

    // AC-3.04: Attempt Frozen putaway into Ambient location -> blocked!
    const wrongZone = await app.inject({
      method: 'POST',
      url: `/api/v1/store/putaway/tasks/${frzTask.id}/confirm`,
      headers: { authorization: `Bearer ${storeMgrToken}` },
      payload: { locationId: ambBinId, qty: 8 },
    });
    expect(wrongZone.statusCode).toBe(400);
    expect(wrongZone.payload).toContain('This product needs a Frozen location');

    // Putaway Frozen & Ambient into proper zones so order fulfillment test has bin stock!
    const rightZone = await app.inject({
      method: 'POST',
      url: `/api/v1/store/putaway/tasks/${frzTask.id}/confirm`,
      headers: { authorization: `Bearer ${storeMgrToken}` },
      payload: { locationId: frzBinId, qty: 8 },
    });
    expect(rightZone.statusCode).toBe(200);

    const ambTask = tasksRes.json().data.find((t: { productId: string }) => t.productId === ambientProdId);
    const ambPut = await app.inject({
      method: 'POST',
      url: `/api/v1/store/putaway/tasks/${ambTask.id}/confirm`,
      headers: { authorization: `Bearer ${storeMgrToken}` },
      payload: { locationId: ambBinId, qty: 5 },
    });
    expect(ambPut.statusCode).toBe(200);
  });

  it('AC-3.05 - AC-3.09: FEFO pick enforcement, Frozen-last pick sequence, 2-bag handover, deliver & cancel release', async () => {
    // Seed a rider
    const riderRes = await app.inject({
      method: 'POST',
      url: '/api/v1/store/riders',
      headers: { authorization: `Bearer ${storeMgrToken}` },
      payload: { warehouseId: storeId, fullName: 'Vikram Singh', phone: '9880001111' },
    });
    expect(riderRes.statusCode).toBe(200);

    // Place paid order with ambient + frozen item
    const ordRes = await app.inject({
      method: 'POST',
      url: '/api/v1/store/orders',
      headers: { authorization: `Bearer ${storeMgrToken}` },
      payload: {
        warehouseId: storeId,
        buyerFirstName: 'Priya',
        deliveryArea: 'Indiranagar',
        paymentMode: 'prepaid',
        lines: [
          { productId: ambientProdId, quantity: 1 },
          { productId: frozenProdId, quantity: 1 },
        ],
      },
    });
    expect(ordRes.statusCode).toBe(200);
    const orderId = ordRes.json().data.id;

    // Accept & check pick list order (AC-3.05: Frozen item MUST be LAST!)
    await app.inject({ method: 'POST', url: `/api/v1/store/orders/${orderId}/accept`, headers: { authorization: `Bearer ${storeMgrToken}` } });
    const pickRes = await app.inject({ method: 'GET', url: `/api/v1/store/pick-tasks/${orderId}`, headers: { authorization: `Bearer ${storeMgrToken}` } });
    const pickLines = pickRes.json().data;
    expect(pickLines[0].storageCondition).toBe('ambient');
    expect(pickLines[1].storageCondition).toBe('frozen');
    expect(pickLines[1].batchNumber).toBe('FRZ-DEC-18'); // FEFO earliest expiry reserved!

    // AC-3.06: Scanning later-expiring batch FRZ-DEC-20 must fail!
    const badBatch = await app.inject({
      method: 'POST',
      url: `/api/v1/store/pick-tasks/${orderId}/scan`,
      headers: { authorization: `Bearer ${storeMgrToken}` },
      payload: {
        lineId: pickLines[1].id,
        scannedLocationCode: pickLines[1].locationCode,
        scannedBatchNumber: 'FRZ-DEC-20',
        qtyPicked: 1,
      },
    });
    expect(badBatch.statusCode).toBe(409);
    expect(badBatch.payload).toContain('Pick batch expiring 2026-12-18 first');

    // Scan valid batches
    for (const ln of pickLines) {
      const ok = await app.inject({
        method: 'POST',
        url: `/api/v1/store/pick-tasks/${orderId}/scan`,
        headers: { authorization: `Bearer ${storeMgrToken}` },
        payload: { lineId: ln.id, scannedLocationCode: ln.locationCode, scannedBatchNumber: ln.batchNumber, qtyPicked: 1 },
      });
      expect(ok.statusCode).toBe(200);
    }

    // Pack 2 bags & assign rider (AC-3.07)
    const packRes = await app.inject({
      method: 'POST',
      url: `/api/v1/store/orders/${orderId}/pack`,
      headers: { authorization: `Bearer ${storeMgrToken}` },
      payload: { bagCount: 2 },
    });
    expect(packRes.statusCode).toBe(200);

    const assignRes = await app.inject({
      method: 'POST',
      url: `/api/v1/store/orders/${orderId}/assign-rider`,
      headers: { authorization: `Bearer ${storeMgrToken}` },
      payload: { auto: true },
    });
    expect(assignRes.statusCode).toBe(200);
    expect(assignRes.json().data.riderName).toBe('Vikram Singh');

    // AC-3.08: Scan 1 of 2 bags -> stays ready_for_dispatch; scan 2 -> out_for_delivery
    const scan1 = await app.inject({
      method: 'POST',
      url: `/api/v1/store/orders/${orderId}/pickup-scan`,
      headers: { authorization: `Bearer ${storeMgrToken}` },
      payload: { bagNumber: 1 },
    });
    expect(scan1.json().data.status).toBe('ready_for_dispatch');
    expect(scan1.json().data.message).toBe('1 of 2 bags scanned');

    const scan2 = await app.inject({
      method: 'POST',
      url: `/api/v1/store/orders/${orderId}/pickup-scan`,
      headers: { authorization: `Bearer ${storeMgrToken}` },
      payload: { bagNumber: 2 },
    });
    expect(scan2.json().data.status).toBe('out_for_delivery');

    const delivRes = await app.inject({
      method: 'POST',
      url: `/api/v1/store/orders/${orderId}/deliver`,
      headers: { authorization: `Bearer ${storeMgrToken}` },
      payload: {},
    });
    expect(delivRes.json().data.status).toBe('delivered');

    // AC-3.09: Cancel second order while picking -> releases reserved balance immediately
    const ord2Res = await app.inject({
      method: 'POST',
      url: '/api/v1/store/orders',
      headers: { authorization: `Bearer ${storeMgrToken}` },
      payload: { warehouseId: storeId, buyerFirstName: 'Riya', deliveryArea: 'Indiranagar', lines: [{ productId: ambientProdId, quantity: 2 }] },
    });
    const ord2Id = ord2Res.json().data.id;
    const cancelRes = await app.inject({
      method: 'POST',
      url: `/api/v1/store/orders/${ord2Id}/cancel`,
      headers: { authorization: `Bearer ${storeMgrToken}` },
      payload: { reason: 'Buyer cancelled' },
    });
    expect(cancelRes.statusCode).toBe(200);
    expect(cancelRes.json().data.reservationReleased).toBe(true);

    const balAfter = await pool.query<{ reserved_qty_base: string }>(
      `SELECT reserved_qty_base FROM inventory_balances WHERE warehouse_id = $1 AND product_id = $2`,
      [storeId, ambientProdId],
    );
    expect(Number(balAfter.rows[0]?.reserved_qty_base ?? 0)).toBe(0);
  });
});

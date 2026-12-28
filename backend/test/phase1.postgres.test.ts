import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import { hashPassword } from '../src/modules/auth/password.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('Phase 1 — Master Data Admin, Store Wizard, Categories, Commissions & Geo', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let mdaToken: string;
  let superAdminToken: string;
  let managerId: string;
  let sellerId: string;
  const suffix = String(Date.now()).slice(-6);
  // Unique test coordinates per run so prior test data never overlaps within 1.5km
  const testLat = 11.5 + (Number(suffix) % 1000) * 0.01;
  const testLng = 76.2 + (Number(suffix) % 1000) * 0.01;

  // Store created for AC-1.01, AC-1.02, AC-1.04, AC-1.07
  let mainStoreId: string;
  let chillZoneId: string;
  let bayIds: string[] = [];
  let sampleBinId: string;

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! })!;
    await runMigrations(pool);
    app = await buildApp({
      config: {
        NODE_ENV: 'test',
        DATABASE_URL: DATABASE_URL!,
        FEATURE_3PL_MODULES: false,
        OTP_PROVIDER: 'dev',
      },
      pool,
    });

    const pwHash = await hashPassword('Phase1Pass@2026!');
    const mdaId = randomUUID();
    const superAdminId = randomUUID();
    managerId = randomUUID();
    sellerId = randomUUID();

    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES
         ($1, $4, $7, 'Phase1 MDA', true, true),
         ($2, $5, $7, 'Phase1 SuperAdmin', true, true),
         ($3, $6, $7, 'Phase1 StoreMgr', true, false)`,
      [
        mdaId,
        superAdminId,
        managerId,
        `p1mda-${suffix}@ops.local`,
        `p1sa-${suffix}@ops.local`,
        `p1mgr-${suffix}@ops.local`,
        pwHash,
      ],
    );

    await pool.query(
      `INSERT INTO user_roles (user_id, role)
       VALUES ($1, 'master_data_admin'), ($2, 'super_admin'), ($3, 'store_manager')`,
      [mdaId, superAdminId, managerId],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, onboarding_status, billing_email, billing_address, currency)
       VALUES ($1, $2, 'FreshFarm Sellers Pvt Ltd', 'FreshFarm', 'onboarding', 'submitted', $3, 'Bengaluru, KA', 'INR')`,
      [sellerId, `SLR-${suffix}`, `seller-${suffix}@ops.local`],
    );

    const loginMda = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: `p1mda-${suffix}@ops.local`, password: 'Phase1Pass@2026!' },
    });
    mdaToken = loginMda.json().data.bearerToken;

    const loginSa = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: `p1sa-${suffix}@ops.local`, password: 'Phase1Pass@2026!' },
    });
    superAdminToken = loginSa.json().data.bearerToken;
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('BRL-0.02: allows Super Admin read-only access to Master Data APIs while blocking mutations with 403 FORBIDDEN_ROLE', async () => {
    const readRes = await app.inject({
      method: 'GET',
      url: '/api/v1/master-data/zone-types',
      headers: { authorization: `Bearer ${superAdminToken}` },
    });
    expect(readRes.statusCode).toBe(200);

    const writeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/master-data/stores',
      headers: { authorization: `Bearer ${superAdminToken}` },
      payload: {
        name: 'Blocked SA Store',
        city: 'Bengaluru',
        state: 'Karnataka',
        addressLine1: 'MG Road',
        postalCode: '560001',
      },
    });
    expect(writeRes.statusCode).toBe(403);
    expect(JSON.parse(writeRes.payload).error.code).toBe('FORBIDDEN_ROLE');
  });

  it('AC-1.02 & AC-1.03: blocks Chilled zone without temperature range and refuses Draft activation until setup completes', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/master-data/stores',
      headers: { authorization: `Bearer ${mdaToken}` },
      payload: {
        code: `DS-${suffix}`,
        name: `Indiranagar Store ${suffix}`,
        city: 'Bengaluru',
        state: 'Karnataka',
        addressLine1: '100 Ft Rd, Indiranagar',
        postalCode: '560038',
        lat: testLat,
        lng: testLng,
        managerUserId: managerId,
      },
    });
    expect(createRes.statusCode).toBe(200);
    mainStoreId = JSON.parse(createRes.payload).data.id;
    expect(JSON.parse(createRes.payload).data.status).toBe('draft');

    // AC-1.03: Attempt immediate activation on draft store
    const activateFail = await app.inject({
      method: 'POST',
      url: `/api/v1/master-data/stores/${mainStoreId}/activate`,
      headers: { authorization: `Bearer ${mdaToken}` },
    });
    expect(activateFail.statusCode).toBe(400);
    expect(activateFail.payload).toContain('Serviceable area');

    // AC-1.02: Chilled zone without min/max temp must fail
    const badZone = await app.inject({
      method: 'PATCH',
      url: `/api/v1/master-data/stores/${mainStoreId}/steps/zones`,
      headers: { authorization: `Bearer ${mdaToken}` },
      payload: {
        zones: [{ code: 'CHL', name: 'Dairy Chiller', zoneTypeCode: 'chilled' }],
      },
    });
    expect(badZone.statusCode).toBe(400);
    expect(JSON.parse(badZone.payload).error.details[0].code).toBe('TEMP_REQUIRED');
  });

  it('AC-1.01: generates 4,000 bin codes from 3 zones, 20 bays, 200 units in a single transaction matching {store}-{zone}-{bay}-{unit}{n}-{level}{slot}', async () => {
    // Step 2: service area
    const svcRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/master-data/stores/${mainStoreId}/steps/service-area`,
      headers: { authorization: `Bearer ${mdaToken}` },
      payload: {
        serviceRadiusKm: 1.5,
        servicePincodes: [`560${suffix.slice(0, 3)}`],
        slaMinutes: 12,
      },
    });
    expect(svcRes.statusCode).toBe(200);

    // Step 3: 3 zones (Ambient, Chilled, Frozen)
    const zonesRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/master-data/stores/${mainStoreId}/steps/zones`,
      headers: { authorization: `Bearer ${mdaToken}` },
      payload: {
        zones: [
          { code: 'AMB', name: 'Ambient Dry', zoneTypeCode: 'ambient' },
          { code: 'CHL', name: 'Cold Dairy', zoneTypeCode: 'chilled', tempMinC: 2, tempMaxC: 6 },
          { code: 'FRZ', name: 'Deep Freeze', zoneTypeCode: 'frozen', tempMinC: -22, tempMaxC: -18 },
        ],
      },
    });
    expect(zonesRes.statusCode).toBe(200);
    const storeZones = JSON.parse(zonesRes.payload).data.zones as Array<{ id: string; code: string }>;
    expect(storeZones.length).toBe(3);
    const ambZone = storeZones.find((z) => z.code === 'AMB')!;
    chillZoneId = storeZones.find((z) => z.code === 'CHL')!.id;
    const frzZone = storeZones.find((z) => z.code === 'FRZ')!;

    // Step 4: 20 bays distributed across 3 zones (10 + 5 + 5 = 20 bays)
    const b1 = await app.inject({
      method: 'PATCH',
      url: `/api/v1/master-data/stores/${mainStoreId}/steps/bays`,
      headers: { authorization: `Bearer ${mdaToken}` },
      payload: {
        zoneId: ambZone.id,
        bulkRange: { prefix: 'B', startNumber: 1, endNumber: 10, startPickSequence: 1 },
      },
    });
    expect(b1.statusCode).toBe(200);

    const b2 = await app.inject({
      method: 'PATCH',
      url: `/api/v1/master-data/stores/${mainStoreId}/steps/bays`,
      headers: { authorization: `Bearer ${mdaToken}` },
      payload: {
        zoneId: chillZoneId,
        bulkRange: { prefix: 'B', startNumber: 11, endNumber: 15, startPickSequence: 11 },
      },
    });
    expect(b2.statusCode).toBe(200);

    const b3 = await app.inject({
      method: 'PATCH',
      url: `/api/v1/master-data/stores/${mainStoreId}/steps/bays`,
      headers: { authorization: `Bearer ${mdaToken}` },
      payload: {
        zoneId: frzZone.id,
        bulkRange: { prefix: 'B', startNumber: 16, endNumber: 20, startPickSequence: 16 },
      },
    });
    expect(b3.statusCode).toBe(200);

    const bays = JSON.parse(b3.payload).data.bays as Array<{ id: string; code: string }>;
    expect(bays.length).toBe(20);
    bayIds = bays.map((b) => b.id);

    // Step 5/6: 20 bays x 10 racks/bay = 200 storage units; 4 levels x 5 slots = 20 bins/unit -> 4,000 bins!
    const specs = bayIds.map((bayId) => ({
      bayId,
      storageUnitTypeCode: 'rack',
      quantity: 10,
      levels: 4,
      slotsPerLevel: 5,
    }));

    const dryRunRes = await app.inject({
      method: 'POST',
      url: `/api/v1/master-data/stores/${mainStoreId}/locations/generate`,
      headers: { authorization: `Bearer ${mdaToken}` },
      payload: { dryRun: true, specs },
    });
    expect(dryRunRes.statusCode).toBe(200);
    const preview = JSON.parse(dryRunRes.payload).data;
    expect(preview.totalUnits).toBe(200);
    expect(preview.totalBins).toBe(4000);
    expect(preview.sampleCodes[0]).toBe(`DS-${suffix}-AMB-B01-R01-A01`);

    const commitRes = await app.inject({
      method: 'POST',
      url: `/api/v1/master-data/stores/${mainStoreId}/locations/generate`,
      headers: { authorization: `Bearer ${mdaToken}` },
      payload: { dryRun: false, specs },
    });
    expect(commitRes.statusCode).toBe(200);
    const generated = JSON.parse(commitRes.payload).data;
    expect(generated.totalBins).toBe(4000);

    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/v1/master-data/stores/${mainStoreId}`,
      headers: { authorization: `Bearer ${mdaToken}` },
    });
    const detail = JSON.parse(detailRes.payload).data;
    expect(detail.locationCount).toBe(4000);
    sampleBinId = detail.locationSample[0].id;
  });

  it('AC-1.04 & FR-1.24: maps categories to zones + preferred bays, activates store, clones store, and guards category delete', async () => {
    const chillBays = bayIds.slice(10, 12);
    const mapRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/master-data/stores/${mainStoreId}/steps/category-map`,
      headers: { authorization: `Bearer ${mdaToken}` },
      payload: {
        mappings: [
          {
            categoryId: '00000000-0000-4000-8000-000000001001',
            zoneId: chillZoneId,
            preferredBayIds: chillBays,
          },
        ],
      },
    });
    expect(mapRes.statusCode).toBe(200);
    const mappings = JSON.parse(mapRes.payload).data.categoryMappings;
    expect(mappings[0].zoneId).toBe(chillZoneId);
    expect(mappings[0].preferredBayIds).toEqual(chillBays);

    // Activate store now that all checks pass
    const actRes = await app.inject({
      method: 'POST',
      url: `/api/v1/master-data/stores/${mainStoreId}/activate`,
      headers: { authorization: `Bearer ${mdaToken}` },
    });
    expect(actRes.statusCode).toBe(200);
    expect(JSON.parse(actRes.payload).data.status).toBe('active');

    // Bulk location labels (FR-1.12)
    const labelRes = await app.inject({
      method: 'POST',
      url: `/api/v1/master-data/stores/${mainStoreId}/labels/locations`,
      headers: { authorization: `Bearer ${mdaToken}` },
      payload: { limit: 25 },
    });
    expect(labelRes.statusCode).toBe(200);
    expect(JSON.parse(labelRes.payload).data.labelCount).toBe(25);

    // Clone store (FR-1.11)
    const cloneRes = await app.inject({
      method: 'POST',
      url: `/api/v1/master-data/stores/${mainStoreId}/clone`,
      headers: { authorization: `Bearer ${mdaToken}` },
      payload: { code: `DSC-${suffix}`, name: `Cloned Store ${suffix}` },
    });
    expect(cloneRes.statusCode).toBe(200);
    const cloned = JSON.parse(cloneRes.payload).data;
    expect(cloned.status).toBe('draft');
    expect(cloned.zones.length).toBe(3);
    expect(cloned.bays.length).toBe(20);
    expect(cloned.locationCount).toBe(0);

    // FR-1.20 / FR-1.24 Category inheritance & delete guard
    const effRes = await app.inject({
      method: 'GET',
      url: '/api/v1/master-data/categories/00000000-0000-4000-8000-000000001003/effective',
      headers: { authorization: `Bearer ${mdaToken}` },
    });
    expect(effRes.statusCode).toBe(200);
    const eff = JSON.parse(effRes.payload).data;
    expect(eff.defaultZoneType).toBe('chilled'); // inherited from L1 Dairy & Breakfast
    expect(eff.nearExpiryDays).toBe(1); // overridden on L3 Fresh Milk

    const tempCatRes = await app.inject({
      method: 'POST',
      url: '/api/v1/master-data/categories',
      headers: { authorization: `Bearer ${mdaToken}` },
      payload: { name: `Temp Beverages ${suffix}`, defaultZoneType: 'ambient', gstRate: 12 },
    });
    expect(tempCatRes.statusCode).toBe(200);
    const tempCat = JSON.parse(tempCatRes.payload).data;

    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, category, base_uom, status)
       VALUES ($1, $2, $3, 'Test Mango Drink', $4, 'unit', 'active')`,
      [randomUUID(), sellerId, `SKU-${suffix}`, tempCat.slug],
    );
    const delFail = await app.inject({
      method: 'DELETE',
      url: `/api/v1/master-data/categories/${tempCat.id}`,
      headers: { authorization: `Bearer ${mdaToken}` },
    });
    expect(delFail.statusCode).toBe(409);
  });

  it('AC-1.05: rejects expired seller invite links cleanly', async () => {
    const inviteRes = await app.inject({
      method: 'POST',
      url: '/api/v1/master-data/seller-invites',
      headers: { authorization: `Bearer ${mdaToken}` },
      payload: { companyName: 'Expired Foods', email: `exp-${suffix}@seller.local`, expiryDays: 7 },
    });
    expect(inviteRes.statusCode).toBe(200);
    const invite = JSON.parse(inviteRes.payload).data;

    // Force expire in DB
    await pool.query(
      `UPDATE seller_invites SET expires_at = NOW() - INTERVAL '2 days' WHERE id = $1`,
      [invite.id],
    );

    const valRes = await app.inject({
      method: 'GET',
      url: `/api/v1/seller-invites/validate?token=${invite.token}`,
    });
    expect(valRes.statusCode).toBe(410);
    expect(JSON.parse(valRes.payload).error.details[0].code).toBe('INVITE_EXPIRED');
  });

  it('AC-1.06: resolves versioned seller commission rate vs platform default based on order timestamp', async () => {
    // V1 active from 2026-01-01 to 2026-06-30 @ 10% on L1 Dairy
    const v1Res = await app.inject({
      method: 'POST',
      url: `/api/v1/master-data/sellers/${sellerId}/contracts`,
      headers: { authorization: `Bearer ${mdaToken}` },
      payload: {
        effectiveDate: '2026-01-01',
        expiryDate: '2026-06-30',
        payoutCycle: 'weekly',
        paymentTermsDays: 2,
        rates: [{ categoryId: '00000000-0000-4000-8000-000000001001', commissionPct: 10 }],
        activateImmediately: true,
      },
    });
    expect(v1Res.statusCode).toBe(200);

    // V2 effective from 2026-07-01 @ 14.5% on L3 Fresh Milk, digitally accepted
    const v2Res = await app.inject({
      method: 'POST',
      url: `/api/v1/master-data/sellers/${sellerId}/contracts`,
      headers: { authorization: `Bearer ${mdaToken}` },
      payload: {
        effectiveDate: '2026-07-01',
        payoutCycle: 'weekly',
        paymentTermsDays: 2,
        rates: [{ categoryId: '00000000-0000-4000-8000-000000001003', commissionPct: 14.5 }],
        activateImmediately: false,
      },
    });
    expect(v2Res.statusCode).toBe(200);
    const v2Id = JSON.parse(v2Res.payload).data.id;

    const acceptRes = await app.inject({
      method: 'POST',
      url: `/api/v1/master-data/sellers/${sellerId}/contracts/${v2Id}/accept`,
      headers: { authorization: `Bearer ${mdaToken}` },
      payload: { acceptedBy: 'FreshFarm Director' },
    });
    expect(acceptRes.statusCode).toBe(200);
    expect(JSON.parse(acceptRes.payload).data.status).toBe('active');

    // Before V2 (May 2026): should resolve V1 (10% via L1 inheritance)
    const mayRate = await app.inject({
      method: 'GET',
      url: `/api/v1/master-data/commission/resolve?sellerId=${sellerId}&categoryId=00000000-0000-4000-8000-000000001003&at=2026-05-15`,
      headers: { authorization: `Bearer ${mdaToken}` },
    });
    expect(JSON.parse(mayRate.payload).data.commissionPct).toBe(10);
    expect(JSON.parse(mayRate.payload).data.contractVersion).toBe(1);

    // After V2 (Aug 2026): should resolve V2 (14.5% leaf override)
    const augRate = await app.inject({
      method: 'GET',
      url: `/api/v1/master-data/commission/resolve?sellerId=${sellerId}&categoryId=00000000-0000-4000-8000-000000001003&at=2026-08-01`,
      headers: { authorization: `Bearer ${mdaToken}` },
    });
    expect(JSON.parse(augRate.payload).data.commissionPct).toBe(14.5);
    expect(JSON.parse(augRate.payload).data.contractVersion).toBe(2);
  });

  it('AC-1.07 & Geo BRL-1.02 & Seller Review: blocks location deletion with active stock and resolves nearest store', async () => {
    // Approve seller & create store allocation for inventory balance FK
    const revRes = await app.inject({
      method: 'POST',
      url: `/api/v1/master-data/sellers/${sellerId}/review`,
      headers: { authorization: `Bearer ${mdaToken}` },
      payload: { decision: 'approve', approvedStoreIds: [mainStoreId] },
    });
    expect(revRes.statusCode).toBe(200);

    const invProductId = randomUUID();
    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status)
       VALUES ($1, $2, $3, 'Milk 500ml', 'unit', 'active')`,
      [invProductId, sellerId, `MLK-${suffix}`],
    );
    await pool.query(
      `INSERT INTO inventory_balances (id, warehouse_id, client_id, product_id, location_id, base_uom, stock_state, on_hand_qty_base, reserved_qty_base)
       VALUES ($1, $2, $3, $4, $5, 'unit', 'available', 20, 0)`,
      [randomUUID(), mainStoreId, sellerId, invProductId, sampleBinId],
    );

    const delOccupied = await app.inject({
      method: 'DELETE',
      url: `/api/v1/master-data/stores/${mainStoreId}/locations/${sampleBinId}`,
      headers: { authorization: `Bearer ${mdaToken}` },
    });
    expect(delOccupied.statusCode).toBe(409);
    expect(delOccupied.payload).toContain('active stock');

    // Geo serviceability check near store test coordinates
    const geoRes = await app.inject({
      method: 'GET',
      url: `/api/v1/geo/check?lat=${(testLat + 0.0005).toFixed(6)}&lng=${(testLng + 0.0005).toFixed(6)}`,
    });
    expect(geoRes.statusCode).toBe(200);
    const geo = JSON.parse(geoRes.payload).data;
    expect(geo.serviceable).toBe(true);
    expect(geo.store.storeId).toBe(mainStoreId);

    // Waitlist capture for out-of-coverage pincode
    const waitRes = await app.inject({
      method: 'POST',
      url: '/api/v1/waitlist',
      payload: { phone: '9876543210', pincode: '600001', city: 'Chennai' },
    });
    expect(waitRes.statusCode).toBe(200);
    expect(JSON.parse(waitRes.payload).data.joined).toBe(true);
  });
});

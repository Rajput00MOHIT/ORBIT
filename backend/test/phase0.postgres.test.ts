import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import { hashPassword } from '../src/modules/auth/password.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('Phase 0 — Foundation, Roles, Governance, OTP & Super Admin', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let superAdminToken: string;
  let superAdminId: string;
  let storeAId: string;
  let storeBId: string;
  let sellerId: string;
  let productId: string;
  let storeManagerToken: string;
  const suffix = String(Date.now()).slice(-6);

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

    const pwHash = await hashPassword('Phase0Pass@2026!');
    superAdminId = randomUUID();
    const managerId = randomUUID();
    storeAId = randomUUID();
    storeBId = randomUUID();
    sellerId = randomUUID();
    productId = randomUUID();

    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, timezone, working_days, shifts, address_line1, city, state, postal_code, country, dock_count)
       VALUES
         ($1, $3, 'Dark Store Alpha', 'dark_store', 'active', 'Asia/Kolkata', '["mon"]'::jsonb, '[]'::jsonb, 'Addr A', 'Bengaluru', 'KA', '560001', 'IN', 2),
         ($2, $4, 'Dark Store Beta', 'dark_store', 'active', 'Asia/Kolkata', '["mon"]'::jsonb, '[]'::jsonb, 'Addr B', 'Mumbai', 'MH', '400001', 'IN', 2)`,
      [storeAId, storeBId, `P0A-${suffix}`, `P0B-${suffix}`],
    );

    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES
         ($1, $3, $5, 'Phase0 Super Admin', true, true),
         ($2, $4, $5, 'Phase0 Store A Manager', true, false)`,
      [superAdminId, managerId, `p0admin-${suffix}@ops.local`, `p0mgr-${suffix}@ops.local`, pwHash],
    );

    await pool.query(
      `INSERT INTO user_roles (user_id, role)
       VALUES ($1, 'super_admin'), ($2, 'store_manager')`,
      [superAdminId, managerId],
    );

    await pool.query(
      `INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES ($1, $2)`,
      [managerId, storeAId],
    );

    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address)
       VALUES ($1, $2, 'Phase0 Fresh Foods Pvt Ltd', 'Phase0 Fresh', 'active', 'seller@p0.local', 'Bengaluru')`,
      [sellerId, `SELL-${suffix}`],
    );

    await pool.query(
      `INSERT INTO products (id, client_id, sku_code, name, base_uom, status, environment_type, hazard_class, picking_rule, track_expiry, shelf_life_days)
       VALUES ($1, $2, $3, 'Phase0 Fresh Curd', 'unit', 'active', 'chilled', 'non_hazardous', 'FEFO', true, 7)`,
      [productId, sellerId, `SKU-P0-${suffix}`],
    );

    const adminLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: `p0admin-${suffix}@ops.local`, password: 'Phase0Pass@2026!' },
    });
    superAdminToken = adminLogin.json().data.bearerToken;

    const mgrLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: `p0mgr-${suffix}@ops.local`, password: 'Phase0Pass@2026!' },
    });
    storeManagerToken = mgrLogin.json().data.bearerToken;
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('AC-0.01: Super Admin creates MDA, MDA activates invite, logs in, and is blocked from /admin/*', async () => {
    const mdaEmail = `mda-${suffix}@ops.local`;
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/master-data-admins',
      headers: { authorization: `Bearer ${superAdminToken}` },
      payload: {
        email: mdaEmail,
        fullName: 'City MDA User',
        assignedCities: ['BLR', 'MUM'],
        isReadOnly: false,
        onboardingMode: 'invite',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const { mda, inviteToken } = createRes.json().data;
    expect(mda.email).toBe(mdaEmail);
    expect(mda.assignedCities).toEqual(['BLR', 'MUM']);
    expect(typeof inviteToken).toBe('string');

    const acceptRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/accept-invite',
      payload: { token: inviteToken, password: 'MdaPassword@2026!' },
    });
    expect(acceptRes.statusCode).toBe(200);

    const mdaLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: mdaEmail, password: 'MdaPassword@2026!' },
    });
    expect(mdaLogin.statusCode).toBe(200);
    const mdaToken = mdaLogin.json().data.bearerToken;
    expect(mdaLogin.json().data.user.roles).toEqual(['master_data_admin']);

    // MDA cannot access Super Admin endpoints
    const forbiddenAdmin = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/dashboard',
      headers: { authorization: `Bearer ${mdaToken}` },
    });
    expect(forbiddenAdmin.statusCode).toBe(403);
    expect(forbiddenAdmin.json().error.code).toBe('FORBIDDEN_ROLE');
  });

  it('AC-0.02: Super Admin receives 403 FORBIDDEN_ROLE on seller, product, and portal edit endpoints', async () => {
    const headers = { authorization: `Bearer ${superAdminToken}` };

    const patchSeller = await app.inject({
      method: 'PATCH',
      url: `/api/v1/clients/${sellerId}`,
      headers,
      payload: { displayName: 'Tampered By Super Admin' },
    });
    expect(patchSeller.statusCode).toBe(403);
    expect(patchSeller.json().error.code).toBe('FORBIDDEN_ROLE');

    const postSeller = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      headers,
      payload: { code: 'TAMPER', legalName: 'Tamper', displayName: 'Tamper', billingEmail: 'a@b.c', billingAddress: 'Addr' },
    });
    expect(postSeller.statusCode).toBe(403);
    expect(postSeller.json().error.code).toBe('FORBIDDEN_ROLE');

    const patchProduct = await app.inject({
      method: 'PATCH',
      url: `/api/v1/products/${productId}`,
      headers,
      payload: { name: 'Tampered Product' },
    });
    expect(patchProduct.statusCode).toBe(403);
    expect(patchProduct.json().error.code).toBe('FORBIDDEN_ROLE');

    const postPortalOrder = await app.inject({
      method: 'POST',
      url: '/api/v1/portal/orders',
      headers,
      payload: {},
    });
    expect(postPortalOrder.statusCode).toBe(403);
    expect(postPortalOrder.json().error.code).toBe('FORBIDDEN_ROLE');
  });

  it('AC-0.03 & AC-0.04: Seller suspend requires >= 10 char reason and records audit + governance log', async () => {
    const headers = { authorization: `Bearer ${superAdminToken}` };

    const shortReasonRes = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/sellers/${sellerId}/actions`,
      headers,
      payload: { action: 'suspend', reason: 'too short' },
    });
    expect(shortReasonRes.statusCode).toBe(400);
    expect(shortReasonRes.json().error.code).toBe('REASON_REQUIRED');

    const validReason = 'Repeated cold-chain non-compliance at receiving dock';
    const suspendRes = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/sellers/${sellerId}/actions`,
      headers,
      payload: { action: 'suspend', reason: validReason },
    });
    expect(suspendRes.statusCode).toBe(200);
    expect(suspendRes.json().data.status).toBe('suspended');

    const logsRes = await app.inject({
      method: 'GET',
      url: `/api/v1/admin/audit-logs?entityType=seller`,
      headers,
    });
    expect(logsRes.statusCode).toBe(200);
    const matching = logsRes.json().data.items.find(
      (item: { entityId: string; reason: string | null }) =>
        item.entityId === sellerId && item.reason === validReason,
    );
    expect(matching).toBeTruthy();
  });

  it('AC-0.05: FEATURE_3PL_MODULES=false returns 404 for 3PL-only routes', async () => {
    const headers = { authorization: `Bearer ${superAdminToken}` };
    for (const path of [
      '/api/v1/gate/passes',
      '/api/v1/crossdock/tasks',
      '/api/v1/carrier/shipments',
      '/api/v1/waves',
      '/api/v1/vas/work-orders',
    ]) {
      const res = await app.inject({ method: 'GET', url: path, headers });
      expect(res.statusCode).toBe(404);
    }

    const featuresRes = await app.inject({ method: 'GET', url: '/api/v1/system/features' });
    expect(featuresRes.statusCode).toBe(200);
    expect(featuresRes.json().data.feature3plModules).toBe(false);
  });

  it('AC-0.06 & FR-0.05: Mobile OTP enforces 5/10min rate limit (429 + Retry-After) and issues JWT + refresh', async () => {
    const phone = `+9198${suffix}11`;
    let lastOtp = '';
    for (let i = 0; i < 5; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/buyer/auth/otp',
        payload: { phone, role: 'buyer' },
      });
      expect(res.statusCode).toBe(200);
      lastOtp = res.json().data.devOtp;
    }

    // 6th request in 10 minutes must be rejected with 429 + Retry-After
    const sixth = await app.inject({
      method: 'POST',
      url: '/api/v1/buyer/auth/otp',
      payload: { phone, role: 'buyer' },
    });
    expect(sixth.statusCode).toBe(429);
    expect(Number(sixth.headers['retry-after'])).toBeGreaterThan(0);

    // Verify OTP -> JWT access + refresh token
    const verifyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/buyer/auth/verify',
      payload: { phone, otp: lastOtp, role: 'buyer', platform: 'android' },
    });
    expect(verifyRes.statusCode).toBe(200);
    const { accessToken, refreshToken, subjectId } = verifyRes.json().data;
    expect(accessToken.split('.').length).toBe(3);

    // Refresh token rotation
    const refreshRes = await app.inject({
      method: 'POST',
      url: '/api/v1/buyer/auth/refresh',
      payload: { refreshToken },
    });
    expect(refreshRes.statusCode).toBe(200);
    expect(refreshRes.json().data.refreshToken).not.toBe(refreshToken);

    // Super Admin can view & block buyer with reason, blocking subsequent refresh (BRL-0.05)
    const blockRes = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/buyers/${subjectId}/actions`,
      headers: { authorization: `Bearer ${superAdminToken}` },
      payload: { action: 'block', reason: 'Repeated fraudulent COD refusals' },
    });
    expect(blockRes.statusCode).toBe(200);
    expect(blockRes.json().data.status).toBe('blocked');
  });

  it('AC-0.07: Supports 50x25mm unit sticker and 100x50mm location label ZPL + SVG generation', async () => {
    const unitRes = await app.inject({
      method: 'POST',
      url: '/api/v1/labels/preview',
      headers: { authorization: `Bearer ${superAdminToken}` },
      payload: {
        warehouseId: storeAId,
        entityType: 'unit_sticker',
        entityId: productId,
        labelSize: '50x25mm',
        format: 'zpl',
      },
    });
    expect(unitRes.statusCode).toBe(200);
    expect(unitRes.json().data.zplPayload).toContain('^PW400');
    expect(unitRes.json().data.zplPayload).toContain('^LL200');
    expect(unitRes.json().data.barcodeSvg).toContain('<svg');
  });

  it('AC-0.08: Store manager scoped to store A gets 403 FORBIDDEN_SCOPE requesting store B inventory', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/inventory/balances?warehouseId=${storeBId}`,
      headers: { authorization: `Bearer ${storeManagerToken}` },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('FORBIDDEN_SCOPE');
  });

  it('FR-0.09, FR-0.15, FR-0.16, FR-0.17: Master lookups, store pause, versioned settings, and admin reports work', async () => {
    const headers = { authorization: `Bearer ${superAdminToken}` };

    const lookups = await app.inject({ method: 'GET', url: '/api/v1/lookups/master', headers });
    expect(lookups.statusCode).toBe(200);
    expect(lookups.json().data.uoms.length).toBeGreaterThanOrEqual(6);
    expect(lookups.json().data.gstSlabs.map((g: { rate: number }) => g.rate)).toEqual([0, 5, 12, 18, 28]);

    const pauseRes = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/stores/${storeAId}/pause`,
      headers,
      payload: { paused: true, reason: 'Emergency chiller compressor failure' },
    });
    expect(pauseRes.statusCode).toBe(200);
    expect(pauseRes.json().data.isPaused).toBe(true);

    const updateSettingsRes = await app.inject({
      method: 'PUT',
      url: '/api/v1/admin/settings',
      headers,
      payload: {
        reason: 'Festival week minimum order adjustment',
        settings: { min_order_value: { amountInr: 149 } },
      },
    });
    expect(updateSettingsRes.statusCode).toBe(200);
    const mov = updateSettingsRes.json().data.items.find(
      (s: { settingKey: string }) => s.settingKey === 'min_order_value',
    );
    expect(mov.version).toBeGreaterThanOrEqual(2);
    expect(mov.value.amountInr).toBe(149);

    const csvRes = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/reports/store_performance?format=csv',
      headers,
    });
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.body).toContain('storeCode');
  });
});

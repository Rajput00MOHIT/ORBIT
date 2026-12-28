import { createHmac, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('Phase 4 — Buyer Commerce, Payments & Rider Delivery', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let storeId: string;
  let sellerId: string;
  let categoryId: string;
  let productId: string;
  let locationId: string;
  let riderId: string;
  let buyerToken: string;
  let buyer2Token: string;
  let riderToken: string;
  let addressId: string;
  let address2Id: string;
  const suffix = String(Date.now()).slice(-6);
  const storeLat = 15.0 + Math.round(Math.random() * 300) / 100;
  const storeLng = 75.0 + Math.round(Math.random() * 300) / 100;
  const storePincode = `6${suffix.slice(0, 5)}`;
  const webhookSecret = 'rzp_test_webhook_secret';
  const buyerPhone = `+919811${suffix}`;
  const buyer2Phone = `+919822${suffix}`;
  const riderPhone = `+919833${suffix}`;

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! })!;
    await runMigrations(pool);
    app = await buildApp({
      config: {
        NODE_ENV: 'test',
        DATABASE_URL: DATABASE_URL!,
        FEATURE_3PL_MODULES: false,
        OTP_PROVIDER: 'dev',
        JWT_SECRET: 'phase4-test-jwt-secret',
        PAYMENT_WEBHOOK_SECRET: webhookSecret,
      },
      pool,
    });

    storeId = randomUUID();
    sellerId = randomUUID();
    categoryId = randomUUID();
    productId = randomUUID();
    locationId = randomUUID();
    riderId = randomUUID();
    const zoneId = randomUUID();

    // Ensure previous Phase4 test stores do not intercept geo resolution
    await pool.query(`UPDATE warehouses SET status = 'inactive' WHERE name = 'Phase4 Dark Store'`);

    // Seed active dark store at isolated coordinates (13.0827, 80.2707) with 5km radius
    await pool.query(
      `INSERT INTO warehouses (
         id, code, name, warehouse_type, status, timezone, working_days, shifts,
         address_line1, city, state, postal_code, country, dock_count,
         lat, lng, service_radius_km, service_pincodes, sla_minutes
       ) VALUES ($1,$2,'Phase4 Dark Store','dark_store','active','Asia/Kolkata','["mon"]'::jsonb,'[]'::jsonb,
         'Anna Salai','Chennai','TN',$5::text,'IN',2,$3,$4,5.0,ARRAY[$5::text],12)`,
      [storeId, `P4S${suffix}`, storeLat, storeLng, storePincode],
    );
    await pool.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status, zone_type_code)
       VALUES ($1,$2,'AMB','Ambient','ambient','non_hazardous','shared','active','ambient')`,
      [zoneId, storeId],
    );
    await pool.query(
      `INSERT INTO locations (
         id, warehouse_id, zone_id, parent_location_id, location_code, barcode_value, qr_payload,
         level_type, location_type, is_leaf_storable, capacity_enforcement, status, pick_sequence
       ) VALUES ($1,$2,$3,NULL,$4,$4,'{}','bin','picking',true,'none','active',1)`,
      [locationId, storeId, zoneId, `P4S${suffix}-AMB-B01-R1-A1`],
    );

    // Seed active seller + allocation + category + live product + listing + 2 units of stock
    await pool.query(
      `INSERT INTO clients (id, code, legal_name, display_name, status, onboarding_status, billing_email, billing_address, currency, is_trusted)
       VALUES ($1,$2,'Phase4 Seller Pvt Ltd','Phase4 Seller','active','approved',$3,'BLR','INR',true)`,
      [sellerId, `P4SL${suffix}`, `p4slr-${suffix}@ops.local`],
    );
    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, ownership_rule, is_active)
       VALUES ($1,$2,$3,'shared_allowed',true)`,
      [randomUUID(), sellerId, storeId],
    );
    await pool.query(
      `INSERT INTO categories (id, name, slug, level, default_zone_type, status)
       VALUES ($1,$2,$3,1,'ambient','active')`,
      [categoryId, `Snacks-${suffix}`, `snacks-${suffix}`],
    );
    await pool.query(
      `INSERT INTO products (
         id, client_id, sku_code, name, base_uom, category_id,
         mrp, selling_price, approval_status, storage_condition, status
       ) VALUES ($1,$2,$3,'Curd Cup 200g','unit',$4,100,80,'live','ambient','active')`,
      [productId, sellerId, `SKU-${suffix}`, categoryId],
    );
    await pool.query(
      `INSERT INTO store_product_listings (id, warehouse_id, client_id, product_id, is_listed, store_selling_price, mrp_snapshot)
       VALUES ($1,$2,$3,$4,true,80,100)`,
      [randomUUID(), storeId, sellerId, productId],
    );
    await pool.query(
      `INSERT INTO inventory_balances (
         id, warehouse_id, client_id, product_id, location_id, base_uom,
         stock_state, on_hand_qty_base, reserved_qty_base, batch_number, expiry_date
       ) VALUES ($1,$2,$3,$4,$5,'unit','available',2,0,'B-P4-1',(CURRENT_DATE + INTERVAL '30 days')::date)`,
      [randomUUID(), storeId, sellerId, productId, locationId],
    );
    await pool.query(
      `INSERT INTO riders (id, warehouse_id, full_name, phone, shift_status, is_active)
       VALUES ($1,$2,'Ravi Kumar',$3,'off_shift',true)`,
      [riderId, storeId, riderPhone],
    );
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('AC-4.01 & AC-4.02: resolves serviceable store or records waitlist outside area', async () => {
    const inside = await app.inject({
      method: 'GET',
      url: `/api/v1/buyer/serviceability?lat=${storeLat + 0.0005}&lng=${storeLng + 0.0005}`,
    });
    expect(inside.statusCode).toBe(200);
    expect(inside.json().data.serviceable).toBe(true);
    expect(inside.json().data.store.storeId).toBe(storeId);

    const outside = await app.inject({
      method: 'GET',
      url: '/api/v1/buyer/serviceability?lat=28.6139&lng=77.2090',
    });
    expect(outside.statusCode).toBe(200);
    expect(outside.json().data.serviceable).toBe(false);

    const wait = await app.inject({
      method: 'POST',
      url: '/api/v1/buyer/waitlist',
      payload: { phone: buyerPhone, pincode: '110001', city: 'New Delhi' },
    });
    expect(wait.statusCode).toBe(200);
  });

  it('authenticates buyers & rider via OTP -> JWT and creates addresses', async () => {
    const req1 = await app.inject({ method: 'POST', url: '/api/v1/buyer/auth/otp', payload: { phone: buyerPhone } });
    expect(req1.statusCode).toBe(200);
    const otp1 = req1.json().data.devOtp;
    const ver1 = await app.inject({
      method: 'POST',
      url: '/api/v1/buyer/auth/verify',
      payload: { phone: buyerPhone, otp: otp1, platform: 'android' },
    });
    expect(ver1.statusCode).toBe(200);
    buyerToken = ver1.json().data.accessToken;

    const req2 = await app.inject({ method: 'POST', url: '/api/v1/buyer/auth/otp', payload: { phone: buyer2Phone } });
    const ver2 = await app.inject({
      method: 'POST',
      url: '/api/v1/buyer/auth/verify',
      payload: { phone: buyer2Phone, otp: req2.json().data.devOtp, platform: 'android' },
    });
    buyer2Token = ver2.json().data.accessToken;

    const reqR = await app.inject({ method: 'POST', url: '/api/v1/rider/auth/otp', payload: { phone: riderPhone } });
    expect(reqR.statusCode).toBe(200);
    const verR = await app.inject({
      method: 'POST',
      url: '/api/v1/rider/auth/verify',
      payload: { phone: riderPhone, otp: reqR.json().data.devOtp, platform: 'android' },
    });
    expect(verR.statusCode).toBe(200);
    riderToken = verR.json().data.accessToken;

    const a1 = await app.inject({
      method: 'POST',
      url: '/api/v1/buyer/addresses',
      headers: { authorization: `Bearer ${buyerToken}` },
      payload: {
        label: 'Home',
        flatFloor: 'Flat 301',
        addressLine: 'Anna Salai, Chennai',
        pincode: storePincode,
        city: 'Chennai',
        lat: storeLat + 0.0005,
        lng: storeLng + 0.0005,
        receiverName: 'Aarav Sharma',
        receiverPhone: buyerPhone,
        isDefault: true,
      },
    });
    expect(a1.statusCode).toBe(200);
    addressId = a1.json().data.id;

    const a2 = await app.inject({
      method: 'POST',
      url: '/api/v1/buyer/addresses',
      headers: { authorization: `Bearer ${buyer2Token}` },
      payload: {
        label: 'Home',
        flatFloor: 'Flat 102',
        addressLine: 'T Nagar, Chennai',
        pincode: storePincode,
        city: 'Chennai',
        lat: storeLat + 0.001,
        lng: storeLng + 0.001,
        receiverName: 'Neha Verma',
        receiverPhone: buyer2Phone,
        isDefault: true,
      },
    });
    address2Id = a2.json().data.id;
  });

  it('browses catalogue, prevents overselling, and handles idempotent prepaid + webhook + rider OTP delivery + auto-refund', async () => {
    // Search with synonym ("dahi" -> "Curd Cup 200g")
    const srch = await app.inject({
      method: 'GET',
      url: `/api/v1/buyer/search?warehouseId=${storeId}&q=dahi`,
    });
    if (srch.statusCode !== 200) throw new Error(`Search failed: ${srch.body}`);
    expect(srch.statusCode).toBe(200);
    expect(srch.json().data.some((p: { id: string }) => p.id === productId)).toBe(true);

    // Buyer 1 puts qty=2 into cart (total Rs.160 >= MOV 99) -> prepaid checkout
    const put1 = await app.inject({
      method: 'PUT',
      url: '/api/v1/buyer/cart',
      headers: { authorization: `Bearer ${buyerToken}` },
      payload: { warehouseId: storeId, items: [{ productId, qty: 2 }] },
    });
    expect(put1.statusCode).toBe(200);
    expect(put1.json().data.items[0].qty).toBe(2);

    const idemKey = `idem-${randomUUID()}`;
    const chk1 = await app.inject({
      method: 'POST',
      url: '/api/v1/buyer/checkout',
      headers: { authorization: `Bearer ${buyerToken}`, 'idempotency-key': idemKey },
      payload: { addressId, paymentMode: 'prepaid', tipInr: 10 },
    });
    expect(chk1.statusCode).toBe(200);
    const { orderId, gatewayOrderId } = chk1.json().data;
    expect(chk1.json().data.status).toBe('pending_payment');

    // AC-4.05: Double-tap with same idempotency key returns same orderId
    const chkReplay = await app.inject({
      method: 'POST',
      url: '/api/v1/buyer/checkout',
      headers: { authorization: `Bearer ${buyerToken}`, 'idempotency-key': idemKey },
      payload: { addressId, paymentMode: 'prepaid', tipInr: 10 },
    });
    expect(chkReplay.statusCode).toBe(200);
    expect(chkReplay.json().data.orderId).toBe(orderId);
    expect(chkReplay.json().data.idempotentReplay).toBe(true);

    // AC-4.04: Signed Razorpay webhook captures payment and reserves stock
    const whPayload = {
      event: 'payment.captured',
      event_id: `evt_${randomUUID()}`,
      payload: { payment: { entity: { id: `pay_${randomUUID().slice(0, 8)}`, order_id: gatewayOrderId } } },
    };
    const sig = createHmac('sha256', webhookSecret).update(JSON.stringify(whPayload)).digest('hex');
    const whRes = await app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/payments/razorpay',
      headers: { 'x-razorpay-signature': sig },
      payload: whPayload,
    });
    expect(whRes.statusCode).toBe(200);
    expect(whRes.json().data.status).toBe('placed');

    // AC-4.03: Buyer 2 tries to put qty=1 in cart now that stock is reserved -> 0 available
    const put2 = await app.inject({
      method: 'PUT',
      url: '/api/v1/buyer/cart',
      headers: { authorization: `Bearer ${buyer2Token}` },
      payload: { warehouseId: storeId, items: [{ productId, qty: 1 }] },
    });
    expect(put2.statusCode).toBe(200);
    expect(put2.json().data.items.length).toBe(0);

    // Simulate store packing & rider assignment so Rider App flow runs end-to-end
    await pool.query(
      `UPDATE store_orders
       SET status = 'ready_for_dispatch', bag_count = 1, assigned_rider_id = $2, packed_at = NOW(), rider_assigned_at = NOW()
       WHERE id = $1`,
      [orderId, riderId],
    );
    await pool.query(`UPDATE riders SET active_orders_count = 1, shift_status = 'assigned' WHERE id = $1`, [riderId]);

    // Rider geofenced check-in (within 100m of store)
    const ci = await app.inject({
      method: 'POST',
      url: '/api/v1/rider/shift/check-in',
      headers: { authorization: `Bearer ${riderToken}` },
      payload: { lat: storeLat, lng: storeLng },
    });
    expect(ci.statusCode).toBe(200);

    // Rider pickup bag scan
    const ps = await app.inject({
      method: 'POST',
      url: `/api/v1/rider/deliveries/${orderId}/pickup-scan`,
      headers: { authorization: `Bearer ${riderToken}` },
      payload: { bagNumber: 1 },
    });
    expect(ps.statusCode).toBe(200);
    expect(ps.json().data.status).toBe('out_for_delivery');

    // Rider GPS ping
    const ping = await app.inject({
      method: 'POST',
      url: '/api/v1/rider/location',
      headers: { authorization: `Bearer ${riderToken}` },
      payload: { orderId, lat: 12.9718, lng: 77.5948 },
    });
    expect(ping.statusCode).toBe(200);

    // Buyer reads 4-digit delivery OTP
    const ordDetail = await app.inject({
      method: 'GET',
      url: `/api/v1/buyer/orders/${orderId}`,
      headers: { authorization: `Bearer ${buyerToken}` },
    });
    expect(ordDetail.statusCode).toBe(200);
    const deliveryOtp = ordDetail.json().data.deliveryOtp;
    expect(deliveryOtp).toMatch(/^\d{4}$/);

    // Wrong OTP rejected
    const badDel = await app.inject({
      method: 'POST',
      url: `/api/v1/rider/deliveries/${orderId}/deliver`,
      headers: { authorization: `Bearer ${riderToken}` },
      payload: { otp: deliveryOtp === '0000' ? '1111' : '0000', codCollectedInr: 0 },
    });
    expect(badDel.statusCode).toBe(400);

    // Correct OTP completes delivery
    const goodDel = await app.inject({
      method: 'POST',
      url: `/api/v1/rider/deliveries/${orderId}/deliver`,
      headers: { authorization: `Bearer ${riderToken}` },
      payload: { otp: deliveryOtp, codCollectedInr: 0 },
    });
    expect(goodDel.statusCode).toBe(200);
    expect(goodDel.json().data.status).toBe('delivered');

    // AC-4.07: Buyer reports missing Rs.80 item -> instant refund to wallet
    const issueRes = await app.inject({
      method: 'POST',
      url: `/api/v1/buyer/orders/${orderId}/issues`,
      headers: { authorization: `Bearer ${buyerToken}` },
      payload: { issueType: 'missing', description: '1 pack missing from bag', claimAmountInr: 80 },
    });
    expect(issueRes.statusCode).toBe(200);
    expect(issueRes.json().data.status).toBe('auto_refunded');
    expect(issueRes.json().data.refundedAmountInr).toBe(80);

    const walletRes = await app.inject({
      method: 'GET',
      url: '/api/v1/buyer/wallet',
      headers: { authorization: `Bearer ${buyerToken}` },
    });
    expect(walletRes.statusCode).toBe(200);
    expect(walletRes.json().data.balanceInr).toBe(80);

    // AC-4.08: DPDP account deletion with no open orders -> deleted immediately
    const delRes = await app.inject({
      method: 'POST',
      url: '/api/v1/buyer/account/delete',
      headers: { authorization: `Bearer ${buyerToken}` },
    });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json().data.status).toBe('deleted');
    expect(address2Id).toBeTruthy();
  });
});

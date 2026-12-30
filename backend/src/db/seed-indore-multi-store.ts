import { createHash, randomUUID } from 'node:crypto';
import { createPool } from './connection.js';
import { loadConfig } from '../config/env.js';
import { hashPassword } from '../modules/auth/password.js';

interface IndoreStoreSpec {
  id: string;
  code: string;
  name: string;
  address: string;
  postalCode: string;
  lat: number;
  lng: number;
  serviceRadiusKm: number;
  servicePincodes: string[];
  slaMinutes: number;
  managerEmail: string;
  managerName: string;
  riderName: string;
  riderPhone: string;
  vehicleNumber: string;
}

const INDORE_STORES: IndoreStoreSpec[] = [
  {
    id: '00000000-0000-4000-8000-000000003002',
    code: 'DS-IDR-01',
    name: 'Indore Vijay Nagar Dark Store',
    address: 'Vijay Nagar Square, AB Road',
    postalCode: '452010',
    lat: 22.7533,
    lng: 75.8937,
    serviceRadiusKm: 4.5,
    servicePincodes: ['452010', '452011', '452016'],
    slaMinutes: 10,
    managerEmail: 'indore.manager@ops.local',
    managerName: 'Indore Vijay Nagar Manager',
    riderName: 'Arjun Patidar',
    riderPhone: '+919900112244',
    vehicleNumber: 'MP-09-WK-2026',
  },
  {
    id: '00000000-0000-4000-8000-000000003011',
    code: 'DS-IDR-02',
    name: 'Indore Palasia & Saket Dark Store',
    address: 'Old Palasia, AB Road',
    postalCode: '452001',
    lat: 22.7244,
    lng: 75.8839,
    serviceRadiusKm: 4.5,
    servicePincodes: ['452001', '452018', '452008'],
    slaMinutes: 10,
    managerEmail: 'indore.palasia@ops.local',
    managerName: 'Indore Palasia Manager',
    riderName: 'Rohit Verma',
    riderPhone: '+919900112261',
    vehicleNumber: 'MP-09-WK-2027',
  },
  {
    id: '00000000-0000-4000-8000-000000003012',
    code: 'DS-IDR-03',
    name: 'Indore Bhawarkua Dark Store',
    address: 'Bhawarkua Main Square',
    postalCode: '452014',
    lat: 22.6889,
    lng: 75.8622,
    serviceRadiusKm: 4.5,
    servicePincodes: ['452014', '452012', '452020'],
    slaMinutes: 11,
    managerEmail: 'indore.bhawarkua@ops.local',
    managerName: 'Indore Bhawarkua Manager',
    riderName: 'Deepak Joshi',
    riderPhone: '+919900112262',
    vehicleNumber: 'MP-09-WK-2028',
  },
  {
    id: '00000000-0000-4000-8000-000000003013',
    code: 'DS-IDR-04',
    name: 'Indore Sudama Nagar Dark Store',
    address: 'Sudama Nagar Sector D, Ring Road',
    postalCode: '452009',
    lat: 22.6952,
    lng: 75.8336,
    serviceRadiusKm: 4.5,
    servicePincodes: ['452009', '452013'],
    slaMinutes: 12,
    managerEmail: 'indore.sudamanagar@ops.local',
    managerName: 'Indore Sudama Nagar Manager',
    riderName: 'Sandeep Chouhan',
    riderPhone: '+919900112263',
    vehicleNumber: 'MP-09-WK-2029',
  },
  {
    id: '00000000-0000-4000-8000-000000003014',
    code: 'DS-IDR-05',
    name: 'Indore Rajwada Dark Store',
    address: 'MG Road, Near Rajwada Palace',
    postalCode: '452002',
    lat: 22.7196,
    lng: 75.8577,
    serviceRadiusKm: 4.5,
    servicePincodes: ['452002', '452007', '452004'],
    slaMinutes: 12,
    managerEmail: 'indore.rajwada@ops.local',
    managerName: 'Indore Rajwada Manager',
    riderName: 'Karan Solanki',
    riderPhone: '+919900112264',
    vehicleNumber: 'MP-09-WK-2030',
  },
];

const INDORE_PINCODES = [
  { code: '452001', area: 'Old Palasia / New Palasia', lat: 22.7244, lng: 75.8839 },
  { code: '452002', area: 'Rajwada / Sarafa', lat: 22.7196, lng: 75.8577 },
  { code: '452004', area: 'Malharganj', lat: 22.7235, lng: 75.8412 },
  { code: '452007', area: 'Chhatripura / MG Road', lat: 22.7124, lng: 75.8529 },
  { code: '452008', area: 'Manorama Ganj', lat: 22.7212, lng: 75.8913 },
  { code: '452009', area: 'Sudama Nagar / Annapurna', lat: 22.6952, lng: 75.8336 },
  { code: '452010', area: 'Vijay Nagar / Scheme 54', lat: 22.7533, lng: 75.8937 },
  { code: '452011', area: 'Nipania / Mahalaxmi Nagar', lat: 22.7654, lng: 75.9102 },
  { code: '452012', area: 'Rajendra Nagar', lat: 22.6816, lng: 75.8292 },
  { code: '452013', area: 'Rau Circle', lat: 22.6423, lng: 75.8154 },
  { code: '452014', area: 'Bhawarkua / Vishnupuri', lat: 22.6889, lng: 75.8622 },
  { code: '452016', area: 'Kanadia Road / Tilak Nagar', lat: 22.7186, lng: 75.9196 },
  { code: '452018', area: 'Saket Nagar / Geeta Bhawan', lat: 22.7231, lng: 75.8965 },
  { code: '452020', area: 'Khandwa Road / Limbodi', lat: 22.6712, lng: 75.8821 },
];

async function main() {
  const config = loadConfig();
  const pool = createPool(config);
  if (!pool) throw new Error('DATABASE_URL is not configured');

  const sellerId = '00000000-0000-4000-8000-000000004001';
  const mgrHash = await hashPassword('OpsDev@2026!');
  const pinHash = createHash('sha256').update('wkqc-pin:1234').digest('hex');

  // Ensure Indore state/city rows exist for pincode centroids
  const stateRes = await pool.query<{ id: string }>(
    `SELECT id FROM states WHERE code = 'MP' OR LOWER(name) = 'madhya pradesh' LIMIT 1`,
  );
  let stateId = stateRes.rows[0]?.id;
  if (!stateId) {
    stateId = randomUUID();
    await pool.query(
      `INSERT INTO states (id, code, name) VALUES ($1, 'MP', 'Madhya Pradesh') ON CONFLICT DO NOTHING`,
      [stateId],
    );
    const recheck = await pool.query<{ id: string }>(`SELECT id FROM states WHERE code = 'MP' LIMIT 1`);
    stateId = recheck.rows[0]?.id ?? stateId;
  }

  const cityRes = await pool.query<{ id: string }>(
    `SELECT id FROM cities WHERE LOWER(name) = 'indore' LIMIT 1`,
  );
  let cityId = cityRes.rows[0]?.id;
  if (!cityId) {
    cityId = randomUUID();
    await pool.query(
      `INSERT INTO cities (id, state_id, code, name, is_serviceable, cod_enabled)
       VALUES ($1, $2, 'IDR', 'Indore', true, true)
       ON CONFLICT DO NOTHING`,
      [cityId, stateId],
    );
    const recheck = await pool.query<{ id: string }>(
      `SELECT id FROM cities WHERE LOWER(name) = 'indore' LIMIT 1`,
    );
    cityId = recheck.rows[0]?.id ?? cityId;
  } else {
    await pool.query(`UPDATE cities SET is_serviceable = true, cod_enabled = true WHERE id = $1`, [
      cityId,
    ]);
  }

  // Upsert Indore pincode centroids
  for (const p of INDORE_PINCODES) {
    await pool.query(
      `INSERT INTO pincodes (code, city_id, area_name, lat, lng, is_serviceable)
       VALUES ($1, $2, $3, $4, $5, true)
       ON CONFLICT (code) DO UPDATE
         SET city_id = EXCLUDED.city_id,
             area_name = EXCLUDED.area_name,
             lat = EXCLUDED.lat,
             lng = EXCLUDED.lng,
             is_serviceable = true`,
      [p.code, cityId, p.area, p.lat, p.lng],
    );
  }

  // Fetch all existing live products so every Indore store stocks the full catalog
  const productsRes = await pool.query<{
    id: string;
    client_id: string;
    sku_code: string;
    mrp: string | number | null;
    selling_price: string | number | null;
    storage_condition: string | null;
  }>(
    `SELECT id, client_id, sku_code, mrp, selling_price, storage_condition
     FROM products
     WHERE status = 'active'`,
  );

  for (const store of INDORE_STORES) {
    await pool.query(
      `INSERT INTO warehouses (
         id, code, name, warehouse_type, status, timezone, working_days, shifts,
         address_line1, city, state, postal_code, country, dock_count,
         lat, lng, service_radius_km, service_pincodes, sla_minutes, is_paused
       ) VALUES (
         $1, $2, $3, 'dark_store', 'active',
         'Asia/Kolkata', '["mon","tue","wed","thu","fri","sat","sun"]'::jsonb, '[]'::jsonb,
         $4, 'Indore', 'MP', $5, 'IN', 2,
         $6, $7, $8, $9, $10, false
       )
       ON CONFLICT (code) DO UPDATE
         SET name = EXCLUDED.name,
             address_line1 = EXCLUDED.address_line1,
             postal_code = EXCLUDED.postal_code,
             lat = EXCLUDED.lat,
             lng = EXCLUDED.lng,
             service_radius_km = EXCLUDED.service_radius_km,
             service_pincodes = EXCLUDED.service_pincodes,
             sla_minutes = EXCLUDED.sla_minutes,
             status = 'active',
             is_paused = false`,
      [
        store.id,
        store.code,
        store.name,
        store.address,
        store.postalCode,
        store.lat,
        store.lng,
        store.serviceRadiusKm,
        store.servicePincodes,
        store.slaMinutes,
      ],
    );

    const actualWh = await pool.query<{ id: string }>(`SELECT id FROM warehouses WHERE code = $1`, [
      store.code,
    ]);
    const warehouseId = actualWh.rows[0]!.id;

    // Ensure seller allocation
    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, ownership_rule, is_active)
       VALUES ($1, $2, $3, 'shared_allowed', true)
       ON CONFLICT (client_id, warehouse_id) DO UPDATE SET is_active = true`,
      [randomUUID(), sellerId, warehouseId],
    );

    // Ensure zones & leaf bins
    const zonesSpec = [
      { code: 'AMB', name: 'Ambient', env: 'ambient', ztype: 'ambient', min: null, max: null },
      { code: 'CHL', name: 'Chilled', env: 'chilled', ztype: 'chilled', min: 2, max: 8 },
      { code: 'FRZ', name: 'Frozen', env: 'frozen', ztype: 'frozen', min: -24, max: -18 },
    ];
    const binIds: Record<string, string> = {};
    for (const z of zonesSpec) {
      const zRes = await pool.query<{ id: string }>(
        `SELECT id FROM zones WHERE warehouse_id = $1 AND code = $2`,
        [warehouseId, z.code],
      );
      let zoneId = zRes.rows[0]?.id;
      if (!zoneId) {
        zoneId = randomUUID();
        await pool.query(
          `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status, zone_type_code, temp_min_c, temp_max_c)
           VALUES ($1,$2,$3,$4,$5,'non_hazardous','shared','active',$6,$7,$8)`,
          [zoneId, warehouseId, z.code, z.name, z.env, z.ztype, z.min, z.max],
        );
      }
      const locCode = `${store.code}-${z.code}-B01-R01-A01`;
      const lRes = await pool.query<{ id: string }>(
        `SELECT id FROM locations WHERE warehouse_id = $1 AND location_code = $2`,
        [warehouseId, locCode],
      );
      let locId = lRes.rows[0]?.id;
      if (!locId) {
        locId = randomUUID();
        await pool.query(
          `INSERT INTO locations (id, warehouse_id, zone_id, parent_location_id, location_code, barcode_value, qr_payload, level_type, location_type, is_leaf_storable, is_putaway_eligible, is_picking_eligible, capacity_enforcement, status, pick_sequence)
           VALUES ($1,$2,$3,NULL,$4,$4,'{}','bin','storage',true,true,true,'advisory','active',1)`,
          [locId, warehouseId, zoneId, locCode],
        );
      }
      binIds[z.code] = locId;
    }

    // Store Manager + PIN 1234
    const mgrExists = await pool.query<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [
      store.managerEmail,
    ]);
    let mgrId = mgrExists.rows[0]?.id;
    if (!mgrId) {
      mgrId = randomUUID();
      await pool.query(
        `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
         VALUES ($1,$2,$3,$4,true,false)`,
        [mgrId, store.managerEmail, mgrHash, store.managerName],
      );
      await pool.query(
        `INSERT INTO user_roles (user_id, role) VALUES ($1,'store_manager') ON CONFLICT DO NOTHING`,
        [mgrId],
      );
      await pool.query(
        `INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`,
        [mgrId, warehouseId],
      );
    }
    await pool.query(
      `INSERT INTO store_staff_pins (user_id, warehouse_id, pin_hash)
       VALUES ($1,$2,$3)
       ON CONFLICT (user_id, warehouse_id) DO UPDATE SET pin_hash = EXCLUDED.pin_hash`,
      [mgrId, warehouseId, pinHash],
    );

    // Rider for this dark store
    const riderExists = await pool.query(
      `SELECT id FROM riders WHERE warehouse_id = $1 AND phone = $2`,
      [warehouseId, store.riderPhone],
    );
    if (!riderExists.rows[0]) {
      await pool.query(
        `INSERT INTO riders (id, warehouse_id, full_name, phone, vehicle_number, shift_status, is_active)
         VALUES ($1,$2,$3,$4,$5,'available',true)`,
        [randomUUID(), warehouseId, store.riderName, store.riderPhone, store.vehicleNumber],
      );
    }

    // List & stock every active product for this store
    for (const p of productsRes.rows) {
      const sellingPrice = Number(p.selling_price ?? 49);
      const mrp = Number(p.mrp ?? sellingPrice);
      const binId =
        p.storage_condition === 'frozen'
          ? binIds.FRZ!
          : p.storage_condition === 'chilled'
            ? binIds.CHL!
            : binIds.AMB!;

      await pool.query(
        `INSERT INTO store_product_listings (id, warehouse_id, client_id, product_id, is_listed, store_selling_price, mrp_snapshot)
         VALUES ($1,$2,$3,$4,true,$5,$6)
         ON CONFLICT (warehouse_id, product_id) DO UPDATE
           SET is_listed = true,
               store_selling_price = EXCLUDED.store_selling_price,
               mrp_snapshot = EXCLUDED.mrp_snapshot`,
        [randomUUID(), warehouseId, p.client_id, p.id, sellingPrice, mrp],
      );

      const balExists = await pool.query<{ id: string }>(
        `SELECT id FROM inventory_balances WHERE warehouse_id = $1 AND product_id = $2 AND stock_state = 'available'`,
        [warehouseId, p.id],
      );
      if (!balExists.rows[0]) {
        const qty = 20 + ((store.code.charCodeAt(store.code.length - 1) + p.sku_code.length) % 35);
        await pool.query(
          `INSERT INTO inventory_balances (
             id, warehouse_id, client_id, product_id, location_id, base_uom,
             stock_state, on_hand_qty_base, reserved_qty_base, batch_number, expiry_date
           ) VALUES ($1,$2,$3,$4,$5,'unit','available',$6,0,$7,(CURRENT_DATE + INTERVAL '45 days')::date)`,
          [
            randomUUID(),
            warehouseId,
            p.client_id,
            p.id,
            binId,
            qty,
            `B-${store.code}-${p.sku_code}`,
          ],
        );
      }
    }
  }

  console.log(
    JSON.stringify({
      city: 'Indore',
      storesSeeded: INDORE_STORES.map((s) => ({
        code: s.code,
        pincode: s.postalCode,
        covers: s.servicePincodes,
        manager: s.managerEmail,
        rider: s.riderPhone,
      })),
      pincodesSeeded: INDORE_PINCODES.length,
      productsPerStore: productsRes.rows.length,
    }),
  );
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

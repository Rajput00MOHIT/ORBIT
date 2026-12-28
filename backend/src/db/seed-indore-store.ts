import { randomUUID } from 'node:crypto';
import { createPool } from './connection.js';
import { loadConfig } from '../config/env.js';
import { hashPassword } from '../modules/auth/password.js';

async function main() {
  const config = loadConfig();
  const pool = createPool(config);
  if (!pool) throw new Error('DATABASE_URL is not configured');

  // 1. Create / update Vijay Nagar, Indore Dark Store (DS-IDR-01)
  const storeId = '00000000-0000-4000-8000-000000003002';
  const sellerId = '00000000-0000-4000-8000-000000004001';

  await pool.query(
    `INSERT INTO warehouses (
       id, code, name, warehouse_type, status, timezone, working_days, shifts,
       address_line1, city, state, postal_code, country, dock_count,
       lat, lng, service_radius_km, service_pincodes, sla_minutes
     ) VALUES (
       $1, 'DS-IDR-01', 'Indore Vijay Nagar Dark Store', 'dark_store', 'active',
       'Asia/Kolkata', '["mon","tue","wed","thu","fri","sat","sun"]'::jsonb, '[]'::jsonb,
       'Vijay Nagar Square, AB Road', 'Indore', 'MP', '452010', 'IN', 2,
       22.7533, 75.8937, 10.0, ARRAY['452010', '452001', '452011', '452016'], 12
     )
     ON CONFLICT (code) DO UPDATE
       SET lat = 22.7533,
           lng = 75.8937,
           service_radius_km = 10.0,
           service_pincodes = ARRAY['452010', '452001', '452011', '452016'],
           sla_minutes = 12,
           status = 'active',
           is_paused = false`,
    [storeId],
  );

  // Ensure seller SLR-BLR-01 exists
  await pool.query(
    `INSERT INTO clients (
       id, code, legal_name, display_name, status, onboarding_status,
       billing_email, billing_address, currency, is_trusted, gstin
     ) VALUES (
       $1,'SLR-BLR-01','FreshHarvest Foods Pvt Ltd','FreshHarvest Foods','active','approved',
       'seller@ops.local','Indiranagar, Bengaluru','INR',true,'29ABCDE1234F1Z5'
     )
     ON CONFLICT (id) DO NOTHING`,
    [sellerId],
  );

  // Ensure seller allocation for DS-IDR-01
  await pool.query(
    `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, ownership_rule, is_active)
     VALUES ($1, $2, $3, 'shared_allowed', true)
     ON CONFLICT (client_id, warehouse_id) DO UPDATE SET is_active = true`,
    [randomUUID(), sellerId, storeId],
  );

  // Create Zones (AMB, CHL, FRZ) & leaf bins for DS-IDR-01
  const zonesSpec = [
    { code: 'AMB', name: 'Ambient', env: 'ambient', ztype: 'ambient', min: null, max: null },
    { code: 'CHL', name: 'Chilled', env: 'chilled', ztype: 'chilled', min: 2, max: 8 },
    { code: 'FRZ', name: 'Frozen', env: 'frozen', ztype: 'frozen', min: -24, max: -18 },
  ];
  const binIds: Record<string, string> = {};
  for (const z of zonesSpec) {
    const zRes = await pool.query<{ id: string }>(
      `SELECT id FROM zones WHERE warehouse_id = $1 AND code = $2`,
      [storeId, z.code],
    );
    let zoneId = zRes.rows[0]?.id;
    if (!zoneId) {
      zoneId = randomUUID();
      await pool.query(
        `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status, zone_type_code, temp_min_c, temp_max_c)
         VALUES ($1,$2,$3,$4,$5,'non_hazardous','shared','active',$6,$7,$8)`,
        [zoneId, storeId, z.code, z.name, z.env, z.ztype, z.min, z.max],
      );
    }
    const locCode = `DS-IDR-01-${z.code}-B01-R01-A01`;
    const lRes = await pool.query<{ id: string }>(
      `SELECT id FROM locations WHERE warehouse_id = $1 AND location_code = $2`,
      [storeId, locCode],
    );
    let locId = lRes.rows[0]?.id;
    if (!locId) {
      locId = randomUUID();
      await pool.query(
        `INSERT INTO locations (id, warehouse_id, zone_id, parent_location_id, location_code, barcode_value, qr_payload, level_type, location_type, is_leaf_storable, is_putaway_eligible, is_picking_eligible, capacity_enforcement, status, pick_sequence)
         VALUES ($1,$2,$3,NULL,$4,$4,'{}','bin','storage',true,true,true,'advisory','active',1)`,
        [locId, storeId, zoneId, locCode],
      );
    }
    binIds[z.code] = locId;
  }

  // Ensure Indore Store Manager & Rider exist
  const mgrHash = await hashPassword('OpsDev@2026!');
  const mgrExists = await pool.query<{ id: string }>(`SELECT id FROM users WHERE email = 'indore.manager@ops.local'`);
  let mgrId = mgrExists.rows[0]?.id;
  if (!mgrId) {
    mgrId = randomUUID();
    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
       VALUES ($1,'indore.manager@ops.local',$2,'Indore Store Manager',true,false)`,
      [mgrId, mgrHash],
    );
    await pool.query(
      `INSERT INTO user_roles (user_id, role) VALUES ($1,'store_manager') ON CONFLICT DO NOTHING`,
      [mgrId],
    );
    await pool.query(
      `INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`,
      [mgrId, storeId],
    );
  }
  const { createHash } = await import('node:crypto');
  const pinHash = createHash('sha256').update('wkqc-pin:1234').digest('hex');
  await pool.query(
    `INSERT INTO store_staff_pins (user_id, warehouse_id, pin_hash)
     VALUES ($1,$2,$3)
     ON CONFLICT (user_id, warehouse_id) DO UPDATE SET pin_hash = EXCLUDED.pin_hash`,
    [mgrId, storeId, pinHash],
  );

  const riderExists = await pool.query(`SELECT id FROM riders WHERE warehouse_id = $1 AND phone = '+919900112244'`, [storeId]);
  if (!riderExists.rows[0]) {
    await pool.query(
      `INSERT INTO riders (id, warehouse_id, full_name, phone, vehicle_number, shift_status, is_active)
       VALUES ($1,$2,'Arjun Patidar','+919900112244','MP-09-WK-2026','available',true)`,
      [randomUUID(), storeId],
    );
  }

  // 2. Seed 12 real products with images, MRP, prices & stock in DS-IDR-01
  const catalog = [
    {
      sku: 'WK-MLK-500',
      name: 'Farm Fresh Toned Milk',
      brand: 'Sanchi',
      packSize: '500 ml',
      catId: '00000000-0000-4000-8000-000000001001',
      mrp: 30,
      price: 28,
      cond: 'chilled',
      bin: binIds.CHL!,
      qty: 45,
      veg: 'veg',
      img: 'https://images.unsplash.com/photo-1563636619-e9143da7973b?auto=format&fit=crop&w=400&q=80',
      desc: 'Fresh pasteurised toned milk delivered chilled in 12 mins.',
    },
    {
      sku: 'WK-CRD-200',
      name: 'Thick Creamy Curd (Dahi)',
      brand: 'Amul',
      packSize: '200 g',
      catId: '00000000-0000-4000-8000-000000001001',
      mrp: 40,
      price: 35,
      cond: 'chilled',
      bin: binIds.CHL!,
      qty: 4,
      veg: 'veg',
      img: 'https://images.unsplash.com/photo-1488477181946-6428a0291777?auto=format&fit=crop&w=400&q=80',
      desc: 'Rich probiotic dahi cup.',
    },
    {
      sku: 'WK-BRD-400',
      name: 'Whole Wheat Brown Bread',
      brand: 'Harvest Gold',
      packSize: '400 g',
      catId: '00000000-0000-4000-8000-000000001001',
      mrp: 55,
      price: 48,
      cond: 'ambient',
      bin: binIds.AMB!,
      qty: 30,
      veg: 'veg',
      img: 'https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=400&q=80',
      desc: 'Soft 100% whole wheat sandwich bread.',
    },
    {
      sku: 'WK-EGG-006',
      name: 'Farm Fresh Brown Eggs (6 pcs)',
      brand: 'Eggoz',
      packSize: '6 pcs',
      catId: '00000000-0000-4000-8000-000000001001',
      mrp: 75,
      price: 62,
      cond: 'chilled',
      bin: binIds.CHL!,
      qty: 20,
      veg: 'non_veg',
      img: 'https://images.unsplash.com/photo-1582722872445-44dc5f7e3c8f?auto=format&fit=crop&w=400&q=80',
      desc: 'UV-sanitised protein-rich brown eggs.',
    },
    {
      sku: 'WK-BAN-500',
      name: 'Fresh Robusta Bananas',
      brand: 'Fresh Farm',
      packSize: '500 g',
      catId: '00000000-0000-4000-8000-000000001001',
      mrp: 45,
      price: 36,
      cond: 'ambient',
      bin: binIds.AMB!,
      qty: 35,
      veg: 'veg',
      img: 'https://images.unsplash.com/photo-1571771894821-ce9b6c11b08e?auto=format&fit=crop&w=400&q=80',
      desc: 'Naturally ripened sweet yellow bananas.',
    },
    {
      sku: 'WK-TOM-500',
      name: 'Desi Red Tomatoes',
      brand: 'Fresh Farm',
      packSize: '500 g',
      catId: '00000000-0000-4000-8000-000000001001',
      mrp: 35,
      price: 26,
      cond: 'ambient',
      bin: binIds.AMB!,
      qty: 50,
      veg: 'veg',
      img: 'https://images.unsplash.com/photo-1546094096-0df4bcaaa337?auto=format&fit=crop&w=400&q=80',
      desc: 'Juicy farm-picked red tomatoes.',
    },
    {
      sku: 'WK-CHP-050',
      name: 'Classic Salted Potato Chips',
      brand: 'Lays',
      packSize: '50 g',
      catId: '00000000-0000-4000-8000-000000001007',
      mrp: 20,
      price: 18,
      cond: 'ambient',
      bin: binIds.AMB!,
      qty: 60,
      veg: 'veg',
      img: 'https://images.unsplash.com/photo-1566478989037-eec170784d0b?auto=format&fit=crop&w=400&q=80',
      desc: 'Crispy salted potato wafers.',
    },
    {
      sku: 'WK-NCHO-150',
      name: 'Cheese Jalapeno Nachos',
      brand: 'Cornitos',
      packSize: '150 g',
      catId: '00000000-0000-4000-8000-000000001007',
      mrp: 95,
      price: 75,
      cond: 'ambient',
      bin: binIds.AMB!,
      qty: 25,
      veg: 'veg',
      img: 'https://images.unsplash.com/photo-1513456852971-30c0b8199d4d?auto=format&fit=crop&w=400&q=80',
      desc: 'Crunchy corn nacho crisps.',
    },
    {
      sku: 'WK-COF-250',
      name: 'Iced Hazelnut Cold Coffee',
      brand: 'Sleepy Owl',
      packSize: '250 ml',
      catId: '00000000-0000-4000-8000-000000001007',
      mrp: 99,
      price: 79,
      cond: 'chilled',
      bin: binIds.CHL!,
      qty: 18,
      veg: 'veg',
      img: 'https://images.unsplash.com/photo-1461023058943-07fcbe16d735?auto=format&fit=crop&w=400&q=80',
      desc: 'Ready-to-drink chilled Arabica cold coffee.',
    },
    {
      sku: 'WK-WTR-1000',
      name: 'Natural Mineral Water',
      brand: 'Bisleri',
      packSize: '1 L',
      catId: '00000000-0000-4000-8000-000000001007',
      mrp: 20,
      price: 19,
      cond: 'ambient',
      bin: binIds.AMB!,
      qty: 100,
      veg: 'veg',
      img: 'https://images.unsplash.com/photo-1548839140-29a749e1cf4d?auto=format&fit=crop&w=400&q=80',
      desc: 'Pure packaged drinking water.',
    },
    {
      sku: 'WK-ICE-500',
      name: 'Belgian Dark Chocolate Ice Cream',
      brand: 'NIC',
      packSize: '500 ml',
      catId: '00000000-0000-4000-8000-000000001004',
      mrp: 320,
      price: 265,
      cond: 'frozen',
      bin: binIds.FRZ!,
      qty: 15,
      veg: 'veg',
      img: 'https://images.unsplash.com/photo-1563805042-7684c019e1cb?auto=format&fit=crop&w=400&q=80',
      desc: 'Creamy dark chocolate tub stored at -18°C.',
    },
    {
      sku: 'WK-KLF-060',
      name: 'Malai Kulfi Stick',
      brand: 'Amul',
      packSize: '60 ml',
      catId: '00000000-0000-4000-8000-000000001004',
      mrp: 35,
      price: 30,
      cond: 'frozen',
      bin: binIds.FRZ!,
      qty: 3,
      veg: 'veg',
      img: 'https://images.unsplash.com/photo-1501443762994-82bd5dace89a?auto=format&fit=crop&w=400&q=80',
      desc: 'Traditional saffron & cardamom malai kulfi.',
    },
  ];

  for (const item of catalog) {
    const existing = await pool.query<{ id: string }>(
      `SELECT id FROM products WHERE client_id = $1 AND sku_code = $2`,
      [sellerId, item.sku],
    );
    let prodId = existing.rows[0]?.id;
    if (!prodId) {
      prodId = randomUUID();
      await pool.query(
        `INSERT INTO products (
           id, client_id, sku_code, name, description, brand, pack_size, category_id,
           base_uom, mrp, selling_price, veg_flag, approval_status, storage_condition,
           status, image_urls, country_of_origin
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'unit',$9,$10,$11,'live',$12,'active',$13::jsonb,'India')`,
        [
          prodId,
          sellerId,
          item.sku,
          item.name,
          item.desc,
          item.brand,
          item.packSize,
          item.catId,
          item.mrp,
          item.price,
          item.veg,
          item.cond,
          JSON.stringify([item.img]),
        ],
      );
    } else {
      await pool.query(
        `UPDATE products SET image_urls = $2::jsonb, description = $3 WHERE id = $1`,
        [prodId, JSON.stringify([item.img]), item.desc],
      );
    }

    await pool.query(
      `INSERT INTO store_product_listings (id, warehouse_id, client_id, product_id, is_listed, store_selling_price, mrp_snapshot)
       VALUES ($1,$2,$3,$4,true,$5,$6)
       ON CONFLICT (warehouse_id, product_id) DO UPDATE
         SET is_listed = true, store_selling_price = EXCLUDED.store_selling_price, mrp_snapshot = EXCLUDED.mrp_snapshot`,
      [randomUUID(), storeId, sellerId, prodId, item.price, item.mrp],
    );

    const balExists = await pool.query<{ id: string }>(
      `SELECT id FROM inventory_balances WHERE warehouse_id = $1 AND product_id = $2 AND stock_state = 'available'`,
      [storeId, prodId],
    );
    if (!balExists.rows[0]) {
      await pool.query(
        `INSERT INTO inventory_balances (
           id, warehouse_id, client_id, product_id, location_id, base_uom,
           stock_state, on_hand_qty_base, reserved_qty_base, batch_number, expiry_date
         ) VALUES ($1,$2,$3,$4,$5,'unit','available',$6,0,$7,(CURRENT_DATE + INTERVAL '45 days')::date)`,
        [randomUUID(), storeId, sellerId, prodId, item.bin, item.qty, `B-IDR-${item.sku}`],
      );
    }
  }

  console.log(JSON.stringify({ store: 'DS-IDR-01', city: 'Indore (452010)', products: catalog.length, riderPhone: '+919900112244' }));
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

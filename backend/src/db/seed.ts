import { createHash, randomUUID } from 'node:crypto';
import type { Role } from '@ops/contracts';
import { loadConfig } from '../config/env.js';
import { createPool, withTransaction } from './connection.js';
import { hashPassword } from '../modules/auth/password.js';

interface SeedUserSpec {
  email: string;
  fullName: string;
  roles: Role[];
  hasGlobalWarehouseAccess: boolean;
  assignToDarkStore?: boolean;
  pin?: string;
}

const DEV_USERS: SeedUserSpec[] = [
  {
    email: 'admin@ops.local',
    fullName: 'Super Admin',
    roles: ['super_admin'],
    hasGlobalWarehouseAccess: true,
  },
  {
    email: 'mda@ops.local',
    fullName: 'Master Data Admin',
    roles: ['master_data_admin'],
    hasGlobalWarehouseAccess: true,
  },
  {
    email: 'manager@ops.local',
    fullName: 'Bengaluru Dark Store Manager',
    roles: ['store_manager'],
    hasGlobalWarehouseAccess: false,
    assignToDarkStore: true,
    pin: '1234',
  },
  {
    email: 'receiver@ops.local',
    fullName: 'Dark Store Receiver',
    roles: ['store_receiver'],
    hasGlobalWarehouseAccess: false,
    assignToDarkStore: true,
    pin: '1234',
  },
  {
    email: 'picker@ops.local',
    fullName: 'Dark Store Picker Packer',
    roles: ['store_picker_packer'],
    hasGlobalWarehouseAccess: false,
    assignToDarkStore: true,
    pin: '1234',
  },
  {
    email: 'finance@ops.local',
    fullName: 'Finance Admin',
    roles: ['finance_admin'],
    hasGlobalWarehouseAccess: true,
  },
  {
    email: 'seller@ops.local',
    fullName: 'FreshHarvest Foods (Seller Owner)',
    roles: ['seller_owner'],
    hasGlobalWarehouseAccess: false,
  },
  {
    email: 'sellerstaff@ops.local',
    fullName: 'FreshHarvest Catalogue Manager',
    roles: ['seller_staff'],
    hasGlobalWarehouseAccess: false,
  },
];

function hashPin(pin: string): string {
  return createHash('sha256').update(`wkqc-pin:${pin}`).digest('hex');
}

async function main(): Promise<void> {
  const config = loadConfig();
  if (config.NODE_ENV === 'production') {
    console.error('Refusing to run development seed in NODE_ENV=production.');
    process.exit(1);
  }

  const pool = createPool(config);
  if (!pool) {
    console.error('DATABASE_URL is required to seed users.');
    process.exit(1);
  }

  const devPassword = process.env.DEV_SEED_PASSWORD ?? 'OpsDev@2026!';
  const passwordHash = await hashPassword(devPassword);

  try {
    await withTransaction(pool, async (tx) => {
      // 1. Ensure active Indiranagar Dark Store DS-BLR-01 exists
      let dsRes = await tx.query<{ id: string }>(`SELECT id FROM warehouses WHERE code = 'DS-BLR-01'`);
      let darkStoreId = dsRes.rows[0]?.id;

      if (!darkStoreId) {
        darkStoreId = '00000000-0000-4000-8000-000000003001';
        await tx.query(
          `INSERT INTO warehouses (
             id, code, name, warehouse_type, status, timezone, working_days, shifts,
             address_line1, address_line2, city, state, postal_code, country, dock_count,
             lat, lng, service_radius_km, service_pincodes, sla_minutes, max_orders_per_hour, max_concurrent_riders,
             wizard_draft_state
           ) VALUES (
             $1,'DS-BLR-01','Indiranagar 10-Min Dark Store','fulfilment_centre','active','Asia/Kolkata',
             '["mon","tue","wed","thu","fri","sat","sun"]'::jsonb,
             '[{"name":"24x7 Quick Commerce","startTime":"00:00","endTime":"23:59"}]'::jsonb,
             '100 Feet Road, Indiranagar','','Bengaluru','Karnataka','560038','IN',2,
             12.9784,77.6408,5.0,ARRAY['560038','560001'],12,250,25,
             '{"completedSteps":["basic","service-area","zones","bays","units","locations","category-map","devices"]}'::jsonb
           ) ON CONFLICT (code) DO NOTHING`,
          [darkStoreId],
        );
      }

      // 2. Seed Users, Roles, Store Scopes & PINs
      const userMap = new Map<string, string>();
      for (const spec of DEV_USERS) {
        const existingUser = await tx.query<{ id: string }>(
          `SELECT id FROM users WHERE LOWER(email) = LOWER($1)`,
          [spec.email],
        );
        const userId = existingUser.rows[0]?.id ?? randomUUID();
        userMap.set(spec.email, userId);

        if (!existingUser.rows[0]) {
          await tx.query(
            `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
             VALUES ($1, $2, $3, $4, true, $5)`,
            [userId, spec.email, passwordHash, spec.fullName, spec.hasGlobalWarehouseAccess],
          );
        }

        for (const role of spec.roles) {
          await tx.query(
            `INSERT INTO user_roles (user_id, role) VALUES ($1, $2) ON CONFLICT (user_id, role) DO NOTHING`,
            [userId, role],
          );
        }

        if (spec.assignToDarkStore && darkStoreId) {
          await tx.query(
            `INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
            [userId, darkStoreId],
          );
          if (spec.pin) {
            await tx.query(
              `INSERT INTO store_staff_pins (user_id, warehouse_id, pin_hash)
               VALUES ($1,$2,$3)
               ON CONFLICT (user_id, warehouse_id) DO UPDATE SET pin_hash = EXCLUDED.pin_hash`,
              [userId, darkStoreId, hashPin(spec.pin)],
            );
          }
        }
      }

      // Assign manager_user_id on DS-BLR-01
      const mgrId = userMap.get('manager@ops.local');
      if (mgrId) {
        await tx.query(`UPDATE warehouses SET manager_user_id = COALESCE(manager_user_id, $2) WHERE id = $1`, [
          darkStoreId,
          mgrId,
        ]);
      }

      // 3. Seed Dark Store Zones, Bays, Bins, Receiving Slots & Category Mapping
      const zoneSpecs = [
        { id: '00000000-0000-4000-8000-000000003101', code: 'AMB', name: 'Ambient Dry Zone', env: 'ambient', zt: 'ambient', min: null, max: null, cat: '00000000-0000-4000-8000-000000001007' },
        { id: '00000000-0000-4000-8000-000000003102', code: 'CHL', name: 'Cold Dairy Chiller', env: 'chilled', zt: 'chilled', min: 2, max: 6, cat: '00000000-0000-4000-8000-000000001001' },
        { id: '00000000-0000-4000-8000-000000003103', code: 'FRZ', name: 'Deep Freezer Zone', env: 'frozen', zt: 'frozen', min: -22, max: -18, cat: '00000000-0000-4000-8000-000000001004' },
      ];

      const sampleBinIds: Record<string, string> = {};
      for (let i = 0; i < zoneSpecs.length; i += 1) {
        const zs = zoneSpecs[i]!;
        await tx.query(
          `INSERT INTO zones (
             id, warehouse_id, code, name, environment_type, hazard_class,
             client_allocation_mode, status, zone_type_code, temp_min_c, temp_max_c
           ) VALUES ($1,$2,$3,$4,$5,'non_hazardous','shared','active',$6,$7,$8)
           ON CONFLICT (warehouse_id, code) DO NOTHING`,
          [zs.id, darkStoreId, zs.code, zs.name, zs.env, zs.zt, zs.min, zs.max],
        );
        const zRow = await tx.query<{ id: string }>(`SELECT id FROM zones WHERE warehouse_id = $1 AND code = $2`, [
          darkStoreId,
          zs.code,
        ]);
        const realZoneId = zRow.rows[0]!.id;

        const bayCode = `B0${i + 1}`;
        const bayRes = await tx.query<{ id: string }>(
          `SELECT id FROM locations WHERE warehouse_id = $1 AND location_code = $2`,
          [darkStoreId, bayCode],
        );
        const bayId = bayRes.rows[0]?.id ?? randomUUID();
        if (!bayRes.rows[0]) {
          await tx.query(
            `INSERT INTO locations (
               id, warehouse_id, zone_id, parent_location_id, location_code, barcode_value, qr_payload,
               level_type, location_type, is_leaf_storable, capacity_enforcement, status, pick_sequence
             ) VALUES ($1,$2,$3,NULL,$4,$4,$5,'aisle','picking',false,'none','active',$6)`,
            [bayId, darkStoreId, realZoneId, bayCode, JSON.stringify({ kind: 'location', locationCode: bayCode }), i + 1],
          );
        }

        const binCode = `DS-BLR-01-${zs.code}-${bayCode}-R01-A01`;
        const binRes = await tx.query<{ id: string }>(
          `SELECT id FROM locations WHERE warehouse_id = $1 AND location_code = $2`,
          [darkStoreId, binCode],
        );
        const binId = binRes.rows[0]?.id ?? randomUUID();
        if (!binRes.rows[0]) {
          await tx.query(
            `INSERT INTO locations (
               id, warehouse_id, zone_id, parent_location_id, location_code, barcode_value, qr_payload,
               level_type, location_type, is_leaf_storable,
               is_putaway_eligible, is_picking_eligible, capacity_enforcement, status
             ) VALUES ($1,$2,$3,$4,$5,$5,$6,'bin','storage',true,true,true,'advisory','active')`,
            [binId, darkStoreId, realZoneId, bayId, binCode, JSON.stringify({ kind: 'location', locationCode: binCode })],
          );
        }
        sampleBinIds[zs.env] = binId;

        await tx.query(
          `INSERT INTO category_zone_map (id, warehouse_id, category_id, zone_id, preferred_bay_ids)
           VALUES ($1,$2,$3,$4,$5::uuid[])
           ON CONFLICT (warehouse_id, category_id) DO NOTHING`,
          [randomUUID(), darkStoreId, zs.cat, realZoneId, [bayId]],
        );
      }

      // Receiving slots
      await tx.query(
        `INSERT INTO receiving_slots (id, warehouse_id, slot_label, start_time, end_time, max_asns_per_slot)
         VALUES
           ($1,$2,'Morning Window (07:00 - 11:00)','07:00','11:00',6),
           ($3,$2,'Afternoon Window (15:00 - 18:00)','15:00','18:00',6)
         ON CONFLICT (warehouse_id, start_time, end_time) DO NOTHING`,
        [randomUUID(), darkStoreId, randomUUID()],
      );

      // Riders
      const existingRiders = await tx.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM riders WHERE warehouse_id = $1`, [darkStoreId]);
      if (Number(existingRiders.rows[0]?.cnt ?? 0) === 0) {
        await tx.query(
          `INSERT INTO riders (id, warehouse_id, full_name, phone, vehicle_number, shift_status, checked_in_at)
           VALUES
             ($1,$3,'Ravi Kumar','9880112233','KA-03-EF-4821','available',NOW()),
             ($2,$3,'Arjun Nair','9880445566','KA-03-GH-9910','available',NOW())`,
          [randomUUID(), randomUUID(), darkStoreId],
        );
      }

      // 4. Seed Active Seller SLR-BLR-01 + Catalog + Stock
      const sellerRes = await tx.query<{ id: string }>(`SELECT id FROM clients WHERE code = 'SLR-BLR-01'`);
      const sellerId = sellerRes.rows[0]?.id ?? '00000000-0000-4000-8000-000000004001';
      if (!sellerRes.rows[0]) {
        await tx.query(
          `INSERT INTO clients (
             id, code, legal_name, display_name, status, onboarding_status,
             billing_email, billing_address, currency, is_trusted, gstin
           ) VALUES (
             $1,'SLR-BLR-01','FreshHarvest Foods Pvt Ltd','FreshHarvest Foods','active','approved',
             'seller@ops.local','Indiranagar, Bengaluru','INR',true,'29ABCDE1234F1Z5'
           )`,
          [sellerId],
        );
      }

      await tx.query(
        `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, ownership_rule, is_active)
         VALUES ($1,$2,$3,'shared_allowed',true)
         ON CONFLICT (client_id, warehouse_id) DO UPDATE SET is_active = true`,
        [randomUUID(), sellerId, darkStoreId],
      );

      for (const email of ['seller@ops.local', 'sellerstaff@ops.local']) {
        const uid = userMap.get(email);
        if (uid) {
          await tx.query(
            `INSERT INTO user_client_scopes (id, client_id, user_id, client_role, is_active)
             VALUES ($1,$2,$3,$4,true)
             ON CONFLICT DO NOTHING`,
            [randomUUID(), sellerId, uid, email === 'seller@ops.local' ? 'admin' : 'member'],
          );
        }
      }

      // Seed 3 live products + UOM + store listing + store stock
      const skuSeeds = [
        { sku: 'FHF-MILK-500', name: 'FreshHarvest Farm Milk 500ml', catId: '00000000-0000-4000-8000-000000001003', env: 'chilled', mrp: 35, price: 32, exp: '2026-12-22', bin: sampleBinIds['chilled']! },
        { sku: 'FHF-ICE-500', name: 'Belgian Dark Chocolate Tub 500ml', catId: '00000000-0000-4000-8000-000000001006', env: 'frozen', mrp: 299, price: 249, exp: '2027-06-30', bin: sampleBinIds['frozen']! },
        { sku: 'FHF-CHIP-100', name: 'Sea Salt Kettle Chips 100g', catId: '00000000-0000-4000-8000-000000001009', env: 'ambient', mrp: 50, price: 45, exp: '2027-03-15', bin: sampleBinIds['ambient']! },
      ];

      for (const s of skuSeeds) {
        let pRow = await tx.query<{ id: string }>(`SELECT id FROM products WHERE client_id = $1 AND sku_code = $2`, [sellerId, s.sku]);
        const prodId = pRow.rows[0]?.id ?? randomUUID();
        if (!pRow.rows[0]) {
          await tx.query(
            `INSERT INTO products (
               id, client_id, sku_code, name, category, base_uom, status,
               environment_type, hazard_class, picking_rule, track_batch, track_expiry, shelf_life_days,
               category_id, brand, mrp, selling_price, approval_status, storage_condition, internal_barcode
             ) VALUES ($1,$2,$3,$4,$5::text,'unit','active',$6,'non_hazardous','FEFO',true,true,30,$5::uuid,'FreshHarvest',$7,$8,'live',$6,$3)`,
            [prodId, sellerId, s.sku, s.name, s.catId, s.env, s.mrp, s.price],
          );
          await tx.query(
            `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, is_base)
             VALUES ($1,$2,'unit',1,true) ON CONFLICT DO NOTHING`,
            [randomUUID(), prodId],
          );
          await tx.query(
            `INSERT INTO store_product_listings (id, warehouse_id, client_id, product_id, is_listed, store_selling_price, mrp_snapshot)
             VALUES ($1,$2,$3,$4,true,$5,$6) ON CONFLICT DO NOTHING`,
            [randomUUID(), darkStoreId, sellerId, prodId, s.price, s.mrp],
          );
          await tx.query(
            `INSERT INTO inventory_balances (
               id, warehouse_id, client_id, product_id, location_id, base_uom, stock_state,
               batch_number, expiry_date, on_hand_qty_base, reserved_qty_base, first_received_at
             ) VALUES ($1,$2,$3,$4,$5,'unit','available','BATCH-SEED-01',$6::date,40,0,NOW())`,
            [randomUUID(), darkStoreId, sellerId, prodId, s.bin, s.exp],
          );
        }
      }
    });

    console.log(
      JSON.stringify({
        seeded: true,
        darkStore: 'DS-BLR-01',
        seller: 'SLR-BLR-01',
        users: DEV_USERS.map((u) => ({ email: u.email, roles: u.roles, pin: u.pin })),
        password: devPassword,
      }),
    );
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});

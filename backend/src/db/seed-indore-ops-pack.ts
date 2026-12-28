import { createHash, randomUUID } from 'node:crypto';
import { createPool } from './connection.js';
import { loadConfig } from '../config/env.js';
import { hashPassword } from '../modules/auth/password.js';

const IDR_STORE_ID = '00000000-0000-4000-8000-000000003002';
const SELLER_ID = '00000000-0000-4000-8000-000000004001';

async function main() {
  const config = loadConfig();
  const pool = createPool(config);
  if (!pool) {
    console.error('DATABASE_URL not configured.');
    process.exit(1);
  }

  try {
    const pwHash = await hashPassword('OpsDev@2026!');
    const pinHash = createHash('sha256').update('wkqc-pin:1234').digest('hex');

    // 1. Seed dedicated Indore Store Floor staff (Receiver + Picker/Packer, PIN: 1234)
    const staffDefs: Array<{ email: string; name: string; role: 'store_receiver' | 'store_picker_packer' }> = [
      { email: 'indore.receiver@ops.local', name: 'Indore Receiver', role: 'store_receiver' },
      { email: 'indore.picker@ops.local', name: 'Indore Picker & Packer', role: 'store_picker_packer' },
    ];

    let managerUserId: string | null = null;
    const mgrRes = await pool.query<{ id: string }>(`SELECT id FROM users WHERE email = 'indore.manager@ops.local' LIMIT 1`);
    managerUserId = mgrRes.rows[0]?.id ?? null;

    for (const s of staffDefs) {
      const existing = await pool.query<{ id: string }>(`SELECT id FROM users WHERE LOWER(email) = LOWER($1)`, [s.email]);
      const userId = existing.rows[0]?.id ?? randomUUID();
      if (!existing.rows[0]) {
        await pool.query(
          `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
           VALUES ($1,$2,$3,$4,true,false)`,
          [userId, s.email, pwHash, s.name],
        );
      }
      await pool.query(`INSERT INTO user_roles (user_id, role) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [userId, s.role]);
      await pool.query(
        `INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`,
        [userId, IDR_STORE_ID],
      );
      await pool.query(
        `INSERT INTO store_staff_pins (user_id, warehouse_id, pin_hash)
         VALUES ($1,$2,$3)
         ON CONFLICT (user_id, warehouse_id) DO UPDATE SET pin_hash = EXCLUDED.pin_hash, updated_at = NOW()`,
        [userId, IDR_STORE_ID, pinHash],
      );
      console.log(`Staff ready: ${s.email} (${s.role}, PIN 1234)`);
    }

    // 2. Seed backup Indore rider
    const rExists = await pool.query<{ id: string }>(
      `SELECT id FROM riders WHERE warehouse_id = $1 AND phone = '+919900112255'`,
      [IDR_STORE_ID],
    );
    if (!rExists.rows[0]) {
      await pool.query(
        `INSERT INTO riders (id, warehouse_id, full_name, phone, vehicle_number, shift_status, is_active)
         VALUES ($1,$2,'Vikram Rathore','+919900112255','MP-09-WK-2027','available',true)`,
        [randomUUID(), IDR_STORE_ID],
      );
      console.log('Backup rider ready: Vikram Rathore (+919900112255)');
    } else {
      console.log('Backup rider already exists: Vikram Rathore (+919900112255)');
    }

    // 3. Seed 2 realistic sample ASNs for DS-IDR-01 (1 Chilled + 1 Ambient) so Receive & Putaway tabs work immediately
    const actorRes = await pool.query<{ id: string }>(`SELECT id FROM users ORDER BY created_at ASC LIMIT 1`);
    const actorId = managerUserId ?? actorRes.rows[0]?.id;
    if (!actorId) {
      throw new Error('No user found to attribute sample ASNs.');
    }

    const asnSpecs = [
      {
        num: 'ASN-IDR-CHL-001',
        vehicle: 'MP-09-CH-1042',
        driver: 'Ramesh Verma',
        phone: '+919826001122',
        condition: 'chilled',
        batch: 'BATCH-IDR-C1',
        qty: 24,
      },
      {
        num: 'ASN-IDR-AMB-001',
        vehicle: 'MP-09-AM-2088',
        driver: 'Suresh Chouhan',
        phone: '+919826003344',
        condition: 'ambient',
        batch: 'BATCH-IDR-A1',
        qty: 30,
      },
    ];

    for (const spec of asnSpecs) {
      const exists = await pool.query<{ id: string }>(
        `SELECT id FROM inbound_orders WHERE warehouse_id = $1 AND inbound_number = $2`,
        [IDR_STORE_ID, spec.num],
      );
      if (exists.rows[0]) {
        console.log(`ASN already exists: ${spec.num}`);
        continue;
      }

      const prodRes = await pool.query<{ id: string; base_uom: string; sku_code: string }>(
        `SELECT p.id, COALESCE(pu.uom_code, p.base_uom) AS base_uom, p.sku_code
         FROM products p
         LEFT JOIN product_uoms pu ON pu.product_id = p.id
         WHERE p.storage_condition = $1 AND p.status = 'active'
         ORDER BY (pu.uom_code IS NULL) ASC, p.created_at ASC
         LIMIT 2`,
        [spec.condition],
      );
      if (prodRes.rows.length === 0) {
        console.log(`No active ${spec.condition} products found for ${spec.num}, skipping.`);
        continue;
      }

      const asnId = randomUUID();
      await pool.query(
        `INSERT INTO inbound_orders (
           id, warehouse_id, client_id, inbound_number, reference_type, reference_number,
           vehicle_number, driver_name, driver_phone, is_walk_in, status, seller_status,
           expected_date, created_by
         ) VALUES ($1,$2,$3,$4,'ASN',$4,$5,$6,$7,false,'expected','scheduled',CURRENT_DATE,$8)`,
        [asnId, IDR_STORE_ID, SELLER_ID, spec.num, spec.vehicle, spec.driver, spec.phone, actorId],
      );

      for (let i = 0; i < prodRes.rows.length; i += 1) {
        const p = prodRes.rows[i]!;
        const uom = p.base_uom || 'unit';
        await pool.query(
          `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, is_base)
           VALUES ($1,$2,$3,1,true)
           ON CONFLICT (product_id, uom_code) DO NOTHING`,
          [randomUUID(), p.id, uom],
        );
        await pool.query(
          `INSERT INTO inbound_lines (
             id, inbound_order_id, client_id, line_number, product_id,
             expected_uom_code, expected_qty, uom_multiplier_snapshot, expected_base_qty, batch_number, expiry_date
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,1,$7,$8,CURRENT_DATE + INTERVAL '45 days')`,
          [randomUUID(), asnId, SELLER_ID, i + 1, p.id, uom, spec.qty, spec.batch],
        );
      }
      console.log(`ASN ready: ${spec.num} (${prodRes.rows.length} lines, ${spec.condition})`);
    }

    console.log('DS-IDR-01 ops pack seed complete.');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});

import { randomUUID } from 'node:crypto';
import { createPool } from './connection.js';
import { loadConfig } from '../config/env.js';

async function main() {
  const config = loadConfig();
  const pool = createPool(config);
  if (!pool) throw new Error('DATABASE_URL is not configured');

  const storeId = '00000000-0000-4000-8000-000000003001';
  const sellerId = '00000000-0000-4000-8000-000000004001';

  const binsRes = await pool.query<{ id: string; location_code: string }>(
    `SELECT id, location_code FROM locations WHERE warehouse_id = $1 AND is_leaf_storable = true`,
    [storeId],
  );
  const ambBin = binsRes.rows.find((b) => b.location_code.includes('AMB'))?.id ?? binsRes.rows[0]!.id;
  const chlBin = binsRes.rows.find((b) => b.location_code.includes('CHL'))?.id ?? ambBin;
  const frzBin = binsRes.rows.find((b) => b.location_code.includes('FRZ'))?.id ?? ambBin;

  const catalog = [
    {
      sku: 'WK-MLK-500',
      name: 'Farm Fresh Toned Milk',
      brand: 'Nandini',
      packSize: '500 ml',
      catId: '00000000-0000-4000-8000-000000001001',
      mrp: 30,
      price: 28,
      cond: 'chilled',
      bin: chlBin,
      qty: 40,
      veg: 'veg',
      desc: 'Pasteurised toned milk delivered chilled.',
      ingredients: 'Cow & buffalo milk (3% fat)',
    },
    {
      sku: 'WK-CRD-200',
      name: 'Thick Creamy Curd (Dahi)',
      brand: 'Milky Mist',
      packSize: '200 g',
      catId: '00000000-0000-4000-8000-000000001001',
      mrp: 40,
      price: 35,
      cond: 'chilled',
      bin: chlBin,
      qty: 4,
      veg: 'veg',
      desc: 'Rich probiotic curd cup.',
      ingredients: 'Pasteurised milk, active lactic cultures',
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
      bin: ambBin,
      qty: 60,
      veg: 'veg',
      desc: 'Crispy kettle-cooked potato chips.',
      ingredients: 'Potatoes, edible vegetable oil, iodised salt',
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
      bin: ambBin,
      qty: 25,
      veg: 'veg',
      desc: 'Crunchy corn nacho crisps with jalapeno & cheese.',
      ingredients: 'Corn, vegetable oil, cheese seasoning',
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
      bin: frzBin,
      qty: 15,
      veg: 'veg',
      desc: 'Creamy dark chocolate tub stored at -18°C.',
      ingredients: 'Milk solids, Belgian cocoa, sugar',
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
      bin: frzBin,
      qty: 3,
      veg: 'veg',
      desc: 'Traditional saffron & cardamom malai kulfi.',
      ingredients: 'Milk, sugar, cardamom, saffron',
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
           status, ingredients, country_of_origin
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'unit',$9,$10,$11,'live',$12,'active',$13,'India')`,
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
          item.ingredients,
        ],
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
        [randomUUID(), storeId, sellerId, prodId, item.bin, item.qty, `B-${item.sku}`],
      );
    }
  }

  await pool.query(
    `INSERT INTO coupons (id, code, discount_type, discount_value, min_cart_inr, max_discount_inr, per_user_limit, funded_by, is_active)
     VALUES ($1,'WELCOME20','percent',20,100,50,5,'platform',true)
     ON CONFLICT (code) DO NOTHING`,
    [randomUUID()],
  );

  const riderExists = await pool.query(`SELECT id FROM riders WHERE warehouse_id = $1 AND phone = '+919900112233'`, [storeId]);
  if (!riderExists.rows[0]) {
    await pool.query(
      `INSERT INTO riders (id, warehouse_id, full_name, phone, vehicle_number, shift_status, is_active)
       VALUES ($1,$2,'Vikram Singh','+919900112233','KA-01-WK-1024','available',true)`,
      [randomUUID(), storeId],
    );
  }

  console.log(JSON.stringify({ seededCatalog: catalog.length, coupon: 'WELCOME20', riderPhone: '+919900112233' }));
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

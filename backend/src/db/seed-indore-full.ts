import { randomUUID } from 'node:crypto';
import { createPool } from './connection.js';
import { loadConfig } from '../config/env.js';

const IMG = {
  milk: 'https://images.unsplash.com/photo-1563636619-e9143da7973b?auto=format&fit=crop&w=400&q=80',
  curd: 'https://images.unsplash.com/photo-1488477181946-6428a0291777?auto=format&fit=crop&w=400&q=80',
  bread: 'https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=400&q=80',
  eggs: 'https://images.unsplash.com/photo-1582722872445-44dc5f7e3c8f?auto=format&fit=crop&w=400&q=80',
  butter: 'https://images.unsplash.com/photo-1589985270826-4b7bb135bc9d?auto=format&fit=crop&w=400&q=80',
  cheese: 'https://images.unsplash.com/photo-1486297678162-eb2a19b0a32d?auto=format&fit=crop&w=400&q=80',
  banana: 'https://images.unsplash.com/photo-1571771894821-ce9b6c11b08e?auto=format&fit=crop&w=400&q=80',
  tomato: 'https://images.unsplash.com/photo-1546094096-0df4bcaaa337?auto=format&fit=crop&w=400&q=80',
  onion: 'https://images.unsplash.com/photo-1618512496248-a07fe83aa8cb?auto=format&fit=crop&w=400&q=80',
  potato: 'https://images.unsplash.com/photo-1518977676601-b53f82aba655?auto=format&fit=crop&w=400&q=80',
  apple: 'https://images.unsplash.com/photo-1560806887-1e4cd0b6cbd6?auto=format&fit=crop&w=400&q=80',
  lemon: 'https://images.unsplash.com/photo-1590502593747-42a996133562?auto=format&fit=crop&w=400&q=80',
  greens: 'https://images.unsplash.com/photo-1576045057995-568f588f82fb?auto=format&fit=crop&w=400&q=80',
  carrot: 'https://images.unsplash.com/photo-1598170845058-32b9d6a5da37?auto=format&fit=crop&w=400&q=80',
  rice: 'https://images.unsplash.com/photo-1586201375761-83865001e31c?auto=format&fit=crop&w=400&q=80',
  flour: 'https://images.unsplash.com/photo-1574323347407-f5e1ad6d020b?auto=format&fit=crop&w=400&q=80',
  oil: 'https://images.unsplash.com/photo-1474979266404-7eaacbcd87c5?auto=format&fit=crop&w=400&q=80',
  spices: 'https://images.unsplash.com/photo-1596040033229-a9821ebd058d?auto=format&fit=crop&w=400&q=80',
  chips: 'https://images.unsplash.com/photo-1566478989037-eec170784d0b?auto=format&fit=crop&w=400&q=80',
  nachos: 'https://images.unsplash.com/photo-1513456852971-30c0b8199d4d?auto=format&fit=crop&w=400&q=80',
  chocolate: 'https://images.unsplash.com/photo-1549007994-cb92caebd54b?auto=format&fit=crop&w=400&q=80',
  biscuits: 'https://images.unsplash.com/photo-1558961363-fa8fdf82db35?auto=format&fit=crop&w=400&q=80',
  coffee: 'https://images.unsplash.com/photo-1461023058943-07fcbe16d735?auto=format&fit=crop&w=400&q=80',
  juice: 'https://images.unsplash.com/photo-1621506289937-a8e4df240d0b?auto=format&fit=crop&w=400&q=80',
  water: 'https://images.unsplash.com/photo-1548839140-29a749e1cf4d?auto=format&fit=crop&w=400&q=80',
  cola: 'https://images.unsplash.com/photo-1622483767028-3f66f32aef97?auto=format&fit=crop&w=400&q=80',
  icecream: 'https://images.unsplash.com/photo-1563805042-7684c019e1cb?auto=format&fit=crop&w=400&q=80',
  kulfi: 'https://images.unsplash.com/photo-1501443762994-82bd5dace89a?auto=format&fit=crop&w=400&q=80',
  peas: 'https://images.unsplash.com/photo-1587735243615-c03f25aaff15?auto=format&fit=crop&w=400&q=80',
  noodles: 'https://images.unsplash.com/photo-1612929633738-8fe44f7ec841?auto=format&fit=crop&w=400&q=80',
  cake: 'https://images.unsplash.com/photo-1578985545062-69928b1d9587?auto=format&fit=crop&w=400&q=80',
  care: 'https://images.unsplash.com/photo-1556228720-195a672e8a03?auto=format&fit=crop&w=400&q=80',
  soap: 'https://images.unsplash.com/photo-1600857062241-98e5dba7f214?auto=format&fit=crop&w=400&q=80',
  makeup: 'https://images.unsplash.com/photo-1596462502278-27bfdc403348?auto=format&fit=crop&w=400&q=80',
  clean: 'https://images.unsplash.com/photo-1585421514738-01798e348b17?auto=format&fit=crop&w=400&q=80',
  kitchen: 'https://images.unsplash.com/photo-1556910103-1c02745aae4d?auto=format&fit=crop&w=400&q=80',
  baby: 'https://images.unsplash.com/photo-1515488042361-ee00e0ddd4e4?auto=format&fit=crop&w=400&q=80',
  pet: 'https://images.unsplash.com/photo-1589924691995-400dc9ecc119?auto=format&fit=crop&w=400&q=80',
  tech: 'https://images.unsplash.com/photo-1583863788434-e58a36330cf0?auto=format&fit=crop&w=400&q=80',
  stationery: 'https://images.unsplash.com/photo-1456735190827-d1262f71b8a3?auto=format&fit=crop&w=400&q=80',
  pooja: 'https://images.unsplash.com/photo-1604608672516-f1b9b1d37076?auto=format&fit=crop&w=400&q=80',
  health: 'https://images.unsplash.com/photo-1584308666744-24d5c474f2ae?auto=format&fit=crop&w=400&q=80',
  meat: 'https://images.unsplash.com/photo-1604503468506-a8da13d82791?auto=format&fit=crop&w=400&q=80',
};

interface SeedProduct {
  sku: string;
  name: string;
  brand: string;
  pack: string;
  cat: string;
  mrp: number;
  price: number;
  cond: 'ambient' | 'chilled' | 'frozen';
  bin: string;
  qty: number;
  veg: 'veg' | 'non_veg' | 'na';
  img: string;
  ingredients?: string;
  nutrition?: Record<string, string>;
}

async function main() {
  const config = loadConfig();
  const pool = createPool(config);
  if (!pool) throw new Error('DATABASE_URL is not configured');

  const storeId = '00000000-0000-4000-8000-000000003002';
  const sellerId = '00000000-0000-4000-8000-000000004001';

  const binsRes = await pool.query<{ id: string; location_code: string }>(
    `SELECT id, location_code FROM locations WHERE warehouse_id = $1 AND is_leaf_storable = true`,
    [storeId],
  );
  const ambBin = binsRes.rows.find((b) => b.location_code.includes('AMB'))?.id ?? binsRes.rows[0]!.id;
  const chlBin = binsRes.rows.find((b) => b.location_code.includes('CHL'))?.id ?? ambBin;
  const frzBin = binsRes.rows.find((b) => b.location_code.includes('FRZ'))?.id ?? ambBin;

  // 20 Quick-Commerce Categories matching Master Prompt Module 04
  const catDefs = [
    { id: '00000000-0000-4000-8000-000000001010', name: 'Fruits & Vegetables', slug: 'fruits-vegetables', zone: 'ambient', sort: 1, img: IMG.apple },
    { id: '00000000-0000-4000-8000-000000001001', name: 'Dairy & Breakfast', slug: 'dairy-breakfast', zone: 'chilled', sort: 2, img: IMG.milk },
    { id: '00000000-0000-4000-8000-000000001011', name: 'Atta, Rice & Dal', slug: 'atta-rice-dal', zone: 'ambient', sort: 3, img: IMG.rice },
    { id: '00000000-0000-4000-8000-000000001017', name: 'Masala & Cooking', slug: 'masala-cooking', zone: 'ambient', sort: 4, img: IMG.spices },
    { id: '00000000-0000-4000-8000-000000001007', name: 'Snacks & Munchies', slug: 'snacks-munchies', zone: 'ambient', sort: 5, img: IMG.chips },
    { id: '00000000-0000-4000-8000-000000001012', name: 'Cold Drinks & Juices', slug: 'cold-drinks-juices', zone: 'chilled', sort: 6, img: IMG.juice },
    { id: '00000000-0000-4000-8000-000000001018', name: 'Bakery & Biscuits', slug: 'bakery-biscuits', zone: 'ambient', sort: 7, img: IMG.bread },
    { id: '00000000-0000-4000-8000-000000001004', name: 'Instant & Frozen', slug: 'instant-frozen', zone: 'frozen', sort: 8, img: IMG.icecream },
    { id: '00000000-0000-4000-8000-000000001013', name: 'Personal Care', slug: 'personal-care', zone: 'ambient', sort: 9, img: IMG.care },
    { id: '00000000-0000-4000-8000-000000001019', name: 'Bath & Body', slug: 'bath-body', zone: 'ambient', sort: 10, img: IMG.soap },
    { id: '00000000-0000-4000-8000-000000001020', name: 'Beauty & Makeup', slug: 'beauty-makeup', zone: 'ambient', sort: 11, img: IMG.makeup },
    { id: '00000000-0000-4000-8000-000000001021', name: 'Baby Care', slug: 'baby-care', zone: 'ambient', sort: 12, img: IMG.baby },
    { id: '00000000-0000-4000-8000-000000001014', name: 'Household Cleaning', slug: 'household-cleaning', zone: 'ambient', sort: 13, img: IMG.clean },
    { id: '00000000-0000-4000-8000-000000001022', name: 'Home & Kitchen', slug: 'home-kitchen', zone: 'ambient', sort: 14, img: IMG.kitchen },
    { id: '00000000-0000-4000-8000-000000001016', name: 'Electronics', slug: 'electronics', zone: 'ambient', sort: 15, img: IMG.tech },
    { id: '00000000-0000-4000-8000-000000001015', name: 'Pet Supplies', slug: 'pet-supplies', zone: 'ambient', sort: 16, img: IMG.pet },
    { id: '00000000-0000-4000-8000-000000001023', name: 'Stationery', slug: 'stationery', zone: 'ambient', sort: 17, img: IMG.stationery },
    { id: '00000000-0000-4000-8000-000000001024', name: 'Pooja Essentials', slug: 'pooja-essentials', zone: 'ambient', sort: 18, img: IMG.pooja },
    { id: '00000000-0000-4000-8000-000000001025', name: 'Health & Wellness', slug: 'health-wellness', zone: 'ambient', sort: 19, img: IMG.health },
    { id: '00000000-0000-4000-8000-000000001026', name: 'Meat & Seafood', slug: 'meat-seafood', zone: 'chilled', sort: 20, img: IMG.meat },
  ];

  for (const c of catDefs) {
    await pool.query(
      `INSERT INTO categories (id, name, slug, level, default_zone_type, sort_order, image_url, status)
       VALUES ($1,$2,$3,1,$4,$5,$6,'active')
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, slug = EXCLUDED.slug, sort_order = EXCLUDED.sort_order, image_url = EXCLUDED.image_url, status = 'active'`,
      [c.id, c.name, c.slug, c.zone, c.sort, c.img],
    );
  }

  const [
    C_FRT, C_DRY, C_STP, C_MAS, C_SNK, C_DRK, C_BAK, C_FRZ, C_PER, C_BTH,
    C_BTY, C_BAB, C_CLN, C_KIT, C_ELC, C_PET, C_STN, C_POO, C_HLT, C_MET,
  ] = catDefs.map((c) => c.id) as [
    string, string, string, string, string, string, string, string, string, string,
    string, string, string, string, string, string, string, string, string, string,
  ];

  const products: SeedProduct[] = [
    // 1. Fruits & Vegetables (9)
    { sku: 'WK-BAN-500', name: 'Fresh Robusta Bananas', brand: 'Fresh Farm', pack: '500 g', cat: C_FRT, mrp: 45, price: 36, cond: 'ambient', bin: ambBin, qty: 40, veg: 'veg', img: IMG.banana },
    { sku: 'WK-TOM-500', name: 'Desi Red Tomatoes', brand: 'Fresh Farm', pack: '500 g', cat: C_FRT, mrp: 35, price: 24, cond: 'ambient', bin: ambBin, qty: 50, veg: 'veg', img: IMG.tomato },
    { sku: 'WK-TOM-1000', name: 'Desi Red Tomatoes', brand: 'Fresh Farm', pack: '1 kg', cat: C_FRT, mrp: 68, price: 45, cond: 'ambient', bin: ambBin, qty: 35, veg: 'veg', img: IMG.tomato },
    { sku: 'WK-ONN-1000', name: 'Indore Red Onions (Pyaz)', brand: 'Fresh Farm', pack: '1 kg', cat: C_FRT, mrp: 55, price: 42, cond: 'ambient', bin: ambBin, qty: 65, veg: 'veg', img: IMG.onion },
    { sku: 'WK-POT-1000', name: 'New Jyoti Potatoes (Aloo)', brand: 'Fresh Farm', pack: '1 kg', cat: C_FRT, mrp: 40, price: 32, cond: 'ambient', bin: ambBin, qty: 70, veg: 'veg', img: IMG.potato },
    { sku: 'WK-APL-500', name: 'Shimla Royal Gala Apples', brand: 'Fresh Farm', pack: '500 g', cat: C_FRT, mrp: 130, price: 99, cond: 'chilled', bin: chlBin, qty: 22, veg: 'veg', img: IMG.apple },
    { sku: 'WK-LEM-250', name: 'Fresh Kagzi Lemons (Nimbu)', brand: 'Fresh Farm', pack: '250 g', cat: C_FRT, mrp: 35, price: 28, cond: 'ambient', bin: ambBin, qty: 30, veg: 'veg', img: IMG.lemon },
    { sku: 'WK-SPN-250', name: 'Hydroponic Baby Spinach (Palak)', brand: 'GreenHarvest', pack: '250 g', cat: C_FRT, mrp: 45, price: 35, cond: 'chilled', bin: chlBin, qty: 18, veg: 'veg', img: IMG.greens },
    { sku: 'WK-CAR-500', name: 'Ooty Red Carrots (Gajar)', brand: 'Fresh Farm', pack: '500 g', cat: C_FRT, mrp: 48, price: 38, cond: 'chilled', bin: chlBin, qty: 24, veg: 'veg', img: IMG.carrot },

    // 2. Dairy & Breakfast (10)
    { sku: 'WK-MLK-500', name: 'Sanchi Gold Full Cream Milk', brand: 'Sanchi', pack: '500 ml', cat: C_DRY, mrp: 33, price: 32, cond: 'chilled', bin: chlBin, qty: 55, veg: 'veg', img: IMG.milk, ingredients: 'Pasteurised Full Cream Milk (6% Fat, 9% SNF)', nutrition: { Energy: '87 kcal', Protein: '3.2 g', Fat: '6.0 g' } },
    { sku: 'WK-MLK-1000', name: 'Sanchi Gold Full Cream Milk', brand: 'Sanchi', pack: '1 L', cat: C_DRY, mrp: 66, price: 63, cond: 'chilled', bin: chlBin, qty: 35, veg: 'veg', img: IMG.milk, ingredients: 'Pasteurised Full Cream Milk (6% Fat, 9% SNF)' },
    { sku: 'WK-CRD-200', name: 'Thick Creamy Curd (Dahi)', brand: 'Amul', pack: '200 g', cat: C_DRY, mrp: 40, price: 35, cond: 'chilled', bin: chlBin, qty: 4, veg: 'veg', img: IMG.curd },
    { sku: 'WK-CRD-400', name: 'Thick Creamy Curd (Dahi)', brand: 'Amul', pack: '400 g', cat: C_DRY, mrp: 75, price: 66, cond: 'chilled', bin: chlBin, qty: 20, veg: 'veg', img: IMG.curd },
    { sku: 'WK-PNR-200', name: 'Malai Fresh Paneer Block', brand: 'Amul', pack: '200 g', cat: C_DRY, mrp: 95, price: 88, cond: 'chilled', bin: chlBin, qty: 18, veg: 'veg', img: IMG.cheese },
    { sku: 'WK-BTR-100', name: 'Pasteurised Salted Butter', brand: 'Amul', pack: '100 g', cat: C_DRY, mrp: 60, price: 56, cond: 'chilled', bin: chlBin, qty: 28, veg: 'veg', img: IMG.butter },
    { sku: 'WK-BTR-500', name: 'Pasteurised Salted Butter', brand: 'Amul', pack: '500 g', cat: C_DRY, mrp: 285, price: 268, cond: 'chilled', bin: chlBin, qty: 15, veg: 'veg', img: IMG.butter },
    { sku: 'WK-CHS-200', name: 'Processed Cheese Slices (10 pcs)', brand: 'Britannia', pack: '200 g', cat: C_DRY, mrp: 155, price: 132, cond: 'chilled', bin: chlBin, qty: 16, veg: 'veg', img: IMG.cheese },
    { sku: 'WK-EGG-006', name: 'Farm Fresh Brown Eggs (6 pcs)', brand: 'Eggoz', pack: '6 pcs', cat: C_DRY, mrp: 75, price: 62, cond: 'chilled', bin: chlBin, qty: 20, veg: 'non_veg', img: IMG.eggs },
    { sku: 'WK-CRN-475', name: 'Original Corn Flakes', brand: 'Kelloggs', pack: '475 g', cat: C_DRY, mrp: 215, price: 179, cond: 'ambient', bin: ambBin, qty: 14, veg: 'veg', img: IMG.flour },

    // 3. Atta, Rice & Dal (7)
    { sku: 'WK-ATT-5000', name: 'Sharbati Whole Wheat Atta', brand: 'Aashirvaad', pack: '5 kg', cat: C_STP, mrp: 285, price: 245, cond: 'ambient', bin: ambBin, qty: 20, veg: 'veg', img: IMG.flour },
    { sku: 'WK-ATT-1000', name: 'Sharbati Whole Wheat Atta', brand: 'Aashirvaad', pack: '1 kg', cat: C_STP, mrp: 65, price: 56, cond: 'ambient', bin: ambBin, qty: 25, veg: 'veg', img: IMG.flour },
    { sku: 'WK-RIC-1000', name: 'Classic Basmati Rice', brand: 'India Gate', pack: '1 kg', cat: C_STP, mrp: 145, price: 118, cond: 'ambient', bin: ambBin, qty: 25, veg: 'veg', img: IMG.rice },
    { sku: 'WK-RIC-5000', name: 'Classic Basmati Rice', brand: 'India Gate', pack: '5 kg', cat: C_STP, mrp: 690, price: 549, cond: 'ambient', bin: ambBin, qty: 10, veg: 'veg', img: IMG.rice },
    { sku: 'WK-DAL-1000', name: 'Unpolished Toor / Arhar Dal', brand: 'Tata Sampann', pack: '1 kg', cat: C_STP, mrp: 195, price: 168, cond: 'ambient', bin: ambBin, qty: 22, veg: 'veg', img: IMG.rice },
    { sku: 'WK-MNG-500', name: 'Unpolished Moong Dal Yellow', brand: 'Tata Sampann', pack: '500 g', cat: C_STP, mrp: 98, price: 84, cond: 'ambient', bin: ambBin, qty: 26, veg: 'veg', img: IMG.rice },
    { sku: 'WK-POH-500', name: 'Indori Thick Poha (Flattened Rice)', brand: '24 Mantra', pack: '500 g', cat: C_STP, mrp: 65, price: 52, cond: 'ambient', bin: ambBin, qty: 35, veg: 'veg', img: IMG.rice },

    // 4. Masala & Cooking Essentials (7)
    { sku: 'WK-OIL-1000', name: 'Cold Pressed Mustard Oil', brand: 'Fortune', pack: '1 L', cat: C_MAS, mrp: 185, price: 154, cond: 'ambient', bin: ambBin, qty: 24, veg: 'veg', img: IMG.oil },
    { sku: 'WK-SUN-1000', name: 'Sunlite Refined Sunflower Oil', brand: 'Fortune', pack: '1 L', cat: C_MAS, mrp: 165, price: 139, cond: 'ambient', bin: ambBin, qty: 28, veg: 'veg', img: IMG.oil },
    { sku: 'WK-GHE-500', name: 'Pure Cow Ghee Jar', brand: 'Amul', pack: '500 ml', cat: C_MAS, mrp: 350, price: 318, cond: 'ambient', bin: ambBin, qty: 18, veg: 'veg', img: IMG.oil },
    { sku: 'WK-TUR-200', name: 'Salem Haldi / Turmeric Powder', brand: 'Everest', pack: '200 g', cat: C_MAS, mrp: 72, price: 58, cond: 'ambient', bin: ambBin, qty: 35, veg: 'veg', img: IMG.spices },
    { sku: 'WK-CHL-200', name: 'Tikhalal Red Chilli Powder', brand: 'Everest', pack: '200 g', cat: C_MAS, mrp: 95, price: 79, cond: 'ambient', bin: ambBin, qty: 30, veg: 'veg', img: IMG.spices },
    { sku: 'WK-GRM-100', name: 'Shahi Garam Masala', brand: 'MDH', pack: '100 g', cat: C_MAS, mrp: 98, price: 85, cond: 'ambient', bin: ambBin, qty: 26, veg: 'veg', img: IMG.spices },
    { sku: 'WK-SLT-1000', name: 'Vacuum Evaporated Iodised Salt', brand: 'Tata Salt', pack: '1 kg', cat: C_MAS, mrp: 28, price: 26, cond: 'ambient', bin: ambBin, qty: 50, veg: 'veg', img: IMG.flour },

    // 5. Snacks & Munchies (8)
    { sku: 'WK-CHP-050', name: 'Classic Salted Potato Chips', brand: 'Lays', pack: '50 g', cat: C_SNK, mrp: 20, price: 18, cond: 'ambient', bin: ambBin, qty: 60, veg: 'veg', img: IMG.chips },
    { sku: 'WK-CHP-090', name: 'Magic Masala Potato Chips', brand: 'Lays', pack: '90 g', cat: C_SNK, mrp: 50, price: 45, cond: 'ambient', bin: ambBin, qty: 45, veg: 'veg', img: IMG.chips },
    { sku: 'WK-NCHO-150', name: 'Cheese Jalapeno Nachos', brand: 'Cornitos', pack: '150 g', cat: C_SNK, mrp: 95, price: 75, cond: 'ambient', bin: ambBin, qty: 25, veg: 'veg', img: IMG.nachos },
    { sku: 'WK-SEV-200', name: 'Indori Ratlami Sev Namkeen', brand: 'Haldirams', pack: '200 g', cat: C_SNK, mrp: 60, price: 52, cond: 'ambient', bin: ambBin, qty: 40, veg: 'veg', img: IMG.nachos },
    { sku: 'WK-BHU-400', name: 'Aloo Bhujia Family Pack', brand: 'Haldirams', pack: '400 g', cat: C_SNK, mrp: 115, price: 99, cond: 'ambient', bin: ambBin, qty: 30, veg: 'veg', img: IMG.nachos },
    { sku: 'WK-SLK-060', name: 'Dairy Milk Silk Bubbly', brand: 'Cadbury', pack: '50 g', cat: C_SNK, mrp: 90, price: 79, cond: 'chilled', bin: chlBin, qty: 32, veg: 'veg', img: IMG.chocolate },
    { sku: 'WK-KIT-042', name: 'KitKat 4-Finger Crisp Wafer', brand: 'Nestle', pack: '42 g', cat: C_SNK, mrp: 35, price: 32, cond: 'chilled', bin: chlBin, qty: 48, veg: 'veg', img: IMG.chocolate },
    { sku: 'WK-POP-090', name: 'Butter Caramel Popcorn', brand: 'Act II', pack: '90 g', cat: C_SNK, mrp: 45, price: 38, cond: 'ambient', bin: ambBin, qty: 28, veg: 'veg', img: IMG.chips },

    // 6. Cold Drinks & Juices (7)
    { sku: 'WK-COF-250', name: 'Iced Hazelnut Cold Coffee', brand: 'Sleepy Owl', pack: '250 ml', cat: C_DRK, mrp: 99, price: 79, cond: 'chilled', bin: chlBin, qty: 18, veg: 'veg', img: IMG.coffee },
    { sku: 'WK-JUC-1000', name: '100% Alphonso Mango Juice', brand: 'Real', pack: '1 L', cat: C_DRK, mrp: 130, price: 105, cond: 'chilled', bin: chlBin, qty: 22, veg: 'veg', img: IMG.juice },
    { sku: 'WK-ORJ-1000', name: 'Mixed Fruit Active Juice', brand: 'Real', pack: '1 L', cat: C_DRK, mrp: 135, price: 110, cond: 'chilled', bin: chlBin, qty: 20, veg: 'veg', img: IMG.juice },
    { sku: 'WK-COL-750', name: 'Sparkling Cola Bottle', brand: 'Coca-Cola', pack: '750 ml', cat: C_DRK, mrp: 45, price: 40, cond: 'chilled', bin: chlBin, qty: 40, veg: 'veg', img: IMG.cola },
    { sku: 'WK-SPR-750', name: 'Lemon-Lime Sparkling Drink', brand: 'Sprite', pack: '750 ml', cat: C_DRK, mrp: 45, price: 40, cond: 'chilled', bin: chlBin, qty: 35, veg: 'veg', img: IMG.cola },
    { sku: 'WK-WTR-1000', name: 'Natural Mineral Water', brand: 'Bisleri', pack: '1 L', cat: C_DRK, mrp: 20, price: 19, cond: 'ambient', bin: ambBin, qty: 100, veg: 'veg', img: IMG.water },
    { sku: 'WK-TEA-025', name: 'Tulsi Ginger Green Tea (25 Bags)', brand: 'Organic India', pack: '25 bags', cat: C_DRK, mrp: 195, price: 165, cond: 'ambient', bin: ambBin, qty: 16, veg: 'veg', img: IMG.coffee },

    // 7. Bakery & Biscuits (6)
    { sku: 'WK-BRD-400', name: 'Whole Wheat Brown Bread', brand: 'Harvest Gold', pack: '400 g', cat: C_BAK, mrp: 55, price: 48, cond: 'ambient', bin: ambBin, qty: 30, veg: 'veg', img: IMG.bread },
    { sku: 'WK-PAV-250', name: 'Soft Ladi Pav (6 pcs)', brand: 'Harvest Gold', pack: '250 g', cat: C_BAK, mrp: 40, price: 35, cond: 'ambient', bin: ambBin, qty: 20, veg: 'veg', img: IMG.bread },
    { sku: 'WK-BSC-120', name: 'Dark Choco Chip Cookies', brand: 'Hide & Seek', pack: '120 g', cat: C_BAK, mrp: 35, price: 30, cond: 'ambient', bin: ambBin, qty: 45, veg: 'veg', img: IMG.biscuits },
    { sku: 'WK-ORE-120', name: 'Vanilla Creme Sandwich Biscuits', brand: 'Oreo', pack: '120 g', cat: C_BAK, mrp: 35, price: 32, cond: 'ambient', bin: ambBin, qty: 40, veg: 'veg', img: IMG.biscuits },
    { sku: 'WK-MRG-250', name: 'Marie Gold Tea Biscuits', brand: 'Britannia', pack: '250 g', cat: C_BAK, mrp: 40, price: 36, cond: 'ambient', bin: ambBin, qty: 38, veg: 'veg', img: IMG.biscuits },
    { sku: 'WK-MUF-150', name: 'Belgian Choco Muffins (4 pcs)', brand: 'Britannia', pack: '150 g', cat: C_BAK, mrp: 80, price: 69, cond: 'ambient', bin: ambBin, qty: 18, veg: 'veg', img: IMG.cake },

    // 8. Instant & Frozen Food (6)
    { sku: 'WK-ICE-500', name: 'Belgian Dark Chocolate Ice Cream', brand: 'NIC', pack: '500 ml', cat: C_FRZ, mrp: 320, price: 265, cond: 'frozen', bin: frzBin, qty: 15, veg: 'veg', img: IMG.icecream },
    { sku: 'WK-KLF-060', name: 'Malai Kulfi Stick', brand: 'Amul', pack: '60 ml', cat: C_FRZ, mrp: 35, price: 30, cond: 'frozen', bin: frzBin, qty: 3, veg: 'veg', img: IMG.kulfi },
    { sku: 'WK-PEA-500', name: 'Frozen Green Peas (Matar)', brand: 'Safal', pack: '500 g', cat: C_FRZ, mrp: 110, price: 89, cond: 'frozen', bin: frzBin, qty: 24, veg: 'veg', img: IMG.peas },
    { sku: 'WK-TIK-400', name: 'Crispy Aloo Tikki Patties', brand: 'McCain', pack: '400 g', cat: C_FRZ, mrp: 145, price: 119, cond: 'frozen', bin: frzBin, qty: 18, veg: 'veg', img: IMG.nachos },
    { sku: 'WK-MAG-280', name: '2-Minute Masala Noodles (4 Pack)', brand: 'Maggi', pack: '280 g', cat: C_FRZ, mrp: 60, price: 56, cond: 'ambient', bin: ambBin, qty: 50, veg: 'veg', img: IMG.noodles },
    { sku: 'WK-FRS-420', name: 'Classic French Fries', brand: 'McCain', pack: '420 g', cat: C_FRZ, mrp: 135, price: 112, cond: 'frozen', bin: frzBin, qty: 16, veg: 'veg', img: IMG.chips },

    // 9. Personal Care (5)
    { sku: 'WK-FW-100', name: 'Neem Purifying Face Wash', brand: 'Himalaya', pack: '100 ml', cat: C_PER, mrp: 165, price: 135, cond: 'ambient', bin: ambBin, qty: 20, veg: 'na', img: IMG.care },
    { sku: 'WK-SHM-340', name: 'Anti-Hairfall Shampoo', brand: 'Dove', pack: '340 ml', cat: C_PER, mrp: 340, price: 269, cond: 'ambient', bin: ambBin, qty: 14, veg: 'na', img: IMG.care },
    { sku: 'WK-PST-150', name: 'MaxFresh Spicy Fresh Toothpaste', brand: 'Colgate', pack: '150 g', cat: C_PER, mrp: 120, price: 98, cond: 'ambient', bin: ambBin, qty: 32, veg: 'na', img: IMG.care },
    { sku: 'WK-DEO-150', name: 'Ice Dive Body Spray Deodorant', brand: 'Nivea', pack: '150 ml', cat: C_PER, mrp: 245, price: 189, cond: 'ambient', bin: ambBin, qty: 18, veg: 'na', img: IMG.care },
    { sku: 'WK-SUN-050', name: 'SPF 50+ Matte Gel Sunscreen', brand: 'Minimalist', pack: '50 g', cat: C_PER, mrp: 399, price: 359, cond: 'ambient', bin: ambBin, qty: 14, veg: 'na', img: IMG.care },

    // 10. Bath & Body (4)
    { sku: 'WK-HND-200', name: 'Original Germ Protection Handwash', brand: 'Dettol', pack: '200 ml', cat: C_BTH, mrp: 99, price: 82, cond: 'ambient', bin: ambBin, qty: 30, veg: 'na', img: IMG.soap },
    { sku: 'WK-SOP-300', name: 'Cream Beauty Bathing Bar (3x100g)', brand: 'Dove', pack: '300 g', cat: C_BTH, mrp: 210, price: 179, cond: 'ambient', bin: ambBin, qty: 25, veg: 'na', img: IMG.soap },
    { sku: 'WK-BDW-250', name: 'Deep Moisture Nourishing Body Wash', brand: 'Nivea', pack: '250 ml', cat: C_BTH, mrp: 249, price: 199, cond: 'ambient', bin: ambBin, qty: 16, veg: 'na', img: IMG.soap },
    { sku: 'WK-LOT-200', name: 'Cocoa Glow Body Lotion', brand: 'Vaseline', pack: '200 ml', cat: C_BTH, mrp: 235, price: 185, cond: 'ambient', bin: ambBin, qty: 19, veg: 'na', img: IMG.care },

    // 11. Beauty & Makeup (4)
    { sku: 'WK-LIP-004', name: '9-to-5 Primer Matte Lipstick', brand: 'Lakme', pack: '3.6 g', cat: C_BTY, mrp: 550, price: 440, cond: 'ambient', bin: ambBin, qty: 12, veg: 'na', img: IMG.makeup },
    { sku: 'WK-KJL-003', name: 'Eyeconic Smudge-Proof Kajal', brand: 'Lakme', pack: '0.35 g', cat: C_BTY, mrp: 210, price: 169, cond: 'ambient', bin: ambBin, qty: 20, veg: 'na', img: IMG.makeup },
    { sku: 'WK-MIC-100', name: 'Micellar Cleansing Water', brand: 'Garnier', pack: '125 ml', cat: C_BTY, mrp: 225, price: 185, cond: 'ambient', bin: ambBin, qty: 15, veg: 'na', img: IMG.makeup },
    { sku: 'WK-SRM-030', name: '10% Vitamin C Face Serum', brand: 'Plum', pack: '30 ml', cat: C_BTY, mrp: 550, price: 465, cond: 'ambient', bin: ambBin, qty: 10, veg: 'na', img: IMG.makeup },

    // 12. Baby Care (4)
    { sku: 'WK-WIP-072', name: 'Gentle Baby Wipes (72 pcs)', brand: 'Pampers', pack: '72 wipes', cat: C_BAB, mrp: 199, price: 149, cond: 'ambient', bin: ambBin, qty: 16, veg: 'na', img: IMG.baby },
    { sku: 'WK-DPR-034', name: 'Active Baby Pants Diapers (M, 34 pcs)', brand: 'Pampers', pack: '34 pcs', cat: C_BAB, mrp: 599, price: 479, cond: 'ambient', bin: ambBin, qty: 12, veg: 'na', img: IMG.baby },
    { sku: 'WK-BSO-200', name: 'No More Tears Baby Wash', brand: 'Johnsons', pack: '200 ml', cat: C_BAB, mrp: 220, price: 189, cond: 'ambient', bin: ambBin, qty: 14, veg: 'na', img: IMG.baby },
    { sku: 'WK-CER-300', name: 'Wheat Apple Baby Cereal', brand: 'Cerelac', pack: '300 g', cat: C_BAB, mrp: 295, price: 279, cond: 'ambient', bin: ambBin, qty: 15, veg: 'veg', img: IMG.baby },

    // 13. Household Cleaning (5)
    { sku: 'WK-DSH-500', name: 'Lemon Dishwash Gel', brand: 'Vim', pack: '500 ml', cat: C_CLN, mrp: 125, price: 99, cond: 'ambient', bin: ambBin, qty: 25, veg: 'na', img: IMG.clean },
    { sku: 'WK-DET-1000', name: 'Top Load Liquid Detergent', brand: 'Surf Excel', pack: '1 L', cat: C_CLN, mrp: 245, price: 199, cond: 'ambient', bin: ambBin, qty: 18, veg: 'na', img: IMG.clean },
    { sku: 'WK-FLR-975', name: 'Citrus Disinfectant Floor Cleaner', brand: 'Lizol', pack: '975 ml', cat: C_CLN, mrp: 215, price: 179, cond: 'ambient', bin: ambBin, qty: 22, veg: 'na', img: IMG.clean },
    { sku: 'WK-HRP-500', name: 'Power Plus Toilet Cleaner', brand: 'Harpic', pack: '500 ml', cat: C_CLN, mrp: 109, price: 92, cond: 'ambient', bin: ambBin, qty: 24, veg: 'na', img: IMG.clean },
    { sku: 'WK-GLS-500', name: 'Glass & Surface Shine Cleaner', brand: 'Colin', pack: '500 ml', cat: C_CLN, mrp: 115, price: 95, cond: 'ambient', bin: ambBin, qty: 20, veg: 'na', img: IMG.clean },

    // 14. Home & Kitchen (4)
    { sku: 'WK-FOL-018', name: 'FreshWrapp Aluminium Foil (18 m)', brand: 'Hindalco', pack: '18 m', cat: C_KIT, mrp: 165, price: 135, cond: 'ambient', bin: ambBin, qty: 20, veg: 'na', img: IMG.kitchen },
    { sku: 'WK-TIS-100', name: '2-Ply Soft Facial Tissues (100 Pulls)', brand: 'Origami', pack: '100 pulls', cat: C_KIT, mrp: 99, price: 79, cond: 'ambient', bin: ambBin, qty: 30, veg: 'na', img: IMG.kitchen },
    { sku: 'WK-GRB-030', name: 'Medium Biodegradable Garbage Bags', brand: 'Shalimar', pack: '30 bags', cat: C_KIT, mrp: 120, price: 95, cond: 'ambient', bin: ambBin, qty: 25, veg: 'na', img: IMG.kitchen },
    { sku: 'WK-SCP-003', name: 'Heavy Duty Scrub Pad (3 pcs)', brand: 'Scotch-Brite', pack: '3 pcs', cat: C_KIT, mrp: 90, price: 75, cond: 'ambient', bin: ambBin, qty: 35, veg: 'na', img: IMG.kitchen },

    // 15. Electronics (5)
    { sku: 'WK-USB-1M', name: 'Fast Charging USB-C Cable (1m)', brand: 'boAt', pack: '1 pc', cat: C_ELC, mrp: 399, price: 249, cond: 'ambient', bin: ambBin, qty: 10, veg: 'na', img: IMG.tech },
    { sku: 'WK-LED-9W', name: 'Cool Daylight 9W LED Bulb', brand: 'Philips', pack: '1 pc', cat: C_ELC, mrp: 140, price: 99, cond: 'ambient', bin: ambBin, qty: 20, veg: 'na', img: IMG.tech },
    { sku: 'WK-BAT-004', name: 'Alkaline AA Batteries (4 pcs)', brand: 'Duracell', pack: '4 pcs', cat: C_ELC, mrp: 175, price: 149, cond: 'ambient', bin: ambBin, qty: 25, veg: 'na', img: IMG.tech },
    { sku: 'WK-EAR-001', name: 'Bassheads Wired Earphones', brand: 'boAt', pack: '1 pc', cat: C_ELC, mrp: 999, price: 449, cond: 'ambient', bin: ambBin, qty: 8, veg: 'na', img: IMG.tech },
    { sku: 'WK-EXT-003', name: '3-Socket Spike Guard Extension (2m)', brand: 'Anchor', pack: '1 pc', cat: C_ELC, mrp: 499, price: 379, cond: 'ambient', bin: ambBin, qty: 10, veg: 'na', img: IMG.tech },

    // 16. Pet Supplies (4)
    { sku: 'WK-PET-400', name: 'Chicken & Veg Adult Dog Biscuits', brand: 'Pedigree', pack: '400 g', cat: C_PET, mrp: 140, price: 118, cond: 'ambient', bin: ambBin, qty: 12, veg: 'non_veg', img: IMG.pet },
    { sku: 'WK-DOG-1200', name: 'Adult Dog Chicken & Vegetables Food', brand: 'Pedigree', pack: '1.2 kg', cat: C_PET, mrp: 330, price: 289, cond: 'ambient', bin: ambBin, qty: 10, veg: 'non_veg', img: IMG.pet },
    { sku: 'WK-CAT-400', name: 'Ocean Fish Adult Cat Food', brand: 'Whiskas', pack: '400 g', cat: C_PET, mrp: 210, price: 185, cond: 'ambient', bin: ambBin, qty: 14, veg: 'non_veg', img: IMG.pet },
    { sku: 'WK-PTR-080', name: 'Meat Jerky Dog Treats', brand: 'Drools', pack: '80 g', cat: C_PET, mrp: 125, price: 99, cond: 'ambient', bin: ambBin, qty: 18, veg: 'non_veg', img: IMG.pet },

    // 17. Stationery (4)
    { sku: 'WK-NBK-172', name: 'Single Line Spiral Notebook (172 pg)', brand: 'Classmate', pack: '1 pc', cat: C_STN, mrp: 75, price: 65, cond: 'ambient', bin: ambBin, qty: 30, veg: 'na', img: IMG.stationery },
    { sku: 'WK-PEN-005', name: 'Butterflow Ball Pens Blue (5 pcs)', brand: 'Cello', pack: '5 pcs', cat: C_STN, mrp: 60, price: 52, cond: 'ambient', bin: ambBin, qty: 40, veg: 'na', img: IMG.stationery },
    { sku: 'WK-STK-100', name: 'Neon Sticky Notes Pad (100 sheets)', brand: '3M Post-it', pack: '1 pad', cat: C_STN, mrp: 95, price: 79, cond: 'ambient', bin: ambBin, qty: 25, veg: 'na', img: IMG.stationery },
    { sku: 'WK-TPE-048', name: 'Transparent Packaging Tape (48 mm)', brand: 'Wonder', pack: '1 roll', cat: C_STN, mrp: 55, price: 42, cond: 'ambient', bin: ambBin, qty: 28, veg: 'na', img: IMG.stationery },

    // 18. Pooja Essentials (4)
    { sku: 'WK-AGR-100', name: 'Sandalwood Premium Agarbatti', brand: 'Mangaldeep', pack: '100 sticks', cat: C_POO, mrp: 65, price: 55, cond: 'ambient', bin: ambBin, qty: 35, veg: 'na', img: IMG.pooja },
    { sku: 'WK-KPR-050', name: 'Pure Bhimseni Camphor (Kapoor)', brand: 'Cycle', pack: '50 g', cat: C_POO, mrp: 110, price: 89, cond: 'ambient', bin: ambBin, qty: 22, veg: 'na', img: IMG.pooja },
    { sku: 'WK-DYA-100', name: 'Cotton Diya Wicks (100 pcs)', brand: 'Cycle', pack: '100 pcs', cat: C_POO, mrp: 40, price: 32, cond: 'ambient', bin: ambBin, qty: 40, veg: 'na', img: IMG.pooja },
    { sku: 'WK-DHP-020', name: 'Sambrani Dhoop Cups (12 pcs)', brand: 'Mangaldeep', pack: '12 cups', cat: C_POO, mrp: 90, price: 75, cond: 'ambient', bin: ambBin, qty: 20, veg: 'na', img: IMG.pooja },

    // 19. Health & Wellness (5)
    { sku: 'WK-ORS-200', name: 'Electral Ready-to-Drink Orange', brand: 'ORS-L', pack: '200 ml', cat: C_HLT, mrp: 42, price: 38, cond: 'ambient', bin: ambBin, qty: 35, veg: 'veg', img: IMG.health },
    { sku: 'WK-BND-020', name: 'Washproof Adhesive Bandages (20 pcs)', brand: 'Band-Aid', pack: '20 pcs', cat: C_HLT, mrp: 65, price: 55, cond: 'ambient', bin: ambBin, qty: 30, veg: 'na', img: IMG.health },
    { sku: 'WK-VKS-025', name: 'VapoRub Cold & Cough Relief', brand: 'Vicks', pack: '25 ml', cat: C_HLT, mrp: 95, price: 85, cond: 'ambient', bin: ambBin, qty: 25, veg: 'na', img: IMG.health },
    { sku: 'WK-VTC-015', name: 'Effervescent Vitamin C + Zinc (15 tabs)', brand: 'Fast&Up', pack: '15 tabs', cat: C_HLT, mrp: 299, price: 249, cond: 'ambient', bin: ambBin, qty: 18, veg: 'veg', img: IMG.health },
    { sku: 'WK-ALM-250', name: 'California Roasted Almonds (Badam)', brand: 'Happilo', pack: '250 g', cat: C_HLT, mrp: 325, price: 259, cond: 'ambient', bin: ambBin, qty: 22, veg: 'veg', img: IMG.health },

    // 20. Meat & Seafood (4)
    { sku: 'WK-CHK-500', name: 'Fresh Chicken Curry Cut (Skinless)', brand: 'Licious', pack: '500 g', cat: C_MET, mrp: 199, price: 169, cond: 'chilled', bin: chlBin, qty: 14, veg: 'non_veg', img: IMG.meat },
    { sku: 'WK-BRS-450', name: 'Chicken Breast Boneless', brand: 'Licious', pack: '450 g', cat: C_MET, mrp: 269, price: 229, cond: 'chilled', bin: chlBin, qty: 12, veg: 'non_veg', img: IMG.meat },
    { sku: 'WK-FSH-300', name: 'Rohu Bengali Cut Fish', brand: 'FreshtoHome', pack: '300 g', cat: C_MET, mrp: 249, price: 209, cond: 'chilled', bin: chlBin, qty: 8, veg: 'non_veg', img: IMG.meat },
    { sku: 'WK-PRN-250', name: 'Cleaned & Deveined Prawns', brand: 'Licious', pack: '250 g', cat: C_MET, mrp: 349, price: 299, cond: 'frozen', bin: frzBin, qty: 7, veg: 'non_veg', img: IMG.meat },
  ];

  for (const item of products) {
    const existing = await pool.query<{ id: string }>(
      `SELECT id FROM products WHERE client_id = $1 AND sku_code = $2`,
      [sellerId, item.sku],
    );
    let prodId = existing.rows[0]?.id;
    const ingredients = item.ingredients ?? `${item.brand} ${item.name} (${item.pack}) — quality checked for quick delivery.`;
    const nutrition = item.nutrition ?? { 'Pack Size': item.pack, Storage: item.cond, Origin: 'India' };

    if (!prodId) {
      prodId = randomUUID();
      await pool.query(
        `INSERT INTO products (
           id, client_id, sku_code, name, description, brand, pack_size, category_id,
           base_uom, mrp, selling_price, veg_flag, approval_status, storage_condition,
           status, image_urls, ingredients, nutrition, country_of_origin
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'unit',$9,$10,$11,'live',$12,'active',$13::jsonb,$14,$15::jsonb,'India')`,
        [
          prodId,
          sellerId,
          item.sku,
          item.name,
          `${item.brand} ${item.name} (${item.pack}) — fresh stock from Indore Dark Store (DS-IDR-01).`,
          item.brand,
          item.pack,
          item.cat,
          item.mrp,
          item.price,
          item.veg,
          item.cond,
          JSON.stringify([item.img]),
          ingredients,
          JSON.stringify(nutrition),
        ],
      );
    } else {
      await pool.query(
        `UPDATE products SET category_id = $2, image_urls = $3::jsonb, mrp = $4, selling_price = $5, veg_flag = $6, brand = $7, pack_size = $8, ingredients = $9, nutrition = $10::jsonb, approval_status = 'live', status = 'active' WHERE id = $1`,
        [prodId, item.cat, JSON.stringify([item.img]), item.mrp, item.price, item.veg, item.brand, item.pack, ingredients, JSON.stringify(nutrition)],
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
         ) VALUES ($1,$2,$3,$4,$5,'unit','available',$6,0,$7,(CURRENT_DATE + INTERVAL '60 days')::date)`,
        [randomUUID(), storeId, sellerId, prodId, item.bin, item.qty, `B-IDR-${item.sku}`],
      );
    }
  }

  // Extra coupons
  await pool.query(
    `INSERT INTO coupons (id, code, discount_type, discount_value, min_cart_inr, max_discount_inr, per_user_limit, funded_by, is_active)
     VALUES
       ($1,'INDORE50','flat',50,249,50,5,'platform',true),
       ($2,'SAVE10','percent',10,149,40,10,'platform',true),
       ($3,'QUICK25','flat',25,199,25,3,'platform',true),
       ($4,'FRESH15','percent',15,399,75,3,'platform',true)
     ON CONFLICT (code) DO NOTHING`,
    [randomUUID(), randomUUID(), randomUUID(), randomUUID()],
  );

  console.log(JSON.stringify({ store: 'DS-IDR-01', categories: catDefs.length, productsSeeded: products.length }));
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

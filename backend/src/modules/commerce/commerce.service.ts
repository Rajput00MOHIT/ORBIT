import { createCipheriv, createDecipheriv, createHash, randomInt, randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { withTransaction, type DbPool, type SqlQueryable } from '../../db/connection.js';
import { AppError } from '../../utils/errors.js';
import { GeoService, haversineKm } from '../geo/geo.service.js';
import { storeOrderBus } from '../store/store.service.js';

export const buyerOrderBus = new EventEmitter();
buyerOrderBus.setMaxListeners(200);

const SYNONYMS: Record<string, string[]> = {
  curd: ['dahi', 'yogurt'],
  dahi: ['curd', 'yogurt'],
  milk: ['doodh'],
  doodh: ['milk'],
  coriander: ['dhania'],
  dhania: ['coriander'],
  potato: ['aloo'],
  aloo: ['potato'],
  onion: ['pyaz'],
  pyaz: ['onion'],
  tomato: ['tamatar'],
  tamatar: ['tomato'],
  chilli: ['mirchi'],
  mirchi: ['chilli'],
};

function toIso(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

function hashOtp(otp: string): string {
  return createHash('sha256').update(otp).digest('hex');
}

function encryptOtp(otp: string, secret: string): string {
  const key = createHash('sha256').update(secret).digest();
  const iv = randomUUID().replace(/-/g, '').slice(0, 16);
  const cipher = createCipheriv('aes-256-cbc', key, iv);
  const enc = Buffer.concat([cipher.update(otp, 'utf8'), cipher.final()]).toString('base64');
  return `${iv}:${enc}`;
}

export function decryptOtp(enc: string | null | undefined, secret: string): string | null {
  if (!enc || !enc.includes(':')) return null;
  try {
    const [iv, data] = enc.split(':');
    const key = createHash('sha256').update(secret).digest();
    const decipher = createDecipheriv('aes-256-cbc', key, iv!);
    return Buffer.concat([decipher.update(Buffer.from(data!, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export class CommerceService {
  private readonly geo: GeoService;

  constructor(
    private readonly pool: DbPool | null,
    private readonly jwtSecret: string,
  ) {
    this.geo = new GeoService(pool);
  }

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({ statusCode: 503, code: 'SERVICE_UNAVAILABLE', message: 'Database is not configured.' });
    }
    return this.pool;
  }

  private async getPlatformFees(db: SqlQueryable) {
    const res = await db.query<{ setting_key: string; value: Record<string, unknown> }>(
      `SELECT DISTINCT ON (setting_key) setting_key, value
       FROM platform_settings
       ORDER BY setting_key, version DESC`,
    );
    const map = new Map(res.rows.map((r) => [r.setting_key, r.value]));
    const fees = map.get('fees') ?? {};
    const cod = map.get('cod') ?? {};
    const ops = map.get('operations') ?? {};
    return {
      minOrderValueInr: Number(fees.minOrderValueInr ?? 99),
      deliveryFeeInr: Number(fees.deliveryFeeInr ?? 25),
      freeDeliveryAboveInr: Number(fees.freeDeliveryAboveInr ?? 299),
      smallCartFeeInr: Number(fees.smallCartFeeInr ?? 20),
      smallCartThresholdInr: Number(fees.smallCartThresholdInr ?? 149),
      handlingFeeInr: Number(fees.handlingFeeInr ?? 5),
      codEnabled: cod.enabled !== false,
      codMaxAmountInr: Number(cod.maxAmountInr ?? 2000),
      cancellationWindowMinutes: Number(ops.cancellationWindowMinutes ?? 5),
    };
  }

  public async getServiceability(params: { lat?: number | undefined; lng?: number | undefined; pincode?: string | undefined }) {
    const result = await this.geo.resolveStore(params);
    if (!result.serviceable || !result.store) {
      return { ...result, isPaused: false, pauseReason: null, nextOpeningTime: null };
    }
    const pool = this.requirePool();
    const wRes = await pool.query<{ is_paused: boolean; pause_reason: string | null; pause_until: Date | string | null }>(
      `SELECT is_paused, pause_reason, pause_until FROM warehouses WHERE id = $1`,
      [result.store.storeId],
    );
    const w = wRes.rows[0];
    return {
      ...result,
      isPaused: Boolean(w?.is_paused),
      pauseReason: w?.pause_reason ?? null,
      nextOpeningTime: toIso(w?.pause_until),
    };
  }

  public async getHome(warehouseId: string, buyerId?: string) {
    const pool = this.requirePool();
    const [cats, bestsellers, offers, buyAgain] = await Promise.all([
      pool.query<{ id: string; name: string; slug: string; image_url: string | null }>(
        `SELECT DISTINCT c.id, c.name, c.slug, c.image_url
         FROM categories c
         JOIN products p ON p.category_id = c.id
         JOIN store_product_listings spl ON spl.product_id = p.id AND spl.warehouse_id = $1 AND spl.is_listed = true
         JOIN clients cl ON cl.id = p.client_id AND cl.status = 'active'
         JOIN inventory_balances ib ON ib.warehouse_id = $1 AND ib.product_id = p.id AND ib.stock_state = 'available' AND (ib.on_hand_qty_base - ib.reserved_qty_base) > 0
         WHERE c.status = 'active' AND p.approval_status = 'live'
         ORDER BY c.name ASC
         LIMIT 24`,
        [warehouseId],
      ),
      this.queryLiveProducts(pool, warehouseId, { limit: 50, orderBy: 'velocity' }),
      this.queryLiveProducts(pool, warehouseId, { limit: 20, onlyDiscounted: true }),
      buyerId
        ? pool.query<{ product_id: string }>(
            `SELECT DISTINCT ol.product_id
             FROM store_order_lines ol
             JOIN store_orders o ON o.id = ol.order_id
             WHERE o.buyer_id = $1 AND o.status = 'delivered'
             LIMIT 10`,
            [buyerId],
          )
        : Promise.resolve({ rows: [] as Array<{ product_id: string }> }),
    ]);

    const buyAgainProducts =
      buyAgain.rows.length > 0
        ? await this.queryLiveProducts(pool, warehouseId, {
            productIds: buyAgain.rows.map((r) => r.product_id),
            limit: 10,
          })
        : [];

    return {
      categories: cats.rows.map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        imageUrl: c.image_url,
      })),
      bestsellers,
      offers,
      buyAgain: buyAgainProducts,
    };
  }

  private async queryLiveProducts(
    db: SqlQueryable,
    warehouseId: string,
    opts: {
      categoryId?: string | undefined;
      search?: string | undefined;
      vegFlag?: string | undefined;
      productIds?: string[] | undefined;
      onlyDiscounted?: boolean | undefined;
      orderBy?: 'velocity' | 'price_asc' | 'price_desc' | 'discount' | undefined;
      limit?: number | undefined;
    },
  ) {
    const terms: string[] = [];
    if (opts.search && opts.search.trim()) {
      const base = opts.search.trim().toLowerCase();
      terms.push(`%${base}%`);
      for (const word of base.split(/\s+/)) {
        const syns = SYNONYMS[word];
        if (syns) {
          for (const s of syns) terms.push(`%${s}%`);
        }
      }
    }

    const res = await db.query<{
      id: string;
      sku_code: string;
      product_name: string;
      brand: string | null;
      pack_size: string | null;
      mrp: string | null;
      selling_price: string | null;
      image_urls: unknown;
      veg_flag: string;
      storage_condition: string;
      max_order_qty: number | null;
      category_id: string | null;
      category_name: string | null;
      age_restricted: boolean;
      available_qty: string;
      units_14d: string | null;
    }>(
      `SELECT
         p.id,
         p.sku_code,
         p.name AS product_name,
         p.brand,
         p.pack_size,
         COALESCE(spl.mrp_snapshot, p.mrp, p.selling_price, 0)::text AS mrp,
         COALESCE(spl.store_selling_price, p.selling_price, p.mrp, 0)::text AS selling_price,
         p.image_urls,
         p.veg_flag,
         p.storage_condition,
         p.max_order_qty,
         p.category_id,
         cat.name AS category_name,
         COALESCE(cat.age_restricted, false) AS age_restricted,
         SUM(ib.on_hand_qty_base - ib.reserved_qty_base)::text AS available_qty,
         MAX(sv.units_14d)::text AS units_14d
       FROM products p
       JOIN store_product_listings spl ON spl.product_id = p.id AND spl.warehouse_id = $1 AND spl.is_listed = true
       JOIN clients cl ON cl.id = p.client_id AND cl.status = 'active'
       JOIN warehouses w ON w.id = $1 AND w.status = 'active'
       JOIN inventory_balances ib ON ib.warehouse_id = $1 AND ib.product_id = p.id
         AND ib.stock_state = 'available' AND (ib.on_hand_qty_base - ib.reserved_qty_base) > 0
         AND (ib.expiry_date IS NULL OR ib.expiry_date > CURRENT_DATE)
       LEFT JOIN categories cat ON cat.id = p.category_id
       LEFT JOIN sku_velocity sv ON sv.warehouse_id = $1 AND sv.product_id = p.id
       WHERE p.approval_status = 'live'
         AND ($2::uuid IS NULL OR p.category_id = $2 OR cat.parent_id = $2)
         AND ($3::text IS NULL OR p.veg_flag = $3)
         AND ($4::uuid[] IS NULL OR p.id = ANY($4::uuid[]))
         AND (
           $5::text[] IS NULL
           OR LOWER(p.name) LIKE ANY($5::text[])
           OR LOWER(COALESCE(p.brand, '')) LIKE ANY($5::text[])
           OR LOWER(COALESCE(cat.name, '')) LIKE ANY($5::text[])
         )
       GROUP BY p.id, spl.mrp_snapshot, spl.store_selling_price, cat.name, cat.age_restricted
       HAVING SUM(ib.on_hand_qty_base - ib.reserved_qty_base) > 0
         AND (NOT $6::boolean OR COALESCE(spl.store_selling_price, p.selling_price, 0) < COALESCE(spl.mrp_snapshot, p.mrp, 0))
       ORDER BY
         ${
           opts.orderBy === 'price_asc'
             ? 'COALESCE(spl.store_selling_price, p.selling_price, 0) ASC'
             : opts.orderBy === 'price_desc'
               ? 'COALESCE(spl.store_selling_price, p.selling_price, 0) DESC'
               : opts.orderBy === 'discount'
                 ? '(COALESCE(spl.mrp_snapshot, p.mrp, 0) - COALESCE(spl.store_selling_price, p.selling_price, 0)) DESC'
                 : 'COALESCE(MAX(sv.units_14d), 0) DESC, p.name ASC'
         }
       LIMIT $7`,
      [
        warehouseId,
        opts.categoryId ?? null,
        opts.vegFlag ?? null,
        opts.productIds ?? null,
        terms.length > 0 ? terms : null,
        Boolean(opts.onlyDiscounted),
        opts.limit ?? 40,
      ],
    );

    return res.rows.map((r) => {
      const mrp = Number(r.mrp ?? 0);
      const price = Number(r.selling_price ?? 0);
      const availableQty = Math.floor(Number(r.available_qty ?? 0));
      const discountPct = mrp > price && mrp > 0 ? Math.round(((mrp - price) / mrp) * 100) : 0;
      const images = Array.isArray(r.image_urls) ? (r.image_urls as string[]) : [];
      return {
        id: r.id,
        skuCode: r.sku_code,
        name: r.product_name,
        brand: r.brand,
        packSize: r.pack_size,
        mrpInr: mrp,
        sellingPriceInr: price,
        discountPct,
        images,
        vegFlag: r.veg_flag,
        storageCondition: r.storage_condition,
        maxOrderQty: r.max_order_qty ?? 20,
        categoryId: r.category_id,
        categoryName: r.category_name,
        ageRestricted: r.age_restricted,
        availableQty,
        lowStockLabel: availableQty > 0 && availableQty <= 5 ? `Only ${availableQty} left` : null,
      };
    });
  }

  public async listActiveCoupons(warehouseId?: string) {
    const pool = this.requirePool();
    const res = await pool.query<{
      code: string;
      discount_type: 'flat' | 'percent';
      discount_value: string;
      min_cart_inr: string;
      max_discount_inr: string | null;
      funded_by: string;
    }>(
      `SELECT code, discount_type, discount_value::text, min_cart_inr::text, max_discount_inr::text, funded_by
       FROM coupons
       WHERE is_active = true
         AND valid_from <= NOW()
         AND (valid_until IS NULL OR valid_until >= NOW())
         AND ($1::uuid IS NULL OR warehouse_id IS NULL OR warehouse_id = $1::uuid)
       ORDER BY min_cart_inr ASC, discount_value DESC`,
      [warehouseId ?? null],
    );
    return res.rows.map((c) => {
      const val = Number(c.discount_value);
      const minOrder = Number(c.min_cart_inr);
      const maxDisc = c.max_discount_inr != null ? Number(c.max_discount_inr) : val;
      const isFlat = c.discount_type === 'flat';
      return {
        code: c.code,
        discountType: c.discount_type,
        discountValue: val,
        minOrderInr: minOrder,
        maxDiscountInr: maxDisc,
        title: isFlat ? `Flat ₹${val} OFF` : `${val}% Instant Discount`,
        description: isFlat
          ? `Valid on orders above ₹${minOrder}`
          : `Save up to ₹${maxDisc} on orders above ₹${minOrder}`,
        tag: c.code.includes('WELCOME')
          ? 'FIRST ORDER'
          : c.code.includes('INDORE')
            ? 'INDORE SPECIAL'
            : c.funded_by === 'seller'
              ? 'SELLER OFFER'
              : 'OFFER',
      };
    });
  }

  public async listCategories(warehouseId: string) {
    const pool = this.requirePool();
    const res = await pool.query<{ id: string; parent_id: string | null; name: string; slug: string; image_url: string | null }>(
      `SELECT id, parent_id, name, slug, image_url
       FROM categories
       WHERE status = 'active'
       ORDER BY sort_order ASC, name ASC`,
    );
    const liveCounts = await pool.query<{ category_id: string; cnt: string }>(
      `SELECT p.category_id, COUNT(DISTINCT p.id)::text AS cnt
       FROM products p
       JOIN store_product_listings spl ON spl.product_id = p.id AND spl.warehouse_id = $1 AND spl.is_listed = true
       JOIN inventory_balances ib ON ib.warehouse_id = $1 AND ib.product_id = p.id AND ib.stock_state = 'available' AND (ib.on_hand_qty_base - ib.reserved_qty_base) > 0
       WHERE p.approval_status = 'live' AND p.category_id IS NOT NULL
       GROUP BY p.category_id`,
      [warehouseId],
    );
    const countMap = new Map(liveCounts.rows.map((r) => [r.category_id, Number(r.cnt)]));
    return res.rows.map((c) => ({
      id: c.id,
      parentId: c.parent_id,
      name: c.name,
      slug: c.slug,
      imageUrl: c.image_url,
      liveProductCount: countMap.get(c.id) ?? 0,
    }));
  }

  public async listCategoryProducts(
    warehouseId: string,
    categoryId: string,
    opts: { vegFlag?: string | undefined; sort?: 'velocity' | 'price_asc' | 'price_desc' | 'discount' | undefined },
  ) {
    const pool = this.requirePool();
    return this.queryLiveProducts(pool, warehouseId, {
      categoryId,
      vegFlag: opts.vegFlag,
      orderBy: opts.sort ?? 'velocity',
      limit: 60,
    });
  }

  public async searchProducts(warehouseId: string, q: string) {
    const pool = this.requirePool();
    return this.queryLiveProducts(pool, warehouseId, { search: q, limit: 40 });
  }

  public async getProductDetail(warehouseId: string, productId: string) {
    const pool = this.requirePool();
    const list = await this.queryLiveProducts(pool, warehouseId, { productIds: [productId], limit: 1 });
    const item = list[0];
    if (!item) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product is currently out of stock in this store.' });
    }
    const extraRes = await pool.query<{
      description: string | null;
      ingredients: string | null;
      nutrition: Record<string, unknown>;
      allergens: string | null;
      country_of_origin: string;
    }>(
      `SELECT description, ingredients, nutrition, allergens, country_of_origin FROM products WHERE id = $1`,
      [productId],
    );
    const extra = extraRes.rows[0];
    return {
      ...item,
      description: extra?.description ?? null,
      ingredients: extra?.ingredients ?? null,
      nutrition: extra?.nutrition ?? {},
      allergens: extra?.allergens ?? null,
      countryOfOrigin: extra?.country_of_origin ?? 'India',
    };
  }

  private async computeCartSummary(
    db: SqlQueryable,
    buyerId: string,
    warehouseId: string | null,
    couponCode: string | null,
    tipInr = 0,
  ) {
    const fees = await this.getPlatformFees(db);
    if (!warehouseId) {
      return {
        warehouseId: null,
        items: [],
        removedNotices: [],
        priceChangedNotices: [],
        couponCode: null,
        bill: {
          itemTotalInr: 0,
          discountInr: 0,
          deliveryFeeInr: 0,
          smallCartFeeInr: 0,
          handlingFeeInr: 0,
          tipInr: 0,
          taxInr: 0,
          grandTotalInr: 0,
          minOrderValueInr: fees.minOrderValueInr,
        },
        ageRestrictedPresent: false,
      };
    }

    const rawItems = await db.query<{
      id: string;
      product_id: string;
      qty: number;
      unit_price_snapshot_inr: string;
      product_name: string;
    }>(
      `SELECT ci.id, ci.product_id, ci.qty, ci.unit_price_snapshot_inr::text, p.name AS product_name
       FROM carts c
       JOIN cart_items ci ON ci.cart_id = c.id
       JOIN products p ON p.id = ci.product_id
       WHERE c.buyer_id = $1`,
      [buyerId],
    );

    if (rawItems.rows.length === 0) {
      return {
        warehouseId,
        items: [],
        removedNotices: [],
        priceChangedNotices: [],
        couponCode,
        bill: {
          itemTotalInr: 0,
          discountInr: 0,
          deliveryFeeInr: 0,
          smallCartFeeInr: 0,
          handlingFeeInr: 0,
          tipInr: 0,
          taxInr: 0,
          grandTotalInr: 0,
          minOrderValueInr: fees.minOrderValueInr,
        },
        ageRestrictedPresent: false,
      };
    }

    const liveList = await this.queryLiveProducts(db, warehouseId, {
      productIds: rawItems.rows.map((r) => r.product_id),
      limit: 100,
    });
    const liveMap = new Map(liveList.map((p) => [p.id, p]));

    const items: Array<{
      productId: string;
      name: string;
      qty: number;
      availableQty: number;
      mrpInr: number;
      unitPriceInr: number;
      lineTotalInr: number;
      images: string[];
      packSize: string | null;
      ageRestricted: boolean;
    }> = [];
    const removedNotices: string[] = [];
    const priceChangedNotices: string[] = [];
    let itemTotal = 0;
    let ageRestrictedPresent = false;

    for (const row of rawItems.rows) {
      const live = liveMap.get(row.product_id);
      if (!live || live.availableQty <= 0) {
        removedNotices.push(`${row.product_name} is out of stock in this store.`);
        continue;
      }
      const cappedQty = Math.min(row.qty, live.availableQty, live.maxOrderQty);
      const snap = Number(row.unit_price_snapshot_inr);
      if (snap > 0 && Math.abs(snap - live.sellingPriceInr) >= 0.01) {
        priceChangedNotices.push(`${live.name} price updated from Rs.${snap} to Rs.${live.sellingPriceInr}.`);
      }
      if (live.ageRestricted) ageRestrictedPresent = true;
      const lineTotal = Math.round(live.sellingPriceInr * cappedQty * 100) / 100;
      itemTotal += lineTotal;
      items.push({
        productId: live.id,
        name: live.name,
        qty: cappedQty,
        availableQty: live.availableQty,
        mrpInr: live.mrpInr,
        unitPriceInr: live.sellingPriceInr,
        lineTotalInr: lineTotal,
        images: live.images,
        packSize: live.packSize,
        ageRestricted: live.ageRestricted,
      });
    }

    let discountInr = 0;
    let appliedCoupon: string | null = couponCode;
    if (couponCode && itemTotal > 0) {
      const cRes = await db.query<{
        id: string;
        discount_type: string;
        discount_value: string;
        min_cart_inr: string;
        max_discount_inr: string | null;
        per_user_limit: number;
      }>(
        `SELECT id, discount_type, discount_value::text, min_cart_inr::text, max_discount_inr::text, per_user_limit
         FROM coupons
         WHERE UPPER(code) = UPPER($1) AND is_active = true
           AND valid_from <= NOW() AND (valid_until IS NULL OR valid_until >= NOW())
           AND (warehouse_id IS NULL OR warehouse_id = $2)`,
        [couponCode, warehouseId],
      );
      const c = cRes.rows[0];
      if (c && itemTotal >= Number(c.min_cart_inr)) {
        const usedRes = await db.query<{ cnt: string }>(
          `SELECT COUNT(*)::text AS cnt FROM coupon_redemptions WHERE coupon_id = $1 AND buyer_id = $2`,
          [c.id, buyerId],
        );
        if (Number(usedRes.rows[0]?.cnt ?? 0) < c.per_user_limit) {
          const rawDisc =
            c.discount_type === 'flat'
              ? Number(c.discount_value)
              : (itemTotal * Number(c.discount_value)) / 100;
          discountInr = c.max_discount_inr ? Math.min(rawDisc, Number(c.max_discount_inr)) : rawDisc;
          discountInr = Math.min(itemTotal, Math.round(discountInr * 100) / 100);
        } else {
          appliedCoupon = null;
        }
      } else {
        appliedCoupon = null;
      }
    }

    const deliveryFeeInr = items.length === 0 || itemTotal >= fees.freeDeliveryAboveInr ? 0 : fees.deliveryFeeInr;
    const smallCartFeeInr =
      items.length > 0 && itemTotal < fees.smallCartThresholdInr ? fees.smallCartFeeInr : 0;
    const handlingFeeInr = items.length > 0 ? fees.handlingFeeInr : 0;
    const grandTotalInr = Math.max(
      0,
      Math.round((itemTotal - discountInr + deliveryFeeInr + smallCartFeeInr + handlingFeeInr + tipInr) * 100) / 100,
    );

    return {
      warehouseId,
      items,
      removedNotices,
      priceChangedNotices,
      couponCode: appliedCoupon,
      bill: {
        itemTotalInr: Math.round(itemTotal * 100) / 100,
        discountInr,
        deliveryFeeInr,
        smallCartFeeInr,
        handlingFeeInr,
        tipInr,
        taxInr: 0,
        grandTotalInr,
        minOrderValueInr: fees.minOrderValueInr,
        freeDeliveryAboveInr: fees.freeDeliveryAboveInr,
        freeDeliveryRemainingInr: Math.max(0, Math.round((fees.freeDeliveryAboveInr - itemTotal) * 100) / 100),
      },
      ageRestrictedPresent,
    };
  }

  public async getCart(buyerId: string) {
    const pool = this.requirePool();
    const cRes = await pool.query<{ warehouse_id: string | null; coupon_code: string | null }>(
      `SELECT warehouse_id, coupon_code FROM carts WHERE buyer_id = $1`,
      [buyerId],
    );
    const c = cRes.rows[0];
    return this.computeCartSummary(pool, buyerId, c?.warehouse_id ?? null, c?.coupon_code ?? null);
  }

  public async putCart(
    buyerId: string,
    input: { warehouseId: string; couponCode?: string | null | undefined; items: Array<{ productId: string; qty: number }> },
  ) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const existing = await tx.query<{ id: string; warehouse_id: string | null }>(
        `SELECT id, warehouse_id FROM carts WHERE buyer_id = $1`,
        [buyerId],
      );
      let cartId = existing.rows[0]?.id;
      if (!cartId) {
        cartId = randomUUID();
        await tx.query(
          `INSERT INTO carts (id, buyer_id, warehouse_id, coupon_code) VALUES ($1,$2,$3,$4)`,
          [cartId, buyerId, input.warehouseId, input.couponCode ?? null],
        );
      } else {
        await tx.query(
          `UPDATE carts SET warehouse_id = $2, coupon_code = COALESCE($3, coupon_code), updated_at = NOW() WHERE id = $1`,
          [cartId, input.warehouseId, input.couponCode === undefined ? null : input.couponCode],
        );
      }

      await tx.query(`DELETE FROM cart_items WHERE cart_id = $1`, [cartId]);

      const positive = input.items.filter((i) => i.qty > 0);
      if (positive.length > 0) {
        const live = await this.queryLiveProducts(tx, input.warehouseId, {
          productIds: positive.map((i) => i.productId),
          limit: 100,
        });
        const liveMap = new Map(live.map((p) => [p.id, p]));
        for (const item of positive) {
          const p = liveMap.get(item.productId);
          if (!p) continue;
          const clampedQty = Math.min(item.qty, p.availableQty, p.maxOrderQty);
          if (clampedQty <= 0) continue;
          await tx.query(
            `INSERT INTO cart_items (id, cart_id, product_id, qty, unit_price_snapshot_inr)
             VALUES ($1,$2,$3,$4,$5)`,
            [randomUUID(), cartId, p.id, clampedQty, p.sellingPriceInr],
          );
        }
      }

      return this.computeCartSummary(tx, buyerId, input.warehouseId, input.couponCode ?? null);
    });
  }

  /** Atomic FEFO reservation for all lines of an order (sorted by productId to prevent deadlocks, NFR-03). */
  public async reserveOrderStockFefo(
    tx: SqlQueryable,
    warehouseId: string,
    orderId: string,
    lines: Array<{ lineId: string; productId: string; qty: number }>,
  ): Promise<boolean> {
    const sorted = [...lines].sort((a, b) => a.productId.localeCompare(b.productId));
    for (const line of sorted) {
      const balRes = await tx.query<{
        id: string;
        location_id: string;
        location_code: string;
        client_id: string;
        base_uom: string;
        batch_number: string | null;
        expiry_date: Date | string | null;
        on_hand_qty_base: string;
        reserved_qty_base: string;
        available_qty_base: string;
        pick_sequence: number | null;
      }>(
        `SELECT ib.id, ib.location_id, l.location_code, ib.client_id, ib.base_uom,
                ib.batch_number, ib.expiry_date, ib.on_hand_qty_base::text, ib.reserved_qty_base::text,
                (ib.on_hand_qty_base - ib.reserved_qty_base)::text AS available_qty_base, l.pick_sequence
         FROM inventory_balances ib
         JOIN locations l ON l.id = ib.location_id
         WHERE ib.warehouse_id = $1
           AND ib.product_id = $2
           AND ib.stock_state = 'available'
           AND (ib.on_hand_qty_base - ib.reserved_qty_base) > 0
           AND (ib.expiry_date IS NULL OR ib.expiry_date > CURRENT_DATE)
         ORDER BY ib.expiry_date ASC NULLS LAST, ib.created_at ASC
         FOR UPDATE OF ib`,
        [warehouseId, line.productId],
      );

      let remaining = line.qty;
      let firstLocId: string | null = null;
      let firstLocCode: string | null = null;
      let firstPickSeq: number | null = null;
      let firstBatch: string | null = null;
      let firstExpiry: Date | string | null = null;

      for (const bal of balRes.rows) {
        if (remaining <= 0) break;
        const avail = Math.floor(Number(bal.available_qty_base));
        if (avail <= 0) continue;
        const take = Math.min(remaining, avail);

        await tx.query(
          `UPDATE inventory_balances
           SET reserved_qty_base = reserved_qty_base + $2,
               last_movement_at = NOW(),
               updated_at = NOW()
           WHERE id = $1`,
          [bal.id, take],
        );

        const expStr = bal.expiry_date
          ? bal.expiry_date instanceof Date
            ? bal.expiry_date.toISOString().slice(0, 10)
            : String(bal.expiry_date).slice(0, 10)
          : null;
        const entryNum = `LED-${Date.now().toString().slice(-6)}-${randomUUID().slice(0, 6).toUpperCase()}`;
        await tx.query(
          `INSERT INTO inventory_ledger_entries (
             id, entry_number, warehouse_id, client_id, product_id, location_id, balance_id,
             base_uom, stock_state, batch_number, expiry_date, movement_type,
             qty_delta_base, balance_after_base, source_module, source_entity_type, source_entity_id,
             reason_code, actor_id, actor_role, created_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'available',$9,$10::date,'reservation_hold',$11,$12,'commerce','store_order',$13,'buyer_checkout',NULL,'buyer',NOW())`,
          [
            randomUUID(),
            entryNum,
            warehouseId,
            bal.client_id,
            line.productId,
            bal.location_id,
            bal.id,
            bal.base_uom,
            bal.batch_number,
            expStr,
            take,
            Math.max(0, avail - take),
            orderId,
          ],
        );

        // P05: Persist exact split-bin/lot allocation row so release & deduction match every reserved balance
        await tx.query(
          `INSERT INTO store_order_line_allocations (
             id, order_id, order_line_id, warehouse_id, balance_id, product_id,
             location_id, batch_number, expiry_date, reserved_qty
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::date,$10)`,
          [
            randomUUID(),
            orderId,
            line.lineId,
            warehouseId,
            bal.id,
            line.productId,
            bal.location_id,
            bal.batch_number,
            expStr,
            take,
          ],
        );

        if (!firstLocId) {
          firstLocId = bal.location_id;
          firstLocCode = bal.location_code;
          firstPickSeq = bal.pick_sequence;
          firstBatch = bal.batch_number;
          firstExpiry = bal.expiry_date;
        }
        remaining -= take;
      }

      if (remaining > 0) {
        return false;
      }

      await tx.query(
        `UPDATE store_order_lines
         SET location_id = $2, location_code = $3, pick_sequence = $4, batch_number = $5, expiry_date = $6::date
         WHERE id = $1`,
        [
          line.lineId,
          firstLocId,
          firstLocCode,
          firstPickSeq,
          firstBatch,
          firstExpiry ? (firstExpiry instanceof Date ? firstExpiry.toISOString().slice(0, 10) : String(firstExpiry).slice(0, 10)) : null,
        ],
      );
    }
    return true;
  }

  public async checkout(
    buyerId: string,
    idempotencyKey: string,
    input: {
      addressId: string;
      paymentMode: 'prepaid' | 'cod';
      tipInr: number;
      deliveryInstructions?: string | undefined;
      couponCode?: string | undefined;
      ageConfirmed: boolean;
    },
  ) {
    const pool = this.requirePool();
    if (!idempotencyKey || idempotencyKey.trim().length < 4) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Idempotency-Key header is required for checkout.',
      });
    }

    // B1: Gate unsupported prepaid BEFORE opening transaction, inserting order, or reserving stock
    // This implementation generates synthetic provider IDs. Never enable it with real keys.
    const prepaidEnabled = process.env.NODE_ENV === 'test' && process.env.ORBIT_LOCAL_MOCK === '1' && process.env.PREPAID_GATEWAY_ENABLED === 'true';
    if (input.paymentMode === 'prepaid' && !prepaidEnabled) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Online prepaid payment is not enabled for this merchant yet. Please select Cash on Delivery (COD).',
      });
    }

    return withTransaction(pool, async (tx) => {
      // AC-4.05: Idempotency check
      const existingOrder = await tx.query<{
        id: string;
        order_number: string;
        status: string;
        payment_mode: string;
        payment_status: string;
        total_inr: string;
      }>(
        `SELECT id, order_number, status, payment_mode, payment_status, total_inr::text
         FROM store_orders
         WHERE buyer_id = $1 AND idempotency_key = $2`,
        [buyerId, idempotencyKey],
      );
      if (existingOrder.rows[0]) {
        const eo = existingOrder.rows[0];
        const payRes = await tx.query<{ gateway_order_id: string }>(
          `SELECT gateway_order_id FROM payments WHERE order_id = $1 ORDER BY created_at DESC LIMIT 1`,
          [eo.id],
        );
        return {
          orderId: eo.id,
          orderNumber: eo.order_number,
          status: eo.status,
          paymentMode: eo.payment_mode,
          paymentStatus: eo.payment_status,
          grandTotalInr: Number(eo.total_inr),
          gatewayOrderId: payRes.rows[0]?.gateway_order_id ?? null,
          idempotentReplay: true,
        };
      }

      const addrRes = await tx.query<{
        id: string;
        label: string;
        flat_floor: string;
        landmark: string | null;
        address_line: string;
        pincode: string;
        city: string | null;
        lat: number;
        lng: number;
        receiver_name: string;
        receiver_phone: string;
      }>(`SELECT * FROM buyer_addresses WHERE id = $1 AND buyer_id = $2`, [input.addressId, buyerId]);
      const addr = addrRes.rows[0];
      if (!addr) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Delivery address not found.' });
      }

      const svc = await this.getServiceability({ lat: Number(addr.lat), lng: Number(addr.lng), pincode: addr.pincode });
      if (!svc.serviceable || !svc.store) {
        throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'Address is outside serviceable area.' });
      }
      if (svc.isPaused) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Store is currently paused${svc.pauseReason ? `: ${svc.pauseReason}` : '.'}`,
        });
      }

      const warehouseId = svc.store.storeId;
      const cart = await this.computeCartSummary(tx, buyerId, warehouseId, input.couponCode ?? null, input.tipInr);
      if (cart.items.length === 0) {
        throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'Your cart has no available items.' });
      }
      if (cart.bill.itemTotalInr < cart.bill.minOrderValueInr) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: `Minimum order value is Rs.${cart.bill.minOrderValueInr}.`,
        });
      }
      if (cart.ageRestrictedPresent && !input.ageConfirmed) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Age confirmation is required for age-restricted items.',
        });
      }

      const fees = await this.getPlatformFees(tx);
      if (input.paymentMode === 'cod') {
        if (!fees.codEnabled || cart.bill.grandTotalInr > fees.codMaxAmountInr) {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: `COD is unavailable for orders above Rs.${fees.codMaxAmountInr}.`,
          });
        }
        const refusedRes = await tx.query<{ cnt: string }>(
          `SELECT COUNT(*)::text AS cnt
           FROM store_orders
           WHERE buyer_id = $1 AND payment_mode = 'cod'
             AND status IN ('delivery_failed', 'returned_to_store')
             AND placed_at >= NOW() - INTERVAL '30 days'`,
          [buyerId],
        );
        if (Number(refusedRes.rows[0]?.cnt ?? 0) >= 2) {
          throw new AppError({
            statusCode: 403,
            code: 'PERMISSION_DENIED',
            message: 'COD is disabled due to 2 or more refused COD orders in the last 30 days.',
          });
        }
      }

      const orderId = randomUUID();
      const orderNumber = `ORD-${svc.store.code}-${Date.now().toString().slice(-6)}-${randomUUID().slice(0, 3).toUpperCase()}`;
      const otpPlain = String(randomInt(1000, 10000));
      const initialStatus = input.paymentMode === 'cod' ? 'new' : 'pending_payment';
      const paymentStatus = input.paymentMode === 'cod' ? 'cod_pending' : 'pending';

      await tx.query(
        `INSERT INTO store_orders (
           id, order_number, warehouse_id, buyer_id, buyer_first_name, delivery_area, delivery_address_summary,
           address_id, address_snapshot, status, payment_mode, payment_status,
           subtotal_inr, item_total_inr, discount_inr, delivery_fee_inr, small_cart_fee_inr,
           handling_fee_inr, tip_inr, tax_inr, total_inr, sla_target_minutes,
           idempotency_key, coupon_code, delivery_instructions, notes,
           delivery_otp_hash, delivery_otp_enc, payment_expires_at
         ) VALUES (
           $1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12,
           $13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,
           $29::timestamptz
         )`,
        [
          orderId,
          orderNumber,
          warehouseId,
          buyerId,
          addr.receiver_name.split(' ')[0] ?? 'Buyer',
          addr.city ?? addr.pincode,
          `${addr.flat_floor}, ${addr.address_line} (${addr.pincode})`,
          addr.id,
          JSON.stringify(addr),
          initialStatus,
          input.paymentMode,
          paymentStatus,
          cart.bill.itemTotalInr,
          cart.bill.itemTotalInr,
          cart.bill.discountInr,
          cart.bill.deliveryFeeInr,
          cart.bill.smallCartFeeInr,
          cart.bill.handlingFeeInr,
          cart.bill.tipInr,
          cart.bill.taxInr,
          cart.bill.grandTotalInr,
          svc.store.slaMinutes,
          idempotencyKey,
          cart.couponCode,
          input.deliveryInstructions ?? null,
          input.deliveryInstructions ?? null,
          hashOtp(otpPlain),
          encryptOtp(otpPlain, this.jwtSecret),
          input.paymentMode === 'prepaid' ? new Date(Date.now() + 10 * 60 * 1000).toISOString() : null,
        ],
      );

      const lineRecords: Array<{ lineId: string; productId: string; qty: number }> = [];
      for (const item of cart.items) {
        const pInfo = await tx.query<{
          client_id: string;
          sku_code: string;
          storage_condition: string;
          category_id: string | null;
        }>(`SELECT client_id, sku_code, storage_condition, category_id FROM products WHERE id = $1`, [item.productId]);
        const prod = pInfo.rows[0]!;

        // Resolve locked commission % (BRL-C.02)
        const commRes = await tx.query<{ pct: string }>(
          `SELECT COALESCE(
             (SELECT ccr.commission_pct FROM contract_commission_rates ccr
              JOIN client_contracts cc ON cc.id = ccr.contract_id
              WHERE cc.client_id = $1 AND cc.status = 'active' AND ccr.category_id = $2
              ORDER BY cc.version DESC LIMIT 1),
             (SELECT cd.commission_pct FROM commission_defaults cd WHERE cd.category_id = $2 ORDER BY cd.effective_from DESC LIMIT 1),
             10.00
           )::text AS pct`,
          [prod.client_id, prod.category_id],
        );
        const commPct = Number(commRes.rows[0]?.pct ?? 10);
        const commAmt = Math.round(item.lineTotalInr * (commPct / 100) * 100) / 100;
        const lineId = randomUUID();

        await tx.query(
          `INSERT INTO store_order_lines (
             id, order_id, client_id, product_id, sku_code, product_name, storage_condition,
             qty_ordered, unit_price_inr, mrp_inr, commission_pct, commission_amount_inr, status
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'pending')`,
          [
            lineId,
            orderId,
            prod.client_id,
            item.productId,
            prod.sku_code,
            item.name,
            prod.storage_condition,
            item.qty,
            item.unitPriceInr,
            item.mrpInr,
            commPct,
            commAmt,
          ],
        );
        lineRecords.push({ lineId, productId: item.productId, qty: item.qty });
      }

      if (input.paymentMode === 'cod') {
        const reserved = await this.reserveOrderStockFefo(tx, warehouseId, orderId, lineRecords);
        if (!reserved) {
          throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'One or more items just went out of stock.' });
        }
        await tx.query(
          `INSERT INTO order_status_events (id, order_id, from_status, to_status, actor_type, actor_id, note)
           VALUES ($1,$2,NULL,'new','buyer',$3,'COD order placed')`,
          [randomUUID(), orderId, buyerId],
        );
        await tx.query(`DELETE FROM cart_items WHERE cart_id IN (SELECT id FROM carts WHERE buyer_id = $1)`, [buyerId]);
        storeOrderBus.emit(`store:${warehouseId}`, { type: 'order.created', orderId, orderNumber });
        return {
          orderId,
          orderNumber,
          status: 'new',
          paymentMode: 'cod',
          paymentStatus: 'cod_pending',
          grandTotalInr: cart.bill.grandTotalInr,
          gatewayOrderId: null,
          idempotentReplay: false,
        };
      }

      const gatewayOrderId = `order_rzp_${randomUUID().replace(/-/g, '').slice(0, 14)}`;
      await tx.query(
        `INSERT INTO payments (id, order_id, buyer_id, gateway, gateway_order_id, amount_inr, status)
         VALUES ($1,$2,$3,'razorpay',$4,$5,'created')`,
        [randomUUID(), orderId, buyerId, gatewayOrderId, cart.bill.grandTotalInr],
      );
      await tx.query(
        `INSERT INTO order_status_events (id, order_id, from_status, to_status, actor_type, actor_id, note)
         VALUES ($1,$2,NULL,'pending_payment','buyer',$3,'Awaiting Razorpay payment')`,
        [randomUUID(), orderId, buyerId],
      );

      return {
        orderId,
        orderNumber,
        status: 'pending_payment',
        paymentMode: 'prepaid',
        paymentStatus: 'pending',
        grandTotalInr: cart.bill.grandTotalInr,
        gatewayOrderId,
        idempotentReplay: false,
      };
    });
  }

  public async listBuyerOrders(buyerId: string) {
    const pool = this.requirePool();
    const res = await pool.query<{
      id: string;
      order_number: string;
      status: string;
      payment_mode: string;
      payment_status: string;
      total_inr: string;
      sla_target_minutes: number;
      placed_at: Date | string;
      delivered_at: Date | string | null;
      item_count: string;
    }>(
      `SELECT o.id, o.order_number, o.status, o.payment_mode, o.payment_status, o.total_inr::text,
              o.sla_target_minutes, o.placed_at, o.delivered_at,
              (SELECT COALESCE(SUM(qty_ordered), 0)::text FROM store_order_lines WHERE order_id = o.id) AS item_count
       FROM store_orders o
       WHERE o.buyer_id = $1
       ORDER BY o.placed_at DESC
       LIMIT 50`,
      [buyerId],
    );
    return res.rows.map((r) => ({
      id: r.id,
      orderNumber: r.order_number,
      status: r.status,
      paymentMode: r.payment_mode,
      paymentStatus: r.payment_status,
      grandTotalInr: Number(r.total_inr),
      slaTargetMinutes: r.sla_target_minutes,
      itemCount: Number(r.item_count),
      placedAt: toIso(r.placed_at)!,
      deliveredAt: toIso(r.delivered_at),
    }));
  }

  public async getBuyerOrder(buyerId: string, orderId: string) {
    const pool = this.requirePool();
    const oRes = await pool.query<{
      id: string;
      order_number: string;
      warehouse_id: string;
      status: string;
      payment_mode: string;
      payment_status: string;
      item_total_inr: string;
      discount_inr: string;
      delivery_fee_inr: string;
      small_cart_fee_inr: string;
      handling_fee_inr: string;
      tip_inr: string;
      total_inr: string;
      sla_target_minutes: number;
      delivery_address_summary: string | null;
      address_snapshot: Record<string, unknown> | null;
      delivery_otp_enc: string | null;
      assigned_rider_id: string | null;
      placed_at: Date | string;
      delivered_at: Date | string | null;
      rating_stars: number | null;
    }>(
      `SELECT id, order_number, warehouse_id, status, payment_mode, payment_status,
              item_total_inr::text, discount_inr::text, delivery_fee_inr::text,
              small_cart_fee_inr::text, handling_fee_inr::text, tip_inr::text, total_inr::text,
              sla_target_minutes, delivery_address_summary, address_snapshot, delivery_otp_enc,
              assigned_rider_id, placed_at, delivered_at, rating_stars
       FROM store_orders
       WHERE id = $1 AND buyer_id = $2`,
      [orderId, buyerId],
    );
    const o = oRes.rows[0];
    if (!o) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Order not found.' });

    const [linesRes, eventsRes, riderRes, subsRes] = await Promise.all([
      pool.query<{
        id: string;
        product_id: string;
        product_name: string;
        qty_ordered: number;
        unit_price_inr: string;
        status: string;
      }>(
        `SELECT id, product_id, product_name, qty_ordered, unit_price_inr::text, status
         FROM store_order_lines WHERE order_id = $1`,
        [orderId],
      ),
      pool.query<{ to_status: string; note: string | null; created_at: Date | string }>(
        `SELECT to_status, note, created_at FROM order_status_events WHERE order_id = $1 ORDER BY created_at ASC`,
        [orderId],
      ),
      o.assigned_rider_id
        ? pool.query<{ full_name: string; phone: string | null; current_lat: number | null; current_lng: number | null; last_ping_at: Date | string | null }>(
            `SELECT full_name, phone, current_lat, current_lng, last_ping_at FROM riders WHERE id = $1`,
            [o.assigned_rider_id],
          )
        : Promise.resolve({ rows: [] as Array<{ full_name: string; phone: string | null; current_lat: number | null; current_lng: number | null; last_ping_at: Date | string | null }> }),
      pool.query<{
        id: string;
        order_line_id: string;
        status: string;
        expires_at: Date | string;
        original_name: string;
        suggested_name: string | null;
        suggested_price: string | null;
      }>(
        `SELECT sr.id, sr.order_line_id, sr.status, sr.expires_at,
                op.name AS original_name,
                sp.name AS suggested_name,
                sp.selling_price::text AS suggested_price
         FROM substitution_requests sr
         JOIN products op ON op.id = sr.original_product_id
         LEFT JOIN products sp ON sp.id = sr.suggested_product_id
         WHERE sr.order_id = $1
         ORDER BY sr.created_at DESC`,
        [orderId],
      ),
    ]);

    const r = riderRes.rows[0];
    const destLat = typeof o.address_snapshot?.lat === 'number' ? o.address_snapshot.lat : null;
    const destLng = typeof o.address_snapshot?.lng === 'number' ? o.address_snapshot.lng : null;
    const riderDistKm =
      r && r.current_lat !== null && r.current_lng !== null && destLat !== null && destLng !== null
        ? Math.round(haversineKm(Number(r.current_lat), Number(r.current_lng), destLat, destLng) * 100) / 100
        : null;
    const riderEtaMin =
      riderDistKm !== null ? Math.max(1, Math.ceil((riderDistKm / 22) * 60)) : null;

    return {
      id: o.id,
      orderNumber: o.order_number,
      status: o.status,
      paymentMode: o.payment_mode,
      paymentStatus: o.payment_status,
      bill: {
        itemTotalInr: Number(o.item_total_inr),
        discountInr: Number(o.discount_inr),
        deliveryFeeInr: Number(o.delivery_fee_inr),
        smallCartFeeInr: Number(o.small_cart_fee_inr),
        handlingFeeInr: Number(o.handling_fee_inr),
        tipInr: Number(o.tip_inr),
        grandTotalInr: Number(o.total_inr),
      },
      slaTargetMinutes: o.sla_target_minutes,
      deliveryAddressSummary: o.delivery_address_summary,
      addressSnapshot: o.address_snapshot,
      deliveryOtp: decryptOtp(o.delivery_otp_enc, this.jwtSecret),
      rider: r
        ? {
            firstName: r.full_name.split(' ')[0] ?? r.full_name,
            phone: r.phone ?? null,
            lat: r.current_lat,
            lng: r.current_lng,
            distanceKm: riderDistKm,
            etaMinutes: riderEtaMin,
            lastPingAt: toIso(r.last_ping_at),
          }
        : null,
      substitutions: subsRes.rows.map((s) => ({
        id: s.id,
        orderLineId: s.order_line_id,
        originalName: s.original_name,
        suggestedName: s.suggested_name,
        suggestedPriceInr: s.suggested_price != null ? Number(s.suggested_price) : null,
        status: s.status,
        expiresAt: toIso(s.expires_at)!,
      })),
      lines: linesRes.rows.map((l) => ({
        id: l.id,
        productId: l.product_id,
        name: l.product_name,
        qty: l.qty_ordered,
        unitPriceInr: Number(l.unit_price_inr),
        status: l.status,
      })),
      timeline: eventsRes.rows.map((e) => ({
        status: e.to_status,
        note: e.note,
        at: toIso(e.created_at)!,
      })),
      placedAt: toIso(o.placed_at)!,
      deliveredAt: toIso(o.delivered_at),
      ratingStars: o.rating_stars,
    };
  }

  public async cancelBuyerOrder(buyerId: string, orderId: string, reason: string) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const oRes = await tx.query<{
        id: string;
        warehouse_id: string;
        status: string;
        payment_mode: string;
        payment_status: string;
        total_inr: string;
      }>(
        `SELECT id, warehouse_id, status, payment_mode, payment_status, total_inr::text
         FROM store_orders WHERE id = $1 AND buyer_id = $2 FOR UPDATE`,
        [orderId, buyerId],
      );
      const o = oRes.rows[0];
      if (!o) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Order not found.' });
      if (!['pending_payment', 'new', 'picking', 'packing'].includes(o.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Order can no longer be cancelled after packing.',
        });
      }

      // Release reserved stock if any
      const ledgerRes = await tx.query<{
        balance_id: string | null;
        qty_delta_base: string;
      }>(
        `SELECT balance_id, qty_delta_base::text
         FROM inventory_ledger_entries
         WHERE source_entity_type = 'store_order' AND source_entity_id = $1 AND movement_type = 'reservation_hold'`,
        [orderId],
      );
      for (const l of ledgerRes.rows) {
        if (!l.balance_id) continue;
        const qty = Number(l.qty_delta_base);
        await tx.query(
          `UPDATE inventory_balances
           SET reserved_qty_base = GREATEST(0, reserved_qty_base - $2),
               updated_at = NOW()
           WHERE id = $1`,
          [l.balance_id, qty],
        );
      }

      await tx.query(
        `UPDATE store_orders SET status = 'cancelled', cancel_reason = $2, cancelled_at = NOW(), updated_at = NOW() WHERE id = $1`,
        [orderId, reason],
      );
      await tx.query(
        `INSERT INTO order_status_events (id, order_id, from_status, to_status, actor_type, actor_id, note)
         VALUES ($1,$2,$3,'cancelled','buyer',$4,$5)`,
        [randomUUID(), orderId, o.status, buyerId, reason],
      );

      if (o.payment_mode === 'prepaid' && o.payment_status === 'paid') {
        // P11: Record honest pending refund obligation until payment provider confirms refund
        await tx.query(
          `INSERT INTO refunds (id, order_id, buyer_id, amount_inr, reason, mode, status)
           VALUES ($1,$2,$3,$4,$5,'source','pending')`,
          [randomUUID(), orderId, buyerId, Number(o.total_inr), reason],
        );
        await tx.query(`UPDATE store_orders SET payment_status = 'refund_pending' WHERE id = $1`, [orderId]);
      }

      storeOrderBus.emit(`store:${o.warehouse_id}`, { type: 'order.cancelled', orderId });
      buyerOrderBus.emit(`order:${orderId}`, { type: 'order.status', orderId, status: 'cancelled' });
      return { orderId, status: 'cancelled' };
    });
  }

  /** FR-4.41 / AC-4.07: Report missing/wrong/damaged/expired item within 48h; auto-refund <= Rs.150 to wallet. */
  public async reportIssue(
    buyerId: string,
    orderId: string,
    input: {
      orderLineId?: string | undefined;
      issueType: 'missing' | 'wrong' | 'damaged' | 'expired';
      description: string;
      photoFileId?: string | undefined;
      claimAmountInr?: number | undefined;
    },
  ) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const oRes = await tx.query<{ id: string; warehouse_id: string; status: string; delivered_at: Date | string | null; total_inr: string }>(
        `SELECT id, warehouse_id, status, delivered_at, total_inr::text
         FROM store_orders WHERE id = $1 AND buyer_id = $2`,
        [orderId, buyerId],
      );
      const o = oRes.rows[0];
      if (!o || o.status !== 'delivered') {
        throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'Issues can only be reported on delivered orders.' });
      }
      if (o.delivered_at && Date.now() - new Date(o.delivered_at).getTime() > 48 * 3600 * 1000) {
        throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: '48-hour reporting window has expired.' });
      }

      let amount = input.claimAmountInr ?? 0;
      if (!amount && input.orderLineId) {
        const lRes = await tx.query<{ unit_price_inr: string; qty_ordered: number }>(
          `SELECT unit_price_inr::text, qty_ordered FROM store_order_lines WHERE id = $1 AND order_id = $2`,
          [input.orderLineId, orderId],
        );
        if (lRes.rows[0]) {
          amount = Number(lRes.rows[0].unit_price_inr) * lRes.rows[0].qty_ordered;
        }
      }
      if (!amount) amount = Math.min(Number(o.total_inr), 150);

      const autoRefund = amount > 0 && amount <= 150;
      const issueId = randomUUID();
      await tx.query(
        `INSERT INTO buyer_issues (
           id, order_id, order_line_id, buyer_id, issue_type, description, photo_file_id, amount_inr, status, resolution_note
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          issueId,
          orderId,
          input.orderLineId ?? null,
          buyerId,
          input.issueType,
          input.description,
          input.photoFileId ?? null,
          amount,
          autoRefund ? 'auto_refunded' : 'open',
          autoRefund ? 'Instant wallet refund <= Rs.150' : 'Pending support review',
        ],
      );

      if (autoRefund) {
        await tx.query(
          `INSERT INTO wallets (buyer_id, balance_inr, updated_at)
           VALUES ($1, $2, NOW())
           ON CONFLICT (buyer_id) DO UPDATE
             SET balance_inr = wallets.balance_inr + EXCLUDED.balance_inr,
                 updated_at = NOW()`,
          [buyerId, amount],
        );
        const wRes = await tx.query<{ balance_inr: string }>(`SELECT balance_inr::text FROM wallets WHERE buyer_id = $1`, [buyerId]);
        await tx.query(
          `INSERT INTO wallet_ledger (id, buyer_id, tx_type, amount_inr, balance_after_inr, reference_type, reference_id, description)
           VALUES ($1,$2,'credit',$3,$4,'buyer_issue',$5,$6)`,
          [randomUUID(), buyerId, amount, Number(wRes.rows[0]!.balance_inr), issueId, `Instant refund for ${input.issueType} item`],
        );
        await tx.query(
          `INSERT INTO refunds (id, order_id, buyer_id, amount_inr, reason, mode, status)
           VALUES ($1,$2,$3,$4,$5,'wallet','processed')`,
          [randomUUID(), orderId, buyerId, amount, input.description],
        );
      }

      storeOrderBus.emit(`store:${o.warehouse_id}`, { type: 'order.issue_reported', orderId, issueId, issueType: input.issueType });
      return { issueId, status: autoRefund ? 'auto_refunded' : 'open', refundedAmountInr: autoRefund ? amount : 0 };
    });
  }

  public async rateOrder(
    buyerId: string,
    orderId: string,
    input: { stars: number; tags: string[]; comment?: string | undefined },
  ) {
    const pool = this.requirePool();
    const res = await pool.query(
      `UPDATE store_orders
       SET rating_stars = $3, rating_tags = $4::text[], rating_comment = $5, rated_at = NOW(), updated_at = NOW()
       WHERE id = $1 AND buyer_id = $2 AND status = 'delivered'
       RETURNING id`,
      [orderId, buyerId, input.stars, input.tags, input.comment ?? null],
    );
    if (!res.rows[0]) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Delivered order not found.' });
    }
    return { orderId, ratingStars: input.stars };
  }

  public async respondSubstitution(buyerId: string, orderId: string, subId: string, decision: 'accept' | 'reject') {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const sRes = await tx.query<{ id: string; order_line_id: string; suggested_product_id: string | null }>(
        `SELECT sr.id, sr.order_line_id, sr.suggested_product_id
         FROM substitution_requests sr
         JOIN store_orders o ON o.id = sr.order_id
         WHERE sr.id = $1 AND sr.order_id = $2 AND o.buyer_id = $3 AND sr.status = 'pending'`,
        [subId, orderId, buyerId],
      );
      const sub = sRes.rows[0];
      if (!sub) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Pending substitution request not found.' });
      const nextStatus = decision === 'accept' ? 'accepted' : 'rejected';
      await tx.query(`UPDATE substitution_requests SET status = $2, resolved_at = NOW() WHERE id = $1`, [subId, nextStatus]);
      await tx.query(
        `UPDATE store_order_lines
         SET status = $2, substitute_product_id = $3, updated_at = NOW()
         WHERE id = $1`,
        [sub.order_line_id, decision === 'accept' ? 'substituted' : 'cancelled', decision === 'accept' ? sub.suggested_product_id : null],
      );
      return { substitutionId: subId, status: nextStatus };
    });
  }
}

import { randomUUID } from 'node:crypto';
import { withTransaction, type DbPool } from '../../db/connection.js';
import { AppError } from '../../utils/errors.js';

function toIso(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

export class BuyersService {
  constructor(private readonly pool: DbPool | null) {}

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({ statusCode: 503, code: 'SERVICE_UNAVAILABLE', message: 'Database is not configured.' });
    }
    return this.pool;
  }

  public async getProfile(buyerId: string) {
    const pool = this.requirePool();
    const res = await pool.query<{
      id: string;
      phone_masked: string;
      name: string | null;
      email: string | null;
      status: string;
      preferred_language: string;
      notify_push: boolean;
      notify_sms: boolean;
      deletion_requested_at: Date | string | null;
      deletion_scheduled_for: Date | string | null;
      created_at: Date | string;
    }>(
      `SELECT id, phone_masked, name, email, status, preferred_language, notify_push, notify_sms,
              deletion_requested_at, deletion_scheduled_for, created_at
       FROM buyers WHERE id = $1`,
      [buyerId],
    );
    const b = res.rows[0];
    if (!b) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Buyer not found.' });
    return {
      id: b.id,
      phoneMasked: b.phone_masked,
      name: b.name,
      email: b.email,
      status: b.status,
      preferredLanguage: b.preferred_language as 'en' | 'hi',
      notifyPush: b.notify_push,
      notifySms: b.notify_sms,
      deletionRequestedAt: toIso(b.deletion_requested_at),
      deletionScheduledFor: toIso(b.deletion_scheduled_for),
      createdAt: toIso(b.created_at)!,
    };
  }

  public async updateProfile(
    buyerId: string,
    input: {
      name?: string | undefined;
      email?: string | undefined;
      preferredLanguage?: 'en' | 'hi' | undefined;
      notifyPush?: boolean | undefined;
      notifySms?: boolean | undefined;
    },
  ) {
    const pool = this.requirePool();
    await pool.query(
      `UPDATE buyers
       SET name = COALESCE($2, name),
           email = COALESCE($3, email),
           preferred_language = COALESCE($4, preferred_language),
           notify_push = COALESCE($5, notify_push),
           notify_sms = COALESCE($6, notify_sms),
           updated_at = NOW()
       WHERE id = $1`,
      [
        buyerId,
        input.name ?? null,
        input.email ?? null,
        input.preferredLanguage ?? null,
        input.notifyPush ?? null,
        input.notifySms ?? null,
      ],
    );
    return this.getProfile(buyerId);
  }

  public async listAddresses(buyerId: string) {
    const pool = this.requirePool();
    const res = await pool.query<{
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
      is_default: boolean;
      created_at: Date | string;
    }>(
      `SELECT id, label, flat_floor, landmark, address_line, pincode, city, lat, lng,
              receiver_name, receiver_phone, is_default, created_at
       FROM buyer_addresses
       WHERE buyer_id = $1
       ORDER BY is_default DESC, created_at DESC`,
      [buyerId],
    );
    return res.rows.map((r) => ({
      id: r.id,
      label: r.label,
      flatFloor: r.flat_floor,
      landmark: r.landmark,
      addressLine: r.address_line,
      pincode: r.pincode,
      city: r.city,
      lat: Number(r.lat),
      lng: Number(r.lng),
      receiverName: r.receiver_name,
      receiverPhone: r.receiver_phone,
      isDefault: r.is_default,
      createdAt: toIso(r.created_at)!,
    }));
  }

  public async createAddress(
    buyerId: string,
    input: {
      label: 'Home' | 'Work' | 'Other';
      flatFloor: string;
      landmark?: string | undefined;
      addressLine: string;
      pincode: string;
      city?: string | undefined;
      lat: number;
      lng: number;
      receiverName: string;
      receiverPhone: string;
      isDefault: boolean;
    },
  ) {
    const pool = this.requirePool();
    const id = randomUUID();
    await withTransaction(pool, async (tx) => {
      if (input.isDefault) {
        await tx.query(`UPDATE buyer_addresses SET is_default = false WHERE buyer_id = $1`, [buyerId]);
      }
      await tx.query(
        `INSERT INTO buyer_addresses (
           id, buyer_id, label, flat_floor, landmark, address_line, pincode, city,
           lat, lng, receiver_name, receiver_phone, is_default
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [
          id,
          buyerId,
          input.label,
          input.flatFloor,
          input.landmark ?? null,
          input.addressLine,
          input.pincode,
          input.city ?? null,
          input.lat,
          input.lng,
          input.receiverName,
          input.receiverPhone,
          input.isDefault,
        ],
      );
    });
    const list = await this.listAddresses(buyerId);
    return list.find((a) => a.id === id) ?? list[0]!;
  }

  public async updateAddress(
    buyerId: string,
    addressId: string,
    input: {
      label?: 'Home' | 'Work' | 'Other' | undefined;
      flatFloor?: string | undefined;
      landmark?: string | undefined;
      addressLine?: string | undefined;
      pincode?: string | undefined;
      city?: string | undefined;
      lat?: number | undefined;
      lng?: number | undefined;
      receiverName?: string | undefined;
      receiverPhone?: string | undefined;
      isDefault?: boolean | undefined;
    },
  ) {
    const pool = this.requirePool();
    await withTransaction(pool, async (tx) => {
      const existing = await tx.query<{ id: string }>(
        `SELECT id FROM buyer_addresses WHERE id = $1 AND buyer_id = $2`,
        [addressId, buyerId],
      );
      if (!existing.rows[0]) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Address not found.' });
      }
      if (input.isDefault) {
        await tx.query(`UPDATE buyer_addresses SET is_default = false WHERE buyer_id = $1`, [buyerId]);
      }
      await tx.query(
        `UPDATE buyer_addresses
         SET label = COALESCE($3, label),
             flat_floor = COALESCE($4, flat_floor),
             landmark = COALESCE($5, landmark),
             address_line = COALESCE($6, address_line),
             pincode = COALESCE($7, pincode),
             city = COALESCE($8, city),
             lat = COALESCE($9, lat),
             lng = COALESCE($10, lng),
             receiver_name = COALESCE($11, receiver_name),
             receiver_phone = COALESCE($12, receiver_phone),
             is_default = COALESCE($13, is_default),
             updated_at = NOW()
         WHERE id = $1 AND buyer_id = $2`,
        [
          addressId,
          buyerId,
          input.label ?? null,
          input.flatFloor ?? null,
          input.landmark ?? null,
          input.addressLine ?? null,
          input.pincode ?? null,
          input.city ?? null,
          input.lat ?? null,
          input.lng ?? null,
          input.receiverName ?? null,
          input.receiverPhone ?? null,
          input.isDefault ?? null,
        ],
      );
    });
    const list = await this.listAddresses(buyerId);
    return list.find((a) => a.id === addressId)!;
  }

  public async deleteAddress(buyerId: string, addressId: string) {
    const pool = this.requirePool();
    const res = await pool.query(`DELETE FROM buyer_addresses WHERE id = $1 AND buyer_id = $2 RETURNING id`, [
      addressId,
      buyerId,
    ]);
    if (!res.rows[0]) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Address not found.' });
    }
    return { deleted: true, id: addressId };
  }

  public async getWallet(buyerId: string) {
    const pool = this.requirePool();
    const [wRes, lRes] = await Promise.all([
      pool.query<{ balance_inr: string; updated_at: Date | string }>(
        `SELECT balance_inr::text, updated_at FROM wallets WHERE buyer_id = $1`,
        [buyerId],
      ),
      pool.query<{
        id: string;
        tx_type: string;
        amount_inr: string;
        balance_after_inr: string;
        reference_type: string;
        reference_id: string | null;
        description: string;
        created_at: Date | string;
      }>(
        `SELECT id, tx_type, amount_inr::text, balance_after_inr::text, reference_type, reference_id, description, created_at
         FROM wallet_ledger
         WHERE buyer_id = $1
         ORDER BY created_at DESC
         LIMIT 50`,
        [buyerId],
      ),
    ]);
    return {
      balanceInr: Number(wRes.rows[0]?.balance_inr ?? 0),
      updatedAt: toIso(wRes.rows[0]?.updated_at) ?? new Date().toISOString(),
      ledger: lRes.rows.map((r) => ({
        id: r.id,
        txType: r.tx_type as 'credit' | 'debit',
        amountInr: Number(r.amount_inr),
        balanceAfterInr: Number(r.balance_after_inr),
        referenceType: r.reference_type,
        referenceId: r.reference_id,
        description: r.description,
        createdAt: toIso(r.created_at)!,
      })),
    };
  }

  /** FR-4.45 / AC-4.08: DPDP account deletion — immediate if no open orders/refunds, else scheduled. */
  public async requestAccountDeletion(buyerId: string) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const openRes = await tx.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM store_orders
         WHERE buyer_id = $1
           AND status IN ('pending_payment', 'new', 'picking', 'packing', 'ready_for_dispatch', 'out_for_delivery')`,
        [buyerId],
      );
      const openOrders = Number(openRes.rows[0]?.cnt ?? 0);

      if (openOrders === 0) {
        await tx.query(
          `UPDATE buyers
           SET status = 'deleted',
               name = 'Deleted User',
               email = NULL,
               phone_masked = '******0000',
               phone_enc = 'deleted',
               deletion_requested_at = COALESCE(deletion_requested_at, NOW()),
               deletion_scheduled_for = NOW(),
               updated_at = NOW()
           WHERE id = $1`,
          [buyerId],
        );
        await tx.query(`DELETE FROM buyer_addresses WHERE buyer_id = $1`, [buyerId]);
        await tx.query(
          `UPDATE refresh_tokens SET revoked_at = NOW() WHERE subject_id = $1 AND role = 'buyer' AND revoked_at IS NULL`,
          [buyerId],
        );
        return { status: 'deleted', openOrders: 0, scheduledFor: new Date().toISOString() };
      }

      const scheduledFor = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      await tx.query(
        `UPDATE buyers
         SET status = 'deletion_pending',
             deletion_requested_at = NOW(),
             deletion_scheduled_for = $2::timestamptz,
             updated_at = NOW()
         WHERE id = $1`,
        [buyerId, scheduledFor],
      );
      return {
        status: 'deletion_pending',
        openOrders,
        scheduledFor,
        message: 'Deletion is scheduled after your open orders close.',
      };
    });
  }

  public async listWishlist(buyerId: string) {
    const pool = this.requirePool();
    const res = await pool.query<{
      id: string;
      sku_code: string;
      name: string;
      brand: string | null;
      pack_size: string | null;
      mrp: string;
      selling_price: string;
      image_urls: string[] | null;
      veg_flag: 'veg' | 'non_veg' | 'na';
      storage_condition: string;
      category_id: string | null;
    }>(
      `SELECT p.id, p.sku_code, p.name, p.brand, p.pack_size,
              p.mrp::text, p.selling_price::text, p.image_urls, p.veg_flag,
              p.storage_condition, p.category_id
       FROM buyer_wishlists bw
       JOIN products p ON p.id = bw.product_id
       WHERE bw.buyer_id = $1
       ORDER BY bw.created_at DESC`,
      [buyerId],
    );
    return res.rows.map((p) => {
      const mrp = Number(p.mrp);
      const price = Number(p.selling_price);
      return {
        id: p.id,
        skuCode: p.sku_code,
        name: p.name,
        brand: p.brand,
        packSize: p.pack_size,
        mrpInr: mrp,
        sellingPriceInr: price,
        discountPct: mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0,
        images: Array.isArray(p.image_urls) ? p.image_urls : [],
        vegFlag: p.veg_flag,
        storageCondition: p.storage_condition,
        maxOrderQty: 20,
        categoryId: p.category_id,
        categoryName: null,
        ageRestricted: false,
        availableQty: 10,
        lowStockLabel: null,
      };
    });
  }

  public async toggleWishlist(buyerId: string, productId: string) {
    const pool = this.requirePool();
    const existing = await pool.query<{ product_id: string }>(
      `SELECT product_id FROM buyer_wishlists WHERE buyer_id = $1 AND product_id = $2`,
      [buyerId, productId],
    );
    let wishlisted: boolean;
    if (existing.rows[0]) {
      await pool.query(`DELETE FROM buyer_wishlists WHERE buyer_id = $1 AND product_id = $2`, [buyerId, productId]);
      wishlisted = false;
    } else {
      await pool.query(
        `INSERT INTO buyer_wishlists (buyer_id, product_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [buyerId, productId],
      );
      wishlisted = true;
    }
    const items = await this.listWishlist(buyerId);
    return { wishlisted, items };
  }

  public async listProductReviews(productId: string) {
    const pool = this.requirePool();
    const res = await pool.query<{
      id: string;
      author_name: string;
      rating: number;
      comment: string;
      created_at: Date | string;
    }>(
      `SELECT id, author_name, rating, comment, created_at
       FROM buyer_product_reviews
       WHERE product_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [productId],
    );
    return res.rows.map((r) => ({
      id: r.id,
      author: r.author_name,
      rating: r.rating,
      comment: r.comment,
      createdAt: toIso(r.created_at)!,
    }));
  }

  public async addProductReview(buyerId: string, productId: string, input: { rating: number; comment: string }) {
    const pool = this.requirePool();
    const profRes = await pool.query<{ name: string | null }>(`SELECT name FROM buyers WHERE id = $1`, [buyerId]);
    const authorName = profRes.rows[0]?.name?.trim() || 'ORBIT Buyer';
    const id = randomUUID();
    await pool.query(
      `INSERT INTO buyer_product_reviews (id, product_id, buyer_id, author_name, rating, comment)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, productId, buyerId, authorName, input.rating, input.comment.trim()],
    );
    return this.listProductReviews(productId);
  }

  public async listSupportTickets(buyerId: string) {
    const pool = this.requirePool();
    const res = await pool.query<{
      ticket_number: string;
      category: string;
      subject: string;
      description: string;
      order_id: string | null;
      status: 'Open' | 'In Review' | 'Resolved';
      messages_json: Array<{ sender: 'user' | 'support'; text: string; at: string }>;
      created_at: Date | string;
    }>(
      `SELECT ticket_number, category, subject, description, order_id, status, messages_json, created_at
       FROM buyer_support_tickets
       WHERE buyer_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [buyerId],
    );
    return res.rows.map((t) => ({
      id: t.ticket_number,
      category: t.category,
      subject: t.subject,
      description: t.description,
      ...(t.order_id ? { orderId: t.order_id } : {}),
      status: t.status,
      createdAt: toIso(t.created_at)!,
      messages: Array.isArray(t.messages_json) ? t.messages_json : [],
    }));
  }

  public async createSupportTicket(
    buyerId: string,
    input: { category: string; subject: string; description: string; orderId?: string | undefined },
  ) {
    const pool = this.requirePool();
    const id = randomUUID();
    const ticketNumber = `TKT-${Math.floor(100000 + Math.random() * 900000)}`;
    const now = new Date().toISOString();
    const messages = [
      { sender: 'user', text: input.description.trim(), at: now },
      {
        sender: 'support',
        text: 'Thanks for reaching out! Our Indore support desk has received your request and will respond shortly.',
        at: now,
      },
    ];
    await pool.query(
      `INSERT INTO buyer_support_tickets (id, ticket_number, buyer_id, order_id, category, subject, description, status, messages_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'Open', $8::jsonb)`,
      [id, ticketNumber, buyerId, input.orderId ?? null, input.category, input.subject.trim(), input.description.trim(), JSON.stringify(messages)],
    );
    return this.listSupportTickets(buyerId);
  }

  public async listNotifications(buyerId: string) {
    const pool = this.requirePool();
    const res = await pool.query<{
      id: string;
      category: 'orders' | 'payments' | 'offers' | 'rewards' | 'account';
      title: string;
      body: string;
      target_order_id: string | null;
      is_read: boolean;
      created_at: Date | string;
    }>(
      `SELECT id, category, title, body, target_order_id, is_read, created_at
       FROM buyer_notifications
       WHERE buyer_id = $1
       ORDER BY created_at DESC
       LIMIT 40`,
      [buyerId],
    );
    return res.rows.map((n) => ({
      id: n.id,
      category: n.category,
      title: n.title,
      body: n.body,
      read: n.is_read,
      ...(n.target_order_id ? { targetOrderId: n.target_order_id } : {}),
      createdAt: toIso(n.created_at)!,
    }));
  }

  public async markNotificationRead(buyerId: string, id: string) {
    const pool = this.requirePool();
    await pool.query(`UPDATE buyer_notifications SET is_read = true WHERE id = $1 AND buyer_id = $2`, [id, buyerId]);
    return this.listNotifications(buyerId);
  }

  public async markAllNotificationsRead(buyerId: string) {
    const pool = this.requirePool();
    await pool.query(`UPDATE buyer_notifications SET is_read = true WHERE buyer_id = $1`, [buyerId]);
    return this.listNotifications(buyerId);
  }

  public async getLoyalty(buyerId: string) {
    const pool = this.requirePool();
    const [sumRes, ledgerRes] = await Promise.all([
      pool.query<{ total: string }>(
        `SELECT COALESCE(SUM(points_delta), 0)::text AS total FROM buyer_loyalty_ledger WHERE buyer_id = $1`,
        [buyerId],
      ),
      pool.query<{ id: string; points_delta: number; reason: string; created_at: Date | string }>(
        `SELECT id, points_delta, reason, created_at FROM buyer_loyalty_ledger WHERE buyer_id = $1 ORDER BY created_at DESC LIMIT 30`,
        [buyerId],
      ),
    ]);
    return {
      points: Number(sumRes.rows[0]?.total ?? 0),
      ledger: ledgerRes.rows.map((r) => ({
        id: r.id,
        pointsDelta: r.points_delta,
        reason: r.reason,
        createdAt: toIso(r.created_at)!,
      })),
    };
  }
}

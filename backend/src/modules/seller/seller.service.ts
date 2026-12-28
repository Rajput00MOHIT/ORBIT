import { createHash, randomUUID } from 'node:crypto';
import {
  CreateSellerProductSchema,
  GstinSchema,
  SellerOnboardingBankStepSchema,
  SellerOnboardingCompanyStepSchema,
  type CreateSellerAsnInput,
  type CreateSellerProductInput,
} from '@ops/contracts';
import { z } from 'zod';
import { withTransaction, type DbPool, type SqlQueryable } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import { hashPassword } from '../auth/password.js';
import { CategoriesService } from '../categories/categories.service.js';
import { MasterDataService } from '../masterData/masterData.service.js';

function maskAccountNumber(acc: string): string {
  const digits = acc.replace(/\s+/g, '');
  return `XXXXXX${digits.slice(-4)}`;
}

function toIso(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

export class SellerService {
  private readonly categories: CategoriesService;
  private readonly masterData: MasterDataService;

  constructor(private readonly pool: DbPool | null) {
    this.categories = new CategoriesService(pool);
    this.masterData = new MasterDataService(pool);
  }

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database is not configured.',
      });
    }
    return this.pool;
  }

  private async resolveSellerId(principal: RequestPrincipal, requestedClientId?: string): Promise<string> {
    const pool = this.requirePool();
    const myClientIds = principal.clientIds ?? [];
    if (requestedClientId) {
      if (
        !principal.roles.includes('super_admin') &&
        !principal.roles.includes('master_data_admin') &&
        !myClientIds.includes(requestedClientId)
      ) {
        throw new AppError({ statusCode: 403, code: 'FORBIDDEN_SCOPE', message: 'Access denied for this seller.' });
      }
      return requestedClientId;
    }
    if (myClientIds.length > 0) {
      return myClientIds[0]!;
    }
    // Check memberships by user_id
    const mRes = await pool.query<{ client_id: string }>(
      `SELECT client_id FROM user_client_scopes WHERE user_id = $1 AND is_active = true LIMIT 1`,
      [principal.userId],
    );
    if (mRes.rows[0]) return mRes.rows[0].client_id;

    // Dev fallback for MDA/SuperAdmin inspecting
    if (principal.roles.includes('super_admin') || principal.roles.includes('master_data_admin')) {
      const anySeller = await pool.query<{ id: string }>(
        `SELECT id FROM clients ORDER BY created_at ASC LIMIT 1`,
      );
      if (anySeller.rows[0]) return anySeller.rows[0].id;
    }

    throw new AppError({
      statusCode: 403,
      code: 'FORBIDDEN_SCOPE',
      message: 'User account is not linked to an active seller.',
    });
  }

  // =========================================================================
  // Public 7-Step Self-Onboarding (AC-2.01, AC-2.02)
  // =========================================================================
  private async getInviteByRawToken(db: SqlQueryable, rawToken: string) {
    const tokenHash = createHash('sha256').update(rawToken.trim()).digest('hex');
    const res = await db.query<{
      id: string;
      invite_code: string;
      seller_id: string | null;
      company_name: string | null;
      contact_name: string | null;
      email: string | null;
      phone: string | null;
      prefill: Record<string, unknown>;
      draft_steps: Record<string, unknown>;
      status: string;
      expires_at: Date | string;
    }>(
      `SELECT * FROM seller_invites WHERE token_hash = $1`,
      [tokenHash],
    );
    const inv = res.rows[0];
    if (!inv) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Seller invite token not found.' });
    }
    if (inv.status === 'revoked') {
      throw new AppError({ statusCode: 410, code: 'CONFLICT', message: 'Invite has been revoked.' });
    }
    if (new Date(inv.expires_at).getTime() < Date.now() || inv.status === 'expired') {
      throw new AppError({
        statusCode: 410,
        code: 'CONFLICT',
        message: 'Seller invite link has expired.',
        details: [{ field: 'token', message: 'Invite expired', code: 'INVITE_EXPIRED' }],
      });
    }
    return inv;
  }

  public async getPublicInviteState(rawToken: string) {
    const pool = this.requirePool();
    const inv = await this.getInviteByRawToken(pool, rawToken);
    const [storesRes, cats] = await Promise.all([
      pool.query<{ id: string; code: string; name: string; city: string; sla_minutes: number }>(
        `SELECT id, code, name, city, sla_minutes FROM warehouses WHERE status = 'active' ORDER BY city ASC, name ASC`,
      ),
      this.categories.listCategories(false),
    ]);

    return {
      inviteCode: inv.invite_code,
      status: inv.status,
      expiresAt: toIso(inv.expires_at)!,
      prefill: {
        companyName: inv.company_name,
        contactName: inv.contact_name,
        email: inv.email,
        phone: inv.phone,
        ...(inv.prefill ?? {}),
      },
      draftSteps: inv.draft_steps ?? {},
      activeStores: storesRes.rows.map((s) => ({
        id: s.id,
        code: s.code,
        name: s.name,
        city: s.city,
        slaMinutes: s.sla_minutes,
      })),
      categories: cats,
    };
  }

  public async savePublicOnboardingStep(
    rawToken: string,
    step: 'account' | 'company' | 'bank' | 'documents' | 'stores' | 'categories' | 'contract',
    payload: Record<string, unknown>,
  ) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const inv = await this.getInviteByRawToken(tx, rawToken);
      const draftSteps = { ...(inv.draft_steps ?? {}) } as Record<string, unknown>;

      if (step === 'account') {
        const parsed = z
          .object({
            fullName: z.string().trim().min(2).max(120),
            email: z.string().trim().email(),
            phone: z.string().trim().min(8).max(20),
            password: z
              .string()
              .min(10, 'Password must be at least 10 characters.')
              .regex(/\d/, 'Password must include a number.')
              .regex(/[^A-Za-z0-9]/, 'Password must include a symbol.'),
          })
          .parse(payload);
        draftSteps.account = {
          fullName: parsed.fullName,
          email: parsed.email.toLowerCase(),
          phone: parsed.phone,
          passwordHash: await hashPassword(parsed.password),
        };
      } else if (step === 'company') {
        const parsed = SellerOnboardingCompanyStepSchema.parse(payload);
        GstinSchema.parse(parsed.gstin);
        draftSteps.company = parsed;
      } else if (step === 'bank') {
        const parsed = SellerOnboardingBankStepSchema.parse(payload);
        draftSteps.bank = {
          accountHolder: parsed.accountHolder,
          accountNumberMasked: maskAccountNumber(parsed.accountNumber),
          accountNumberEnc: Buffer.from(parsed.accountNumber).toString('base64'),
          ifsc: parsed.ifsc,
        };
      } else if (step === 'documents') {
        const parsed = z
          .object({
            documents: z.array(
              z.object({
                docType: z.enum([
                  'gst_certificate',
                  'pan_card',
                  'fssai_licence',
                  'cancelled_cheque',
                  'brand_authorisation',
                  'trademark',
                ]),
                fileName: z.string().trim().min(1),
                fileId: z.string().uuid().optional(),
              }),
            ),
          })
          .parse(payload);
        draftSteps.documents = parsed.documents;
      } else if (step === 'stores') {
        const parsed = z.object({ storeIds: z.array(z.string().uuid()).min(1) }).parse(payload);
        draftSteps.stores = parsed.storeIds;
      } else if (step === 'categories') {
        const parsed = z.object({ categoryIds: z.array(z.string().uuid()).min(1) }).parse(payload);
        const company = draftSteps.company as { fssaiNumber?: string; fssaiExpiry?: string } | undefined;
        // Check if food category chosen and FSSAI missing/expired (BRL-2.05 / FR-2.02)
        const catRes = await tx.query<{ name: string; track_expiry: boolean | null }>(
          `SELECT name, track_expiry FROM categories WHERE id = ANY($1::uuid[])`,
          [parsed.categoryIds],
        );
        const hasFood = catRes.rows.some((c) => /dairy|milk|frozen|snack|chips|fresh|food/i.test(c.name) || c.track_expiry);
        if (hasFood && company && (!company.fssaiNumber || (company.fssaiExpiry && new Date(company.fssaiExpiry) < new Date()))) {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: 'Unexpired FSSAI licence number is required when selecting food categories.',
          });
        }
        draftSteps.categories = parsed.categoryIds;
      } else if (step === 'contract') {
        const parsed = z
          .object({
            accepted: z.literal(true),
            signatoryName: z.string().trim().min(2).max(120),
          })
          .parse(payload);
        draftSteps.contract = { ...parsed, acceptedAt: new Date().toISOString() };
      }

      await tx.query(
        `UPDATE seller_invites
         SET draft_steps = $2::jsonb,
             status = CASE WHEN status = 'invited' THEN 'started' ELSE status END,
             updated_at = NOW()
         WHERE id = $1`,
        [inv.id, JSON.stringify(draftSteps)],
      );

      return { inviteCode: inv.invite_code, step, draftSteps };
    });
  }

  public async submitPublicOnboarding(rawToken: string) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const inv = await this.getInviteByRawToken(tx, rawToken);
      const draft = (inv.draft_steps ?? {}) as Record<string, unknown>;
      const company = draft.company as z.infer<typeof SellerOnboardingCompanyStepSchema> | undefined;
      const account = draft.account as
        | { fullName: string; email: string; phone: string; passwordHash: string }
        | undefined;
      const bank = draft.bank as
        | { accountHolder: string; accountNumberMasked: string; accountNumberEnc: string; ifsc: string }
        | undefined;
      const categoryIds = (draft.categories as string[] | undefined) ?? [];
      const documents = (draft.documents as Array<{ docType: string; fileName: string; fileId?: string }> | undefined) ?? [];

      if (!company) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Company details (with valid GSTIN) must be completed before submission.',
        });
      }

      let sellerId = inv.seller_id;
      const sellerCode = `SLR-${Date.now().toString().slice(-6)}`;
      if (!sellerId) {
        sellerId = randomUUID();
        await tx.query(
          `INSERT INTO clients (
             id, code, legal_name, display_name, status, onboarding_status,
             tax_country, tax_id_type, tax_identifier, billing_email, billing_address, currency,
             brand_names, company_type, gstin, pan, fssai_number, fssai_expiry, signatory,
             bank_account_holder, bank_account_enc, bank_account_masked, ifsc
           ) VALUES (
             $1,$2,$3,$4,'onboarding','under_review',
             'IN','GSTIN',$5,$6,$7,'INR',
             $8::text[],$9,$5,$10,$11,$12::date,$13,
             $14,$15,$16,$17
           )`,
          [
            sellerId,
            sellerCode,
            company.legalName,
            company.displayName || company.legalName,
            company.gstin,
            account?.email || inv.email || `${sellerCode.toLowerCase()}@seller.local`,
            company.registeredAddress,
            company.brandNames ?? [],
            company.companyType,
            company.pan,
            company.fssaiNumber ?? null,
            company.fssaiExpiry ?? null,
            company.signatory,
            bank?.accountHolder ?? null,
            bank?.accountNumberEnc ?? null,
            bank?.accountNumberMasked ?? null,
            bank?.ifsc ?? null,
          ],
        );
      } else {
        await tx.query(
          `UPDATE clients
           SET legal_name = $2, display_name = $3, gstin = $4, pan = $5,
               onboarding_status = 'under_review', updated_at = NOW()
           WHERE id = $1`,
          [sellerId, company.legalName, company.displayName || company.legalName, company.gstin, company.pan],
        );
      }

      if (account?.email && account?.passwordHash) {
        const existingUser = await tx.query<{ id: string }>(
          `SELECT id FROM users WHERE LOWER(email) = LOWER($1)`,
          [account.email],
        );
        const userId = existingUser.rows[0]?.id ?? randomUUID();
        if (!existingUser.rows[0]) {
          await tx.query(
            `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
             VALUES ($1,$2,$3,$4,true,false)`,
            [userId, account.email, account.passwordHash, account.fullName],
          );
        }
        await tx.query(
          `INSERT INTO user_roles (user_id, role) VALUES ($1,'seller_owner') ON CONFLICT DO NOTHING`,
          [userId],
        );
        await tx.query(
          `INSERT INTO user_client_scopes (id, client_id, user_id, client_role, is_active)
           VALUES ($1,$2,$3,'admin',true)
           ON CONFLICT DO NOTHING`,
          [randomUUID(), sellerId, userId],
        );
      }

      for (const catId of categoryIds) {
        await tx.query(
          `INSERT INTO seller_categories (seller_id, category_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`,
          [sellerId, catId],
        );
      }

      for (const doc of documents) {
        await tx.query(
          `INSERT INTO seller_documents (id, seller_id, doc_type, file_id, file_name, status)
           VALUES ($1,$2,$3,$4,$5,'pending')
           ON CONFLICT (seller_id, doc_type) DO UPDATE
           SET file_name = EXCLUDED.file_name, file_id = EXCLUDED.file_id, status = 'pending', updated_at = NOW()`,
          [randomUUID(), sellerId, doc.docType, doc.fileId ?? null, doc.fileName],
        );
      }

      await tx.query(
        `UPDATE seller_invites
         SET seller_id = $2, status = 'under_review', submitted_at = NOW(), updated_at = NOW()
         WHERE id = $1`,
        [inv.id, sellerId],
      );

      return { sellerId, onboardingStatus: 'under_review', inviteCode: inv.invite_code };
    });
  }

  // =========================================================================
  // Authenticated Seller Operations
  // =========================================================================
  public async getProfileAndStores(principal: RequestPrincipal, requestedClientId?: string) {
    const pool = this.requirePool();
    const sellerId = await this.resolveSellerId(principal, requestedClientId);

    const [sellerRes, storesRes, cats] = await Promise.all([
      pool.query<{
        id: string;
        code: string;
        legal_name: string;
        display_name: string;
        status: string;
        onboarding_status: string;
        gstin: string | null;
        pan: string | null;
        fssai_number: string | null;
        fssai_expiry: Date | string | null;
        is_trusted: boolean;
        bank_account_holder: string | null;
        bank_account_masked: string | null;
        ifsc: string | null;
        billing_email: string;
      }>(
        `SELECT id, code, legal_name, display_name, status, onboarding_status,
                gstin, pan, fssai_number, fssai_expiry, is_trusted,
                bank_account_holder, bank_account_masked, ifsc, billing_email
         FROM clients WHERE id = $1`,
        [sellerId],
      ),
      pool.query<{ id: string; code: string; name: string; city: string; sla_minutes: number }>(
        `SELECT w.id, w.code, w.name, w.city, w.sla_minutes
         FROM client_warehouse_allocations cwa
         JOIN warehouses w ON w.id = cwa.warehouse_id
         WHERE cwa.client_id = $1 AND cwa.is_active = true AND w.status = 'active'
         ORDER BY w.name ASC`,
        [sellerId],
      ),
      this.categories.listCategories(false),
    ]);

    const s = sellerRes.rows[0];
    if (!s) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Seller not found.' });

    return {
      seller: {
        id: s.id,
        code: s.code,
        legalName: s.legal_name,
        displayName: s.display_name,
        status: s.status,
        onboardingStatus: s.onboarding_status,
        gstin: s.gstin,
        pan: s.pan,
        fssaiNumber: s.fssai_number,
        fssaiExpiry: s.fssai_expiry ? String(s.fssai_expiry).slice(0, 10) : null,
        isTrusted: s.is_trusted,
        bankAccountHolder: s.bank_account_holder,
        bankAccountMasked: s.bank_account_masked,
        ifsc: s.ifsc,
        billingEmail: s.billing_email,
      },
      allocatedStores: storesRes.rows.map((st) => ({
        id: st.id,
        code: st.code,
        name: st.name,
        city: st.city,
        slaMinutes: st.sla_minutes,
      })),
      categories: cats,
    };
  }

  public async listProducts(principal: RequestPrincipal, query: { clientId?: string; search?: string }) {
    const pool = this.requirePool();
    const sellerId = await this.resolveSellerId(principal, query.clientId);
    const params: unknown[] = [sellerId];
    let searchSql = '';
    if (query.search?.trim()) {
      params.push(`%${query.search.trim()}%`);
      searchSql = `AND (p.name ILIKE $2 OR p.sku_code ILIKE $2 OR COALESCE(p.ean, '') ILIKE $2 OR COALESCE(p.brand, '') ILIKE $2)`;
    }

    const res = await pool.query<{
      id: string;
      sku_code: string;
      name: string;
      brand: string | null;
      category_id: string | null;
      category_name: string | null;
      mrp: string | number | null;
      selling_price: string | number | null;
      gst_rate: string | number | null;
      hsn_code: string | null;
      base_uom: string;
      pack_size: string | null;
      ean: string | null;
      internal_barcode: string | null;
      storage_condition: string;
      environment_type: string;
      track_expiry: boolean;
      shelf_life_days: number | null;
      approval_status: string;
      status: string;
      created_at: Date | string;
    }>(
      `SELECT p.id, p.sku_code, p.name, p.brand, p.category_id, c.name AS category_name,
              p.mrp, p.selling_price, p.gst_rate, p.hsn_code, p.base_uom, p.pack_size,
              p.ean, p.internal_barcode, p.storage_condition, p.environment_type,
              p.track_expiry, p.shelf_life_days, p.approval_status, p.status, p.created_at
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.client_id = $1 ${searchSql}
       ORDER BY p.created_at DESC`,
      params,
    );

    const listingsRes = await pool.query<{
      product_id: string;
      warehouse_id: string;
      warehouse_code: string;
      is_listed: boolean;
      store_selling_price: string | number | null;
    }>(
      `SELECT l.product_id, l.warehouse_id, w.code AS warehouse_code, l.is_listed, l.store_selling_price
       FROM store_product_listings l
       JOIN warehouses w ON w.id = l.warehouse_id
       WHERE l.client_id = $1`,
      [sellerId],
    );

    return res.rows.map((p) => ({
      id: p.id,
      skuCode: p.sku_code,
      name: p.name,
      brand: p.brand,
      categoryId: p.category_id,
      categoryName: p.category_name,
      mrp: p.mrp == null ? null : Number(p.mrp),
      sellingPrice: p.selling_price == null ? null : Number(p.selling_price),
      gstRate: p.gst_rate == null ? null : Number(p.gst_rate),
      hsnCode: p.hsn_code,
      baseUom: p.base_uom,
      packSize: p.pack_size,
      ean: p.ean,
      internalBarcode: p.internal_barcode,
      storageCondition: p.storage_condition,
      environmentType: p.environment_type,
      trackExpiry: p.track_expiry,
      shelfLifeDays: p.shelf_life_days,
      approvalStatus: p.approval_status,
      status: p.status,
      createdAt: toIso(p.created_at)!,
      storeListings: listingsRes.rows
        .filter((l) => l.product_id === p.id)
        .map((l) => ({
          warehouseId: l.warehouse_id,
          warehouseCode: l.warehouse_code,
          isListed: l.is_listed,
          storeSellingPrice: l.store_selling_price == null ? null : Number(l.store_selling_price),
        })),
    }));
  }

  public async createProduct(
    principal: RequestPrincipal,
    input: CreateSellerProductInput,
    opts?: { clientId?: string | undefined; forceDraft?: boolean | undefined },
  ) {
    const pool = this.requirePool();
    const sellerId = await this.resolveSellerId(principal, opts?.clientId);

    if (input.sellingPrice > input.mrp) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: "Selling price can't exceed MRP",
        details: [{ field: 'sellingPrice', message: "Selling price can't exceed MRP" }],
      });
    }

    return withTransaction(pool, async (tx) => {
      const sellerRes = await tx.query<{ is_trusted: boolean; fssai_expiry: Date | string | null; fssai_number: string | null }>(
        `SELECT is_trusted, fssai_expiry, fssai_number FROM clients WHERE id = $1`,
        [sellerId],
      );
      const isTrusted = sellerRes.rows[0]?.is_trusted ?? false;

      // FR-2.21 / AC-2.03: Storage condition, expiry tracking & default zone inherited strictly from category
      const eff = await this.categories.getEffectiveSettings(input.categoryId, tx);
      const lockedEnvType: 'ambient' | 'chilled' | 'frozen' | 'climate_controlled' =
        eff.defaultZoneType === 'frozen'
          ? 'frozen'
          : eff.defaultZoneType === 'chilled' || eff.defaultZoneType === 'fresh_produce'
            ? 'chilled'
            : 'ambient';
      const lockedTrackExpiry = eff.trackExpiry;
      const shelfLifeDays = lockedTrackExpiry
        ? input.shelfLifeDays ?? Math.max(eff.nearExpiryDays * 3, 7)
        : null;

      const productId = randomUUID();
      const skuCode = input.skuCode?.trim().toUpperCase() || `SKU-${Date.now().toString().slice(-6)}-${productId.slice(0, 4).toUpperCase()}`;
      const internalBarcode = input.ean?.trim() || `WKQ${productId.replace(/-/g, '').slice(0, 10).toUpperCase()}`;

      let approvalStatus: 'draft' | 'submitted' | 'live' = 'draft';
      if (!opts?.forceDraft && input.submitForApproval) {
        approvalStatus = isTrusted ? 'live' : 'submitted';
      }
      const baseStatus = approvalStatus === 'live' ? 'active' : 'draft';

      const dimsComplete =
        input.lengthCm !== undefined && input.widthCm !== undefined && input.heightCm !== undefined;

      await tx.query(
        `INSERT INTO products (
           id, client_id, sku_code, name, description, category, base_uom, status,
           environment_type, hazard_class, picking_rule, track_batch, track_expiry, shelf_life_days,
           weight_kg, length_cm, width_cm, height_cm,
           category_id, brand, mrp, selling_price, gst_rate, hsn_code, pack_size, ean, internal_barcode,
           veg_flag, country_of_origin, ingredients, allergens, max_order_qty,
           approval_status, parent_product_id, variant_label, storage_condition, image_urls
         ) VALUES (
           $1,$2,$3,$4,$5,$6::text,$7,$8,
           $9::varchar(32),'non_hazardous',$10,$11::boolean,$11::boolean,$12,
           $13,$14,$15,$16,
           $17::uuid,$18,$19,$20,$21,$22,$23,$24,$25,
           $26,$27,$28,$29,$30,
           $31,$32,$33,$9::varchar(32),$34::jsonb
         )`,
        [
          productId,
          sellerId,
          skuCode,
          input.name,
          input.description ?? null,
          input.categoryId,
          input.baseUom,
          baseStatus,
          lockedEnvType,
          lockedTrackExpiry ? 'FEFO' : 'FIFO',
          lockedTrackExpiry,
          shelfLifeDays,
          input.weightKg ?? null,
          dimsComplete ? input.lengthCm : null,
          dimsComplete ? input.widthCm : null,
          dimsComplete ? input.heightCm : null,
          input.categoryId,
          input.brand ?? null,
          input.mrp,
          input.sellingPrice,
          input.gstRate ?? eff.gstRate,
          input.hsnCode ?? eff.hsnCode,
          input.packSize ?? null,
          input.ean ?? null,
          internalBarcode,
          input.vegFlag,
          input.countryOfOrigin,
          input.ingredients ?? null,
          input.allergens ?? null,
          input.maxOrderQty ?? null,
          approvalStatus,
          input.parentProductId ?? null,
          input.variantLabel ?? null,
          JSON.stringify(input.imageUrls ?? []),
        ],
      );

      // Always create base product_uoms row so ASNs & receipts work seamlessly
      await tx.query(
        `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, is_base)
         VALUES ($1,$2,$3,1,true)
         ON CONFLICT (product_id, uom_code) DO NOTHING`,
        [randomUUID(), productId, input.baseUom],
      );

      await tx.query(
        `INSERT INTO product_barcodes (id, product_id, client_id, uom_code, barcode_value, barcode_type, is_primary)
         VALUES ($1,$2,$3,$4,$5,$6,true)
         ON CONFLICT (client_id, barcode_value) DO NOTHING`,
        [
          randomUUID(),
          productId,
          sellerId,
          input.baseUom,
          internalBarcode,
          input.ean ? 'EAN13' : 'INTERNAL',
        ],
      );

      return {
        id: productId,
        skuCode,
        name: input.name,
        storageCondition: lockedEnvType,
        trackExpiry: lockedTrackExpiry,
        mrp: input.mrp,
        sellingPrice: input.sellingPrice,
        approvalStatus,
        internalBarcode,
      };
    });
  }

  public async bulkImportProducts(
    principal: RequestPrincipal,
    rows: Array<Record<string, unknown>>,
    clientId?: string,
  ) {
    const sellerId = await this.resolveSellerId(principal, clientId);
    const errors: Array<{ row: number; field: string; message: string }> = [];
    let createdCount = 0;

    for (let i = 0; i < rows.length; i += 1) {
      const raw = rows[i]!;
      const rowNum = i + 1;
      const parsed = CreateSellerProductSchema.safeParse({ ...raw, submitForApproval: false });
      if (!parsed.success) {
        const firstIssue = parsed.error.issues[0];
        errors.push({
          row: rowNum,
          field: firstIssue?.path.join('.') || 'row',
          message: firstIssue?.message || 'Validation error',
        });
        continue;
      }
      try {
        await this.createProduct(principal, parsed.data, { clientId: sellerId, forceDraft: true });
        createdCount += 1;
      } catch (err) {
        errors.push({
          row: rowNum,
          field: 'sku',
          message: err instanceof Error ? err.message : 'Insert failed',
        });
      }
    }

    return {
      totalRows: rows.length,
      createdCount,
      failedCount: errors.length,
      errors,
    };
  }

  public async updateProduct(
    principal: RequestPrincipal,
    productId: string,
    patch: {
      name?: string | undefined;
      brand?: string | undefined;
      description?: string | undefined;
      mrp?: number | undefined;
      sellingPrice?: number | undefined;
      gstRate?: number | undefined;
      hsnCode?: string | undefined;
      packSize?: string | undefined;
      approvalStatus?: 'draft' | 'submitted' | 'live' | 'inactive' | undefined;
    },
    clientId?: string,
  ) {
    const pool = this.requirePool();
    const sellerId = await this.resolveSellerId(principal, clientId);
    const curRes = await pool.query<{ mrp: string | null; selling_price: string | null }>(
      `SELECT mrp, selling_price FROM products WHERE id = $1 AND client_id = $2`,
      [productId, sellerId],
    );
    const cur = curRes.rows[0];
    if (!cur) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product not found.' });

    const nextMrp = patch.mrp ?? (cur.mrp ? Number(cur.mrp) : undefined);
    const nextPrice = patch.sellingPrice ?? (cur.selling_price ? Number(cur.selling_price) : undefined);
    if (nextMrp !== undefined && nextPrice !== undefined && nextPrice > nextMrp) {
      throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: "Selling price can't exceed MRP" });
    }

    await pool.query(
      `UPDATE products
       SET name = COALESCE($2, name),
           brand = COALESCE($3, brand),
           description = COALESCE($4, description),
           mrp = COALESCE($5, mrp),
           selling_price = COALESCE($6, selling_price),
           gst_rate = COALESCE($7, gst_rate),
           hsn_code = COALESCE($8, hsn_code),
           pack_size = COALESCE($9, pack_size),
           approval_status = COALESCE($10, approval_status),
           status = CASE WHEN $10::text = 'live' THEN 'active' ELSE status END,
           updated_at = NOW()
       WHERE id = $1 AND client_id = $11`,
      [
        productId,
        patch.name ?? null,
        patch.brand ?? null,
        patch.description ?? null,
        patch.mrp ?? null,
        patch.sellingPrice ?? null,
        patch.gstRate ?? null,
        patch.hsnCode ?? null,
        patch.packSize ?? null,
        patch.approvalStatus ?? null,
        sellerId,
      ],
    );

    if (patch.sellingPrice !== undefined) {
      await pool.query(
        `INSERT INTO product_price_history (id, product_id, warehouse_id, old_price, new_price, changed_by)
         VALUES ($1,$2,NULL,$3,$4,$5)`,
        [randomUUID(), productId, cur.selling_price ? Number(cur.selling_price) : null, patch.sellingPrice, principal.userId],
      );
    }

    return { id: productId, updated: true };
  }

  public async upsertStoreListing(
    principal: RequestPrincipal,
    productId: string,
    input: { warehouseId: string; isListed: boolean; storeSellingPrice?: number | null | undefined },
    clientId?: string,
  ) {
    const pool = this.requirePool();
    const sellerId = await this.resolveSellerId(principal, clientId);

    const [allocRes, prodRes] = await Promise.all([
      pool.query<{ is_active: boolean }>(
        `SELECT is_active FROM client_warehouse_allocations WHERE client_id = $1 AND warehouse_id = $2`,
        [sellerId, input.warehouseId],
      ),
      pool.query<{ id: string; mrp: string | null; storage_condition: string; category_id: string | null }>(
        `SELECT id, mrp, storage_condition, category_id FROM products WHERE id = $1 AND client_id = $2`,
        [productId, sellerId],
      ),
    ]);

    if (!allocRes.rows[0]?.is_active) {
      throw new AppError({ statusCode: 403, code: 'FORBIDDEN_SCOPE', message: 'Seller is not approved for this dark store (BRL-2.02).' });
    }
    const prod = prodRes.rows[0];
    if (!prod) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Product not found.' });

    if (input.storeSellingPrice != null && prod.mrp != null && input.storeSellingPrice > Number(prod.mrp)) {
      throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: "Selling price can't exceed MRP" });
    }

    // BRL-2.02: verify store has a zone compatible with product storage_condition
    const zoneRes = await pool.query<{ id: string }>(
      `SELECT id FROM zones WHERE warehouse_id = $1 AND environment_type = $2 AND status = 'active' LIMIT 1`,
      [input.warehouseId, prod.storage_condition],
    );
    if (!zoneRes.rows[0]) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: `Store does not have an active "${prod.storage_condition}" zone for this SKU (BRL-2.02).`,
      });
    }

    await pool.query(
      `INSERT INTO store_product_listings (id, warehouse_id, client_id, product_id, is_listed, store_selling_price, mrp_snapshot, updated_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (warehouse_id, product_id) DO UPDATE
       SET is_listed = EXCLUDED.is_listed,
           store_selling_price = EXCLUDED.store_selling_price,
           updated_by = EXCLUDED.updated_by,
           updated_at = NOW()`,
      [
        randomUUID(),
        input.warehouseId,
        sellerId,
        productId,
        input.isListed,
        input.storeSellingPrice ?? null,
        prod.mrp ? Number(prod.mrp) : null,
        principal.userId,
      ],
    );

    return { productId, warehouseId: input.warehouseId, isListed: input.isListed };
  }

  // =========================================================================
  // Receiving Slots & ASNs (FR-2.30 - FR-2.35, AC-2.05, AC-2.06)
  // =========================================================================
  public async listStoreReceivingSlots(warehouseId: string, expectedDate?: string) {
    const pool = this.requirePool();
    const targetDate = expectedDate || new Date().toISOString().slice(0, 10);
    const res = await pool.query<{
      id: string;
      warehouse_id: string;
      slot_label: string;
      start_time: string;
      end_time: string;
      max_asns_per_slot: number;
      max_units_per_slot: number;
      booked_count: string;
    }>(
      `SELECT s.*,
              (SELECT COUNT(*)::text FROM inbound_orders o
               WHERE o.receiving_slot_id = s.id
                 AND o.expected_date = $2::date
                 AND o.status <> 'cancelled'
                 AND o.seller_status <> 'cancelled') AS booked_count
       FROM receiving_slots s
       WHERE s.warehouse_id = $1 AND s.is_active = true
       ORDER BY s.start_time ASC`,
      [warehouseId, targetDate],
    );

    return res.rows.map((r) => {
      const bookedCount = Number(r.booked_count);
      return {
        id: r.id,
        warehouseId: r.warehouse_id,
        slotLabel: r.slot_label,
        startTime: r.start_time,
        endTime: r.end_time,
        maxAsnsPerSlot: r.max_asns_per_slot,
        maxUnitsPerSlot: r.max_units_per_slot,
        bookedCount,
        remainingAsns: Math.max(0, r.max_asns_per_slot - bookedCount),
        isFull: bookedCount >= r.max_asns_per_slot,
      };
    });
  }

  public async listAsns(principal: RequestPrincipal, clientId?: string) {
    const pool = this.requirePool();
    const sellerId = await this.resolveSellerId(principal, clientId);
    const res = await pool.query<{
      id: string;
      warehouse_id: string;
      warehouse_code: string;
      inbound_number: string;
      seller_status: string;
      status: string;
      expected_date: Date | string | null;
      vehicle_number: string | null;
      driver_name: string | null;
      driver_phone: string | null;
      asn_qr_payload: string | null;
      slot_label: string | null;
      line_count: string;
      created_at: Date | string;
    }>(
      `SELECT o.id, o.warehouse_id, w.code AS warehouse_code, o.inbound_number,
              o.seller_status, o.status, o.expected_date, o.vehicle_number,
              o.driver_name, o.driver_phone, o.asn_qr_payload, s.slot_label,
              (SELECT COUNT(*)::text FROM inbound_lines l WHERE l.inbound_order_id = o.id) AS line_count,
              o.created_at
       FROM inbound_orders o
       JOIN warehouses w ON w.id = o.warehouse_id
       LEFT JOIN receiving_slots s ON s.id = o.receiving_slot_id
       WHERE o.client_id = $1
       ORDER BY o.created_at DESC`,
      [sellerId],
    );
    return res.rows.map((r) => ({
      id: r.id,
      warehouseId: r.warehouse_id,
      warehouseCode: r.warehouse_code,
      asnNumber: r.inbound_number,
      sellerStatus: r.seller_status,
      status: r.status,
      expectedDate: r.expected_date ? String(r.expected_date).slice(0, 10) : null,
      vehicleNumber: r.vehicle_number,
      driverName: r.driver_name,
      driverPhone: r.driver_phone,
      asnQrPayload: r.asn_qr_payload,
      slotLabel: r.slot_label,
      lineCount: Number(r.line_count),
      createdAt: toIso(r.created_at)!,
    }));
  }

  public async createAsn(principal: RequestPrincipal, input: CreateSellerAsnInput, clientId?: string) {
    const pool = this.requirePool();
    const sellerId = await this.resolveSellerId(principal, clientId);

    return withTransaction(pool, async (tx) => {
      // Lock slot to prevent overbooking (AC-2.05)
      const slotRes = await tx.query<{ id: string; max_asns_per_slot: number }>(
        `SELECT id, max_asns_per_slot FROM receiving_slots
         WHERE id = $1 AND warehouse_id = $2 AND is_active = true FOR UPDATE`,
        [input.receivingSlotId, input.warehouseId],
      );
      if (!slotRes.rows[0]) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Receiving slot not found.' });
      }
      const bookedRes = await tx.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM inbound_orders
         WHERE receiving_slot_id = $1 AND expected_date = $2::date
           AND status <> 'cancelled' AND seller_status <> 'cancelled'`,
        [input.receivingSlotId, input.expectedDate],
      );
      if (Number(bookedRes.rows[0]?.cnt ?? 0) >= slotRes.rows[0].max_asns_per_slot) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Receiving slot is full for the selected date.',
        });
      }

      const allocRes = await tx.query<{ is_active: boolean }>(
        `SELECT is_active FROM client_warehouse_allocations WHERE client_id = $1 AND warehouse_id = $2`,
        [sellerId, input.warehouseId],
      );
      if (!allocRes.rows[0]?.is_active) {
        throw new AppError({ statusCode: 403, code: 'FORBIDDEN_SCOPE', message: 'Seller not allocated to this dark store.' });
      }

      const asnId = randomUUID();
      const asnNumber = `ASN-${Date.now().toString().slice(-6)}-${asnId.slice(0, 4).toUpperCase()}`;
      const qrPayload = JSON.stringify({
        v: 1,
        kind: 'asn',
        asnId,
        asnNumber,
        warehouseId: input.warehouseId,
        sellerId,
      });

      await tx.query(
        `INSERT INTO inbound_orders (
           id, warehouse_id, client_id, inbound_number, reference_type, reference_number,
           vehicle_number, expected_arrival_at, status, created_by,
           receiving_slot_id, expected_date, driver_name, driver_phone, asn_qr_payload, seller_status
         ) VALUES (
           $1,$2,$3,$4,'ASN',$4,
           $5,$6::timestamptz,'expected',$7,
           $8,$9::date,$10,$11,$12,'scheduled'
         )`,
        [
          asnId,
          input.warehouseId,
          sellerId,
          asnNumber,
          input.vehicleNumber,
          `${input.expectedDate}T09:00:00Z`,
          principal.userId,
          input.receivingSlotId,
          input.expectedDate,
          input.driverName,
          input.driverPhone,
          qrPayload,
        ],
      );

      let warnings: string[] = [];
      for (let idx = 0; idx < input.lines.length; idx += 1) {
        const line = input.lines[idx]!;
        const pRes = await tx.query<{ base_uom: string; category_id: string | null }>(
          `SELECT base_uom, category_id FROM products WHERE id = $1 AND client_id = $2`,
          [line.productId, sellerId],
        );
        if (!pRes.rows[0]) {
          throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: `Product ${line.productId} not found.` });
        }

        // BRL-2.04 shelf-life check
        let shelfWarning = false;
        if (line.expiryDate && pRes.rows[0].category_id) {
          const eff = await this.categories.getEffectiveSettings(pRes.rows[0].category_id, tx);
          if (eff.minRemainingShelfLifeDays != null) {
            const daysRemaining =
              (new Date(line.expiryDate).getTime() - new Date(input.expectedDate).getTime()) / 86_400_000;
            if (daysRemaining < eff.minRemainingShelfLifeDays) {
              shelfWarning = true;
              warnings.push(`Line ${idx + 1}: remaining shelf life below category minimum (${eff.minRemainingShelfLifeDays} days).`);
            }
          }
        }

        await tx.query(
          `INSERT INTO inbound_lines (
             id, inbound_order_id, client_id, line_number, product_id,
             expected_uom_code, expected_qty, uom_multiplier_snapshot, expected_base_qty,
             batch_number, mfg_date, expiry_date, shelf_life_warning
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,1,$7,$8,$9::date,$10::date,$11)`,
          [
            randomUUID(),
            asnId,
            sellerId,
            idx + 1,
            line.productId,
            pRes.rows[0].base_uom,
            line.quantity,
            line.batchNumber ?? `B-${asnNumber.slice(-4)}`,
            line.mfgDate ?? null,
            line.expiryDate ?? null,
            shelfWarning,
          ],
        );
      }

      return {
        id: asnId,
        asnNumber,
        asnQrPayload: qrPayload,
        sellerStatus: 'scheduled',
        lineCount: input.lines.length,
        warnings,
      };
    });
  }

  public async cancelAsn(principal: RequestPrincipal, asnId: string, clientId?: string) {
    const pool = this.requirePool();
    const sellerId = await this.resolveSellerId(principal, clientId);
    const res = await pool.query<{ seller_status: string }>(
      `SELECT seller_status FROM inbound_orders WHERE id = $1 AND client_id = $2`,
      [asnId, sellerId],
    );
    if (!res.rows[0]) throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'ASN not found.' });
    if (['arrived', 'counting', 'received', 'closed'].includes(res.rows[0].seller_status)) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Cannot cancel an ASN after arrival at the dark store (FR-2.34).',
      });
    }
    await pool.query(
      `UPDATE inbound_orders
       SET status = 'cancelled', seller_status = 'cancelled', cancel_reason = 'Cancelled by seller', updated_at = NOW()
       WHERE id = $1`,
      [asnId],
    );
    return { id: asnId, status: 'cancelled' };
  }

  // =========================================================================
  // Seller Inventory, Expiry, Orders, Sales, Settlements, Team
  // =========================================================================
  public async listSellerInventory(principal: RequestPrincipal, expiringWithinDays?: number, clientId?: string) {
    const pool = this.requirePool();
    const sellerId = await this.resolveSellerId(principal, clientId);
    const params: unknown[] = [sellerId];
    let expiryFilter = '';
    if (expiringWithinDays != null) {
      params.push(expiringWithinDays);
      expiryFilter = `AND b.expiry_date IS NOT NULL AND b.expiry_date <= CURRENT_DATE + ($2 || ' days')::interval`;
    }
    const res = await pool.query<{
      product_id: string;
      sku_code: string;
      product_name: string;
      warehouse_id: string;
      warehouse_code: string;
      stock_state: string;
      batch_number: string | null;
      expiry_date: Date | string | null;
      on_hand: string;
      reserved: string;
    }>(
      `SELECT b.product_id, p.sku_code, p.name AS product_name,
              b.warehouse_id, w.code AS warehouse_code, b.stock_state, b.batch_number, b.expiry_date,
              SUM(b.on_hand_qty_base)::text AS on_hand,
              SUM(b.reserved_qty_base)::text AS reserved
       FROM inventory_balances b
       JOIN products p ON p.id = b.product_id
       JOIN warehouses w ON w.id = b.warehouse_id
       WHERE b.client_id = $1 AND b.on_hand_qty_base > 0 ${expiryFilter}
       GROUP BY b.product_id, p.sku_code, p.name, b.warehouse_id, w.code, b.stock_state, b.batch_number, b.expiry_date
       ORDER BY b.expiry_date ASC NULLS LAST, p.name ASC`,
      params,
    );
    return res.rows.map((r) => ({
      productId: r.product_id,
      skuCode: r.sku_code,
      productName: r.product_name,
      warehouseId: r.warehouse_id,
      warehouseCode: r.warehouse_code,
      stockState: r.stock_state,
      batchNumber: r.batch_number,
      expiryDate: r.expiry_date ? String(r.expiry_date).slice(0, 10) : null,
      onHandQty: Number(r.on_hand),
      reservedQty: Number(r.reserved),
      availableQty: Math.max(0, Number(r.on_hand) - Number(r.reserved)),
    }));
  }

  public async listSellerOrdersAndSales(principal: RequestPrincipal, clientId?: string) {
    const pool = this.requirePool();
    const sellerId = await this.resolveSellerId(principal, clientId);
    // Line-level only, buyer phone & address masked/hidden per FR-2.43
    const linesRes = await pool.query<{
      id: string;
      order_id: string;
      order_number: string;
      order_status: string;
      warehouse_code: string;
      sku_code: string;
      product_name: string;
      qty_ordered: number;
      unit_price_inr: string | number;
      commission_pct: string | number;
      commission_amount_inr: string | number;
      placed_at: Date | string;
    }>(
      `SELECT l.id, l.order_id, o.order_number, o.status AS order_status, w.code AS warehouse_code,
              l.sku_code, l.product_name, l.qty_ordered, l.unit_price_inr, l.commission_pct,
              l.commission_amount_inr, o.placed_at
       FROM store_order_lines l
       JOIN store_orders o ON o.id = l.order_id
       JOIN warehouses w ON w.id = o.warehouse_id
       WHERE l.client_id = $1
       ORDER BY o.placed_at DESC
       LIMIT 200`,
      [sellerId],
    );

    let gmv = 0;
    let units = 0;
    let commission = 0;
    for (const r of linesRes.rows) {
      if (r.order_status !== 'cancelled') {
        gmv += Number(r.unit_price_inr) * r.qty_ordered;
        units += r.qty_ordered;
        commission += Number(r.commission_amount_inr);
      }
    }

    return {
      summary: { totalUnits: units, grossGmvInr: Math.round(gmv * 100) / 100, commissionInr: Math.round(commission * 100) / 100 },
      lines: linesRes.rows.map((r) => ({
        id: r.id,
        orderNumber: r.order_number,
        orderStatus: r.order_status,
        storeCode: r.warehouse_code,
        skuCode: r.sku_code,
        productName: r.product_name,
        qtyOrdered: r.qty_ordered,
        unitPriceInr: Number(r.unit_price_inr),
        commissionPct: Number(r.commission_pct),
        commissionAmountInr: Number(r.commission_amount_inr),
        placedAt: toIso(r.placed_at)!,
      })),
    };
  }

  public async listSettlements(principal: RequestPrincipal, clientId?: string) {
    const pool = this.requirePool();
    const sellerId = await this.resolveSellerId(principal, clientId);
    const res = await pool.query<{
      id: string;
      settlement_number: string;
      cycle_start: Date | string;
      cycle_end: Date | string;
      gross_gmv_inr: string | number;
      commission_inr: string | number;
      fees_inr: string | number;
      net_payout_inr: string | number;
      status: string;
      bank_reference: string | null;
      paid_at: Date | string | null;
    }>(
      `SELECT * FROM seller_settlements WHERE client_id = $1 ORDER BY cycle_end DESC`,
      [sellerId],
    );
    return res.rows.map((r) => ({
      id: r.id,
      settlementNumber: r.settlement_number,
      cycleStart: String(r.cycle_start).slice(0, 10),
      cycleEnd: String(r.cycle_end).slice(0, 10),
      grossGmvInr: Number(r.gross_gmv_inr),
      commissionInr: Number(r.commission_inr),
      feesInr: Number(r.fees_inr),
      netPayoutInr: Number(r.net_payout_inr),
      status: r.status,
      bankReference: r.bank_reference,
      paidAt: toIso(r.paid_at),
    }));
  }

  public async raiseDispute(
    principal: RequestPrincipal,
    settlementId: string,
    reason: string,
    clientId?: string,
  ) {
    const pool = this.requirePool();
    const sellerId = await this.resolveSellerId(principal, clientId);
    const id = randomUUID();
    await pool.query(
      `INSERT INTO seller_disputes (id, settlement_id, client_id, reason, status, created_by)
       VALUES ($1,$2,$3,$4,'open',$5)`,
      [id, settlementId, sellerId, reason, principal.userId],
    );
    return { id, settlementId, status: 'open' };
  }

  public async listTeam(principal: RequestPrincipal, clientId?: string) {
    const pool = this.requirePool();
    const sellerId = await this.resolveSellerId(principal, clientId);
    const res = await pool.query<{
      id: string;
      user_id: string;
      email: string;
      full_name: string;
      portal_role: string;
      is_active: boolean;
    }>(
      `SELECT m.id, m.user_id, u.email, u.full_name, m.client_role AS portal_role, m.is_active
       FROM user_client_scopes m
       JOIN users u ON u.id = m.user_id
       WHERE m.client_id = $1
       ORDER BY u.full_name ASC`,
      [sellerId],
    );
    return res.rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      email: r.email,
      fullName: r.full_name,
      portalRole: r.portal_role,
      isActive: r.is_active,
    }));
  }

  public async addTeamMember(
    principal: RequestPrincipal,
    input: { fullName: string; email: string; teamRole: string; password?: string | undefined },
    clientId?: string,
  ) {
    const pool = this.requirePool();
    const sellerId = await this.resolveSellerId(principal, clientId);
    return withTransaction(pool, async (tx) => {
      const existing = await tx.query<{ id: string }>(
        `SELECT id FROM users WHERE LOWER(email) = LOWER($1)`,
        [input.email],
      );
      if (existing.rows[0]) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'User with this email already exists.' });
      }
      const userId = randomUUID();
      const pw = input.password || 'SellerStaff@2026!';
      await tx.query(
        `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
         VALUES ($1,$2,$3,$4,true,false)`,
        [userId, input.email.toLowerCase(), await hashPassword(pw), input.fullName],
      );
      await tx.query(`INSERT INTO user_roles (user_id, role) VALUES ($1,'seller_staff')`, [userId]);
      const portalRole = input.teamRole === 'finance_viewer' ? 'viewer' : 'member';
      await tx.query(
        `INSERT INTO user_client_scopes (id, client_id, user_id, client_role, is_active)
         VALUES ($1,$2,$3,$4,true)`,
        [randomUUID(), sellerId, userId, portalRole],
      );
      return { userId, email: input.email.toLowerCase(), fullName: input.fullName, role: 'seller_staff' };
    });
  }
}

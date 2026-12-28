import { randomUUID } from 'node:crypto';
import type {
  AdminAuditLogEntry,
  AdminBuyerDetail,
  AdminBuyerSummary,
  AdminDashboard,
  AdminSellerDetail,
  AdminSellerSummary,
  AdminStoreOversight,
  MasterLookups,
  MdaUser,
  PlatformSettingEntry,
} from '@ops/contracts';
import type { SqlQueryable } from '../../db/connection.js';

function toIso(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

export class AdminRepository {
  public async getDashboardMetrics(db: SqlQueryable): Promise<AdminDashboard> {
    const [whRes, sellerRes, buyerRes, orderRes, pausedRes] = await Promise.all([
      db.query<{ status: string; count: string }>(
        `SELECT status, COUNT(*)::text AS count FROM warehouses GROUP BY status`,
      ),
      db.query<{ status: string; count: string }>(
        `SELECT status, COUNT(*)::text AS count FROM clients GROUP BY status`,
      ),
      db.query<{ status: string; count: string }>(
        `SELECT status, COUNT(*)::text AS count FROM buyers GROUP BY status`,
      ),
      db.query<{ status: string; count: string }>(
        `SELECT status, COUNT(*)::text AS count
         FROM outbound_orders
         WHERE created_at >= DATE_TRUNC('day', NOW())
         GROUP BY status`,
      ),
      db.query<{ id: string; code: string; name: string; pause_reason: string | null; updated_at: Date | string }>(
        `SELECT id, code, name, pause_reason, updated_at
         FROM warehouses
         WHERE is_paused = true
         ORDER BY updated_at DESC
         LIMIT 10`,
      ),
    ]);

    const storesByStatus: Record<string, number> = {};
    for (const r of whRes.rows) storesByStatus[r.status] = Number(r.count);

    const sellersByStatus: Record<string, number> = {};
    for (const r of sellerRes.rows) sellersByStatus[r.status] = Number(r.count);

    let totalBuyers = 0;
    let activeBuyers = 0;
    let blockedBuyers = 0;
    for (const r of buyerRes.rows) {
      const c = Number(r.count);
      totalBuyers += c;
      if (r.status === 'active') activeBuyers += c;
      if (r.status === 'blocked') blockedBuyers += c;
    }

    const ordersByStatus: Record<string, number> = {};
    let todaysOrders = 0;
    for (const r of orderRes.rows) {
      const c = Number(r.count);
      ordersByStatus[r.status] = c;
      todaysOrders += c;
    }

    const alerts = pausedRes.rows.map((w) => ({
      id: `paused:${w.id}`,
      severity: 'warning' as const,
      category: 'store_paused' as const,
      title: `Store ${w.code} Paused`,
      message: w.pause_reason ?? `${w.name} is currently paused.`,
      entityId: w.id,
      createdAt: toIso(w.updated_at) ?? new Date().toISOString(),
    }));

    return {
      storesByStatus,
      sellersByStatus,
      totalBuyers,
      activeBuyers,
      blockedBuyers,
      todaysOrders,
      todaysGmvInr: 0,
      commissionEarnedInr: 0,
      ordersByStatus,
      slaCompliancePct: 100,
      alerts,
    };
  }

  public async listMdas(
    db: SqlQueryable,
    params: { page: number; pageSize: number; search?: string | undefined },
  ): Promise<{ items: MdaUser[]; total: number }> {
    const conds: string[] = [
      `EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id AND ur.role = 'master_data_admin')`,
    ];
    const values: unknown[] = [];
    if (params.search) {
      values.push(`%${params.search.trim()}%`);
      conds.push(`(LOWER(u.email) LIKE LOWER($${values.length}) OR LOWER(u.full_name) LIKE LOWER($${values.length}))`);
    }
    const whereSql = `WHERE ${conds.join(' AND ')}`;
    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM users u ${whereSql}`,
      values,
    );
    const total = Number(countRes.rows[0]?.count ?? 0);
    const offset = (params.page - 1) * params.pageSize;
    const rowsRes = await db.query<{
      id: string;
      email: string;
      full_name: string;
      is_active: boolean;
      is_read_only: boolean;
      assigned_cities: string[] | null;
      must_change_password: boolean;
      last_login_at: Date | string | null;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `SELECT u.id, u.email, u.full_name, u.is_active, u.is_read_only, u.assigned_cities,
              u.must_change_password, u.last_login_at, u.created_at, u.updated_at
       FROM users u
       ${whereSql}
       ORDER BY u.created_at DESC
       LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, params.pageSize, offset],
    );
    return {
      total,
      items: rowsRes.rows.map((r) => ({
        id: r.id,
        email: r.email,
        fullName: r.full_name,
        isActive: r.is_active,
        isReadOnly: Boolean(r.is_read_only),
        assignedCities: r.assigned_cities ?? [],
        mustChangePassword: Boolean(r.must_change_password),
        lastLoginAt: toIso(r.last_login_at),
        createdAt: toIso(r.created_at)!,
        updatedAt: toIso(r.updated_at)!,
      })),
    };
  }

  public async findMdaById(db: SqlQueryable, id: string): Promise<MdaUser | null> {
    const res = await db.query<{
      id: string;
      email: string;
      full_name: string;
      is_active: boolean;
      is_read_only: boolean;
      assigned_cities: string[] | null;
      must_change_password: boolean;
      last_login_at: Date | string | null;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `SELECT u.id, u.email, u.full_name, u.is_active, u.is_read_only, u.assigned_cities,
              u.must_change_password, u.last_login_at, u.created_at, u.updated_at
       FROM users u
       JOIN user_roles ur ON ur.user_id = u.id AND ur.role = 'master_data_admin'
       WHERE u.id = $1`,
      [id],
    );
    const r = res.rows[0];
    if (!r) return null;
    return {
      id: r.id,
      email: r.email,
      fullName: r.full_name,
      isActive: r.is_active,
      isReadOnly: Boolean(r.is_read_only),
      assignedCities: r.assigned_cities ?? [],
      mustChangePassword: Boolean(r.must_change_password),
      lastLoginAt: toIso(r.last_login_at),
      createdAt: toIso(r.created_at)!,
      updatedAt: toIso(r.updated_at)!,
    };
  }

  public async listSellers(
    db: SqlQueryable,
    params: { page: number; pageSize: number; status?: string | undefined; search?: string | undefined },
  ): Promise<{ items: AdminSellerSummary[]; total: number }> {
    const conds: string[] = [];
    const values: unknown[] = [];
    if (params.status) {
      values.push(params.status);
      conds.push(`c.status = $${values.length}`);
    }
    if (params.search) {
      values.push(`%${params.search.trim()}%`);
      conds.push(
        `(LOWER(c.code) LIKE LOWER($${values.length}) OR LOWER(c.legal_name) LIKE LOWER($${values.length}) OR LOWER(c.display_name) LIKE LOWER($${values.length}))`,
      );
    }
    const whereSql = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM clients c ${whereSql}`,
      values,
    );
    const total = Number(countRes.rows[0]?.count ?? 0);
    const offset = (params.page - 1) * params.pageSize;

    const rowsRes = await db.query<{
      id: string;
      code: string;
      legal_name: string;
      display_name: string;
      status: string;
      billing_email: string;
      governance_reason: string | null;
      product_count: string;
      store_count: string;
      contract_count: string;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `SELECT c.id, c.code, c.legal_name, c.display_name, c.status, c.billing_email,
              c.governance_reason,
              (SELECT COUNT(*)::text FROM products p WHERE p.client_id = c.id) AS product_count,
              (SELECT COUNT(*)::text FROM client_warehouse_allocations a WHERE a.client_id = c.id AND a.is_active = true) AS store_count,
              (SELECT COUNT(*)::text FROM client_contracts cc WHERE cc.client_id = c.id) AS contract_count,
              c.created_at, c.updated_at
       FROM clients c
       ${whereSql}
       ORDER BY c.created_at DESC
       LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, params.pageSize, offset],
    );

    return {
      total,
      items: rowsRes.rows.map((r) => ({
        id: r.id,
        code: r.code,
        legalName: r.legal_name,
        displayName: r.display_name,
        status: r.status,
        billingEmail: r.billing_email,
        city: null,
        governanceReason: r.governance_reason,
        productCount: Number(r.product_count),
        storeCount: Number(r.store_count),
        contractCount: Number(r.contract_count),
        totalSalesInr: 0,
        createdAt: toIso(r.created_at)!,
        updatedAt: toIso(r.updated_at)!,
      })),
    };
  }

  public async findSellerDetail(db: SqlQueryable, sellerId: string): Promise<AdminSellerDetail | null> {
    const sellerRes = await db.query<{
      id: string;
      code: string;
      legal_name: string;
      display_name: string;
      status: string;
      billing_email: string;
      billing_address: string;
      tax_identifier: string | null;
      governance_reason: string | null;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `SELECT id, code, legal_name, display_name, status, billing_email, billing_address,
              tax_identifier, governance_reason, created_at, updated_at
       FROM clients
       WHERE id = $1`,
      [sellerId],
    );
    const s = sellerRes.rows[0];
    if (!s) return null;

    const [contactsRes, productsRes, contractsRes, govRes, storeCountRes] = await Promise.all([
      db.query<{ id: string; name: string; role: string; email: string; phone: string | null; is_primary: boolean }>(
        `SELECT id, name, role, email, phone, is_primary FROM client_contacts WHERE client_id = $1 ORDER BY is_primary DESC`,
        [sellerId],
      ),
      db.query<{ id: string; sku_code: string; name: string; category: string | null; status: string }>(
        `SELECT id, sku_code, name, category, status FROM products WHERE client_id = $1 ORDER BY created_at DESC LIMIT 100`,
        [sellerId],
      ),
      db.query<{ id: string; contract_number: string; version: number; status: string; effective_date: Date | string; expiry_date: Date | string | null }>(
        `SELECT id, contract_number, version, status, effective_date, expiry_date FROM client_contracts WHERE client_id = $1 ORDER BY version DESC`,
        [sellerId],
      ),
      db.query<{ id: string; action: string; reason: string; before_status: string | null; after_status: string | null; actor_id: string; created_at: Date | string }>(
        `SELECT id, action, reason, before_status, after_status, actor_id, created_at
         FROM governance_actions
         WHERE target_type = 'seller' AND target_id = $1
         ORDER BY created_at DESC`,
        [sellerId],
      ),
      db.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM client_warehouse_allocations WHERE client_id = $1 AND is_active = true`,
        [sellerId],
      ),
    ]);

    return {
      id: s.id,
      code: s.code,
      legalName: s.legal_name,
      displayName: s.display_name,
      status: s.status,
      billingEmail: s.billing_email,
      billingAddress: s.billing_address,
      taxIdentifier: s.tax_identifier,
      city: null,
      governanceReason: s.governance_reason,
      productCount: productsRes.rows.length,
      storeCount: Number(storeCountRes.rows[0]?.count ?? 0),
      contractCount: contractsRes.rows.length,
      totalSalesInr: 0,
      createdAt: toIso(s.created_at)!,
      updatedAt: toIso(s.updated_at)!,
      contacts: contactsRes.rows.map((c) => ({
        id: c.id,
        name: c.name,
        role: c.role,
        email: c.email,
        phone: c.phone,
        isPrimary: c.is_primary,
      })),
      products: productsRes.rows.map((p) => ({
        id: p.id,
        skuCode: p.sku_code,
        name: p.name,
        category: p.category,
        status: p.status,
      })),
      contracts: contractsRes.rows.map((c) => ({
        id: c.id,
        contractNumber: c.contract_number,
        version: c.version,
        status: c.status,
        effectiveDate: String(c.effective_date),
        expiryDate: c.expiry_date ? String(c.expiry_date) : null,
      })),
      governanceHistory: govRes.rows.map((g) => ({
        id: g.id,
        action: g.action,
        reason: g.reason,
        beforeStatus: g.before_status,
        afterStatus: g.after_status,
        actorId: g.actor_id,
        createdAt: toIso(g.created_at)!,
      })),
    };
  }

  public async listBuyers(
    db: SqlQueryable,
    params: { page: number; pageSize: number; status?: string | undefined; search?: string | undefined },
  ): Promise<{ items: AdminBuyerSummary[]; total: number }> {
    const conds: string[] = [];
    const values: unknown[] = [];
    if (params.status) {
      values.push(params.status);
      conds.push(`b.status = $${values.length}`);
    }
    if (params.search) {
      values.push(`%${params.search.trim()}%`);
      conds.push(
        `(LOWER(COALESCE(b.name, '')) LIKE LOWER($${values.length}) OR LOWER(COALESCE(b.email, '')) LIKE LOWER($${values.length}) OR b.phone_masked LIKE $${values.length})`,
      );
    }
    const whereSql = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM buyers b ${whereSql}`,
      values,
    );
    const total = Number(countRes.rows[0]?.count ?? 0);
    const offset = (params.page - 1) * params.pageSize;

    const rowsRes = await db.query<{
      id: string;
      phone_masked: string;
      name: string | null;
      email: string | null;
      status: 'active' | 'blocked' | 'deletion_pending' | 'deleted';
      blocked_reason: string | null;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `SELECT id, phone_masked, name, email, status, blocked_reason, created_at, updated_at
       FROM buyers b
       ${whereSql}
       ORDER BY b.created_at DESC
       LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, params.pageSize, offset],
    );

    return {
      total,
      items: rowsRes.rows.map((r) => ({
        id: r.id,
        phoneMasked: r.phone_masked,
        name: r.name,
        email: r.email,
        status: r.status,
        blockedReason: r.blocked_reason,
        orderCount: 0,
        complaintCount: 0,
        createdAt: toIso(r.created_at)!,
        updatedAt: toIso(r.updated_at)!,
      })),
    };
  }

  public async findBuyerDetail(db: SqlQueryable, buyerId: string): Promise<AdminBuyerDetail | null> {
    const res = await db.query<{
      id: string;
      phone_masked: string;
      name: string | null;
      email: string | null;
      status: 'active' | 'blocked' | 'deletion_pending' | 'deleted';
      blocked_reason: string | null;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `SELECT id, phone_masked, name, email, status, blocked_reason, created_at, updated_at
       FROM buyers WHERE id = $1`,
      [buyerId],
    );
    const r = res.rows[0];
    if (!r) return null;

    const govRes = await db.query<{
      id: string;
      action: string;
      reason: string;
      before_status: string | null;
      after_status: string | null;
      actor_id: string;
      created_at: Date | string;
    }>(
      `SELECT id, action, reason, before_status, after_status, actor_id, created_at
       FROM governance_actions
       WHERE target_type = 'buyer' AND target_id = $1
       ORDER BY created_at DESC`,
      [buyerId],
    );

    return {
      id: r.id,
      phoneMasked: r.phone_masked,
      name: r.name,
      email: r.email,
      status: r.status,
      blockedReason: r.blocked_reason,
      orderCount: 0,
      complaintCount: 0,
      createdAt: toIso(r.created_at)!,
      updatedAt: toIso(r.updated_at)!,
      addresses: [],
      orders: [],
      complaints: [],
      governanceHistory: govRes.rows.map((g) => ({
        id: g.id,
        action: g.action,
        reason: g.reason,
        beforeStatus: g.before_status,
        afterStatus: g.after_status,
        actorId: g.actor_id,
        createdAt: toIso(g.created_at)!,
      })),
    };
  }

  public async listStoreOversight(db: SqlQueryable): Promise<AdminStoreOversight[]> {
    const res = await db.query<{
      id: string;
      code: string;
      name: string;
      warehouse_type: string;
      status: string;
      city: string;
      state: string;
      is_paused: boolean;
      pause_reason: string | null;
      pause_until: Date | string | null;
      location_count: string;
      occupied_count: string;
    }>(
      `SELECT w.id, w.code, w.name, w.warehouse_type, w.status, w.city, w.state,
              COALESCE(w.is_paused, false) AS is_paused, w.pause_reason, w.pause_until,
              (SELECT COUNT(*)::text FROM locations l WHERE l.warehouse_id = w.id) AS location_count,
              (SELECT COUNT(DISTINCT ib.location_id)::text FROM inventory_balances ib WHERE ib.warehouse_id = w.id AND ib.on_hand_qty_base > 0) AS occupied_count
       FROM warehouses w
       ORDER BY w.created_at DESC`,
    );

    return res.rows.map((r) => {
      const locCount = Number(r.location_count);
      const occCount = Number(r.occupied_count);
      return {
        id: r.id,
        code: r.code,
        name: r.name,
        warehouseType: r.warehouse_type,
        status: r.status,
        city: r.city,
        state: r.state,
        isPaused: r.is_paused,
        pauseReason: r.pause_reason,
        pauseUntil: toIso(r.pause_until),
        locationCount: locCount,
        utilizationPct: locCount > 0 ? Math.min(100, Math.round((occCount / locCount) * 100)) : 0,
        slaCompliancePct: 100,
      };
    });
  }

  public async listLatestSettings(db: SqlQueryable): Promise<PlatformSettingEntry[]> {
    const res = await db.query<{
      setting_key: string;
      value: Record<string, unknown>;
      version: number;
      effective_from: Date | string;
      updated_by: string | null;
      reason: string | null;
      created_at: Date | string;
    }>(
      `SELECT DISTINCT ON (setting_key)
              setting_key, value, version, effective_from, updated_by, reason, created_at
       FROM platform_settings
       ORDER BY setting_key ASC, version DESC`,
    );
    return res.rows.map((r) => ({
      settingKey: r.setting_key,
      value: r.value,
      version: r.version,
      effectiveFrom: toIso(r.effective_from)!,
      updatedBy: r.updated_by,
      reason: r.reason,
      createdAt: toIso(r.created_at)!,
    }));
  }

  public async listAuditLogs(
    db: SqlQueryable,
    params: { page: number; pageSize: number; entityType?: string | undefined; actorId?: string | undefined; action?: string | undefined; search?: string | undefined },
  ): Promise<{ items: AdminAuditLogEntry[]; total: number }> {
    const conds: string[] = [];
    const values: unknown[] = [];
    if (params.entityType) {
      values.push(params.entityType);
      conds.push(`entity_type = $${values.length}`);
    }
    if (params.actorId) {
      values.push(params.actorId);
      conds.push(`actor_id = $${values.length}`);
    }
    if (params.action) {
      values.push(params.action);
      conds.push(`action = $${values.length}`);
    }
    if (params.search) {
      values.push(`%${params.search.trim()}%`);
      conds.push(`(LOWER(COALESCE(reason, '')) LIKE LOWER($${values.length}) OR LOWER(action) LIKE LOWER($${values.length}) OR LOWER(entity_type) LIKE LOWER($${values.length}))`);
    }
    const whereSql = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const unionSql = `
      SELECT id, 'audit_logs'::text AS source, entity_type, entity_id::text AS entity_id,
             action, actor_id, actor_role, actor_ip, reason, previous_value, new_value, created_at
      FROM audit_logs
      UNION ALL
      SELECT id, 'governance_actions'::text AS source, target_type AS entity_type, target_id::text AS entity_id,
             action, actor_id::text AS actor_id, actor_role, actor_ip, reason,
             jsonb_build_object('status', before_status) AS previous_value,
             jsonb_build_object('status', after_status) AS new_value,
             created_at
      FROM governance_actions
    `;

    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM (${unionSql}) logs ${whereSql}`,
      values,
    );
    const total = Number(countRes.rows[0]?.count ?? 0);
    const offset = (params.page - 1) * params.pageSize;

    const rowsRes = await db.query<{
      id: string;
      source: 'audit_logs' | 'governance_actions';
      entity_type: string;
      entity_id: string;
      action: string;
      actor_id: string;
      actor_role: string;
      actor_ip: string | null;
      reason: string | null;
      previous_value: unknown;
      new_value: unknown;
      created_at: Date | string;
    }>(
      `SELECT * FROM (${unionSql}) logs
       ${whereSql}
       ORDER BY created_at DESC
       LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, params.pageSize, offset],
    );

    return {
      total,
      items: rowsRes.rows.map((r) => ({
        id: r.id,
        source: r.source,
        entityType: r.entity_type,
        entityId: r.entity_id,
        action: r.action,
        actorId: r.actor_id,
        actorRole: r.actor_role,
        actorIp: r.actor_ip,
        reason: r.reason,
        previousValue: r.previous_value ?? null,
        newValue: r.new_value ?? null,
        createdAt: toIso(r.created_at)!,
      })),
    };
  }

  public async recordGovernanceAndAudit(
    db: SqlQueryable,
    entry: {
      actorId: string;
      actorRole: string;
      actorIp?: string | undefined;
      targetType: 'seller' | 'buyer' | 'store' | 'mda' | 'setting';
      targetId: string;
      action: string;
      reason: string;
      beforeStatus?: string | null;
      afterStatus?: string | null;
      previousValue?: unknown;
      newValue?: unknown;
      warehouseId?: string | null;
      requestId: string;
    },
  ): Promise<void> {
    await db.query(
      `INSERT INTO governance_actions (id, actor_id, actor_role, actor_ip, target_type, target_id, action, reason, before_status, after_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        randomUUID(),
        entry.actorId,
        entry.actorRole,
        entry.actorIp ?? null,
        entry.targetType,
        entry.targetId,
        entry.action,
        entry.reason,
        entry.beforeStatus ?? null,
        entry.afterStatus ?? null,
      ],
    );
    await db.query(
      `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, actor_ip, source_system, request_id, previous_value, new_value, reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'admin_console', $9, $10::jsonb, $11::jsonb, $12)`,
      [
        randomUUID(),
        entry.targetType,
        entry.targetId,
        entry.warehouseId ?? null,
        entry.action,
        entry.actorId,
        entry.actorRole,
        entry.actorIp ?? null,
        entry.requestId,
        JSON.stringify(entry.previousValue ?? { status: entry.beforeStatus ?? null }),
        JSON.stringify(entry.newValue ?? { status: entry.afterStatus ?? null }),
        entry.reason,
      ],
    );
  }

  public async getMasterLookups(db: SqlQueryable, roles: MasterLookups['roles']): Promise<MasterLookups> {
    const [statesRes, citiesRes, pincodesRes, uomsRes, gstRes, hsnRes] = await Promise.all([
      db.query<{ id: string; code: string; name: string; country_code: string }>(
        `SELECT id, code, name, country_code FROM states WHERE is_active = true ORDER BY name ASC`,
      ),
      db.query<{ id: string; state_id: string; code: string; name: string; is_serviceable: boolean; cod_enabled: boolean }>(
        `SELECT id, state_id, code, name, is_serviceable, cod_enabled FROM cities ORDER BY name ASC`,
      ),
      db.query<{ code: string; city_id: string; area_name: string | null; lat: number | null; lng: number | null; is_serviceable: boolean }>(
        `SELECT code, city_id, area_name, lat, lng, is_serviceable FROM pincodes ORDER BY code ASC`,
      ),
      db.query<{ code: string; name: string; dimension: string; base_unit_code: string | null; conversion_factor: string }>(
        `SELECT code, name, dimension, base_unit_code, conversion_factor FROM uom_master WHERE is_active = true ORDER BY code ASC`,
      ),
      db.query<{ rate: string; label: string }>(
        `SELECT rate::text, label FROM gst_slabs WHERE is_active = true ORDER BY gst_slabs.rate ASC`,
      ),
      db.query<{ code: string; description: string; gst_rate: string }>(
        `SELECT code, description, gst_rate::text FROM hsn_master WHERE is_active = true ORDER BY code ASC`,
      ),
    ]);

    return {
      states: statesRes.rows.map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        countryCode: r.country_code,
      })),
      cities: citiesRes.rows.map((r) => ({
        id: r.id,
        stateId: r.state_id,
        code: r.code,
        name: r.name,
        isServiceable: r.is_serviceable,
        codEnabled: r.cod_enabled,
      })),
      pincodes: pincodesRes.rows.map((r) => ({
        code: r.code,
        cityId: r.city_id,
        areaName: r.area_name,
        lat: r.lat,
        lng: r.lng,
        isServiceable: r.is_serviceable,
      })),
      uoms: uomsRes.rows.map((r) => ({
        code: r.code,
        name: r.name,
        dimension: r.dimension,
        baseUnitCode: r.base_unit_code,
        conversionFactor: Number(r.conversion_factor),
      })),
      gstSlabs: gstRes.rows.map((r) => ({ rate: Number(r.rate), label: r.label })),
      hsnCodes: hsnRes.rows.map((r) => ({
        code: r.code,
        description: r.description,
        gstRate: Number(r.gst_rate),
      })),
      roles,
    };
  }
}

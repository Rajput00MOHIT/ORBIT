import { randomUUID } from 'node:crypto';
import type { DarkStoreSummary, StorageUnitType, ZoneType } from '@ops/contracts';
import type { SqlQueryable } from '../../db/connection.js';

export function toIso(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

export interface StoreRow {
  id: string;
  code: string;
  name: string;
  warehouse_type: string;
  status: string;
  timezone: string;
  address_line1: string;
  address_line2: string;
  city: string;
  state: string;
  postal_code: string;
  country: string;
  lat: number | null;
  lng: number | null;
  service_radius_km: string | number | null;
  service_area_geojson: Record<string, unknown> | null;
  service_pincodes: string[];
  sla_minutes: number;
  max_orders_per_hour: number;
  max_concurrent_riders: number;
  opening_hours: Record<string, unknown>;
  contact_phone: string | null;
  manager_user_id: string | null;
  wizard_draft_state: Record<string, unknown>;
  is_paused: boolean;
  pause_reason: string | null;
  zone_count?: string;
  bay_count?: string;
  location_count?: string;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface StoreZoneRow {
  id: string;
  warehouse_id: string;
  code: string;
  name: string;
  environment_type: string;
  hazard_class: string;
  zone_type_code: string | null;
  temp_min_c: string | number | null;
  temp_max_c: string | number | null;
  area_sqft: string | number | null;
  color: string | null;
  status: string;
}

export interface StoreBayRow {
  id: string;
  warehouse_id: string;
  zone_id: string;
  zone_code: string;
  location_code: string;
  pick_sequence: number | null;
  floor_x: number | null;
  floor_y: number | null;
  status: string;
}

export interface StoreCategoryMapRow {
  id: string;
  warehouse_id: string;
  category_id: string;
  category_name: string;
  category_slug: string;
  zone_id: string;
  zone_code: string;
  zone_name: string;
  preferred_bay_ids: string[];
}

export function mapDarkStoreSummary(row: StoreRow): DarkStoreSummary {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    warehouseType: row.warehouse_type,
    status: row.status,
    city: row.city,
    state: row.state,
    postalCode: row.postal_code,
    lat: row.lat === null ? null : Number(row.lat),
    lng: row.lng === null ? null : Number(row.lng),
    slaMinutes: Number(row.sla_minutes ?? 15),
    zoneCount: Number(row.zone_count ?? 0),
    bayCount: Number(row.bay_count ?? 0),
    locationCount: Number(row.location_count ?? 0),
    isPaused: Boolean(row.is_paused),
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
  };
}

export class MasterDataRepository {
  public async listZoneTypes(db: SqlQueryable, includeInactive = false): Promise<ZoneType[]> {
    const res = await db.query<{
      code: string;
      name: string;
      requires_temp: boolean;
      default_temp_min_c: string | number | null;
      default_temp_max_c: string | number | null;
      default_color: string;
      is_system: boolean;
      is_active: boolean;
    }>(
      `SELECT * FROM zone_types ${includeInactive ? '' : 'WHERE is_active = true'} ORDER BY is_system DESC, name ASC`,
    );
    return res.rows.map((r) => ({
      code: r.code,
      name: r.name,
      requiresTemp: r.requires_temp,
      defaultTempMinC: r.default_temp_min_c === null ? null : Number(r.default_temp_min_c),
      defaultTempMaxC: r.default_temp_max_c === null ? null : Number(r.default_temp_max_c),
      defaultColor: r.default_color,
      isSystem: r.is_system,
      isActive: r.is_active,
    }));
  }

  public async listStorageUnitTypes(
    db: SqlQueryable,
    includeInactive = false,
  ): Promise<StorageUnitType[]> {
    const res = await db.query<{
      code: string;
      name: string;
      default_levels: number;
      default_slots_per_level: number;
      default_length_cm: string | number;
      default_width_cm: string | number;
      default_height_cm: string | number;
      default_max_weight_kg: string | number;
      is_system: boolean;
      is_active: boolean;
    }>(
      `SELECT * FROM storage_unit_types ${includeInactive ? '' : 'WHERE is_active = true'} ORDER BY is_system DESC, name ASC`,
    );
    return res.rows.map((r) => ({
      code: r.code,
      name: r.name,
      defaultLevels: Number(r.default_levels),
      defaultSlotsPerLevel: Number(r.default_slots_per_level),
      defaultLengthCm: Number(r.default_length_cm),
      defaultWidthCm: Number(r.default_width_cm),
      defaultHeightCm: Number(r.default_height_cm),
      defaultMaxWeightKg: Number(r.default_max_weight_kg),
      isSystem: r.is_system,
      isActive: r.is_active,
    }));
  }

  public async listStores(
    db: SqlQueryable,
    query: { page: number; pageSize: number; status?: string | undefined; search?: string | undefined },
  ) {
    const conds: string[] = [];
    const params: unknown[] = [];

    if (query.status) {
      params.push(query.status);
      conds.push(`w.status = $${params.length}`);
    }
    if (query.search?.trim()) {
      params.push(`%${query.search.trim()}%`);
      conds.push(`(w.name ILIKE $${params.length} OR w.code ILIKE $${params.length} OR w.city ILIKE $${params.length})`);
    }
    const whereSql = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
    const countRes = await db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM warehouses w ${whereSql}`,
      params,
    );
    const total = Number(countRes.rows[0]?.cnt ?? 0);
    const offset = (query.page - 1) * query.pageSize;

    const rowsRes = await db.query<StoreRow>(
      `SELECT w.*,
              (SELECT COUNT(*)::text FROM zones z WHERE z.warehouse_id = w.id AND z.status <> 'inactive') AS zone_count,
              (SELECT COUNT(*)::text FROM locations l WHERE l.warehouse_id = w.id AND l.level_type = 'aisle' AND l.status <> 'inactive') AS bay_count,
              (SELECT COUNT(*)::text FROM locations l WHERE l.warehouse_id = w.id AND l.is_leaf_storable = true AND l.status <> 'inactive') AS location_count
       FROM warehouses w
       ${whereSql}
       ORDER BY w.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, query.pageSize, offset],
    );

    return {
      items: rowsRes.rows.map(mapDarkStoreSummary),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        totalItems: total,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      },
    };
  }

  public async getStoreRaw(db: SqlQueryable, storeId: string): Promise<StoreRow | null> {
    const res = await db.query<StoreRow>(
      `SELECT w.*,
              (SELECT COUNT(*)::text FROM zones z WHERE z.warehouse_id = w.id AND z.status <> 'inactive') AS zone_count,
              (SELECT COUNT(*)::text FROM locations l WHERE l.warehouse_id = w.id AND l.level_type = 'aisle' AND l.status <> 'inactive') AS bay_count,
              (SELECT COUNT(*)::text FROM locations l WHERE l.warehouse_id = w.id AND l.is_leaf_storable = true AND l.status <> 'inactive') AS location_count
       FROM warehouses w
       WHERE w.id = $1`,
      [storeId],
    );
    return res.rows[0] ?? null;
  }

  public async getStoreDetail(db: SqlQueryable, storeId: string) {
    const store = await this.getStoreRaw(db, storeId);
    if (!store) return null;

    const zonesRes = await db.query<StoreZoneRow>(
      `SELECT id, warehouse_id, code, name, environment_type, hazard_class,
              zone_type_code, temp_min_c, temp_max_c, area_sqft, color, status
       FROM zones
       WHERE warehouse_id = $1
       ORDER BY code ASC`,
      [storeId],
    );
    const baysRes = await db.query<StoreBayRow>(
      `SELECT l.id, l.warehouse_id, l.zone_id, z.code AS zone_code,
              l.location_code, l.pick_sequence, l.floor_x, l.floor_y, l.status
       FROM locations l
       JOIN zones z ON z.id = l.zone_id
       WHERE l.warehouse_id = $1 AND l.level_type = 'aisle'
       ORDER BY l.pick_sequence ASC NULLS LAST, l.location_code ASC`,
      [storeId],
    );
    const catMapRes = await db.query<StoreCategoryMapRow>(
      `SELECT m.id, m.warehouse_id, m.category_id, c.name AS category_name, c.slug AS category_slug,
              m.zone_id, z.code AS zone_code, z.name AS zone_name, m.preferred_bay_ids
       FROM category_zone_map m
       JOIN categories c ON c.id = m.category_id
       JOIN zones z ON z.id = m.zone_id
       WHERE m.warehouse_id = $1
       ORDER BY c.name ASC`,
      [storeId],
    );
    const leafSampleRes = await db.query<{
      id: string;
      location_code: string;
      zone_id: string;
      level_type: string;
      status: string;
      storage_unit_type_code: string | null;
    }>(
      `SELECT id, location_code, zone_id, level_type, status, storage_unit_type_code
       FROM locations
       WHERE warehouse_id = $1 AND is_leaf_storable = true
       ORDER BY location_code ASC
       LIMIT 200`,
      [storeId],
    );
    const equipRes = await db.query<{
      id: string;
      asset_tag: string;
      name: string;
      category: string;
      status: string;
      notes: string | null;
    }>(
      `SELECT id, asset_tag, name, category, status, notes
       FROM equipment
       WHERE warehouse_id = $1
       ORDER BY asset_tag ASC`,
      [storeId],
    );

    return {
      ...mapDarkStoreSummary(store),
      addressLine1: store.address_line1,
      addressLine2: store.address_line2,
      country: store.country,
      serviceRadiusKm: store.service_radius_km === null ? null : Number(store.service_radius_km),
      serviceAreaGeojson: store.service_area_geojson,
      servicePincodes: store.service_pincodes ?? [],
      maxOrdersPerHour: Number(store.max_orders_per_hour ?? 250),
      maxConcurrentRiders: Number(store.max_concurrent_riders ?? 25),
      openingHours: store.opening_hours ?? { mode: '24x7' },
      contactPhone: store.contact_phone,
      managerUserId: store.manager_user_id,
      wizardDraftState: store.wizard_draft_state ?? {},
      pauseReason: store.pause_reason,
      zones: zonesRes.rows.map((z) => ({
        id: z.id,
        code: z.code,
        name: z.name,
        zoneTypeCode: z.zone_type_code ?? z.environment_type,
        environmentType: z.environment_type,
        tempMinC: z.temp_min_c === null ? null : Number(z.temp_min_c),
        tempMaxC: z.temp_max_c === null ? null : Number(z.temp_max_c),
        areaSqft: z.area_sqft === null ? null : Number(z.area_sqft),
        color: z.color ?? '#1677FF',
        status: z.status,
      })),
      bays: baysRes.rows.map((b) => ({
        id: b.id,
        zoneId: b.zone_id,
        zoneCode: b.zone_code,
        code: b.location_code,
        pickSequence: b.pick_sequence,
        floorX: b.floor_x,
        floorY: b.floor_y,
        status: b.status,
      })),
      categoryMappings: catMapRes.rows.map((m) => ({
        id: m.id,
        categoryId: m.category_id,
        categoryName: m.category_name,
        categorySlug: m.category_slug,
        zoneId: m.zone_id,
        zoneCode: m.zone_code,
        zoneName: m.zone_name,
        preferredBayIds: m.preferred_bay_ids ?? [],
      })),
      locationSample: leafSampleRes.rows.map((l) => ({
        id: l.id,
        locationCode: l.location_code,
        zoneId: l.zone_id,
        levelType: l.level_type,
        status: l.status,
        storageUnitTypeCode: l.storage_unit_type_code,
      })),
      equipment: equipRes.rows.map((e) => ({
        id: e.id,
        assetTag: e.asset_tag,
        name: e.name,
        category: e.category,
        status: e.status,
        notes: e.notes,
      })),
    };
  }

  public async nextDarkStoreCode(db: SqlQueryable, city: string): Promise<string> {
    const cityCode =
      city
        .trim()
        .replace(/[^a-zA-Z]/g, '')
        .slice(0, 3)
        .toUpperCase() || 'STR';
    const res = await db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM warehouses WHERE code LIKE $1`,
      [`DS-${cityCode}-%`],
    );
    const seq = Number(res.rows[0]?.cnt ?? 0) + 1;
    return `DS-${cityCode}-${String(seq).padStart(2, '0')}`;
  }

  public async listCommissionDefaults(db: SqlQueryable) {
    const res = await db.query<{
      id: string | null;
      category_id: string;
      category_name: string;
      category_level: number;
      parent_id: string | null;
      commission_pct: string | number | null;
      effective_from: Date | string | null;
    }>(
      `SELECT cd.id, c.id AS category_id, c.name AS category_name, c.level AS category_level,
              c.parent_id, cd.commission_pct, cd.effective_from
       FROM categories c
       LEFT JOIN commission_defaults cd ON cd.category_id = c.id
       WHERE c.status = 'active'
       ORDER BY c.level ASC, c.sort_order ASC, c.name ASC`,
    );
    return res.rows.map((r) => ({
      id: r.id,
      categoryId: r.category_id,
      categoryName: r.category_name,
      categoryLevel: Number(r.category_level),
      parentId: r.parent_id,
      commissionPct: r.commission_pct === null ? null : Number(r.commission_pct),
      effectiveFrom: r.effective_from
        ? r.effective_from instanceof Date
          ? r.effective_from.toISOString().slice(0, 10)
          : String(r.effective_from).slice(0, 10)
        : null,
    }));
  }

  public async listSellerCommissionContracts(db: SqlQueryable, sellerId: string) {
    const contractsRes = await db.query<{
      id: string;
      client_id: string;
      contract_number: string;
      version: number;
      status: string;
      contract_kind: string;
      effective_date: Date | string;
      expiry_date: Date | string | null;
      auto_renew: boolean;
      payout_cycle: string;
      payment_terms_days: number;
      accepted_at: Date | string | null;
      accepted_by: string | null;
      accepted_ip: string | null;
      signed_file_id: string | null;
      created_at: Date | string;
    }>(
      `SELECT id, client_id, contract_number, version, status, contract_kind,
              effective_date, expiry_date, auto_renew, payout_cycle, payment_terms_days,
              accepted_at, accepted_by, accepted_ip, signed_file_id, created_at
       FROM client_contracts
       WHERE client_id = $1 AND contract_kind = 'commission'
       ORDER BY version DESC, created_at DESC`,
      [sellerId],
    );

    const ids = contractsRes.rows.map((c) => c.id);
    if (ids.length === 0) return [];

    const [ratesRes, feesRes] = await Promise.all([
      db.query<{
        id: string;
        contract_id: string;
        category_id: string;
        category_name: string;
        commission_pct: string | number;
      }>(
        `SELECT r.id, r.contract_id, r.category_id, c.name AS category_name, r.commission_pct
         FROM contract_commission_rates r
         JOIN categories c ON c.id = r.category_id
         WHERE r.contract_id = ANY($1::uuid[])
         ORDER BY c.name ASC`,
        [ids],
      ),
      db.query<{
        id: string;
        contract_id: string;
        fee_type: string;
        amount: string | number;
        unit: string;
      }>(
        `SELECT id, contract_id, fee_type, amount, unit
         FROM contract_fees
         WHERE contract_id = ANY($1::uuid[])`,
        [ids],
      ),
    ]);

    return contractsRes.rows.map((c) => ({
      id: c.id,
      sellerId: c.client_id,
      contractNumber: c.contract_number,
      version: Number(c.version),
      status: c.status,
      effectiveDate:
        c.effective_date instanceof Date
          ? c.effective_date.toISOString().slice(0, 10)
          : String(c.effective_date).slice(0, 10),
      expiryDate: c.expiry_date
        ? c.expiry_date instanceof Date
          ? c.expiry_date.toISOString().slice(0, 10)
          : String(c.expiry_date).slice(0, 10)
        : null,
      autoRenew: c.auto_renew,
      payoutCycle: c.payout_cycle,
      paymentTermsDays: Number(c.payment_terms_days),
      acceptedAt: toIso(c.accepted_at),
      acceptedBy: c.accepted_by,
      signedFileId: c.signed_file_id,
      createdAt: toIso(c.created_at) ?? new Date().toISOString(),
      rates: ratesRes.rows
        .filter((r) => r.contract_id === c.id)
        .map((r) => ({
          id: r.id,
          categoryId: r.category_id,
          categoryName: r.category_name,
          commissionPct: Number(r.commission_pct),
        })),
      fees: feesRes.rows
        .filter((f) => f.contract_id === c.id)
        .map((f) => ({
          id: f.id,
          feeType: f.fee_type,
          amount: Number(f.amount),
          unit: f.unit,
        })),
    }));
  }

  public async insertAuditEntry(
    db: SqlQueryable,
    params: {
      entityType: string;
      entityId: string;
      warehouseId?: string | null;
      action: string;
      actorId: string;
      actorRole: string;
      actorIp?: string | null;
      requestId: string;
      previousValue?: unknown;
      newValue?: unknown;
      reason?: string | null;
    },
  ): Promise<void> {
    await db.query(
      `INSERT INTO audit_logs (
         id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, actor_ip,
         source_system, request_id, previous_value, new_value, reason
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'master_data_console',$9,$10::jsonb,$11::jsonb,$12)`,
      [
        randomUUID(),
        params.entityType,
        params.entityId,
        params.warehouseId ?? null,
        params.action,
        params.actorId,
        params.actorRole,
        params.actorIp ?? null,
        params.requestId,
        params.previousValue !== undefined ? JSON.stringify(params.previousValue) : null,
        params.newValue !== undefined ? JSON.stringify(params.newValue) : null,
        params.reason ?? null,
      ],
    );
  }
}

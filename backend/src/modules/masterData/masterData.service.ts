import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type {
  CreateCategoryInput,
  CreateDarkStoreDraftInput,
  CreateSellerCommissionContractInput,
  CreateSellerInviteInput,
  GenerateLocationsInput,
  SellerReviewDecisionInput,
  UpdateCategoryInput,
} from '@ops/contracts';
import { withTransaction, type DbPool } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import { CategoriesService } from '../categories/categories.service.js';
import { GeoService } from '../geo/geo.service.js';
import { MasterDataRepository, toIso } from './masterData.repository.js';

function mapUnitAbbrev(code: string): string {
  const table: Record<string, string> = {
    rack: 'R',
    shelf: 'SH',
    tray: 'TR',
    bin: 'BN',
    crate: 'CR',
    pallet: 'PL',
    freezer_chest: 'FR',
    chiller_door: 'CD',
    hanging_rail: 'HR',
  };
  return table[code] ?? code.slice(0, 2).toUpperCase();
}

function levelToken(levelIndex: number): string {
  if (levelIndex <= 26) {
    return String.fromCharCode(64 + levelIndex);
  }
  return `L${levelIndex}`;
}

function mapEnvironmentType(zoneTypeCode: string): 'ambient' | 'chilled' | 'frozen' | 'climate_controlled' {
  if (zoneTypeCode === 'chilled' || zoneTypeCode === 'fresh_produce') return 'chilled';
  if (zoneTypeCode === 'frozen') return 'frozen';
  if (zoneTypeCode === 'climate_controlled') return 'climate_controlled';
  return 'ambient';
}

function mapHazardClass(zoneTypeCode: string): 'non_hazardous' | 'flammable' | 'high_value' {
  if (zoneTypeCode === 'hazmat') return 'flammable';
  if (zoneTypeCode === 'high_value') return 'high_value';
  return 'non_hazardous';
}

function mapDeviceEquipmentCategory(cat: 'printer' | 'handheld' | 'tablet'): string {
  if (cat === 'handheld') return 'rf_scanner';
  if (cat === 'printer') return 'packaging_station';
  return 'other_mhe';
}

export class MasterDataService {
  private readonly repo = new MasterDataRepository();
  private readonly categories: CategoriesService;
  private readonly geo: GeoService;

  constructor(private readonly pool: DbPool | null) {
    this.categories = new CategoriesService(pool);
    this.geo = new GeoService(pool);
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

  // --- Masters: Zone Types & Storage Unit Types ---
  public async listZoneTypes(includeInactive = false) {
    return this.repo.listZoneTypes(this.requirePool(), includeInactive);
  }

  public async createZoneType(input: {
    code: string;
    name: string;
    requiresTemp: boolean;
    defaultTempMinC?: number | null | undefined;
    defaultTempMaxC?: number | null | undefined;
    defaultColor: string;
  }) {
    const pool = this.requirePool();
    if (input.requiresTemp && (input.defaultTempMinC == null || input.defaultTempMaxC == null)) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Temperature-controlled zone types require default min and max temperatures.',
      });
    }
    try {
      await pool.query(
        `INSERT INTO zone_types (code, name, requires_temp, default_temp_min_c, default_temp_max_c, default_color, is_system, is_active)
         VALUES ($1,$2,$3,$4,$5,$6,false,true)`,
        [
          input.code,
          input.name,
          input.requiresTemp,
          input.defaultTempMinC ?? null,
          input.defaultTempMaxC ?? null,
          input.defaultColor,
        ],
      );
      const list = await this.repo.listZoneTypes(pool, true);
      return list.find((z) => z.code === input.code)!;
    } catch (err) {
      if ((err as { code?: string })?.code === '23505') {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: `Zone type "${input.code}" already exists.` });
      }
      throw err;
    }
  }

  public async listStorageUnitTypes(includeInactive = false) {
    return this.repo.listStorageUnitTypes(this.requirePool(), includeInactive);
  }

  public async createStorageUnitType(input: {
    code: string;
    name: string;
    defaultLevels: number;
    defaultSlotsPerLevel: number;
    defaultLengthCm: number;
    defaultWidthCm: number;
    defaultHeightCm: number;
    defaultMaxWeightKg: number;
  }) {
    const pool = this.requirePool();
    try {
      await pool.query(
        `INSERT INTO storage_unit_types (
           code, name, default_levels, default_slots_per_level,
           default_length_cm, default_width_cm, default_height_cm, default_max_weight_kg,
           is_system, is_active
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,false,true)`,
        [
          input.code,
          input.name,
          input.defaultLevels,
          input.defaultSlotsPerLevel,
          input.defaultLengthCm,
          input.defaultWidthCm,
          input.defaultHeightCm,
          input.defaultMaxWeightKg,
        ],
      );
      const list = await this.repo.listStorageUnitTypes(pool, true);
      return list.find((u) => u.code === input.code)!;
    } catch (err) {
      if ((err as { code?: string })?.code === '23505') {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: `Storage unit type "${input.code}" already exists.` });
      }
      throw err;
    }
  }

  // --- Dark Stores & 9-Step Wizard ---
  public async listStores(query: { page: number; pageSize: number; status?: string | undefined; search?: string | undefined }) {
    return this.repo.listStores(this.requirePool(), query);
  }

  public async getStoreDetail(storeId: string) {
    const detail = await this.repo.getStoreDetail(this.requirePool(), storeId);
    if (!detail) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Dark store not found.' });
    }
    return detail;
  }

  public async createDarkStoreDraft(
    principal: RequestPrincipal,
    input: CreateDarkStoreDraftInput,
    meta: { requestId: string; actorIp?: string | undefined },
  ) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const id = randomUUID();
      const code = input.code?.trim().toUpperCase() || (await this.repo.nextDarkStoreCode(tx, input.city));
      try {
        await tx.query(
          `INSERT INTO warehouses (
             id, code, name, warehouse_type, status, timezone, working_days, shifts,
             address_line1, address_line2, city, state, postal_code, country, dock_count,
             lat, lng, contact_phone, manager_user_id, wizard_draft_state
           ) VALUES (
             $1,$2,$3,'fulfilment_centre','draft','Asia/Kolkata',
             '["mon","tue","wed","thu","fri","sat","sun"]'::jsonb,
             '[{"name":"24x7 Quick Commerce","startTime":"00:00","endTime":"23:59"}]'::jsonb,
             $4,'',$5,$6,$7,'IN',2,$8,$9,$10,$11,$12::jsonb
           )`,
          [
            id,
            code,
            input.name.trim(),
            input.addressLine1.trim(),
            input.city.trim(),
            input.state.trim(),
            input.postalCode.trim(),
            input.lat ?? null,
            input.lng ?? null,
            input.contactPhone ?? null,
            input.managerUserId ?? null,
            JSON.stringify({ currentStep: 'service-area', completedSteps: ['basic'] }),
          ],
        );
      } catch (err) {
        if ((err as { code?: string })?.code === '23505') {
          throw new AppError({ statusCode: 409, code: 'CONFLICT', message: `Store code "${code}" already exists.` });
        }
        throw err;
      }

      if (input.managerUserId) {
        await tx.query(
          `INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`,
          [input.managerUserId, id],
        );
      }

      await this.repo.insertAuditEntry(tx, {
        entityType: 'warehouse',
        entityId: id,
        warehouseId: id,
        action: 'dark_store_draft_created',
        actorId: principal.userId,
        actorRole: principal.roles[0] ?? 'master_data_admin',
        actorIp: meta.actorIp ?? null,
        requestId: meta.requestId,
        newValue: { code, name: input.name, status: 'draft' },
      });

      return (await this.repo.getStoreDetail(tx, id))!;
    });
  }

  public async saveWizardStep(
    principal: RequestPrincipal,
    storeId: string,
    step: 'basic' | 'service-area' | 'zones' | 'bays' | 'units' | 'category-map' | 'devices',
    payload: Record<string, unknown>,
    meta: { requestId: string; actorIp?: string | undefined },
  ) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const store = await this.repo.getStoreRaw(tx, storeId);
      if (!store) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Dark store not found.' });
      }

      const draftState = { ...(store.wizard_draft_state ?? {}) };
      const completed = new Set<string>(
        Array.isArray(draftState.completedSteps) ? (draftState.completedSteps as string[]) : [],
      );

      if (step === 'basic') {
        const p = payload as {
          name?: string;
          city?: string;
          state?: string;
          addressLine1?: string;
          postalCode?: string;
          lat?: number;
          lng?: number;
          contactPhone?: string;
          managerUserId?: string | null;
          openingHours?: Record<string, unknown>;
        };
        await tx.query(
          `UPDATE warehouses
           SET name = COALESCE($2, name),
               city = COALESCE($3, city),
               state = COALESCE($4, state),
               address_line1 = COALESCE($5, address_line1),
               postal_code = COALESCE($6, postal_code),
               lat = COALESCE($7, lat),
               lng = COALESCE($8, lng),
               contact_phone = COALESCE($9, contact_phone),
               manager_user_id = CASE WHEN $10::boolean THEN $11::uuid ELSE manager_user_id END,
               opening_hours = COALESCE($12::jsonb, opening_hours),
               updated_at = NOW()
           WHERE id = $1`,
          [
            storeId,
            p.name ?? null,
            p.city ?? null,
            p.state ?? null,
            p.addressLine1 ?? null,
            p.postalCode ?? null,
            p.lat ?? null,
            p.lng ?? null,
            p.contactPhone ?? null,
            p.managerUserId !== undefined,
            p.managerUserId ?? null,
            p.openingHours ? JSON.stringify(p.openingHours) : null,
          ],
        );
        if (p.managerUserId) {
          await tx.query(
            `INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`,
            [p.managerUserId, storeId],
          );
        }
      } else if (step === 'service-area') {
        const p = payload as {
          serviceRadiusKm?: number | null;
          serviceAreaGeojson?: Record<string, unknown> | null;
          servicePincodes?: string[];
          slaMinutes?: number;
          maxOrdersPerHour?: number;
          maxConcurrentRiders?: number;
        };
        await tx.query(
          `UPDATE warehouses
           SET service_radius_km = COALESCE($2, service_radius_km),
               service_area_geojson = CASE WHEN $3::boolean THEN $4::jsonb ELSE service_area_geojson END,
               service_pincodes = COALESCE($5::text[], service_pincodes),
               sla_minutes = COALESCE($6, sla_minutes),
               max_orders_per_hour = COALESCE($7, max_orders_per_hour),
               max_concurrent_riders = COALESCE($8, max_concurrent_riders),
               updated_at = NOW()
           WHERE id = $1`,
          [
            storeId,
            p.serviceRadiusKm ?? null,
            p.serviceAreaGeojson !== undefined,
            p.serviceAreaGeojson ? JSON.stringify(p.serviceAreaGeojson) : null,
            p.servicePincodes ?? null,
            p.slaMinutes ?? null,
            p.maxOrdersPerHour ?? null,
            p.maxConcurrentRiders ?? null,
          ],
        );
      } else if (step === 'zones') {
        const p = payload as {
          zones: Array<{
            code: string;
            name: string;
            zoneTypeCode: string;
            tempMinC?: number | null;
            tempMaxC?: number | null;
            areaSqft?: number | null;
            color?: string | null;
          }>;
        };
        const zoneTypes = await this.repo.listZoneTypes(tx, false);
        const typeMap = new Map(zoneTypes.map((zt) => [zt.code, zt]));

        for (const z of p.zones) {
          const zt = typeMap.get(z.zoneTypeCode);
          if (!zt) {
            throw new AppError({
              statusCode: 400,
              code: 'VALIDATION_ERROR',
              message: `Unknown zone type "${z.zoneTypeCode}".`,
            });
          }
          // BRL-1.03 & AC-1.02: Chilled / Frozen / temp-controlled zones must carry valid temp range
          if (zt.requiresTemp) {
            if (z.tempMinC == null || z.tempMaxC == null) {
              throw new AppError({
                statusCode: 400,
                code: 'VALIDATION_ERROR',
                message: `Zone "${z.name}" (${zt.name}) requires min and max temperature range (°C).`,
                details: [{ field: 'tempMinC', message: 'Min and max temperature range required.', code: 'TEMP_REQUIRED' }],
              });
            }
            if (z.tempMinC >= z.tempMaxC) {
              throw new AppError({
                statusCode: 400,
                code: 'VALIDATION_ERROR',
                message: `Zone "${z.name}" min temperature (${z.tempMinC}°C) must be lower than max temperature (${z.tempMaxC}°C).`,
              });
            }
          }
          const upperCode = z.code.trim().toUpperCase();
          const existingZone = await tx.query<{ id: string }>(
            `SELECT id FROM zones WHERE warehouse_id = $1 AND code = $2`,
            [storeId, upperCode],
          );
          if (existingZone.rows[0]) {
            await tx.query(
              `UPDATE zones
               SET name = $2, environment_type = $3, hazard_class = $4,
                   zone_type_code = $5, temp_min_c = $6, temp_max_c = $7,
                   area_sqft = $8, color = $9, status = 'active', updated_at = NOW()
               WHERE id = $1`,
              [
                existingZone.rows[0].id,
                z.name.trim(),
                mapEnvironmentType(z.zoneTypeCode),
                mapHazardClass(z.zoneTypeCode),
                z.zoneTypeCode,
                z.tempMinC ?? null,
                z.tempMaxC ?? null,
                z.areaSqft ?? null,
                z.color ?? zt.defaultColor,
              ],
            );
          } else {
            await tx.query(
              `INSERT INTO zones (
                 id, warehouse_id, code, name, environment_type, hazard_class,
                 client_allocation_mode, status, zone_type_code, temp_min_c, temp_max_c,
                 area_sqft, color
               ) VALUES ($1,$2,$3,$4,$5,$6,'shared','active',$7,$8,$9,$10,$11)`,
              [
                randomUUID(),
                storeId,
                upperCode,
                z.name.trim(),
                mapEnvironmentType(z.zoneTypeCode),
                mapHazardClass(z.zoneTypeCode),
                z.zoneTypeCode,
                z.tempMinC ?? null,
                z.tempMaxC ?? null,
                z.areaSqft ?? null,
                z.color ?? zt.defaultColor,
              ],
            );
          }
        }
      } else if (step === 'bays') {
        const p = payload as {
          zoneId: string;
          bays?: Array<{
            code: string;
            name: string;
            pickSequence: number;
            floorX?: number | null;
            floorY?: number | null;
          }>;
          bulkRange?: {
            prefix: string;
            startNumber: number;
            endNumber: number;
            startPickSequence: number;
          };
        };

        const zoneRes = await tx.query<{ id: string; code: string }>(
          `SELECT id, code FROM zones WHERE id = $1 AND warehouse_id = $2`,
          [p.zoneId, storeId],
        );
        if (!zoneRes.rows[0]) {
          throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Zone not found in this dark store.' });
        }

        const baysToCreate: Array<{
          code: string;
          pickSequence: number;
          floorX: number | null;
          floorY: number | null;
        }> = [];

        if (p.bulkRange) {
          if (p.bulkRange.endNumber < p.bulkRange.startNumber) {
            throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'bulkRange endNumber must be >= startNumber.' });
          }
          let seq = p.bulkRange.startPickSequence;
          for (let n = p.bulkRange.startNumber; n <= p.bulkRange.endNumber; n += 1) {
            const bayCode = `${p.bulkRange.prefix.toUpperCase()}${String(n).padStart(2, '0')}`;
            baysToCreate.push({
              code: bayCode,
              pickSequence: seq++,
              floorX: (n - p.bulkRange.startNumber) % 10,
              floorY: Math.floor((n - p.bulkRange.startNumber) / 10),
            });
          }
        } else if (p.bays) {
          for (const b of p.bays) {
            baysToCreate.push({
              code: b.code.trim().toUpperCase(),
              pickSequence: b.pickSequence,
              floorX: b.floorX ?? null,
              floorY: b.floorY ?? null,
            });
          }
        }

        for (const bay of baysToCreate) {
          const id = randomUUID();
          const qrPayload = JSON.stringify({
            v: 1,
            kind: 'location',
            warehouseId: storeId,
            warehouseCode: store.code,
            locationId: id,
            locationCode: bay.code,
          });
          try {
            await tx.query(
              `INSERT INTO locations (
                 id, warehouse_id, zone_id, parent_location_id, location_code, barcode_value, qr_payload,
                 level_type, location_type, is_leaf_storable,
                 is_putaway_eligible, is_picking_eligible, is_replenishment_eligible, is_receiving_eligible, is_dispatch_eligible,
                 capacity_enforcement, status, pick_sequence, floor_x, floor_y
               ) VALUES (
                 $1,$2,$3,NULL,$4,$4,$5,
                 'aisle','picking',false,
                 false,false,false,false,false,
                 'none','active',$6,$7,$8
               )`,
              [id, storeId, p.zoneId, bay.code, qrPayload, bay.pickSequence, bay.floorX, bay.floorY],
            );
          } catch (err) {
            if ((err as { code?: string })?.code === '23505') {
              throw new AppError({
                statusCode: 409,
                code: 'CONFLICT',
                message: `Bay code "${bay.code}" or pick sequence ${bay.pickSequence} already exists in this store.`,
              });
            }
            throw err;
          }
        }
      } else if (step === 'units') {
        draftState.unitSpecs = payload.specs ?? payload;
      } else if (step === 'category-map') {
        const p = payload as {
          mappings: Array<{ categoryId: string; zoneId: string; preferredBayIds: string[] }>;
        };
        for (const m of p.mappings) {
          const zoneRes = await tx.query<{ id: string }>(
            `SELECT id FROM zones WHERE id = $1 AND warehouse_id = $2`,
            [m.zoneId, storeId],
          );
          if (!zoneRes.rows[0]) {
            throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'Mapped zone does not belong to this dark store.' });
          }
          if (m.preferredBayIds.length > 0) {
            const bayCheck = await tx.query<{ cnt: string }>(
              `SELECT COUNT(*)::text AS cnt FROM locations
               WHERE warehouse_id = $1 AND zone_id = $2 AND level_type = 'aisle' AND id = ANY($3::uuid[])`,
              [storeId, m.zoneId, m.preferredBayIds],
            );
            if (Number(bayCheck.rows[0]?.cnt ?? 0) !== m.preferredBayIds.length) {
              throw new AppError({
                statusCode: 400,
                code: 'VALIDATION_ERROR',
                message: 'One or more preferred bay IDs do not belong to the mapped zone.',
              });
            }
          }
          await tx.query(
            `INSERT INTO category_zone_map (id, warehouse_id, category_id, zone_id, preferred_bay_ids)
             VALUES ($1,$2,$3,$4,$5::uuid[])
             ON CONFLICT (warehouse_id, category_id) DO UPDATE
             SET zone_id = EXCLUDED.zone_id,
                 preferred_bay_ids = EXCLUDED.preferred_bay_ids,
                 updated_at = NOW()`,
            [randomUUID(), storeId, m.categoryId, m.zoneId, m.preferredBayIds],
          );
        }
      } else if (step === 'devices') {
        const p = payload as {
          devices: Array<{ assetTag: string; name: string; category: 'printer' | 'handheld' | 'tablet' }>;
        };
        draftState.devices = p.devices;
        for (const dev of p.devices) {
          await tx.query(
            `INSERT INTO equipment (id, warehouse_id, asset_tag, name, category, status, condition, notes)
             VALUES ($1,$2,$3,$4,$5,'available','good',$6)
             ON CONFLICT (warehouse_id, asset_tag) DO UPDATE
             SET name = EXCLUDED.name,
                 category = EXCLUDED.category,
                 notes = EXCLUDED.notes,
                 updated_at = NOW()`,
            [
              randomUUID(),
              storeId,
              dev.assetTag.trim().toUpperCase(),
              dev.name.trim(),
              mapDeviceEquipmentCategory(dev.category),
              `device_type:${dev.category}`,
            ],
          );
        }
      }

      completed.add(step);
      draftState.completedSteps = Array.from(completed);
      draftState.currentStep = step;
      await tx.query(`UPDATE warehouses SET wizard_draft_state = $2::jsonb, updated_at = NOW() WHERE id = $1`, [
        storeId,
        JSON.stringify(draftState),
      ]);

      await this.repo.insertAuditEntry(tx, {
        entityType: 'warehouse',
        entityId: storeId,
        warehouseId: storeId,
        action: `dark_store_wizard_step_${step}`,
        actorId: principal.userId,
        actorRole: principal.roles[0] ?? 'master_data_admin',
        actorIp: meta.actorIp ?? null,
        requestId: meta.requestId,
        newValue: { step },
      });

      return (await this.repo.getStoreDetail(tx, storeId))!;
    });
  }

  public async generateLocations(
    principal: RequestPrincipal,
    storeId: string,
    input: GenerateLocationsInput,
    meta: { requestId: string; actorIp?: string | undefined },
  ) {
    const pool = this.requirePool();
    const store = await this.repo.getStoreRaw(pool, storeId);
    if (!store) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Dark store not found.' });
    }

    const bayIds = Array.from(new Set(input.specs.map((s) => s.bayId)));
    const baysRes = await pool.query<{
      id: string;
      zone_id: string;
      zone_code: string;
      location_code: string;
    }>(
      `SELECT l.id, l.zone_id, z.code AS zone_code, l.location_code
       FROM locations l
       JOIN zones z ON z.id = l.zone_id
       WHERE l.warehouse_id = $1 AND l.level_type = 'aisle' AND l.id = ANY($2::uuid[])`,
      [storeId, bayIds],
    );
    const bayMap = new Map(baysRes.rows.map((b) => [b.id, b]));
    for (const spec of input.specs) {
      if (!bayMap.has(spec.bayId)) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: `Bay ${spec.bayId} not found in dark store ${store.code}.`,
        });
      }
    }

    interface PlannedRow {
      id: string;
      zoneId: string;
      parentId: string;
      code: string;
      levelType: 'rack' | 'shelf' | 'bin';
      isLeafStorable: boolean;
      unitTypeCode: string;
      lengthCm: number;
      widthCm: number;
      heightCm: number;
      maxWeightKg: number;
      maxUnits: number | null;
      volumeCbm: number;
    }

    const plannedUnits: PlannedRow[] = [];
    const plannedLevels: PlannedRow[] = [];
    const plannedBins: PlannedRow[] = [];
    const storeCode = store.code.toUpperCase();
    const pattern = input.codePattern || '{store}-{zone}-{bay}-{unit}{n}-{level}{slot}';
    const bayUnitSeq = new Map<string, number>();

    for (const spec of input.specs) {
      const bay = bayMap.get(spec.bayId)!;
      const zoneCode = bay.zone_code.toUpperCase();
      const bayCode = bay.location_code.startsWith(`${zoneCode}-`)
        ? bay.location_code.slice(zoneCode.length + 1)
        : bay.location_code;
      const unitCode = mapUnitAbbrev(spec.storageUnitTypeCode);
      const volumeCbm = Number(
        Math.max(0.0001, (spec.lengthCm * spec.widthCm * spec.heightCm) / 1_000_000).toFixed(4),
      );

      for (let u = 1; u <= spec.quantity; u += 1) {
        const nextIdx = (bayUnitSeq.get(bay.id) ?? 0) + 1;
        bayUnitSeq.set(bay.id, nextIdx);
        const nToken = String(nextIdx).padStart(2, '0');
        const unitId = randomUUID();
        const unitLocationCode = `${storeCode}-${zoneCode}-${bayCode}-${unitCode}${nToken}`;

        plannedUnits.push({
          id: unitId,
          zoneId: bay.zone_id,
          parentId: bay.id,
          code: unitLocationCode,
          levelType: 'rack',
          isLeafStorable: false,
          unitTypeCode: spec.storageUnitTypeCode,
          lengthCm: spec.lengthCm,
          widthCm: spec.widthCm,
          heightCm: spec.heightCm,
          maxWeightKg: spec.maxWeightKg,
          maxUnits: null,
          volumeCbm,
        });

        for (let lv = 1; lv <= spec.levels; lv += 1) {
          const lvToken = levelToken(lv);
          const shelfId = randomUUID();
          const shelfCode = `${unitLocationCode}-${lvToken}`;
          plannedLevels.push({
            id: shelfId,
            zoneId: bay.zone_id,
            parentId: unitId,
            code: shelfCode,
            levelType: 'shelf',
            isLeafStorable: false,
            unitTypeCode: spec.storageUnitTypeCode,
            lengthCm: spec.lengthCm,
            widthCm: spec.widthCm,
            heightCm: spec.heightCm,
            maxWeightKg: spec.maxWeightKg,
            maxUnits: null,
            volumeCbm,
          });

          for (let sl = 1; sl <= spec.slotsPerLevel; sl += 1) {
            const slotToken = String(sl).padStart(2, '0');
            const binCode = pattern
              .replace('{store}', storeCode)
              .replace('{zone}', zoneCode)
              .replace('{bay}', bayCode)
              .replace('{unit}', unitCode)
              .replace('{n}', nToken)
              .replace('{level}', lvToken)
              .replace('{slot}', slotToken);
            plannedBins.push({
              id: randomUUID(),
              zoneId: bay.zone_id,
              parentId: shelfId,
              code: binCode,
              levelType: 'bin',
              isLeafStorable: true,
              unitTypeCode: spec.storageUnitTypeCode,
              lengthCm: spec.lengthCm,
              widthCm: spec.widthCm,
              heightCm: spec.heightCm,
              maxWeightKg: spec.maxWeightKg,
              maxUnits: spec.maxUnitsPerSlot ?? null,
              volumeCbm,
            });
          }
        }
      }
    }

    if (input.dryRun) {
      return {
        dryRun: true,
        storeId,
        storeCode,
        totalUnits: plannedUnits.length,
        totalLevels: plannedLevels.length,
        totalBins: plannedBins.length,
        estimatedLabelsCount: plannedBins.length + plannedUnits.length,
        sampleCodes: plannedBins.slice(0, 15).map((b) => b.code),
      };
    }

    await withTransaction(pool, async (tx) => {
      const insertBatch = async (rows: PlannedRow[]) => {
        const chunkSize = 400;
        for (let i = 0; i < rows.length; i += chunkSize) {
          const chunk = rows.slice(i, i + chunkSize);
          const values: unknown[] = [];
          const placeholders: string[] = [];
          for (let idx = 0; idx < chunk.length; idx += 1) {
            const r = chunk[idx]!;
            const base = idx * 17;
            const qrPayload = JSON.stringify({
              v: 1,
              kind: 'location',
              warehouseId: storeId,
              warehouseCode: storeCode,
              locationId: r.id,
              locationCode: r.code,
            });
            placeholders.push(
              `($${base + 1},$${base + 2},$${base + 3},$${base + 4},$${base + 5},$${base + 5},$${base + 6},$${base + 7},$${base + 8},$${base + 9},$${base + 9},$${base + 9},false,false,false,'advisory',$${base + 10},'kg',$${base + 11},'cbm',$${base + 12},$${base + 13},$${base + 14},$${base + 15},$${base + 16},'cm','active',$${base + 17})`,
            );
            values.push(
              r.id,
              storeId,
              r.zoneId,
              r.parentId,
              r.code,
              qrPayload,
              r.levelType,
              r.isLeafStorable ? 'storage' : 'picking',
              r.isLeafStorable,
              r.maxWeightKg,
              r.volumeCbm,
              r.maxUnits,
              r.maxUnits != null ? 'unit' : null,
              r.lengthCm,
              r.widthCm,
              r.heightCm,
              r.unitTypeCode,
            );
          }

          await tx.query(
            `INSERT INTO locations (
               id, warehouse_id, zone_id, parent_location_id, location_code, barcode_value, qr_payload,
               level_type, location_type, is_leaf_storable,
               is_putaway_eligible, is_picking_eligible, is_replenishment_eligible, is_receiving_eligible, is_dispatch_eligible,
               capacity_enforcement, max_weight, weight_unit, max_volume, volume_unit,
               max_units, unit_of_measure, length_val, width_val, height_val, dimension_unit,
               status, storage_unit_type_code
             ) VALUES ${placeholders.join(',')}`,
            values,
          );
        }
      };

      try {
        await insertBatch(plannedUnits);
        await insertBatch(plannedLevels);
        await insertBatch(plannedBins);
      } catch (err) {
        if ((err as { code?: string })?.code === '23505') {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Generated location codes collide with existing locations in this dark store.',
          });
        }
        throw err;
      }

      const nextDraft = { ...(store.wizard_draft_state ?? {}) };
      const completed = new Set<string>(
        Array.isArray(nextDraft.completedSteps) ? (nextDraft.completedSteps as string[]) : [],
      );
      completed.add('units');
      completed.add('locations');
      nextDraft.completedSteps = Array.from(completed);
      await tx.query(`UPDATE warehouses SET wizard_draft_state = $2::jsonb, updated_at = NOW() WHERE id = $1`, [
        storeId,
        JSON.stringify(nextDraft),
      ]);

      await this.repo.insertAuditEntry(tx, {
        entityType: 'warehouse',
        entityId: storeId,
        warehouseId: storeId,
        action: 'dark_store_locations_generated',
        actorId: principal.userId,
        actorRole: principal.roles[0] ?? 'master_data_admin',
        actorIp: meta.actorIp ?? null,
        requestId: meta.requestId,
        newValue: {
          unitsCreated: plannedUnits.length,
          levelsCreated: plannedLevels.length,
          binsCreated: plannedBins.length,
        },
      });
    });

    return {
      dryRun: false,
      storeId,
      storeCode,
      totalUnits: plannedUnits.length,
      totalLevels: plannedLevels.length,
      totalBins: plannedBins.length,
      estimatedLabelsCount: plannedBins.length + plannedUnits.length,
      sampleCodes: plannedBins.slice(0, 15).map((b) => b.code),
    };
  }

  public async getReadinessCheck(storeId: string) {
    const pool = this.requirePool();
    const store = await this.repo.getStoreRaw(pool, storeId);
    if (!store) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Dark store not found.' });
    }

    const [zonesRes, leafRes, mapRes, staffRes] = await Promise.all([
      pool.query<{ id: string; code: string; name: string; zone_type_code: string | null; requires_temp: boolean | null; temp_min_c: string | null; temp_max_c: string | null }>(
        `SELECT z.id, z.code, z.name, z.zone_type_code, zt.requires_temp, z.temp_min_c, z.temp_max_c
         FROM zones z
         LEFT JOIN zone_types zt ON zt.code = z.zone_type_code
         WHERE z.warehouse_id = $1 AND z.status = 'active'`,
        [storeId],
      ),
      pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM locations WHERE warehouse_id = $1 AND is_leaf_storable = true AND status = 'active'`,
        [storeId],
      ),
      pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM category_zone_map WHERE warehouse_id = $1`,
        [storeId],
      ),
      pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM user_warehouse_scopes WHERE warehouse_id = $1`,
        [storeId],
      ),
    ]);

    const missing: string[] = [];
    const hasGeo =
      (store.lat !== null &&
        store.lng !== null &&
        ((store.service_radius_km !== null && Number(store.service_radius_km) > 0) ||
          store.service_area_geojson !== null)) ||
      (store.service_pincodes?.length ?? 0) > 0;
    if (!hasGeo) {
      missing.push('Serviceable area (radius, geojson polygon, or pincodes)');
    }
    if (zonesRes.rows.length === 0) {
      missing.push('At least 1 active storage zone');
    }
    for (const z of zonesRes.rows) {
      if (z.requires_temp && (z.temp_min_c === null || z.temp_max_c === null)) {
        missing.push(`Temperature range missing for zone ${z.code}`);
      }
    }
    if (Number(leafRes.rows[0]?.cnt ?? 0) === 0) {
      missing.push('At least 1 generated storable bin location');
    }
    if (Number(mapRes.rows[0]?.cnt ?? 0) === 0) {
      missing.push('At least 1 category-to-zone mapping');
    }
    if (!store.manager_user_id && Number(staffRes.rows[0]?.cnt ?? 0) === 0) {
      missing.push('Assigned Store Manager / staff scope');
    }

    return {
      ready: missing.length === 0,
      missing,
      checks: {
        geoConfigured: hasGeo,
        zoneCount: zonesRes.rows.length,
        binCount: Number(leafRes.rows[0]?.cnt ?? 0),
        categoryMappingCount: Number(mapRes.rows[0]?.cnt ?? 0),
        managerAssigned: Boolean(store.manager_user_id) || Number(staffRes.rows[0]?.cnt ?? 0) > 0,
      },
    };
  }

  public async activateStore(
    principal: RequestPrincipal,
    storeId: string,
    meta: { requestId: string; actorIp?: string | undefined },
  ) {
    const pool = this.requirePool();
    const readiness = await this.getReadinessCheck(storeId);
    if (!readiness.ready) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: `Dark store cannot be activated yet: ${readiness.missing.join('; ')}.`,
        details: readiness.missing.map((m) => ({ field: 'readiness', message: m, code: 'INCOMPLETE_STORE_SETUP' })),
      });
    }

    await withTransaction(pool, async (tx) => {
      await tx.query(`UPDATE warehouses SET status = 'active', updated_at = NOW() WHERE id = $1`, [storeId]);
      await this.repo.insertAuditEntry(tx, {
        entityType: 'warehouse',
        entityId: storeId,
        warehouseId: storeId,
        action: 'dark_store_activated',
        actorId: principal.userId,
        actorRole: principal.roles[0] ?? 'master_data_admin',
        actorIp: meta.actorIp ?? null,
        requestId: meta.requestId,
        previousValue: { status: 'draft' },
        newValue: { status: 'active' },
      });
    });

    return this.getStoreDetail(storeId);
  }

  public async cloneStore(
    principal: RequestPrincipal,
    sourceStoreId: string,
    input: { code: string; name: string; city?: string | undefined; state?: string | undefined; addressLine1?: string | undefined; postalCode?: string | undefined },
    meta: { requestId: string; actorIp?: string | undefined },
  ) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const source = await this.repo.getStoreDetail(tx, sourceStoreId);
      if (!source) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Source dark store not found.' });
      }
      const newStoreId = randomUUID();
      const newCode = input.code.trim().toUpperCase();
      try {
        await tx.query(
          `INSERT INTO warehouses (
             id, code, name, warehouse_type, status, timezone, working_days, shifts,
             address_line1, address_line2, city, state, postal_code, country, dock_count,
             sla_minutes, max_orders_per_hour, max_concurrent_riders, opening_hours,
             wizard_draft_state
           ) VALUES (
             $1,$2,$3,'fulfilment_centre','draft','Asia/Kolkata',
             '["mon","tue","wed","thu","fri","sat","sun"]'::jsonb,
             '[{"name":"24x7 Quick Commerce","startTime":"00:00","endTime":"23:59"}]'::jsonb,
             $4,$5,$6,$7,$8,$9,2,$10,$11,$12,$13::jsonb,'{"clonedFrom":true}'::jsonb
           )`,
          [
            newStoreId,
            newCode,
            input.name.trim(),
            input.addressLine1 ?? source.addressLine1,
            source.addressLine2,
            input.city ?? source.city,
            input.state ?? source.state,
            input.postalCode ?? source.postalCode,
            source.country,
            source.slaMinutes,
            source.maxOrdersPerHour,
            source.maxConcurrentRiders,
            JSON.stringify(source.openingHours ?? { mode: '24x7' }),
          ],
        );
      } catch (err) {
        if ((err as { code?: string })?.code === '23505') {
          throw new AppError({ statusCode: 409, code: 'CONFLICT', message: `Store code "${newCode}" already exists.` });
        }
        throw err;
      }

      const zoneIdMap = new Map<string, string>();
      for (const z of source.zones) {
        const nzId = randomUUID();
        zoneIdMap.set(z.id, nzId);
        await tx.query(
          `INSERT INTO zones (
             id, warehouse_id, code, name, environment_type, hazard_class,
             client_allocation_mode, status, zone_type_code, temp_min_c, temp_max_c, area_sqft, color
           ) VALUES ($1,$2,$3,$4,$5,'non_hazardous','shared','active',$6,$7,$8,$9,$10)`,
          [
            nzId,
            newStoreId,
            z.code,
            z.name,
            z.environmentType,
            z.zoneTypeCode,
            z.tempMinC,
            z.tempMaxC,
            z.areaSqft,
            z.color,
          ],
        );
      }

      const bayIdMap = new Map<string, string>();
      for (const b of source.bays) {
        const nbId = randomUUID();
        bayIdMap.set(b.id, nbId);
        const mappedZoneId = zoneIdMap.get(b.zoneId)!;
        await tx.query(
          `INSERT INTO locations (
             id, warehouse_id, zone_id, parent_location_id, location_code, barcode_value, qr_payload,
             level_type, location_type, is_leaf_storable,
             is_putaway_eligible, is_picking_eligible, is_replenishment_eligible, is_receiving_eligible, is_dispatch_eligible,
             capacity_enforcement, status, pick_sequence, floor_x, floor_y
           ) VALUES (
             $1,$2,$3,NULL,$4,$4,$5,'aisle','picking',false,
             false,false,false,false,false,'none','active',$6,$7,$8
           )`,
          [
            nbId,
            newStoreId,
            mappedZoneId,
            b.code,
            JSON.stringify({ v: 1, kind: 'location', warehouseId: newStoreId, locationId: nbId, locationCode: b.code }),
            b.pickSequence,
            b.floorX,
            b.floorY,
          ],
        );
      }

      for (const cm of source.categoryMappings) {
        const mappedZoneId = zoneIdMap.get(cm.zoneId);
        if (!mappedZoneId) continue;
        const mappedBays = cm.preferredBayIds.map((bid) => bayIdMap.get(bid)).filter((x): x is string => Boolean(x));
        await tx.query(
          `INSERT INTO category_zone_map (id, warehouse_id, category_id, zone_id, preferred_bay_ids)
           VALUES ($1,$2,$3,$4,$5::uuid[])`,
          [randomUUID(), newStoreId, cm.categoryId, mappedZoneId, mappedBays],
        );
      }

      await this.repo.insertAuditEntry(tx, {
        entityType: 'warehouse',
        entityId: newStoreId,
        warehouseId: newStoreId,
        action: 'dark_store_cloned',
        actorId: principal.userId,
        actorRole: principal.roles[0] ?? 'master_data_admin',
        actorIp: meta.actorIp ?? null,
        requestId: meta.requestId,
        newValue: { sourceStoreId, code: newCode },
      });

      return (await this.repo.getStoreDetail(tx, newStoreId))!;
    });
  }

  public async deleteLocationWithGuard(
    principal: RequestPrincipal,
    storeId: string,
    locationId: string,
    meta: { requestId: string; actorIp?: string | undefined },
  ) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const locRes = await tx.query<{ id: string; location_code: string; level_type: string }>(
        `SELECT id, location_code, level_type FROM locations WHERE id = $1 AND warehouse_id = $2`,
        [locationId, storeId],
      );
      if (!locRes.rows[0]) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Location not found in this dark store.' });
      }

      // Guard 1: active or reserved stock (AC-1.07)
      const stockRes = await tx.query<{ total_qty: string }>(
        `SELECT COALESCE(SUM(on_hand_qty_base + reserved_qty_base), 0)::text AS total_qty
         FROM inventory_balances
         WHERE warehouse_id = $1 AND location_id = $2 AND (on_hand_qty_base > 0 OR reserved_qty_base > 0)`,
        [storeId, locationId],
      );
      const totalStock = Number(stockRes.rows[0]?.total_qty ?? 0);
      if (totalStock > 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot delete location ${locRes.rows[0].location_code} with active stock (${totalStock} units). Block the location instead.`,
        });
      }

      // Guard 2: child locations
      const childRes = await tx.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM locations WHERE parent_location_id = $1`,
        [locationId],
      );
      if (Number(childRes.rows[0]?.cnt ?? 0) > 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Cannot delete structural location while child shelves/bins exist.',
        });
      }

      // Also check if ledger history blocks FK delete -> if referenced in inventory_ledger_entries, deactivate cleanly
      const ledgerRes = await tx.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM inventory_ledger_entries WHERE location_id = $1`,
        [locationId],
      );
      if (Number(ledgerRes.rows[0]?.cnt ?? 0) > 0) {
        await tx.query(`UPDATE locations SET status = 'inactive', updated_at = NOW() WHERE id = $1`, [locationId]);
        return { deleted: false, deactivated: true, locationId };
      }

      await tx.query(`DELETE FROM locations WHERE id = $1`, [locationId]);
      await this.repo.insertAuditEntry(tx, {
        entityType: 'location',
        entityId: locationId,
        warehouseId: storeId,
        action: 'location_deleted',
        actorId: principal.userId,
        actorRole: principal.roles[0] ?? 'master_data_admin',
        actorIp: meta.actorIp ?? null,
        requestId: meta.requestId,
        previousValue: { locationCode: locRes.rows[0].location_code },
      });

      return { deleted: true, deactivated: false, locationId };
    });
  }

  public async generateBulkLocationLabels(
    storeId: string,
    opts: { zoneId?: string | undefined; limit?: number | undefined },
  ) {
    const pool = this.requirePool();
    const store = await this.repo.getStoreRaw(pool, storeId);
    if (!store) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Dark store not found.' });
    }
    const params: unknown[] = [storeId];
    let whereExtra = '';
    if (opts.zoneId) {
      params.push(opts.zoneId);
      whereExtra = `AND l.zone_id = $${params.length}`;
    }
    params.push(Math.min(opts.limit ?? 500, 1000));
    const locs = await pool.query<{
      id: string;
      location_code: string;
      barcode_value: string;
      qr_payload: string;
      zone_code: string;
      level_type: string;
    }>(
      `SELECT l.id, l.location_code, l.barcode_value, l.qr_payload, z.code AS zone_code, l.level_type
       FROM locations l
       JOIN zones z ON z.id = l.zone_id
       WHERE l.warehouse_id = $1 AND l.is_leaf_storable = true AND l.status = 'active' ${whereExtra}
       ORDER BY l.location_code ASC
       LIMIT $${params.length}`,
      params,
    );

    const items = locs.rows.map((r) => ({
      locationId: r.id,
      locationCode: r.location_code,
      barcodeValue: r.barcode_value,
      qrPayload: r.qr_payload,
      zoneCode: r.zone_code,
      size: '50x25mm',
    }));

    return {
      storeId,
      storeCode: store.code,
      labelCount: items.length,
      labels: items,
    };
  }

  // --- Categories Wrapper ---
  public async listCategories(includeInactive = true) {
    return this.categories.listCategories(includeInactive);
  }

  public async listCategoryTree(includeInactive = true) {
    return this.categories.listTree(includeInactive);
  }

  public async getCategoryEffectiveSettings(id: string) {
    return this.categories.getEffectiveSettings(id);
  }

  public async createCategory(input: CreateCategoryInput) {
    return this.categories.createCategory(input);
  }

  public async updateCategory(id: string, input: UpdateCategoryInput) {
    return this.categories.updateCategory(id, input);
  }

  public async deleteCategory(id: string) {
    return this.categories.deleteCategory(id);
  }

  // --- Commission Defaults & Versioned Seller Commission Contracts ---
  public async listCommissionDefaults() {
    return this.repo.listCommissionDefaults(this.requirePool());
  }

  public async updateCommissionDefaults(
    principal: RequestPrincipal,
    items: Array<{ categoryId: string; commissionPct: number; effectiveFrom?: string | undefined }>,
    meta: { requestId: string; actorIp?: string | undefined },
  ) {
    const pool = this.requirePool();
    await withTransaction(pool, async (tx) => {
      for (const item of items) {
        await tx.query(
          `INSERT INTO commission_defaults (id, category_id, commission_pct, effective_from, updated_by)
           VALUES ($1,$2,$3,COALESCE($4::date, CURRENT_DATE),$5)
           ON CONFLICT (category_id) DO UPDATE
           SET commission_pct = EXCLUDED.commission_pct,
               effective_from = EXCLUDED.effective_from,
               updated_by = EXCLUDED.updated_by,
               updated_at = NOW()`,
          [randomUUID(), item.categoryId, item.commissionPct, item.effectiveFrom ?? null, principal.userId],
        );
      }
      await this.repo.insertAuditEntry(tx, {
        entityType: 'commission_defaults',
        entityId: '00000000-0000-4000-8000-000000002000',
        action: 'commission_defaults_updated',
        actorId: principal.userId,
        actorRole: principal.roles[0] ?? 'master_data_admin',
        actorIp: meta.actorIp ?? null,
        requestId: meta.requestId,
        newValue: { count: items.length },
      });
    });
    return this.repo.listCommissionDefaults(pool);
  }

  public async listSellerCommissionContracts(sellerId: string) {
    return this.repo.listSellerCommissionContracts(this.requirePool(), sellerId);
  }

  public async createSellerCommissionContract(
    principal: RequestPrincipal,
    sellerId: string,
    input: CreateSellerCommissionContractInput,
    meta: { requestId: string; actorIp?: string | undefined },
  ) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const sellerRes = await tx.query<{ id: string; code: string }>(
        `SELECT id, code FROM clients WHERE id = $1`,
        [sellerId],
      );
      if (!sellerRes.rows[0]) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Seller not found.' });
      }

      const maxVerRes = await tx.query<{ max_ver: number | null }>(
        `SELECT MAX(version) AS max_ver FROM client_contracts WHERE client_id = $1 AND contract_kind = 'commission'`,
        [sellerId],
      );
      const nextVersion = Number(maxVerRes.rows[0]?.max_ver ?? 0) + 1;
      const contractId = randomUUID();
      const contractNumber =
        input.contractNumber?.trim() ||
        `COMM-${sellerRes.rows[0].code}-V${nextVersion}-${Date.now().toString().slice(-4)}`;
      const billingFreq = input.payoutCycle === 'fortnightly' ? 'biweekly' : 'weekly';
      const createdBy = principal.email || principal.userId;

      await tx.query(
        `INSERT INTO client_contracts (
           id, client_id, warehouse_id, contract_number, version, status,
           effective_date, expiry_date, billing_frequency, free_storage_days, minimum_billing_amount,
           created_by, approved_by, approved_at,
           contract_kind, auto_renew, payout_cycle, payment_terms_days
         ) VALUES (
           $1,$2,NULL,$3,$4,$5,
           $6::date,$7::date,$8,0,0,
           $9,$10,$11::timestamptz,
           'commission',$12,$13,$14
         )`,
        [
          contractId,
          sellerId,
          contractNumber,
          nextVersion,
          input.activateImmediately ? 'active' : 'draft',
          input.effectiveDate,
          input.expiryDate ?? null,
          billingFreq,
          createdBy,
          input.activateImmediately ? `policy:${principal.userId}` : null,
          input.activateImmediately ? new Date().toISOString() : null,
          input.autoRenew,
          input.payoutCycle,
          input.paymentTermsDays,
        ],
      );

      for (const r of input.rates) {
        await tx.query(
          `INSERT INTO contract_commission_rates (id, contract_id, category_id, commission_pct)
           VALUES ($1,$2,$3,$4)`,
          [randomUUID(), contractId, r.categoryId, r.commissionPct],
        );
      }

      for (const f of input.fees) {
        await tx.query(
          `INSERT INTO contract_fees (id, contract_id, fee_type, amount, unit)
           VALUES ($1,$2,$3,$4,$5)`,
          [randomUUID(), contractId, f.feeType, f.amount, f.unit],
        );
      }

      await this.repo.insertAuditEntry(tx, {
        entityType: 'client_contract',
        entityId: contractId,
        action: 'seller_commission_contract_created',
        actorId: principal.userId,
        actorRole: principal.roles[0] ?? 'master_data_admin',
        actorIp: meta.actorIp ?? null,
        requestId: meta.requestId,
        newValue: { sellerId, version: nextVersion, status: input.activateImmediately ? 'active' : 'draft' },
      });

      const list = await this.repo.listSellerCommissionContracts(tx, sellerId);
      return list.find((c) => c.id === contractId)!;
    });
  }

  public async acceptSellerContract(
    principal: RequestPrincipal,
    sellerId: string,
    contractId: string,
    input: { acceptedBy: string; signedFileId?: string | undefined },
    meta: { requestId: string; actorIp?: string | undefined },
  ) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const res = await tx.query<{ id: string; created_by: string; status: string }>(
        `SELECT id, created_by, status FROM client_contracts WHERE id = $1 AND client_id = $2`,
        [contractId, sellerId],
      );
      if (!res.rows[0]) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Commission contract not found.' });
      }
      const createdBy = res.rows[0].created_by;
      const approverLabel =
        input.acceptedBy === createdBy ? `seller_accept:${input.acceptedBy}` : input.acceptedBy;

      await tx.query(
        `UPDATE client_contracts
         SET status = 'active',
             approved_by = COALESCE(approved_by, $2),
             approved_at = COALESCE(approved_at, NOW()),
             accepted_by = $3,
             accepted_at = NOW(),
             accepted_ip = $4,
             signed_file_id = COALESCE($5::uuid, signed_file_id),
             updated_at = NOW()
         WHERE id = $1`,
        [contractId, approverLabel, input.acceptedBy, meta.actorIp ?? null, input.signedFileId ?? null],
      );

      await this.repo.insertAuditEntry(tx, {
        entityType: 'client_contract',
        entityId: contractId,
        action: 'seller_commission_contract_accepted',
        actorId: principal.userId,
        actorRole: principal.roles[0] ?? 'master_data_admin',
        actorIp: meta.actorIp ?? null,
        requestId: meta.requestId,
        newValue: { sellerId, acceptedBy: input.acceptedBy },
      });

      const list = await this.repo.listSellerCommissionContracts(tx, sellerId);
      return list.find((c) => c.id === contractId)!;
    });
  }

  /**
   * Resolves effective commission % at timestamp `at` (AC-1.06):
   * 1. Active seller contract effective on `at` (latest effective_date <= at, then version DESC) -> leaf/parent/root category override
   * 2. Platform commission_defaults -> leaf/parent/root default
   */
  public async resolveCommissionPct(params: {
    sellerId: string;
    categoryId: string;
    at?: Date | string | undefined;
  }): Promise<{
    commissionPct: number;
    source: 'seller_contract' | 'platform_default' | 'fallback';
    contractId: string | null;
    contractVersion: number | null;
    matchedCategoryId: string;
  }> {
    const pool = this.requirePool();
    const atDate =
      params.at instanceof Date
        ? params.at.toISOString().slice(0, 10)
        : typeof params.at === 'string'
          ? new Date(params.at).toISOString().slice(0, 10)
          : new Date().toISOString().slice(0, 10);

    // Get category ancestry [leaf, parent, root]
    const catChainRes = await pool.query<{ id: string }>(
      `WITH RECURSIVE tree AS (
         SELECT id, parent_id, 0 AS depth FROM categories WHERE id = $1
         UNION ALL
         SELECT c.id, c.parent_id, tree.depth + 1
         FROM categories c
         JOIN tree ON c.id = tree.parent_id
       )
       SELECT id FROM tree ORDER BY depth ASC`,
      [params.categoryId],
    );
    const catChain = catChainRes.rows.map((r) => r.id);
    if (catChain.length === 0) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Category not found.' });
    }

    const contractRes = await pool.query<{ id: string; version: number }>(
      `SELECT id, version
       FROM client_contracts
       WHERE client_id = $1
         AND contract_kind = 'commission'
         AND status = 'active'
         AND effective_date <= $2::date
         AND (expiry_date IS NULL OR expiry_date >= $2::date)
       ORDER BY effective_date DESC, version DESC
       LIMIT 1`,
      [params.sellerId, atDate],
    );

    const activeContract = contractRes.rows[0];
    if (activeContract) {
      const ratesRes = await pool.query<{ category_id: string; commission_pct: string | number }>(
        `SELECT category_id, commission_pct
         FROM contract_commission_rates
         WHERE contract_id = $1 AND category_id = ANY($2::uuid[])`,
        [activeContract.id, catChain],
      );
      const rateByCat = new Map(ratesRes.rows.map((r) => [r.category_id, Number(r.commission_pct)]));
      for (const cid of catChain) {
        const pct = rateByCat.get(cid);
        if (pct !== undefined) {
          return {
            commissionPct: pct,
            source: 'seller_contract',
            contractId: activeContract.id,
            contractVersion: Number(activeContract.version),
            matchedCategoryId: cid,
          };
        }
      }
    }

    const defRes = await pool.query<{ category_id: string; commission_pct: string | number }>(
      `SELECT category_id, commission_pct
       FROM commission_defaults
       WHERE category_id = ANY($1::uuid[]) AND effective_from <= $2::date`,
      [catChain, atDate],
    );
    const defByCat = new Map(defRes.rows.map((r) => [r.category_id, Number(r.commission_pct)]));
    for (const cid of catChain) {
      const pct = defByCat.get(cid);
      if (pct !== undefined) {
        return {
          commissionPct: pct,
          source: 'platform_default',
          contractId: null,
          contractVersion: null,
          matchedCategoryId: cid,
        };
      }
    }

    return {
      commissionPct: 10,
      source: 'fallback',
      contractId: null,
      contractVersion: null,
      matchedCategoryId: params.categoryId,
    };
  }

  // --- Seller Invites & Review Queue ---
  public async listSellerInvites() {
    const pool = this.requirePool();
    const res = await pool.query<{
      id: string;
      invite_code: string;
      seller_id: string | null;
      company_name: string | null;
      contact_name: string | null;
      email: string | null;
      phone: string | null;
      status: string;
      expires_at: Date | string;
      submitted_at: Date | string | null;
      created_at: Date | string;
    }>(
      `SELECT id, invite_code, seller_id, company_name, contact_name, email, phone, status, expires_at, submitted_at, created_at
       FROM seller_invites
       ORDER BY created_at DESC`,
    );
    return res.rows.map((r) => ({
      id: r.id,
      inviteCode: r.invite_code,
      sellerId: r.seller_id,
      companyName: r.company_name,
      contactName: r.contact_name,
      email: r.email,
      phone: r.phone,
      status: r.status,
      expiresAt: toIso(r.expires_at)!,
      submittedAt: toIso(r.submitted_at),
      createdAt: toIso(r.created_at)!,
    }));
  }

  public async createSellerInvite(
    principal: RequestPrincipal,
    input: CreateSellerInviteInput,
    meta: { requestId: string; actorIp?: string | undefined },
  ) {
    const pool = this.requirePool();
    const id = randomUUID();
    const rawToken = randomBytes(24).toString('hex');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const inviteCode = `SLR-${rawToken.slice(0, 8).toUpperCase()}`;
    const expiresAt = new Date(Date.now() + input.expiryDays * 24 * 60 * 60 * 1000).toISOString();

    await withTransaction(pool, async (tx) => {
      await tx.query(
        `INSERT INTO seller_invites (
           id, token_hash, invite_code, company_name, contact_name, email, phone, prefill, status, expires_at, created_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,'invited',$9::timestamptz,$10)`,
        [
          id,
          tokenHash,
          inviteCode,
          input.companyName ?? null,
          input.contactName ?? null,
          input.email ?? null,
          input.phone ?? null,
          JSON.stringify(input),
          expiresAt,
          principal.userId,
        ],
      );
      await this.repo.insertAuditEntry(tx, {
        entityType: 'seller_invite',
        entityId: id,
        action: 'seller_invite_created',
        actorId: principal.userId,
        actorRole: principal.roles[0] ?? 'master_data_admin',
        actorIp: meta.actorIp ?? null,
        requestId: meta.requestId,
        newValue: { inviteCode, email: input.email ?? null, expiresAt },
      });
    });

    return {
      id,
      inviteCode,
      token: rawToken,
      inviteUrl: `/seller/onboarding?token=${rawToken}`,
      companyName: input.companyName ?? null,
      email: input.email ?? null,
      status: 'invited',
      expiresAt,
    };
  }

  public async resendSellerInvite(
    principal: RequestPrincipal,
    inviteId: string,
    expiryDays = 7,
    meta: { requestId: string; actorIp?: string | undefined },
  ) {
    const pool = this.requirePool();
    const rawToken = randomBytes(24).toString('hex');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + expiryDays * 24 * 60 * 60 * 1000).toISOString();

    const res = await pool.query<{ id: string; invite_code: string }>(
      `UPDATE seller_invites
       SET token_hash = $2, status = 'invited', expires_at = $3::timestamptz, updated_at = NOW()
       WHERE id = $1
       RETURNING id, invite_code`,
      [inviteId, tokenHash, expiresAt],
    );
    if (!res.rows[0]) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Seller invite not found.' });
    }
    await this.repo.insertAuditEntry(pool, {
      entityType: 'seller_invite',
      entityId: inviteId,
      action: 'seller_invite_resent',
      actorId: principal.userId,
      actorRole: principal.roles[0] ?? 'master_data_admin',
      actorIp: meta.actorIp ?? null,
      requestId: meta.requestId,
      newValue: { expiresAt },
    });

    return {
      id: inviteId,
      inviteCode: res.rows[0].invite_code,
      token: rawToken,
      inviteUrl: `/seller/onboarding?token=${rawToken}`,
      expiresAt,
    };
  }

  public async validateInviteToken(rawToken: string) {
    const pool = this.requirePool();
    const tokenHash = createHash('sha256').update(rawToken.trim()).digest('hex');
    const res = await pool.query<{
      id: string;
      invite_code: string;
      company_name: string | null;
      contact_name: string | null;
      email: string | null;
      phone: string | null;
      status: string;
      expires_at: Date | string;
    }>(
      `SELECT id, invite_code, company_name, contact_name, email, phone, status, expires_at
       FROM seller_invites
       WHERE token_hash = $1`,
      [tokenHash],
    );
    const inv = res.rows[0];
    if (!inv) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Seller invite link is invalid.' });
    }
    if (inv.status === 'revoked') {
      throw new AppError({
        statusCode: 410,
        code: 'CONFLICT',
        message: 'This seller invite link has been revoked.',
        details: [{ field: 'token', message: 'Invite revoked.', code: 'INVITE_REVOKED' }],
      });
    }
    const expTime = new Date(inv.expires_at).getTime();
    if (expTime < Date.now() || inv.status === 'expired') {
      await pool.query(`UPDATE seller_invites SET status = 'expired', updated_at = NOW() WHERE id = $1`, [inv.id]);
      throw new AppError({
        statusCode: 410,
        code: 'CONFLICT',
        message: 'This seller invite link has expired. Please request a fresh invite from Master Data Admin.',
        details: [{ field: 'token', message: 'Invite expired.', code: 'INVITE_EXPIRED' }],
      });
    }
    return {
      id: inv.id,
      inviteCode: inv.invite_code,
      companyName: inv.company_name,
      contactName: inv.contact_name,
      email: inv.email,
      phone: inv.phone,
      status: inv.status,
      expiresAt: toIso(inv.expires_at)!,
    };
  }

  public async listSellerReviewQueue(statusFilter?: string | undefined) {
    const pool = this.requirePool();
    const params: unknown[] = [];
    let whereSql = '';
    if (statusFilter?.trim()) {
      params.push(statusFilter.trim());
      whereSql = `WHERE c.onboarding_status = $1`;
    }
    const res = await pool.query<{
      id: string;
      code: string;
      legal_name: string;
      display_name: string;
      billing_email: string;
      status: string;
      onboarding_status: string;
      gstin: string | null;
      pan: string | null;
      fssai_number: string | null;
      company_type: string | null;
      is_trusted: boolean;
      review_comments: Record<string, unknown>;
      created_at: Date | string;
    }>(
      `SELECT c.id, c.code, c.legal_name, c.display_name, c.billing_email, c.status, c.onboarding_status,
              c.gstin, c.pan, c.fssai_number, c.company_type, c.is_trusted, c.review_comments, c.created_at
       FROM clients c
       ${whereSql}
       ORDER BY CASE WHEN c.onboarding_status IN ('submitted','under_review') THEN 0 ELSE 1 END, c.created_at DESC`,
      params,
    );
    return res.rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.display_name || r.legal_name,
      email: r.billing_email,
      phone: null,
      status: r.status,
      onboardingStatus: r.onboarding_status,
      gstin: r.gstin,
      pan: r.pan,
      fssaiNumber: r.fssai_number,
      companyType: r.company_type,
      isTrusted: r.is_trusted,
      reviewComments: r.review_comments ?? {},
      createdAt: toIso(r.created_at)!,
    }));
  }

  public async reviewSellerApplication(
    principal: RequestPrincipal,
    sellerId: string,
    input: SellerReviewDecisionInput,
    meta: { requestId: string; actorIp?: string | undefined },
  ) {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const sellerRes = await tx.query<{ id: string; code: string; display_name: string; status: string; onboarding_status: string }>(
        `SELECT id, code, display_name, status, onboarding_status FROM clients WHERE id = $1`,
        [sellerId],
      );
      if (!sellerRes.rows[0]) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Seller not found.' });
      }

      if ((input.decision === 'reject' || input.decision === 'request_changes') && !input.reason?.trim()) {
        throw new AppError({
          statusCode: 400,
          code: 'REASON_REQUIRED',
          message: 'A review reason or change request note is required.',
        });
      }

      const nextOnboarding =
        input.decision === 'approve'
          ? 'approved'
          : input.decision === 'reject'
            ? 'rejected'
            : 'changes_requested';
      const nextStatus = input.decision === 'approve' ? 'active' : sellerRes.rows[0].status;

      await tx.query(
        `UPDATE clients
         SET onboarding_status = $2,
             status = $3,
             review_comments = COALESCE($4::jsonb, review_comments),
             updated_at = NOW()
         WHERE id = $1`,
        [
          sellerId,
          nextOnboarding,
          nextStatus,
          JSON.stringify({ ...(input.comments ?? {}), lastReason: input.reason ?? null }),
        ],
      );

      await tx.query(
        `UPDATE seller_invites SET status = $2, updated_at = NOW() WHERE seller_id = $1`,
        [sellerId, nextOnboarding],
      );

      if (input.decision === 'approve' && input.approvedStoreIds?.length) {
        for (const storeId of input.approvedStoreIds) {
          await tx.query(
            `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, ownership_rule, is_active)
             VALUES ($1,$2,$3,'shared_allowed',true)
             ON CONFLICT (client_id, warehouse_id) DO UPDATE SET is_active = true, updated_at = NOW()`,
            [randomUUID(), sellerId, storeId],
          );
        }
      }

      await this.repo.insertAuditEntry(tx, {
        entityType: 'client',
        entityId: sellerId,
        action: `seller_review_${input.decision}`,
        actorId: principal.userId,
        actorRole: principal.roles[0] ?? 'master_data_admin',
        actorIp: meta.actorIp ?? null,
        requestId: meta.requestId,
        previousValue: { onboardingStatus: sellerRes.rows[0].onboarding_status },
        newValue: { onboardingStatus: nextOnboarding, status: nextStatus },
        reason: input.reason ?? null,
      });

      return {
        sellerId,
        onboardingStatus: nextOnboarding,
        status: nextStatus,
      };
    });
  }

  // --- Buyers & Waitlist ---
  public async listBuyers(query: { page: number; pageSize: number; status?: string | undefined; search?: string | undefined }) {
    const pool = this.requirePool();
    const conds: string[] = [];
    const params: unknown[] = [];
    if (query.status) {
      params.push(query.status);
      conds.push(`status = $${params.length}`);
    }
    if (query.search?.trim()) {
      params.push(`%${query.search.trim()}%`);
      conds.push(`(name ILIKE $${params.length} OR email ILIKE $${params.length} OR phone_masked ILIKE $${params.length})`);
    }
    const whereSql = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const cntRes = await pool.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM buyers ${whereSql}`, params);
    const total = Number(cntRes.rows[0]?.cnt ?? 0);
    const offset = (query.page - 1) * query.pageSize;

    const rowsRes = await pool.query<{
      id: string;
      phone_masked: string;
      name: string | null;
      email: string | null;
      status: string;
      blocked_reason: string | null;
      created_at: Date | string;
    }>(
      `SELECT id, phone_masked, name, email, status, blocked_reason, created_at
       FROM buyers ${whereSql}
       ORDER BY created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, query.pageSize, offset],
    );

    return {
      items: rowsRes.rows.map((r) => ({
        id: r.id,
        phoneMasked: r.phone_masked,
        name: r.name,
        email: r.email,
        status: r.status,
        blockedReason: r.blocked_reason,
        createdAt: toIso(r.created_at)!,
      })),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        totalItems: total,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      },
    };
  }

  public async actOnBuyer(
    principal: RequestPrincipal,
    buyerId: string,
    input: { action: 'block' | 'unblock'; reason: string },
    meta: { requestId: string; actorIp?: string | undefined },
  ) {
    const pool = this.requirePool();
    if (input.reason.trim().length < 5) {
      throw new AppError({ statusCode: 400, code: 'REASON_REQUIRED', message: 'Reason of at least 5 characters required.' });
    }
    return withTransaction(pool, async (tx) => {
      const existing = await tx.query<{ id: string; status: string }>(`SELECT id, status FROM buyers WHERE id = $1`, [buyerId]);
      if (!existing.rows[0]) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Buyer not found.' });
      }
      const nextStatus = input.action === 'block' ? 'blocked' : 'active';
      await tx.query(
        `UPDATE buyers
         SET status = $2::varchar(24),
             blocked_reason = CASE WHEN $2::text = 'blocked' THEN $3 ELSE NULL END,
             blocked_at = CASE WHEN $2::text = 'blocked' THEN NOW() ELSE NULL END,
             blocked_by = CASE WHEN $2::text = 'blocked' THEN $4 ELSE NULL END,
             updated_at = NOW()
         WHERE id = $1`,
        [buyerId, nextStatus, input.reason.trim(), principal.userId],
      );
      await this.repo.insertAuditEntry(tx, {
        entityType: 'buyer',
        entityId: buyerId,
        action: `buyer_${input.action}`,
        actorId: principal.userId,
        actorRole: principal.roles[0] ?? 'master_data_admin',
        actorIp: meta.actorIp ?? null,
        requestId: meta.requestId,
        previousValue: { status: existing.rows[0].status },
        newValue: { status: nextStatus },
        reason: input.reason.trim(),
      });
      return { buyerId, status: nextStatus };
    });
  }

  // --- Geo & Waitlist Wrappers ---
  public async resolveGeoStore(params: { lat?: number | undefined; lng?: number | undefined; pincode?: string | undefined }) {
    return this.geo.resolveStore(params);
  }

  public async listServiceableCities() {
    return this.geo.listServiceableCities();
  }

  public async joinWaitlist(input: { phone: string; pincode: string; city?: string | undefined }) {
    return this.geo.joinWaitlist(input);
  }

  public async listWaitlist() {
    return this.geo.listWaitlistSummary();
  }
}

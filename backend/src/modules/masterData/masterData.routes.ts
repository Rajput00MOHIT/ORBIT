import type { FastifyInstance } from 'fastify';
import {
  AcceptSellerContractSchema,
  CloneStoreInputSchema,
  CreateCategorySchema,
  CreateDarkStoreDraftSchema,
  CreateSellerCommissionContractSchema,
  CreateSellerInviteSchema,
  CreateStorageUnitTypeSchema,
  CreateZoneTypeSchema,
  GenerateLocationsInputSchema,
  JoinWaitlistSchema,
  MASTER_DATA_NAV_ROLES,
  MASTER_DATA_ROLES,
  PaginationQuerySchema,
  SellerReviewDecisionSchema,
  StoreBasicStepSchema,
  StoreBaysStepSchema,
  StoreCategoryMapStepSchema,
  StoreDevicesStepSchema,
  StoreServiceAreaStepSchema,
  StoreWizardStepNameSchema,
  StoreZonesStepSchema,
  UpdateCategorySchema,
  UpdateCommissionDefaultsSchema,
} from '@ops/contracts';
import { z } from 'zod';
import type { AppConfig } from '../../config/env.js';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import { MasterDataService } from './masterData.service.js';

const StoreListQuerySchema = PaginationQuerySchema.extend({
  status: z.string().trim().optional(),
  search: z.string().trim().optional(),
});

const BuyerListQuerySchema = PaginationQuerySchema.extend({
  status: z.string().trim().optional(),
  search: z.string().trim().optional(),
});

export function registerMasterDataRoutes(
  app: FastifyInstance,
  _config: AppConfig,
  pool: DbPool | null,
): void {
  const service = new MasterDataService(pool);
  const readGuard = requireRole(MASTER_DATA_NAV_ROLES);
  const writeGuard = requireRole(MASTER_DATA_ROLES);

  // --- Public Geo Serviceability & Waitlist ---
  app.get('/api/v1/geo/check', async (request) => {
    const q = z
      .object({
        lat: z.coerce.number().min(-90).max(90).optional(),
        lng: z.coerce.number().min(-180).max(180).optional(),
        pincode: z.string().trim().optional(),
      })
      .parse(request.query);
    const data = await service.resolveGeoStore({
      lat: q.lat,
      lng: q.lng,
      pincode: q.pincode,
    });
    return {
      success: true,
      data,
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  app.get('/api/v1/geo/cities', async (request) => {
    const data = await service.listServiceableCities();
    return {
      success: true,
      data,
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  app.post('/api/v1/waitlist', async (request) => {
    const body = JoinWaitlistSchema.parse(request.body);
    const data = await service.joinWaitlist(body);
    return {
      success: true,
      data,
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  // Public invite token validation (AC-1.05)
  app.get('/api/v1/seller-invites/validate', async (request) => {
    const q = z.object({ token: z.string().trim().min(4) }).parse(request.query);
    const data = await service.validateInviteToken(q.token);
    return {
      success: true,
      data,
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  // --- Masters: Zone Types & Storage Unit Types ---
  app.get('/api/v1/master-data/zone-types', { preHandler: readGuard }, async (request) => {
    const data = await service.listZoneTypes(true);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/master-data/zone-types', { preHandler: writeGuard }, async (request) => {
    const body = CreateZoneTypeSchema.parse(request.body);
    const data = await service.createZoneType(body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/master-data/storage-unit-types', { preHandler: readGuard }, async (request) => {
    const data = await service.listStorageUnitTypes(true);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/master-data/storage-unit-types', { preHandler: writeGuard }, async (request) => {
    const body = CreateStorageUnitTypeSchema.parse(request.body);
    const data = await service.createStorageUnitType(body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  // --- Manager Lookup for Store Wizard (Zero Manual UUIDs) ---
  app.get('/api/v1/master-data/managers', { preHandler: readGuard }, async (request) => {
    if (!pool) {
      return { success: true, data: [], meta: { requestId: request.id, timestamp: new Date().toISOString() } };
    }
    const res = await pool.query<{ id: string; full_name: string; email: string }>(
      `SELECT DISTINCT u.id, u.full_name, u.email
       FROM users u
       JOIN user_roles ur ON ur.user_id = u.id
       WHERE u.is_active = true
         AND ur.role IN ('store_manager', 'dark_store_manager', 'warehouse_manager', 'inventory_lead')
       ORDER BY u.full_name ASC`,
    );
    return {
      success: true,
      data: res.rows.map((r) => ({ id: r.id, fullName: r.full_name, email: r.email })),
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  // --- Dark Stores & 9-Step Creation Wizard ---
  app.get('/api/v1/master-data/stores', { preHandler: readGuard }, async (request) => {
    const query = StoreListQuerySchema.parse(request.query);
    const data = await service.listStores({
      page: query.page,
      pageSize: query.pageSize,
      status: query.status,
      search: query.search,
    });
    return {
      success: true,
      data,
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  app.get('/api/v1/master-data/stores/:id', { preHandler: readGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const data = await service.getStoreDetail(id);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/master-data/stores/:id/readiness', { preHandler: readGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const data = await service.getReadinessCheck(id);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/master-data/stores', { preHandler: writeGuard }, async (request) => {
    const body = CreateDarkStoreDraftSchema.parse(request.body);
    const data = await service.createDarkStoreDraft(request.principal!, body, {
      requestId: request.id,
      actorIp: request.ip,
    });
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.patch('/api/v1/master-data/stores/:id/steps/:step', { preHandler: writeGuard }, async (request) => {
    const params = z
      .object({ id: z.string().uuid(), step: StoreWizardStepNameSchema })
      .parse(request.params);

    let parsedBody: Record<string, unknown>;
    if (params.step === 'basic') {
      parsedBody = StoreBasicStepSchema.parse(request.body);
    } else if (params.step === 'service-area') {
      parsedBody = StoreServiceAreaStepSchema.parse(request.body);
    } else if (params.step === 'zones') {
      parsedBody = StoreZonesStepSchema.parse(request.body);
    } else if (params.step === 'bays') {
      parsedBody = StoreBaysStepSchema.parse(request.body);
    } else if (params.step === 'category-map') {
      parsedBody = StoreCategoryMapStepSchema.parse(request.body);
    } else if (params.step === 'devices') {
      parsedBody = StoreDevicesStepSchema.parse(request.body);
    } else if (params.step === 'units') {
      parsedBody = z.record(z.string(), z.unknown()).parse(request.body);
    } else {
      throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'Unsupported wizard step.' });
    }

    const data = await service.saveWizardStep(request.principal!, params.id, params.step, parsedBody, {
      requestId: request.id,
      actorIp: request.ip,
    });
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/master-data/stores/:id/locations/generate', { preHandler: writeGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = GenerateLocationsInputSchema.parse(request.body);
    const data = await service.generateLocations(request.principal!, id, body, {
      requestId: request.id,
      actorIp: request.ip,
    });
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.delete('/api/v1/master-data/stores/:id/locations/:locationId', { preHandler: writeGuard }, async (request) => {
    const { id, locationId } = z.object({ id: z.string().uuid(), locationId: z.string().uuid() }).parse(request.params);
    const data = await service.deleteLocationWithGuard(request.principal!, id, locationId, {
      requestId: request.id,
      actorIp: request.ip,
    });
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/master-data/stores/:id/activate', { preHandler: writeGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const data = await service.activateStore(request.principal!, id, {
      requestId: request.id,
      actorIp: request.ip,
    });
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/master-data/stores/:id/clone', { preHandler: writeGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = CloneStoreInputSchema.parse(request.body);
    const data = await service.cloneStore(request.principal!, id, body, {
      requestId: request.id,
      actorIp: request.ip,
    });
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/master-data/stores/:id/labels/locations', { preHandler: readGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = z
      .object({
        zoneId: z.string().uuid().optional(),
        limit: z.number().int().min(1).max(1000).optional(),
      })
      .parse(request.body ?? {});
    const data = await service.generateBulkLocationLabels(id, body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  // --- Categories Master (3-level + Inheritance + Delete Guard) ---
  app.get('/api/v1/master-data/categories', { preHandler: readGuard }, async (request) => {
    const q = z.object({ mode: z.enum(['flat', 'tree']).optional() }).parse(request.query);
    const data = q.mode === 'tree' ? await service.listCategoryTree(true) : await service.listCategories(true);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/master-data/categories/:id/effective', { preHandler: readGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const data = await service.getCategoryEffectiveSettings(id);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/master-data/categories', { preHandler: writeGuard }, async (request) => {
    const body = CreateCategorySchema.parse(request.body);
    const data = await service.createCategory(body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.patch('/api/v1/master-data/categories/:id', { preHandler: writeGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = UpdateCategorySchema.parse(request.body);
    const data = await service.updateCategory(id, body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.delete('/api/v1/master-data/categories/:id', { preHandler: writeGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const data = await service.deleteCategory(id);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  // --- Commission Defaults & Seller Commission Contracts ---
  app.get('/api/v1/master-data/commission-defaults', { preHandler: readGuard }, async (request) => {
    const data = await service.listCommissionDefaults();
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.put('/api/v1/master-data/commission-defaults', { preHandler: writeGuard }, async (request) => {
    const body = UpdateCommissionDefaultsSchema.parse(request.body);
    const data = await service.updateCommissionDefaults(request.principal!, body.items, {
      requestId: request.id,
      actorIp: request.ip,
    });
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/master-data/sellers/:id/contracts', { preHandler: readGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const data = await service.listSellerCommissionContracts(id);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/master-data/sellers/:id/contracts', { preHandler: writeGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = CreateSellerCommissionContractSchema.parse(request.body);
    const data = await service.createSellerCommissionContract(request.principal!, id, body, {
      requestId: request.id,
      actorIp: request.ip,
    });
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/master-data/sellers/:id/contracts/:contractId/accept', { preHandler: writeGuard }, async (request) => {
    const { id, contractId } = z
      .object({ id: z.string().uuid(), contractId: z.string().uuid() })
      .parse(request.params);
    const body = AcceptSellerContractSchema.parse(request.body);
    const data = await service.acceptSellerContract(request.principal!, id, contractId, body, {
      requestId: request.id,
      actorIp: request.ip,
    });
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/master-data/commission/resolve', { preHandler: readGuard }, async (request) => {
    const q = z
      .object({
        sellerId: z.string().uuid(),
        categoryId: z.string().uuid(),
        at: z.string().optional(),
      })
      .parse(request.query);
    const data = await service.resolveCommissionPct(q);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  // --- Seller Invites & Review Queue ---
  app.get('/api/v1/master-data/seller-invites', { preHandler: readGuard }, async (request) => {
    const data = await service.listSellerInvites();
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/master-data/seller-invites', { preHandler: writeGuard }, async (request) => {
    const body = CreateSellerInviteSchema.parse(request.body);
    const data = await service.createSellerInvite(request.principal!, body, {
      requestId: request.id,
      actorIp: request.ip,
    });
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/master-data/seller-invites/:id/resend', { preHandler: writeGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = z.object({ expiryDays: z.number().int().min(1).max(30).default(7) }).parse(request.body ?? {});
    const data = await service.resendSellerInvite(request.principal!, id, body.expiryDays, {
      requestId: request.id,
      actorIp: request.ip,
    });
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/master-data/sellers/review-queue', { preHandler: readGuard }, async (request) => {
    const q = z.object({ status: z.string().optional() }).parse(request.query);
    const data = await service.listSellerReviewQueue(q.status);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/master-data/sellers/:id/review', { preHandler: writeGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = SellerReviewDecisionSchema.parse(request.body);
    const data = await service.reviewSellerApplication(request.principal!, id, body, {
      requestId: request.id,
      actorIp: request.ip,
    });
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  // --- Buyers & Waitlist Demand ---
  app.get('/api/v1/master-data/buyers', { preHandler: readGuard }, async (request) => {
    const query = BuyerListQuerySchema.parse(request.query);
    const data = await service.listBuyers({
      page: query.page,
      pageSize: query.pageSize,
      status: query.status,
      search: query.search,
    });
    return {
      success: true,
      data,
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  app.post('/api/v1/master-data/buyers/:id/actions', { preHandler: writeGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = z
      .object({
        action: z.enum(['block', 'unblock']),
        reason: z.string().trim().min(5).max(500),
      })
      .parse(request.body);
    const data = await service.actOnBuyer(request.principal!, id, body, {
      requestId: request.id,
      actorIp: request.ip,
    });
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/master-data/waitlist', { preHandler: readGuard }, async (request) => {
    const data = await service.listWaitlist();
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });
}

import type { FastifyInstance } from 'fastify';
import {
  BulkImportProductsSchema,
  CreateSellerAsnSchema,
  CreateSellerProductSchema,
  CreateSellerTeamMemberSchema,
  CreateSettlementDisputeSchema,
  SELLER_PORTAL_ROLES,
  SellerOnboardingStepNameSchema,
  UpdateSellerProductSchema,
  UpsertStoreListingSchema,
} from '@ops/contracts';
import { z } from 'zod';
import type { AppConfig } from '../../config/env.js';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import { SellerService } from './seller.service.js';

export function registerSellerRoutes(
  app: FastifyInstance,
  _config: AppConfig,
  pool: DbPool | null,
): void {
  const service = new SellerService(pool);
  const sellerGuard = requireRole(SELLER_PORTAL_ROLES);

  // --- Public Self-Onboarding (FR-2.01 - FR-2.09) ---
  app.get('/api/v1/public/seller-invites/:token', async (request) => {
    const { token } = z.object({ token: z.string().trim().min(4) }).parse(request.params);
    const data = await service.getPublicInviteState(token);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.put('/api/v1/public/seller-invites/:token/steps/:step', async (request) => {
    const { token, step } = z
      .object({ token: z.string().trim().min(4), step: SellerOnboardingStepNameSchema })
      .parse(request.params);
    const body = z.record(z.string(), z.unknown()).parse(request.body ?? {});
    const data = await service.savePublicOnboardingStep(token, step, body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/public/seller-invites/:token/submit', async (request) => {
    const { token } = z.object({ token: z.string().trim().min(4) }).parse(request.params);
    const data = await service.submitPublicOnboarding(token);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  // --- Authenticated Seller Portal ---
  app.get('/api/v1/seller/profile', { preHandler: sellerGuard }, async (request) => {
    const q = z.object({ clientId: z.string().uuid().optional() }).parse(request.query);
    const data = await service.getProfileAndStores(request.principal!, q.clientId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/seller/products', { preHandler: sellerGuard }, async (request) => {
    const q = z.object({ clientId: z.string().uuid().optional(), search: z.string().optional() }).parse(request.query);
    const data = await service.listProducts(request.principal!, {
      ...(q.clientId ? { clientId: q.clientId } : {}),
      ...(q.search ? { search: q.search } : {}),
    });
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/seller/products', { preHandler: sellerGuard }, async (request) => {
    const body = CreateSellerProductSchema.parse(request.body);
    const q = z.object({ clientId: z.string().uuid().optional() }).parse(request.query);
    const data = await service.createProduct(request.principal!, body, { clientId: q.clientId });
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/seller/products/import', { preHandler: sellerGuard }, async (request) => {
    const body = BulkImportProductsSchema.parse(request.body);
    const q = z.object({ clientId: z.string().uuid().optional() }).parse(request.query);
    const data = await service.bulkImportProducts(request.principal!, body.rows, q.clientId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.patch('/api/v1/seller/products/:id', { preHandler: sellerGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = UpdateSellerProductSchema.parse(request.body);
    const q = z.object({ clientId: z.string().uuid().optional() }).parse(request.query);
    const data = await service.updateProduct(request.principal!, id, body, q.clientId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.put('/api/v1/seller/products/:id/listings', { preHandler: sellerGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = UpsertStoreListingSchema.parse(request.body);
    const q = z.object({ clientId: z.string().uuid().optional() }).parse(request.query);
    const data = await service.upsertStoreListing(request.principal!, id, body, q.clientId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/seller/stores/:id/slots', { preHandler: sellerGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const q = z.object({ date: z.string().optional() }).parse(request.query);
    const data = await service.listStoreReceivingSlots(id, q.date);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/seller/asns', { preHandler: sellerGuard }, async (request) => {
    const q = z.object({ clientId: z.string().uuid().optional() }).parse(request.query);
    const data = await service.listAsns(request.principal!, q.clientId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/seller/asns', { preHandler: sellerGuard }, async (request) => {
    const body = CreateSellerAsnSchema.parse(request.body);
    const q = z.object({ clientId: z.string().uuid().optional() }).parse(request.query);
    const data = await service.createAsn(request.principal!, body, q.clientId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.delete('/api/v1/seller/asns/:id', { preHandler: sellerGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const q = z.object({ clientId: z.string().uuid().optional() }).parse(request.query);
    const data = await service.cancelAsn(request.principal!, id, q.clientId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/seller/inventory', { preHandler: sellerGuard }, async (request) => {
    const q = z.object({ clientId: z.string().uuid().optional() }).parse(request.query);
    const data = await service.listSellerInventory(request.principal!, undefined, q.clientId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/seller/inventory/expiry', { preHandler: sellerGuard }, async (request) => {
    const q = z
      .object({ clientId: z.string().uuid().optional(), days: z.coerce.number().int().min(1).max(365).default(30) })
      .parse(request.query);
    const data = await service.listSellerInventory(request.principal!, q.days, q.clientId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/seller/orders', { preHandler: sellerGuard }, async (request) => {
    const q = z.object({ clientId: z.string().uuid().optional() }).parse(request.query);
    const data = await service.listSellerOrdersAndSales(request.principal!, q.clientId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/seller/sales', { preHandler: sellerGuard }, async (request) => {
    const q = z.object({ clientId: z.string().uuid().optional() }).parse(request.query);
    const data = await service.listSellerOrdersAndSales(request.principal!, q.clientId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/seller/settlements', { preHandler: sellerGuard }, async (request) => {
    const q = z.object({ clientId: z.string().uuid().optional() }).parse(request.query);
    const data = await service.listSettlements(request.principal!, q.clientId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/seller/settlements/:id/disputes', { preHandler: sellerGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = CreateSettlementDisputeSchema.parse(request.body);
    const q = z.object({ clientId: z.string().uuid().optional() }).parse(request.query);
    const data = await service.raiseDispute(request.principal!, id, body.reason, q.clientId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/seller/team', { preHandler: sellerGuard }, async (request) => {
    const q = z.object({ clientId: z.string().uuid().optional() }).parse(request.query);
    const data = await service.listTeam(request.principal!, q.clientId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/seller/team', { preHandler: sellerGuard }, async (request) => {
    const body = CreateSellerTeamMemberSchema.parse(request.body);
    const q = z.object({ clientId: z.string().uuid().optional() }).parse(request.query);
    const data = await service.addTeamMember(request.principal!, body, q.clientId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });
}

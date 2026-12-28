import type { FastifyInstance } from 'fastify';
import {
  BUYER_ROLES,
  BuyerAddressInputSchema,
  BuyerProfileUpdateSchema,
  BuyerWaitlistInputSchema,
} from '@ops/contracts';
import { z } from 'zod';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import { GeoService } from '../geo/geo.service.js';
import { BuyersService } from './buyers.service.js';

export function registerBuyersRoutes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new BuyersService(pool);
  const geoService = new GeoService(pool);
  const buyerGuard = requireRole(BUYER_ROLES);

  app.get('/api/v1/buyer/profile', { preHandler: buyerGuard }, async (request) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    const data = await service.getProfile(buyerId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.patch('/api/v1/buyer/profile', { preHandler: buyerGuard }, async (request) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    const body = BuyerProfileUpdateSchema.parse(request.body ?? {});
    const data = await service.updateProfile(buyerId, body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/buyer/addresses', { preHandler: buyerGuard }, async (request) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    const data = await service.listAddresses(buyerId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/buyer/addresses', { preHandler: buyerGuard }, async (request) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    const body = BuyerAddressInputSchema.parse(request.body);
    const data = await service.createAddress(buyerId, body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.patch('/api/v1/buyer/addresses/:id', { preHandler: buyerGuard }, async (request) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = BuyerAddressInputSchema.partial().parse(request.body ?? {});
    const data = await service.updateAddress(buyerId, id, body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.delete('/api/v1/buyer/addresses/:id', { preHandler: buyerGuard }, async (request) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const data = await service.deleteAddress(buyerId, id);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/buyer/wallet', { preHandler: buyerGuard }, async (request) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    const data = await service.getWallet(buyerId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/buyer/waitlist', async (request) => {
    const body = BuyerWaitlistInputSchema.parse(request.body);
    const data = await geoService.joinWaitlist(body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/buyer/account/delete', { preHandler: buyerGuard }, async (request) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    const data = await service.requestAccountDeletion(buyerId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/buyer/wishlist', { preHandler: buyerGuard }, async (request) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    const data = await service.listWishlist(buyerId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/buyer/wishlist/toggle', { preHandler: buyerGuard }, async (request) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    const body = z.object({ productId: z.string().uuid() }).parse(request.body);
    const data = await service.toggleWishlist(buyerId, body.productId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/buyer/products/:productId/reviews', async (request) => {
    const { productId } = z.object({ productId: z.string().uuid() }).parse(request.params);
    const data = await service.listProductReviews(productId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/buyer/products/:productId/reviews', { preHandler: buyerGuard }, async (request) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    const { productId } = z.object({ productId: z.string().uuid() }).parse(request.params);
    const body = z.object({ rating: z.coerce.number().int().min(1).max(5), comment: z.string().trim().min(2).max(500) }).parse(request.body);
    const data = await service.addProductReview(buyerId, productId, body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/buyer/support/tickets', { preHandler: buyerGuard }, async (request) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    const data = await service.listSupportTickets(buyerId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/buyer/support/tickets', { preHandler: buyerGuard }, async (request) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    const body = z.object({
      category: z.string().trim().min(2).max(60),
      subject: z.string().trim().min(2).max(160),
      description: z.string().trim().min(4).max(1000),
      orderId: z.string().uuid().optional(),
    }).parse(request.body);
    const data = await service.createSupportTicket(buyerId, body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/buyer/notifications', { preHandler: buyerGuard }, async (request) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    const data = await service.listNotifications(buyerId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/buyer/notifications/:id/read', { preHandler: buyerGuard }, async (request) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const data = await service.markNotificationRead(buyerId, id);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/buyer/notifications/read-all', { preHandler: buyerGuard }, async (request) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    const data = await service.markAllNotificationsRead(buyerId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/buyer/loyalty', { preHandler: buyerGuard }, async (request) => {
    const buyerId = request.principal!.buyerId ?? request.principal!.userId;
    const data = await service.getLoyalty(buyerId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });
}

import type { FastifyInstance } from 'fastify';
import {
  RIDER_ROLES,
  RiderDeliverSchema,
  RiderFailDeliverySchema,
  RiderLocationPingSchema,
  RiderPickupScanSchema,
  RiderShiftCheckSchema,
} from '@ops/contracts';
import { z } from 'zod';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import { RidersService } from './riders.service.js';

export function registerRidersRoutes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new RidersService(pool);
  const riderGuard = requireRole(RIDER_ROLES);

  app.post('/api/v1/rider/shift/check-in', { preHandler: riderGuard }, async (request) => {
    const riderId = request.principal!.riderId ?? request.principal!.userId;
    const body = RiderShiftCheckSchema.parse(request.body);
    const data = await service.checkIn(riderId, body.lat, body.lng);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/rider/shift/check-out', { preHandler: riderGuard }, async (request) => {
    const riderId = request.principal!.riderId ?? request.principal!.userId;
    const data = await service.checkOut(riderId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/rider/deliveries', { preHandler: riderGuard }, async (request) => {
    const riderId = request.principal!.riderId ?? request.principal!.userId;
    const data = await service.listDeliveries(riderId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/rider/deliveries/:id/pickup-scan', { preHandler: riderGuard }, async (request) => {
    const riderId = request.principal!.riderId ?? request.principal!.userId;
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = RiderPickupScanSchema.parse(request.body);
    const data = await service.pickupScan(riderId, id, body.bagNumber);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/rider/deliveries/:id/deliver', { preHandler: riderGuard }, async (request) => {
    const riderId = request.principal!.riderId ?? request.principal!.userId;
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = RiderDeliverSchema.parse(request.body ?? {});
    const data = await service.deliverOrder(riderId, id, body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/rider/deliveries/:id/fail', { preHandler: riderGuard }, async (request) => {
    const riderId = request.principal!.riderId ?? request.principal!.userId;
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = RiderFailDeliverySchema.parse(request.body);
    const data = await service.failDelivery(riderId, id, body.reason, body.notes);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.post('/api/v1/rider/location', { preHandler: riderGuard }, async (request) => {
    const riderId = request.principal!.riderId ?? request.principal!.userId;
    const body = RiderLocationPingSchema.parse(request.body);
    const data = await service.recordLocationPing(riderId, body);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  app.get('/api/v1/rider/earnings', { preHandler: riderGuard }, async (request) => {
    const riderId = request.principal!.riderId ?? request.principal!.userId;
    const data = await service.getEarnings(riderId);
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });
}

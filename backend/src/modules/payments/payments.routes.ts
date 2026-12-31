import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { BUYER_ROLES, RazorpayTestConfirmSchema } from '@ops/contracts';
import type { AppConfig } from '../../config/env.js';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import { PaymentsService } from './payments.service.js';

export function registerPaymentsRoutes(app: FastifyInstance, config: AppConfig, pool: DbPool | null): void {
  const jwtSecret = config.JWT_SECRET?.trim();
  if (config.NODE_ENV === 'production' && !jwtSecret) {
    throw new Error('JWT_SECRET must be configured in production.');
  }
  const service = new PaymentsService(pool, config.PAYMENT_WEBHOOK_SECRET, jwtSecret || 'orbit-dev-jwt-secret');
  const buyerGuard = requireRole(BUYER_ROLES);

  app.post('/api/v1/webhooks/payments/razorpay', async (request) => {
    const raw = JSON.stringify(request.body ?? {});
    const sig = request.headers['x-razorpay-signature'];
    service.verifyRazorpaySignature(raw, typeof sig === 'string' ? sig : undefined);

    const body = (request.body ?? {}) as {
      event?: string;
      payload?: { payment?: { entity?: { id?: string; order_id?: string } } };
      event_id?: string;
    };
    const eventType = body.event ?? 'payment.captured';
    const paymentEntity = body.payload?.payment?.entity;
    const gatewayOrderId = paymentEntity?.order_id;
    if (!gatewayOrderId) {
      throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'Missing payment.entity.order_id' });
    }
    const eventId = body.event_id ?? `${eventType}:${gatewayOrderId}:${paymentEntity?.id ?? randomUUID()}`;
    const data = await service.processRazorpayEvent({
      eventId,
      eventType,
      gatewayOrderId,
      gatewayPaymentId: paymentEntity?.id,
      payload: body as Record<string, unknown>,
    });
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });

  /** Sandbox/local test payment confirmation endpoint (disabled in production). */
  app.post('/api/v1/buyer/payments/confirm-test', { preHandler: buyerGuard }, async (request) => {
    if (config.NODE_ENV !== 'test' || process.env.ORBIT_LOCAL_MOCK !== '1') {
      throw new AppError({ statusCode: 403, code: 'PERMISSION_DENIED', message: 'Local mock API only.' });
    }
    const body = RazorpayTestConfirmSchema.parse(request.body);
    const data = await service.processRazorpayEvent({
      eventId: `test:${body.gatewayOrderId}`,
      eventType: 'payment.captured',
      gatewayOrderId: body.gatewayOrderId,
      gatewayPaymentId: body.gatewayPaymentId ?? `pay_test_${randomUUID().slice(0, 12)}`,
      payload: { test: true, orderId: body.orderId },
    });
    return { success: true, data, meta: { requestId: request.id, timestamp: new Date().toISOString() } };
  });
}

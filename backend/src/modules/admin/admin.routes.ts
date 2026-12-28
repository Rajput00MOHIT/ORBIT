import type { FastifyInstance } from 'fastify';
import {
  ADMIN_ROLES,
  AdminAuditLogQuerySchema,
  AdminReportQuerySchema,
  AdminReportTypeSchema,
  BuyerGovernanceActionSchema,
  CreateMdaInputSchema,
  PaginationQuerySchema,
  SellerGovernanceActionSchema,
  StorePauseInputSchema,
  UpdateMdaInputSchema,
  UpdatePlatformSettingsSchema,
} from '@ops/contracts';
import { z } from 'zod';
import type { AppConfig } from '../../config/env.js';
import type { DbPool } from '../../db/connection.js';
import { requireAuthentication, requireRole } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import { AdminService, assertValidGovernanceReason } from './admin.service.js';

function toCsv(rows: Array<Record<string, unknown>>): string {
  if (rows.length === 0) return '';
  const headers = Object.keys(rows[0]!);
  const escapeCell = (val: unknown) => {
    const str = val === null || val === undefined ? '' : String(val);
    if (/[",\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  return [
    headers.join(','),
    ...rows.map((row) => headers.map((h) => escapeCell(row[h])).join(',')),
  ].join('\n');
}

export function registerAdminRoutes(
  app: FastifyInstance,
  config: AppConfig,
  pool: DbPool | null,
): void {
  const service = new AdminService(pool);
  const adminGuard = requireRole(ADMIN_ROLES);

  // Feature flags for UI navigation (FR-0.10, AC-0.05)
  app.get('/api/v1/system/features', async (request) => ({
    success: true,
    data: {
      feature3plModules: config.FEATURE_3PL_MODULES,
      platformMode: 'wkqc',
    },
    meta: { requestId: request.id, timestamp: new Date().toISOString() },
  }));

  // Master Lookups (FR-0.09)
  app.get(
    '/api/v1/lookups/master',
    { preHandler: requireAuthentication },
    async (request) => {
      const data = await service.getMasterLookups();
      return {
        success: true,
        data,
        meta: { requestId: request.id, timestamp: new Date().toISOString() },
      };
    },
  );

  // Super Admin Dashboard (FR-0.11)
  app.get('/api/v1/admin/dashboard', { preHandler: adminGuard }, async (request) => {
    const data = await service.getDashboard();
    return {
      success: true,
      data,
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  // MDA Account Management (FR-0.12)
  app.get('/api/v1/admin/master-data-admins', { preHandler: adminGuard }, async (request) => {
    const query = PaginationQuerySchema.extend({
      search: z.string().optional(),
    }).parse(request.query);
    const { items, total } = await service.listMdas(query);
    const totalPages = Math.max(1, Math.ceil(total / query.pageSize));
    return {
      success: true,
      data: {
        items,
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          totalItems: total,
          totalPages,
          hasNextPage: query.page < totalPages,
          hasPreviousPage: query.page > 1,
        },
      },
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  app.post('/api/v1/admin/master-data-admins', { preHandler: adminGuard }, async (request, reply) => {
    const body = CreateMdaInputSchema.parse(request.body);
    const result = await service.createMda(request.principal!, body, {
      requestId: request.id,
      actorIp: request.ip,
    });
    return reply.status(201).send({
      success: true,
      data: result,
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    });
  });

  app.patch('/api/v1/admin/master-data-admins/:id', { preHandler: adminGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = UpdateMdaInputSchema.parse(request.body);
    const data = await service.updateMda(request.principal!, id, body, {
      requestId: request.id,
      actorIp: request.ip,
    });
    return {
      success: true,
      data,
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  app.post('/api/v1/admin/master-data-admins/:id/reset-password', { preHandler: adminGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const data = await service.resetMdaPassword(request.principal!, id, {
      requestId: request.id,
      actorIp: request.ip,
    });
    return {
      success: true,
      data,
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  app.get('/api/v1/admin/master-data-admins/:id/activity', { preHandler: adminGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const query = PaginationQuerySchema.parse(request.query);
    const { items, total } = await service.getMdaActivity(id, query);
    const totalPages = Math.max(1, Math.ceil(total / query.pageSize));
    return {
      success: true,
      data: {
        items,
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          totalItems: total,
          totalPages,
          hasNextPage: query.page < totalPages,
          hasPreviousPage: query.page > 1,
        },
      },
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  // Seller Governance (FR-0.13, BRL-0.01 - BRL-0.03)
  app.get('/api/v1/admin/sellers', { preHandler: adminGuard }, async (request) => {
    const query = PaginationQuerySchema.extend({
      status: z.string().optional(),
      search: z.string().optional(),
    }).parse(request.query);
    const { items, total } = await service.listSellers(query);
    const totalPages = Math.max(1, Math.ceil(total / query.pageSize));
    return {
      success: true,
      data: {
        items,
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          totalItems: total,
          totalPages,
          hasNextPage: query.page < totalPages,
          hasPreviousPage: query.page > 1,
        },
      },
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  app.get('/api/v1/admin/sellers/:id', { preHandler: adminGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const data = await service.getSellerDetail(id);
    return {
      success: true,
      data,
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  app.post('/api/v1/admin/sellers/:id/actions', { preHandler: adminGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const rawBody = (request.body ?? {}) as Record<string, unknown>;
    assertValidGovernanceReason(rawBody.reason);
    const body = SellerGovernanceActionSchema.parse(rawBody);
    const data = await service.executeSellerAction(request.principal!, id, body, {
      requestId: request.id,
      actorIp: request.ip,
    });
    return {
      success: true,
      data,
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  // Buyer Governance (FR-0.14)
  app.get('/api/v1/admin/buyers', { preHandler: adminGuard }, async (request) => {
    const query = PaginationQuerySchema.extend({
      status: z.string().optional(),
      search: z.string().optional(),
    }).parse(request.query);
    const { items, total } = await service.listBuyers(query);
    const totalPages = Math.max(1, Math.ceil(total / query.pageSize));
    return {
      success: true,
      data: {
        items,
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          totalItems: total,
          totalPages,
          hasNextPage: query.page < totalPages,
          hasPreviousPage: query.page > 1,
        },
      },
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  app.get('/api/v1/admin/buyers/:id', { preHandler: adminGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const data = await service.getBuyerDetail(id);
    return {
      success: true,
      data,
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  app.post('/api/v1/admin/buyers/:id/actions', { preHandler: adminGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const rawBody = (request.body ?? {}) as Record<string, unknown>;
    assertValidGovernanceReason(rawBody.reason);
    const body = BuyerGovernanceActionSchema.parse(rawBody);
    const data = await service.executeBuyerAction(request.principal!, id, body, {
      requestId: request.id,
      actorIp: request.ip,
    });
    return {
      success: true,
      data,
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  // Store Oversight & Emergency Pause (FR-0.15)
  app.get('/api/v1/admin/stores', { preHandler: adminGuard }, async (request) => {
    const items = await service.listStores();
    return {
      success: true,
      data: { items },
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  app.post('/api/v1/admin/stores/:id/pause', { preHandler: adminGuard }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const rawBody = (request.body ?? {}) as Record<string, unknown>;
    assertValidGovernanceReason(rawBody.reason);
    const body = StorePauseInputSchema.parse(rawBody);
    const data = await service.pauseStore(request.principal!, id, body, {
      requestId: request.id,
      actorIp: request.ip,
    });
    return {
      success: true,
      data,
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  // Platform Settings (FR-0.16)
  app.get('/api/v1/admin/settings', { preHandler: adminGuard }, async (request) => {
    const items = await service.getSettings();
    return {
      success: true,
      data: { items },
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  app.put('/api/v1/admin/settings', { preHandler: adminGuard }, async (request) => {
    const rawBody = (request.body ?? {}) as Record<string, unknown>;
    assertValidGovernanceReason(rawBody.reason);
    const body = UpdatePlatformSettingsSchema.parse(rawBody);
    const items = await service.updateSettings(request.principal!, body, {
      requestId: request.id,
      actorIp: request.ip,
    });
    return {
      success: true,
      data: { items },
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  // Admin Reports (FR-0.17)
  app.get('/api/v1/admin/reports/:report', { preHandler: adminGuard }, async (request, reply) => {
    const parsedParams = AdminReportTypeSchema.safeParse((request.params as { report?: string }).report);
    if (!parsedParams.success) {
      throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'Unsupported report type.' });
    }
    const query = AdminReportQuerySchema.parse(request.query);
    const data = await service.getReport(parsedParams.data);
    if (query.format === 'csv') {
      const csv = toCsv(data.rows);
      return reply
        .header('Content-Type', 'text/csv; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="admin-${data.report}.csv"`)
        .send(csv);
    }
    return {
      success: true,
      data,
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });

  // Audit Log Viewer (FR-0.06)
  app.get('/api/v1/admin/audit-logs', { preHandler: adminGuard }, async (request) => {
    const query = AdminAuditLogQuerySchema.parse(request.query);
    const { items, total } = await service.listAuditLogs(query);
    const totalPages = Math.max(1, Math.ceil(total / query.pageSize));
    return {
      success: true,
      data: {
        items,
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          totalItems: total,
          totalPages,
          hasNextPage: query.page < totalPages,
          hasPreviousPage: query.page > 1,
        },
      },
      meta: { requestId: request.id, timestamp: new Date().toISOString() },
    };
  });
}

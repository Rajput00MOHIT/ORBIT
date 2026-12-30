import type { FastifyInstance } from 'fastify';
import type { HealthCheckResponse } from '@ops/contracts';
import type { AppConfig } from '../../config/env.js';
import type { DbPool } from '../../db/connection.js';
import type { DbRouter } from '../../db/router.js';
import type { DataPlatformHub } from '../../platform/data-platform.js';
import { buildHealthStatus } from './health.service.js';

export function registerHealthRoutes(
  app: FastifyInstance,
  config: AppConfig,
  pool: DbPool | null,
  dbRouter?: DbRouter,
  dataPlatform?: DataPlatformHub,
): void {
  app.get('/api/v1/health', async (request): Promise<HealthCheckResponse> => {
    const data = await buildHealthStatus(config, pool);
    return {
      success: true,
      data: {
        ...data,
        ...(dbRouter
          ? {
              dbTopology: dbRouter.topology,
              cache: dbRouter.cache.stats(),
            }
          : {}),
        ...(dataPlatform
          ? {
              dataPlatform: dataPlatform.getSummary(),
            }
          : {}),
      } as HealthCheckResponse['data'],
      meta: {
        requestId: request.id,
        timestamp: new Date().toISOString(),
      },
    };
  });

  app.get('/api/v1/platform/data-tiers', async (request) => {
    return {
      success: true,
      data: {
        tiers: dataPlatform?.getSummary() ?? [],
        recentEventCount: dataPlatform?.events.getRecentEvents().length ?? 0,
      },
      meta: {
        requestId: request.id,
        timestamp: new Date().toISOString(),
      },
    };
  });
}

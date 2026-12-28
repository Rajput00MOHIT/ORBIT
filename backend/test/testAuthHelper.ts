import { normalizeRole, type Role } from '@ops/contracts';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

/**
 * Isolated test-only principal resolver. Never registered in production or development runtime.
 */
export const headerTestPrincipalResolver: TestPrincipalResolver = async (request) => {
  if (request.headers['x-unauthenticated'] === 'true') {
    return;
  }

  const actorId = request.headers['x-actor-id'];
  const actorRole = request.headers['x-actor-role'];

  if (typeof actorId === 'string' && actorId.trim().length > 0) {
    const rawRoles =
      typeof actorRole === 'string' && actorRole.trim().length > 0
        ? actorRole.split(',').map((r) => r.trim())
        : ['master_data_admin'];
    const roles = rawRoles
      .map((r) => normalizeRole(r))
      .filter((r): r is Role => r !== null);

    request.principal = {
      userId: actorId.trim(),
      roles: roles.length > 0 ? roles : ['master_data_admin'],
      hasGlobalWarehouseAccess: true,
      warehouseIds: [],
      storeIds: [],
    };
    return;
  }

  request.principal = {
    userId: 'test-admin',
    roles: ['super_admin'],
    hasGlobalWarehouseAccess: true,
    warehouseIds: [],
    storeIds: [],
  };
};

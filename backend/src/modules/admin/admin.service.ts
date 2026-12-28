import { randomBytes, randomUUID } from 'node:crypto';
import {
  RoleSchema,
  type AdminAuditLogEntry,
  type AdminBuyerDetail,
  type AdminBuyerSummary,
  type AdminDashboard,
  type AdminReportType,
  type AdminSellerDetail,
  type AdminSellerSummary,
  type AdminStoreOversight,
  type BuyerGovernanceAction,
  type CreateMdaInput,
  type MasterLookups,
  type MdaUser,
  type PlatformSettingEntry,
  type SellerGovernanceAction,
  type StorePauseInput,
  type UpdateMdaInput,
  type UpdatePlatformSettings,
} from '@ops/contracts';
import { withTransaction, type DbPool } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import { AuthService } from '../auth/auth.service.js';
import { hashPassword } from '../auth/password.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { AdminRepository } from './admin.repository.js';

export function assertValidGovernanceReason(reason: unknown): string {
  if (typeof reason !== 'string' || reason.trim().length < 10) {
    throw new AppError({
      statusCode: 400,
      code: 'REASON_REQUIRED',
      message: 'A reason of at least 10 characters is required for this governance action.',
      details: [{ field: 'reason', message: 'Reason must be at least 10 characters.', code: 'REASON_REQUIRED' }],
    });
  }
  return reason.trim();
}

export class AdminService {
  private readonly repo = new AdminRepository();

  constructor(private readonly pool: DbPool | null) {}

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

  public async getDashboard(): Promise<AdminDashboard> {
    return this.repo.getDashboardMetrics(this.requirePool());
  }

  public async listMdas(query: { page: number; pageSize: number; search?: string | undefined }) {
    return this.repo.listMdas(this.requirePool(), query);
  }

  public async createMda(
    principal: RequestPrincipal,
    input: CreateMdaInput,
    meta: { requestId: string; actorIp?: string | undefined },
  ): Promise<{ mda: MdaUser; inviteToken?: string; temporaryPassword?: string }> {
    const pool = this.requirePool();
    const authService = new AuthService(pool);

    const result = await withTransaction(pool, async (tx) => {
      const existing = await tx.query<{ id: string }>(
        `SELECT id FROM users WHERE LOWER(email) = LOWER($1)`,
        [input.email],
      );
      if (existing.rows.length > 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'An account with this email already exists.',
        });
      }

      const mdaId = randomUUID();
      const isInvite = input.onboardingMode === 'invite';
      const tempPwd = isInvite
        ? undefined
        : input.temporaryPassword || `Mda-${randomBytes(6).toString('base64url')}!9`;
      const passwordHash = await hashPassword(
        tempPwd ?? randomBytes(32).toString('base64url'),
      );

      await tx.query(
        `INSERT INTO users (
           id, email, password_hash, full_name, is_active, has_global_warehouse_access,
           must_change_password, assigned_cities, is_read_only, invited_at, invited_by
         ) VALUES ($1, $2, $3, $4, true, true, $5, $6::text[], $7, $8::timestamptz, $9)`,
        [
          mdaId,
          input.email.toLowerCase(),
          passwordHash,
          input.fullName,
          !isInvite,
          input.assignedCities,
          input.isReadOnly,
          isInvite ? new Date().toISOString() : null,
          isInvite ? principal.userId : null,
        ],
      );

      await tx.query(
        `INSERT INTO user_roles (user_id, role, assigned_by) VALUES ($1, 'master_data_admin', $2)`,
        [mdaId, principal.userId],
      );

      let inviteToken: string | undefined;
      if (isInvite) {
        const tokenData = await authService.issueInviteToken(tx, mdaId, principal.userId);
        inviteToken = tokenData.rawToken;
      }

      await this.repo.recordGovernanceAndAudit(tx, {
        actorId: principal.userId,
        actorRole: principal.roles[0] ?? 'super_admin',
        actorIp: meta.actorIp,
        targetType: 'mda',
        targetId: mdaId,
        action: 'mda.created',
        reason: 'Master Data Admin account provisioned by Super Admin',
        beforeStatus: null,
        afterStatus: 'active',
        newValue: {
          email: input.email.toLowerCase(),
          assignedCities: input.assignedCities,
          isReadOnly: input.isReadOnly,
        },
        requestId: meta.requestId,
      });

      const mda = (await this.repo.findMdaById(tx, mdaId))!;
      return {
        mda,
        ...(inviteToken ? { inviteToken } : {}),
        ...(tempPwd ? { temporaryPassword: tempPwd } : {}),
      };
    });

    if (result.inviteToken) {
      try {
        const origin = process.env.WEB_APP_ORIGIN?.trim() || 'http://localhost:5173';
        const actionUrl = `${origin}/accept-invite?token=${encodeURIComponent(result.inviteToken)}`;
        const notifications = new NotificationsService(pool);
        await notifications.dispatchNotification({
          idempotencyKey: `mda:invite:${result.mda.id}`,
          eventType: 'mda.invited',
          channels: ['email'],
          recipientUserId: result.mda.id,
          recipientAddress: result.mda.email,
          subject: 'Your Warehouse Kinetics Master Data Admin Account',
          body: `Hello ${result.mda.fullName},\n\nActivate your Master Data Admin account: ${actionUrl}`,
          payload: { actionUrl, assignedCities: result.mda.assignedCities },
        });
      } catch {
        // Non-blocking notification dispatch
      }
    }

    return result;
  }

  public async updateMda(
    principal: RequestPrincipal,
    mdaId: string,
    input: UpdateMdaInput,
    meta: { requestId: string; actorIp?: string | undefined },
  ): Promise<MdaUser> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const existing = await this.repo.findMdaById(tx, mdaId);
      if (!existing) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'MDA account not found.' });
      }

      const sets: string[] = ['updated_at = NOW()'];
      const vals: unknown[] = [];
      if (input.fullName !== undefined) {
        vals.push(input.fullName);
        sets.push(`full_name = $${vals.length}`);
      }
      if (input.assignedCities !== undefined) {
        vals.push(input.assignedCities);
        sets.push(`assigned_cities = $${vals.length}::text[]`);
      }
      if (input.isActive !== undefined) {
        vals.push(input.isActive);
        sets.push(`is_active = $${vals.length}`);
      }
      if (input.isReadOnly !== undefined) {
        vals.push(input.isReadOnly);
        sets.push(`is_read_only = $${vals.length}`);
      }
      vals.push(mdaId);
      await tx.query(`UPDATE users SET ${sets.join(', ')} WHERE id = $${vals.length}`, vals);

      const updated = (await this.repo.findMdaById(tx, mdaId))!;
      await this.repo.recordGovernanceAndAudit(tx, {
        actorId: principal.userId,
        actorRole: principal.roles[0] ?? 'super_admin',
        actorIp: meta.actorIp,
        targetType: 'mda',
        targetId: mdaId,
        action: 'mda.updated',
        reason: 'Master Data Admin account updated by Super Admin',
        beforeStatus: existing.isActive ? 'active' : 'inactive',
        afterStatus: updated.isActive ? 'active' : 'inactive',
        previousValue: existing,
        newValue: updated,
        requestId: meta.requestId,
      });

      return updated;
    });
  }

  public async resetMdaPassword(
    principal: RequestPrincipal,
    mdaId: string,
    meta: { requestId: string; actorIp?: string | undefined },
  ): Promise<{ resetRequested: true }> {
    const pool = this.requirePool();
    const existing = await this.repo.findMdaById(pool, mdaId);
    if (!existing) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'MDA account not found.' });
    }
    const authService = new AuthService(pool);
    await authService.requestPasswordReset(existing.email);
    await this.repo.recordGovernanceAndAudit(pool, {
      actorId: principal.userId,
      actorRole: principal.roles[0] ?? 'super_admin',
      actorIp: meta.actorIp,
      targetType: 'mda',
      targetId: mdaId,
      action: 'mda.password_reset',
      reason: 'Super Admin triggered password reset for MDA account',
      requestId: meta.requestId,
    });
    return { resetRequested: true };
  }

  public async getMdaActivity(
    mdaId: string,
    query: { page: number; pageSize: number },
  ): Promise<{ items: AdminAuditLogEntry[]; total: number }> {
    const pool = this.requirePool();
    const existing = await this.repo.findMdaById(pool, mdaId);
    if (!existing) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'MDA account not found.' });
    }
    return this.repo.listAuditLogs(pool, { ...query, actorId: mdaId });
  }

  public async listSellers(query: {
    page: number;
    pageSize: number;
    status?: string | undefined;
    search?: string | undefined;
  }): Promise<{ items: AdminSellerSummary[]; total: number }> {
    return this.repo.listSellers(this.requirePool(), query);
  }

  public async getSellerDetail(sellerId: string): Promise<AdminSellerDetail> {
    const detail = await this.repo.findSellerDetail(this.requirePool(), sellerId);
    if (!detail) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Seller not found.' });
    }
    return detail;
  }

  public async executeSellerAction(
    principal: RequestPrincipal,
    sellerId: string,
    input: SellerGovernanceAction,
    meta: { requestId: string; actorIp?: string | undefined },
  ): Promise<AdminSellerDetail> {
    const reason = assertValidGovernanceReason(input.reason);
    const pool = this.requirePool();

    await withTransaction(pool, async (tx) => {
      const sellerRes = await tx.query<{ id: string; status: string }>(
        `SELECT id, status FROM clients WHERE id = $1 FOR UPDATE`,
        [sellerId],
      );
      const seller = sellerRes.rows[0];
      if (!seller) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Seller not found.' });
      }

      if (input.action === 'reset_password') {
        const usersRes = await tx.query<{ email: string }>(
          `SELECT u.email
           FROM user_client_scopes ucs
           JOIN users u ON u.id = ucs.user_id
           WHERE ucs.client_id = $1 AND ucs.is_active = true AND u.is_active = true`,
          [sellerId],
        );
        const authService = new AuthService(pool);
        for (const u of usersRes.rows) {
          await authService.requestPasswordReset(u.email);
        }
        await this.repo.recordGovernanceAndAudit(tx, {
          actorId: principal.userId,
          actorRole: principal.roles[0] ?? 'super_admin',
          actorIp: meta.actorIp,
          targetType: 'seller',
          targetId: sellerId,
          action: 'seller.reset_password',
          reason,
          beforeStatus: seller.status,
          afterStatus: seller.status,
          requestId: meta.requestId,
        });
        return;
      }

      const nextStatusMap: Record<Exclude<SellerGovernanceAction['action'], 'reset_password'>, string> = {
        approve: 'active',
        reactivate: 'active',
        reject: 'rejected',
        suspend: 'suspended',
      };
      const nextStatus = nextStatusMap[input.action];

      await tx.query(
        `UPDATE clients
         SET status = $2::varchar(24),
             governance_reason = $3,
             approved_at = CASE WHEN $2::text = 'active' THEN NOW() ELSE approved_at END,
             approved_by = CASE WHEN $2::text = 'active' THEN $4::uuid ELSE approved_by END,
             suspended_at = CASE WHEN $2::text = 'suspended' THEN NOW() ELSE suspended_at END,
             suspended_by = CASE WHEN $2::text = 'suspended' THEN $4::uuid ELSE suspended_by END,
             updated_at = NOW()
         WHERE id = $1`,
        [sellerId, nextStatus, reason, principal.userId],
      );

      await this.repo.recordGovernanceAndAudit(tx, {
        actorId: principal.userId,
        actorRole: principal.roles[0] ?? 'super_admin',
        actorIp: meta.actorIp,
        targetType: 'seller',
        targetId: sellerId,
        action: `seller.${input.action}`,
        reason,
        beforeStatus: seller.status,
        afterStatus: nextStatus,
        requestId: meta.requestId,
      });
    });

    return this.getSellerDetail(sellerId);
  }

  public async listBuyers(query: {
    page: number;
    pageSize: number;
    status?: string | undefined;
    search?: string | undefined;
  }): Promise<{ items: AdminBuyerSummary[]; total: number }> {
    return this.repo.listBuyers(this.requirePool(), query);
  }

  public async getBuyerDetail(buyerId: string): Promise<AdminBuyerDetail> {
    const detail = await this.repo.findBuyerDetail(this.requirePool(), buyerId);
    if (!detail) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Buyer not found.' });
    }
    return detail;
  }

  public async executeBuyerAction(
    principal: RequestPrincipal,
    buyerId: string,
    input: BuyerGovernanceAction,
    meta: { requestId: string; actorIp?: string | undefined },
  ): Promise<AdminBuyerDetail> {
    const reason = assertValidGovernanceReason(input.reason);
    const pool = this.requirePool();

    await withTransaction(pool, async (tx) => {
      const res = await tx.query<{ id: string; status: string }>(
        `SELECT id, status FROM buyers WHERE id = $1 FOR UPDATE`,
        [buyerId],
      );
      const buyer = res.rows[0];
      if (!buyer) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Buyer not found.' });
      }

      const nextStatus = input.action === 'block' ? 'blocked' : 'active';
      await tx.query(
        `UPDATE buyers
         SET status = $2::varchar(24),
             blocked_reason = CASE WHEN $2::text = 'blocked' THEN $3 ELSE NULL END,
             blocked_at = CASE WHEN $2::text = 'blocked' THEN NOW() ELSE NULL END,
             blocked_by = CASE WHEN $2::text = 'blocked' THEN $4::uuid ELSE NULL END,
             updated_at = NOW()
         WHERE id = $1`,
        [buyerId, nextStatus, reason, principal.userId],
      );

      if (nextStatus === 'blocked') {
        await tx.query(
          `UPDATE refresh_tokens SET revoked_at = NOW() WHERE subject_id = $1 AND role = 'buyer' AND revoked_at IS NULL`,
          [buyerId],
        );
      }

      await this.repo.recordGovernanceAndAudit(tx, {
        actorId: principal.userId,
        actorRole: principal.roles[0] ?? 'super_admin',
        actorIp: meta.actorIp,
        targetType: 'buyer',
        targetId: buyerId,
        action: `buyer.${input.action}`,
        reason,
        beforeStatus: buyer.status,
        afterStatus: nextStatus,
        requestId: meta.requestId,
      });
    });

    return this.getBuyerDetail(buyerId);
  }

  public async listStores(): Promise<AdminStoreOversight[]> {
    return this.repo.listStoreOversight(this.requirePool());
  }

  public async pauseStore(
    principal: RequestPrincipal,
    storeId: string,
    input: StorePauseInput,
    meta: { requestId: string; actorIp?: string | undefined },
  ): Promise<AdminStoreOversight> {
    const reason = assertValidGovernanceReason(input.reason);
    const pool = this.requirePool();

    await withTransaction(pool, async (tx) => {
      const res = await tx.query<{ id: string; is_paused: boolean }>(
        `SELECT id, COALESCE(is_paused, false) AS is_paused FROM warehouses WHERE id = $1 FOR UPDATE`,
        [storeId],
      );
      const store = res.rows[0];
      if (!store) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Store not found.' });
      }

      await tx.query(
        `UPDATE warehouses
         SET is_paused = $2::boolean,
             pause_reason = CASE WHEN $2::boolean THEN $3 ELSE NULL END,
             pause_until = CASE WHEN $2::boolean THEN $4::timestamptz ELSE NULL END,
             updated_at = NOW()
         WHERE id = $1`,
        [storeId, input.paused, reason, input.pauseUntil ?? null],
      );

      await this.repo.recordGovernanceAndAudit(tx, {
        actorId: principal.userId,
        actorRole: principal.roles[0] ?? 'super_admin',
        actorIp: meta.actorIp,
        targetType: 'store',
        targetId: storeId,
        warehouseId: storeId,
        action: input.paused ? 'store.paused' : 'store.resumed',
        reason,
        beforeStatus: store.is_paused ? 'paused' : 'active',
        afterStatus: input.paused ? 'paused' : 'active',
        requestId: meta.requestId,
      });
    });

    const stores = await this.repo.listStoreOversight(pool);
    return stores.find((s) => s.id === storeId)!;
  }

  public async getSettings(): Promise<PlatformSettingEntry[]> {
    return this.repo.listLatestSettings(this.requirePool());
  }

  public async updateSettings(
    principal: RequestPrincipal,
    input: UpdatePlatformSettings,
    meta: { requestId: string; actorIp?: string | undefined },
  ): Promise<PlatformSettingEntry[]> {
    const reason = assertValidGovernanceReason(input.reason);
    const pool = this.requirePool();

    await withTransaction(pool, async (tx) => {
      for (const [settingKey, value] of Object.entries(input.settings)) {
        const latestRes = await tx.query<{ version: number; value: Record<string, unknown> }>(
          `SELECT version, value FROM platform_settings WHERE setting_key = $1 ORDER BY version DESC LIMIT 1`,
          [settingKey],
        );
        const prev = latestRes.rows[0];
        const nextVersion = (prev?.version ?? 0) + 1;
        const settingId = randomUUID();

        await tx.query(
          `INSERT INTO platform_settings (id, setting_key, value, version, effective_from, updated_by, reason)
           VALUES ($1, $2, $3::jsonb, $4, NOW(), $5, $6)`,
          [settingId, settingKey, JSON.stringify(value), nextVersion, principal.userId, reason],
        );

        await this.repo.recordGovernanceAndAudit(tx, {
          actorId: principal.userId,
          actorRole: principal.roles[0] ?? 'super_admin',
          actorIp: meta.actorIp,
          targetType: 'setting',
          targetId: settingId,
          action: `settings.updated:${settingKey}`,
          reason,
          beforeStatus: prev ? `v${prev.version}` : null,
          afterStatus: `v${nextVersion}`,
          previousValue: prev?.value ?? null,
          newValue: value,
          requestId: meta.requestId,
        });
      }
    });

    return this.repo.listLatestSettings(pool);
  }

  public async getReport(report: AdminReportType): Promise<{ report: AdminReportType; rows: Array<Record<string, unknown>> }> {
    const pool = this.requirePool();
    if (report === 'store_performance') {
      const stores = await this.repo.listStoreOversight(pool);
      return {
        report,
        rows: stores.map((s) => ({
          storeCode: s.code,
          storeName: s.name,
          city: s.city,
          status: s.status,
          isPaused: s.isPaused,
          locations: s.locationCount,
          utilizationPct: s.utilizationPct,
          slaCompliancePct: s.slaCompliancePct,
        })),
      };
    }

    if (report === 'orders') {
      const res = await pool.query<{ status: string; count: string }>(
        `SELECT status, COUNT(*)::text AS count FROM outbound_orders GROUP BY status ORDER BY status`,
      );
      return {
        report,
        rows: res.rows.map((r) => ({ status: r.status, orderCount: Number(r.count) })),
      };
    }

    if (report === 'payouts' || report === 'commission' || report === 'gmv') {
      const res = await pool.query<{ code: string; display_name: string; status: string }>(
        `SELECT code, display_name, status FROM clients ORDER BY display_name ASC`,
      );
      return {
        report,
        rows: res.rows.map((r) => ({
          sellerCode: r.code,
          sellerName: r.display_name,
          status: r.status,
          gmvInr: 0,
          commissionInr: 0,
          netPayoutInr: 0,
        })),
      };
    }

    return { report, rows: [] };
  }

  public async listAuditLogs(query: {
    page: number;
    pageSize: number;
    entityType?: string | undefined;
    actorId?: string | undefined;
    action?: string | undefined;
    search?: string | undefined;
  }): Promise<{ items: AdminAuditLogEntry[]; total: number }> {
    return this.repo.listAuditLogs(this.requirePool(), query);
  }

  public async getMasterLookups(): Promise<MasterLookups> {
    return this.repo.getMasterLookups(this.requirePool(), [...RoleSchema.options]);
  }
}

import type {
  AdminAuditLogEntry,
  AdminBuyerDetail,
  AdminBuyerSummary,
  AdminDashboard,
  AdminReportType,
  AdminSellerDetail,
  AdminSellerSummary,
  AdminStoreOversight,
  BuyerGovernanceAction,
  CreateMdaInput,
  MasterLookups,
  MdaUser,
  PlatformSettingEntry,
  SellerGovernanceAction,
  StorePauseInput,
  UpdateMdaInput,
  UpdatePlatformSettings,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export interface PaginatedResult<T> {
  items: T[];
  pagination: {
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
}

export function fetchSystemFeatures(): Promise<{ feature3plModules: boolean; platformMode: string }> {
  return apiFetch('/api/v1/system/features');
}

export function fetchMasterLookups(): Promise<MasterLookups> {
  return apiFetch('/api/v1/lookups/master');
}

export function fetchAdminDashboard(): Promise<AdminDashboard> {
  return apiFetch('/api/v1/admin/dashboard');
}

export function listMdas(params: { page?: number | undefined; pageSize?: number | undefined; search?: string | undefined } = {}): Promise<PaginatedResult<MdaUser>> {
  const qs = new URLSearchParams();
  if (params.page) qs.set('page', String(params.page));
  if (params.pageSize) qs.set('pageSize', String(params.pageSize));
  if (params.search) qs.set('search', params.search);
  return apiFetch(`/api/v1/admin/master-data-admins?${qs.toString()}`);
}

export function createMda(
  input: CreateMdaInput,
): Promise<{ mda: MdaUser; inviteToken?: string; temporaryPassword?: string }> {
  return apiFetch('/api/v1/admin/master-data-admins', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateMda(id: string, input: UpdateMdaInput): Promise<MdaUser> {
  return apiFetch(`/api/v1/admin/master-data-admins/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function resetMdaPassword(id: string): Promise<{ resetRequested: true }> {
  return apiFetch(`/api/v1/admin/master-data-admins/${encodeURIComponent(id)}/reset-password`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function fetchMdaActivity(id: string): Promise<PaginatedResult<AdminAuditLogEntry>> {
  return apiFetch(`/api/v1/admin/master-data-admins/${encodeURIComponent(id)}/activity?page=1&pageSize=25`);
}

export function listAdminSellers(params: {
  page?: number | undefined;
  pageSize?: number | undefined;
  status?: string | undefined;
  search?: string | undefined;
} = {}): Promise<PaginatedResult<AdminSellerSummary>> {
  const qs = new URLSearchParams();
  if (params.page) qs.set('page', String(params.page));
  if (params.pageSize) qs.set('pageSize', String(params.pageSize));
  if (params.status) qs.set('status', params.status);
  if (params.search) qs.set('search', params.search);
  return apiFetch(`/api/v1/admin/sellers?${qs.toString()}`);
}

export function fetchAdminSellerDetail(id: string): Promise<AdminSellerDetail> {
  return apiFetch(`/api/v1/admin/sellers/${encodeURIComponent(id)}`);
}

export function executeSellerGovernanceAction(
  id: string,
  input: SellerGovernanceAction,
): Promise<AdminSellerDetail> {
  return apiFetch(`/api/v1/admin/sellers/${encodeURIComponent(id)}/actions`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function listAdminBuyers(params: {
  page?: number | undefined;
  pageSize?: number | undefined;
  status?: string | undefined;
  search?: string | undefined;
} = {}): Promise<PaginatedResult<AdminBuyerSummary>> {
  const qs = new URLSearchParams();
  if (params.page) qs.set('page', String(params.page));
  if (params.pageSize) qs.set('pageSize', String(params.pageSize));
  if (params.status) qs.set('status', params.status);
  if (params.search) qs.set('search', params.search);
  return apiFetch(`/api/v1/admin/buyers?${qs.toString()}`);
}

export function fetchAdminBuyerDetail(id: string): Promise<AdminBuyerDetail> {
  return apiFetch(`/api/v1/admin/buyers/${encodeURIComponent(id)}`);
}

export function executeBuyerGovernanceAction(
  id: string,
  input: BuyerGovernanceAction,
): Promise<AdminBuyerDetail> {
  return apiFetch(`/api/v1/admin/buyers/${encodeURIComponent(id)}/actions`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function listAdminStores(): Promise<{ items: AdminStoreOversight[] }> {
  return apiFetch('/api/v1/admin/stores');
}

export function pauseAdminStore(id: string, input: StorePauseInput): Promise<AdminStoreOversight> {
  return apiFetch(`/api/v1/admin/stores/${encodeURIComponent(id)}/pause`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function fetchPlatformSettings(): Promise<{ items: PlatformSettingEntry[] }> {
  return apiFetch('/api/v1/admin/settings');
}

export function updatePlatformSettings(
  input: UpdatePlatformSettings,
): Promise<{ items: PlatformSettingEntry[] }> {
  return apiFetch('/api/v1/admin/settings', {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export function fetchAdminReport(
  report: AdminReportType,
): Promise<{ report: AdminReportType; rows: Array<Record<string, unknown>> }> {
  return apiFetch(`/api/v1/admin/reports/${encodeURIComponent(report)}?format=json`);
}

export function listAdminAuditLogs(params: {
  page?: number | undefined;
  pageSize?: number | undefined;
  entityType?: string | undefined;
  search?: string | undefined;
} = {}): Promise<PaginatedResult<AdminAuditLogEntry>> {
  const qs = new URLSearchParams();
  if (params.page) qs.set('page', String(params.page));
  if (params.pageSize) qs.set('pageSize', String(params.pageSize));
  if (params.entityType) qs.set('entityType', params.entityType);
  if (params.search) qs.set('search', params.search);
  return apiFetch(`/api/v1/admin/audit-logs?${qs.toString()}`);
}

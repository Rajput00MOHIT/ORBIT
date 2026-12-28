import type {
  Category,
  CloneStoreInputSchema,
  CreateCategoryInput,
  CreateDarkStoreDraftInput,
  CreateSellerCommissionContractInput,
  CreateSellerInviteInput,
  DarkStoreSummary,
  EffectiveCategorySettings,
  GenerateLocationsInput,
  SellerReviewDecisionInput,
  StorageUnitType,
  UpdateCategoryInput,
  ZoneType,
} from '@ops/contracts';
import type { z } from 'zod';
import { apiFetch } from './apiClient.js';
import type { PaginatedResult } from './adminClient.js';

export interface StoreManagerOption {
  id: string;
  fullName: string;
  email: string;
}

export interface DarkStoreDetail extends DarkStoreSummary {
  addressLine1: string;
  addressLine2: string;
  country: string;
  serviceRadiusKm: number | null;
  serviceAreaGeojson: Record<string, unknown> | null;
  servicePincodes: string[];
  maxOrdersPerHour: number;
  maxConcurrentRiders: number;
  openingHours: Record<string, unknown>;
  contactPhone: string | null;
  managerUserId: string | null;
  wizardDraftState: Record<string, unknown>;
  pauseReason: string | null;
  zones: Array<{
    id: string;
    code: string;
    name: string;
    zoneTypeCode: string;
    environmentType: string;
    tempMinC: number | null;
    tempMaxC: number | null;
    areaSqft: number | null;
    color: string;
    status: string;
  }>;
  bays: Array<{
    id: string;
    zoneId: string;
    zoneCode: string;
    code: string;
    pickSequence: number | null;
    floorX: number | null;
    floorY: number | null;
    status: string;
  }>;
  categoryMappings: Array<{
    id: string;
    categoryId: string;
    categoryName: string;
    categorySlug: string;
    zoneId: string;
    zoneCode: string;
    zoneName: string;
    preferredBayIds: string[];
  }>;
  locationSample: Array<{
    id: string;
    locationCode: string;
    zoneId: string;
    levelType: string;
    status: string;
    storageUnitTypeCode: string | null;
  }>;
  equipment: Array<{
    id: string;
    assetTag: string;
    name: string;
    category: string;
    status: string;
    notes: string | null;
  }>;
}

export interface StoreReadinessReport {
  ready: boolean;
  missing: string[];
  checks: {
    geoConfigured: boolean;
    zoneCount: number;
    binCount: number;
    categoryMappingCount: number;
    managerAssigned: boolean;
  };
}

export interface LocationGenerateResult {
  dryRun: boolean;
  storeId: string;
  storeCode: string;
  totalUnits: number;
  totalLevels: number;
  totalBins: number;
  estimatedLabelsCount: number;
  sampleCodes: string[];
}

export interface CategoryTreeNode extends Category {
  effective: EffectiveCategorySettings;
  children: CategoryTreeNode[];
}

export interface CommissionDefaultEntry {
  id: string | null;
  categoryId: string;
  categoryName: string;
  categoryLevel: number;
  parentId: string | null;
  commissionPct: number | null;
  effectiveFrom: string | null;
}

export interface SellerCommissionContract {
  id: string;
  sellerId: string;
  contractNumber: string;
  version: number;
  status: string;
  effectiveDate: string;
  expiryDate: string | null;
  autoRenew: boolean;
  payoutCycle: string;
  paymentTermsDays: number;
  acceptedAt: string | null;
  acceptedBy: string | null;
  signedFileId: string | null;
  createdAt: string;
  rates: Array<{
    id: string;
    categoryId: string;
    categoryName: string;
    commissionPct: number;
  }>;
  fees: Array<{
    id: string;
    feeType: string;
    amount: number;
    unit: string;
  }>;
}

export interface SellerInviteSummary {
  id: string;
  inviteCode: string;
  sellerId: string | null;
  companyName: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  status: string;
  expiresAt: string;
  submittedAt: string | null;
  createdAt: string;
}

export interface CreatedSellerInvite {
  id: string;
  inviteCode: string;
  token: string;
  inviteUrl: string;
  companyName: string | null;
  email: string | null;
  status?: string;
  expiresAt: string;
}

export interface SellerReviewQueueItem {
  id: string;
  code: string;
  name: string;
  email: string;
  phone: string | null;
  status: string;
  onboardingStatus: string;
  gstin: string | null;
  pan: string | null;
  fssaiNumber: string | null;
  companyType: string | null;
  isTrusted: boolean;
  reviewComments: Record<string, unknown>;
  createdAt: string;
}

export interface MdaBuyerSummary {
  id: string;
  phoneMasked: string;
  name: string | null;
  email: string | null;
  status: string;
  blockedReason: string | null;
  createdAt: string;
}

export interface WaitlistData {
  byPincode: Array<{
    pincode: string;
    city: string | null;
    demandCount: number;
    latestRequestAt: string;
  }>;
  recent: Array<{
    id: string;
    phoneMasked: string;
    pincode: string;
    city: string | null;
    createdAt: string;
  }>;
}

export function listZoneTypes(): Promise<ZoneType[]> {
  return apiFetch('/api/v1/master-data/zone-types');
}

export function createZoneType(input: {
  code: string;
  name: string;
  requiresTemp: boolean;
  defaultTempMinC?: number | null | undefined;
  defaultTempMaxC?: number | null | undefined;
  defaultColor?: string | undefined;
}): Promise<ZoneType> {
  return apiFetch('/api/v1/master-data/zone-types', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function listStorageUnitTypes(): Promise<StorageUnitType[]> {
  return apiFetch('/api/v1/master-data/storage-unit-types');
}

export function createStorageUnitType(input: {
  code: string;
  name: string;
  defaultLevels: number;
  defaultSlotsPerLevel: number;
  defaultLengthCm: number;
  defaultWidthCm: number;
  defaultHeightCm: number;
  defaultMaxWeightKg: number;
}): Promise<StorageUnitType> {
  return apiFetch('/api/v1/master-data/storage-unit-types', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function listStoreManagers(): Promise<StoreManagerOption[]> {
  return apiFetch('/api/v1/master-data/managers');
}

export function listDarkStores(
  params: { page?: number | undefined; pageSize?: number | undefined; status?: string | undefined; search?: string | undefined } = {},
): Promise<PaginatedResult<DarkStoreSummary>> {
  const qs = new URLSearchParams();
  if (params.page) qs.set('page', String(params.page));
  if (params.pageSize) qs.set('pageSize', String(params.pageSize));
  if (params.status) qs.set('status', params.status);
  if (params.search) qs.set('search', params.search);
  return apiFetch(`/api/v1/master-data/stores?${qs.toString()}`);
}

export function getDarkStore(id: string): Promise<DarkStoreDetail> {
  return apiFetch(`/api/v1/master-data/stores/${id}`);
}

export function getStoreReadiness(id: string): Promise<StoreReadinessReport> {
  return apiFetch(`/api/v1/master-data/stores/${id}/readiness`);
}

export function createDarkStoreDraft(input: CreateDarkStoreDraftInput): Promise<DarkStoreDetail> {
  return apiFetch('/api/v1/master-data/stores', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function saveStoreWizardStep(
  storeId: string,
  step: 'basic' | 'service-area' | 'zones' | 'bays' | 'units' | 'category-map' | 'devices',
  payload: Record<string, unknown>,
): Promise<DarkStoreDetail> {
  return apiFetch(`/api/v1/master-data/stores/${storeId}/steps/${step}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function generateStoreLocations(
  storeId: string,
  input: GenerateLocationsInput,
): Promise<LocationGenerateResult> {
  return apiFetch(`/api/v1/master-data/stores/${storeId}/locations/generate`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function activateDarkStore(storeId: string): Promise<DarkStoreDetail> {
  return apiFetch(`/api/v1/master-data/stores/${storeId}/activate`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function cloneDarkStore(
  storeId: string,
  input: z.infer<typeof CloneStoreInputSchema>,
): Promise<DarkStoreDetail> {
  return apiFetch(`/api/v1/master-data/stores/${storeId}/clone`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function generateStoreLocationLabels(
  storeId: string,
  opts: { zoneId?: string | undefined; limit?: number | undefined } = {},
): Promise<{
  storeId: string;
  storeCode: string;
  labelCount: number;
  labels: Array<{ locationId: string; locationCode: string; barcodeValue: string; zoneCode: string; size: string }>;
}> {
  return apiFetch(`/api/v1/master-data/stores/${storeId}/labels/locations`, {
    method: 'POST',
    body: JSON.stringify(opts),
  });
}

export function deleteStoreLocation(storeId: string, locationId: string): Promise<{ deleted: boolean; deactivated: boolean }> {
  return apiFetch(`/api/v1/master-data/stores/${storeId}/locations/${locationId}`, {
    method: 'DELETE',
  });
}

export function listCategoryTree(): Promise<CategoryTreeNode[]> {
  return apiFetch('/api/v1/master-data/categories?mode=tree');
}

export function listCategoriesFlat(): Promise<Category[]> {
  return apiFetch('/api/v1/master-data/categories?mode=flat');
}

export function createCategory(input: CreateCategoryInput): Promise<Category> {
  return apiFetch('/api/v1/master-data/categories', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateCategory(id: string, input: UpdateCategoryInput): Promise<Category> {
  return apiFetch(`/api/v1/master-data/categories/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function deleteCategory(id: string): Promise<{ deleted: true; id: string }> {
  return apiFetch(`/api/v1/master-data/categories/${id}`, {
    method: 'DELETE',
  });
}

export function listCommissionDefaults(): Promise<CommissionDefaultEntry[]> {
  return apiFetch('/api/v1/master-data/commission-defaults');
}

export function updateCommissionDefaults(
  items: Array<{ categoryId: string; commissionPct: number; effectiveFrom?: string | undefined }>,
): Promise<CommissionDefaultEntry[]> {
  return apiFetch('/api/v1/master-data/commission-defaults', {
    method: 'PUT',
    body: JSON.stringify({ items }),
  });
}

export function listSellerCommissionContracts(sellerId: string): Promise<SellerCommissionContract[]> {
  return apiFetch(`/api/v1/master-data/sellers/${sellerId}/contracts`);
}

export function createSellerCommissionContract(
  sellerId: string,
  input: CreateSellerCommissionContractInput,
): Promise<SellerCommissionContract> {
  return apiFetch(`/api/v1/master-data/sellers/${sellerId}/contracts`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function acceptSellerContract(
  sellerId: string,
  contractId: string,
  acceptedBy: string,
): Promise<SellerCommissionContract> {
  return apiFetch(`/api/v1/master-data/sellers/${sellerId}/contracts/${contractId}/accept`, {
    method: 'POST',
    body: JSON.stringify({ acceptedBy }),
  });
}

export function listSellerInvites(): Promise<SellerInviteSummary[]> {
  return apiFetch('/api/v1/master-data/seller-invites');
}

export function createSellerInvite(input: CreateSellerInviteInput): Promise<CreatedSellerInvite> {
  return apiFetch('/api/v1/master-data/seller-invites', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function resendSellerInvite(id: string, expiryDays = 7): Promise<CreatedSellerInvite> {
  return apiFetch(`/api/v1/master-data/seller-invites/${id}/resend`, {
    method: 'POST',
    body: JSON.stringify({ expiryDays }),
  });
}

export function listSellerReviewQueue(status?: string | undefined): Promise<SellerReviewQueueItem[]> {
  const qs = status ? `?status=${encodeURIComponent(status)}` : '';
  return apiFetch(`/api/v1/master-data/sellers/review-queue${qs}`);
}

export function reviewSellerApplication(
  sellerId: string,
  input: SellerReviewDecisionInput,
): Promise<{ sellerId: string; onboardingStatus: string; status: string }> {
  return apiFetch(`/api/v1/master-data/sellers/${sellerId}/review`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function listMdaBuyers(
  params: { page?: number | undefined; pageSize?: number | undefined; status?: string | undefined; search?: string | undefined } = {},
): Promise<PaginatedResult<MdaBuyerSummary>> {
  const qs = new URLSearchParams();
  if (params.page) qs.set('page', String(params.page));
  if (params.pageSize) qs.set('pageSize', String(params.pageSize));
  if (params.status) qs.set('status', params.status);
  if (params.search) qs.set('search', params.search);
  return apiFetch(`/api/v1/master-data/buyers?${qs.toString()}`);
}

export function actOnMdaBuyer(
  buyerId: string,
  input: { action: 'block' | 'unblock'; reason: string },
): Promise<{ buyerId: string; status: string }> {
  return apiFetch(`/api/v1/master-data/buyers/${buyerId}/actions`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function listWaitlist(): Promise<WaitlistData> {
  return apiFetch('/api/v1/master-data/waitlist');
}

export function checkGeoServiceability(params: { lat?: number; lng?: number; pincode?: string }) {
  const qs = new URLSearchParams();
  if (params.lat !== undefined) qs.set('lat', String(params.lat));
  if (params.lng !== undefined) qs.set('lng', String(params.lng));
  if (params.pincode) qs.set('pincode', params.pincode);
  return apiFetch<{
    serviceable: boolean;
    store: { storeId: string; code: string; name: string; city: string; slaMinutes: number; distanceKm: number | null; matchType: string } | null;
    etaMinutes: number | null;
    alternativesCount: number;
    reason?: string;
  }>(`/api/v1/geo/check?${qs.toString()}`);
}

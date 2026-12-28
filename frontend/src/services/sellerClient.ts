import type {
  CreateSellerAsnInput,
  CreateSellerProductInput,
  SellerOnboardingStepName,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export interface SellerProfileResponse {
  seller: {
    id: string;
    code: string;
    legalName: string;
    displayName: string;
    status: string;
    onboardingStatus: string;
    gstin: string | null;
    pan: string | null;
    fssaiNumber: string | null;
    fssaiExpiry: string | null;
    isTrusted: boolean;
    bankAccountHolder: string | null;
    bankAccountMasked: string | null;
    ifsc: string | null;
    billingEmail: string;
  };
  allocatedStores: Array<{
    id: string;
    code: string;
    name: string;
    city: string;
    slaMinutes: number;
  }>;
  categories: Array<{
    id: string;
    level: number;
    name: string;
    defaultZoneType: string | null;
    trackExpiry: boolean | null;
    gstRate: number | null;
  }>;
}

export interface SellerProductItem {
  id: string;
  skuCode: string;
  name: string;
  brand: string | null;
  categoryId: string | null;
  categoryName: string | null;
  mrp: number | null;
  sellingPrice: number | null;
  gstRate: number | null;
  hsnCode: string | null;
  baseUom: string;
  packSize: string | null;
  ean: string | null;
  internalBarcode: string | null;
  storageCondition: string;
  trackExpiry: boolean;
  shelfLifeDays: number | null;
  approvalStatus: string;
  status: string;
  createdAt: string;
  storeListings: Array<{
    warehouseId: string;
    warehouseCode: string;
    isListed: boolean;
    storeSellingPrice: number | null;
  }>;
}

export interface StoreReceivingSlot {
  id: string;
  warehouseId: string;
  slotLabel: string;
  startTime: string;
  endTime: string;
  maxAsnsPerSlot: number;
  bookedCount: number;
  remainingAsns: number;
  isFull: boolean;
}

export interface SellerAsnItem {
  id: string;
  warehouseId: string;
  warehouseCode: string;
  asnNumber: string;
  sellerStatus: string;
  status: string;
  expectedDate: string | null;
  vehicleNumber: string | null;
  driverName: string | null;
  driverPhone: string | null;
  asnQrPayload: string | null;
  slotLabel: string | null;
  lineCount: number;
  createdAt: string;
}

export interface SellerInventoryItem {
  productId: string;
  skuCode: string;
  productName: string;
  warehouseId: string;
  warehouseCode: string;
  stockState: string;
  batchNumber: string | null;
  expiryDate: string | null;
  onHandQty: number;
  reservedQty: number;
  availableQty: number;
}

export interface SellerSalesData {
  summary: { totalUnits: number; grossGmvInr: number; commissionInr: number };
  lines: Array<{
    id: string;
    orderNumber: string;
    orderStatus: string;
    storeCode: string;
    skuCode: string;
    productName: string;
    qtyOrdered: number;
    unitPriceInr: number;
    commissionPct: number;
    commissionAmountInr: number;
    placedAt: string;
  }>;
}

export interface SellerSettlementItem {
  id: string;
  settlementNumber: string;
  cycleStart: string;
  cycleEnd: string;
  grossGmvInr: number;
  commissionInr: number;
  feesInr: number;
  netPayoutInr: number;
  status: string;
  bankReference: string | null;
  paidAt: string | null;
}

export interface SellerTeamMember {
  id: string;
  userId: string;
  email: string;
  fullName: string;
  portalRole: string;
  isActive: boolean;
}

export function getPublicInvite(token: string) {
  return apiFetch<{
    inviteCode: string;
    status: string;
    expiresAt: string;
    prefill: Record<string, unknown>;
    draftSteps: Record<string, unknown>;
    activeStores: Array<{ id: string; code: string; name: string; city: string; slaMinutes: number }>;
    categories: Array<{ id: string; level: number; name: string }>;
  }>(`/api/v1/public/seller-invites/${encodeURIComponent(token)}`);
}

export function savePublicOnboardingStep(
  token: string,
  step: SellerOnboardingStepName,
  payload: Record<string, unknown>,
) {
  return apiFetch(`/api/v1/public/seller-invites/${encodeURIComponent(token)}/steps/${step}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function submitPublicOnboarding(token: string) {
  return apiFetch<{ sellerId: string; onboardingStatus: string }>(
    `/api/v1/public/seller-invites/${encodeURIComponent(token)}/submit`,
    { method: 'POST', body: JSON.stringify({}) },
  );
}

export function getSellerProfile(): Promise<SellerProfileResponse> {
  return apiFetch('/api/v1/seller/profile');
}

export function listSellerProducts(search?: string): Promise<SellerProductItem[]> {
  const qs = search ? `?search=${encodeURIComponent(search)}` : '';
  return apiFetch(`/api/v1/seller/products${qs}`);
}

export function createSellerProduct(input: CreateSellerProductInput) {
  return apiFetch<{ id: string; skuCode: string; storageCondition: string; trackExpiry: boolean; approvalStatus: string }>(
    '/api/v1/seller/products',
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export function bulkImportSellerProducts(rows: Array<Record<string, unknown>>) {
  return apiFetch<{
    totalRows: number;
    createdCount: number;
    failedCount: number;
    errors: Array<{ row: number; field: string; message: string }>;
  }>('/api/v1/seller/products/import', {
    method: 'POST',
    body: JSON.stringify({ rows }),
  });
}

export function upsertSellerStoreListing(
  productId: string,
  input: { warehouseId: string; isListed: boolean; storeSellingPrice?: number | null },
) {
  return apiFetch(`/api/v1/seller/products/${productId}/listings`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export function listStoreSlotsForSeller(warehouseId: string, date?: string): Promise<StoreReceivingSlot[]> {
  const qs = date ? `?date=${encodeURIComponent(date)}` : '';
  return apiFetch(`/api/v1/seller/stores/${warehouseId}/slots${qs}`);
}

export function listSellerAsns(): Promise<SellerAsnItem[]> {
  return apiFetch('/api/v1/seller/asns');
}

export function createSellerAsn(input: CreateSellerAsnInput) {
  return apiFetch<{ id: string; asnNumber: string; asnQrPayload: string; warnings: string[] }>(
    '/api/v1/seller/asns',
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export function cancelSellerAsn(asnId: string) {
  return apiFetch(`/api/v1/seller/asns/${asnId}`, { method: 'DELETE' });
}

export function listSellerInventory(expiringDays?: number): Promise<SellerInventoryItem[]> {
  const url = expiringDays ? `/api/v1/seller/inventory/expiry?days=${expiringDays}` : '/api/v1/seller/inventory';
  return apiFetch(url);
}

export function getSellerSales(): Promise<SellerSalesData> {
  return apiFetch('/api/v1/seller/sales');
}

export function listSellerSettlements(): Promise<SellerSettlementItem[]> {
  return apiFetch('/api/v1/seller/settlements');
}

export function raiseSellerDispute(settlementId: string, reason: string) {
  return apiFetch(`/api/v1/seller/settlements/${settlementId}/disputes`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export function listSellerTeam(): Promise<SellerTeamMember[]> {
  return apiFetch('/api/v1/seller/team');
}

export function addSellerTeamMember(input: { fullName: string; email: string; teamRole: 'catalogue_manager' | 'inventory_manager' | 'finance_viewer' }) {
  return apiFetch('/api/v1/seller/team', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

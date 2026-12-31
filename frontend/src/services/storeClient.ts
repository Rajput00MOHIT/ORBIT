import { apiFetch } from './apiClient.js';

export interface StoreArrivalItem {
  id: string;
  asnNumber: string;
  clientId: string;
  sellerName: string;
  sellerStatus: string;
  status: string;
  expectedDate: string | null;
  slotLabel: string | null;
  vehicleNumber: string | null;
  driverName: string | null;
  isWalkIn: boolean;
  receiptId: string | null;
  receiptStatus: string | null;
  grnNumber: string | null;
}

export interface StoreReceiptDetail {
  id: string;
  warehouseId: string;
  clientId: string;
  grnNumber: string;
  status: string;
  completedAt: string | null;
  lines: Array<{
    id: string;
    productId: string;
    skuCode: string;
    productName: string;
    storageCondition: string;
    expectedQty: number;
    countedQty: number;
    goodQty: number;
    damagedQty: number;
    rejectedTempQty: number;
    measuredTempC: number | null;
    tempOutOfRange: boolean;
    dispositionStatus: string;
    batchNumber: string | null;
    expiryDate: string | null;
  }>;
  unitStickers: Array<{
    unitCode: string;
    productId: string;
    storageCondition: string;
  }>;
  summary?: {
    goodCounted: number;
    damagedCounted: number;
    quarantinedCounted: number;
    stickersGenerated: number;
  };
}

export interface PutawayTaskItem {
  id: string;
  taskNumber: string;
  status: string;
  priority: string;
  productId: string;
  skuCode: string;
  productName: string;
  storageCondition: string;
  batchNumber: string | null;
  remainingQty: number;
  dockElapsedMinutes: number;
  coldChainAlert: 'warning' | 'critical' | null;
}

export interface PutawaySuggestionItem {
  locationId: string;
  locationCode: string;
  zoneId: string;
  zoneCode: string;
  reason: 'same SKU' | 'preferred bay' | 'empty';
  sameSkuQty: number;
  pickSequence: number;
}

export interface StoreOrderCard {
  id: string;
  orderNumber: string;
  buyerFirstName: string;
  deliveryArea: string;
  status: 'new' | 'picking' | 'packing' | 'ready_for_dispatch' | 'out_for_delivery' | 'delivered' | 'cancelled' | 'issue';
  paymentMode: string;
  totalInr: number;
  slaTargetMinutes: number;
  elapsedMinutes: number;
  slaSeverity: 'ok' | 'amber' | 'red';
  bagCount: number;
  bagsScanned: number;
  assignedRiderId: string | null;
  riderName: string | null;
  zones: string[];
  itemCount: number;
  placedAt: string;
  lines: Array<{
    id: string;
    productId: string;
    skuCode: string;
    productName: string;
    storageCondition: string;
    locationCode: string | null;
    pickSequence: number | null;
    batchNumber: string | null;
    expiryDate: string | null;
    qtyOrdered: number;
    qtyPicked: number;
    qtyPacked: number;
    status: string;
  }>;
}

export interface StoreRiderItem {
  id: string;
  fullName: string;
  phone: string;
  vehicleNumber: string | null;
  shiftStatus: string;
  activeOrdersCount: number;
  codCollectedInr: number;
  codLimitInr: number;
}

export interface StoreInventoryRow {
  balanceId: string;
  clientId: string;
  sellerName: string;
  productId: string;
  skuCode: string;
  productName: string;
  storageCondition: string;
  locationId: string;
  locationCode: string;
  zoneCode: string;
  stockState: string;
  batchNumber: string | null;
  expiryDate: string | null;
  onHandQty: number;
  reservedQty: number;
  availableQty: number;
}

export interface StoreLocationOption {
  id: string;
  locationCode: string;
  zoneId: string;
  zoneCode: string;
  environmentType: string;
}

export interface StoreStaffItem {
  id: string;
  email: string;
  fullName: string;
  role: string;
  hasPin: boolean;
}

export function listStoreArrivals(storeId?: string): Promise<StoreArrivalItem[]> {
  return apiFetch(`/api/v1/store/arrivals${storeId ? `?storeId=${storeId}` : ''}`);
}

export function arriveStoreAsn(asnId: string): Promise<StoreReceiptDetail> {
  return apiFetch(`/api/v1/store/asns/${asnId}/arrive`, { method: 'POST', body: JSON.stringify({}) });
}

export function getStoreReceipt(receiptId: string): Promise<StoreReceiptDetail> {
  return apiFetch(`/api/v1/store/receipts/${receiptId}`);
}

export function countStoreReceiptLine(
  receiptId: string,
  lineId: string,
  input: {
    goodQty: number;
    damagedQty?: number;
    rejectedExpiryQty?: number;
    rejectedTempQty?: number;
    measuredTempC?: number;
    batchNumber?: string;
    expiryDate?: string;
  },
): Promise<StoreReceiptDetail> {
  return apiFetch(`/api/v1/store/receipts/${receiptId}/lines/${lineId}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export function confirmStoreReceipt(receiptId: string): Promise<StoreReceiptDetail> {
  return apiFetch(`/api/v1/store/receipts/${receiptId}/confirm`, { method: 'POST', body: JSON.stringify({}) });
}

export function listStorePutawayTasks(storeId?: string): Promise<PutawayTaskItem[]> {
  return apiFetch(`/api/v1/store/putaway/tasks${storeId ? `?storeId=${storeId}` : ''}`);
}

export function getPutawaySuggestions(taskId: string): Promise<PutawaySuggestionItem[]> {
  return apiFetch(`/api/v1/store/putaway/tasks/${taskId}/suggestions`);
}

export function confirmPutawayTask(
  taskId: string,
  input: { locationId: string; qty: number; overrideReason?: 'location_full' | 'damaged_location' | 'better_fit' | 'other'; overrideNote?: string },
) {
  return apiFetch(`/api/v1/store/putaway/tasks/${taskId}/confirm`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function listStoreInventory(storeId?: string): Promise<StoreInventoryRow[]> {
  return apiFetch(`/api/v1/store/inventory${storeId ? `?storeId=${storeId}` : ''}`);
}

export function listStoreLocations(storeId?: string): Promise<StoreLocationOption[]> {
  return apiFetch(`/api/v1/store/locations${storeId ? `?storeId=${storeId}` : ''}`);
}

export function logStoreTemperature(input: { warehouseId: string; zoneId: string; tempC: number; notes?: string }) {
  return apiFetch<{ id: string; tempC: number; inRange: boolean }>('/api/v1/store/temperature-logs', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function createStoreReceivingSlot(input: {
  warehouseId: string;
  slotLabel: string;
  startTime: string;
  endTime: string;
  maxAsnsPerSlot?: number;
}) {
  return apiFetch('/api/v1/store/receiving-slots', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function getStoreOrderBoard(storeId?: string): Promise<StoreOrderCard[]> {
  return apiFetch(`/api/v1/store/orders/board${storeId ? `?storeId=${storeId}` : ''}`);
}

export function placeTestDarkStoreOrder(input: {
  warehouseId: string;
  buyerFirstName: string;
  deliveryArea: string;
  paymentMode: 'prepaid' | 'cod';
  lines: Array<{ productId: string; quantity: number }>;
}) {
  return apiFetch<{ id: string; orderNumber: string; deliveryOtp: string }>('/api/v1/store/orders', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function acceptStoreOrder(orderId: string) {
  return apiFetch(`/api/v1/store/orders/${orderId}/accept`, { method: 'POST', body: JSON.stringify({}) });
}

export function scanPickStoreLine(
  orderId: string,
  input: { lineId: string; scannedLocationCode: string; scannedBatchNumber?: string; scannedEanOrSku: string; verificationMethod: 'scan'; shortReason?: string; qtyPicked: number },
) {
  return apiFetch(`/api/v1/store/pick-tasks/${orderId}/scan`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function packStoreOrder(orderId: string, bagCount: number) {
  return apiFetch(`/api/v1/store/orders/${orderId}/pack`, {
    method: 'POST',
    body: JSON.stringify({ bagCount }),
  });
}

export function cancelStoreOrder(orderId: string, reason = 'Cancelled by store') {
  return apiFetch(`/api/v1/store/orders/${orderId}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export function listStoreRiders(storeId?: string): Promise<StoreRiderItem[]> {
  return apiFetch(`/api/v1/store/riders${storeId ? `?storeId=${storeId}` : ''}`);
}

export function createStoreRider(input: { warehouseId: string; fullName: string; phone: string; vehicleNumber?: string }) {
  return apiFetch('/api/v1/store/riders', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function assignStoreRider(orderId: string, opts: { riderId?: string; auto?: boolean }) {
  return apiFetch<{ orderId: string; riderId: string; riderName: string }>(`/api/v1/store/orders/${orderId}/assign-rider`, {
    method: 'POST',
    body: JSON.stringify(opts),
  });
}

export function pickupScanBag(orderId: string, bagNumber: number) {
  return apiFetch<{ bagsScanned: number; bagCount: number; status: string; message: string }>(
    `/api/v1/store/orders/${orderId}/pickup-scan`,
    { method: 'POST', body: JSON.stringify({ bagNumber }) },
  );
}

export function deliverStoreOrder(orderId: string, codCollectedInr?: number) {
  return apiFetch(`/api/v1/store/orders/${orderId}/deliver`, {
    method: 'POST',
    body: JSON.stringify({ ...(codCollectedInr !== undefined ? { codCollectedInr } : {}) }),
  });
}

export function reconcileStoreCod(input: { warehouseId: string; riderId: string; collectedInr: number; notes?: string }) {
  return apiFetch<{ expectedInr: number; collectedInr: number; varianceInr: number }>('/api/v1/store/cod-reconciliations', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function toggleDarkStorePause(warehouseId: string, paused: boolean, reason?: string) {
  return apiFetch('/api/v1/store/pause', {
    method: 'POST',
    body: JSON.stringify({ warehouseId, paused, reason }),
  });
}

export function listStoreStaff(storeId?: string): Promise<StoreStaffItem[]> {
  return apiFetch(`/api/v1/store/staff${storeId ? `?storeId=${storeId}` : ''}`);
}

export function createStoreStaff(input: {
  warehouseId: string;
  fullName: string;
  email: string;
  role: 'store_manager' | 'store_receiver' | 'store_picker_packer' | 'rider';
  pin: string;
}) {
  return apiFetch('/api/v1/store/staff', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateStoreStaff(userId: string, input: { warehouseId?: string; pin?: string; isActive?: boolean }) {
  return apiFetch(`/api/v1/store/staff/${userId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function updateStoreRider(
  riderId: string,
  input: { warehouseId?: string; isActive?: boolean; vehicleNumber?: string; codLimitInr?: number },
) {
  return apiFetch(`/api/v1/store/riders/${riderId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export interface StoreLiveAnalytics {
  store: {
    warehouseId: string;
    code: string;
    name: string;
    isPaused: boolean;
    pauseReason: string | null;
    slaMinutes: number;
    serviceRadiusKm: number | null;
  } | null;
  orders: {
    active: number;
    new: number;
    picking: number;
    packing: number;
    readyForDispatch: number;
    outForDelivery: number;
    deliveredToday: number;
    cancelledToday: number;
    failedToday: number;
    unassignedReady: number;
    slaBreached: number;
    avgPickPackMinutes: number | null;
    avgOdtMinutes: number | null;
    revenueTodayInr: number;
  };
  inventory: {
    totalSkus: number;
    lowStock: number;
    outOfStock: number;
  };
  riders: {
    total: number;
    active: number;
    available: number;
    onDelivery: number;
  };
  inbound: {
    pendingArrivals: number;
    pendingPutaway: number;
  };
}

export function getStoreLiveAnalytics(storeId?: string): Promise<StoreLiveAnalytics> {
  return apiFetch(`/api/v1/store/analytics/live${storeId ? `?storeId=${storeId}` : ''}`);
}

export interface StoreFeeSettings {
  warehouseId: string;
  deliveryFeeInr: number;
  freeDeliveryThresholdInr: number;
  handlingFeeInr: number;
  smallCartFeeInr: number;
  smallCartThresholdInr: number;
  platformFeeInr: number;
  surgeFeeInr: number;
  rainFeeInr: number;
  minOrderValueInr: number;
  surgeModeEnabled: boolean;
  rainModeEnabled: boolean;
}

export function getStoreFeeSettings(storeId?: string): Promise<StoreFeeSettings> {
  return apiFetch(`/api/v1/store/fee-settings${storeId ? `?storeId=${storeId}` : ''}`);
}

export function updateStoreFeeSettings(input: Partial<StoreFeeSettings> & { warehouseId?: string }): Promise<StoreFeeSettings> {
  return apiFetch('/api/v1/store/fee-settings', {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export function runAutoAsnReplenishment(input: { storeId?: string; reorderPoint?: number; targetLevel?: number; dryRun?: boolean }) {
  return apiFetch<{ lowSkuCount: number; draftAsns?: unknown[]; createdAsns?: Array<{ inboundNumber: string; lineCount: number }> }>(
    '/api/v1/store/replenishment/auto-asn',
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export function runSmartBatchDispatch(input: { storeId?: string; maxClusterKm?: number; commit?: boolean }) {
  return apiFetch<{ pendingOrders: number; availableRiders: number; batchCount: number }>(
    '/api/v1/store/dispatch/smart-batch',
    { method: 'POST', body: JSON.stringify(input) },
  );
}

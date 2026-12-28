export type FloorTab = 'receive' | 'putaway' | 'orders' | 'stock';

export interface StaffUser {
  id: string;
  email: string;
  fullName: string;
}

export interface ArrivalRow {
  id: string;
  asnNumber: string;
  sellerName?: string;
  clientName?: string;
  status: string;
  receiptId?: string | null;
  vehicleNumber?: string | null;
  expectedUnits?: number;
}

export interface ReceiptLine {
  id: string;
  skuCode: string;
  productName: string;
  storageCondition: string;
  expectedQty: number;
  countedQty: number;
  goodQty: number;
  damagedQty: number;
  rejectedQty: number;
  rejectedExpiryQty: number;
  rejectedTempQty: number;
  excessQty: number;
  measuredTempC: number | null;
  tempOutOfRange: boolean;
  dispositionStatus: string;
  batchNumber: string | null;
  expiryDate: string | null;
}

export interface ReceiptDetail {
  id: string;
  receiptNumber?: string;
  status?: string;
  lines: ReceiptLine[];
}

export interface PutawayTask {
  id: string;
  taskNumber: string;
  productName: string;
  skuCode?: string;
  targetQty: number;
  placedQty?: number;
  storageCondition: string;
  dockAgeMinutes: number;
  priority?: string;
  status?: string;
}

export interface PutawaySuggestion {
  locationId: string;
  locationCode: string;
  zoneId: string;
  zoneCode: string;
  reason: string;
  sameSkuQty: number;
  pickSequence: number;
}

export interface OrderLine {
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
}

export interface OrderCard {
  id: string;
  orderNumber: string;
  buyerFirstName: string;
  deliveryArea: string;
  status: string;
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
  lines: OrderLine[];
}

export interface PickLine {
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
  status: string;
}

export interface RiderRow {
  id: string;
  fullName: string;
  phone: string;
  vehicleNumber: string | null;
  shiftStatus: string;
  activeOrdersCount: number;
  codCollectedInr: number;
  codLimitInr: number;
}

export interface InventoryRow {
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

export interface LocationRow {
  id: string;
  locationCode: string;
  zoneId: string;
  zoneCode: string;
  environmentType: string;
}

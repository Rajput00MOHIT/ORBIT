export type RiderTab = 'deliveries' | 'earnings';

export interface DeliveryOrder {
  id: string;
  orderNumber: string;
  warehouseId: string;
  status: string;
  buyerFirstName: string;
  deliveryArea: string;
  deliveryAddressSummary: string | null;
  lat: number | null;
  lng: number | null;
  buyerPhone?: string | null;
  paymentMode: string;
  codAmountInr: number;
  bagCount: number;
  bagsScanned: number;
  slaTargetMinutes: number;
  placedAt: string;
}

export interface RiderPayoutRow {
  orderId: string;
  orderNumber: string;
  deliveredAt: string;
  basePayInr: number;
  tipInr: number;
  totalPayoutInr: number;
  codCollectedInr: number;
}

export interface RiderEarnings {
  riderName: string;
  shiftStatus: string;
  deliveriesToday: number;
  tipsTodayInr: number;
  basePayPerOrderInr?: number;
  todayBasePayInr?: number;
  todayTotalPayoutInr?: number;
  deliveriesWeek?: number;
  weekTotalPayoutInr?: number;
  codToDepositInr: number;
  codLimitInr: number;
  recentOrders?: RiderPayoutRow[];
}

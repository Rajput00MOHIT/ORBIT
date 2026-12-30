import { businessApi } from './api';

export interface CategoryOption {
  id: string;
  name: string;
}
export interface SellerProfile {
  seller: { displayName: string | null; legalName: string; code: string; status: string };
  categories: CategoryOption[];
}

export function loadSellerProfile(token: string) {
  return businessApi<SellerProfile>('/api/v1/seller/profile', { token });
}

interface SellerOrderLine {
  id: string;
  orderNumber: string;
  orderStatus: string;
  storeCode: string;
  skuCode: string;
  productName: string;
  qtyOrdered: number;
  unitPriceInr: number;
  commissionAmountInr: number;
  placedAt: string;
}

export interface SellerOrdersResponse {
  summary: { totalUnits: number; grossGmvInr: number; commissionInr: number };
  lines: SellerOrderLine[];
}

export interface GroupedOrder {
  orderNumber: string;
  orderStatus: string;
  storeCode: string;
  placedAt: string;
  lines: SellerOrderLine[];
  sellerTotalInr: number;
}

export function groupOrders(data: SellerOrdersResponse): GroupedOrder[] {
  const map = new Map<string, GroupedOrder>();
  for (const ln of data.lines ?? []) {
    const existing = map.get(ln.orderNumber);
    const lineAmt = Number(ln.unitPriceInr) * Number(ln.qtyOrdered);
    if (existing) {
      existing.lines.push(ln);
      existing.sellerTotalInr = Math.round((existing.sellerTotalInr + lineAmt) * 100) / 100;
    } else {
      map.set(ln.orderNumber, {
        orderNumber: ln.orderNumber,
        orderStatus: ln.orderStatus,
        storeCode: ln.storeCode,
        placedAt: ln.placedAt,
        lines: [ln],
        sellerTotalInr: Math.round(lineAmt * 100) / 100,
      });
    }
  }
  return Array.from(map.values());
}

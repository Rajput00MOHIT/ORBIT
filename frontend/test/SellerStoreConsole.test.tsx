// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { SellerCatalogPage, SellerDashboardPage } from '../src/features/seller/SellerPages.js';
import { StoreOrderBoardPage, StoreReceivingPage } from '../src/features/store/StorePages.js';

let mockRoles: string[] = ['seller_owner'];

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: '00000000-0000-4000-8000-000000000010',
      email: 'seller@ops.local',
      fullName: 'FreshHarvest Foods',
      roles: mockRoles,
      hasGlobalWarehouseAccess: false,
      warehouseIds: ['00000000-0000-4000-8000-000000003001'],
      clientIds: ['00000000-0000-4000-8000-000000004001'],
    },
    errorMessage: null,
    feature3plModules: false,
    login: vi.fn(),
    logout: vi.fn(),
    refreshSession: vi.fn(),
    hasAnyRole: (allowed: readonly string[]) => mockRoles.some((r) => allowed.includes(r)),
    canAccessWarehouse: () => true,
  }),
}));

describe('Phase 2 Seller Portal & Phase 3 Dark Store Operations UI', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('renders Seller Hub Dashboard and Catalogue without 3PL clutter', async () => {
    mockRoles = ['seller_owner'];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/v1/seller/profile')) {
          return new Response(
            JSON.stringify({
              success: true,
              data: {
                seller: { id: 's1', code: 'SLR-BLR-01', legalName: 'FreshHarvest', displayName: 'FreshHarvest Foods', status: 'active', onboardingStatus: 'approved', gstin: null, pan: null, fssaiNumber: null, fssaiExpiry: null, isTrusted: true, bankAccountHolder: null, bankAccountMasked: null, ifsc: null, billingEmail: 'seller@ops.local' },
                allocatedStores: [{ id: 'w1', code: 'DS-BLR-01', name: 'Indiranagar Hub', city: 'Bengaluru', slaMinutes: 12 }],
                categories: [{ id: 'c1', level: 1, name: 'Frozen Foods', defaultZoneType: 'frozen', trackExpiry: true, gstRate: 18 }],
              },
            }),
            { status: 200 },
          );
        }
        if (url.includes('/api/v1/seller/products')) {
          return new Response(
            JSON.stringify({
              success: true,
              data: [{ id: 'p1', skuCode: 'FHF-ICE-500', name: 'Dark Chocolate Tub', brand: 'FreshHarvest', categoryId: 'c1', categoryName: 'Frozen Foods', mrp: 299, sellingPrice: 249, gstRate: 18, hsnCode: '2105', baseUom: 'unit', packSize: '500ml', ean: null, internalBarcode: 'FHF-ICE-500', storageCondition: 'frozen', trackExpiry: true, shelfLifeDays: 180, approvalStatus: 'live', status: 'active', createdAt: '2026-12-16T00:00:00Z', storeListings: [] }],
            }),
            { status: 200 },
          );
        }
        if (url.includes('/api/v1/seller/sales')) {
          return new Response(JSON.stringify({ success: true, data: { summary: { totalUnits: 12, grossGmvInr: 2988, commissionInr: 448 }, lines: [] } }), { status: 200 });
        }
        return new Response(JSON.stringify({ success: true, data: [] }), { status: 200 });
      }),
    );

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/portal']}>
          <SellerDashboardPage />
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Seller Hub — FreshHarvest Foods/i)).toBeTruthy();
      expect(screen.getAllByText(/DS-BLR-01/i).length).toBeGreaterThan(0);
    });
    expect(screen.queryByText('Warehouses')).toBeNull();
    expect(screen.queryByText('Gate & Yard')).toBeNull();

    cleanup();

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/seller/catalog']}>
          <SellerCatalogPage />
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('FHF-ICE-500')).toBeTruthy();
    });
  });

  it('renders Dark Store Live Order Board and Dock Receiving Board', async () => {
    mockRoles = ['store_manager'];
    class MockEventSource {
      onmessage: ((e: MessageEvent) => void) | null = null;
      close() {}
    }
    vi.stubGlobal('EventSource', MockEventSource);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/v1/store/orders/board')) {
          return new Response(
            JSON.stringify({
              success: true,
              data: [
                {
                  id: 'o1',
                  orderNumber: 'ORD-DS-101',
                  buyerFirstName: 'Aarav',
                  deliveryArea: 'Indiranagar',
                  status: 'new',
                  paymentMode: 'prepaid',
                  totalInr: 249,
                  slaTargetMinutes: 12,
                  elapsedMinutes: 2,
                  slaSeverity: 'ok',
                  bagCount: 0,
                  bagsScanned: 0,
                  assignedRiderId: null,
                  riderName: null,
                  zones: ['frozen'],
                  itemCount: 1,
                  placedAt: '2026-12-16T12:00:00Z',
                  lines: [],
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (url.includes('/api/v1/store/arrivals')) {
          return new Response(
            JSON.stringify({
              success: true,
              data: [
                {
                  id: 'a1',
                  asnNumber: 'ASN-9001',
                  clientId: 's1',
                  sellerName: 'FreshHarvest Foods',
                  sellerStatus: 'scheduled',
                  status: 'expected',
                  expectedDate: '2026-12-16',
                  slotLabel: '07:00 - 11:00',
                  vehicleNumber: 'KA01',
                  driverName: 'Ravi',
                  isWalkIn: false,
                  receiptId: null,
                  receiptStatus: null,
                  grnNumber: null,
                },
              ],
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ success: true, data: [] }), { status: 200 });
      }),
    );

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/store/orders']}>
          <StoreOrderBoardPage />
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('ORD-DS-101')).toBeTruthy();
      expect(screen.getByText(/Aarav \(Indiranagar\)/i)).toBeTruthy();
    });

    cleanup();

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/store/receiving']}>
          <StoreReceivingPage />
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('ASN-9001')).toBeTruthy();
    });
  });
});

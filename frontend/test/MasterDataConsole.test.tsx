// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { AppShell } from '../src/layouts/AppShell.js';
import {
  MasterDataCategoriesPage,
  MasterDataSellerInvitesPage,
  MasterDataStoresPage,
} from '../src/features/masterData/MasterDataPages.js';
import { StoreWizardPage } from '../src/features/masterData/StoreWizardPage.js';

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: '00000000-0000-4000-8000-000000000002',
      email: 'mda@ops.local',
      fullName: 'Master Data Admin',
      roles: ['master_data_admin'],
      hasGlobalWarehouseAccess: true,
      warehouseIds: [],
    },
    errorMessage: null,
    feature3plModules: false,
    login: vi.fn(),
    logout: vi.fn(),
    refreshSession: vi.fn(),
    hasAnyRole: (allowed: readonly string[]) => allowed.includes('master_data_admin'),
    canAccessWarehouse: () => true,
  }),
}));

describe('Phase 1 Master Data Admin Console & 9-Step Store Wizard', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows Master Data Admin navigation group and hides Super Admin-only entries', () => {
    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/master-data/stores']}>
          <AppShell title="Dark Stores" breadcrumbs={[{ label: 'Master Data Admin' }]}>
            <div>Body</div>
          </AppShell>
        </MemoryRouter>
      </ToastProvider>,
    );

    expect(screen.getAllByText('Dark Stores').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Categories & Commissions')).toBeTruthy();
    expect(screen.getByText('Zone & Unit Masters')).toBeTruthy();
    expect(screen.getByText('Seller Invites')).toBeTruthy();
    expect(screen.getByText('Seller Review & Contracts')).toBeTruthy();
    expect(screen.getByText('Buyers & Waitlist')).toBeTruthy();
    expect(screen.queryByText('Admin Dashboard')).toBeNull();
  });

  it('renders Dark Stores list and Store Creation Wizard steps with dry-run bin preview', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/v1/master-data/stores?')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              items: [
                {
                  id: '00000000-0000-4000-8000-000000000901',
                  code: 'DS-BLR-01',
                  name: 'Indiranagar Hub',
                  warehouseType: 'fulfilment_centre',
                  status: 'active',
                  city: 'Bengaluru',
                  state: 'Karnataka',
                  postalCode: '560038',
                  lat: 12.9784,
                  lng: 77.6408,
                  slaMinutes: 15,
                  zoneCount: 3,
                  bayCount: 20,
                  locationCount: 4000,
                  isPaused: false,
                  createdAt: '2026-12-01T00:00:00.000Z',
                },
              ],
              pagination: { page: 1, pageSize: 50, totalItems: 1, totalPages: 1 },
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/zone-types') || url.includes('/storage-unit-types') || url.includes('/managers') || url.includes('/categories')) {
        return new Response(JSON.stringify({ success: true, data: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ success: true, data: {} }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/master-data/stores']}>
          <MasterDataStoresPage />
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('DS-BLR-01')).toBeTruthy();
      expect(screen.getByText(/4000 bins/i)).toBeTruthy();
    });

    cleanup();

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/master-data/stores/wizard']}>
          <StoreWizardPage />
        </MemoryRouter>
      </ToastProvider>,
    );

    expect(screen.getByText('1. Basic Details')).toBeTruthy();
    expect(screen.getByText('6. Bin Code Gen')).toBeTruthy();
    expect(screen.getByText('9. Activate Store')).toBeTruthy();
  });

  it('renders 3-level Categories tree & Commission Defaults and Seller Invites pipeline', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/categories?mode=tree')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: [
              {
                id: 'c1',
                parentId: null,
                level: 1,
                name: 'Dairy & Breakfast',
                slug: 'dairy-breakfast',
                defaultZoneType: 'chilled',
                storageConditionText: null,
                trackExpiry: true,
                minRemainingShelfLifePct: 50,
                minRemainingShelfLifeDays: null,
                nearExpiryDays: 3,
                returnable: true,
                returnWindowHours: 24,
                ageRestricted: false,
                hsnCode: '0401',
                gstRate: 0,
                stickerMode: 'per_unit',
                imageUrl: null,
                sortOrder: 1,
                status: 'active',
                effective: {
                  categoryId: 'c1',
                  defaultZoneType: 'chilled',
                  storageConditionText: null,
                  trackExpiry: true,
                  minRemainingShelfLifePct: 50,
                  minRemainingShelfLifeDays: null,
                  nearExpiryDays: 3,
                  returnable: true,
                  returnWindowHours: 24,
                  ageRestricted: false,
                  hsnCode: '0401',
                  gstRate: 0,
                  stickerMode: 'per_unit',
                },
                children: [],
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/commission-defaults')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: [
              {
                id: 'cd1',
                categoryId: 'c1',
                categoryName: 'Dairy & Breakfast',
                categoryLevel: 1,
                parentId: null,
                commissionPct: 8,
                effectiveFrom: '2026-01-01',
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/seller-invites')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: [
              {
                id: 'inv1',
                inviteCode: 'SLR-AB12CD34',
                sellerId: null,
                companyName: 'Sunrise Dairy',
                contactName: 'Ramesh',
                email: 'ramesh@sunrise.in',
                phone: null,
                status: 'invited',
                expiresAt: '2026-12-30T00:00:00.000Z',
                submittedAt: null,
                createdAt: '2026-12-16T00:00:00.000Z',
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ success: true, data: [] }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter>
          <MasterDataCategoriesPage />
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => {
      expect(screen.getAllByText(/L1 • Dairy & Breakfast/i).length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText(/Save Commission Table/i)).toBeTruthy();
    });

    cleanup();

    render(
      <ToastProvider>
        <MemoryRouter>
          <MasterDataSellerInvitesPage />
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('SLR-AB12CD34')).toBeTruthy();
      expect(screen.getByText('Sunrise Dairy')).toBeTruthy();
    });
    fireEvent.click(screen.getByText('Generate Invite Link'));
  });
});

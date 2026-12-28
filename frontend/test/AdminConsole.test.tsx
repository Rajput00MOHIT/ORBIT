// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { AppShell } from '../src/layouts/AppShell.js';
import { AdminDashboardPage, AdminSellersPage } from '../src/features/admin/AdminPages.js';

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: '00000000-0000-4000-8000-000000000001',
      email: 'admin@ops.local',
      fullName: 'Super Admin',
      roles: ['super_admin'],
      hasGlobalWarehouseAccess: true,
      warehouseIds: [],
    },
    errorMessage: null,
    feature3plModules: false,
    login: vi.fn(),
    logout: vi.fn(),
    refreshSession: vi.fn(),
    hasAnyRole: (allowed: readonly string[]) => allowed.includes('super_admin'),
    canAccessWarehouse: () => true,
  }),
}));

describe('Phase 0 Super Admin Console & 3PL Menu Flag', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('hides 3PL menus and exposes Super Admin navigation when feature3plModules=false (AC-0.05)', () => {
    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/admin']}>
          <AppShell title="Super Admin" breadcrumbs={[{ label: 'Admin' }]}>
            <div>Body</div>
          </AppShell>
        </MemoryRouter>
      </ToastProvider>,
    );

    expect(screen.getAllByText('Admin Dashboard').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('MDA Accounts')).toBeTruthy();
    expect(screen.getByText('Seller Governance')).toBeTruthy();
    expect(screen.getByText('Buyer Governance')).toBeTruthy();
    expect(screen.getByText('Platform Settings')).toBeTruthy();

    expect(screen.queryByText('Gate & Yard')).toBeNull();
    expect(screen.queryByText('Cross-Dock')).toBeNull();
    expect(screen.queryByText('Kitting & VAS')).toBeNull();
    expect(screen.queryByText('Consolidation')).toBeNull();
    expect(screen.queryByText('Release Rules')).toBeNull();
  });

  it('renders Super Admin dashboard KPIs (FR-0.11)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          data: {
            storesByStatus: { active: 3, draft: 1 },
            sellersByStatus: { active: 5, onboarding: 2 },
            totalBuyers: 120,
            activeBuyers: 118,
            blockedBuyers: 2,
            todaysOrders: 42,
            todaysGmvInr: 18500,
            commissionEarnedInr: 2220,
            ordersByStatus: { placed: 12, delivered: 30 },
            slaCompliancePct: 98,
            alerts: [],
          },
        }),
      })),
    );

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/admin']}>
          <AdminDashboardPage />
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('3 / 4')).toBeTruthy();
      expect(screen.getByText('5 / 7')).toBeTruthy();
      expect(screen.getByText('120')).toBeTruthy();
      expect(screen.getByText('42')).toBeTruthy();
    });
  });

  it('keeps Suspend button disabled until reason is >= 10 chars (AC-0.04)', async () => {
    const sellerId = '11111111-1111-4111-8111-111111111111';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes(`/api/v1/admin/sellers/${sellerId}`)) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: {
                id: sellerId,
                code: 'SELL-01',
                legalName: 'Fresh Dairy Pvt Ltd',
                displayName: 'Fresh Dairy',
                status: 'active',
                billingEmail: 'billing@fresh.local',
                billingAddress: 'BLR',
                taxIdentifier: null,
                governanceReason: null,
                productCount: 4,
                storeCount: 1,
                contractCount: 1,
                totalSalesInr: 0,
                contacts: [],
                products: [],
                contracts: [],
                governanceHistory: [],
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            data: {
              items: [
                {
                  id: sellerId,
                  code: 'SELL-01',
                  legalName: 'Fresh Dairy Pvt Ltd',
                  displayName: 'Fresh Dairy',
                  status: 'active',
                  billingEmail: 'billing@fresh.local',
                  governanceReason: null,
                  productCount: 4,
                  storeCount: 1,
                  contractCount: 1,
                  totalSalesInr: 0,
                  createdAt: new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
                },
              ],
              pagination: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
            },
          }),
        };
      }),
    );

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/admin/sellers']}>
          <AdminSellersPage />
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => expect(screen.getByText('Fresh Dairy')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'View' }));

    await waitFor(() => expect(screen.getByText('Read-Only Governance Mode')).toBeTruthy());
    const suspendBtn = screen.getByRole('button', { name: 'Suspend' }) as HTMLButtonElement;
    expect(suspendBtn.disabled).toBe(true);

    const textarea = screen.getByLabelText(/Governance Reason/i);
    fireEvent.change(textarea, { target: { value: 'short' } });
    expect(suspendBtn.disabled).toBe(true);

    fireEvent.change(textarea, { target: { value: 'Cold chain compliance breach' } });
    expect(suspendBtn.disabled).toBe(false);
  });
});

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { Role } from '@ops/contracts';
import { AppShell } from '../src/layouts/AppShell.js';
import { ProtectedRoute } from '../src/app/ProtectedRoute.js';
import {
  DEV_TOOL_ROLES,
  WH01_NAV_ROLES,
  WH06_NAV_ROLES,
  WH07_NAV_ROLES,
  WH08_NAV_ROLES,
  WH09_NAV_ROLES,
  resolveDefaultLandingPath,
} from '@ops/contracts';

let currentRoles: Role[] = ['super_admin'];

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: '00000000-0000-4000-8000-000000000001',
      email: 'test@ops.local',
      fullName: 'Role Test User',
      roles: currentRoles,
      hasGlobalWarehouseAccess: true,
      warehouseIds: [],
    },
    errorMessage: null,
    feature3plModules: false,
    login: vi.fn(),
    logout: vi.fn(),
    refreshSession: vi.fn(),
    hasAnyRole: (allowed: readonly Role[]) => currentRoles.some((r) => allowed.includes(r)),
    canAccessWarehouse: () => true,
  }),
}));

function renderShellWithRole(role: Role) {
  currentRoles = [role];
  return render(
    <MemoryRouter>
      <AppShell title="Workspace" breadcrumbs={[{ label: 'Operations' }]}>
        <div>Body</div>
      </AppShell>
    </MemoryRouter>,
  );
}

describe('RBAC-01 Navigation & Route Guards', () => {
  afterEach(() => {
    cleanup();
  });

  it('shows Order Board & Smart Putaway to store_picker_packer (hides Dock Receiving, Dark Stores, Admin Dashboard)', () => {
    renderShellWithRole('store_picker_packer');
    expect(screen.getByText('Order Board & Dispatch')).toBeTruthy();
    expect(screen.getByText('Smart Putaway')).toBeTruthy();
    expect(screen.queryByText('Dock Receiving')).toBeNull();
    expect(screen.queryByText('Dark Stores')).toBeNull();
    expect(screen.queryByText('Admin Dashboard')).toBeNull();
  });

  it('shows Dock Receiving & Smart Putaway to store_receiver (hides Order Board)', () => {
    renderShellWithRole('store_receiver');
    expect(screen.getByText('Dock Receiving')).toBeTruthy();
    expect(screen.getByText('Smart Putaway')).toBeTruthy();
    expect(screen.queryByText('Order Board & Dispatch')).toBeNull();
    expect(screen.queryByText('Dark Stores')).toBeNull();
  });

  it('shows Order Board & Inventory/Riders to finance_admin (hides Dock Receiving)', () => {
    renderShellWithRole('finance_admin');
    expect(screen.getByText('Order Board & Dispatch')).toBeTruthy();
    expect(screen.getByText('Inventory, Riders & Staff')).toBeTruthy();
    expect(screen.queryByText('Dock Receiving')).toBeNull();
    expect(screen.queryByText('Dark Stores')).toBeNull();
  });

  it('shows all Dark Store Ops modules to store_manager', () => {
    renderShellWithRole('store_manager');
    expect(screen.getByText('Order Board & Dispatch')).toBeTruthy();
    expect(screen.getByText('Dock Receiving')).toBeTruthy();
    expect(screen.getByText('Smart Putaway')).toBeTruthy();
    expect(screen.getByText('Inventory, Riders & Staff')).toBeTruthy();
  });

  it('denies non-admin access to /dev tools and denies operator access to /warehouses & /inventory', () => {
    currentRoles = ['store_picker_packer'];
    const { rerender } = render(
      <MemoryRouter>
        <ProtectedRoute allowedRoles={DEV_TOOL_ROLES}>
          <div>Dev Tools</div>
        </ProtectedRoute>
      </MemoryRouter>,
    );
    expect(screen.getByText('Access denied')).toBeTruthy();

    rerender(
      <MemoryRouter>
        <ProtectedRoute allowedRoles={WH01_NAV_ROLES}>
          <div>Warehouses</div>
        </ProtectedRoute>
      </MemoryRouter>,
    );
    expect(screen.getByText('Access denied')).toBeTruthy();

    rerender(
      <MemoryRouter>
        <ProtectedRoute allowedRoles={WH06_NAV_ROLES}>
          <div>Inventory</div>
        </ProtectedRoute>
      </MemoryRouter>,
    );
    expect(screen.getByText('Access denied')).toBeTruthy();

    currentRoles = ['finance_admin'];
    rerender(
      <MemoryRouter>
        <ProtectedRoute allowedRoles={WH07_NAV_ROLES}>
          <div>Movements</div>
        </ProtectedRoute>
      </MemoryRouter>,
    );
    expect(screen.getByText('Access denied')).toBeTruthy();

    currentRoles = ['store_picker_packer'];
    rerender(
      <MemoryRouter>
        <ProtectedRoute allowedRoles={WH08_NAV_ROLES}>
          <div>Orders</div>
        </ProtectedRoute>
      </MemoryRouter>,
    );
    expect(screen.getByText('Access denied')).toBeTruthy();

    currentRoles = ['store_receiver'];
    rerender(
      <MemoryRouter>
        <ProtectedRoute allowedRoles={WH09_NAV_ROLES}>
          <div>Picking</div>
        </ProtectedRoute>
      </MemoryRouter>,
    );
    expect(screen.getByText('Access denied')).toBeTruthy();
  });

  it('resolves authoritative default landing paths for WKQC canonical roles', () => {
    const checkRole = (role: Role) => (allowed: readonly Role[]) => allowed.includes(role);

    expect(resolveDefaultLandingPath(checkRole('super_admin'))).toBe('/admin');
    expect(resolveDefaultLandingPath(checkRole('master_data_admin'))).toBe('/master-data/stores');
    expect(resolveDefaultLandingPath(checkRole('store_manager'))).toBe('/store/orders');
    expect(resolveDefaultLandingPath(checkRole('finance_admin'))).toBe('/store/orders');
    expect(resolveDefaultLandingPath(checkRole('store_receiver'))).toBe('/store/receiving');
    expect(resolveDefaultLandingPath(checkRole('store_picker_packer'))).toBe('/store/orders');
    expect(resolveDefaultLandingPath(checkRole('seller_owner'))).toBe('/portal');
    expect(resolveDefaultLandingPath(checkRole('seller_staff'))).toBe('/portal');
  });
});

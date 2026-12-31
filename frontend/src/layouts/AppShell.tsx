import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  ArrowDownToLine,
  ArrowLeftRight,
  BarChart3,
  Bell,
  Boxes,
  Building2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Compass,
  Gauge,
  Grid3X3,
  Home,
  ListChecks,
  LogOut,
  Menu,
  Package,
  PackageCheck,
  PackageOpen,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Truck,
  Undo2,
  User,
  Users,
  Warehouse,
  Webhook,
  Wrench,
} from 'lucide-react';
import {
  ADMIN_ROLES,
  MASTER_DATA_NAV_ROLES,
  SELLER_PORTAL_ROLES,
  STORE_MANAGER_ROLES,
  STORE_OPERATIONS_ROLES,
  STORE_RECEIVING_ROLES,
  type Role,
} from '@ops/contracts';
import { Breadcrumbs, Button, IconButton, cn, type BreadcrumbItem } from '@ops/ui';
import { useAuth } from '../app/AuthContext.js';
import { useClientContext } from '../app/ClientContext.js';
import { useWarehouse } from '../app/WarehouseContext.js';
import { BrandLogo } from '../components/BrandLogo.js';

interface AppShellProps {
  title: string;
  subtitle?: string;
  breadcrumbs: BreadcrumbItem[];
  workspaceContext?: string;
  warehouseContext?: string;
  headerActions?: ReactNode;
  children: ReactNode;
}

export interface OperationalNavItem {
  to: string;
  label: string;
  moduleCode: string;
  description: string;
  icon: typeof Warehouse;
  allowedRoles: readonly Role[];
  is3plOnly?: boolean;
}

export interface OperationalNavGroup {
  id: string;
  label: string;
  items: OperationalNavItem[];
}

export const OPERATIONAL_NAV_GROUPS: OperationalNavGroup[] = [
  {
    id: 'super-admin',
    label: 'Super Admin',
    items: [
      {
        to: '/admin',
        label: 'Admin Dashboard',
        moduleCode: 'ADMIN-01',
        description: 'Platform-wide KPIs, orders, GMV, SLA compliance, and governance alerts.',
        icon: Gauge,
        allowedRoles: ADMIN_ROLES,
      },
      {
        to: '/admin/mdas',
        label: 'MDA Accounts',
        moduleCode: 'ADMIN-02',
        description: 'Provision and govern Master Data Admin accounts and city scopes.',
        icon: Users,
        allowedRoles: ADMIN_ROLES,
      },
      {
        to: '/admin/sellers',
        label: 'Seller Governance',
        moduleCode: 'ADMIN-03',
        description: 'Read-only seller inspection and approve / suspend / reactivate controls.',
        icon: Building2,
        allowedRoles: ADMIN_ROLES,
      },
      {
        to: '/admin/buyers',
        label: 'Buyer Governance',
        moduleCode: 'ADMIN-04',
        description: 'Read-only buyer inspection and block / unblock controls.',
        icon: User,
        allowedRoles: ADMIN_ROLES,
      },
      {
        to: '/admin/stores',
        label: 'Store Oversight',
        moduleCode: 'ADMIN-05',
        description: 'Read-only store utilization, SLA status, and emergency pause.',
        icon: Warehouse,
        allowedRoles: ADMIN_ROLES,
      },
      {
        to: '/admin/settings',
        label: 'Platform Settings',
        moduleCode: 'ADMIN-06',
        description: 'Versioned delivery fees, MOV, COD limits, payout cycles, and SLAs.',
        icon: SlidersHorizontal,
        allowedRoles: ADMIN_ROLES,
      },
      {
        to: '/admin/reports',
        label: 'Platform Reports',
        moduleCode: 'ADMIN-07',
        description: 'GMV, orders, commission, payouts, and store performance exports.',
        icon: BarChart3,
        allowedRoles: ADMIN_ROLES,
      },
      {
        to: '/admin/audit-logs',
        label: 'Audit Logs',
        moduleCode: 'ADMIN-08',
        description: 'Immutable platform audit and governance log viewer.',
        icon: ClipboardList,
        allowedRoles: ADMIN_ROLES,
      },
    ],
  },
  {
    id: 'master-data',
    label: 'Master Data Admin',
    items: [
      {
        to: '/master-data/stores',
        label: 'Dark Stores',
        moduleCode: 'MDA-01',
        description: 'Dark store fleet, 9-step creation wizard, bin generation, and store cloning.',
        icon: Warehouse,
        allowedRoles: MASTER_DATA_NAV_ROLES,
      },
      {
        to: '/master-data/categories',
        label: 'Categories & Commissions',
        moduleCode: 'MDA-02',
        description: '3-level category hierarchy, inheritance rules, and platform default commission rates.',
        icon: Grid3X3,
        allowedRoles: MASTER_DATA_NAV_ROLES,
      },
      {
        to: '/master-data/masters',
        label: 'Zone & Unit Masters',
        moduleCode: 'MDA-03',
        description: 'Reusable storage zone types and storage unit templates.',
        icon: Boxes,
        allowedRoles: MASTER_DATA_NAV_ROLES,
      },
      {
        to: '/master-data/invites',
        label: 'Seller Invites',
        moduleCode: 'MDA-04',
        description: 'Single-use seller onboarding links and expiry pipeline.',
        icon: ListChecks,
        allowedRoles: MASTER_DATA_NAV_ROLES,
      },
      {
        to: '/master-data/review',
        label: 'Seller Review & Contracts',
        moduleCode: 'MDA-05',
        description: 'KYC approval queue and versioned seller commission contracts.',
        icon: ClipboardCheck,
        allowedRoles: MASTER_DATA_NAV_ROLES,
      },
      {
        to: '/master-data/buyers',
        label: 'Buyers & Waitlist',
        moduleCode: 'MDA-06',
        description: 'Registered buyers and unserviceable pincode waitlist demand.',
        icon: Users,
        allowedRoles: MASTER_DATA_NAV_ROLES,
      },
    ],
  },
  {
    id: 'dark-store',
    label: 'Dark Store Ops',
    items: [
      {
        to: '/store/orders',
        label: 'Order Board & Dispatch',
        moduleCode: 'STORE-01',
        description: 'Live dark store order board, FEFO picking, packing, and rider dispatch.',
        icon: PackageCheck,
        allowedRoles: ['store_manager', 'store_picker_packer', 'finance_admin', 'master_data_admin', 'super_admin'],
      },
      {
        to: '/store/receiving',
        label: 'Dock Receiving',
        moduleCode: 'STORE-02',
        description: 'Today arrivals, temperature quarantine, GRN confirmation, and unit stickers.',
        icon: ArrowDownToLine,
        allowedRoles: STORE_RECEIVING_ROLES,
      },
      {
        to: '/store/putaway',
        label: 'Smart Putaway',
        moduleCode: 'STORE-03',
        description: 'Cold-chain priority putaway with top-3 bin suggestions and zone guard.',
        icon: Archive,
        allowedRoles: ['store_manager', 'store_receiver', 'store_picker_packer', 'master_data_admin', 'super_admin'],
      },
      {
        to: '/store/inventory',
        label: 'Inventory, Riders & Staff',
        moduleCode: 'STORE-04',
        description: 'Bin stock & expiry, rider roster, COD reconciliation, and floor PINs.',
        icon: Truck,
        allowedRoles: [...new Set([...STORE_MANAGER_ROLES, 'finance_admin'])] as readonly Role[],
      },
    ],
  },
  {
    id: 'seller-portal',
    label: 'Seller Portal',
    items: [
      {
        to: '/portal',
        label: 'Seller Hub',
        moduleCode: 'SLR-01',
        description: 'Store network overview, live SKUs, open ASNs, and GMV.',
        icon: Building2,
        allowedRoles: ['seller_owner', 'seller_staff'],
      },
      {
        to: '/seller/catalog',
        label: 'Product Catalogue',
        moduleCode: 'SLR-02',
        description: 'SKUs, category locks, store pricing assortment, and CSV bulk import.',
        icon: Package,
        allowedRoles: SELLER_PORTAL_ROLES,
      },
      {
        to: '/seller/asns',
        label: 'ASNs & Delivery Slots',
        moduleCode: 'SLR-03',
        description: 'Dark store delivery slot booking and ASN QR generation.',
        icon: ListChecks,
        allowedRoles: ['seller_owner', 'seller_staff'],
      },
      {
        to: '/seller/sales',
        label: 'Stock, Sales & Settlements',
        moduleCode: 'SLR-04',
        description: 'Store stock & expiry, order lines, weekly payouts, and disputes.',
        icon: Receipt,
        allowedRoles: ['seller_owner', 'seller_staff'],
      },
      {
        to: '/seller/team',
        label: 'Team & KYC Profile',
        moduleCode: 'SLR-05',
        description: 'Company KYC profile, bank details, and seller staff access.',
        icon: Users,
        allowedRoles: ['seller_owner', 'seller_staff'],
      },
    ],
  },
];

// Keep helper types/variables referenced cleanly
const _unusedStoreOps: readonly Role[] = STORE_OPERATIONS_ROLES;
void _unusedStoreOps;

const RECENT_STORAGE_KEY = 'wk_recent_routes';

function formatRoleLabel(role: Role): string {
  return role
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function AppShell({
  title,
  subtitle,
  breadcrumbs,
  workspaceContext = 'ORBIT',
  warehouseContext,
  headerActions,
  children,
}: AppShellProps) {
  const { user, logout, hasAnyRole, feature3plModules } = useAuth();
  const { warehouses, selectedWarehouseId, setSelectedWarehouseId } = useWarehouse();
  const clientCtx = useClientContext();
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [globalQuery, setGlobalQuery] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [recentItems, setRecentItems] = useState<Array<{ to: string; label: string }>>(() => {
    try {
      const raw = sessionStorage.getItem(RECENT_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as Array<{ to: string; label: string }>) : [];
    } catch {
      return [];
    }
  });

  const visibleGroups = OPERATIONAL_NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter(
      (item) => (!item.is3plOnly || feature3plModules) && hasAnyRole(item.allowedRoles),
    ),
  })).filter((group) => group.items.length > 0);

  useEffect(() => {
    const allItems = OPERATIONAL_NAV_GROUPS.flatMap((g) => g.items);
    const matched = allItems.find((item) => location.pathname === item.to);
    if (!matched) return;
    setRecentItems((prev) => {
      const next = [{ to: matched.to, label: matched.label }, ...prev.filter((r) => r.to !== matched.to)].slice(0, 3);
      try {
        sessionStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, [location.pathname]);

  async function handleSignOut() {
    await logout();
    navigate('/login', { replace: true });
  }

  function handleGlobalSearch(e: FormEvent) {
    e.preventDefault();
    const q = globalQuery.trim();
    if (!q) return;
    const upper = q.toUpperCase();
    if (upper.startsWith('SO-') || upper.startsWith('ORD-')) {
      navigate(`/orders?search=${encodeURIComponent(q)}`);
    } else if (upper.startsWith('IN-')) {
      navigate(`/inbound?search=${encodeURIComponent(q)}`);
    } else if (upper.startsWith('LPN') || upper.startsWith('PKG') || upper.startsWith('SHP')) {
      navigate(`/dispatch?search=${encodeURIComponent(q)}`);
    } else if (upper.startsWith('SKU') || upper.includes('SKU')) {
      navigate(`/products?search=${encodeURIComponent(q)}`);
    } else {
      navigate(`/orders?search=${encodeURIComponent(q)}`);
    }
    setGlobalQuery('');
  }

  const scopeLabel = !user
    ? null
    : user.hasGlobalWarehouseAccess
      ? 'Scope: Global'
      : `Scope: ${user.warehouseIds.length} warehouse${user.warehouseIds.length === 1 ? '' : 's'}`;

  return (
    <div className="app-shell">
      {mobileOpen ? (
        <div
          className="app-mobile-backdrop"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      ) : null}

      <aside
        className={cn(
          'app-sidebar',
          collapsed && 'app-sidebar--collapsed',
          mobileOpen && 'app-sidebar--mobile-open',
        )}
        aria-label="Primary navigation"
      >
        <div className="app-sidebar-brand">
          <BrandLogo collapsed={collapsed} />
          <IconButton
            label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            size="sm"
            onClick={() => setCollapsed((prev) => !prev)}
            className="app-sidebar-collapse-btn"
          >
            {collapsed ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
          </IconButton>
        </div>

        {!collapsed && (warehouses.length > 0 || (clientCtx && clientCtx.clients.length > 0)) ? (
          <div className="app-sidebar-scope">
            <span className="app-sidebar-scope-label">Active Scope</span>
            {warehouses.length > 0 ? (
              <select
                aria-label="Global warehouse selector"
                value={selectedWarehouseId}
                onChange={(e) => setSelectedWarehouseId(e.target.value)}
                className="ops-select app-sidebar-select"
              >
                {warehouses
                  .filter(
                    (w) =>
                      !clientCtx?.allocatedWarehouseIds ||
                      clientCtx.allocatedWarehouseIds.includes(w.id) ||
                      w.id === selectedWarehouseId,
                  )
                  .map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} — {w.name}
                    </option>
                  ))}
              </select>
            ) : null}
            {clientCtx && clientCtx.clients.length > 0 ? (
              <select
                aria-label="Global client selector"
                value={clientCtx.selectedClientId}
                onChange={(e) => clientCtx.setSelectedClientId(e.target.value)}
                className="ops-select app-sidebar-select"
              >
                <option value="">All Clients</option>
                {clientCtx.clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.displayName}
                  </option>
                ))}
              </select>
            ) : null}
          </div>
        ) : null}

        <nav className="app-nav">
          <NavLink
            to="/dashboard"
            onClick={() => setMobileOpen(false)}
            className={({ isActive }) =>
              cn('app-nav-link', isActive && 'app-nav-link--active')
            }
            title="Home — Today's tasks, exceptions & live status"
          >
            <Home size={16} aria-hidden="true" />
            {!collapsed ? <span>Home</span> : null}
          </NavLink>

          {!collapsed && recentItems.length > 0 ? (
            <div className="app-nav-group">
              <div className="app-nav-section-label">Recent</div>
              {recentItems.map((recent) => (
                <NavLink
                  key={`recent-${recent.to}`}
                  to={recent.to}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    cn('app-nav-link', isActive && 'app-nav-link--active')
                  }
                >
                  <Clock size={14} aria-hidden="true" />
                  <span>{recent.label}</span>
                </NavLink>
              ))}
            </div>
          ) : null}

          {visibleGroups.map((group) => {
            const isGroupCollapsed = Boolean(collapsedGroups[group.id]);
            return (
              <div key={group.id} className="app-nav-group">
                {!collapsed ? (
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedGroups((prev) => ({
                        ...prev,
                        [group.id]: !prev[group.id],
                      }))
                    }
                    className="app-nav-section-label"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      width: '100%',
                      background: 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <span>{group.label}</span>
                    {isGroupCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                  </button>
                ) : null}
                {(!isGroupCollapsed || collapsed) &&
                  group.items.map((item) => {
                    const Icon = item.icon;
                    return (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        onClick={() => setMobileOpen(false)}
                        className={({ isActive }) =>
                          cn('app-nav-link', isActive && 'app-nav-link--active')
                        }
                        title={item.description}
                      >
                        <Icon size={16} aria-hidden="true" />
                        {!collapsed ? <span>{item.label}</span> : null}
                      </NavLink>
                    );
                  })}
              </div>
            );
          })}
        </nav>

        {!collapsed ? (
          <div className="app-sidebar-footer">
            <span className="app-sidebar-dot" aria-hidden="true" />
            <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#18181B' }}>ORBIT Network</span>
              <span style={{ fontSize: 10, color: '#52525B' }}>Indore • Live Sync</span>
            </div>
          </div>
        ) : null}
      </aside>

      <div className="app-main-column">
        <header className="app-header">
          <div className="app-header-workspace">
            <IconButton
              label="Toggle navigation menu"
              size="sm"
              onClick={() => setMobileOpen((prev) => !prev)}
              className="mobile-menu-trigger"
            >
              <Menu size={16} />
            </IconButton>
            {user ? (
              <form
                onSubmit={handleGlobalSearch}
                className="app-header-search-form"
                style={{ position: 'relative', display: 'flex', alignItems: 'center' }}
              >
                <Search
                  size={15}
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    left: 14,
                    color: '#9CA3AF',
                    pointerEvents: 'none',
                  }}
                />
                <input
                  type="search"
                  value={globalQuery}
                  onChange={(e) => setGlobalQuery(e.target.value)}
                  placeholder="Search order, SKU, LPN..."
                  aria-label="Global search"
                  className="ops-input app-header-search-input"
                />
              </form>
            ) : null}
          </div>

          <div className="app-header-actions" style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            {user ? (
              <>
                <IconButton
                  label="Work queue & notifications"
                  size="sm"
                  onClick={() => navigate('/work')}
                >
                  <Bell size={16} />
                </IconButton>
                <div
                  className="app-user-pill"
                  aria-label="Authenticated user"
                  title={`${user.fullName} (${user.email})`}
                >
                  <span className="app-user-avatar">
                    <User size={13} aria-hidden="true" />
                  </span>
                  <span className="app-user-name">
                    {user.fullName && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.fullName)
                      ? user.fullName
                      : user.email}
                  </span>
                </div>
                {scopeLabel ? (
                  <span className="ops-muted" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>
                    {scopeLabel}
                  </span>
                ) : null}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void handleSignOut()}
                  aria-label="Sign out"
                >
                  <LogOut size={14} aria-hidden="true" />
                  <span className="app-signout-label">Sign out</span>
                </Button>
              </>
            ) : (
              <div className="app-user-pill" aria-label="Session status">
                <User size={14} aria-hidden="true" />
                <span>Not signed in</span>
              </div>
            )}
          </div>
        </header>

        <main className="app-content">
          <div className="app-page-header">
            <Breadcrumbs items={breadcrumbs || []} />
            <div className="app-page-title-row">
              <div>
                <h1 className="app-page-title">{title}</h1>
                {subtitle ? <p className="app-page-subtitle">{subtitle}</p> : null}
              </div>
              {headerActions ? <div>{headerActions}</div> : null}
            </div>
          </div>

          {children}
        </main>
      </div>
    </div>
  );
}

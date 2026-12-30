import { useCallback, useEffect, useState } from 'react';
import type {
  AdminAuditLogEntry,
  AdminBuyerDetail,
  AdminBuyerSummary,
  AdminDashboard,
  AdminReportType,
  AdminSellerDetail,
  AdminSellerSummary,
  AdminStoreOversight,
  MdaUser,
  PlatformSettingEntry,
} from '@ops/contracts';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  Select,
  StatusBadge,
  Textarea,
  useToast,
  type ColumnDef,
} from '@ops/ui';
import { AppShell } from '../../layouts/AppShell.js';
import {
  createMda,
  executeBuyerGovernanceAction,
  executeSellerGovernanceAction,
  fetchAdminBuyerDetail,
  fetchAdminDashboard,
  fetchAdminReport,
  fetchAdminSellerDetail,
  fetchMdaActivity,
  fetchPlatformSettings,
  listAdminAuditLogs,
  listAdminBuyers,
  listAdminSellers,
  listAdminStores,
  listMdas,
  pauseAdminStore,
  resetMdaPassword,
  updateMda,
  updatePlatformSettings,
} from '../../services/adminClient.js';

function statusTone(status: string): 'success' | 'warning' | 'danger' | 'neutral' {
  if (status === 'active') return 'success';
  if (status === 'onboarding' || status === 'deletion_pending') return 'warning';
  if (status === 'suspended' || status === 'blocked' || status === 'rejected') return 'danger';
  return 'neutral';
}

export function AdminDashboardPage() {
  const [data, setData] = useState<AdminDashboard | null>(null);
  const [dataTiers, setDataTiers] = useState<Array<{ tier: number; name: string; role: string; mode: string; provider: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const [dash, tiersRes] = await Promise.all([
        fetchAdminDashboard(),
        fetch('/api/v1/platform/data-tiers')
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);
      setData(dash);
      if (tiersRes?.success && Array.isArray(tiersRes.data?.tiers)) {
        setDataTiers(tiersRes.data.tiers);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const activeStores = data?.storesByStatus['active'] ?? 0;
  const totalStores = Object.values(data?.storesByStatus ?? {}).reduce((a, b) => a + b, 0);
  const activeSellers = data?.sellersByStatus['active'] ?? 0;
  const totalSellers = Object.values(data?.sellersByStatus ?? {}).reduce((a, b) => a + b, 0);

  return (
    <AppShell
      title="Super Admin Dashboard"
      subtitle="Platform-wide visibility across dark stores, sellers, buyers, orders, and governance alerts."
      breadcrumbs={[{ label: 'Super Admin', href: '/admin' }, { label: 'Dashboard' }]}
    >
      {loading ? (
        <LoadingState message="Loading platform metrics..." />
      ) : error ? (
        <ErrorState description={error} onAction={() => void load()} />
      ) : data ? (
        <div className="wk-stack-lg">
          <div className="wk-kpi-grid">
            <Card>
              <CardBody>
                <div className="wk-kpi-head">Dark Stores</div>
                <div className="wk-kpi-value">{activeStores} / {totalStores}</div>
                <div className="wk-kpi-sub">Active / Total</div>
              </CardBody>
            </Card>
            <Card>
              <CardBody>
                <div className="wk-kpi-head">Sellers</div>
                <div className="wk-kpi-value">{activeSellers} / {totalSellers}</div>
                <div className="wk-kpi-sub">Active / Total</div>
              </CardBody>
            </Card>
            <Card>
              <CardBody>
                <div className="wk-kpi-head">Buyers</div>
                <div className="wk-kpi-value">{data.totalBuyers}</div>
                <div className="wk-kpi-sub">Blocked: {data.blockedBuyers}</div>
              </CardBody>
            </Card>
            <Card>
              <CardBody>
                <div className="wk-kpi-head">Today&apos;s Orders</div>
                <div className="wk-kpi-value">{data.todaysOrders}</div>
                <div className="wk-kpi-sub">GMV ₹{data.todaysGmvInr.toFixed(2)}</div>
              </CardBody>
            </Card>
            <Card>
              <CardBody>
                <div className="wk-kpi-head">Commission</div>
                <div className="wk-kpi-value wk-kpi-value--success">₹{data.commissionEarnedInr.toFixed(2)}</div>
                <div className="wk-kpi-sub">SLA Compliance: {data.slaCompliancePct}%</div>
              </CardBody>
            </Card>
          </div>

          <Card>
            <CardHeader title="Platform Alerts" description="Paused stores, SLA breaches, and governance notifications" />
            <CardBody>
              {data.alerts.length === 0 ? (
                <EmptyState title="No active alerts" description="All stores and governance checks are operating normally." />
              ) : (
                <div className="wk-stack-lg">
                  {data.alerts.map((a) => (
                    <Alert key={a.id} tone={a.severity === 'critical' ? 'danger' : 'warning'} title={a.title}>
                      {a.message}
                    </Alert>
                  ))}
                </div>
              )}
            </CardBody>
          </Card>

          {dataTiers.length > 0 ? (
            <Card>
              <CardHeader
                title="Data Platform Readiness (7 Tiers)"
                description="Live status of dedicated databases vs safe PostgreSQL/in-memory fallbacks."
              />
              <CardBody>
                <div className="wk-kpi-grid">
                  {dataTiers.map((t) => (
                    <div key={t.tier} className="wk-kpi-card">
                      <div className="wk-kpi-head">Tier {t.tier} · {t.name}</div>
                      <div className="wk-kpi-sub" style={{ marginTop: 4 }}>
                        <StatusBadge tone={t.mode === 'dedicated' ? 'success' : 'neutral'}>{t.mode}</StatusBadge>
                      </div>
                      <div className="wk-kpi-sub" style={{ marginTop: 4 }}>{t.provider}</div>
                    </div>
                  ))}
                </div>
              </CardBody>
            </Card>
          ) : null}
        </div>
      ) : null}
    </AppShell>
  );
}

export function AdminMdasPage() {
  const { pushToast } = useToast();
  const [items, setItems] = useState<MdaUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [citiesRaw, setCitiesRaw] = useState('BLR, MUM');
  const [isReadOnly, setIsReadOnly] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [selectedMda, setSelectedMda] = useState<MdaUser | null>(null);
  const [activity, setActivity] = useState<AdminAuditLogEntry[]>([]);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await listMdas({ search: search.trim() || undefined });
      setItems(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load MDAs.');
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreate() {
    try {
      setSubmitting(true);
      const cities = citiesRaw.split(',').map((s) => s.trim()).filter(Boolean);
      await createMda({
        email: email.trim(),
        fullName: fullName.trim(),
        assignedCities: cities,
        isReadOnly,
        onboardingMode: 'invite',
      });
      pushToast({ tone: 'success', title: 'MDA account created and invite email queued' });
      setCreateOpen(false);
      setEmail('');
      setFullName('');
      await load();
    } catch (err) {
      pushToast({ tone: 'danger', title: err instanceof Error ? err.message : 'Failed to create MDA' });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleActive(mda: MdaUser) {
    try {
      await updateMda(mda.id, { isActive: !mda.isActive });
      pushToast({ tone: 'success', title: mda.isActive ? 'MDA deactivated' : 'MDA activated' });
      await load();
    } catch (err) {
      pushToast({ tone: 'danger', title: err instanceof Error ? err.message : 'Update failed' });
    }
  }

  async function handleOpenDetail(mda: MdaUser) {
    setSelectedMda(mda);
    try {
      const res = await fetchMdaActivity(mda.id);
      setActivity(res.items);
    } catch {
      setActivity([]);
    }
  }

  const columns: ColumnDef<MdaUser>[] = [
    { key: 'fullName', header: 'Name', render: (r) => <strong>{r.fullName}</strong> },
    { key: 'email', header: 'Email', render: (r) => r.email },
    { key: 'cities', header: 'Assigned Cities', render: (r) => (r.assignedCities.length ? r.assignedCities.join(', ') : 'All') },
    { key: 'mode', header: 'Access', render: (r) => (r.isReadOnly ? 'Read-Only' : 'Full MDA') },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusBadge tone={r.isActive ? 'success' : 'neutral'}>{r.isActive ? 'Active' : 'Inactive'}</StatusBadge>,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="wk-action-row">
          <Button size="sm" variant="secondary" onClick={() => void handleOpenDetail(r)}>Activity</Button>
          <Button size="sm" variant="secondary" onClick={() => void resetMdaPassword(r.id).then(() => pushToast({ tone: 'success', title: 'Password reset email queued' }))}>
            Reset Password
          </Button>
          <Button size="sm" variant={r.isActive ? 'danger' : 'primary'} onClick={() => void handleToggleActive(r)}>
            {r.isActive ? 'Deactivate' : 'Activate'}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <AppShell
      title="Master Data Admins"
      subtitle="Provision and govern Master Data Admin accounts and city assignments."
      breadcrumbs={[{ label: 'Super Admin', href: '/admin' }, { label: 'MDAs' }]}
      headerActions={<Button onClick={() => setCreateOpen(true)}>Create MDA</Button>}
    >
      <Card>
        <CardHeader title="MDA Accounts" />
        <CardBody>
          <div className="wk-section-spacer">
            <Input
              placeholder="Search MDAs by name or email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {loading ? (
            <LoadingState />
          ) : error ? (
            <ErrorState description={error} onAction={() => void load()} />
          ) : items.length === 0 ? (
            <EmptyState title="No Master Data Admins yet" description="Create an MDA account to manage dark stores, categories, and sellers." />
          ) : (
            <DataTable columns={columns} rows={items} getRowKey={(r) => r.id} />
          )}
        </CardBody>
      </Card>

      <Drawer open={createOpen} onClose={() => setCreateOpen(false)} title="Create Master Data Admin">
        <div className="wk-stack-lg">
          <FormField id="mda-name" label="Full Name" required>
            <Input id="mda-name" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Priya Sharma" />
          </FormField>
          <FormField id="mda-email" label="Email" required>
            <Input id="mda-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="mda@wkqc.local" />
          </FormField>
          <FormField id="mda-cities" label="Assigned Cities (comma-separated)">
            <Input id="mda-cities" value={citiesRaw} onChange={(e) => setCitiesRaw(e.target.value)} placeholder="BLR, MUM" />
          </FormField>
          <Checkbox label="Read-Only MDA Access" checked={isReadOnly} onChange={(e) => setIsReadOnly(e.target.checked)} />
          <Button disabled={submitting || !email.trim() || !fullName.trim()} onClick={() => void handleCreate()}>
            {submitting ? 'Creating...' : 'Create & Send Invite'}
          </Button>
        </div>
      </Drawer>

      <Drawer open={Boolean(selectedMda)} onClose={() => setSelectedMda(null)} title={selectedMda ? `Activity — ${selectedMda.fullName}` : 'Activity'}>
        {activity.length === 0 ? (
          <EmptyState title="No activity recorded yet" description="Actions performed by this MDA will appear here." />
        ) : (
          <DataTable
            columns={[
              { key: 'action', header: 'Action', render: (r) => r.action },
              { key: 'entity', header: 'Entity', render: (r) => r.entityType },
              { key: 'time', header: 'Timestamp', render: (r) => new Date(r.createdAt).toLocaleString() },
            ]}
            rows={activity}
            getRowKey={(r) => r.id}
          />
        )}
      </Drawer>
    </AppShell>
  );
}

export function AdminSellersPage() {
  const { pushToast } = useToast();
  const [items, setItems] = useState<AdminSellerSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [detail, setDetail] = useState<AdminSellerDetail | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await listAdminSellers({
        search: search.trim() || undefined,
        status: statusFilter || undefined,
      });
      setItems(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load sellers.');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  async function openSeller(id: string) {
    try {
      setDetail(await fetchAdminSellerDetail(id));
      setReason('');
    } catch (err) {
      pushToast({ tone: 'danger', title: err instanceof Error ? err.message : 'Failed to load seller detail' });
    }
  }

  async function runAction(action: 'approve' | 'reject' | 'suspend' | 'reactivate' | 'reset_password') {
    if (!detail) return;
    try {
      setBusy(true);
      const updated = await executeSellerGovernanceAction(detail.id, { action, reason });
      setDetail(updated);
      setReason('');
      pushToast({ tone: 'success', title: `Seller ${action} action completed` });
      await load();
    } catch (err) {
      pushToast({ tone: 'danger', title: err instanceof Error ? err.message : 'Action failed' });
    } finally {
      setBusy(false);
    }
  }

  const reasonValid = reason.trim().length >= 10;

  return (
    <AppShell
      title="Seller Governance"
      subtitle="Read-only seller inspection with approval, suspension, and reactivation controls (BRL-0.01 – BRL-0.03)."
      breadcrumbs={[{ label: 'Super Admin', href: '/admin' }, { label: 'Sellers' }]}
    >
      <Card>
        <CardHeader title="Sellers Directory" />
        <CardBody>
          <div className="wk-filter-row">
            <Input placeholder="Search by code or name..." value={search} onChange={(e) => setSearch(e.target.value)} />
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              options={[
                { value: '', label: 'All Statuses' },
                { value: 'onboarding', label: 'Onboarding' },
                { value: 'active', label: 'Active' },
                { value: 'suspended', label: 'Suspended' },
                { value: 'rejected', label: 'Rejected' },
              ]}
            />
          </div>
          {loading ? (
            <LoadingState />
          ) : error ? (
            <ErrorState description={error} onAction={() => void load()} />
          ) : items.length === 0 ? (
            <EmptyState title="No sellers found" description="No seller records match your current search or filter." />
          ) : (
            <DataTable
              columns={[
                { key: 'code', header: 'Code', render: (r) => <strong>{r.code}</strong> },
                { key: 'name', header: 'Seller Name', render: (r) => r.displayName },
                { key: 'status', header: 'Status', render: (r) => <StatusBadge tone={statusTone(r.status)}>{r.status}</StatusBadge> },
                { key: 'products', header: 'Products', render: (r) => r.productCount },
                { key: 'stores', header: 'Stores', render: (r) => r.storeCount },
                {
                  key: 'inspect',
                  header: 'Inspect',
                  render: (r) => <Button size="sm" variant="secondary" onClick={() => void openSeller(r.id)}>View</Button>,
                },
              ]}
              rows={items}
              getRowKey={(r) => r.id}
            />
          )}
        </CardBody>
      </Card>

      <Drawer open={Boolean(detail)} onClose={() => setDetail(null)} title={detail ? `${detail.displayName} (${detail.code})` : 'Seller Detail'}>
        {detail ? (
          <div className="wk-stack-lg">
            <Alert tone="info" title="Read-Only Governance Mode">
              Super Admin can review seller records and execute governance actions, but cannot edit seller profile, products, or pricing.
            </Alert>
            <div>
              <p><strong>Legal Name:</strong> {detail.legalName}</p>
              <p><strong>Billing Email:</strong> {detail.billingEmail}</p>
              <p><strong>Status:</strong> <StatusBadge tone={statusTone(detail.status)}>{detail.status}</StatusBadge></p>
              <p><strong>Products:</strong> {detail.products.length} · <strong>Contracts:</strong> {detail.contracts.length}</p>
            </div>
            <FormField id="seller-gov-reason" label="Governance Reason (min 10 characters)" required>
              <Textarea
                id="seller-gov-reason"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Provide reason for audit log..."
              />
            </FormField>
            <div className="wk-action-row">
              <Button disabled={!reasonValid || busy} onClick={() => void runAction('approve')}>Approve</Button>
              <Button disabled={!reasonValid || busy} variant="danger" onClick={() => void runAction('suspend')}>Suspend</Button>
              <Button disabled={!reasonValid || busy} variant="secondary" onClick={() => void runAction('reactivate')}>Reactivate</Button>
              <Button disabled={!reasonValid || busy} variant="danger" onClick={() => void runAction('reject')}>Reject</Button>
              <Button disabled={!reasonValid || busy} variant="secondary" onClick={() => void runAction('reset_password')}>Reset Password</Button>
            </div>
          </div>
        ) : null}
      </Drawer>
    </AppShell>
  );
}

export function AdminBuyersPage() {
  const { pushToast } = useToast();
  const [items, setItems] = useState<AdminBuyerSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [detail, setDetail] = useState<AdminBuyerDetail | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await listAdminBuyers({ search: search.trim() || undefined });
      setItems(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load buyers.');
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    void load();
  }, [load]);

  async function runAction(action: 'block' | 'unblock') {
    if (!detail) return;
    try {
      setBusy(true);
      const updated = await executeBuyerGovernanceAction(detail.id, { action, reason });
      setDetail(updated);
      setReason('');
      pushToast({ tone: 'success', title: `Buyer ${action}ed` });
      await load();
    } catch (err) {
      pushToast({ tone: 'danger', title: err instanceof Error ? err.message : 'Failed' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell
      title="Buyer Governance"
      subtitle="Read-only buyer lookup and account block / unblock controls."
      breadcrumbs={[{ label: 'Super Admin', href: '/admin' }, { label: 'Buyers' }]}
    >
      <Card>
        <CardHeader title="Buyers" />
        <CardBody>
          <div className="wk-section-spacer">
            <Input placeholder="Search buyers..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {loading ? (
            <LoadingState />
          ) : error ? (
            <ErrorState description={error} onAction={() => void load()} />
          ) : items.length === 0 ? (
            <EmptyState title="No buyers registered yet" description="Registered mobile buyers will appear here." />
          ) : (
            <DataTable
              columns={[
                { key: 'phone', header: 'Phone', render: (r) => r.phoneMasked },
                { key: 'name', header: 'Name', render: (r) => r.name ?? '—' },
                { key: 'status', header: 'Status', render: (r) => <StatusBadge tone={statusTone(r.status)}>{r.status}</StatusBadge> },
                {
                  key: 'view',
                  header: 'Inspect',
                  render: (r) => <Button size="sm" variant="secondary" onClick={() => void fetchAdminBuyerDetail(r.id).then((d) => { setDetail(d); setReason(''); })}>View</Button>,
                },
              ]}
              rows={items}
              getRowKey={(r) => r.id}
            />
          )}
        </CardBody>
      </Card>

      <Drawer open={Boolean(detail)} onClose={() => setDetail(null)} title="Buyer Detail">
        {detail ? (
          <div className="wk-stack-lg">
            <p><strong>Phone:</strong> {detail.phoneMasked}</p>
            <p><strong>Status:</strong> <StatusBadge tone={statusTone(detail.status)}>{detail.status}</StatusBadge></p>
            <FormField id="buyer-gov-reason" label="Governance Reason (min 10 characters)" required>
              <Textarea id="buyer-gov-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
            </FormField>
            <div className="wk-action-row">
              <Button variant="danger" disabled={reason.trim().length < 10 || busy} onClick={() => void runAction('block')}>Block Buyer</Button>
              <Button variant="secondary" disabled={reason.trim().length < 10 || busy} onClick={() => void runAction('unblock')}>Unblock Buyer</Button>
            </div>
          </div>
        ) : null}
      </Drawer>
    </AppShell>
  );
}

export function AdminStoresPage() {
  const { pushToast } = useToast();
  const [items, setItems] = useState<AdminStoreOversight[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [targetStore, setTargetStore] = useState<AdminStoreOversight | null>(null);
  const [reason, setReason] = useState('');

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await listAdminStores();
      setItems(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load stores.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handlePauseToggle() {
    if (!targetStore) return;
    try {
      await pauseAdminStore(targetStore.id, { paused: !targetStore.isPaused, reason });
      pushToast({ tone: 'success', title: targetStore.isPaused ? 'Store resumed' : 'Store paused' });
      setTargetStore(null);
      setReason('');
      await load();
    } catch (err) {
      pushToast({ tone: 'danger', title: err instanceof Error ? err.message : 'Action failed' });
    }
  }

  return (
    <AppShell
      title="Store Oversight"
      subtitle="Read-only store utilization, SLA status, and emergency pause controls."
      breadcrumbs={[{ label: 'Super Admin', href: '/admin' }, { label: 'Stores' }]}
    >
      <Card>
        <CardHeader title="Stores" />
        <CardBody>
          {loading ? (
            <LoadingState />
          ) : error ? (
            <ErrorState description={error} onAction={() => void load()} />
          ) : items.length === 0 ? (
            <EmptyState title="No stores configured" description="Dark stores created in Master Data Admin will appear here." />
          ) : (
            <DataTable
              columns={[
                { key: 'code', header: 'Code', render: (r) => <strong>{r.code}</strong> },
                { key: 'name', header: 'Store Name', render: (r) => r.name },
                { key: 'city', header: 'City', render: (r) => `${r.city}, ${r.state}` },
                { key: 'util', header: 'Utilization', render: (r) => `${r.utilizationPct}%` },
                { key: 'sla', header: 'SLA', render: (r) => `${r.slaCompliancePct}%` },
                {
                  key: 'state',
                  header: 'State',
                  render: (r) => <StatusBadge tone={r.isPaused ? 'warning' : statusTone(r.status)}>{r.isPaused ? 'Paused' : r.status}</StatusBadge>,
                },
                {
                  key: 'action',
                  header: 'Oversight',
                  render: (r) => (
                    <Button size="sm" variant={r.isPaused ? 'secondary' : 'danger'} onClick={() => { setTargetStore(r); setReason(''); }}>
                      {r.isPaused ? 'Resume' : 'Emergency Pause'}
                    </Button>
                  ),
                },
              ]}
              rows={items}
              getRowKey={(r) => r.id}
            />
          )}
        </CardBody>
      </Card>

      <Drawer open={Boolean(targetStore)} onClose={() => setTargetStore(null)} title={targetStore ? `${targetStore.isPaused ? 'Resume' : 'Pause'} ${targetStore.code}` : 'Store Oversight'}>
        <div className="wk-stack-lg">
          <FormField id="store-pause-reason" label="Reason (min 10 characters)" required>
            <Textarea id="store-pause-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
          </FormField>
          <Button disabled={reason.trim().length < 10} variant={targetStore?.isPaused ? 'primary' : 'danger'} onClick={() => void handlePauseToggle()}>
            Confirm {targetStore?.isPaused ? 'Resume' : 'Pause'}
          </Button>
        </div>
      </Drawer>
    </AppShell>
  );
}

export function AdminSettingsPage() {
  const { pushToast } = useToast();
  const [items, setItems] = useState<PlatformSettingEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState('');
  const [jsonText, setJsonText] = useState('');
  const [reason, setReason] = useState('');

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetchPlatformSettings();
      setItems(res.items);
      if (res.items[0] && !selectedKey) {
        setSelectedKey(res.items[0].settingKey);
        setJsonText(JSON.stringify(res.items[0].value, null, 2));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load settings.');
    } finally {
      setLoading(false);
    }
  }, [selectedKey]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSave() {
    try {
      const parsed = JSON.parse(jsonText) as Record<string, unknown>;
      await updatePlatformSettings({ reason, settings: { [selectedKey]: parsed } });
      pushToast({ tone: 'success', title: `Updated ${selectedKey}` });
      setReason('');
      await load();
    } catch (err) {
      pushToast({ tone: 'danger', title: err instanceof Error ? err.message : 'Failed to save setting' });
    }
  }

  return (
    <AppShell
      title="Platform Settings"
      subtitle="Versioned and audited configuration for delivery fees, MOV, COD limits, payout cycles, and SLAs."
      breadcrumbs={[{ label: 'Super Admin', href: '/admin' }, { label: 'Settings' }]}
    >
      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState description={error} onAction={() => void load()} />
      ) : (
        <div className="wk-stack-lg">
          <Card>
            <CardHeader title="Current Versioned Settings" />
            <CardBody>
              <DataTable
                columns={[
                  { key: 'key', header: 'Setting Key', render: (r) => <strong>{r.settingKey}</strong> },
                  { key: 'ver', header: 'Version', render: (r) => `v${r.version}` },
                  { key: 'val', header: 'Value', render: (r) => <code>{JSON.stringify(r.value)}</code> },
                  {
                    key: 'edit',
                    header: 'Edit',
                    render: (r) => (
                      <Button size="sm" variant="secondary" onClick={() => { setSelectedKey(r.settingKey); setJsonText(JSON.stringify(r.value, null, 2)); }}>
                        Select
                      </Button>
                    ),
                  },
                ]}
                rows={items}
                getRowKey={(r) => r.settingKey}
              />
            </CardBody>
          </Card>

          <Card>
            <CardHeader title={`Update Setting: ${selectedKey || 'Select a key'}`} />
            <CardBody>
              <div className="wk-stack-lg">
                <FormField id="setting-json" label="JSON Payload" required>
                  <Textarea id="setting-json" rows={4} value={jsonText} onChange={(e) => setJsonText(e.target.value)} />
                </FormField>
                <FormField id="setting-reason" label="Change Reason (min 10 characters)" required>
                  <Input id="setting-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Explain why this setting is changing..." />
                </FormField>
                <Button disabled={!selectedKey || reason.trim().length < 10} onClick={() => void handleSave()}>
                  Save New Version
                </Button>
              </div>
            </CardBody>
          </Card>
        </div>
      )}
    </AppShell>
  );
}

export function AdminReportsPage() {
  const [report, setReport] = useState<AdminReportType>('store_performance');
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAdminReport(report);
      setRows(res.rows);
    } finally {
      setLoading(false);
    }
  }, [report]);

  useEffect(() => {
    void load();
  }, [load]);

  const keys = rows[0] ? Object.keys(rows[0]) : [];
  const keyedRows = rows.map((r, idx) => ({ ...r, __rowKey: `${report}-${idx}` }));

  return (
    <AppShell
      title="Platform Reports"
      subtitle="GMV, orders, commission, payouts, and store performance with CSV export."
      breadcrumbs={[{ label: 'Super Admin', href: '/admin' }, { label: 'Reports' }]}
      headerActions={
        <a href={`/api/v1/admin/reports/${encodeURIComponent(report)}?format=csv`}>
          <Button variant="secondary">Export CSV</Button>
        </a>
      }
    >
      <Card>
        <CardHeader title="Report Explorer" />
        <CardBody>
          <div className="wk-section-spacer">
            <Select
              value={report}
              onChange={(e) => setReport(e.target.value as AdminReportType)}
              options={[
                { value: 'store_performance', label: 'Store Performance' },
                { value: 'orders', label: 'Orders Summary' },
                { value: 'gmv', label: 'GMV by Seller' },
                { value: 'commission', label: 'Commission Earned' },
                { value: 'payouts', label: 'Seller Payouts' },
              ]}
            />
          </div>
          {loading ? (
            <LoadingState />
          ) : keyedRows.length === 0 ? (
            <EmptyState title="No rows for this report" description="No matching data is available for the selected report." />
          ) : (
            <DataTable<Record<string, unknown>>
              columns={keys.map((k) => ({ key: k, header: k, render: (r) => String(r[k] ?? '') }))}
              rows={keyedRows}
              getRowKey={(r) => String(r.__rowKey)}
            />
          )}
        </CardBody>
      </Card>
    </AppShell>
  );
}

export function AdminAuditLogsPage() {
  const [items, setItems] = useState<AdminAuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listAdminAuditLogs({ search: search.trim() || undefined, pageSize: 50 });
      setItems(res.items);
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <AppShell
      title="Audit Log Viewer"
      subtitle="Immutable operational and governance audit trail."
      breadcrumbs={[{ label: 'Super Admin', href: '/admin' }, { label: 'Audit Logs' }]}
    >
      <Card>
        <CardHeader title="Audit Trail" />
        <CardBody>
          <div className="wk-section-spacer">
            <Input placeholder="Search by action, entity type, or reason..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {loading ? (
            <LoadingState />
          ) : items.length === 0 ? (
            <EmptyState title="No audit log entries match your filter" description="Try clearing the search query to see recent audit logs." />
          ) : (
            <DataTable
              columns={[
                { key: 'source', header: 'Source', render: (r) => r.source },
                { key: 'action', header: 'Action', render: (r) => <strong>{r.action}</strong> },
                { key: 'entity', header: 'Entity', render: (r) => `${r.entityType}:${r.entityId.slice(0, 8)}` },
                { key: 'actor', header: 'Actor Role', render: (r) => r.actorRole },
                { key: 'reason', header: 'Reason', render: (r) => r.reason ?? '—' },
                { key: 'at', header: 'Time', render: (r) => new Date(r.createdAt).toLocaleString() },
              ]}
              rows={items}
              getRowKey={(r) => r.id}
            />
          )}
        </CardBody>
      </Card>
    </AppShell>
  );
}

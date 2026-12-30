import { useCallback, useEffect, useState } from 'react';
import type { AdminSellerDetail, AdminSellerSummary } from '@ops/contracts';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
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
} from '@ops/ui';
import { AppShell } from '../../layouts/AppShell.js';
import {
  executeSellerGovernanceAction,
  fetchAdminSellerDetail,
  listAdminSellers,
} from '../../services/adminClient.js';
import { statusTone } from './status.js';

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
      pushToast({
        tone: 'danger',
        title: err instanceof Error ? err.message : 'Failed to load seller detail',
      });
    }
  }

  async function runAction(
    action: 'approve' | 'reject' | 'suspend' | 'reactivate' | 'reset_password',
  ) {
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
            <Input
              placeholder="Search by code or name..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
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
            <EmptyState
              title="No sellers found"
              description="No seller records match your current search or filter."
            />
          ) : (
            <DataTable
              columns={[
                { key: 'code', header: 'Code', render: (r) => <strong>{r.code}</strong> },
                { key: 'name', header: 'Seller Name', render: (r) => r.displayName },
                {
                  key: 'status',
                  header: 'Status',
                  render: (r) => <StatusBadge tone={statusTone(r.status)}>{r.status}</StatusBadge>,
                },
                { key: 'products', header: 'Products', render: (r) => r.productCount },
                { key: 'stores', header: 'Stores', render: (r) => r.storeCount },
                {
                  key: 'inspect',
                  header: 'Inspect',
                  render: (r) => (
                    <Button size="sm" variant="secondary" onClick={() => void openSeller(r.id)}>
                      View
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

      <Drawer
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={detail ? `${detail.displayName} (${detail.code})` : 'Seller Detail'}
      >
        {detail ? (
          <div className="wk-stack-lg">
            <Alert tone="info" title="Read-Only Governance Mode">
              Super Admin can review seller records and execute governance actions, but cannot edit
              seller profile, products, or pricing.
            </Alert>
            <div>
              <p>
                <strong>Legal Name:</strong> {detail.legalName}
              </p>
              <p>
                <strong>Billing Email:</strong> {detail.billingEmail}
              </p>
              <p>
                <strong>Status:</strong>{' '}
                <StatusBadge tone={statusTone(detail.status)}>{detail.status}</StatusBadge>
              </p>
              <p>
                <strong>Products:</strong> {detail.products.length} · <strong>Contracts:</strong>{' '}
                {detail.contracts.length}
              </p>
            </div>
            <FormField
              id="seller-gov-reason"
              label="Governance Reason (min 10 characters)"
              required
            >
              <Textarea
                id="seller-gov-reason"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Provide reason for audit log..."
              />
            </FormField>
            <div className="wk-action-row">
              <Button disabled={!reasonValid || busy} onClick={() => void runAction('approve')}>
                Approve
              </Button>
              <Button
                disabled={!reasonValid || busy}
                variant="danger"
                onClick={() => void runAction('suspend')}
              >
                Suspend
              </Button>
              <Button
                disabled={!reasonValid || busy}
                variant="secondary"
                onClick={() => void runAction('reactivate')}
              >
                Reactivate
              </Button>
              <Button
                disabled={!reasonValid || busy}
                variant="danger"
                onClick={() => void runAction('reject')}
              >
                Reject
              </Button>
              <Button
                disabled={!reasonValid || busy}
                variant="secondary"
                onClick={() => void runAction('reset_password')}
              >
                Reset Password
              </Button>
            </div>
          </div>
        ) : null}
      </Drawer>
    </AppShell>
  );
}

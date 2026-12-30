import { useCallback, useEffect, useState } from 'react';
import type { AdminBuyerDetail, AdminBuyerSummary } from '@ops/contracts';
import {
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
  StatusBadge,
  Textarea,
  useToast,
} from '@ops/ui';
import { AppShell } from '../../layouts/AppShell.js';
import {
  executeBuyerGovernanceAction,
  fetchAdminBuyerDetail,
  listAdminBuyers,
} from '../../services/adminClient.js';
import { statusTone } from './status.js';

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
            <Input
              placeholder="Search buyers..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {loading ? (
            <LoadingState />
          ) : error ? (
            <ErrorState description={error} onAction={() => void load()} />
          ) : items.length === 0 ? (
            <EmptyState
              title="No buyers registered yet"
              description="Registered mobile buyers will appear here."
            />
          ) : (
            <DataTable
              columns={[
                { key: 'phone', header: 'Phone', render: (r) => r.phoneMasked },
                { key: 'name', header: 'Name', render: (r) => r.name ?? '—' },
                {
                  key: 'status',
                  header: 'Status',
                  render: (r) => <StatusBadge tone={statusTone(r.status)}>{r.status}</StatusBadge>,
                },
                {
                  key: 'view',
                  header: 'Inspect',
                  render: (r) => (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        void fetchAdminBuyerDetail(r.id).then((d) => {
                          setDetail(d);
                          setReason('');
                        })
                      }
                    >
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

      <Drawer open={Boolean(detail)} onClose={() => setDetail(null)} title="Buyer Detail">
        {detail ? (
          <div className="wk-stack-lg">
            <p>
              <strong>Phone:</strong> {detail.phoneMasked}
            </p>
            <p>
              <strong>Status:</strong>{' '}
              <StatusBadge tone={statusTone(detail.status)}>{detail.status}</StatusBadge>
            </p>
            <FormField id="buyer-gov-reason" label="Governance Reason (min 10 characters)" required>
              <Textarea
                id="buyer-gov-reason"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </FormField>
            <div className="wk-action-row">
              <Button
                variant="danger"
                disabled={reason.trim().length < 10 || busy}
                onClick={() => void runAction('block')}
              >
                Block Buyer
              </Button>
              <Button
                variant="secondary"
                disabled={reason.trim().length < 10 || busy}
                onClick={() => void runAction('unblock')}
              >
                Unblock Buyer
              </Button>
            </div>
          </div>
        ) : null}
      </Drawer>
    </AppShell>
  );
}

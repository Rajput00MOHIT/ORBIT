import { useCallback, useEffect, useState } from 'react';
import type { AdminStoreOversight } from '@ops/contracts';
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
  LoadingState,
  StatusBadge,
  Textarea,
  useToast,
} from '@ops/ui';
import { AppShell } from '../../layouts/AppShell.js';
import { listAdminStores, pauseAdminStore } from '../../services/adminClient.js';
import { statusTone } from './status.js';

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
      pushToast({
        tone: 'success',
        title: targetStore.isPaused ? 'Store resumed' : 'Store paused',
      });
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
            <EmptyState
              title="No stores configured"
              description="Dark stores created in Master Data Admin will appear here."
            />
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
                  render: (r) => (
                    <StatusBadge tone={r.isPaused ? 'warning' : statusTone(r.status)}>
                      {r.isPaused ? 'Paused' : r.status}
                    </StatusBadge>
                  ),
                },
                {
                  key: 'action',
                  header: 'Oversight',
                  render: (r) => (
                    <Button
                      size="sm"
                      variant={r.isPaused ? 'secondary' : 'danger'}
                      onClick={() => {
                        setTargetStore(r);
                        setReason('');
                      }}
                    >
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

      <Drawer
        open={Boolean(targetStore)}
        onClose={() => setTargetStore(null)}
        title={
          targetStore
            ? `${targetStore.isPaused ? 'Resume' : 'Pause'} ${targetStore.code}`
            : 'Store Oversight'
        }
      >
        <div className="wk-stack-lg">
          <FormField id="store-pause-reason" label="Reason (min 10 characters)" required>
            <Textarea
              id="store-pause-reason"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </FormField>
          <Button
            disabled={reason.trim().length < 10}
            variant={targetStore?.isPaused ? 'primary' : 'danger'}
            onClick={() => void handlePauseToggle()}
          >
            Confirm {targetStore?.isPaused ? 'Resume' : 'Pause'}
          </Button>
        </div>
      </Drawer>
    </AppShell>
  );
}

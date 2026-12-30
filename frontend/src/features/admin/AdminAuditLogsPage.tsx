import { useCallback, useEffect, useState } from 'react';
import type { AdminAuditLogEntry } from '@ops/contracts';
import { Card, CardBody, CardHeader, DataTable, EmptyState, Input, LoadingState } from '@ops/ui';
import { AppShell } from '../../layouts/AppShell.js';
import { listAdminAuditLogs } from '../../services/adminClient.js';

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
            <Input
              placeholder="Search by action, entity type, or reason..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {loading ? (
            <LoadingState />
          ) : items.length === 0 ? (
            <EmptyState
              title="No audit log entries match your filter"
              description="Try clearing the search query to see recent audit logs."
            />
          ) : (
            <DataTable
              columns={[
                { key: 'source', header: 'Source', render: (r) => r.source },
                { key: 'action', header: 'Action', render: (r) => <strong>{r.action}</strong> },
                {
                  key: 'entity',
                  header: 'Entity',
                  render: (r) => `${r.entityType}:${r.entityId.slice(0, 8)}`,
                },
                { key: 'actor', header: 'Actor Role', render: (r) => r.actorRole },
                { key: 'reason', header: 'Reason', render: (r) => r.reason ?? '—' },
                {
                  key: 'at',
                  header: 'Time',
                  render: (r) => new Date(r.createdAt).toLocaleString(),
                },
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

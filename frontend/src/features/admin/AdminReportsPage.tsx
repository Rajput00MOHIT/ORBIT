import { useCallback, useEffect, useState } from 'react';
import type { AdminReportType } from '@ops/contracts';
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  DataTable,
  EmptyState,
  LoadingState,
  Select,
} from '@ops/ui';
import { AppShell } from '../../layouts/AppShell.js';
import { fetchAdminReport } from '../../services/adminClient.js';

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
            <EmptyState
              title="No rows for this report"
              description="No matching data is available for the selected report."
            />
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

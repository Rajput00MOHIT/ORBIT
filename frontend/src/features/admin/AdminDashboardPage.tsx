import { useCallback, useEffect, useState } from 'react';
import type { AdminDashboard } from '@ops/contracts';
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  ErrorState,
  LoadingState,
  StatusBadge,
} from '@ops/ui';
import { AppShell } from '../../layouts/AppShell.js';
import { fetchAdminDashboard } from '../../services/adminClient.js';

export function AdminDashboardPage() {
  const [data, setData] = useState<AdminDashboard | null>(null);
  const [dataTiers, setDataTiers] = useState<
    Array<{ tier: number; name: string; role: string; mode: string; provider: string }>
  >([]);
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
                <div className="wk-kpi-value">
                  {activeStores} / {totalStores}
                </div>
                <div className="wk-kpi-sub">Active / Total</div>
              </CardBody>
            </Card>
            <Card>
              <CardBody>
                <div className="wk-kpi-head">Sellers</div>
                <div className="wk-kpi-value">
                  {activeSellers} / {totalSellers}
                </div>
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
                <div className="wk-kpi-value wk-kpi-value--success">
                  ₹{data.commissionEarnedInr.toFixed(2)}
                </div>
                <div className="wk-kpi-sub">SLA Compliance: {data.slaCompliancePct}%</div>
              </CardBody>
            </Card>
          </div>

          <Card>
            <CardHeader
              title="Platform Alerts"
              description="Paused stores, SLA breaches, and governance notifications"
            />
            <CardBody>
              {data.alerts.length === 0 ? (
                <EmptyState
                  title="No active alerts"
                  description="All stores and governance checks are operating normally."
                />
              ) : (
                <div className="wk-stack-lg">
                  {data.alerts.map((a) => (
                    <Alert
                      key={a.id}
                      tone={a.severity === 'critical' ? 'danger' : 'warning'}
                      title={a.title}
                    >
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
                      <div className="wk-kpi-head">
                        Tier {t.tier} · {t.name}
                      </div>
                      <div className="wk-kpi-sub" style={{ marginTop: 4 }}>
                        <StatusBadge tone={t.mode === 'dedicated' ? 'success' : 'neutral'}>
                          {t.mode}
                        </StatusBadge>
                      </div>
                      <div className="wk-kpi-sub" style={{ marginTop: 4 }}>
                        {t.provider}
                      </div>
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

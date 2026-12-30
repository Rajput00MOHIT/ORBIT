/// <reference types="vite/client" />
import { OrderSimulator } from './OrderSimulator.js';
import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  DataTable,
  Drawer,
  EmptyState,
  FormField,
  Input,
  LoadingState,
  Select,
  StatusBadge,
  useToast,
} from '@ops/ui';
import { AppShell } from '../../layouts/AppShell.js';
import { useAuth } from '../../app/AuthContext.js';
import {
  acceptStoreOrder,
  assignStoreRider,
  cancelStoreOrder,
  deliverStoreOrder,
  getStoreLiveAnalytics,
  getStoreOrderBoard,
  type StoreLiveAnalytics,
  listStoreRiders,
  packStoreOrder,
  pickupScanBag,
  scanPickStoreLine,
  toggleDarkStorePause,
  type StoreOrderCard,
  type StoreRiderItem,
} from '../../services/storeClient.js';
import { slaTone, orderTone } from './status.js';

export function StoreOrderBoardPage() {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const activeStoreId = user?.warehouseIds?.[0];
  const [orders, setOrders] = useState<StoreOrderCard[]>([]);
  const [riders, setRiders] = useState<StoreRiderItem[]>([]);
  const [analytics, setAnalytics] = useState<StoreLiveAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [paused, setPaused] = useState(false);

  // Active Order Drawer (Pick / Pack / Assign / Pickup QR / Deliver)
  const [selectedOrder, setSelectedOrder] = useState<StoreOrderCard | null>(null);
  const [bagCount, setBagCount] = useState('1');
  const [selectedRiderId, setSelectedRiderId] = useState('');

  // Quick Order Simulator for testing live flow in dev
  const [simOpen, setSimOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const [ord, rds, liveStats] = await Promise.all([
        getStoreOrderBoard(activeStoreId),
        listStoreRiders(activeStoreId),
        getStoreLiveAnalytics(activeStoreId).catch(() => null),
      ]);
      setOrders(ord);
      setRiders(rds);
      // Optional analytics must never prevent dispatch or leave stale KPIs visible.
      setAnalytics(
        liveStats?.orders && liveStats.inventory && liveStats.riders && liveStats.inbound
          ? liveStats
          : null,
      );
      if (liveStats?.store) setPaused(liveStats.store.isPaused);
      setSelectedRiderId((prev) => (rds.some((r) => r.id === prev) ? prev : (rds[0]?.id ?? '')));
      setSelectedOrder((prev) => (prev ? (ord.find((o) => o.id === prev.id) ?? null) : null));
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Failed to load store order board',
        ...(err instanceof Error ? { description: err.message } : {}),
      });
    } finally {
      setLoading(false);
    }
  }, [activeStoreId, pushToast]);

  useEffect(() => {
    void load();
  }, [load]);

  // Live SSE Subscription (FR-3.40)
  useEffect(() => {
    const qs = activeStoreId ? `?storeId=${activeStoreId}` : '';
    const es = new EventSource(`/api/v1/store/orders/stream${qs}`, { withCredentials: true });
    es.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data) as { type?: string };
        if (msg.type && msg.type !== 'connected') {
          void load();
        }
      } catch {
        // ignore keepalive
      }
    };
    return () => es.close();
  }, [activeStoreId, load]);

  return (
    <AppShell
      title="Dark Store Live Order Board"
      breadcrumbs={[{ label: 'Dark Store Ops' }, { label: 'Live Order Board' }]}
      headerActions={
        <div className="wk-action-row">
          {import.meta.env.DEV && activeStoreId && (
            <Button variant="secondary" onClick={() => setSimOpen(true)}>
              + Simulate Buyer Order
            </Button>
          )}
          {activeStoreId ? (
            <Button
              variant={paused ? 'primary' : 'danger'}
              onClick={async () => {
                await toggleDarkStorePause(
                  activeStoreId,
                  !paused,
                  paused ? undefined : 'Overload pause',
                );
                setPaused(!paused);
                pushToast({
                  tone: paused ? 'success' : 'warning',
                  title: paused ? 'Store resumed' : 'Store paused for new orders',
                });
              }}
            >
              {paused ? 'Resume Store' : 'Pause Store'}
            </Button>
          ) : null}
        </div>
      }
    >
      {loading && orders.length === 0 ? (
        <LoadingState message="Connecting to Dark Store Order Stream..." />
      ) : (
        <div className="wk-stack-lg">
          {analytics ? (
            <div className="wk-kpi-grid">
              <Card>
                <CardBody>
                  <div className="wk-kpi-head">
                    <span>SLA Breached</span>
                  </div>
                  <div className="wk-kpi-value">{analytics.orders.slaBreached}</div>
                  <div className="wk-muted">
                    Unassigned ready: {analytics.orders.unassignedReady}
                  </div>
                </CardBody>
              </Card>
              <Card>
                <CardBody>
                  <div className="wk-kpi-head">
                    <span>Avg Pick-Pack / ODT</span>
                  </div>
                  <div className="wk-kpi-value">
                    {analytics.orders.avgPickPackMinutes ?? '—'}m /{' '}
                    {analytics.orders.avgOdtMinutes ?? '—'}m
                  </div>
                  <div className="wk-muted">Target SLA: {analytics.store?.slaMinutes ?? 12}m</div>
                </CardBody>
              </Card>
              <Card>
                <CardBody>
                  <div className="wk-kpi-head">
                    <span>Stock Risk</span>
                  </div>
                  <div className="wk-kpi-value">{analytics.inventory.lowStock} Low</div>
                  <div className="wk-muted">
                    OOS: {analytics.inventory.outOfStock} / {analytics.inventory.totalSkus} SKUs
                  </div>
                </CardBody>
              </Card>
              <Card>
                <CardBody>
                  <div className="wk-kpi-head">
                    <span>Riders Ready</span>
                  </div>
                  <div className="wk-kpi-value">
                    {analytics.riders.available} / {analytics.riders.total}
                  </div>
                  <div className="wk-muted">On delivery: {analytics.riders.onDelivery}</div>
                </CardBody>
              </Card>
              <Card>
                <CardBody>
                  <div className="wk-kpi-head">
                    <span>Inbound Queue</span>
                  </div>
                  <div className="wk-kpi-value">{analytics.inbound.pendingArrivals} ASN</div>
                  <div className="wk-muted">
                    Pending putaway: {analytics.inbound.pendingPutaway}
                  </div>
                </CardBody>
              </Card>
            </div>
          ) : null}

          <div className="wk-kpi-grid">
            {(['new', 'picking', 'packing', 'ready_for_dispatch', 'out_for_delivery'] as const).map(
              (col) => (
                <Card key={col}>
                  <CardBody>
                    <div className="wk-kpi-head">
                      <span>{col.replace(/_/g, ' ')}</span>
                    </div>
                    <div className="wk-kpi-value">
                      {orders.filter((o) => o.status === col).length}
                    </div>
                  </CardBody>
                </Card>
              ),
            )}
          </div>

          <Card>
            <CardHeader
              title="Orders Queue (FEFO & Pick-Sequence Ordered)"
              description="Real-time SLA countdown across New → Picking → Packing → Ready → Dispatch → Delivered."
            />
            <CardBody>
              {orders.length === 0 ? (
                <EmptyState
                  title="No orders on board"
                  description="Place a test buyer order above or wait for incoming storefront orders."
                />
              ) : (
                <DataTable
                  columns={[
                    {
                      key: 'num',
                      header: 'Order #',
                      render: (o) => <span className="wk-code-chip">{o.orderNumber}</span>,
                    },
                    {
                      key: 'buyer',
                      header: 'Buyer & Area',
                      render: (o) => `${o.buyerFirstName} (${o.deliveryArea})`,
                    },
                    {
                      key: 'zones',
                      header: 'Zones / Items',
                      render: (o) => `${o.itemCount} items • ${o.zones.join(', ').toUpperCase()}`,
                    },
                    {
                      key: 'sla',
                      header: 'SLA Elapsed',
                      render: (o) => (
                        <StatusBadge
                          tone={slaTone(o.slaSeverity)}
                        >{`${o.elapsedMinutes}m / ${o.slaTargetMinutes}m`}</StatusBadge>
                      ),
                    },
                    {
                      key: 'rider',
                      header: 'Rider / Bags',
                      render: (o) =>
                        `${o.riderName ?? 'Unassigned'} (${o.bagsScanned}/${o.bagCount})`,
                    },
                    {
                      key: 'status',
                      header: 'Status',
                      render: (o) => (
                        <StatusBadge tone={orderTone(o.status)}>{o.status}</StatusBadge>
                      ),
                    },
                    {
                      key: 'act',
                      header: 'Action',
                      render: (o) => (
                        <Button size="sm" variant="primary" onClick={() => setSelectedOrder(o)}>
                          Execute
                        </Button>
                      ),
                    },
                  ]}
                  rows={orders}
                  getRowKey={(o) => o.id}
                />
              )}
            </CardBody>
          </Card>
        </div>
      )}

      <Drawer
        open={Boolean(selectedOrder)}
        onClose={() => setSelectedOrder(null)}
        title={
          selectedOrder
            ? `${selectedOrder.orderNumber} — ${selectedOrder.status.toUpperCase()}`
            : 'Order'
        }
      >
        {selectedOrder ? (
          <div className="wk-stack-lg">
            <div>
              <p>
                <strong>Payment:</strong> {selectedOrder.paymentMode.toUpperCase()} • ₹
                {selectedOrder.totalInr}
              </p>
              <p>
                <strong>Delivery Area:</strong> {selectedOrder.deliveryArea}
              </p>
            </div>

            {selectedOrder.status === 'new' ? (
              <Button
                variant="primary"
                onClick={async () => {
                  await acceptStoreOrder(selectedOrder.id);
                  pushToast({ tone: 'success', title: 'Order accepted for FEFO picking' });
                  await load();
                }}
              >
                Accept Order & Start Picking
              </Button>
            ) : null}

            <Card>
              <CardHeader title="Pick List (Frozen & Chilled Ordered Last)" />
              <CardBody>
                <div className="wk-stack-lg">
                  {selectedOrder.lines.map((ln) => (
                    <div key={ln.id} className="wk-tree-row">
                      <div>
                        <strong>
                          {ln.skuCode} — {ln.productName}
                        </strong>{' '}
                        ({ln.storageCondition.toUpperCase()})
                        <div>
                          Bin: <span className="wk-code-chip">{ln.locationCode ?? 'STAGE'}</span> •
                          Batch: {ln.batchNumber ?? 'Any'} (Exp {ln.expiryDate ?? 'N/A'}) • Qty{' '}
                          {ln.qtyOrdered}
                        </div>
                      </div>
                      {ln.status === 'pending' && selectedOrder.status === 'picking' ? (
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={async () => {
                            try {
                              await scanPickStoreLine(selectedOrder.id, {
                                lineId: ln.id,
                                scannedLocationCode: ln.locationCode ?? 'STAGE',
                                ...(ln.batchNumber ? { scannedBatchNumber: ln.batchNumber } : {}),
                                qtyPicked: ln.qtyOrdered,
                              });
                              pushToast({ tone: 'success', title: `Picked ${ln.skuCode}` });
                              await load();
                            } catch (err) {
                              pushToast({
                                tone: 'danger',
                                title: 'Pick blocked',
                                ...(err instanceof Error ? { description: err.message } : {}),
                              });
                            }
                          }}
                        >
                          Scan Pick
                        </Button>
                      ) : (
                        <StatusBadge tone="success">{ln.status}</StatusBadge>
                      )}
                    </div>
                  ))}
                </div>
              </CardBody>
            </Card>

            {selectedOrder.status === 'packing' ? (
              <div className="wk-action-row">
                <Input
                  type="number"
                  value={bagCount}
                  onChange={(e) => setBagCount(e.target.value)}
                  placeholder="Bags"
                />
                <Button
                  variant="primary"
                  onClick={async () => {
                    await packStoreOrder(selectedOrder.id, Number(bagCount) || 1);
                    pushToast({
                      tone: 'success',
                      title: 'Order packed & moved to Ready for Dispatch',
                    });
                    await load();
                  }}
                >
                  Confirm Packed ({bagCount} bag)
                </Button>
              </div>
            ) : null}

            {selectedOrder.status === 'ready_for_dispatch' ? (
              <div className="wk-stack-lg">
                {!selectedOrder.assignedRiderId ? (
                  <div className="wk-action-row">
                    <Select
                      value={selectedRiderId}
                      onChange={(e) => setSelectedRiderId(e.target.value)}
                      options={riders.map((r) => ({
                        value: r.id,
                        label: `${r.fullName} (${r.shiftStatus} • ${r.activeOrdersCount}/3)`,
                      }))}
                    />
                    <Button
                      variant="primary"
                      onClick={async () => {
                        try {
                          const res = await assignStoreRider(
                            selectedOrder.id,
                            selectedRiderId ? { riderId: selectedRiderId } : { auto: true },
                          );
                          pushToast({ tone: 'success', title: `Assigned ${res.riderName}` });
                          await load();
                        } catch (err) {
                          pushToast({
                            tone: 'danger',
                            title: 'Assignment blocked',
                            ...(err instanceof Error ? { description: err.message } : {}),
                          });
                        }
                      }}
                    >
                      Assign Rider
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={async () => {
                        try {
                          const res = await assignStoreRider(selectedOrder.id, { auto: true });
                          pushToast({ tone: 'success', title: `Auto-assigned ${res.riderName}` });
                          await load();
                        } catch (err) {
                          pushToast({
                            tone: 'danger',
                            title: 'Auto-assign failed',
                            ...(err instanceof Error ? { description: err.message } : {}),
                          });
                        }
                      }}
                    >
                      Auto-Assign
                    </Button>
                  </div>
                ) : (
                  <Button
                    variant="primary"
                    onClick={async () => {
                      const nextBag = selectedOrder.bagsScanned + 1;
                      const res = await pickupScanBag(selectedOrder.id, nextBag);
                      pushToast({
                        tone: 'info',
                        title: res.message,
                        description: `Order status: ${res.status}`,
                      });
                      await load();
                    }}
                  >
                    Scan Bag {selectedOrder.bagsScanned + 1} of {selectedOrder.bagCount} QR for
                    Dispatch
                  </Button>
                )}
              </div>
            ) : null}

            {selectedOrder.status === 'out_for_delivery' ? (
              <Button
                variant="primary"
                onClick={async () => {
                  await deliverStoreOrder(
                    selectedOrder.id,
                    selectedOrder.paymentMode === 'cod' ? selectedOrder.totalInr : undefined,
                  );
                  pushToast({
                    tone: 'success',
                    title: 'Order marked Delivered & settlement posted',
                  });
                  await load();
                }}
              >
                Mark Delivered
              </Button>
            ) : null}

            {selectedOrder.status !== 'delivered' && selectedOrder.status !== 'cancelled' ? (
              <Button
                variant="danger"
                onClick={async () => {
                  await cancelStoreOrder(selectedOrder.id, 'Cancelled from board');
                  pushToast({ tone: 'warning', title: 'Order cancelled & stock released' });
                  await load();
                }}
              >
                Cancel Order (Release Stock)
              </Button>
            ) : null}
          </div>
        ) : null}
      </Drawer>

      {import.meta.env.DEV && simOpen && activeStoreId && (
        <OrderSimulator
          key={activeStoreId}
          activeStoreId={activeStoreId}
          onClose={() => setSimOpen(false)}
          onCreated={load}
        />
      )}
    </AppShell>
  );
}

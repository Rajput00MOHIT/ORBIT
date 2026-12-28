import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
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
  type ColumnDef,
} from '@ops/ui';
import { AppShell } from '../../layouts/AppShell.js';
import { useAuth } from '../../app/AuthContext.js';
import {
  acceptStoreOrder,
  arriveStoreAsn,
  assignStoreRider,
  cancelStoreOrder,
  confirmPutawayTask,
  confirmStoreReceipt,
  countStoreReceiptLine,
  createStoreReceivingSlot,
  createStoreRider,
  createStoreStaff,
  deliverStoreOrder,
  getPutawaySuggestions,
  getStoreFeeSettings,
  getStoreLiveAnalytics,
  getStoreOrderBoard,
  runAutoAsnReplenishment,
  runSmartBatchDispatch,
  type StoreLiveAnalytics,
  getStoreReceipt,
  listStoreArrivals,
  listStoreInventory,
  listStoreLocations,
  listStorePutawayTasks,
  listStoreRiders,
  listStoreStaff,
  packStoreOrder,
  pickupScanBag,
  placeTestDarkStoreOrder,
  reconcileStoreCod,
  scanPickStoreLine,
  toggleDarkStorePause,
  updateStoreFeeSettings,
  updateStoreRider,
  updateStoreStaff,
  type PutawaySuggestionItem,
  type PutawayTaskItem,
  type StoreArrivalItem,
  type StoreInventoryRow,
  type StoreLocationOption,
  type StoreOrderCard,
  type StoreReceiptDetail,
  type StoreRiderItem,
  type StoreStaffItem,
} from '../../services/storeClient.js';

function slaTone(sev: string): 'success' | 'warning' | 'danger' | 'neutral' {
  if (sev === 'red') return 'danger';
  if (sev === 'amber') return 'warning';
  return 'success';
}

function orderTone(status: string): 'success' | 'warning' | 'danger' | 'neutral' {
  if (status === 'delivered') return 'success';
  if (status === 'cancelled' || status === 'issue') return 'danger';
  if (status === 'new' || status === 'ready_for_dispatch') return 'warning';
  return 'neutral';
}

// ============================================================================
// 1. Dark Store Dashboard & Live Order Board (SSE, Pick, Pack, Rider Dispatch)
// ============================================================================
export function StoreOrderBoardPage() {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const activeStoreId = user?.warehouseIds?.[0];
  const [orders, setOrders] = useState<StoreOrderCard[]>([]);
  const [riders, setRiders] = useState<StoreRiderItem[]>([]);
  const [inventory, setInventory] = useState<StoreInventoryRow[]>([]);
  const [analytics, setAnalytics] = useState<StoreLiveAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [paused, setPaused] = useState(false);

  // Active Order Drawer (Pick / Pack / Assign / Pickup QR / Deliver)
  const [selectedOrder, setSelectedOrder] = useState<StoreOrderCard | null>(null);
  const [bagCount, setBagCount] = useState('1');
  const [selectedRiderId, setSelectedRiderId] = useState('');

  // Quick Order Simulator for testing live flow in dev
  const [simOpen, setSimOpen] = useState(false);
  const [simProdId, setSimProdId] = useState('');
  const [simQty, setSimQty] = useState('1');

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const [ord, rds, inv, liveStats] = await Promise.all([
        getStoreOrderBoard(activeStoreId),
        listStoreRiders(activeStoreId),
        listStoreInventory(activeStoreId),
        getStoreLiveAnalytics(activeStoreId).catch(() => null),
      ]);
      setOrders(ord);
      setRiders(rds);
      setInventory(inv);
      if (liveStats) {
        setAnalytics(liveStats);
        if (liveStats.store) setPaused(liveStats.store.isPaused);
      }
      if (rds[0] && !selectedRiderId) setSelectedRiderId(rds[0].id);
      if (inv[0] && !simProdId) setSimProdId(inv[0].productId);
      setSelectedOrder((prev) => (prev ? ord.find((o) => o.id === prev.id) ?? null : null));
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Failed to load store order board', ...(err instanceof Error ? { description: err.message } : {}) });
    } finally {
      setLoading(false);
    }
  }, [activeStoreId, selectedRiderId, simProdId]);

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

  const firstStoreId = activeStoreId ?? (inventory[0]?.balanceId ? undefined : undefined);

  return (
    <AppShell
      title="Dark Store Live Order Board"
      breadcrumbs={[{ label: 'Dark Store Ops' }, { label: 'Live Order Board' }]}
      headerActions={
        <div className="wk-action-row">
          <Button variant="secondary" onClick={() => setSimOpen(true)}>+ Simulate Buyer Order</Button>
          {activeStoreId ? (
            <Button
              variant={paused ? 'primary' : 'danger'}
              onClick={async () => {
                await toggleDarkStorePause(activeStoreId, !paused, paused ? undefined : 'Overload pause');
                setPaused(!paused);
                pushToast({ tone: paused ? 'success' : 'warning', title: paused ? 'Store resumed' : 'Store paused for new orders' });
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
                  <div className="wk-kpi-head"><span>SLA Breached</span></div>
                  <div className="wk-kpi-value">{analytics.orders.slaBreached}</div>
                  <div className="wk-muted">Unassigned ready: {analytics.orders.unassignedReady}</div>
                </CardBody>
              </Card>
              <Card>
                <CardBody>
                  <div className="wk-kpi-head"><span>Avg Pick-Pack / ODT</span></div>
                  <div className="wk-kpi-value">
                    {analytics.orders.avgPickPackMinutes ?? '—'}m / {analytics.orders.avgOdtMinutes ?? '—'}m
                  </div>
                  <div className="wk-muted">Target SLA: {analytics.store?.slaMinutes ?? 12}m</div>
                </CardBody>
              </Card>
              <Card>
                <CardBody>
                  <div className="wk-kpi-head"><span>Stock Risk</span></div>
                  <div className="wk-kpi-value">{analytics.inventory.lowStock} Low</div>
                  <div className="wk-muted">OOS: {analytics.inventory.outOfStock} / {analytics.inventory.totalSkus} SKUs</div>
                </CardBody>
              </Card>
              <Card>
                <CardBody>
                  <div className="wk-kpi-head"><span>Riders Ready</span></div>
                  <div className="wk-kpi-value">{analytics.riders.available} / {analytics.riders.total}</div>
                  <div className="wk-muted">On delivery: {analytics.riders.onDelivery}</div>
                </CardBody>
              </Card>
              <Card>
                <CardBody>
                  <div className="wk-kpi-head"><span>Inbound Queue</span></div>
                  <div className="wk-kpi-value">{analytics.inbound.pendingArrivals} ASN</div>
                  <div className="wk-muted">Pending putaway: {analytics.inbound.pendingPutaway}</div>
                </CardBody>
              </Card>
            </div>
          ) : null}

          <div className="wk-kpi-grid">
            {(['new', 'picking', 'packing', 'ready_for_dispatch', 'out_for_delivery'] as const).map((col) => (
              <Card key={col}>
                <CardBody>
                  <div className="wk-kpi-head"><span>{col.replace(/_/g, ' ')}</span></div>
                  <div className="wk-kpi-value">{orders.filter((o) => o.status === col).length}</div>
                </CardBody>
              </Card>
            ))}
          </div>

          <Card>
            <CardHeader title="Orders Queue (FEFO & Pick-Sequence Ordered)" description="Real-time SLA countdown across New → Picking → Packing → Ready → Dispatch → Delivered." />
            <CardBody>
              {orders.length === 0 ? (
                <EmptyState title="No orders on board" description="Place a test buyer order above or wait for incoming storefront orders." />
              ) : (
                <DataTable
                  columns={[
                    { key: 'num', header: 'Order #', render: (o) => <span className="wk-code-chip">{o.orderNumber}</span> },
                    { key: 'buyer', header: 'Buyer & Area', render: (o) => `${o.buyerFirstName} (${o.deliveryArea})` },
                    { key: 'zones', header: 'Zones / Items', render: (o) => `${o.itemCount} items • ${o.zones.join(', ').toUpperCase()}` },
                    { key: 'sla', header: 'SLA Elapsed', render: (o) => <StatusBadge tone={slaTone(o.slaSeverity)}>{`${o.elapsedMinutes}m / ${o.slaTargetMinutes}m`}</StatusBadge> },
                    { key: 'rider', header: 'Rider / Bags', render: (o) => `${o.riderName ?? 'Unassigned'} (${o.bagsScanned}/${o.bagCount})` },
                    { key: 'status', header: 'Status', render: (o) => <StatusBadge tone={orderTone(o.status)}>{o.status}</StatusBadge> },
                    { key: 'act', header: 'Action', render: (o) => <Button size="sm" variant="primary" onClick={() => setSelectedOrder(o)}>Execute</Button> },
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
        title={selectedOrder ? `${selectedOrder.orderNumber} — ${selectedOrder.status.toUpperCase()}` : 'Order'}
      >
        {selectedOrder ? (
          <div className="wk-stack-lg">
            <div>
              <p><strong>Payment:</strong> {selectedOrder.paymentMode.toUpperCase()} • ₹{selectedOrder.totalInr}</p>
              <p><strong>Delivery Area:</strong> {selectedOrder.deliveryArea}</p>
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
                        <strong>{ln.skuCode} — {ln.productName}</strong> ({ln.storageCondition.toUpperCase()})
                        <div>Bin: <span className="wk-code-chip">{ln.locationCode ?? 'STAGE'}</span> • Batch: {ln.batchNumber ?? 'Any'} (Exp {ln.expiryDate ?? 'N/A'}) • Qty {ln.qtyOrdered}</div>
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
                              pushToast({ tone: 'danger', title: 'Pick blocked', ...(err instanceof Error ? { description: err.message } : {}) });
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
                <Input type="number" value={bagCount} onChange={(e) => setBagCount(e.target.value)} placeholder="Bags" />
                <Button
                  variant="primary"
                  onClick={async () => {
                    await packStoreOrder(selectedOrder.id, Number(bagCount) || 1);
                    pushToast({ tone: 'success', title: 'Order packed & moved to Ready for Dispatch' });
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
                      options={riders.map((r) => ({ value: r.id, label: `${r.fullName} (${r.shiftStatus} • ${r.activeOrdersCount}/3)` }))}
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
                          pushToast({ tone: 'danger', title: 'Assignment blocked', ...(err instanceof Error ? { description: err.message } : {}) });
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
                          pushToast({ tone: 'danger', title: 'Auto-assign failed', ...(err instanceof Error ? { description: err.message } : {}) });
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
                      pushToast({ tone: 'info', title: res.message, description: `Order status: ${res.status}` });
                      await load();
                    }}
                  >
                    Scan Bag {selectedOrder.bagsScanned + 1} of {selectedOrder.bagCount} QR for Dispatch
                  </Button>
                )}
              </div>
            ) : null}

            {selectedOrder.status === 'out_for_delivery' ? (
              <Button
                variant="primary"
                onClick={async () => {
                  await deliverStoreOrder(selectedOrder.id, selectedOrder.paymentMode === 'cod' ? selectedOrder.totalInr : undefined);
                  pushToast({ tone: 'success', title: 'Order marked Delivered & settlement posted' });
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

      <Drawer open={simOpen} onClose={() => setSimOpen(false)} title="Simulate Customer Order (FEFO Reserve Test)">
        <div className="wk-stack-lg">
          <FormField id="sim-prod" label="In-Stock SKU">
            <Select
              id="sim-prod"
              value={simProdId}
              onChange={(e) => setSimProdId(e.target.value)}
              options={Array.from(new Map(inventory.filter((i) => i.availableQty > 0).map((i) => [i.productId, i])).values()).map((i) => ({
                value: i.productId,
                label: `${i.skuCode} — ${i.productName} (${i.availableQty} avail)`,
              }))}
            />
          </FormField>
          <FormField id="sim-qty" label="Quantity">
            <Input id="sim-qty" type="number" value={simQty} onChange={(e) => setSimQty(e.target.value)} />
          </FormField>
          <Button
            variant="primary"
            disabled={!simProdId}
            onClick={async () => {
              const targetStore = activeStoreId || firstStoreId;
              if (!targetStore) {
                pushToast({ tone: 'danger', title: 'Store manager user must be scoped to a dark store' });
                return;
              }
              try {
                const res = await placeTestDarkStoreOrder({
                  warehouseId: targetStore,
                  buyerFirstName: 'Aarav',
                  deliveryArea: 'Indiranagar 100 Ft Rd',
                  paymentMode: 'prepaid',
                  lines: [{ productId: simProdId, quantity: Number(simQty) || 1 }],
                });
                pushToast({ tone: 'success', title: `Order ${res.orderNumber} placed (OTP ${res.deliveryOtp})` });
                setSimOpen(false);
                await load();
              } catch (err) {
                pushToast({ tone: 'danger', title: 'Order reserve failed', ...(err instanceof Error ? { description: err.message } : {}) });
              }
            }}
          >
            Place Order & Reserve Stock
          </Button>
        </div>
      </Drawer>
    </AppShell>
  );
}

// ============================================================================
// 2. Dark Store Receiving, Temperature Quarantine & Unit Stickers (FR-3.01 - FR-3.14)
// ============================================================================
export function StoreReceivingPage() {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const [arrivals, setArrivals] = useState<StoreArrivalItem[]>([]);
  const [activeReceipt, setActiveReceipt] = useState<StoreReceiptDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [tempDraft, setTempDraft] = useState<Record<string, string>>({});
  const [goodDraft, setGoodDraft] = useState<Record<string, string>>({});
  const [dmgDraft, setDmgDraft] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setArrivals(await listStoreArrivals(user?.warehouseIds?.[0]));
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Failed to load arrivals', ...(err instanceof Error ? { description: err.message } : {}) });
    } finally {
      setLoading(false);
    }
  }, [user?.warehouseIds]);

  useEffect(() => {
    void load();
  }, [load]);

  const openReceipt = async (item: StoreArrivalItem) => {
    const rec = item.receiptId ? await getStoreReceipt(item.receiptId) : await arriveStoreAsn(item.id);
    setActiveReceipt(rec);
    const gMap: Record<string, string> = {};
    const dMap: Record<string, string> = {};
    for (const l of rec.lines) {
      gMap[l.id] = String(l.goodQty || l.expectedQty);
      dMap[l.id] = String(l.damagedQty || 0);
    }
    setGoodDraft(gMap);
    setDmgDraft(dMap);
    await load();
  };

  return (
    <AppShell title="Dark Store Arrivals & Dock Receiving" breadcrumbs={[{ label: 'Dark Store Ops' }, { label: 'Dock Receiving' }]}>
      {loading ? (
        <LoadingState message="Loading today's arrivals board..." />
      ) : (
        <Card>
          <CardHeader title="Today's Scheduled Seller ASNs" description="Receive deliveries, verify cold-chain temperatures, and auto-print 50x25mm unit stickers." />
          <CardBody>
            {arrivals.length === 0 ? (
              <EmptyState title="No scheduled arrivals" description="Seller ASNs booked for this dark store appear here." />
            ) : (
              <DataTable
                columns={[
                  { key: 'asn', header: 'ASN #', render: (a) => <span className="wk-code-chip">{a.asnNumber}</span> },
                  { key: 'seller', header: 'Seller', render: (a) => a.sellerName },
                  { key: 'slot', header: 'Slot / Date', render: (a) => `${a.expectedDate ?? 'Walk-in'} • ${a.slotLabel ?? 'Dock'}` },
                  { key: 'st', header: 'Status', render: (a) => <StatusBadge tone={orderTone(a.sellerStatus)}>{a.sellerStatus}</StatusBadge> },
                  {
                    key: 'act',
                    header: 'Receive',
                    render: (a) => (
                      <Button size="sm" variant="primary" onClick={() => void openReceipt(a)}>
                        {a.receiptId ? (a.receiptStatus === 'completed' ? 'View GRN / Stickers' : 'Continue Count') : 'Mark Arrived & Count'}
                      </Button>
                    ),
                  },
                ]}
                rows={arrivals}
                getRowKey={(a) => a.id}
              />
            )}
          </CardBody>
        </Card>
      )}

      <Drawer open={Boolean(activeReceipt)} onClose={() => setActiveReceipt(null)} title={activeReceipt ? `GRN ${activeReceipt.grnNumber} (${activeReceipt.status})` : 'Receipt'}>
        {activeReceipt ? (
          <div className="wk-stack-lg">
            {activeReceipt.lines.map((ln) => (
              <Card key={ln.id}>
                <CardHeader title={`${ln.skuCode} — ${ln.productName}`} description={`Storage: ${ln.storageCondition.toUpperCase()} • Expected: ${ln.expectedQty}`} />
                <CardBody>
                  <div className="wk-stack-lg">
                    <div className="wk-form-grid-3">
                      <FormField id={`g-${ln.id}`} label="Good Qty">
                        <Input id={`g-${ln.id}`} type="number" value={goodDraft[ln.id] ?? ''} onChange={(e) => setGoodDraft({ ...goodDraft, [ln.id]: e.target.value })} />
                      </FormField>
                      <FormField id={`d-${ln.id}`} label="Damaged Qty">
                        <Input id={`d-${ln.id}`} type="number" value={dmgDraft[ln.id] ?? ''} onChange={(e) => setDmgDraft({ ...dmgDraft, [ln.id]: e.target.value })} />
                      </FormField>
                      <FormField id={`t-${ln.id}`} label="Temp (°C)">
                        <Input id={`t-${ln.id}`} type="number" value={tempDraft[ln.id] ?? ''} onChange={(e) => setTempDraft({ ...tempDraft, [ln.id]: e.target.value })} placeholder={ln.storageCondition === 'frozen' ? '-20' : '4'} />
                      </FormField>
                    </div>
                    <div className="wk-action-row">
                      <StatusBadge tone={ln.tempOutOfRange ? 'danger' : 'neutral'}>{ln.dispositionStatus}</StatusBadge>
                      {activeReceipt.status !== 'completed' ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={async () => {
                            const updated = await countStoreReceiptLine(activeReceipt.id, ln.id, {
                              goodQty: Number(goodDraft[ln.id] || 0),
                              damagedQty: Number(dmgDraft[ln.id] || 0),
                              ...(tempDraft[ln.id]?.trim() ? { measuredTempC: Number(tempDraft[ln.id]) } : {}),
                            });
                            setActiveReceipt(updated);
                            pushToast({ tone: updated.lines.find((x) => x.id === ln.id)?.tempOutOfRange ? 'warning' : 'success', title: 'Line count recorded' });
                          }}
                        >
                          Save Line Count
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </CardBody>
              </Card>
            ))}

            {activeReceipt.status !== 'completed' ? (
              <Button
                variant="primary"
                onClick={async () => {
                  const res = await confirmStoreReceipt(activeReceipt.id);
                  setActiveReceipt(res);
                  pushToast({
                    tone: 'success',
                    title: 'GRN Confirmed',
                    description: `${res.summary?.goodCounted ?? 0} Good • ${res.summary?.stickersGenerated ?? 0} Unit Stickers Printed`,
                  });
                  await load();
                }}
              >
                Confirm GRN & Print Unit Stickers
              </Button>
            ) : (
              <Alert tone="success" title={`Unit Stickers Printed (${activeReceipt.unitStickers.length})`}>
                <div className="wk-badge-row">
                  {activeReceipt.unitStickers.slice(0, 24).map((s) => (
                    <span key={s.unitCode} className="wk-code-chip">{s.unitCode}</span>
                  ))}
                </div>
              </Alert>
            )}
          </div>
        ) : null}
      </Drawer>
    </AppShell>
  );
}

// ============================================================================
// 3. Smart Putaway Tasks (Top-3 Bin Suggestions & Strict Zone Guard)
// ============================================================================
export function StorePutawayPage() {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const [tasks, setTasks] = useState<PutawayTaskItem[]>([]);
  const [locations, setLocations] = useState<StoreLocationOption[]>([]);
  const [selectedTask, setSelectedTask] = useState<PutawayTaskItem | null>(null);
  const [suggestions, setSuggestions] = useState<PutawaySuggestionItem[]>([]);
  const [targetLocId, setTargetLocId] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const [t, locs] = await Promise.all([listStorePutawayTasks(user?.warehouseIds?.[0]), listStoreLocations(user?.warehouseIds?.[0])]);
      setTasks(t);
      setLocations(locs);
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Failed to load putaway queue', ...(err instanceof Error ? { description: err.message } : {}) });
    } finally {
      setLoading(false);
    }
  }, [user?.warehouseIds]);

  useEffect(() => {
    void load();
  }, [load]);

  const openTask = async (t: PutawayTaskItem) => {
    setSelectedTask(t);
    const sug = await getPutawaySuggestions(t.id);
    setSuggestions(sug);
    setTargetLocId(sug[0]?.locationId ?? locations[0]?.id ?? '');
  };

  return (
    <AppShell title="Smart Putaway Queue (Cold-Chain Priority)" breadcrumbs={[{ label: 'Dark Store Ops' }, { label: 'Putaway' }]}>
      {loading ? (
        <LoadingState message="Loading putaway tasks..." />
      ) : (
        <Card>
          <CardHeader title="Pending Putaway Tasks" description="Frozen & Chilled lines appear first; wrong-zone bin scans are automatically blocked (AC-3.04)." />
          <CardBody>
            {tasks.length === 0 ? (
              <EmptyState title="Dock is clear" description="All confirmed receiving lines have been put away." />
            ) : (
              <DataTable
                columns={[
                  { key: 'num', header: 'Task #', render: (t) => <span className="wk-code-chip">{t.taskNumber}</span> },
                  { key: 'sku', header: 'Product', render: (t) => `${t.skuCode} — ${t.productName} (${t.storageCondition.toUpperCase()})` },
                  { key: 'qty', header: 'Remaining', render: (t) => t.remainingQty },
                  { key: 'alert', header: 'Dock Timer', render: (t) => <StatusBadge tone={t.coldChainAlert === 'critical' ? 'danger' : t.coldChainAlert === 'warning' ? 'warning' : 'neutral'}>{`${t.dockElapsedMinutes} min`}</StatusBadge> },
                  { key: 'act', header: 'Action', render: (t) => <Button size="sm" variant="primary" onClick={() => void openTask(t)}>Put Away</Button> },
                ]}
                rows={tasks}
                getRowKey={(t) => t.id}
              />
            )}
          </CardBody>
        </Card>
      )}

      <Drawer open={Boolean(selectedTask)} onClose={() => setSelectedTask(null)} title={selectedTask ? `Putaway ${selectedTask.skuCode}` : 'Putaway'}>
        {selectedTask ? (
          <div className="wk-stack-lg">
            <Card>
              <CardHeader title="Top 3 System-Suggested Bins" />
              <CardBody>
                <div className="wk-stack-lg">
                  {suggestions.length === 0 ? (
                    <Alert tone="warning" title="No pre-mapped bins available">Select a zone-compatible bin manually below.</Alert>
                  ) : (
                    suggestions.map((s) => (
                      <div key={s.locationId} className="wk-tree-row">
                        <div>
                          <span className="wk-code-chip">{s.locationCode}</span> • Zone {s.zoneCode} • <StatusBadge tone="success">{s.reason}</StatusBadge>
                        </div>
                        <Button size="sm" variant={targetLocId === s.locationId ? 'primary' : 'secondary'} onClick={() => setTargetLocId(s.locationId)}>
                          Use
                        </Button>
                      </div>
                    ))
                  )}
                </div>
              </CardBody>
            </Card>
            <FormField id="put-loc" label="Destination Bin (Zone-Checked)">
              <Select
                id="put-loc"
                value={targetLocId}
                onChange={(e) => setTargetLocId(e.target.value)}
                options={locations.map((l) => ({ value: l.id, label: `${l.locationCode} (${l.zoneCode} • ${l.environmentType})` }))}
              />
            </FormField>
            <Button
              variant="primary"
              disabled={!targetLocId}
              onClick={async () => {
                try {
                  await confirmPutawayTask(selectedTask.id, { locationId: targetLocId, qty: selectedTask.remainingQty });
                  pushToast({ tone: 'success', title: 'Putaway confirmed & stock updated' });
                  setSelectedTask(null);
                  await load();
                } catch (err) {
                  pushToast({ tone: 'danger', title: 'Zone Guard Blocked Putaway', ...(err instanceof Error ? { description: err.message } : {}) });
                }
              }}
            >
              Confirm Putaway ({selectedTask.remainingQty} units)
            </Button>
          </div>
        ) : null}
      </Drawer>
    </AppShell>
  );
}

// ============================================================================
// 4. Dark Store Inventory, Riders, COD Cash Reconciliation & Store Staff PINs
// ============================================================================
export function StoreOperationsControlPage() {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const storeId = user?.warehouseIds?.[0];
  const [inventory, setInventory] = useState<StoreInventoryRow[]>([]);
  const [riders, setRiders] = useState<StoreRiderItem[]>([]);
  const [staff, setStaff] = useState<StoreStaffItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [riderName, setRiderName] = useState('');
  const [riderPhone, setRiderPhone] = useState('');
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPin, setStaffPin] = useState('1234');
  const [staffRole, setStaffRole] = useState<'store_receiver' | 'store_picker_packer'>('store_picker_packer');

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const [inv, rds, stf] = await Promise.all([
        listStoreInventory(storeId),
        listStoreRiders(storeId),
        listStoreStaff(storeId).catch(() => [] as StoreStaffItem[]),
      ]);
      setInventory(inv);
      setRiders(rds);
      setStaff(stf);
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Failed to load store data', ...(err instanceof Error ? { description: err.message } : {}) });
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <AppShell title="Store Inventory, Riders, COD & Staff" breadcrumbs={[{ label: 'Dark Store Ops' }, { label: 'Inventory & Fleet' }]}>
      {loading ? (
        <LoadingState message="Loading dark store inventory & roster..." />
      ) : (
        <div className="wk-stack-lg">
          <Card>
            <CardHeader title="Real-Time Bin Stock & Batch Expiry (FEFO)" />
            <CardBody>
              {inventory.length === 0 ? (
                <EmptyState title="No bin stock yet" description="Receive seller ASNs and complete putaway to build store inventory." />
              ) : (
                <DataTable
                  columns={[
                    { key: 'bin', header: 'Bin', render: (r) => <span className="wk-code-chip">{r.locationCode}</span> },
                    { key: 'sku', header: 'SKU', render: (r) => `${r.skuCode} — ${r.productName}` },
                    { key: 'zone', header: 'Zone', render: (r) => `${r.zoneCode} (${r.storageCondition})` },
                    { key: 'batch', header: 'Batch / Expiry', render: (r) => `${r.batchNumber ?? '—'} • ${r.expiryDate ?? 'N/A'}` },
                    { key: 'qty', header: 'Avail / OnHand / Res', render: (r) => `${r.availableQty} / ${r.onHandQty} / ${r.reservedQty}` },
                  ]}
                  rows={inventory}
                  getRowKey={(r) => r.balanceId}
                />
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Rider Fleet Roster & COD Reconciliation" />
            <CardBody>
              <div className="wk-stack-lg">
                {storeId ? (
                  <div className="wk-action-row">
                    <Input placeholder="Rider Name" value={riderName} onChange={(e) => setRiderName(e.target.value)} />
                    <Input placeholder="Phone" value={riderPhone} onChange={(e) => setRiderPhone(e.target.value)} />
                    <Button
                      variant="primary"
                      disabled={!riderName.trim() || !riderPhone.trim()}
                      onClick={async () => {
                        await createStoreRider({ warehouseId: storeId, fullName: riderName, phone: riderPhone });
                        pushToast({ tone: 'success', title: 'Rider added to shift' });
                        setRiderName('');
                        setRiderPhone('');
                        await load();
                      }}
                    >
                      + Check-In Rider
                    </Button>
                  </div>
                ) : null}
                <DataTable
                  columns={[
                    { key: 'name', header: 'Rider', render: (r) => r.fullName },
                    { key: 'st', header: 'Shift', render: (r) => <StatusBadge tone={r.shiftStatus === 'available' ? 'success' : 'neutral'}>{r.shiftStatus}</StatusBadge> },
                    { key: 'ord', header: 'Active Orders', render: (r) => `${r.activeOrdersCount} / 3` },
                    { key: 'cod', header: 'COD Collected', render: (r) => `₹${r.codCollectedInr}` },
                    {
                      key: 'cap',
                      header: 'COD Cap',
                      render: (r) => (
                        <div className="wk-action-row">
                          <span>₹{r.codLimitInr}</span>
                          {storeId ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={async () => {
                                await updateStoreRider(r.id, { warehouseId: storeId, codLimitInr: r.codLimitInr + 5000 });
                                pushToast({ tone: 'success', title: `COD cap increased to ₹${r.codLimitInr + 5000} for ${r.fullName}` });
                                await load();
                              }}
                            >
                              +₹5k
                            </Button>
                          ) : null}
                        </div>
                      ),
                    },
                    {
                      key: 'rec',
                      header: 'Reconcile Cash',
                      render: (r) =>
                        storeId && r.codCollectedInr > 0 ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={async () => {
                              await reconcileStoreCod({ warehouseId: storeId, riderId: r.id, collectedInr: r.codCollectedInr });
                              pushToast({ tone: 'success', title: `COD reconciled for ${r.fullName}` });
                              await load();
                            }}
                          >
                            Settle ₹{r.codCollectedInr}
                          </Button>
                        ) : (
                          'Cleared'
                        ),
                    },
                  ]}
                  rows={riders}
                  getRowKey={(r) => r.id}
                />
              </div>
            </CardBody>
          </Card>

          {storeId ? (
            <Card>
              <CardHeader title="Store Floor Staff & Shared-Device PINs (FR-3.90)" />
              <CardBody>
                <div className="wk-stack-lg">
                  <div className="wk-form-grid-3">
                    <Input placeholder="Staff Full Name" value={staffName} onChange={(e) => setStaffName(e.target.value)} />
                    <Input placeholder="staff@store.local" value={staffEmail} onChange={(e) => setStaffEmail(e.target.value)} />
                    <Select
                      value={staffRole}
                      onChange={(e) => setStaffRole(e.target.value as typeof staffRole)}
                      options={[
                        { value: 'store_picker_packer', label: 'Picker / Packer' },
                        { value: 'store_receiver', label: 'Dock Receiver' },
                      ]}
                    />
                  </div>
                  <div className="wk-action-row">
                    <Input placeholder="4-digit PIN" value={staffPin} onChange={(e) => setStaffPin(e.target.value)} />
                    <Button
                      variant="primary"
                      disabled={!staffName.trim() || !staffEmail.trim()}
                      onClick={async () => {
                        await createStoreStaff({ warehouseId: storeId, fullName: staffName, email: staffEmail, role: staffRole, pin: staffPin });
                        pushToast({ tone: 'success', title: 'Store staff account created with PIN' });
                        setStaffName('');
                        setStaffEmail('');
                        await load();
                      }}
                    >
                      + Create Floor Staff
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={async () => {
                        await createStoreReceivingSlot({
                          warehouseId: storeId,
                          slotLabel: 'Evening Express (18:00 - 20:00)',
                          startTime: '18:00',
                          endTime: '20:00',
                        });
                        pushToast({ tone: 'success', title: 'Added 18:00-20:00 receiving window' });
                      }}
                    >
                      + Add Evening Receiving Slot
                    </Button>
                  </div>
                  <DataTable
                    columns={[
                      { key: 'name', header: 'Name', render: (s) => s.fullName },
                      { key: 'email', header: 'Email', render: (s) => s.email },
                      { key: 'role', header: 'Role', render: (s) => s.role },
                      { key: 'pin', header: 'PIN Login', render: (s) => <StatusBadge tone={s.hasPin ? 'success' : 'neutral'}>{s.hasPin ? 'Configured' : 'Unset'}</StatusBadge> },
                      {
                        key: 'actions',
                        header: 'Actions',
                        render: (s) => (
                          <div className="wk-action-row">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={async () => {
                                await updateStoreStaff(s.id, { warehouseId: storeId, pin: '1234' });
                                pushToast({ tone: 'success', title: `PIN reset to 1234 for ${s.fullName}` });
                                await load();
                              }}
                            >
                              Reset PIN
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={async () => {
                                await updateStoreStaff(s.id, { warehouseId: storeId, isActive: false });
                                pushToast({ tone: 'warning', title: `${s.fullName} deactivated` });
                                await load();
                              }}
                            >
                              Deactivate
                            </Button>
                          </div>
                        ),
                      },
                    ]}
                    rows={staff}
                    getRowKey={(s) => s.id}
                  />
                </div>
              </CardBody>
            </Card>
          ) : null}

          {storeId ? (
            <Card>
              <CardHeader title="Quick-Commerce Automation & Fee Controls" />
              <CardBody>
                <div className="wk-action-row">
                  <Button
                    variant="secondary"
                    onClick={async () => {
                      const current = await getStoreFeeSettings(storeId);
                      const nextRain = !current.rainModeEnabled;
                      await updateStoreFeeSettings({ ...current, rainModeEnabled: nextRain });
                      pushToast({
                        tone: nextRain ? 'warning' : 'success',
                        title: nextRain ? 'Rain Mode Enabled (Radius throttled to 60%)' : 'Rain Mode Disabled',
                      });
                    }}
                  >
                    Toggle Rain Mode
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={async () => {
                      const current = await getStoreFeeSettings(storeId);
                      const nextSurge = !current.surgeModeEnabled;
                      await updateStoreFeeSettings({ ...current, surgeModeEnabled: nextSurge });
                      pushToast({
                        tone: nextSurge ? 'warning' : 'success',
                        title: nextSurge ? 'Surge Mode Enabled (Radius throttled to 75%)' : 'Surge Mode Disabled',
                      });
                    }}
                  >
                    Toggle Surge Mode
                  </Button>
                  <Button
                    variant="primary"
                    onClick={async () => {
                      const res = await runAutoAsnReplenishment({ storeId, reorderPoint: 10, targetLevel: 30, dryRun: true });
                      pushToast({
                        tone: 'info',
                        title: `Auto-ASN Preview: ${res.lowSkuCount} low-stock SKU(s)`,
                        description: 'Run with dryRun: false to create draft ASNs.',
                      });
                    }}
                  >
                    Preview Auto-ASN
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={async () => {
                      const res = await runSmartBatchDispatch({ storeId, maxClusterKm: 0.5, commit: false });
                      pushToast({
                        tone: 'info',
                        title: `Smart Batch: ${res.batchCount} cluster(s)`,
                        description: `${res.pendingOrders} ready order(s), ${res.availableRiders} available rider(s).`,
                      });
                    }}
                  >
                    Preview Smart Batch Dispatch
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      window.open('/api/v1/store/settlements/reconciliation?format=csv', '_blank');
                    }}
                  >
                    Export Settlement CSV
                  </Button>
                </div>
              </CardBody>
            </Card>
          ) : null}
        </div>
      )}
    </AppShell>
  );
}

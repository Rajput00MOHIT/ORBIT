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
  StatusBadge,
  useToast,
} from '@ops/ui';
import { AppShell } from '../../layouts/AppShell.js';
import { useAuth } from '../../app/AuthContext.js';
import {
  arriveStoreAsn,
  confirmStoreReceipt,
  countStoreReceiptLine,
  getStoreReceipt,
  listStoreArrivals,
  type StoreArrivalItem,
  type StoreReceiptDetail,
} from '../../services/storeClient.js';
import { orderTone } from './status.js';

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
      pushToast({
        tone: 'danger',
        title: 'Failed to load arrivals',
        ...(err instanceof Error ? { description: err.message } : {}),
      });
    } finally {
      setLoading(false);
    }
  }, [user?.warehouseIds]);

  useEffect(() => {
    void load();
  }, [load]);

  const openReceipt = async (item: StoreArrivalItem) => {
    const rec = item.receiptId
      ? await getStoreReceipt(item.receiptId)
      : await arriveStoreAsn(item.id);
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
    <AppShell
      title="Dark Store Arrivals & Dock Receiving"
      breadcrumbs={[{ label: 'Dark Store Ops' }, { label: 'Dock Receiving' }]}
    >
      {loading ? (
        <LoadingState message="Loading today's arrivals board..." />
      ) : (
        <Card>
          <CardHeader
            title="Today's Scheduled Seller ASNs"
            description="Receive deliveries, verify cold-chain temperatures, and auto-print 50x25mm unit stickers."
          />
          <CardBody>
            {arrivals.length === 0 ? (
              <EmptyState
                title="No scheduled arrivals"
                description="Seller ASNs booked for this dark store appear here."
              />
            ) : (
              <DataTable
                columns={[
                  {
                    key: 'asn',
                    header: 'ASN #',
                    render: (a) => <span className="wk-code-chip">{a.asnNumber}</span>,
                  },
                  { key: 'seller', header: 'Seller', render: (a) => a.sellerName },
                  {
                    key: 'slot',
                    header: 'Slot / Date',
                    render: (a) => `${a.expectedDate ?? 'Walk-in'} • ${a.slotLabel ?? 'Dock'}`,
                  },
                  {
                    key: 'st',
                    header: 'Status',
                    render: (a) => (
                      <StatusBadge tone={orderTone(a.sellerStatus)}>{a.sellerStatus}</StatusBadge>
                    ),
                  },
                  {
                    key: 'act',
                    header: 'Receive',
                    render: (a) => (
                      <Button size="sm" variant="primary" onClick={() => void openReceipt(a)}>
                        {a.receiptId
                          ? a.receiptStatus === 'completed'
                            ? 'View GRN / Stickers'
                            : 'Continue Count'
                          : 'Mark Arrived & Count'}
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

      <Drawer
        open={Boolean(activeReceipt)}
        onClose={() => setActiveReceipt(null)}
        title={
          activeReceipt ? `GRN ${activeReceipt.grnNumber} (${activeReceipt.status})` : 'Receipt'
        }
      >
        {activeReceipt ? (
          <div className="wk-stack-lg">
            {activeReceipt.lines.map((ln) => (
              <Card key={ln.id}>
                <CardHeader
                  title={`${ln.skuCode} — ${ln.productName}`}
                  description={`Storage: ${ln.storageCondition.toUpperCase()} • Expected: ${ln.expectedQty}`}
                />
                <CardBody>
                  <div className="wk-stack-lg">
                    <div className="wk-form-grid-3">
                      <FormField id={`g-${ln.id}`} label="Good Qty">
                        <Input
                          id={`g-${ln.id}`}
                          type="number"
                          value={goodDraft[ln.id] ?? ''}
                          onChange={(e) => setGoodDraft({ ...goodDraft, [ln.id]: e.target.value })}
                        />
                      </FormField>
                      <FormField id={`d-${ln.id}`} label="Damaged Qty">
                        <Input
                          id={`d-${ln.id}`}
                          type="number"
                          value={dmgDraft[ln.id] ?? ''}
                          onChange={(e) => setDmgDraft({ ...dmgDraft, [ln.id]: e.target.value })}
                        />
                      </FormField>
                      <FormField id={`t-${ln.id}`} label="Temp (°C)">
                        <Input
                          id={`t-${ln.id}`}
                          type="number"
                          value={tempDraft[ln.id] ?? ''}
                          onChange={(e) => setTempDraft({ ...tempDraft, [ln.id]: e.target.value })}
                          placeholder={ln.storageCondition === 'frozen' ? '-20' : '4'}
                        />
                      </FormField>
                    </div>
                    <div className="wk-action-row">
                      <StatusBadge tone={ln.tempOutOfRange ? 'danger' : 'neutral'}>
                        {ln.dispositionStatus}
                      </StatusBadge>
                      {activeReceipt.status !== 'completed' ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={async () => {
                            const updated = await countStoreReceiptLine(activeReceipt.id, ln.id, {
                              goodQty: Number(goodDraft[ln.id] || 0),
                              damagedQty: Number(dmgDraft[ln.id] || 0),
                              ...(tempDraft[ln.id]?.trim()
                                ? { measuredTempC: Number(tempDraft[ln.id]) }
                                : {}),
                            });
                            setActiveReceipt(updated);
                            pushToast({
                              tone: updated.lines.find((x) => x.id === ln.id)?.tempOutOfRange
                                ? 'warning'
                                : 'success',
                              title: 'Line count recorded',
                            });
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
              <Alert
                tone="success"
                title={`Unit Stickers Printed (${activeReceipt.unitStickers.length})`}
              >
                <div className="wk-badge-row">
                  {activeReceipt.unitStickers.slice(0, 24).map((s) => (
                    <span key={s.unitCode} className="wk-code-chip">
                      {s.unitCode}
                    </span>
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

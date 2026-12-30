import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  DataTable,
  EmptyState,
  Input,
  LoadingState,
  Select,
  StatusBadge,
  useToast,
} from '@ops/ui';
import { AppShell } from '../../layouts/AppShell.js';
import { useAuth } from '../../app/AuthContext.js';
import {
  createStoreReceivingSlot,
  createStoreRider,
  createStoreStaff,
  getStoreFeeSettings,
  runAutoAsnReplenishment,
  runSmartBatchDispatch,
  listStoreInventory,
  listStoreRiders,
  listStoreStaff,
  reconcileStoreCod,
  updateStoreFeeSettings,
  updateStoreRider,
  updateStoreStaff,
  type StoreInventoryRow,
  type StoreRiderItem,
  type StoreStaffItem,
} from '../../services/storeClient.js';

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
  const [cashInputs, setCashInputs] = useState<Record<string, string>>({});
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPin, setStaffPin] = useState('1234');
  const [staffRole, setStaffRole] = useState<'store_receiver' | 'store_picker_packer'>(
    'store_picker_packer',
  );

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
      pushToast({
        tone: 'danger',
        title: 'Failed to load store data',
        ...(err instanceof Error ? { description: err.message } : {}),
      });
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <AppShell
      title="Store Inventory, Riders, COD & Staff"
      breadcrumbs={[{ label: 'Dark Store Ops' }, { label: 'Inventory & Fleet' }]}
    >
      {loading ? (
        <LoadingState message="Loading dark store inventory & roster..." />
      ) : (
        <div className="wk-stack-lg">
          <Card>
            <CardHeader title="Real-Time Bin Stock & Batch Expiry (FEFO)" />
            <CardBody>
              {inventory.length === 0 ? (
                <EmptyState
                  title="No bin stock yet"
                  description="Receive seller ASNs and complete putaway to build store inventory."
                />
              ) : (
                <DataTable
                  columns={[
                    {
                      key: 'bin',
                      header: 'Bin',
                      render: (r) => <span className="wk-code-chip">{r.locationCode}</span>,
                    },
                    { key: 'sku', header: 'SKU', render: (r) => `${r.skuCode} — ${r.productName}` },
                    {
                      key: 'zone',
                      header: 'Zone',
                      render: (r) => `${r.zoneCode} (${r.storageCondition})`,
                    },
                    {
                      key: 'batch',
                      header: 'Batch / Expiry',
                      render: (r) => `${r.batchNumber ?? '—'} • ${r.expiryDate ?? 'N/A'}`,
                    },
                    {
                      key: 'qty',
                      header: 'Avail / OnHand / Res',
                      render: (r) => `${r.availableQty} / ${r.onHandQty} / ${r.reservedQty}`,
                    },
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
                    <Input
                      placeholder="Rider Name"
                      value={riderName}
                      onChange={(e) => setRiderName(e.target.value)}
                    />
                    <Input
                      placeholder="Phone"
                      value={riderPhone}
                      onChange={(e) => setRiderPhone(e.target.value)}
                    />
                    <Button
                      variant="primary"
                      disabled={!riderName.trim() || !riderPhone.trim()}
                      onClick={async () => {
                        await createStoreRider({
                          warehouseId: storeId,
                          fullName: riderName,
                          phone: riderPhone,
                        });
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
                    {
                      key: 'st',
                      header: 'Shift',
                      render: (r) => (
                        <StatusBadge tone={r.shiftStatus === 'available' ? 'success' : 'neutral'}>
                          {r.shiftStatus}
                        </StatusBadge>
                      ),
                    },
                    {
                      key: 'ord',
                      header: 'Active Orders',
                      render: (r) => `${r.activeOrdersCount} / 3`,
                    },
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
                                await updateStoreRider(r.id, {
                                  warehouseId: storeId,
                                  codLimitInr: r.codLimitInr + 5000,
                                });
                                pushToast({
                                  tone: 'success',
                                  title: `COD cap increased to ₹${r.codLimitInr + 5000} for ${r.fullName}`,
                                });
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
                      header: 'Reconcile Cash (Counted)',
                      render: (r) =>
                        storeId && r.codCollectedInr > 0 ? (
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                            <Input
                              placeholder={`Counted (₹${r.codCollectedInr})`}
                              value={cashInputs[r.id] ?? ''}
                              onChange={(e) => setCashInputs((prev) => ({ ...prev, [r.id]: e.target.value }))}
                              style={{ width: 110 }}
                            />
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={async () => {
                                const raw = (cashInputs[r.id] ?? '').trim();
                                if (!raw) {
                                  pushToast({ tone: 'warning', title: 'Enter actual physical cash counted first.' });
                                  return;
                                }
                                const counted = Number(raw);
                                if (Number.isNaN(counted) || counted < 0 || counted > r.codCollectedInr) {
                                  pushToast({
                                    tone: 'danger',
                                    title: `Counted cash must be between ₹0 and ₹${r.codCollectedInr}.`,
                                  });
                                  return;
                                }
                                const variance = Math.round((r.codCollectedInr - counted) * 100) / 100;
                                await reconcileStoreCod({
                                  warehouseId: storeId,
                                  riderId: r.id,
                                  collectedInr: counted,
                                  notes: variance > 0 ? `Physical deposit variance: ₹${variance}` : 'Full cash verified',
                                });
                                setCashInputs((prev) => {
                                  const next = { ...prev };
                                  delete next[r.id];
                                  return next;
                                });
                                pushToast({
                                  tone: variance > 0 ? 'warning' : 'success',
                                  title:
                                    variance > 0
                                      ? `COD settled with ₹${variance} variance logged for review`
                                      : `COD fully verified for ${r.fullName}`,
                                });
                                await load();
                              }}
                            >
                              Settle
                            </Button>
                          </div>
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
                    <Input
                      placeholder="Staff Full Name"
                      value={staffName}
                      onChange={(e) => setStaffName(e.target.value)}
                    />
                    <Input
                      placeholder="staff@store.local"
                      value={staffEmail}
                      onChange={(e) => setStaffEmail(e.target.value)}
                    />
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
                    <Input
                      placeholder="4-digit PIN"
                      value={staffPin}
                      onChange={(e) => setStaffPin(e.target.value)}
                    />
                    <Button
                      variant="primary"
                      disabled={!staffName.trim() || !staffEmail.trim()}
                      onClick={async () => {
                        await createStoreStaff({
                          warehouseId: storeId,
                          fullName: staffName,
                          email: staffEmail,
                          role: staffRole,
                          pin: staffPin,
                        });
                        pushToast({
                          tone: 'success',
                          title: 'Store staff account created with PIN',
                        });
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
                      {
                        key: 'pin',
                        header: 'PIN Login',
                        render: (s) => (
                          <StatusBadge tone={s.hasPin ? 'success' : 'neutral'}>
                            {s.hasPin ? 'Configured' : 'Unset'}
                          </StatusBadge>
                        ),
                      },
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
                                pushToast({
                                  tone: 'success',
                                  title: `PIN reset to 1234 for ${s.fullName}`,
                                });
                                await load();
                              }}
                            >
                              Reset PIN
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={async () => {
                                await updateStoreStaff(s.id, {
                                  warehouseId: storeId,
                                  isActive: false,
                                });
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
                        title: nextRain
                          ? 'Rain Mode Enabled (Radius throttled to 60%)'
                          : 'Rain Mode Disabled',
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
                        title: nextSurge
                          ? 'Surge Mode Enabled (Radius throttled to 75%)'
                          : 'Surge Mode Disabled',
                      });
                    }}
                  >
                    Toggle Surge Mode
                  </Button>
                  <Button
                    variant="primary"
                    onClick={async () => {
                      const res = await runAutoAsnReplenishment({
                        storeId,
                        reorderPoint: 10,
                        targetLevel: 30,
                        dryRun: true,
                      });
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
                      const res = await runSmartBatchDispatch({
                        storeId,
                        maxClusterKm: 0.5,
                        commit: false,
                      });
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

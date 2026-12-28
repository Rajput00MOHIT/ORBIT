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
  Textarea,
  useToast,
  type ColumnDef,
} from '@ops/ui';
import { AppShell } from '../../layouts/AppShell.js';
import {
  addSellerTeamMember,
  bulkImportSellerProducts,
  cancelSellerAsn,
  createSellerAsn,
  createSellerProduct,
  getSellerProfile,
  getSellerSales,
  listSellerAsns,
  listSellerInventory,
  listSellerProducts,
  listSellerSettlements,
  listSellerTeam,
  listStoreSlotsForSeller,
  raiseSellerDispute,
  upsertSellerStoreListing,
  type SellerAsnItem,
  type SellerInventoryItem,
  type SellerProductItem,
  type SellerProfileResponse,
  type SellerSalesData,
  type SellerSettlementItem,
  type SellerTeamMember,
  type StoreReceivingSlot,
} from '../../services/sellerClient.js';

function toneFor(status: string): 'success' | 'warning' | 'danger' | 'neutral' {
  if (['live', 'active', 'approved', 'received', 'paid'].includes(status)) return 'success';
  if (['submitted', 'scheduled', 'arrived', 'counting', 'pending', 'processing', 'under_review'].includes(status)) return 'warning';
  if (['rejected', 'cancelled', 'disputed'].includes(status)) return 'danger';
  return 'neutral';
}

// ============================================================================
// 1. Seller Overview Dashboard
// ============================================================================
export function SellerDashboardPage() {
  const { pushToast } = useToast();
  const [profile, setProfile] = useState<SellerProfileResponse | null>(null);
  const [products, setProducts] = useState<SellerProductItem[]>([]);
  const [sales, setSales] = useState<SellerSalesData | null>(null);
  const [asns, setAsns] = useState<SellerAsnItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        const [p, prods, s, a] = await Promise.all([
          getSellerProfile(),
          listSellerProducts(),
          getSellerSales(),
          listSellerAsns(),
        ]);
        setProfile(p);
        setProducts(prods);
        setSales(s);
        setAsns(a);
      } catch (err) {
        pushToast({ tone: 'danger', title: 'Failed to load seller portal', ...(err instanceof Error ? { description: err.message } : {}) });
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, []);

  return (
    <AppShell
      title={profile ? `Seller Hub — ${profile.seller.displayName}` : 'Seller Hub'}
      breadcrumbs={[{ label: 'Seller Portal' }, { label: 'Dashboard' }]}
    >
      {loading ? (
        <LoadingState message="Loading Seller Dashboard..." />
      ) : (
        <div className="wk-stack-lg">
          <div className="wk-kpi-grid">
            <Card>
              <CardBody>
                <div className="wk-kpi-head"><span>Live SKUs</span></div>
                <div className="wk-kpi-value wk-kpi-value--success">{products.filter((p) => p.approvalStatus === 'live').length}</div>
                <div className="wk-kpi-sub">{products.length} total catalogue items</div>
              </CardBody>
            </Card>
            <Card>
              <CardBody>
                <div className="wk-kpi-head"><span>Allocated Dark Stores</span></div>
                <div className="wk-kpi-value">{profile?.allocatedStores.length ?? 0}</div>
                <div className="wk-kpi-sub">{profile?.allocatedStores.map((s) => s.code).join(', ') || 'None'}</div>
              </CardBody>
            </Card>
            <Card>
              <CardBody>
                <div className="wk-kpi-head"><span>Open Stock ASNs</span></div>
                <div className="wk-kpi-value wk-kpi-value--warning">
                  {asns.filter((a) => !['received', 'closed', 'cancelled'].includes(a.sellerStatus)).length}
                </div>
              </CardBody>
            </Card>
            <Card>
              <CardBody>
                <div className="wk-kpi-head"><span>Gross Sales GMV</span></div>
                <div className="wk-kpi-value">₹{(sales?.summary.grossGmvInr ?? 0).toFixed(2)}</div>
                <div className="wk-kpi-sub">{sales?.summary.totalUnits ?? 0} units sold</div>
              </CardBody>
            </Card>
          </div>

          <Card>
            <CardHeader title="Approved Dark Store Network" description="Stores where your catalogue can be stocked and sold." />
            <CardBody>
              {profile?.allocatedStores.length ? (
                <div className="wk-badge-row">
                  {profile.allocatedStores.map((st) => (
                    <span key={st.id} className="wk-code-chip">
                      {st.code} — {st.name} ({st.city} • {st.slaMinutes} min SLA)
                    </span>
                  ))}
                </div>
              ) : (
                <EmptyState title="No store allocations yet" description="Contact Master Data Admin to enable dark store allocations." />
              )}
            </CardBody>
          </Card>
        </div>
      )}
    </AppShell>
  );
}

// ============================================================================
// 2. Product Catalogue & Bulk CSV Import (FR-2.20 - FR-2.25, AC-2.03, AC-2.04, AC-2.07)
// ============================================================================
export function SellerCatalogPage() {
  const { pushToast } = useToast();
  const [profile, setProfile] = useState<SellerProfileResponse | null>(null);
  const [products, setProducts] = useState<SellerProductItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  // Create Product Drawer
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [mrp, setMrp] = useState('100');
  const [sellingPrice, setSellingPrice] = useState('90');
  const [packSize, setPackSize] = useState('500 g');
  const [ean, setEan] = useState('');

  // Store Listing Drawer
  const [listingProd, setListingProd] = useState<SellerProductItem | null>(null);
  const [listingStoreId, setListingStoreId] = useState('');
  const [listingPrice, setListingPrice] = useState('');

  // Bulk Import Drawer
  const [importOpen, setImportOpen] = useState(false);
  const [importJson, setImportJson] = useState('');
  const [importReport, setImportReport] = useState<{ createdCount: number; failedCount: number; errors: Array<{ row: number; field: string; message: string }> } | null>(null);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const [prof, prods] = await Promise.all([getSellerProfile(), listSellerProducts(search || undefined)]);
      setProfile(prof);
      setProducts(prods);
      if (prof.categories[0]) setCategoryId((prev) => prev || prof.categories[0]!.id);
      if (prof.allocatedStores[0]) setListingStoreId((prev) => prev || prof.allocatedStores[0]!.id);
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Failed to load catalogue', ...(err instanceof Error ? { description: err.message } : {}) });
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    void load();
  }, [load]);

  const selectedCat = profile?.categories.find((c) => c.id === categoryId);

  const handleCreate = async () => {
    if (!categoryId) return;
    try {
      const res = await createSellerProduct({
        name,
        brand: brand || undefined,
        categoryId,
        mrp: Number(mrp),
        sellingPrice: Number(sellingPrice),
        packSize: packSize || undefined,
        ean: ean || undefined,
        baseUom: 'unit',
        vegFlag: 'veg',
        countryOfOrigin: 'India',
        imageUrls: [],
        submitForApproval: true,
      });
      pushToast({ tone: 'success', title: `SKU ${res.skuCode} created`, description: `Storage locked: ${res.storageCondition} • Status: ${res.approvalStatus}` });
      setCreateOpen(false);
      setName('');
      await load();
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Product blocked', ...(err instanceof Error ? { description: err.message } : {}) });
    }
  };

  const handleBulkImport = async () => {
    try {
      const rows = importJson
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const [rowName, rowMrp, rowPrice] = line.split(',').map((s) => s.trim());
          return {
            name: rowName,
            categoryId,
            mrp: Number(rowMrp),
            sellingPrice: Number(rowPrice),
          };
        });
      const rep = await bulkImportSellerProducts(rows);
      setImportReport(rep);
      pushToast({ tone: rep.failedCount > 0 ? 'warning' : 'success', title: `Imported ${rep.createdCount} of ${rep.totalRows} rows` });
      await load();
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Import failed', ...(err instanceof Error ? { description: err.message } : {}) });
    }
  };

  const columns: ColumnDef<SellerProductItem>[] = [
    { key: 'sku', header: 'SKU', render: (p) => <span className="wk-code-chip">{p.skuCode}</span> },
    { key: 'name', header: 'Product', render: (p) => `${p.name}${p.packSize ? ` (${p.packSize})` : ''}` },
    { key: 'cat', header: 'Category & Temp', render: (p) => `${p.categoryName ?? '—'} [${p.storageCondition.toUpperCase()}]` },
    { key: 'price', header: 'Price / MRP', render: (p) => `₹${p.sellingPrice ?? '—'} / ₹${p.mrp ?? '—'}` },
    { key: 'status', header: 'Approval', render: (p) => <StatusBadge tone={toneFor(p.approvalStatus)}>{p.approvalStatus}</StatusBadge> },
    {
      key: 'act',
      header: 'Store Assortment',
      render: (p) => (
        <Button size="sm" variant="secondary" onClick={() => { setListingProd(p); setListingPrice(String(p.sellingPrice ?? '')); }}>
          Manage Stores ({p.storeListings.filter((l) => l.isListed).length})
        </Button>
      ),
    },
  ];

  return (
    <AppShell
      title="Seller Product Catalogue"
      breadcrumbs={[{ label: 'Seller Portal' }, { label: 'Catalogue' }]}
      headerActions={
        <div className="wk-action-row">
          <Button variant="secondary" onClick={() => setImportOpen(true)}>Bulk CSV Import</Button>
          <Button variant="primary" onClick={() => setCreateOpen(true)}>+ Create Product</Button>
        </div>
      }
    >
      <div className="wk-stack-lg">
        <Card>
          <CardBody>
            <Input placeholder="Search SKU, name, brand, or EAN..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </CardBody>
        </Card>
        {loading ? (
          <LoadingState message="Loading product catalogue..." />
        ) : (
          <Card>
            <CardBody>
              {products.length === 0 ? (
                <EmptyState title="No products in catalogue" description="Create your first SKU or import a CSV batch." />
              ) : (
                <DataTable columns={columns} rows={products} getRowKey={(p) => p.id} />
              )}
            </CardBody>
          </Card>
        )}
      </div>

      <Drawer open={createOpen} onClose={() => setCreateOpen(false)} title="Create Product SKU">
        <div className="wk-stack-lg">
          <FormField id="sp-cat" label="Category (locks storage zone & expiry rules)" required>
            <Select
              id="sp-cat"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              options={(profile?.categories ?? []).map((c) => ({ value: c.id, label: `L${c.level} — ${c.name}` }))}
            />
          </FormField>
          {selectedCat ? (
            <Alert tone="info" title="Category-Locked Attributes (AC-2.03)">
              Storage Zone: <strong>{selectedCat.defaultZoneType ?? 'ambient'}</strong> • Expiry Tracking: <strong>{selectedCat.trackExpiry ? 'ON (Locked)' : 'Inherit'}</strong>
            </Alert>
          ) : null}
          <FormField id="sp-name" label="Product Name" required>
            <Input id="sp-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Fresh Mango Kulfi 100ml" />
          </FormField>
          <div className="wk-form-grid-2">
            <FormField id="sp-brand" label="Brand">
              <Input id="sp-brand" value={brand} onChange={(e) => setBrand(e.target.value)} />
            </FormField>
            <FormField id="sp-pack" label="Pack Size">
              <Input id="sp-pack" value={packSize} onChange={(e) => setPackSize(e.target.value)} />
            </FormField>
            <FormField id="sp-mrp" label="MRP (₹)" required>
              <Input id="sp-mrp" type="number" value={mrp} onChange={(e) => setMrp(e.target.value)} />
            </FormField>
            <FormField id="sp-price" label="Selling Price (₹ ≤ MRP)" required>
              <Input id="sp-price" type="number" value={sellingPrice} onChange={(e) => setSellingPrice(e.target.value)} />
            </FormField>
          </div>
          <FormField id="sp-ean" label="EAN / Barcode (auto-generated if blank)">
            <Input id="sp-ean" value={ean} onChange={(e) => setEan(e.target.value)} />
          </FormField>
          <Button variant="primary" disabled={!name.trim() || !categoryId} onClick={() => void handleCreate()}>
            Save & Submit Product
          </Button>
        </div>
      </Drawer>

      <Drawer open={Boolean(listingProd)} onClose={() => setListingProd(null)} title={listingProd ? `Dark Store Listing — ${listingProd.name}` : 'Store Listing'}>
        {listingProd ? (
          <div className="wk-stack-lg">
            <FormField id="sl-store" label="Target Dark Store">
              <Select
                id="sl-store"
                value={listingStoreId}
                onChange={(e) => setListingStoreId(e.target.value)}
                options={(profile?.allocatedStores ?? []).map((s) => ({ value: s.id, label: `${s.code} — ${s.name}` }))}
              />
            </FormField>
            <FormField id="sl-price" label={`Store Selling Price (MRP ₹${listingProd.mrp ?? '—'})`}>
              <Input id="sl-price" type="number" value={listingPrice} onChange={(e) => setListingPrice(e.target.value)} />
            </FormField>
            <div className="wk-action-row">
              <Button
                variant="primary"
                onClick={async () => {
                  try {
                    await upsertSellerStoreListing(listingProd.id, {
                      warehouseId: listingStoreId,
                      isListed: true,
                      storeSellingPrice: listingPrice ? Number(listingPrice) : null,
                    });
                    pushToast({ tone: 'success', title: 'Store listing enabled' });
                    setListingProd(null);
                    await load();
                  } catch (err) {
                    pushToast({ tone: 'danger', title: 'Listing error', ...(err instanceof Error ? { description: err.message } : {}) });
                  }
                }}
              >
                Enable in Store
              </Button>
              <Button
                variant="danger"
                onClick={async () => {
                  await upsertSellerStoreListing(listingProd.id, { warehouseId: listingStoreId, isListed: false });
                  pushToast({ tone: 'info', title: 'Listing switched off' });
                  setListingProd(null);
                  await load();
                }}
              >
                Switch Off
              </Button>
            </div>
          </div>
        ) : null}
      </Drawer>

      <Drawer open={importOpen} onClose={() => setImportOpen(false)} title="Bulk CSV Import (Partial Success)">
        <div className="wk-stack-lg">
          <p>Paste lines formatted as <code>Product Name, MRP, SellingPrice</code>:</p>
          <Textarea rows={6} value={importJson} onChange={(e) => setImportJson(e.target.value)} placeholder={'Farm Curd 400g, 50, 45\nBad Price Milk, 80, 95'} />
          <Button variant="primary" disabled={!importJson.trim() || !categoryId} onClick={() => void handleBulkImport()}>
            Run Bulk Import
          </Button>
          {importReport ? (
            <Alert tone={importReport.failedCount ? 'warning' : 'success'} title={`Created ${importReport.createdCount} drafts • ${importReport.failedCount} invalid row(s)`}>
              {importReport.errors.map((e) => (
                <div key={`${e.row}-${e.field}`}>Row {e.row} ({e.field}): {e.message}</div>
              ))}
            </Alert>
          ) : null}
        </div>
      </Drawer>
    </AppShell>
  );
}

// ============================================================================
// 3. ASNs & Receiving Slot Booking (FR-2.30 - FR-2.35, AC-2.05, AC-2.06)
// ============================================================================
export function SellerAsnPage() {
  const { pushToast } = useToast();
  const [profile, setProfile] = useState<SellerProfileResponse | null>(null);
  const [products, setProducts] = useState<SellerProductItem[]>([]);
  const [asns, setAsns] = useState<SellerAsnItem[]>([]);
  const [slots, setSlots] = useState<StoreReceivingSlot[]>([]);
  const [loading, setLoading] = useState(true);

  const [storeId, setStoreId] = useState('');
  const [expectedDate, setExpectedDate] = useState(new Date().toISOString().slice(0, 10));
  const [slotId, setSlotId] = useState('');
  const [productId, setProductId] = useState('');
  const [qty, setQty] = useState('50');
  const [batchNumber, setBatchNumber] = useState('BATCH-DEC-01');
  const [expiryDate, setExpiryDate] = useState('2027-02-01');
  const [vehicleNumber, setVehicleNumber] = useState('KA-03-AB-1234');
  const [driverName, setDriverName] = useState('Ramesh');
  const [driverPhone, setDriverPhone] = useState('9876543210');

  const loadSlots = useCallback(async (whId: string, date: string) => {
    if (!whId) return;
    try {
      const s = await listStoreSlotsForSeller(whId, date);
      setSlots(s);
      const firstOpen = s.find((sl) => !sl.isFull);
      setSlotId(firstOpen?.id ?? '');
    } catch {
      setSlots([]);
    }
  }, []);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const [prof, prods, a] = await Promise.all([getSellerProfile(), listSellerProducts(), listSellerAsns()]);
      setProfile(prof);
      setProducts(prods);
      setAsns(a);
      if (prof.allocatedStores[0] && !storeId) {
        setStoreId(prof.allocatedStores[0].id);
        await loadSlots(prof.allocatedStores[0].id, expectedDate);
      }
      if (prods[0] && !productId) setProductId(prods[0].id);
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Failed to load ASNs', ...(err instanceof Error ? { description: err.message } : {}) });
    } finally {
      setLoading(false);
    }
  }, [expectedDate, loadSlots, productId, storeId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleBookAsn = async () => {
    if (!storeId || !slotId || !productId) return;
    try {
      const res = await createSellerAsn({
        warehouseId: storeId,
        receivingSlotId: slotId,
        expectedDate,
        vehicleNumber,
        driverName,
        driverPhone,
        lines: [{ productId, quantity: Number(qty), batchNumber, expiryDate: expiryDate || undefined }],
      });
      pushToast({ tone: 'success', title: `ASN ${res.asnNumber} Scheduled`, description: 'Receiving slot reserved & QR code ready.' });
      await loadSlots(storeId, expectedDate);
      setAsns(await listSellerAsns());
    } catch (err) {
      pushToast({ tone: 'danger', title: 'ASN booking failed', ...(err instanceof Error ? { description: err.message } : {}) });
    }
  };

  return (
    <AppShell title="Inbound Shipments (ASNs) & Slot Booking" breadcrumbs={[{ label: 'Seller Portal' }, { label: 'ASNs & Slots' }]}>
      {loading ? (
        <LoadingState message="Loading ASNs & store slots..." />
      ) : (
        <div className="wk-stack-lg">
          <Card>
            <CardHeader title="Book Dark Store Delivery Slot & Generate ASN QR" description="Full receiving slots cannot be booked (AC-2.05)." />
            <CardBody>
              <div className="wk-stack-lg">
                <div className="wk-form-grid-3">
                  <FormField id="asn-store" label="Target Dark Store">
                    <Select
                      id="asn-store"
                      value={storeId}
                      onChange={(e) => {
                        setStoreId(e.target.value);
                        void loadSlots(e.target.value, expectedDate);
                      }}
                      options={(profile?.allocatedStores ?? []).map((s) => ({ value: s.id, label: `${s.code} — ${s.name}` }))}
                    />
                  </FormField>
                  <FormField id="asn-date" label="Expected Date">
                    <Input
                      id="asn-date"
                      type="date"
                      value={expectedDate}
                      onChange={(e) => {
                        setExpectedDate(e.target.value);
                        void loadSlots(storeId, e.target.value);
                      }}
                    />
                  </FormField>
                  <FormField id="asn-slot" label="Receiving Window">
                    <Select
                      id="asn-slot"
                      value={slotId}
                      onChange={(e) => setSlotId(e.target.value)}
                      options={
                        slots.length
                          ? slots.map((s) => ({
                              value: s.id,
                              label: `${s.slotLabel} — ${s.isFull ? 'FULL' : `${s.remainingAsns} left`}`,
                            }))
                          : [{ value: '', label: 'No slots configured for store' }]
                      }
                    />
                  </FormField>
                </div>
                <div className="wk-form-grid-3">
                  <FormField id="asn-prod" label="Product SKU">
                    <Select
                      id="asn-prod"
                      value={productId}
                      onChange={(e) => setProductId(e.target.value)}
                      options={products.map((p) => ({ value: p.id, label: `${p.skuCode} — ${p.name}` }))}
                    />
                  </FormField>
                  <FormField id="asn-qty" label="Quantity (Units)">
                    <Input id="asn-qty" type="number" value={qty} onChange={(e) => setQty(e.target.value)} />
                  </FormField>
                  <FormField id="asn-batch" label="Batch / Lot">
                    <Input id="asn-batch" value={batchNumber} onChange={(e) => setBatchNumber(e.target.value)} />
                  </FormField>
                  <FormField id="asn-exp" label="Expiry Date">
                    <Input id="asn-exp" type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} />
                  </FormField>
                  <FormField id="asn-veh" label="Vehicle Number">
                    <Input id="asn-veh" value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value)} />
                  </FormField>
                  <FormField id="asn-drv" label="Driver Name & Phone">
                    <Input id="asn-drv" value={`${driverName} (${driverPhone})`} onChange={(e) => setDriverName(e.target.value)} />
                  </FormField>
                </div>
                <Button variant="primary" disabled={!slotId || !productId} onClick={() => void handleBookAsn()}>
                  Schedule ASN & Generate QR
                </Button>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Scheduled ASNs" />
            <CardBody>
              {asns.length === 0 ? (
                <EmptyState title="No ASNs booked yet" description="Book a slot above to schedule stock delivery." />
              ) : (
                <DataTable
                  columns={[
                    { key: 'num', header: 'ASN #', render: (a) => <span className="wk-code-chip">{a.asnNumber}</span> },
                    { key: 'store', header: 'Store', render: (a) => a.warehouseCode },
                    { key: 'slot', header: 'Date & Window', render: (a) => `${a.expectedDate ?? '—'} • ${a.slotLabel ?? 'Walk-in'}` },
                    { key: 'status', header: 'Status', render: (a) => <StatusBadge tone={toneFor(a.sellerStatus)}>{a.sellerStatus}</StatusBadge> },
                    {
                      key: 'act',
                      header: 'Action',
                      render: (a) =>
                        a.sellerStatus === 'scheduled' ? (
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={async () => {
                              await cancelSellerAsn(a.id);
                              pushToast({ tone: 'info', title: `ASN ${a.asnNumber} cancelled` });
                              await load();
                            }}
                          >
                            Cancel
                          </Button>
                        ) : null,
                    },
                  ]}
                  rows={asns}
                  getRowKey={(a) => a.id}
                />
              )}
            </CardBody>
          </Card>
        </div>
      )}
    </AppShell>
  );
}

// ============================================================================
// 4. Seller Inventory, Expiry, Orders, Sales & Settlements
// ============================================================================
export function SellerFinanceSalesPage() {
  const { pushToast } = useToast();
  const [inventory, setInventory] = useState<SellerInventoryItem[]>([]);
  const [sales, setSales] = useState<SellerSalesData | null>(null);
  const [settlements, setSettlements] = useState<SellerSettlementItem[]>([]);
  const [disputeReason, setDisputeReason] = useState('');
  const [disputeTarget, setDisputeTarget] = useState<SellerSettlementItem | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const run = async () => {
      try {
        setLoading(true);
        const [inv, s, st] = await Promise.all([listSellerInventory(), getSellerSales(), listSellerSettlements()]);
        setInventory(inv);
        setSales(s);
        setSettlements(st);
      } catch (err) {
        pushToast({ tone: 'danger', title: 'Failed to load sales & stock', ...(err instanceof Error ? { description: err.message } : {}) });
      } finally {
        setLoading(false);
      }
    };
    void run();
  }, []);

  return (
    <AppShell title="Stock, Sales & Settlements" breadcrumbs={[{ label: 'Seller Portal' }, { label: 'Sales & Settlements' }]}>
      {loading ? (
        <LoadingState message="Loading seller stock & statements..." />
      ) : (
        <div className="wk-stack-lg">
          <Card>
            <CardHeader title="Stock Across Dark Stores & Expiry Report" />
            <CardBody>
              {inventory.length === 0 ? (
                <EmptyState title="No store stock yet" description="Book an ASN to replenish dark stores." />
              ) : (
                <DataTable
                  columns={[
                    { key: 'store', header: 'Store', render: (r) => r.warehouseCode },
                    { key: 'sku', header: 'SKU', render: (r) => `${r.skuCode} — ${r.productName}` },
                    { key: 'batch', header: 'Batch / Expiry', render: (r) => `${r.batchNumber ?? '—'} • ${r.expiryDate ?? 'N/A'}` },
                    { key: 'qty', header: 'Avail / OnHand', render: (r) => `${r.availableQty} / ${r.onHandQty}` },
                    { key: 'state', header: 'State', render: (r) => <StatusBadge tone={toneFor(r.stockState)}>{r.stockState}</StatusBadge> },
                  ]}
                  rows={inventory}
                  getRowKey={(r) => `${r.warehouseId}-${r.productId}-${r.batchNumber}-${r.stockState}`}
                />
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Order Lines (Buyer PII Masked per FR-2.43)" description={`Total Units: ${sales?.summary.totalUnits ?? 0} • Commission Deducted: ₹${sales?.summary.commissionInr ?? 0}`} />
            <CardBody>
              {!sales?.lines.length ? (
                <EmptyState title="No orders yet" description="Orders containing your SKUs appear here with commission breakdown." />
              ) : (
                <DataTable
                  columns={[
                    { key: 'ord', header: 'Order #', render: (l) => l.orderNumber },
                    { key: 'store', header: 'Store', render: (l) => l.storeCode },
                    { key: 'sku', header: 'SKU', render: (l) => `${l.skuCode} x ${l.qtyOrdered}` },
                    { key: 'comm', header: 'Commission', render: (l) => `${l.commissionPct}% (₹${l.commissionAmountInr})` },
                    { key: 'st', header: 'Status', render: (l) => <StatusBadge tone={toneFor(l.orderStatus)}>{l.orderStatus}</StatusBadge> },
                  ]}
                  rows={sales.lines}
                  getRowKey={(l) => l.id}
                />
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Settlement Statements" />
            <CardBody>
              {settlements.length === 0 ? (
                <EmptyState title="No settlement cycles yet" description="Weekly settlement payouts appear here once orders deliver." />
              ) : (
                <DataTable
                  columns={[
                    { key: 'num', header: 'Statement #', render: (s) => s.settlementNumber },
                    { key: 'cycle', header: 'Cycle', render: (s) => `${s.cycleStart} → ${s.cycleEnd}` },
                    { key: 'net', header: 'Net Payout', render: (s) => `₹${s.netPayoutInr.toFixed(2)}` },
                    { key: 'st', header: 'Status', render: (s) => <StatusBadge tone={toneFor(s.status)}>{s.status}</StatusBadge> },
                    { key: 'act', header: 'Dispute', render: (s) => <Button size="sm" variant="secondary" onClick={() => setDisputeTarget(s)}>Raise Dispute</Button> },
                  ]}
                  rows={settlements}
                  getRowKey={(s) => s.id}
                />
              )}
            </CardBody>
          </Card>
        </div>
      )}

      <Drawer open={Boolean(disputeTarget)} onClose={() => setDisputeTarget(null)} title="Raise Settlement Dispute">
        <div className="wk-stack-lg">
          <FormField id="sd-reason" label="Dispute Description (min 10 chars)" required>
            <Textarea id="sd-reason" rows={3} value={disputeReason} onChange={(e) => setDisputeReason(e.target.value)} />
          </FormField>
          <Button
            variant="primary"
            disabled={disputeReason.trim().length < 10}
            onClick={async () => {
              if (!disputeTarget) return;
              await raiseSellerDispute(disputeTarget.id, disputeReason.trim());
              pushToast({ tone: 'success', title: 'Dispute submitted to Finance' });
              setDisputeReason('');
              setDisputeTarget(null);
            }}
          >
            Submit Dispute
          </Button>
        </div>
      </Drawer>
    </AppShell>
  );
}

// ============================================================================
// 5. Seller Team & KYC Profile
// ============================================================================
export function SellerTeamProfilePage() {
  const { pushToast } = useToast();
  const [profile, setProfile] = useState<SellerProfileResponse | null>(null);
  const [team, setTeam] = useState<SellerTeamMember[]>([]);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'catalogue_manager' | 'inventory_manager' | 'finance_viewer'>('catalogue_manager');

  const load = useCallback(async () => {
    const [p, t] = await Promise.all([getSellerProfile(), listSellerTeam()]);
    setProfile(p);
    setTeam(t);
  }, []);

  useEffect(() => {
    void load().catch(() => {});
  }, [load]);

  return (
    <AppShell title="Seller Team & KYC Profile" breadcrumbs={[{ label: 'Seller Portal' }, { label: 'Team & Profile' }]}>
      <div className="wk-stack-lg">
        {profile ? (
          <Card>
            <CardHeader title={profile.seller.legalName} description={`Seller Code: ${profile.seller.code}`} />
            <CardBody>
              <div className="wk-form-grid-3">
                <div><strong>GSTIN:</strong> {profile.seller.gstin ?? '—'}</div>
                <div><strong>Bank Account:</strong> {profile.seller.bankAccountMasked ?? 'Pending'} ({profile.seller.ifsc ?? '—'})</div>
                <div><strong>Trusted Auto-Live:</strong> {profile.seller.isTrusted ? 'Enabled' : 'Standard Review'}</div>
              </div>
            </CardBody>
          </Card>
        ) : null}

        <Card>
          <CardHeader title="Team Members (Seller Staff)" />
          <CardBody>
            <div className="wk-stack-lg">
              <div className="wk-form-grid-3">
                <Input placeholder="Full Name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
                <Input placeholder="staff@seller.com" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                <Select
                  value={role}
                  onChange={(e) => setRole(e.target.value as typeof role)}
                  options={[
                    { value: 'catalogue_manager', label: 'Catalogue Manager' },
                    { value: 'inventory_manager', label: 'Inventory Manager' },
                    { value: 'finance_viewer', label: 'Finance Viewer' },
                  ]}
                />
              </div>
              <Button
                variant="primary"
                disabled={!fullName.trim() || !email.trim()}
                onClick={async () => {
                  try {
                    await addSellerTeamMember({ fullName, email, teamRole: role });
                    pushToast({ tone: 'success', title: 'Seller staff member added' });
                    setFullName('');
                    setEmail('');
                    await load();
                  } catch (err) {
                    pushToast({ tone: 'danger', title: 'Failed', ...(err instanceof Error ? { description: err.message } : {}) });
                  }
                }}
              >
                + Add Team Member
              </Button>
              <DataTable
                columns={[
                  { key: 'name', header: 'Name', render: (m) => m.fullName },
                  { key: 'email', header: 'Email', render: (m) => m.email },
                  { key: 'role', header: 'Role', render: (m) => m.portalRole },
                ]}
                rows={team}
                getRowKey={(m) => m.id}
              />
            </div>
          </CardBody>
        </Card>
      </div>
    </AppShell>
  );
}

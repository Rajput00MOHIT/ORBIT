import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import type {
  Category,
  DarkStoreSummary,
  EffectiveCategorySettings,
  StorageUnitType,
  ZoneType,
} from '@ops/contracts';
import {
  Alert,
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
  Select,
  StatusBadge,
  Textarea,
  useToast,
  type ColumnDef,
} from '@ops/ui';
import { AppShell } from '../../layouts/AppShell.js';
import {
  acceptSellerContract,
  actOnMdaBuyer,
  cloneDarkStore,
  createCategory,
  createSellerCommissionContract,
  createSellerInvite,
  createStorageUnitType,
  createZoneType,
  deleteCategory,
  generateStoreLocationLabels,
  listCategoriesFlat,
  listCategoryTree,
  listCommissionDefaults,
  listDarkStores,
  listMdaBuyers,
  listSellerCommissionContracts,
  listSellerInvites,
  listSellerReviewQueue,
  listStorageUnitTypes,
  listWaitlist,
  listZoneTypes,
  resendSellerInvite,
  reviewSellerApplication,
  updateCommissionDefaults,
  type CategoryTreeNode,
  type CommissionDefaultEntry,
  type CreatedSellerInvite,
  type MdaBuyerSummary,
  type SellerCommissionContract,
  type SellerInviteSummary,
  type SellerReviewQueueItem,
  type WaitlistData,
} from '../../services/masterDataClient.js';

function statusTone(status: string): 'success' | 'warning' | 'danger' | 'neutral' {
  if (status === 'active' || status === 'approved') return 'success';
  if (
    status === 'draft' ||
    status === 'invited' ||
    status === 'submitted' ||
    status === 'under_review' ||
    status === 'changes_requested'
  ) {
    return 'warning';
  }
  if (status === 'blocked' || status === 'rejected' || status === 'expired') return 'danger';
  return 'neutral';
}

// ============================================================================
// 1. Dark Stores Directory
// ============================================================================
export function MasterDataStoresPage() {
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const [stores, setStores] = useState<DarkStoreSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [cloneSource, setCloneSource] = useState<DarkStoreSummary | null>(null);
  const [cloneCode, setCloneCode] = useState('');
  const [cloneName, setCloneName] = useState('');

  const [labelsStore, setLabelsStore] = useState<DarkStoreSummary | null>(null);
  const [labelsData, setLabelsData] = useState<
    Array<{ locationId: string; locationCode: string; zoneCode: string; size: string }>
  >([]);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await listDarkStores({
        page: 1,
        pageSize: 50,
        status: statusFilter || undefined,
        search: search || undefined,
      });
      setStores(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dark stores.');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleClone = async () => {
    if (!cloneSource) return;
    try {
      const cloned = await cloneDarkStore(cloneSource.id, { code: cloneCode, name: cloneName });
      pushToast({ tone: 'success', title: 'Dark store cloned as draft', description: cloned.code });
      setCloneSource(null);
      await load();
      navigate(`/master-data/stores/wizard?storeId=${cloned.id}`);
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Clone failed', ...(err instanceof Error ? { description: err.message } : {}) });
    }
  };

  const openLabels = async (store: DarkStoreSummary) => {
    setLabelsStore(store);
    try {
      const res = await generateStoreLocationLabels(store.id, { limit: 100 });
      setLabelsData(res.labels);
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Failed to generate labels', ...(err instanceof Error ? { description: err.message } : {}) });
    }
  };

  const columns: ColumnDef<DarkStoreSummary>[] = [
    { key: 'code', header: 'Store Code', render: (s) => <span className="wk-code-chip">{s.code}</span> },
    { key: 'name', header: 'Name', render: (s) => `${s.name} (${s.city})` },
    { key: 'status', header: 'Status', render: (s) => <StatusBadge tone={statusTone(s.status)}>{s.status}</StatusBadge> },
    { key: 'sla', header: 'SLA', render: (s) => `${s.slaMinutes} min` },
    { key: 'topology', header: 'Topology', render: (s) => `${s.zoneCount} zones / ${s.bayCount} bays / ${s.locationCount} bins` },
    {
      key: 'actions',
      header: 'Actions',
      render: (s) => (
        <div className="wk-action-row">
          <Button size="sm" variant="secondary" onClick={() => navigate(`/master-data/stores/wizard?storeId=${s.id}`)}>
            Wizard
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setCloneSource(s);
              setCloneCode(`${s.code}-CLONE`);
              setCloneName(`${s.name} (Clone)`);
            }}
          >
            Clone
          </Button>
          <Button size="sm" variant="secondary" onClick={() => void openLabels(s)}>
            Bin Labels
          </Button>
        </div>
      ),
    },
  ];

  return (
    <AppShell
      title="Dark Store Fleet & Topology"
      breadcrumbs={[{ label: 'Master Data Admin' }, { label: 'Dark Stores' }]}
      headerActions={
        <Button variant="primary" onClick={() => navigate('/master-data/stores/wizard')}>
          + New Dark Store Wizard
        </Button>
      }
    >
      <div className="wk-stack-lg">
        <div className="wk-kpi-grid">
          <Card>
            <CardBody>
              <div className="wk-kpi-head"><span>Total Dark Stores</span></div>
              <div className="wk-kpi-value">{stores.length}</div>
            </CardBody>
          </Card>
          <Card>
            <CardBody>
              <div className="wk-kpi-head"><span>Active Stores</span></div>
              <div className="wk-kpi-value wk-kpi-value--success">
                {stores.filter((s) => s.status === 'active').length}
              </div>
            </CardBody>
          </Card>
          <Card>
            <CardBody>
              <div className="wk-kpi-head"><span>Draft Onboarding</span></div>
              <div className="wk-kpi-value wk-kpi-value--warning">
                {stores.filter((s) => s.status === 'draft').length}
              </div>
            </CardBody>
          </Card>
        </div>

        <Card>
          <CardBody>
            <div className="ops-filter-bar">
              <div className="ops-field ops-filter-bar__wide">
                <label className="ops-field-label" htmlFor="store-search">Search Dark Stores</label>
                <Input id="store-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Code, name, or city..." />
              </div>
              <div className="ops-field">
                <label className="ops-field-label" htmlFor="store-status">Status</label>
                <Select
                  id="store-status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  options={[
                    { value: '', label: 'All Statuses' },
                    { value: 'draft', label: 'Draft' },
                    { value: 'active', label: 'Active' },
                    { value: 'paused', label: 'Paused' },
                  ]}
                />
              </div>
            </div>
          </CardBody>
        </Card>

        {loading ? (
          <LoadingState message="Loading dark stores..." />
        ) : error ? (
          <ErrorState title="Failed to load dark stores" description={error} actionLabel="Retry" onAction={() => void load()} />
        ) : stores.length === 0 ? (
          <EmptyState title="No dark stores found" description="Launch the 9-step Dark Store Creation Wizard to configure your first store." />
        ) : (
          <Card>
            <CardBody>
              <DataTable columns={columns} rows={stores} getRowKey={(r) => r.id} />
            </CardBody>
          </Card>
        )}
      </div>

      <Drawer open={Boolean(cloneSource)} onClose={() => setCloneSource(null)} title={cloneSource ? `Clone Store — ${cloneSource.code}` : 'Clone Store'}>
        <div className="wk-stack-lg">
          <FormField id="cl-code" label="New Store Code" required>
            <Input id="cl-code" value={cloneCode} onChange={(e) => setCloneCode(e.target.value.toUpperCase())} />
          </FormField>
          <FormField id="cl-name" label="New Store Name" required>
            <Input id="cl-name" value={cloneName} onChange={(e) => setCloneName(e.target.value)} />
          </FormField>
          <Button variant="primary" disabled={!cloneCode.trim() || !cloneName.trim()} onClick={() => void handleClone()}>
            Create Cloned Draft Store
          </Button>
        </div>
      </Drawer>

      <Drawer open={Boolean(labelsStore)} onClose={() => setLabelsStore(null)} title={labelsStore ? `50x25mm Bin Labels — ${labelsStore.code}` : 'Bin Labels'}>
        {labelsData.length === 0 ? (
          <EmptyState title="No active bin locations" description="Generate bin locations in Step 6 of the Store Wizard first." />
        ) : (
          <div className="wk-stack-lg">
            <Alert tone="info" title={`${labelsData.length} bin labels ready for thermal print`}>
              Format: 50x25mm Code-128 + QR Sticker Batch
            </Alert>
            <div className="wk-badge-row">
              {labelsData.map((l) => (
                <span key={l.locationId} className="wk-code-chip">{l.locationCode}</span>
              ))}
            </div>
          </div>
        )}
      </Drawer>
    </AppShell>
  );
}

// ============================================================================
// 2. Categories & Commission Defaults Page
// ============================================================================
export function MasterDataCategoriesPage() {
  const { pushToast } = useToast();
  const [tree, setTree] = useState<CategoryTreeNode[]>([]);
  const [flat, setFlat] = useState<Category[]>([]);
  const [defaults, setDefaults] = useState<CommissionDefaultEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedEffective, setSelectedEffective] = useState<{ cat: Category; eff: EffectiveCategorySettings } | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [newParentId, setNewParentId] = useState('');
  const [newName, setNewName] = useState('');
  const [newZoneType, setNewZoneType] = useState('ambient');
  const [newNearExpiry, setNewNearExpiry] = useState('7');
  const [newGst, setNewGst] = useState('5');
  const [draftCommission, setDraftCommission] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const [t, f, defs] = await Promise.all([listCategoryTree(), listCategoriesFlat(), listCommissionDefaults()]);
      setTree(t);
      setFlat(f);
      setDefaults(defs);
      const map: Record<string, string> = {};
      for (const d of defs) {
        map[d.categoryId] = d.commissionPct !== null ? String(d.commissionPct) : '';
      }
      setDraftCommission(map);
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Failed to load categories', ...(err instanceof Error ? { description: err.message } : {}) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreateCategory = async () => {
    try {
      await createCategory({
        parentId: newParentId || null,
        name: newName,
        defaultZoneType: newZoneType || null,
        nearExpiryDays: newNearExpiry ? Number(newNearExpiry) : null,
        gstRate: newGst ? Number(newGst) : null,
        sortOrder: 0,
      });
      pushToast({ tone: 'success', title: 'Category created' });
      setCreateOpen(false);
      setNewName('');
      await load();
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Failed to create category', ...(err instanceof Error ? { description: err.message } : {}) });
    }
  };

  const handleDeleteCategory = async (cat: Category) => {
    try {
      await deleteCategory(cat.id);
      pushToast({ tone: 'success', title: 'Category deleted', description: cat.name });
      await load();
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Cannot delete category', ...(err instanceof Error ? { description: err.message } : {}) });
    }
  };

  const handleSaveDefaults = async () => {
    const items = Object.entries(draftCommission)
      .filter(([, val]) => val.trim() !== '')
      .map(([categoryId, val]) => ({ categoryId, commissionPct: Number(val) }));
    try {
      await updateCommissionDefaults(items);
      pushToast({ tone: 'success', title: 'Platform commission defaults saved' });
      await load();
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Invalid commission values', ...(err instanceof Error ? { description: err.message } : {}) });
    }
  };

  const renderTreeRows = (nodes: CategoryTreeNode[]): ReactNode[] => {
    const rows: ReactNode[] = [];
    for (const node of nodes) {
      const cls =
        node.level === 2 ? 'wk-tree-row wk-tree-row--lvl2' : node.level === 3 ? 'wk-tree-row wk-tree-row--lvl3' : 'wk-tree-row';
      rows.push(
        <div key={node.id} className={cls}>
          <div>
            <strong>L{node.level} • {node.name}</strong>{' '}
            <span className="wk-code-chip">{node.slug}</span>{' '}
            <StatusBadge tone="neutral">{node.effective.defaultZoneType}</StatusBadge>
          </div>
          <div className="wk-action-row">
            <Button size="sm" variant="secondary" onClick={() => setSelectedEffective({ cat: node, eff: node.effective })}>
              Effective Rules
            </Button>
            <Button size="sm" variant="danger" onClick={() => void handleDeleteCategory(node)}>
              Delete
            </Button>
          </div>
        </div>,
      );
      if (node.children.length > 0) {
        rows.push(...renderTreeRows(node.children));
      }
    }
    return rows;
  };

  return (
    <AppShell
      title="Category Master & Commission Defaults"
      breadcrumbs={[{ label: 'Master Data Admin' }, { label: 'Categories & Commissions' }]}
      headerActions={
        <Button variant="primary" onClick={() => setCreateOpen(true)}>
          + Add Category
        </Button>
      }
    >
      {loading ? (
        <LoadingState message="Loading 3-level category tree..." />
      ) : (
        <div className="wk-stack-lg">
          <Card>
            <CardHeader
              title="3-Level Category Hierarchy"
              description="L2 & L3 inherit zone, expiry, returnability, GST, and sticker settings unless overridden."
            />
            <CardBody>{tree.length === 0 ? <EmptyState title="No categories" description="Add top-level categories." /> : renderTreeRows(tree)}</CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Platform Commission Defaults (0% – 50%)"
              description="Fallback commission % applied when a seller has no category-level contract override."
              actions={
                <Button variant="primary" size="sm" onClick={() => void handleSaveDefaults()}>
                  Save Commission Table
                </Button>
              }
            />
            <CardBody>
              <DataTable
                columns={[
                  { key: 'name', header: 'Category', render: (d) => `L${d.categoryLevel} • ${d.categoryName}` },
                  {
                    key: 'pct',
                    header: 'Default Commission %',
                    render: (d) => (
                      <Input
                        type="number"
                        step="0.25"
                        value={draftCommission[d.categoryId] ?? ''}
                        onChange={(e) => setDraftCommission({ ...draftCommission, [d.categoryId]: e.target.value })}
                        placeholder="e.g. 12.00"
                      />
                    ),
                  },
                  { key: 'eff', header: 'Effective From', render: (d) => d.effectiveFrom ?? 'Immediate' },
                ]}
                rows={defaults}
                getRowKey={(d) => d.categoryId}
              />
            </CardBody>
          </Card>
        </div>
      )}

      <Drawer open={createOpen} onClose={() => setCreateOpen(false)} title="Create Category Node">
        <div className="wk-stack-lg">
          <FormField id="cat-parent" label="Parent Category (leave blank for Level 1)">
            <Select
              id="cat-parent"
              value={newParentId}
              onChange={(e) => setNewParentId(e.target.value)}
              options={[
                { value: '', label: '-- Root (Level 1) --' },
                ...flat.filter((c) => c.level < 3).map((c) => ({ value: c.id, label: `L${c.level} — ${c.name}` })),
              ]}
            />
          </FormField>
          <FormField id="cat-name" label="Category Name" required>
            <Input id="cat-name" value={newName} onChange={(e) => setNewName(e.target.value)} />
          </FormField>
          <FormField id="cat-zone" label="Default Zone Type">
            <Select
              id="cat-zone"
              value={newZoneType}
              onChange={(e) => setNewZoneType(e.target.value)}
              options={[
                { value: '', label: 'Inherit from parent' },
                { value: 'ambient', label: 'Ambient' },
                { value: 'chilled', label: 'Chilled' },
                { value: 'frozen', label: 'Frozen' },
                { value: 'fresh_produce', label: 'Fresh Produce' },
              ]}
            />
          </FormField>
          <div className="wk-form-grid-2">
            <FormField id="cat-exp" label="Near Expiry Days">
              <Input id="cat-exp" type="number" value={newNearExpiry} onChange={(e) => setNewNearExpiry(e.target.value)} />
            </FormField>
            <FormField id="cat-gst" label="GST %">
              <Input id="cat-gst" type="number" value={newGst} onChange={(e) => setNewGst(e.target.value)} />
            </FormField>
          </div>
          <Button variant="primary" disabled={!newName.trim()} onClick={() => void handleCreateCategory()}>
            Create Category
          </Button>
        </div>
      </Drawer>

      <Drawer
        open={Boolean(selectedEffective)}
        onClose={() => setSelectedEffective(null)}
        title={selectedEffective ? `Effective Settings — ${selectedEffective.cat.name}` : 'Effective Settings'}
      >
        {selectedEffective ? (
          <div className="wk-stack-lg">
            <p><strong>Resolved Zone Type:</strong> {selectedEffective.eff.defaultZoneType}</p>
            <p><strong>Track Expiry:</strong> {selectedEffective.eff.trackExpiry ? 'Yes' : 'No'}</p>
            <p><strong>Near Expiry Alert:</strong> {selectedEffective.eff.nearExpiryDays} day(s)</p>
            <p><strong>Returnable:</strong> {selectedEffective.eff.returnable ? `Yes (${selectedEffective.eff.returnWindowHours}h)` : 'Non-returnable'}</p>
            <p><strong>GST Rate:</strong> {selectedEffective.eff.gstRate}% (HSN {selectedEffective.eff.hsnCode ?? 'Inherit/Unset'})</p>
            <p><strong>Sticker Mode:</strong> {selectedEffective.eff.stickerMode}</p>
          </div>
        ) : null}
      </Drawer>
    </AppShell>
  );
}

// ============================================================================
// 3. Zone Types & Storage Unit Types Masters Page
// ============================================================================
export function MasterDataTypesPage() {
  const { pushToast } = useToast();
  const [zoneTypes, setZoneTypes] = useState<ZoneType[]>([]);
  const [unitTypes, setUnitTypes] = useState<StorageUnitType[]>([]);
  const [loading, setLoading] = useState(true);

  const [ztCode, setZtCode] = useState('');
  const [ztName, setZtName] = useState('');
  const [utCode, setUtCode] = useState('');
  const [utName, setUtName] = useState('');

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const [z, u] = await Promise.all([listZoneTypes(), listStorageUnitTypes()]);
      setZoneTypes(z);
      setUnitTypes(u);
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Failed to load masters', ...(err instanceof Error ? { description: err.message } : {}) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <AppShell title="Zone Types & Storage Unit Types" breadcrumbs={[{ label: 'Master Data Admin' }, { label: 'Zone & Unit Masters' }]}>
      {loading ? (
        <LoadingState message="Loading masters..." />
      ) : (
        <div className="wk-stack-lg">
          <Card>
            <CardHeader title="Zone Types Master" description="Reusable dark store zone classifications and temperature constraints." />
            <CardBody>
              <div className="wk-stack-lg">
                <div className="wk-action-row">
                  <Input value={ztCode} onChange={(e) => setZtCode(e.target.value.toLowerCase())} placeholder="code e.g. pharma_cool" />
                  <Input value={ztName} onChange={(e) => setZtName(e.target.value)} placeholder="Display Name" />
                  <Button
                    variant="primary"
                    disabled={!ztCode.trim() || !ztName.trim()}
                    onClick={async () => {
                      try {
                        await createZoneType({ code: ztCode.trim(), name: ztName.trim(), requiresTemp: false });
                        pushToast({ tone: 'success', title: 'Zone type added' });
                        setZtCode('');
                        setZtName('');
                        await load();
                      } catch (err) {
                        pushToast({ tone: 'danger', title: 'Failed', ...(err instanceof Error ? { description: err.message } : {}) });
                      }
                    }}
                  >
                    + Add Zone Type
                  </Button>
                </div>
                <DataTable
                  columns={[
                    { key: 'code', header: 'Code', render: (z) => <span className="wk-code-chip">{z.code}</span> },
                    { key: 'name', header: 'Name', render: (z) => z.name },
                    { key: 'temp', header: 'Temp Range', render: (z) => (z.requiresTemp ? `${z.defaultTempMinC}°C to ${z.defaultTempMaxC}°C` : 'Ambient / N/A') },
                  ]}
                  rows={zoneTypes}
                  getRowKey={(z) => z.code}
                />
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Storage Unit Types Master" description="Rack, shelf, crate, pallet, freezer chest, and chiller door templates." />
            <CardBody>
              <div className="wk-stack-lg">
                <div className="wk-action-row">
                  <Input value={utCode} onChange={(e) => setUtCode(e.target.value.toLowerCase())} placeholder="code e.g. cold_bin" />
                  <Input value={utName} onChange={(e) => setUtName(e.target.value)} placeholder="Display Name" />
                  <Button
                    variant="primary"
                    disabled={!utCode.trim() || !utName.trim()}
                    onClick={async () => {
                      try {
                        await createStorageUnitType({
                          code: utCode.trim(),
                          name: utName.trim(),
                          defaultLevels: 4,
                          defaultSlotsPerLevel: 4,
                          defaultLengthCm: 100,
                          defaultWidthCm: 50,
                          defaultHeightCm: 40,
                          defaultMaxWeightKg: 40,
                        });
                        pushToast({ tone: 'success', title: 'Storage unit type added' });
                        setUtCode('');
                        setUtName('');
                        await load();
                      } catch (err) {
                        pushToast({ tone: 'danger', title: 'Failed', ...(err instanceof Error ? { description: err.message } : {}) });
                      }
                    }}
                  >
                    + Add Unit Type
                  </Button>
                </div>
                <DataTable
                  columns={[
                    { key: 'code', header: 'Code', render: (u) => <span className="wk-code-chip">{u.code}</span> },
                    { key: 'name', header: 'Name', render: (u) => u.name },
                    { key: 'grid', header: 'Default Grid', render: (u) => `${u.defaultLevels} levels x ${u.defaultSlotsPerLevel} slots` },
                    { key: 'wt', header: 'Max Weight', render: (u) => `${u.defaultMaxWeightKg} kg` },
                  ]}
                  rows={unitTypes}
                  getRowKey={(u) => u.code}
                />
              </div>
            </CardBody>
          </Card>
        </div>
      )}
    </AppShell>
  );
}

// ============================================================================
// 4. Seller Invites Pipeline Page
// ============================================================================
export function MasterDataSellerInvitesPage() {
  const { pushToast } = useToast();
  const [invites, setInvites] = useState<SellerInviteSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [lastCreated, setLastCreated] = useState<CreatedSellerInvite | null>(null);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setInvites(await listSellerInvites());
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Failed to load seller invites', ...(err instanceof Error ? { description: err.message } : {}) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreateInvite = async () => {
    try {
      const created = await createSellerInvite({
        companyName: companyName.trim() || undefined,
        contactName: contactName.trim() || undefined,
        email: email.trim() || undefined,
        phone: phone.trim() || undefined,
        expiryDays: 7,
      });
      setLastCreated(created);
      setCompanyName('');
      setContactName('');
      setEmail('');
      setPhone('');
      pushToast({ tone: 'success', title: 'Seller invite issued', description: created.inviteCode });
      await load();
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Failed to create invite', ...(err instanceof Error ? { description: err.message } : {}) });
    }
  };

  return (
    <AppShell title="Seller Onboarding Invites" breadcrumbs={[{ label: 'Master Data Admin' }, { label: 'Seller Invites' }]}>
      <div className="wk-stack-lg">
        <Card>
          <CardHeader title="Issue Single-Use Seller Invite (7-Day Expiry)" description="Generate a secure onboarding link with optional company prefill (FR-1.30)." />
          <CardBody>
            <div className="wk-stack-lg">
              <div className="wk-form-grid-2">
                <FormField id="inv-co" label="Company Name">
                  <Input id="inv-co" value={companyName} onChange={(e) => setCompanyName(e.target.value)} placeholder="FreshFoods Pvt Ltd" />
                </FormField>
                <FormField id="inv-cnt" label="Primary Contact">
                  <Input id="inv-cnt" value={contactName} onChange={(e) => setContactName(e.target.value)} />
                </FormField>
                <FormField id="inv-email" label="Email">
                  <Input id="inv-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                </FormField>
                <FormField id="inv-phone" label="Phone">
                  <Input id="inv-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
                </FormField>
              </div>
              <Button variant="primary" onClick={() => void handleCreateInvite()}>
                Generate Invite Link
              </Button>
              {lastCreated ? (
                <Alert tone="success" title={`Invite Ready: ${lastCreated.inviteCode}`}>
                  <p>Share onboarding link: <span className="wk-code-chip">{lastCreated.inviteUrl}</span></p>
                </Alert>
              ) : null}
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Invitation Pipeline" />
          <CardBody>
            {loading ? (
              <LoadingState message="Loading invites..." />
            ) : invites.length === 0 ? (
              <EmptyState title="No seller invites issued yet" description="Use the form above to generate an onboarding link." />
            ) : (
              <DataTable
                columns={[
                  { key: 'code', header: 'Code', render: (i) => <span className="wk-code-chip">{i.inviteCode}</span> },
                  { key: 'company', header: 'Company', render: (i) => i.companyName ?? 'Unassigned' },
                  { key: 'email', header: 'Email', render: (i) => i.email ?? '—' },
                  { key: 'status', header: 'Status', render: (i) => <StatusBadge tone={statusTone(i.status)}>{i.status}</StatusBadge> },
                  { key: 'exp', header: 'Expires', render: (i) => new Date(i.expiresAt).toLocaleDateString() },
                  {
                    key: 'act',
                    header: 'Action',
                    render: (i) => (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={async () => {
                          const resent = await resendSellerInvite(i.id);
                          setLastCreated(resent);
                          pushToast({ tone: 'success', title: 'Fresh invite token generated' });
                          await load();
                        }}
                      >
                        Resend
                      </Button>
                    ),
                  },
                ]}
                rows={invites}
                getRowKey={(i) => i.id}
              />
            )}
          </CardBody>
        </Card>
      </div>
    </AppShell>
  );
}

// ============================================================================
// 5. Seller Review Queue & Versioned Commission Contracts Page
// ============================================================================
export function MasterDataSellerReviewPage() {
  const { pushToast } = useToast();
  const [sellers, setSellers] = useState<SellerReviewQueueItem[]>([]);
  const [stores, setStores] = useState<DarkStoreSummary[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<SellerReviewQueueItem | null>(null);
  const [contracts, setContracts] = useState<SellerCommissionContract[]>([]);

  const [reason, setReason] = useState('');
  const [approvedStoreId, setApprovedStoreId] = useState('');

  const [effDate, setEffDate] = useState(new Date().toISOString().slice(0, 10));
  const [rateCatId, setRateCatId] = useState('');
  const [ratePct, setRatePct] = useState('12');

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const [queue, stRes, cats] = await Promise.all([
        listSellerReviewQueue(),
        listDarkStores({ page: 1, pageSize: 50, status: 'active' }),
        listCategoriesFlat(),
      ]);
      setSellers(queue);
      setStores(stRes.items);
      setCategories(cats);
      if (stRes.items[0]) setApprovedStoreId(stRes.items[0].id);
      if (cats[0]) setRateCatId(cats[0].id);
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Failed to load seller review queue', ...(err instanceof Error ? { description: err.message } : {}) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const openSellerDrawer = async (seller: SellerReviewQueueItem) => {
    setSelected(seller);
    try {
      setContracts(await listSellerCommissionContracts(seller.id));
    } catch {
      setContracts([]);
    }
  };

  const handleDecision = async (decision: 'approve' | 'reject' | 'request_changes') => {
    if (!selected) return;
    try {
      await reviewSellerApplication(selected.id, {
        decision,
        reason: reason.trim() || undefined,
        approvedStoreIds: decision === 'approve' && approvedStoreId ? [approvedStoreId] : undefined,
      });
      pushToast({ tone: 'success', title: `Seller ${decision}`, description: selected.name });
      setReason('');
      setSelected(null);
      await load();
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Review action failed', ...(err instanceof Error ? { description: err.message } : {}) });
    }
  };

  const handleAddContract = async () => {
    if (!selected || !rateCatId) return;
    try {
      await createSellerCommissionContract(selected.id, {
        effectiveDate: effDate,
        autoRenew: true,
        payoutCycle: 'weekly',
        paymentTermsDays: 2,
        rates: [{ categoryId: rateCatId, commissionPct: Number(ratePct) }],
        fees: [],
        activateImmediately: false,
      });
      pushToast({ tone: 'success', title: 'Commission contract version created' });
      setContracts(await listSellerCommissionContracts(selected.id));
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Contract creation failed', ...(err instanceof Error ? { description: err.message } : {}) });
    }
  };

  return (
    <AppShell title="Seller Review Queue & Contracts" breadcrumbs={[{ label: 'Master Data Admin' }, { label: 'Seller Review' }]}>
      {loading ? (
        <LoadingState message="Loading seller review queue..." />
      ) : (
        <Card>
          <CardHeader title="Seller Applications & Onboarding Status" />
          <CardBody>
            {sellers.length === 0 ? (
              <EmptyState title="No sellers in queue" description="Submitted seller applications will appear here." />
            ) : (
              <DataTable
                columns={[
                  { key: 'code', header: 'Code', render: (s) => <span className="wk-code-chip">{s.code}</span> },
                  { key: 'name', header: 'Seller', render: (s) => s.name },
                  { key: 'gstin', header: 'GSTIN', render: (s) => s.gstin ?? '—' },
                  { key: 'onb', header: 'Onboarding', render: (s) => <StatusBadge tone={statusTone(s.onboardingStatus)}>{s.onboardingStatus}</StatusBadge> },
                  { key: 'act', header: 'Review', render: (s) => <Button size="sm" variant="secondary" onClick={() => void openSellerDrawer(s)}>Open Review & Contracts</Button> },
                ]}
                rows={sellers}
                getRowKey={(s) => s.id}
              />
            )}
          </CardBody>
        </Card>
      )}

      <Drawer open={Boolean(selected)} onClose={() => setSelected(null)} title={selected ? `${selected.name} — Review & Contracts` : 'Seller Review'}>
        {selected ? (
          <div className="wk-stack-lg">
            <div>
              <p><strong>Email:</strong> {selected.email}</p>
              <p><strong>Onboarding Status:</strong> <StatusBadge tone={statusTone(selected.onboardingStatus)}>{selected.onboardingStatus}</StatusBadge></p>
            </div>
            <FormField id="rev-store" label="Allocate Dark Store on Approval">
              <Select
                id="rev-store"
                value={approvedStoreId}
                onChange={(e) => setApprovedStoreId(e.target.value)}
                options={[
                  { value: '', label: '-- Optional Store Allocation --' },
                  ...stores.map((st) => ({ value: st.id, label: `${st.code} — ${st.name}` })),
                ]}
              />
            </FormField>
            <FormField id="rev-reason" label="Review Notes / Change Request">
              <Textarea id="rev-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
            </FormField>
            <div className="wk-action-row">
              <Button variant="primary" onClick={() => void handleDecision('approve')}>Approve & Activate</Button>
              <Button variant="secondary" onClick={() => void handleDecision('request_changes')}>Request Changes</Button>
              <Button variant="danger" onClick={() => void handleDecision('reject')}>Reject</Button>
            </div>

            <Card>
              <CardHeader title="Versioned Commission Contracts" />
              <CardBody>
                <div className="wk-stack-lg">
                  <div className="wk-form-grid-3">
                    <FormField id="cc-date" label="Effective Date">
                      <Input id="cc-date" type="date" value={effDate} onChange={(e) => setEffDate(e.target.value)} />
                    </FormField>
                    <FormField id="cc-cat" label="Category Override">
                      <Select
                        id="cc-cat"
                        value={rateCatId}
                        onChange={(e) => setRateCatId(e.target.value)}
                        options={categories.map((c) => ({ value: c.id, label: `L${c.level} — ${c.name}` }))}
                      />
                    </FormField>
                    <FormField id="cc-pct" label="Commission %">
                      <Input id="cc-pct" type="number" step="0.25" value={ratePct} onChange={(e) => setRatePct(e.target.value)} />
                    </FormField>
                  </div>
                  <Button variant="secondary" onClick={() => void handleAddContract()}>
                    Create Contract Version
                  </Button>
                  {contracts.map((c) => (
                    <div key={c.id} className="wk-tree-row">
                      <div>
                        <strong>{c.contractNumber} (v{c.version})</strong> • {c.effectiveDate} • <StatusBadge tone={statusTone(c.status)}>{c.status}</StatusBadge>
                        <div>{c.rates.map((r) => `${r.categoryName}: ${r.commissionPct}%`).join(', ') || 'Platform defaults'}</div>
                      </div>
                      {c.status !== 'active' ? (
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={async () => {
                            await acceptSellerContract(selected.id, c.id, `${selected.name} Signatory`);
                            pushToast({ tone: 'success', title: 'Digital contract accepted & activated' });
                            setContracts(await listSellerCommissionContracts(selected.id));
                          }}
                        >
                          Digitally Accept
                        </Button>
                      ) : null}
                    </div>
                  ))}
                </div>
              </CardBody>
            </Card>
          </div>
        ) : null}
      </Drawer>
    </AppShell>
  );
}

// ============================================================================
// 6. MDA Buyers & Waitlist Demand Page
// ============================================================================
export function MasterDataBuyersWaitlistPage() {
  const { pushToast } = useToast();
  const [buyers, setBuyers] = useState<MdaBuyerSummary[]>([]);
  const [waitlist, setWaitlist] = useState<WaitlistData | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedBuyer, setSelectedBuyer] = useState<MdaBuyerSummary | null>(null);
  const [reason, setReason] = useState('');

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const [b, w] = await Promise.all([listMdaBuyers({ page: 1, pageSize: 50 }), listWaitlist()]);
      setBuyers(b.items);
      setWaitlist(w);
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Failed to load buyers & waitlist', ...(err instanceof Error ? { description: err.message } : {}) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <AppShell title="Buyers & Serviceability Waitlist" breadcrumbs={[{ label: 'Master Data Admin' }, { label: 'Buyers & Waitlist' }]}>
      {loading ? (
        <LoadingState message="Loading buyer directory & waitlist..." />
      ) : (
        <div className="wk-stack-lg">
          <Card>
            <CardHeader title="Waitlist Demand by Pin Code" description="Monitor unserviceable pin code demand to prioritize dark store launches (FR-1.51)." />
            <CardBody>
              {!waitlist?.byPincode.length ? (
                <EmptyState title="No waitlist entries yet" description="Requests from unserviceable pin codes will appear here." />
              ) : (
                <DataTable
                  columns={[
                    { key: 'pin', header: 'Pincode', render: (w) => <span className="wk-code-chip">{w.pincode}</span> },
                    { key: 'city', header: 'City', render: (w) => w.city ?? 'Unknown' },
                    { key: 'cnt', header: 'Buyer Requests', render: (w) => w.demandCount },
                    { key: 'dt', header: 'Latest Request', render: (w) => new Date(w.latestRequestAt).toLocaleString() },
                  ]}
                  rows={waitlist.byPincode}
                  getRowKey={(w) => w.pincode}
                />
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Registered Buyers" />
            <CardBody>
              {buyers.length === 0 ? (
                <EmptyState title="No registered buyers yet" description="Mobile OTP buyer sign-ups will appear here." />
              ) : (
                <DataTable
                  columns={[
                    { key: 'phone', header: 'Phone (Masked)', render: (b) => b.phoneMasked },
                    { key: 'name', header: 'Name', render: (b) => b.name ?? 'Unnamed Buyer' },
                    { key: 'status', header: 'Status', render: (b) => <StatusBadge tone={statusTone(b.status)}>{b.status}</StatusBadge> },
                    { key: 'act', header: 'Action', render: (b) => <Button size="sm" variant="secondary" onClick={() => setSelectedBuyer(b)}>Manage</Button> },
                  ]}
                  rows={buyers}
                  getRowKey={(b) => b.id}
                />
              )}
            </CardBody>
          </Card>
        </div>
      )}

      <Drawer open={Boolean(selectedBuyer)} onClose={() => setSelectedBuyer(null)} title={selectedBuyer ? `Manage Buyer — ${selectedBuyer.phoneMasked}` : 'Buyer'}>
        {selectedBuyer ? (
          <div className="wk-stack-lg">
            <FormField id="mda-b-reason" label="Action Reason (min 5 chars)" required>
              <Textarea id="mda-b-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
            </FormField>
            <Button
              variant={selectedBuyer.status === 'blocked' ? 'primary' : 'danger'}
              disabled={reason.trim().length < 5}
              onClick={async () => {
                await actOnMdaBuyer(selectedBuyer.id, {
                  action: selectedBuyer.status === 'blocked' ? 'unblock' : 'block',
                  reason: reason.trim(),
                });
                pushToast({ tone: 'success', title: 'Buyer status updated' });
                setReason('');
                setSelectedBuyer(null);
                await load();
              }}
            >
              {selectedBuyer.status === 'blocked' ? 'Unblock Buyer' : 'Block Buyer'}
            </Button>
          </div>
        ) : null}
      </Drawer>
    </AppShell>
  );
}

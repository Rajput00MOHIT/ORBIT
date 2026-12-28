import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { Category, StorageUnitType, ZoneType } from '@ops/contracts';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  DataTable,
  FormField,
  Input,
  LoadingState,
  Select,
  StatusBadge,
  useToast,
  type ColumnDef,
} from '@ops/ui';
import { AppShell } from '../../layouts/AppShell.js';
import {
  activateDarkStore,
  checkGeoServiceability,
  createDarkStoreDraft,
  generateStoreLocationLabels,
  generateStoreLocations,
  getDarkStore,
  getStoreReadiness,
  listCategoriesFlat,
  listStorageUnitTypes,
  listStoreManagers,
  listZoneTypes,
  saveStoreWizardStep,
  type DarkStoreDetail,
  type LocationGenerateResult,
  type StoreManagerOption,
  type StoreReadinessReport,
} from '../../services/masterDataClient.js';

const WIZARD_STEPS = [
  { id: 1, key: 'basic', label: '1. Basic Details' },
  { id: 2, key: 'service-area', label: '2. Serviceable Area' },
  { id: 3, key: 'zones', label: '3. Storage Zones' },
  { id: 4, key: 'bays', label: '4. Bays & Aisles' },
  { id: 5, key: 'units', label: '5. Storage Units' },
  { id: 6, key: 'locations', label: '6. Bin Code Gen' },
  { id: 7, key: 'category-map', label: '7. Category Mapping' },
  { id: 8, key: 'devices', label: '8. Devices & Fleet' },
  { id: 9, key: 'review', label: '9. Activate Store' },
] as const;

export function StoreWizardPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { pushToast } = useToast();

  const initialStoreId = searchParams.get('storeId');
  const [storeId, setStoreId] = useState<string | null>(initialStoreId);
  const [store, setStore] = useState<DarkStoreDetail | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [loading, setLoading] = useState(Boolean(initialStoreId));
  const [saving, setSaving] = useState(false);

  // Reference Masters
  const [zoneTypes, setZoneTypes] = useState<ZoneType[]>([]);
  const [unitTypes, setUnitTypes] = useState<StorageUnitType[]>([]);
  const [managers, setManagers] = useState<StoreManagerOption[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);

  // Step 1: Basic
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [stateName, setStateName] = useState('Karnataka');
  const [addressLine1, setAddressLine1] = useState('');
  const [postalCode, setPostalCode] = useState('560038');
  const [lat, setLat] = useState('12.9784');
  const [lng, setLng] = useState('77.6408');
  const [contactPhone, setContactPhone] = useState('');
  const [managerUserId, setManagerUserId] = useState('');

  // Step 2: Service Area & Geo Test
  const [radiusKm, setRadiusKm] = useState('3.5');
  const [pincodesCsv, setPincodesCsv] = useState('560038, 560001');
  const [slaMinutes, setSlaMinutes] = useState('15');
  const [maxOrdersPerHour, setMaxOrdersPerHour] = useState('250');
  const [maxConcurrentRiders, setMaxConcurrentRiders] = useState('25');
  const [geoTestPin, setGeoTestPin] = useState('560038');
  const [geoTestResult, setGeoTestResult] = useState<string | null>(null);

  // Step 3: Zones
  const [draftZones, setDraftZones] = useState<
    Array<{ code: string; name: string; zoneTypeCode: string; tempMinC: string; tempMaxC: string }>
  >([
    { code: 'AMB', name: 'Ambient Dry Zone', zoneTypeCode: 'ambient', tempMinC: '', tempMaxC: '' },
    { code: 'CHL', name: 'Dairy & Fresh Chiller', zoneTypeCode: 'chilled', tempMinC: '2', tempMaxC: '6' },
  ]);

  // Step 4: Bays Bulk Generator
  const [bayZoneId, setBayZoneId] = useState('');
  const [bayPrefix, setBayPrefix] = useState('B');
  const [bayStart, setBayStart] = useState('1');
  const [bayEnd, setBayEnd] = useState('10');
  const [baySeqStart, setBaySeqStart] = useState('1');

  // Step 5 & 6: Storage Units & Bin Location Generator
  const [unitTypeCode, setUnitTypeCode] = useState('rack');
  const [unitsPerBay, setUnitsPerBay] = useState('5');
  const [levels, setLevels] = useState('4');
  const [slotsPerLevel, setSlotsPerLevel] = useState('5');
  const [selectedBayFilter, setSelectedBayFilter] = useState<string>('all');
  const [genPreview, setGenPreview] = useState<LocationGenerateResult | null>(null);

  // Step 7: Category-to-Zone Mapping
  const [mapCategoryId, setMapCategoryId] = useState('');
  const [mapZoneId, setMapZoneId] = useState('');
  const [mapBayIds, setMapBayIds] = useState<string[]>([]);

  // Step 8: Devices
  const [devAssetTag, setDevAssetTag] = useState('PRT-01');
  const [devName, setDevName] = useState('Zebra Label Printer 01');
  const [devCategory, setDevCategory] = useState<'printer' | 'handheld' | 'tablet'>('printer');

  // Step 9: Readiness & Labels
  const [readiness, setReadiness] = useState<StoreReadinessReport | null>(null);
  const [labelPreview, setLabelPreview] = useState<
    Array<{ locationId: string; locationCode: string; zoneCode: string; size: string }>
  >([]);

  const syncFromStore = useCallback((d: DarkStoreDetail) => {
    setStore(d);
    setName(d.name);
    setCode(d.code);
    setCity(d.city);
    setStateName(d.state);
    setAddressLine1(d.addressLine1);
    setPostalCode(d.postalCode);
    if (d.lat !== null) setLat(String(d.lat));
    if (d.lng !== null) setLng(String(d.lng));
    setContactPhone(d.contactPhone ?? '');
    setManagerUserId(d.managerUserId ?? '');
    if (d.serviceRadiusKm !== null) setRadiusKm(String(d.serviceRadiusKm));
    if (d.servicePincodes?.length) setPincodesCsv(d.servicePincodes.join(', '));
    setSlaMinutes(String(d.slaMinutes));
    setMaxOrdersPerHour(String(d.maxOrdersPerHour));
    setMaxConcurrentRiders(String(d.maxConcurrentRiders));
    if (d.zones.length > 0) {
      setDraftZones(
        d.zones.map((z) => ({
          code: z.code,
          name: z.name,
          zoneTypeCode: z.zoneTypeCode,
          tempMinC: z.tempMinC === null ? '' : String(z.tempMinC),
          tempMaxC: z.tempMaxC === null ? '' : String(z.tempMaxC),
        })),
      );
      setBayZoneId((prev) => prev || d.zones[0]!.id);
      setMapZoneId((prev) => prev || d.zones[0]!.id);
    }
  }, []);

  useEffect(() => {
    const loadMasters = async () => {
      try {
        const [zts, uts, mgrs, cats] = await Promise.all([
          listZoneTypes(),
          listStorageUnitTypes(),
          listStoreManagers(),
          listCategoriesFlat(),
        ]);
        setZoneTypes(zts);
        setUnitTypes(uts);
        setManagers(mgrs);
        setCategories(cats);
        if (cats[0]) setMapCategoryId((prev) => prev || cats[0]!.id);
        if (mgrs[0]) setManagerUserId((prev) => prev || mgrs[0]!.id);
      } catch (err) {
        pushToast({ tone: 'danger', title: 'Failed to load master reference data', ...(err instanceof Error ? { description: err.message } : {}) });
      }
    };
    void loadMasters();
  }, []);

  const reloadStore = useCallback(
    async (id: string) => {
      try {
        setLoading(true);
        const [d, rd] = await Promise.all([getDarkStore(id), getStoreReadiness(id)]);
        syncFromStore(d);
        setReadiness(rd);
      } catch (err) {
        pushToast({ tone: 'danger', title: 'Unable to load store wizard', ...(err instanceof Error ? { description: err.message } : {}) });
      } finally {
        setLoading(false);
      }
    },
    [syncFromStore],
  );

  useEffect(() => {
    if (storeId) {
      void reloadStore(storeId);
    }
  }, [storeId, reloadStore]);

  const handleSaveBasic = async () => {
    try {
      setSaving(true);
      const parsedLat = lat.trim() ? Number(lat) : undefined;
      const parsedLng = lng.trim() ? Number(lng) : undefined;
      let detail: DarkStoreDetail;
      if (!storeId) {
        detail = await createDarkStoreDraft({
          name,
          code: code.trim() || undefined,
          city,
          state: stateName,
          addressLine1,
          postalCode,
          lat: parsedLat,
          lng: parsedLng,
          contactPhone: contactPhone.trim() || undefined,
          managerUserId: managerUserId || null,
        });
        setStoreId(detail.id);
        setSearchParams({ storeId: detail.id });
        pushToast({ tone: 'success', title: 'Dark store draft created', description: detail.code });
      } else {
        detail = await saveStoreWizardStep(storeId, 'basic', {
          name,
          city,
          state: stateName,
          addressLine1,
          postalCode,
          lat: parsedLat,
          lng: parsedLng,
          contactPhone: contactPhone.trim() || undefined,
          managerUserId: managerUserId || null,
        });
        pushToast({ tone: 'success', title: 'Basic details saved' });
      }
      syncFromStore(detail);
      setStepIndex(1);
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Failed to save basic details', ...(err instanceof Error ? { description: err.message } : {}) });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveServiceArea = async () => {
    if (!storeId) return;
    try {
      setSaving(true);
      const servicePincodes = pincodesCsv
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length >= 4);
      const detail = await saveStoreWizardStep(storeId, 'service-area', {
        serviceRadiusKm: radiusKm.trim() ? Number(radiusKm) : null,
        servicePincodes,
        slaMinutes: Number(slaMinutes) || 15,
        maxOrdersPerHour: Number(maxOrdersPerHour) || 250,
        maxConcurrentRiders: Number(maxConcurrentRiders) || 25,
      });
      syncFromStore(detail);
      pushToast({ tone: 'success', title: 'Serviceable area saved' });
      setStepIndex(2);
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Failed to save service area', ...(err instanceof Error ? { description: err.message } : {}) });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveZones = async () => {
    if (!storeId) return;
    try {
      setSaving(true);
      const zonesPayload = draftZones.map((z) => ({
        code: z.code.trim().toUpperCase(),
        name: z.name.trim(),
        zoneTypeCode: z.zoneTypeCode,
        tempMinC: z.tempMinC.trim() !== '' ? Number(z.tempMinC) : null,
        tempMaxC: z.tempMaxC.trim() !== '' ? Number(z.tempMaxC) : null,
      }));
      const detail = await saveStoreWizardStep(storeId, 'zones', { zones: zonesPayload });
      syncFromStore(detail);
      pushToast({ tone: 'success', title: 'Storage zones saved', description: `${detail.zones.length} zone(s) configured` });
      setStepIndex(3);
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Zone validation error', ...(err instanceof Error ? { description: err.message } : {}) });
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateBays = async () => {
    if (!storeId || !bayZoneId) {
      pushToast({ tone: 'danger', title: 'Select a zone first before creating bays' });
      return;
    }
    try {
      setSaving(true);
      const detail = await saveStoreWizardStep(storeId, 'bays', {
        zoneId: bayZoneId,
        bulkRange: {
          prefix: bayPrefix.trim() || 'B',
          startNumber: Number(bayStart),
          endNumber: Number(bayEnd),
          startPickSequence: Number(baySeqStart),
        },
      });
      syncFromStore(detail);
      pushToast({ tone: 'success', title: 'Bays added', description: `Total store bays: ${detail.bays.length}` });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Bay generation failed', ...(err instanceof Error ? { description: err.message } : {}) });
    } finally {
      setSaving(false);
    }
  };

  const buildUnitSpecs = () => {
    const targetBays =
      selectedBayFilter === 'all'
        ? store?.bays ?? []
        : (store?.bays ?? []).filter((b) => b.id === selectedBayFilter);
    return targetBays.map((b) => ({
      bayId: b.id,
      storageUnitTypeCode: unitTypeCode,
      quantity: Number(unitsPerBay) || 1,
      levels: Number(levels) || 4,
      slotsPerLevel: Number(slotsPerLevel) || 5,
      lengthCm: 120,
      widthCm: 60,
      heightCm: 40,
      maxWeightKg: 50,
    }));
  };

  const handleRunLocationGen = async (dryRun: boolean) => {
    if (!storeId) return;
    const specs = buildUnitSpecs();
    if (specs.length === 0) {
      pushToast({ tone: 'danger', title: 'Add bays in Step 4 before generating bin codes' });
      return;
    }
    try {
      setSaving(true);
      const result = await generateStoreLocations(storeId, {
        dryRun,
        codePattern: '{store}-{zone}-{bay}-{unit}{n}-{level}{slot}',
        specs,
      });
      setGenPreview(result);
      if (dryRun) {
        pushToast({ tone: 'info', title: 'Dry-run preview ready', description: `${result.totalBins} bin codes ready to generate.` });
      } else {
        pushToast({ tone: 'success', title: 'Bin codes generated', description: `${result.totalBins} leaf bins created.` });
        await reloadStore(storeId);
      }
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Location generation failed', ...(err instanceof Error ? { description: err.message } : {}) });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCategoryMap = async () => {
    if (!storeId || !mapCategoryId || !mapZoneId) return;
    try {
      setSaving(true);
      const detail = await saveStoreWizardStep(storeId, 'category-map', {
        mappings: [
          {
            categoryId: mapCategoryId,
            zoneId: mapZoneId,
            preferredBayIds: mapBayIds,
          },
        ],
      });
      syncFromStore(detail);
      pushToast({ tone: 'success', title: 'Category-to-zone mapping saved' });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Failed to save category mapping', ...(err instanceof Error ? { description: err.message } : {}) });
    } finally {
      setSaving(false);
    }
  };

  const handleAddDevice = async () => {
    if (!storeId) return;
    try {
      setSaving(true);
      const existingDevs = (store?.equipment ?? []).map((e) => ({
        assetTag: e.assetTag,
        name: e.name,
        category: (e.notes?.replace('device_type:', '') as 'printer' | 'handheld' | 'tablet') || 'handheld',
      }));
      const detail = await saveStoreWizardStep(storeId, 'devices', {
        devices: [
          ...existingDevs.filter((d) => d.assetTag !== devAssetTag.trim().toUpperCase()),
          { assetTag: devAssetTag.trim(), name: devName.trim(), category: devCategory },
        ],
      });
      syncFromStore(detail);
      pushToast({ tone: 'success', title: 'Device registered to store', description: devAssetTag.toUpperCase() });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Failed to save device', ...(err instanceof Error ? { description: err.message } : {}) });
    } finally {
      setSaving(false);
    }
  };

  const handleActivate = async () => {
    if (!storeId) return;
    try {
      setSaving(true);
      const activated = await activateDarkStore(storeId);
      syncFromStore(activated);
      const rd = await getStoreReadiness(storeId);
      setReadiness(rd);
      pushToast({ tone: 'success', title: 'Dark store activated', description: `${activated.code} is now live.` });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Activation blocked', ...(err instanceof Error ? { description: err.message } : {}) });
    } finally {
      setSaving(false);
    }
  };

  const handleTestLabels = async () => {
    if (!storeId) return;
    try {
      const res = await generateStoreLocationLabels(storeId, { limit: 30 });
      setLabelPreview(res.labels);
      pushToast({ tone: 'success', title: '50x25mm sticker batch ready', description: `${res.labelCount} label(s) prepared.` });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Label generation failed', ...(err instanceof Error ? { description: err.message } : {}) });
    }
  };

  const handleGeoCheck = async () => {
    try {
      const res = await checkGeoServiceability({ pincode: geoTestPin.trim() });
      setGeoTestResult(
        res.serviceable && res.store
          ? `Serviceable by ${res.store.code} (${res.store.name}) • ETA ${res.etaMinutes} min (${res.store.matchType})`
          : res.reason ?? 'Not serviceable yet.',
      );
    } catch (err) {
      setGeoTestResult(err instanceof Error ? err.message : 'Check failed.');
    }
  };

  const bayCols: ColumnDef<DarkStoreDetail['bays'][number]>[] = [
    { key: 'code', header: 'Bay Code', render: (b) => <span className="wk-code-chip">{b.code}</span> },
    { key: 'zone', header: 'Zone', render: (b) => b.zoneCode },
    { key: 'seq', header: 'Pick Seq', render: (b) => b.pickSequence ?? '—' },
    { key: 'status', header: 'Status', render: (b) => <StatusBadge tone="success">{b.status}</StatusBadge> },
  ];

  if (loading && !store) {
    return (
      <AppShell title="Dark Store Creation Wizard" breadcrumbs={[{ label: 'Master Data', href: '/master-data/stores' }, { label: 'Store Wizard' }]}>
        <LoadingState message="Loading dark store draft..." />
      </AppShell>
    );
  }

  return (
    <AppShell
      title={store ? `Dark Store Wizard — ${store.code} (${store.status.toUpperCase()})` : 'New Dark Store Wizard'}
      breadcrumbs={[
        { label: 'Master Data Admin', href: '/master-data/stores' },
        { label: 'Dark Stores', href: '/master-data/stores' },
        { label: store ? store.code : 'New Draft' },
      ]}
      headerActions={
        <Button variant="secondary" onClick={() => navigate('/master-data/stores')}>
          Back to Stores
        </Button>
      }
    >
      <div className="wk-stack-lg">
        <div className="wk-stepper" role="tablist" aria-label="Dark Store Creation Steps">
          {WIZARD_STEPS.map((st, idx) => {
            const done =
              Array.isArray(store?.wizardDraftState?.completedSteps) &&
              (store!.wizardDraftState.completedSteps as string[]).includes(st.key);
            const active = idx === stepIndex;
            const disabled = !storeId && idx > 0;
            return (
              <button
                key={st.key}
                type="button"
                disabled={disabled}
                className={`wk-step-btn ${active ? 'wk-step-btn--active' : ''} ${done ? 'wk-step-btn--done' : ''}`}
                onClick={() => {
                  setStepIndex(idx);
                  if (idx === 8 && storeId) {
                    void getStoreReadiness(storeId).then(setReadiness).catch(() => {});
                  }
                }}
              >
                <span className="wk-step-num">{done ? '✓' : st.id}</span>
                <span>{st.label}</span>
              </button>
            );
          })}
        </div>

        {stepIndex === 0 && (
          <Card>
            <CardHeader title="Step 1: Basic Details" description="Store identity, physical address, coordinates, and assigned manager." />
            <CardBody>
              <div className="wk-stack-lg">
                <div className="wk-form-grid-3">
                  <FormField id="ds-name" label="Store Name" required>
                    <Input id="ds-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Indiranagar 10-Min Hub" />
                  </FormField>
                  <FormField id="ds-code" label="Store Code (optional auto)">
                    <Input id="ds-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="DS-BLR-01" disabled={Boolean(storeId)} />
                  </FormField>
                  <FormField id="ds-mgr" label="Assigned Store Manager">
                    <Select
                      id="ds-mgr"
                      value={managerUserId}
                      onChange={(e) => setManagerUserId(e.target.value)}
                      options={[
                        { value: '', label: '-- Select Store Manager --' },
                        ...managers.map((m) => ({ value: m.id, label: `${m.fullName} (${m.email})` })),
                      ]}
                    />
                  </FormField>
                </div>
                <div className="wk-form-grid-3">
                  <FormField id="ds-city" label="City" required>
                    <Input id="ds-city" value={city} onChange={(e) => setCity(e.target.value)} />
                  </FormField>
                  <FormField id="ds-state" label="State" required>
                    <Input id="ds-state" value={stateName} onChange={(e) => setStateName(e.target.value)} />
                  </FormField>
                  <FormField id="ds-pin" label="Postal / Pin Code" required>
                    <Input id="ds-pin" value={postalCode} onChange={(e) => setPostalCode(e.target.value)} />
                  </FormField>
                </div>
                <div className="wk-form-grid-3">
                  <FormField id="ds-addr" label="Address Line 1" required>
                    <Input id="ds-addr" value={addressLine1} onChange={(e) => setAddressLine1(e.target.value)} placeholder="100 Feet Road, Indiranagar" />
                  </FormField>
                  <FormField id="ds-lat" label="Latitude">
                    <Input id="ds-lat" value={lat} onChange={(e) => setLat(e.target.value)} />
                  </FormField>
                  <FormField id="ds-lng" label="Longitude">
                    <Input id="ds-lng" value={lng} onChange={(e) => setLng(e.target.value)} />
                  </FormField>
                </div>
                <div className="wk-action-row">
                  <Button variant="primary" disabled={saving || !name.trim() || !addressLine1.trim()} onClick={() => void handleSaveBasic()}>
                    {storeId ? 'Save & Continue' : 'Create Draft Store & Continue'}
                  </Button>
                </div>
              </div>
            </CardBody>
          </Card>
        )}

        {stepIndex === 1 && storeId && (
          <Card>
            <CardHeader title="Step 2: Serviceable Area & Delivery SLA" description="Define coverage radius, pin codes, and hourly store capacity." />
            <CardBody>
              <div className="wk-stack-lg">
                <div className="wk-form-grid-3">
                  <FormField id="sa-rad" label="Service Radius (km)">
                    <Input id="sa-rad" type="number" step="0.5" value={radiusKm} onChange={(e) => setRadiusKm(e.target.value)} />
                  </FormField>
                  <FormField id="sa-pins" label="Serviceable Pincodes (comma-separated)">
                    <Input id="sa-pins" value={pincodesCsv} onChange={(e) => setPincodesCsv(e.target.value)} placeholder="560038, 560001" />
                  </FormField>
                  <FormField id="sa-sla" label="Target Delivery SLA (min)">
                    <Input id="sa-sla" type="number" value={slaMinutes} onChange={(e) => setSlaMinutes(e.target.value)} />
                  </FormField>
                </div>
                <div className="wk-form-grid-2">
                  <FormField id="sa-max-orders" label="Max Orders / Hour">
                    <Input id="sa-max-orders" type="number" value={maxOrdersPerHour} onChange={(e) => setMaxOrdersPerHour(e.target.value)} />
                  </FormField>
                  <FormField id="sa-max-riders" label="Max Concurrent Riders">
                    <Input id="sa-max-riders" type="number" value={maxConcurrentRiders} onChange={(e) => setMaxConcurrentRiders(e.target.value)} />
                  </FormField>
                </div>
                <div className="wk-action-row">
                  <Button variant="primary" disabled={saving} onClick={() => void handleSaveServiceArea()}>
                    Save Service Area & Continue
                  </Button>
                </div>
                <Alert tone="info" title="Geo Serviceability Live Check">
                  <div className="wk-action-row">
                    <Input value={geoTestPin} onChange={(e) => setGeoTestPin(e.target.value)} placeholder="Enter pincode e.g. 560038" />
                    <Button variant="secondary" onClick={() => void handleGeoCheck()}>Check Pincode</Button>
                  </div>
                  {geoTestResult ? <p>{geoTestResult}</p> : null}
                </Alert>
              </div>
            </CardBody>
          </Card>
        )}

        {stepIndex === 2 && storeId && (
          <Card>
            <CardHeader title="Step 3: Storage Zones" description="Chilled and Frozen zones strictly require valid min/max temperature bounds (BRL-1.03)." />
            <CardBody>
              <div className="wk-stack-lg">
                {draftZones.map((z, idx) => {
                  const zType = zoneTypes.find((t) => t.code === z.zoneTypeCode);
                  return (
                    <div key={`${z.code}-${idx}`} className="wk-form-grid-3">
                      <FormField id={`z-code-${idx}`} label="Zone Code">
                        <Input
                          id={`z-code-${idx}`}
                          value={z.code}
                          onChange={(e) => {
                            const next = [...draftZones];
                            next[idx] = { ...z, code: e.target.value.toUpperCase() };
                            setDraftZones(next);
                          }}
                        />
                      </FormField>
                      <FormField id={`z-name-${idx}`} label="Zone Name">
                        <Input
                          id={`z-name-${idx}`}
                          value={z.name}
                          onChange={(e) => {
                            const next = [...draftZones];
                            next[idx] = { ...z, name: e.target.value };
                            setDraftZones(next);
                          }}
                        />
                      </FormField>
                      <FormField id={`z-type-${idx}`} label="Zone Type">
                        <Select
                          id={`z-type-${idx}`}
                          value={z.zoneTypeCode}
                          onChange={(e) => {
                            const selectedType = zoneTypes.find((t) => t.code === e.target.value);
                            const next = [...draftZones];
                            next[idx] = {
                              ...z,
                              zoneTypeCode: e.target.value,
                              tempMinC: selectedType?.defaultTempMinC != null ? String(selectedType.defaultTempMinC) : '',
                              tempMaxC: selectedType?.defaultTempMaxC != null ? String(selectedType.defaultTempMaxC) : '',
                            };
                            setDraftZones(next);
                          }}
                          options={zoneTypes.map((t) => ({
                            value: t.code,
                            label: `${t.name}${t.requiresTemp ? ' (Temp Required)' : ''}`,
                          }))}
                        />
                      </FormField>
                      {zType?.requiresTemp ? (
                        <>
                          <FormField id={`z-tmin-${idx}`} label="Min Temp (°C)" required>
                            <Input
                              id={`z-tmin-${idx}`}
                              type="number"
                              value={z.tempMinC}
                              onChange={(e) => {
                                const next = [...draftZones];
                                next[idx] = { ...z, tempMinC: e.target.value };
                                setDraftZones(next);
                              }}
                            />
                          </FormField>
                          <FormField id={`z-tmax-${idx}`} label="Max Temp (°C)" required>
                            <Input
                              id={`z-tmax-${idx}`}
                              type="number"
                              value={z.tempMaxC}
                              onChange={(e) => {
                                const next = [...draftZones];
                                next[idx] = { ...z, tempMaxC: e.target.value };
                                setDraftZones(next);
                              }}
                            />
                          </FormField>
                        </>
                      ) : null}
                    </div>
                  );
                })}
                <div className="wk-action-row">
                  <Button
                    variant="secondary"
                    onClick={() =>
                      setDraftZones([
                        ...draftZones,
                        { code: `Z${draftZones.length + 1}`, name: 'Frozen Zone', zoneTypeCode: 'frozen', tempMinC: '-24', tempMaxC: '-18' },
                      ])
                    }
                  >
                    + Add Zone Row
                  </Button>
                  <Button variant="primary" disabled={saving} onClick={() => void handleSaveZones()}>
                    Save Zones & Continue
                  </Button>
                </div>
              </div>
            </CardBody>
          </Card>
        )}

        {stepIndex === 3 && storeId && (
          <Card>
            <CardHeader title="Step 4: Bays & Aisles" description="Create bays individually or in bulk ranges (e.g. B01..B20) with unique pick sequence." />
            <CardBody>
              <div className="wk-stack-lg">
                <div className="wk-form-grid-3">
                  <FormField id="bay-zone" label="Target Zone" required>
                    <Select
                      id="bay-zone"
                      value={bayZoneId}
                      onChange={(e) => setBayZoneId(e.target.value)}
                      options={[
                        { value: '', label: '-- Select Zone --' },
                        ...(store?.zones ?? []).map((z) => ({ value: z.id, label: `${z.code} — ${z.name}` })),
                      ]}
                    />
                  </FormField>
                  <FormField id="bay-prefix" label="Bay Prefix">
                    <Input id="bay-prefix" value={bayPrefix} onChange={(e) => setBayPrefix(e.target.value.toUpperCase())} />
                  </FormField>
                  <FormField id="bay-seq" label="Start Pick Sequence">
                    <Input id="bay-seq" type="number" value={baySeqStart} onChange={(e) => setBaySeqStart(e.target.value)} />
                  </FormField>
                </div>
                <div className="wk-form-grid-2">
                  <FormField id="bay-start" label="Range Start #">
                    <Input id="bay-start" type="number" value={bayStart} onChange={(e) => setBayStart(e.target.value)} />
                  </FormField>
                  <FormField id="bay-end" label="Range End #">
                    <Input id="bay-end" type="number" value={bayEnd} onChange={(e) => setBayEnd(e.target.value)} />
                  </FormField>
                </div>
                <div className="wk-action-row">
                  <Button variant="primary" disabled={saving || !bayZoneId} onClick={() => void handleGenerateBays()}>
                    Create Bay Range
                  </Button>
                  <Button variant="secondary" onClick={() => setStepIndex(4)}>
                    Continue to Storage Units →
                  </Button>
                </div>
                {store?.bays.length ? (
                  <DataTable columns={bayCols} rows={store.bays} getRowKey={(b) => b.id} />
                ) : null}
              </div>
            </CardBody>
          </Card>
        )}

        {(stepIndex === 4 || stepIndex === 5) && storeId && (
          <Card>
            <CardHeader
              title="Steps 5 & 6: Storage Units & Automated Bin Code Generation"
              description="Configure unit dimensions and run dry-run preview before generating racks, shelves, and leaf bin codes in one transaction."
            />
            <CardBody>
              <div className="wk-stack-lg">
                <div className="wk-form-grid-3">
                  <FormField id="ut-code" label="Storage Unit Type">
                    <Select
                      id="ut-code"
                      value={unitTypeCode}
                      onChange={(e) => setUnitTypeCode(e.target.value)}
                      options={unitTypes.map((u) => ({
                        value: u.code,
                        label: `${u.name} (${u.defaultLevels}x${u.defaultSlotsPerLevel})`,
                      }))}
                    />
                  </FormField>
                  <FormField id="ut-bay" label="Apply to Bays">
                    <Select
                      id="ut-bay"
                      value={selectedBayFilter}
                      onChange={(e) => setSelectedBayFilter(e.target.value)}
                      options={[
                        { value: 'all', label: `All ${store?.bays.length ?? 0} Store Bays` },
                        ...(store?.bays ?? []).map((b) => ({ value: b.id, label: `${b.zoneCode} / ${b.code}` })),
                      ]}
                    />
                  </FormField>
                  <FormField id="ut-qty" label="Units per Bay">
                    <Input id="ut-qty" type="number" value={unitsPerBay} onChange={(e) => setUnitsPerBay(e.target.value)} />
                  </FormField>
                </div>
                <div className="wk-form-grid-2">
                  <FormField id="ut-lvl" label="Levels per Unit">
                    <Input id="ut-lvl" type="number" value={levels} onChange={(e) => setLevels(e.target.value)} />
                  </FormField>
                  <FormField id="ut-slots" label="Slots per Level">
                    <Input id="ut-slots" type="number" value={slotsPerLevel} onChange={(e) => setSlotsPerLevel(e.target.value)} />
                  </FormField>
                </div>
                <div className="wk-action-row">
                  <Button variant="secondary" disabled={saving} onClick={() => void handleRunLocationGen(true)}>
                    Preview Bin Codes (Dry Run)
                  </Button>
                  <Button variant="primary" disabled={saving} onClick={() => void handleRunLocationGen(false)}>
                    Generate & Commit Bin Locations
                  </Button>
                  <Button variant="secondary" onClick={() => setStepIndex(6)}>
                    Next: Category Mapping →
                  </Button>
                </div>
                {genPreview ? (
                  <Alert tone="info" title={genPreview.dryRun ? 'Generation Dry-Run Preview' : 'Locations Generated'}>
                    <p>
                      Units: <strong>{genPreview.totalUnits}</strong> • Levels: <strong>{genPreview.totalLevels}</strong> • Leaf Bins: <strong>{genPreview.totalBins}</strong>
                    </p>
                    <div className="wk-badge-row">
                      {genPreview.sampleCodes.map((c) => (
                        <span key={c} className="wk-code-chip">{c}</span>
                      ))}
                    </div>
                  </Alert>
                ) : null}
              </div>
            </CardBody>
          </Card>
        )}

        {stepIndex === 6 && storeId && (
          <Card>
            <CardHeader title="Step 7: Category-to-Zone Mapping" description="Bind product categories to storage zones and preferred picking bays (AC-1.04)." />
            <CardBody>
              <div className="wk-stack-lg">
                <div className="wk-form-grid-2">
                  <FormField id="cm-cat" label="Category">
                    <Select
                      id="cm-cat"
                      value={mapCategoryId}
                      onChange={(e) => setMapCategoryId(e.target.value)}
                      options={categories.map((c) => ({ value: c.id, label: `L${c.level} — ${c.name}` }))}
                    />
                  </FormField>
                  <FormField id="cm-zone" label="Target Zone">
                    <Select
                      id="cm-zone"
                      value={mapZoneId}
                      onChange={(e) => {
                        setMapZoneId(e.target.value);
                        setMapBayIds([]);
                      }}
                      options={(store?.zones ?? []).map((z) => ({ value: z.id, label: `${z.code} — ${z.name}` }))}
                    />
                  </FormField>
                </div>
                <div>
                  <p><strong>Preferred Bays in Selected Zone:</strong></p>
                  <div className="wk-badge-row">
                    {(store?.bays ?? [])
                      .filter((b) => b.zoneId === mapZoneId)
                      .map((b) => {
                        const checked = mapBayIds.includes(b.id);
                        return (
                          <Button
                            key={b.id}
                            size="sm"
                            variant={checked ? 'primary' : 'secondary'}
                            onClick={() =>
                              setMapBayIds(checked ? mapBayIds.filter((id) => id !== b.id) : [...mapBayIds, b.id])
                            }
                          >
                            {b.code} {checked ? '✓' : ''}
                          </Button>
                        );
                      })}
                  </div>
                </div>
                <div className="wk-action-row">
                  <Button variant="primary" disabled={saving || !mapCategoryId || !mapZoneId} onClick={() => void handleSaveCategoryMap()}>
                    Save Mapping
                  </Button>
                  <Button variant="secondary" onClick={() => setStepIndex(7)}>
                    Next: Devices →
                  </Button>
                </div>
                {(store?.categoryMappings ?? []).length > 0 ? (
                  <DataTable
                    columns={[
                      { key: 'cat', header: 'Category', render: (m) => m.categoryName },
                      { key: 'zone', header: 'Zone', render: (m) => `${m.zoneCode} — ${m.zoneName}` },
                      { key: 'bays', header: 'Preferred Bays', render: (m) => `${m.preferredBayIds.length} bay(s)` },
                    ]}
                    rows={store!.categoryMappings}
                    getRowKey={(m) => m.id}
                  />
                ) : null}
              </div>
            </CardBody>
          </Card>
        )}

        {stepIndex === 7 && storeId && (
          <Card>
            <CardHeader title="Step 8: Devices & Store Fleet" description="Assign barcode printers, handheld scanners, and packing tablets to this dark store." />
            <CardBody>
              <div className="wk-stack-lg">
                <div className="wk-form-grid-3">
                  <FormField id="dev-tag" label="Asset Tag">
                    <Input id="dev-tag" value={devAssetTag} onChange={(e) => setDevAssetTag(e.target.value)} />
                  </FormField>
                  <FormField id="dev-name" label="Device Name">
                    <Input id="dev-name" value={devName} onChange={(e) => setDevName(e.target.value)} />
                  </FormField>
                  <FormField id="dev-cat" label="Device Type">
                    <Select
                      id="dev-cat"
                      value={devCategory}
                      onChange={(e) => setDevCategory(e.target.value as 'printer' | 'handheld' | 'tablet')}
                      options={[
                        { value: 'printer', label: 'Barcode Label Printer' },
                        { value: 'handheld', label: 'Handheld RF Scanner' },
                        { value: 'tablet', label: 'Packing Station Tablet' },
                      ]}
                    />
                  </FormField>
                </div>
                <div className="wk-action-row">
                  <Button variant="primary" disabled={saving} onClick={() => void handleAddDevice()}>
                    Register Device
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setStepIndex(8);
                      void getStoreReadiness(storeId).then(setReadiness).catch(() => {});
                    }}
                  >
                    Review & Activate →
                  </Button>
                </div>
                {(store?.equipment ?? []).length > 0 ? (
                  <DataTable
                    columns={[
                      { key: 'tag', header: 'Asset Tag', render: (e) => <span className="wk-code-chip">{e.assetTag}</span> },
                      { key: 'name', header: 'Device', render: (e) => e.name },
                      { key: 'cat', header: 'Equipment Class', render: (e) => e.category },
                      { key: 'status', header: 'Status', render: (e) => <StatusBadge tone="success">{e.status}</StatusBadge> },
                    ]}
                    rows={store!.equipment}
                    getRowKey={(e) => e.id}
                  />
                ) : null}
              </div>
            </CardBody>
          </Card>
        )}

        {stepIndex === 8 && storeId && (
          <Card>
            <CardHeader title="Step 9: Readiness Review & Store Activation" description="Verify all mandatory dark store checks before going live (BRL-1.05)." />
            <CardBody>
              <div className="wk-stack-lg">
                {readiness ? (
                  <Alert
                    tone={readiness.ready ? 'success' : 'warning'}
                    title={readiness.ready ? 'All Dark Store Activation Checks Passed' : 'Incomplete Dark Store Setup'}
                  >
                    {readiness.ready ? (
                      <p>
                        Zones: {readiness.checks.zoneCount} • Bins: {readiness.checks.binCount} • Category Mappings: {readiness.checks.categoryMappingCount}
                      </p>
                    ) : (
                      <ul>
                        {readiness.missing.map((m) => (
                          <li key={m}>{m}</li>
                        ))}
                      </ul>
                    )}
                  </Alert>
                ) : null}

                <div className="wk-action-row">
                  <Button
                    variant="primary"
                    disabled={saving || store?.status === 'active'}
                    onClick={() => void handleActivate()}
                  >
                    {store?.status === 'active' ? 'Store Active ✓' : 'Activate Dark Store'}
                  </Button>
                  <Button variant="secondary" onClick={() => void handleTestLabels()}>
                    Generate 50x25mm Bin Labels
                  </Button>
                </div>

                {labelPreview.length > 0 ? (
                  <div className="wk-badge-row">
                    {labelPreview.map((lbl) => (
                      <span key={lbl.locationId} className="wk-code-chip">
                        [{lbl.size}] {lbl.locationCode}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            </CardBody>
          </Card>
        )}
      </div>
    </AppShell>
  );
}

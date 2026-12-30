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
  LoadingState,
  Select,
  StatusBadge,
  useToast,
} from '@ops/ui';
import { AppShell } from '../../layouts/AppShell.js';
import { useAuth } from '../../app/AuthContext.js';
import {
  confirmPutawayTask,
  getPutawaySuggestions,
  listStoreLocations,
  listStorePutawayTasks,
  type PutawaySuggestionItem,
  type PutawayTaskItem,
  type StoreLocationOption,
} from '../../services/storeClient.js';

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
      const [t, locs] = await Promise.all([
        listStorePutawayTasks(user?.warehouseIds?.[0]),
        listStoreLocations(user?.warehouseIds?.[0]),
      ]);
      setTasks(t);
      setLocations(locs);
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Failed to load putaway queue',
        ...(err instanceof Error ? { description: err.message } : {}),
      });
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
    <AppShell
      title="Smart Putaway Queue (Cold-Chain Priority)"
      breadcrumbs={[{ label: 'Dark Store Ops' }, { label: 'Putaway' }]}
    >
      {loading ? (
        <LoadingState message="Loading putaway tasks..." />
      ) : (
        <Card>
          <CardHeader
            title="Pending Putaway Tasks"
            description="Frozen & Chilled lines appear first; wrong-zone bin scans are automatically blocked (AC-3.04)."
          />
          <CardBody>
            {tasks.length === 0 ? (
              <EmptyState
                title="Dock is clear"
                description="All confirmed receiving lines have been put away."
              />
            ) : (
              <DataTable
                columns={[
                  {
                    key: 'num',
                    header: 'Task #',
                    render: (t) => <span className="wk-code-chip">{t.taskNumber}</span>,
                  },
                  {
                    key: 'sku',
                    header: 'Product',
                    render: (t) =>
                      `${t.skuCode} — ${t.productName} (${t.storageCondition.toUpperCase()})`,
                  },
                  { key: 'qty', header: 'Remaining', render: (t) => t.remainingQty },
                  {
                    key: 'alert',
                    header: 'Dock Timer',
                    render: (t) => (
                      <StatusBadge
                        tone={
                          t.coldChainAlert === 'critical'
                            ? 'danger'
                            : t.coldChainAlert === 'warning'
                              ? 'warning'
                              : 'neutral'
                        }
                      >{`${t.dockElapsedMinutes} min`}</StatusBadge>
                    ),
                  },
                  {
                    key: 'act',
                    header: 'Action',
                    render: (t) => (
                      <Button size="sm" variant="primary" onClick={() => void openTask(t)}>
                        Put Away
                      </Button>
                    ),
                  },
                ]}
                rows={tasks}
                getRowKey={(t) => t.id}
              />
            )}
          </CardBody>
        </Card>
      )}

      <Drawer
        open={Boolean(selectedTask)}
        onClose={() => setSelectedTask(null)}
        title={selectedTask ? `Putaway ${selectedTask.skuCode}` : 'Putaway'}
      >
        {selectedTask ? (
          <div className="wk-stack-lg">
            <Card>
              <CardHeader title="Top 3 System-Suggested Bins" />
              <CardBody>
                <div className="wk-stack-lg">
                  {suggestions.length === 0 ? (
                    <Alert tone="warning" title="No pre-mapped bins available">
                      Select a zone-compatible bin manually below.
                    </Alert>
                  ) : (
                    suggestions.map((s) => (
                      <div key={s.locationId} className="wk-tree-row">
                        <div>
                          <span className="wk-code-chip">{s.locationCode}</span> • Zone {s.zoneCode}{' '}
                          • <StatusBadge tone="success">{s.reason}</StatusBadge>
                        </div>
                        <Button
                          size="sm"
                          variant={targetLocId === s.locationId ? 'primary' : 'secondary'}
                          onClick={() => setTargetLocId(s.locationId)}
                        >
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
                options={locations.map((l) => ({
                  value: l.id,
                  label: `${l.locationCode} (${l.zoneCode} • ${l.environmentType})`,
                }))}
              />
            </FormField>
            <Button
              variant="primary"
              disabled={!targetLocId}
              onClick={async () => {
                try {
                  await confirmPutawayTask(selectedTask.id, {
                    locationId: targetLocId,
                    qty: selectedTask.remainingQty,
                  });
                  pushToast({ tone: 'success', title: 'Putaway confirmed & stock updated' });
                  setSelectedTask(null);
                  await load();
                } catch (err) {
                  pushToast({
                    tone: 'danger',
                    title: 'Zone Guard Blocked Putaway',
                    ...(err instanceof Error ? { description: err.message } : {}),
                  });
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

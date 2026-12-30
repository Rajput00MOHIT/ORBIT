import { useCallback, useEffect, useState } from 'react';
import type { AdminAuditLogEntry, MdaUser } from '@ops/contracts';
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  StatusBadge,
  useToast,
  type ColumnDef,
} from '@ops/ui';
import { AppShell } from '../../layouts/AppShell.js';
import {
  createMda,
  fetchMdaActivity,
  listMdas,
  resetMdaPassword,
  updateMda,
} from '../../services/adminClient.js';

export function AdminMdasPage() {
  const { pushToast } = useToast();
  const [items, setItems] = useState<MdaUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [citiesRaw, setCitiesRaw] = useState('BLR, MUM');
  const [isReadOnly, setIsReadOnly] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [selectedMda, setSelectedMda] = useState<MdaUser | null>(null);
  const [activity, setActivity] = useState<AdminAuditLogEntry[]>([]);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await listMdas({ search: search.trim() || undefined });
      setItems(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load MDAs.');
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreate() {
    try {
      setSubmitting(true);
      const cities = citiesRaw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await createMda({
        email: email.trim(),
        fullName: fullName.trim(),
        assignedCities: cities,
        isReadOnly,
        onboardingMode: 'invite',
      });
      pushToast({ tone: 'success', title: 'MDA account created and invite email queued' });
      setCreateOpen(false);
      setEmail('');
      setFullName('');
      await load();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: err instanceof Error ? err.message : 'Failed to create MDA',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleActive(mda: MdaUser) {
    try {
      await updateMda(mda.id, { isActive: !mda.isActive });
      pushToast({ tone: 'success', title: mda.isActive ? 'MDA deactivated' : 'MDA activated' });
      await load();
    } catch (err) {
      pushToast({ tone: 'danger', title: err instanceof Error ? err.message : 'Update failed' });
    }
  }

  async function handleOpenDetail(mda: MdaUser) {
    setSelectedMda(mda);
    try {
      const res = await fetchMdaActivity(mda.id);
      setActivity(res.items);
    } catch {
      setActivity([]);
    }
  }

  const columns: ColumnDef<MdaUser>[] = [
    { key: 'fullName', header: 'Name', render: (r) => <strong>{r.fullName}</strong> },
    { key: 'email', header: 'Email', render: (r) => r.email },
    {
      key: 'cities',
      header: 'Assigned Cities',
      render: (r) => (r.assignedCities.length ? r.assignedCities.join(', ') : 'All'),
    },
    { key: 'mode', header: 'Access', render: (r) => (r.isReadOnly ? 'Read-Only' : 'Full MDA') },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <StatusBadge tone={r.isActive ? 'success' : 'neutral'}>
          {r.isActive ? 'Active' : 'Inactive'}
        </StatusBadge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="wk-action-row">
          <Button size="sm" variant="secondary" onClick={() => void handleOpenDetail(r)}>
            Activity
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              void resetMdaPassword(r.id).then(() =>
                pushToast({ tone: 'success', title: 'Password reset email queued' }),
              )
            }
          >
            Reset Password
          </Button>
          <Button
            size="sm"
            variant={r.isActive ? 'danger' : 'primary'}
            onClick={() => void handleToggleActive(r)}
          >
            {r.isActive ? 'Deactivate' : 'Activate'}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <AppShell
      title="Master Data Admins"
      subtitle="Provision and govern Master Data Admin accounts and city assignments."
      breadcrumbs={[{ label: 'Super Admin', href: '/admin' }, { label: 'MDAs' }]}
      headerActions={<Button onClick={() => setCreateOpen(true)}>Create MDA</Button>}
    >
      <Card>
        <CardHeader title="MDA Accounts" />
        <CardBody>
          <div className="wk-section-spacer">
            <Input
              placeholder="Search MDAs by name or email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {loading ? (
            <LoadingState />
          ) : error ? (
            <ErrorState description={error} onAction={() => void load()} />
          ) : items.length === 0 ? (
            <EmptyState
              title="No Master Data Admins yet"
              description="Create an MDA account to manage dark stores, categories, and sellers."
            />
          ) : (
            <DataTable columns={columns} rows={items} getRowKey={(r) => r.id} />
          )}
        </CardBody>
      </Card>

      <Drawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Master Data Admin"
      >
        <div className="wk-stack-lg">
          <FormField id="mda-name" label="Full Name" required>
            <Input
              id="mda-name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Priya Sharma"
            />
          </FormField>
          <FormField id="mda-email" label="Email" required>
            <Input
              id="mda-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="mda@wkqc.local"
            />
          </FormField>
          <FormField id="mda-cities" label="Assigned Cities (comma-separated)">
            <Input
              id="mda-cities"
              value={citiesRaw}
              onChange={(e) => setCitiesRaw(e.target.value)}
              placeholder="BLR, MUM"
            />
          </FormField>
          <Checkbox
            label="Read-Only MDA Access"
            checked={isReadOnly}
            onChange={(e) => setIsReadOnly(e.target.checked)}
          />
          <Button
            disabled={submitting || !email.trim() || !fullName.trim()}
            onClick={() => void handleCreate()}
          >
            {submitting ? 'Creating...' : 'Create & Send Invite'}
          </Button>
        </div>
      </Drawer>

      <Drawer
        open={Boolean(selectedMda)}
        onClose={() => setSelectedMda(null)}
        title={selectedMda ? `Activity — ${selectedMda.fullName}` : 'Activity'}
      >
        {activity.length === 0 ? (
          <EmptyState
            title="No activity recorded yet"
            description="Actions performed by this MDA will appear here."
          />
        ) : (
          <DataTable
            columns={[
              { key: 'action', header: 'Action', render: (r) => r.action },
              { key: 'entity', header: 'Entity', render: (r) => r.entityType },
              {
                key: 'time',
                header: 'Timestamp',
                render: (r) => new Date(r.createdAt).toLocaleString(),
              },
            ]}
            rows={activity}
            getRowKey={(r) => r.id}
          />
        )}
      </Drawer>
    </AppShell>
  );
}

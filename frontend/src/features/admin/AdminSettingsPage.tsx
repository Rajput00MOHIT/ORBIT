import { useCallback, useEffect, useState } from 'react';
import type { PlatformSettingEntry } from '@ops/contracts';
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  DataTable,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  Select,
  Textarea,
  useToast,
} from '@ops/ui';
import { AppShell } from '../../layouts/AppShell.js';
import { fetchPlatformSettings, updatePlatformSettings } from '../../services/adminClient.js';

export function AdminSettingsPage() {
  const { pushToast } = useToast();
  const [items, setItems] = useState<PlatformSettingEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState('');
  const [jsonText, setJsonText] = useState('');
  const [reason, setReason] = useState('');

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetchPlatformSettings();
      setItems(res.items);
      if (res.items[0] && !selectedKey) {
        setSelectedKey(res.items[0].settingKey);
        setJsonText(JSON.stringify(res.items[0].value, null, 2));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load settings.');
    } finally {
      setLoading(false);
    }
  }, [selectedKey]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSave() {
    try {
      const parsed = JSON.parse(jsonText) as Record<string, unknown>;
      await updatePlatformSettings({ reason, settings: { [selectedKey]: parsed } });
      pushToast({ tone: 'success', title: `Updated ${selectedKey}` });
      setReason('');
      await load();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: err instanceof Error ? err.message : 'Failed to save setting',
      });
    }
  }

  return (
    <AppShell
      title="Platform Settings"
      subtitle="Versioned and audited configuration for delivery fees, MOV, COD limits, payout cycles, and SLAs."
      breadcrumbs={[{ label: 'Super Admin', href: '/admin' }, { label: 'Settings' }]}
    >
      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState description={error} onAction={() => void load()} />
      ) : (
        <div className="wk-stack-lg">
          <Card>
            <CardHeader title="Current Versioned Settings" />
            <CardBody>
              <DataTable
                columns={[
                  {
                    key: 'key',
                    header: 'Setting Key',
                    render: (r) => <strong>{r.settingKey}</strong>,
                  },
                  { key: 'ver', header: 'Version', render: (r) => `v${r.version}` },
                  {
                    key: 'val',
                    header: 'Value',
                    render: (r) => <code>{JSON.stringify(r.value)}</code>,
                  },
                  {
                    key: 'edit',
                    header: 'Edit',
                    render: (r) => (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setSelectedKey(r.settingKey);
                          setJsonText(JSON.stringify(r.value, null, 2));
                        }}
                      >
                        Select
                      </Button>
                    ),
                  },
                ]}
                rows={items}
                getRowKey={(r) => r.settingKey}
              />
            </CardBody>
          </Card>

          <Card>
            <CardHeader title={`Update Setting: ${selectedKey || 'Select a key'}`} />
            <CardBody>
              <div className="wk-stack-lg">
                <FormField id="setting-json" label="JSON Payload" required>
                  <Textarea
                    id="setting-json"
                    rows={4}
                    value={jsonText}
                    onChange={(e) => setJsonText(e.target.value)}
                  />
                </FormField>
                <FormField id="setting-reason" label="Change Reason (min 10 characters)" required>
                  <Input
                    id="setting-reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Explain why this setting is changing..."
                  />
                </FormField>
                <Button
                  disabled={!selectedKey || reason.trim().length < 10}
                  onClick={() => void handleSave()}
                >
                  Save New Version
                </Button>
              </div>
            </CardBody>
          </Card>
        </div>
      )}
    </AppShell>
  );
}

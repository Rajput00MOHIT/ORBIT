import { useState } from 'react';
import { Button, Input, FormField, useToast } from '@ops/ui';
import {
  scanPickStoreLine,
  deliverStoreOrder,
  type StoreOrderCard,
} from '../../services/storeClient.js';

type Refresh = () => Promise<void>;

function useSubmission(reload: Refresh) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { pushToast } = useToast();
  async function submit(action: () => Promise<unknown>, title: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
      pushToast({ title, tone: 'success' });
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to save. Check the order before retrying.');
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, submit };
}

export function PickVerification({
  orderId,
  line,
  reload,
}: {
  orderId: string;
  line: StoreOrderCard['lines'][number];
  reload: Refresh;
}) {
  const [open, setOpen] = useState(false);
  const [bin, setBin] = useState('');
  const [sku, setSku] = useState('');
  const [lot, setLot] = useState('');
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('');
  const { busy, error, submit } = useSubmission(reload);
  const units = Number(qty);
  const valid = Number.isInteger(units) && units >= 1 && units <= line.qtyOrdered;
  const short = valid && units < line.qtyOrdered;
  const ready =
    valid &&
    !!bin.trim() &&
    !!sku.trim() &&
    (!line.batchNumber || !!lot.trim()) &&
    (!short || reason.trim().length >= 3);
  const field = (key: string, label: string, value: string, change: (v: string) => void) => {
    const id = 'pick-' + line.id + '-' + key;
    return (
      <FormField id={id} label={label} required>
        <Input
          id={id}
          value={value}
          disabled={busy}
          maxLength={240}
          autoComplete="off"
          onChange={(e) => change(e.target.value)}
        />
      </FormField>
    );
  };
  if (!open)
    return (
      <Button size="sm" onClick={() => setOpen(true)}>
        Scan Pick
      </Button>
    );
  return (
    <div className="wk-stack-lg">
      {field('bin', 'Scan bin', bin, setBin)}
      {field('sku', 'Scan barcode or SKU', sku, setSku)}
      {line.batchNumber && field('batch', 'Scan batch', lot, setLot)}
      {field('count', 'Units picked (1–' + line.qtyOrdered + ')', qty, setQty)}
      {short &&
        field(
          'reason',
          'Reason for ' + (line.qtyOrdered - units) + ' missing units',
          reason,
          setReason,
        )}
      {error && <p role="alert">{error}</p>}
      <div className="wk-action-row">
        <Button disabled={busy} onClick={() => setOpen(false)}>
          Close
        </Button>
        <Button
          variant="primary"
          disabled={busy || !ready}
          onClick={() =>
            void submit(
              () =>
                scanPickStoreLine(orderId, {
                  lineId: line.id,
                  scannedLocationCode: bin.trim(),
                  scannedEanOrSku: sku.trim(),
                  ...(line.batchNumber ? { scannedBatchNumber: lot.trim() } : {}),
                  qtyPicked: units,
                  verificationMethod: 'scan',
                  ...(short ? { shortReason: reason.trim() } : {}),
                }),
              'Picked ' + line.skuCode,
            )
          }
        >
          {busy ? 'Saving…' : 'Confirm pick'}
        </Button>
      </div>
    </div>
  );
}

export function DeliveryVerification({
  order,
  reload,
}: {
  order: StoreOrderCard;
  reload: Refresh;
}) {
  const [cash, setCash] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const { busy, error, submit } = useSubmission(reload);
  const cod = order.paymentMode === 'cod';
  const amount = Number(cash);
  const valid = !cod || (/^\d+(\.\d{1,2})?$/.test(cash) && amount <= order.totalInr);
  const short = cod && valid && amount < order.totalInr;
  return (
    <div className="wk-stack-lg">
      {cod && (
        <FormField id="cash-taken" label={'Cash received (₹' + order.totalInr + ' due)'} required>
          <Input
            id="cash-taken"
            inputMode="decimal"
            disabled={busy}
            value={cash}
            onChange={(e) => {
              setCash(e.target.value);
              setConfirmed(false);
            }}
          />
        </FormField>
      )}
      {!valid && cash && (
        <p role="alert">
          Enter an amount between ₹0 and ₹{order.totalInr} with at most two decimal places.
        </p>
      )}
      {short && (
        <label>
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />{' '}
          Record ₹{(order.totalInr - amount).toFixed(2)} shortfall for review
        </label>
      )}
      {error && <p role="alert">{error}</p>}
      <Button
        variant="primary"
        disabled={busy || !valid || (short && !confirmed)}
        onClick={() =>
          void submit(
            () => deliverStoreOrder(order.id, cod ? amount : undefined),
            'Delivery recorded',
          )
        }
      >
        {busy ? 'Saving…' : 'Mark Delivered'}
      </Button>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { Button, Drawer, FormField, Input, Select, useToast } from '@ops/ui';
import {
  listStoreInventory,
  placeTestDarkStoreOrder,
  type StoreInventoryRow,
} from '../../services/storeClient.js';

interface Props {
  activeStoreId: string | undefined;
  onClose: () => void;
  onCreated: () => Promise<void>;
}

export function OrderSimulator({ activeStoreId, onClose, onCreated }: Props) {
  const { pushToast } = useToast();
  const [inventory, setInventory] = useState<StoreInventoryRow[]>([]);
  const [simProdId, setSimProdId] = useState('');
  const [simQty, setSimQty] = useState('1');
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    if (!activeStoreId) return;
    listStoreInventory(activeStoreId)
      .then((rows) => {
        if (!active) return;
        setInventory(rows);
        setSimProdId(rows.find((row) => row.availableQty > 0)?.productId ?? '');
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [activeStoreId]);

  return (
    <Drawer open onClose={onClose} title="Simulate Customer Order (FEFO Reserve Test)">
      <div className="wk-stack-lg">
        {error && <p role="alert">Could not load inventory. Close and retry.</p>}
        <FormField id="sim-prod" label="In-Stock SKU">
          <Select
            id="sim-prod"
            value={simProdId}
            onChange={(e) => setSimProdId(e.target.value)}
            options={Array.from(
              new Map(
                inventory.filter((i) => i.availableQty > 0).map((i) => [i.productId, i]),
              ).values(),
            ).map((i) => ({
              value: i.productId,
              label: `${i.skuCode} — ${i.productName} (${i.availableQty} avail)`,
            }))}
          />
        </FormField>
        <FormField id="sim-qty" label="Quantity">
          <Input
            id="sim-qty"
            type="number"
            value={simQty}
            onChange={(e) => setSimQty(e.target.value)}
          />
        </FormField>
        <Button
          variant="primary"
          disabled={!simProdId || !Number.isSafeInteger(Number(simQty)) || Number(simQty) < 1}
          onClick={async () => {
            const targetStore = activeStoreId;
            if (!targetStore) {
              pushToast({
                tone: 'danger',
                title: 'Store manager user must be scoped to a dark store',
              });
              return;
            }
            try {
              const res = await placeTestDarkStoreOrder({
                warehouseId: targetStore,
                buyerFirstName: 'Aarav',
                deliveryArea: 'Indiranagar 100 Ft Rd',
                paymentMode: 'prepaid',
                lines: [{ productId: simProdId, quantity: Number(simQty) }],
              });
              pushToast({
                tone: 'success',
                title: `Order ${res.orderNumber} placed (OTP ${res.deliveryOtp})`,
              });
              onClose();
              await onCreated();
            } catch (err) {
              pushToast({
                tone: 'danger',
                title: 'Order reserve failed',
                ...(err instanceof Error ? { description: err.message } : {}),
              });
            }
          }}
        >
          Place Order & Reserve Stock
        </Button>
      </div>
    </Drawer>
  );
}

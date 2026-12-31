// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ToastProvider } from '@ops/ui';
import { DeliveryVerification, PickVerification } from '../src/features/store/OrderVerification.js';
import {
  deliverStoreOrder,
  scanPickStoreLine,
  type StoreOrderCard,
} from '../src/services/storeClient.js';

vi.mock('../src/services/storeClient.js', () => ({
  deliverStoreOrder: vi.fn(),
  scanPickStoreLine: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
const order = { id: 'order', totalInr: 500, paymentMode: 'cod' } as StoreOrderCard;
const change = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
it('requires explicit cash and a separate shortfall confirmation', async () => {
  const reload = vi.fn(async () => {});
  render(
    <ToastProvider>
      <DeliveryVerification order={order} reload={reload} />
    </ToastProvider>,
  );
  const button = screen.getByRole('button', { name: 'Mark Delivered' }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  change(/Cash received/, '510');
  expect(button.disabled).toBe(true);
  change(/Cash received/, '400');
  expect(button.disabled).toBe(true);
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(button);
  await waitFor(() => expect(reload).toHaveBeenCalledOnce());
  expect(deliverStoreOrder).toHaveBeenCalledWith('order', 400);
});
it('requires physical observations and a short pick reason', async () => {
  const line = {
    id: 'line',
    skuCode: 'ITEM',
    batchNumber: 'LOT',
    qtyOrdered: 3,
  } as StoreOrderCard['lines'][number];
  const reload = vi.fn(async () => {});
  render(
    <ToastProvider>
      <PickVerification orderId="order" line={line} reload={reload} />
    </ToastProvider>,
  );
  fireEvent.click(screen.getByText('Scan Pick'));
  expect(scanPickStoreLine).not.toHaveBeenCalled();
  change(/Scan bin/, 'A1');
  change(/Scan barcode/, 'ITEM');
  change(/Scan batch/, 'LOT');
  change(/Units picked/, '2');
  const button = screen.getByText('Confirm pick').closest('button')!;
  expect(button.disabled).toBe(true);
  change(/Reason for/, 'Damaged');
  fireEvent.click(button);
  await waitFor(() => expect(reload).toHaveBeenCalledOnce());
  expect(scanPickStoreLine).toHaveBeenCalledWith(
    'order',
    expect.objectContaining({
      qtyPicked: 2,
      scannedLocationCode: 'A1',
      scannedEanOrSku: 'ITEM',
      scannedBatchNumber: 'LOT',
      shortReason: 'Damaged',
    }),
  );
});

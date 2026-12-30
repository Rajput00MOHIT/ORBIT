import { describe, expect, it } from 'vitest';
import { finalizeOrderDelivery } from '../modules/commerce/delivery-finalizer.js';
import type { TransactionContext } from '../db/connection.js';

interface FakeOrder {
  id: string;
  warehouse_id: string;
  assigned_rider_id: string | null;
  status: string;
  bag_count: number;
  bags_scanned: number;
  payment_mode: string;
  payment_status: string;
  total_inr: string;
  cod_collected_inr: string | null;
}

interface FakeLine {
  id: string;
  client_id: string;
  product_id: string;
  location_id: string | null;
  batch_number: string | null;
  status: string;
  qty_ordered: number;
  qty_picked: number | null;
  qty_packed: number | null;
  unit_price_inr: string;
  commission_pct: string;
  commission_amount_inr: string;
}

interface FakeBalance {
  on_hand_qty_base: number;
  reserved_qty_base: number;
}

function makeFakeTx(state: {
  order: FakeOrder;
  lines: FakeLine[];
  balances: Record<string, FakeBalance>;
  settlements: Array<{ order_line_id: string; gross: number; comm: number; net: number }>;
  riderCod: number;
  events: string[];
}): TransactionContext {
  return {
    transactionId: 'tx-test',
    async query(sql: string, params: unknown[] = []) {
      if (sql.includes('FROM store_orders') && sql.includes('FOR UPDATE')) {
        return { rows: [{ ...state.order }], rowCount: 1 } as never;
      }
      if (sql.includes('FROM store_order_lines') && sql.includes('FOR UPDATE')) {
        return { rows: state.lines.map((l) => ({ ...l })), rowCount: state.lines.length } as never;
      }
      if (sql.includes('UPDATE inventory_balances')) {
        const productId = String(params[1]);
        const releaseQty = Number(params[3]);
        const deductQty = Number(params[4]);
        const bal = state.balances[productId];
        if (bal) {
          bal.reserved_qty_base = Math.max(0, bal.reserved_qty_base - releaseQty);
          bal.on_hand_qty_base = Math.max(0, bal.on_hand_qty_base - deductQty);
        }
        return { rows: [], rowCount: 1 } as never;
      }
      if (sql.includes('SELECT id FROM seller_settlement_lines')) {
        const lineId = String(params[1]);
        const found = state.settlements.find((s) => s.order_line_id === lineId);
        return { rows: found ? [{ id: found.order_line_id }] : [], rowCount: found ? 1 : 0 } as never;
      }
      if (sql.includes('INSERT INTO seller_settlement_lines')) {
        state.settlements.push({
          order_line_id: String(params[3]),
          gross: Number(params[5]),
          comm: Number(params[7]),
          net: Number(params[8]),
        });
        return { rows: [], rowCount: 1 } as never;
      }
      if (sql.includes('UPDATE store_orders')) {
        state.order.status = 'delivered';
        state.order.cod_collected_inr = String(params[1]);
        state.order.payment_status = String(params[2]);
        return { rows: [], rowCount: 1 } as never;
      }
      if (sql.includes('UPDATE riders')) {
        state.riderCod += Number(params[1]);
        return { rows: [], rowCount: 1 } as never;
      }
      if (sql.includes('INSERT INTO order_status_events')) {
        state.events.push(String(params[5]));
        return { rows: [], rowCount: 1 } as never;
      }
      return { rows: [], rowCount: 0 } as never;
    },
  };
}

describe('finalizeOrderDelivery (shared Store Floor + Rider canonical finalizer)', () => {
  it('deducts only packed units (10->8), releases full hold (3->0), skips unavailable SKU, settles 2 units, and is idempotent on replay', async () => {
    const state = {
      order: {
        id: 'ord-1',
        warehouse_id: 'wh-1',
        assigned_rider_id: 'rider-1',
        status: 'out_for_delivery',
        bag_count: 1,
        bags_scanned: 1,
        payment_mode: 'cod',
        payment_status: 'cod_pending',
        total_inr: '200.00',
        cod_collected_inr: null,
      },
      lines: [
        {
          id: 'ln-1',
          client_id: 'cl-1',
          product_id: 'sku-a',
          location_id: 'loc-1',
          batch_number: 'B1',
          status: 'packed',
          qty_ordered: 3,
          qty_picked: 2,
          qty_packed: 2,
          unit_price_inr: '100.00',
          commission_pct: '10.00',
          commission_amount_inr: '30.00',
        },
        {
          id: 'ln-2',
          client_id: 'cl-1',
          product_id: 'sku-missing',
          location_id: 'loc-2',
          batch_number: 'B2',
          status: 'unavailable',
          qty_ordered: 1,
          qty_picked: 0,
          qty_packed: 0,
          unit_price_inr: '50.00',
          commission_pct: '10.00',
          commission_amount_inr: '5.00',
        },
      ],
      balances: {
        'sku-a': { on_hand_qty_base: 10, reserved_qty_base: 3 },
        'sku-missing': { on_hand_qty_base: 0, reserved_qty_base: 1 },
      },
      settlements: [],
      riderCod: 0,
      events: [],
    };
    const tx = makeFakeTx(state);

    const first = await finalizeOrderDelivery(tx, {
      orderId: 'ord-1',
      actorType: 'rider',
      actorId: 'rider-1',
      expectedRiderId: 'rider-1',
      codCollectedInr: 200,
    });

    expect(first.alreadyDelivered).toBe(false);
    expect(first.fulfilledUnits).toBe(2);
    expect(first.settlementLinesCreated).toBe(1);
    expect(state.balances['sku-a']).toEqual({ on_hand_qty_base: 8, reserved_qty_base: 0 });
    expect(state.balances['sku-missing']).toEqual({ on_hand_qty_base: 0, reserved_qty_base: 0 });
    expect(state.settlements).toHaveLength(1);
    expect(state.settlements[0]).toEqual({ order_line_id: 'ln-1', gross: 200, comm: 20, net: 180 });
    expect(state.riderCod).toBe(200);

    // Replay through Store Floor path must NOT double-deduct stock, double-settle, or double-count rider cash
    const replay = await finalizeOrderDelivery(tx, {
      orderId: 'ord-1',
      actorType: 'staff',
      actorId: 'mgr-1',
      codCollectedInr: 200,
    });
    expect(replay.alreadyDelivered).toBe(true);
    expect(state.balances['sku-a']).toEqual({ on_hand_qty_base: 8, reserved_qty_base: 0 });
    expect(state.settlements).toHaveLength(1);
    expect(state.riderCod).toBe(200);
  });

  it('records partially_collected and ₹100 shortfall when ₹400 received on ₹500 COD order, and rejects excess COD', async () => {
    const state = {
      order: {
        id: 'ord-2',
        warehouse_id: 'wh-1',
        assigned_rider_id: 'rider-1',
        status: 'out_for_delivery',
        bag_count: 1,
        bags_scanned: 1,
        payment_mode: 'cod',
        payment_status: 'cod_pending',
        total_inr: '500.00',
        cod_collected_inr: null,
      },
      lines: [],
      balances: {},
      settlements: [],
      riderCod: 0,
      events: [],
    };
    const tx = makeFakeTx(state);

    await expect(
      finalizeOrderDelivery(tx, { orderId: 'ord-2', actorType: 'rider', actorId: 'rider-1', codCollectedInr: 550 }),
    ).rejects.toThrow(/between/);

    const res = await finalizeOrderDelivery(tx, {
      orderId: 'ord-2',
      actorType: 'staff',
      actorId: 'mgr-1',
      codCollectedInr: 400,
    });
    expect(res.paymentStatus).toBe('partially_collected');
    expect(res.codCollectedInr).toBe(400);
    expect(res.shortfallInr).toBe(100);
    expect(state.riderCod).toBe(400);
  });

  it('forces ₹0 COD collected on prepaid orders regardless of input', async () => {
    const state = {
      order: {
        id: 'ord-3',
        warehouse_id: 'wh-1',
        assigned_rider_id: 'rider-1',
        status: 'out_for_delivery',
        bag_count: 1,
        bags_scanned: 1,
        payment_mode: 'prepaid',
        payment_status: 'paid',
        total_inr: '350.00',
        cod_collected_inr: null,
      },
      lines: [],
      balances: {},
      settlements: [],
      riderCod: 0,
      events: [],
    };
    const tx = makeFakeTx(state);

    const res = await finalizeOrderDelivery(tx, {
      orderId: 'ord-3',
      actorType: 'rider',
      actorId: 'rider-1',
      codCollectedInr: 350,
    });
    expect(res.codCollectedInr).toBe(0);
    expect(res.shortfallInr).toBe(0);
    expect(state.riderCod).toBe(0);
  });

  it('BC05: rejects delivery from ready_for_dispatch or incomplete bag handover with zero stock/cash/settlement mutations', async () => {
    const readyState = {
      order: {
        id: 'ord-4',
        warehouse_id: 'wh-1',
        assigned_rider_id: 'rider-1',
        status: 'ready_for_dispatch',
        bag_count: 2,
        bags_scanned: 1,
        payment_mode: 'cod',
        payment_status: 'cod_pending',
        total_inr: '200.00',
        cod_collected_inr: null,
      },
      lines: [
        {
          id: 'ln-4',
          client_id: 'cl-1',
          product_id: 'sku-a',
          location_id: 'loc-1',
          batch_number: 'B1',
          status: 'packed',
          qty_ordered: 2,
          qty_picked: 2,
          qty_packed: 2,
          unit_price_inr: '100.00',
          commission_pct: '10.00',
          commission_amount_inr: '20.00',
        },
      ],
      balances: { 'sku-a': { on_hand_qty_base: 10, reserved_qty_base: 2 } },
      settlements: [],
      riderCod: 0,
      events: [],
    };
    const tx = makeFakeTx(readyState);

    await expect(
      finalizeOrderDelivery(tx, { orderId: 'ord-4', actorType: 'staff', actorId: 'mgr-1', codCollectedInr: 200 }),
    ).rejects.toThrow(/handover/i);
    expect(readyState.balances['sku-a']).toEqual({ on_hand_qty_base: 10, reserved_qty_base: 2 });
    expect(readyState.settlements).toHaveLength(0);
    expect(readyState.riderCod).toBe(0);

    readyState.order.status = 'out_for_delivery';
    readyState.order.bags_scanned = 1;
    await expect(
      finalizeOrderDelivery(tx, { orderId: 'ord-4', actorType: 'rider', actorId: 'rider-1', codCollectedInr: 200 }),
    ).rejects.toThrow(/bag handover/i);
    expect(readyState.balances['sku-a']).toEqual({ on_hand_qty_base: 10, reserved_qty_base: 2 });
    expect(readyState.settlements).toHaveLength(0);
    expect(readyState.riderCod).toBe(0);
  });

  it('P05: releases and deducts EVERY split-bin allocation accurately (Bin A 1->0, Bin B 9->8, total reserved 0)', async () => {
    const binBalances: Record<string, { on_hand_qty_base: number; reserved_qty_base: number }> = {
      'bal-a': { on_hand_qty_base: 1, reserved_qty_base: 1 },
      'bal-b': { on_hand_qty_base: 9, reserved_qty_base: 2 },
    };
    const allocations = [
      { id: 'alloc-a', balance_id: 'bal-a', location_id: 'loc-a', batch_number: 'LOT1', reserved_qty: 1, fulfilled_qty: 0, released: false },
      { id: 'alloc-b', balance_id: 'bal-b', location_id: 'loc-b', batch_number: 'LOT2', reserved_qty: 2, fulfilled_qty: 0, released: false },
    ];
    const order = {
      id: 'ord-split',
      warehouse_id: 'wh-1',
      assigned_rider_id: 'rider-1',
      status: 'out_for_delivery',
      bag_count: 1,
      bags_scanned: 1,
      payment_mode: 'cod',
      payment_status: 'cod_pending',
      total_inr: '200.00',
      cod_collected_inr: null as string | null,
    };
    const line = {
      id: 'ln-split',
      client_id: 'cl-1',
      product_id: 'sku-split',
      location_id: 'loc-a',
      batch_number: 'LOT1',
      status: 'packed',
      qty_ordered: 3,
      qty_picked: 2,
      qty_packed: 2,
      unit_price_inr: '100.00',
      commission_pct: '10.00',
      commission_amount_inr: '30.00',
    };
    const settlements: unknown[] = [];
    const tx: TransactionContext = {
      transactionId: 'tx-split',
      async query(sql: string, params: unknown[] = []) {
        if (sql.includes('FROM store_orders') && sql.includes('FOR UPDATE')) {
          return { rows: [{ ...order }], rowCount: 1 } as never;
        }
        if (sql.includes('FROM store_order_lines') && sql.includes('FOR UPDATE')) {
          return { rows: [{ ...line }], rowCount: 1 } as never;
        }
        if (sql.includes('FROM store_order_line_allocations')) {
          return { rows: allocations.filter((a) => !a.released), rowCount: allocations.filter((a) => !a.released).length } as never;
        }
        if (sql.includes('UPDATE inventory_balances') && sql.includes('WHERE id = $1')) {
          const bal = binBalances[String(params[0])];
          if (bal) {
            bal.reserved_qty_base = Math.max(0, bal.reserved_qty_base - Number(params[1]));
            bal.on_hand_qty_base = Math.max(0, bal.on_hand_qty_base - Number(params[2]));
          }
          return { rows: [], rowCount: 1 } as never;
        }
        if (sql.includes('UPDATE store_order_line_allocations')) {
          const a = allocations.find((row) => row.id === String(params[0]));
          if (a) {
            a.fulfilled_qty = Number(params[1]);
            a.released = true;
          }
          return { rows: [], rowCount: 1 } as never;
        }
        if (sql.includes('INSERT INTO seller_settlement_lines')) {
          settlements.push({ gross: params[5], comm: params[7], net: params[8] });
          return { rows: [], rowCount: 1 } as never;
        }
        return { rows: [], rowCount: 0 } as never;
      },
    };

    const res = await finalizeOrderDelivery(tx, {
      orderId: 'ord-split',
      actorType: 'rider',
      actorId: 'rider-1',
      expectedRiderId: 'rider-1',
      codCollectedInr: 200,
    });

    expect(res.fulfilledUnits).toBe(2);
    expect(binBalances['bal-a']).toEqual({ on_hand_qty_base: 0, reserved_qty_base: 0 });
    expect(binBalances['bal-b']).toEqual({ on_hand_qty_base: 8, reserved_qty_base: 0 });
    expect(allocations.every((a) => a.released)).toBe(true);
    expect(allocations[0]!.fulfilled_qty).toBe(1);
    expect(allocations[1]!.fulfilled_qty).toBe(1);
    expect(settlements).toHaveLength(1);
  });
});

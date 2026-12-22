/// <reference types="vite/client" />
import 'fake-indexeddb/auto';
import returnsSource from '../../../docs/examples/customer_returns.omd?raw';
import { beforeAll, describe, expect, it } from 'vitest';
import { branchManager } from '../../db/branchManager';
import { DEFAULT_MODULES, ensureDemoSeeded } from '../../db/seedData';
import { DEMO_USERS } from '../../types/auth';
import { RecordData } from '../evaluator';
import { parseOmd } from '../parser';
import { OmdConfig, OmdModuleRecord } from '../types';

const user = (id: string) => DEMO_USERS.find((u) => u.id === id)!;
const admin = user('usr_admin');
const owner = user('usr_owner');
const supervisor = user('usr_sup_a');

const cfg = (id: string): OmdConfig => {
  const parsed = parseOmd(DEFAULT_MODULES.find((m) => m.id === id)!.source);
  if (!parsed.ok) throw new Error(`Unparseable seed module ${id}`);
  return parsed.config;
};

let modules: OmdModuleRecord[];
beforeAll(async () => {
  modules = await ensureDemoSeeded(true);
});

const row = async (moduleId: string, pk: string): Promise<RecordData> => {
  const c = cfg(moduleId);
  const rows = await branchManager.readBranchSnapshot(c);
  return rows.find((r) => String(r[c.database.primary_key]) === pk)!;
};

const run = (moduleId: string, rec: RecordData, name: string, who = admin, values: RecordData = {}) => {
  const c = cfg(moduleId);
  const tr = c.workflow!.transitions.find((t) => t.name === name)!;
  return branchManager.executeWorkflowTransition(c, rec, tr, modules, who, values);
};

describe('goods receipt books what arrived, not what was ordered', () => {
  it('short delivery adds only the received kg', async () => {
    const before = Number((await row('raw_materials', 'RM-003')).available_stock_kg);
    const po = await row('purchase_orders', 'PO-2026-0001'); // 400 kg ordered
    await run('purchase_orders', po, 'receive_po', supervisor, { received_qty_kg: 380 });
    const rm = await row('raw_materials', 'RM-003');
    expect(Number(rm.available_stock_kg)).toBe(before + 380);
    expect(rm.stock_status).toBe('In_Stock'); // 515 kg is above its 150 kg reorder level
  });

  it('refuses a receipt more than 10% over the PO', async () => {
    const po = await row('purchase_orders', 'PO-2026-0002'); // 500 kg ordered
    await expect(
      run('purchase_orders', po, 'receive_po', supervisor, { received_qty_kg: 600 }),
    ).rejects.toThrow(/10% over/);
  });

  it('will not let an edit mark a PO Received (that would skip the restock)', async () => {
    const po = await row('purchase_orders', 'PO-2026-0002');
    await expect(
      branchManager.updateRecordWithAutomation(cfg('purchase_orders'), { ...po, po_status: 'Received' }, owner),
    ).rejects.toThrow(/workflow action/);
  });
});

describe('batch yield is judged against the product standard', () => {
  it('fills the std weight from the FG, credits FG and books real machine hours', async () => {
    const fgBefore = Number((await row('finished_goods', 'FG-001')).available_pcs);
    const hoursBefore = Number(
      (await branchManager.readBranchSnapshot(cfg('machines'))).find((m) => m.machine_code === 'CH-01')!
        .total_run_hours,
    );
    const { savedRecord: batch } = await branchManager.createRecordWithAutomation(
      cfg('daily_batch_log'),
      { machine_code: 'CH-01', materials: [{ material_sku: 'RM-001', qty_kg: 20 }], fg_sku: 'FG-001', status: 'Completed' },
      modules,
      supervisor,
    );
    expect(batch.status).toBe('Running'); // a new batch cannot skip straight to Completed
    expect(batch.unit_weight_kg).toBe(0.02);

    // 20 kg at 20 g/pc makes at most 1000 pcs.
    await expect(
      run('daily_batch_log', batch, 'complete_batch', supervisor, { good_output_pcs: 1200 }),
    ).rejects.toThrow(/more than the issued material/);

    const { savedRecord: done } = await run('daily_batch_log', batch, 'complete_batch', supervisor, {
      good_output_pcs: 980,
    });
    expect(done.status).toBe('Completed');
    expect(done.scrap_pct).toBe(2);
    expect(Number((await row('finished_goods', 'FG-001')).available_pcs)).toBe(fgBefore + 980);
    const machine = (await branchManager.readBranchSnapshot(cfg('machines'))).find((m) => m.machine_code === 'CH-01')!;
    expect(typeof done.run_hours).toBe('number');
    expect(Number(machine.total_run_hours)).toBeCloseTo(hoursBefore + Number(done.run_hours), 2);
    expect(machine.status).toBe('Operational');
  });

  it('holds a high-scrap lot for QC, and only the owner can accept it', async () => {
    const fgBefore = Number((await row('finished_goods', 'FG-002')).available_pcs);
    const { savedRecord: batch } = await branchManager.createRecordWithAutomation(
      cfg('daily_batch_log'),
      { machine_code: 'TR-04', materials: [{ material_sku: 'RM-002', qty_kg: 10 }], fg_sku: 'FG-002' },
      modules,
      supervisor,
    );
    // 10 kg at 25 g/pc = 400 std; 360 good is 10% scrap.
    const { savedRecord: held } = await run('daily_batch_log', batch, 'complete_batch', supervisor, {
      good_output_pcs: 360,
    });
    expect(held.status).toBe('QC_Hold');
    expect(Number((await row('finished_goods', 'FG-002')).available_pcs)).toBe(fgBefore);

    await expect(run('daily_batch_log', held, 'accept_qc', supervisor)).rejects.toThrow(/cannot run/);
    const { savedRecord: accepted } = await run('daily_batch_log', held, 'accept_qc', owner, {
      good_output_pcs: 350,
    });
    expect(accepted.status).toBe('Completed');
    expect(Number((await row('finished_goods', 'FG-002')).available_pcs)).toBe(fgBefore + 350);
  });

  it('lets an admin edit a running batch without tripping its own machine lock', async () => {
    const running = await row('daily_batch_log', 'BTH-2026-0004');
    const { savedRecord } = await branchManager.updateRecordWithAutomation(
      cfg('daily_batch_log'),
      { ...running, operator_notes: 'Tool change at 14:10' },
      admin,
    );
    expect(savedRecord.operator_notes).toBe('Tool change at 14:10');
  });

  it('posts an approved output recount to FG stock', async () => {
    const fgBefore = Number((await row('finished_goods', 'FG-002')).available_pcs);
    await branchManager.resolveGovernanceRequest('CR-SEED01', 'approved', owner, modules); // 2330 -> 2365
    expect(Number((await row('finished_goods', 'FG-002')).available_pcs)).toBe(fgBefore + 35);
  });
});

describe('sales: stock is committed at dispatch, invoices follow dispatch', () => {
  const newOrder = (qty: number) =>
    branchManager.createRecordWithAutomation(
      cfg('outlet_sales'),
      { fg_sku: 'FG-003', customer_name: 'Test Buyer', qty_pcs: qty, unit_price_inr: 11.5 },
      modules,
      owner,
    );

  it('re-checks stock at dispatch, so two orders cannot ship the same pieces', async () => {
    const stock = Number((await row('finished_goods', 'FG-003')).available_pcs);
    const { savedRecord: a } = await newOrder(stock - 100);
    const { savedRecord: b } = await newOrder(200);
    await run('outlet_sales', a, 'dispatch_order', owner);
    await expect(run('outlet_sales', b, 'dispatch_order', owner)).rejects.toThrow(/Insufficient/);

    // Paying for the shipped order must not trip the stock check.
    const shipped = await row('outlet_sales', String(a.order_id));
    await expect(branchManager.markRecordPaid(cfg('outlet_sales'), shipped, owner)).resolves.toBeTruthy();
  });

  it('cannot invoice an order that never left the warehouse', async () => {
    const { savedRecord } = await newOrder(10);
    await expect(run('outlet_sales', savedRecord, 'finalize_invoice', owner)).rejects.toThrow(/Cannot transition/);
  });

  it('moves stock by the difference when a dispatched qty is corrected', async () => {
    const { savedRecord } = await newOrder(20);
    const { savedRecord: shipped } = await run('outlet_sales', savedRecord, 'dispatch_order', owner);
    const before = Number((await row('finished_goods', 'FG-003')).available_pcs);
    await branchManager.updateRecordWithAutomation(
      cfg('outlet_sales'),
      { ...shipped, qty_pcs: 15 },
      owner,
      undefined,
      'outlet_sales',
      modules,
    );
    expect(Number((await row('finished_goods', 'FG-003')).available_pcs)).toBe(before + 5);
  });
});

describe('the LANG.md worked example (customer returns) runs as written', () => {
  it('restocks only the pieces that pass inspection', async () => {
    const parsed = parseOmd(returnsSource);
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
    const rma = parsed.config;
    const { savedRecord: order } = await branchManager.createRecordWithAutomation(
      cfg('outlet_sales'),
      { fg_sku: 'FG-001', customer_name: 'Return Test', qty_pcs: 10, unit_price_inr: 6.5 },
      modules,
      owner,
    );
    await run('outlet_sales', order, 'dispatch_order', owner);
    const fgBefore = Number((await row('finished_goods', 'FG-001')).available_pcs);

    await expect(
      branchManager.createRecordWithAutomation(rma, { order_id: order.order_id, qty_returned_pcs: 11 }, modules, owner),
    ).rejects.toThrow(/than were shipped/);
    const { savedRecord: ret } = await branchManager.createRecordWithAutomation(
      rma,
      { order_id: order.order_id, qty_returned_pcs: 10 },
      modules,
      owner,
    );
    expect(ret.fg_sku).toBe('FG-001'); // auto_fill from the invoice
    const inspect = rma.workflow!.transitions[0];
    await expect(
      branchManager.executeWorkflowTransition(rma, ret, inspect, modules, owner, { qty_restock_pcs: 12 }),
    ).rejects.toThrow(/more pieces than came back/);
    const { savedRecord: done } = await branchManager.executeWorkflowTransition(rma, ret, inspect, modules, owner, {
      qty_restock_pcs: 8,
    });
    expect(done.reject_pct).toBe(20);
    expect(Number((await row('finished_goods', 'FG-001')).available_pcs)).toBe(fgBefore + 8);
  });
});

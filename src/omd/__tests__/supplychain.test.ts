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

describe('corrections and deletes keep the stock ledger whole', () => {
  const rmStock = async (sku: string) => Number((await row('raw_materials', sku)).available_stock_kg);
  const machine = async (code: string) =>
    (await branchManager.readBranchSnapshot(cfg('machines'))).find((m) => m.machine_code === code)!;
  const startBatch = () =>
    branchManager.createRecordWithAutomation(
      cfg('daily_batch_log'),
      { machine_code: 'CH-01', materials: [{ material_sku: 'RM-001', qty_kg: 20 }], fg_sku: 'FG-001' },
      modules,
      supervisor,
    );
  const edit = (rec: RecordData, who = admin) =>
    branchManager.updateRecordWithAutomation(cfg('daily_batch_log'), rec, who, undefined, 'daily_batch_log', modules);

  it('re-posts raw stock when the material issued on a running batch is corrected', async () => {
    const rm1 = await rmStock('RM-001');
    const rm4 = await rmStock('RM-004');
    const { savedRecord: batch } = await startBatch();
    expect(await rmStock('RM-001')).toBe(rm1 - 20);
    await edit({
      ...batch,
      materials: [
        { material_sku: 'RM-001', qty_kg: 25 },
        { material_sku: 'RM-004', qty_kg: 5 },
      ],
    });
    expect(await rmStock('RM-001')).toBe(rm1 - 25);
    expect(await rmStock('RM-004')).toBe(rm4 - 5);

    // The machine it holds can't be swapped: CH-01 would stay Busy forever.
    await expect(edit({ ...(await row('daily_batch_log', String(batch.batch_id))), machine_code: 'TR-04' })).rejects.toThrow(
      /can't change from CH-01/,
    );

    // Only admin may delete; deleting puts the material back and frees the machine.
    await expect(
      branchManager.deleteRecord(cfg('daily_batch_log'), String(batch.batch_id), owner, modules),
    ).rejects.toThrow(/cannot delete/);
    expect((await machine('CH-01')).status).toBe('Busy');
    await branchManager.deleteRecord(cfg('daily_batch_log'), String(batch.batch_id), admin, modules);
    expect(await rmStock('RM-001')).toBe(rm1);
    expect(await rmStock('RM-004')).toBe(rm4);
    expect((await machine('CH-01')).status).toBe('Operational');
  });

  it('deleting a dispatched order returns its pieces; a copied draft cannot fake a posting', async () => {
    const fg = async () => Number((await row('finished_goods', 'FG-002')).available_pcs);
    const start = await fg();
    const { savedRecord: order } = await branchManager.createRecordWithAutomation(
      cfg('outlet_sales'),
      { fg_sku: 'FG-002', customer_name: 'Delete Test', qty_pcs: 30, unit_price_inr: 9, _posted_triggers: ['deduct_fg_on_dispatch'] },
      modules,
      owner,
    );
    expect(order._posted_triggers).toEqual([]);
    await branchManager.deleteRecord(cfg('outlet_sales'), String(order.order_id), admin, modules);
    expect(await fg()).toBe(start); // never shipped, so nothing to return

    const { savedRecord: o2 } = await branchManager.createRecordWithAutomation(
      cfg('outlet_sales'),
      { fg_sku: 'FG-002', customer_name: 'Delete Test', qty_pcs: 30, unit_price_inr: 9 },
      modules,
      owner,
    );
    await run('outlet_sales', o2, 'dispatch_order', owner);
    expect(await fg()).toBe(start - 30);
    await branchManager.deleteRecord(cfg('outlet_sales'), String(o2.order_id), admin, modules);
    expect(await fg()).toBe(start);
  });

  it('Excel import obeys can_create like the form does', async () => {
    await expect(
      branchManager.bulkImportRecords(cfg('expenses_ledger'), [{ category: 'Rent', amount_inr: 1 }], supervisor),
    ).rejects.toThrow(/cannot create/);
  });

  it('a change request needs a second person to approve it', async () => {
    const c = cfg('daily_batch_log');
    const mod = modules.find((m) => m.id === 'daily_batch_log')!;
    const done = await row('daily_batch_log', 'BTH-2026-0001');
    const req = await branchManager.submitGovernanceChangeRequest(
      mod,
      c,
      done,
      { ...done, good_output_pcs: 2430 },
      'Recount',
      owner,
    );
    await expect(branchManager.resolveGovernanceRequest(req.id, 'approved', owner, modules)).rejects.toThrow(
      /another approver/,
    );
    await expect(
      branchManager.resolveGovernanceRequest(req.id, 'approved', supervisor, modules),
    ).rejects.toThrow(/cannot review/);
    const fgBefore = Number((await row('finished_goods', 'FG-001')).available_pcs);
    await branchManager.resolveGovernanceRequest(req.id, 'approved', admin, modules);
    expect(Number((await row('finished_goods', 'FG-001')).available_pcs)).toBe(fgBefore - 10);
  });
});

describe('seeded history', () => {
  it('deleting the seeded invoiced order returns the pieces it shipped', async () => {
    const before = Number((await row('finished_goods', 'FG-001')).available_pcs);
    await branchManager.deleteRecord(cfg('outlet_sales'), 'INV-2026-0001', admin, modules);
    expect(Number((await row('finished_goods', 'FG-001')).available_pcs)).toBe(before + 2500);
  });
});

import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { branchManager } from '../../db/branchManager';
import { DEFAULT_MODULES, ensureDemoSeeded, isDemoDataOutdated } from '../../db/seedData';
import { DEMO_USERS } from '../../types/auth';
import { generateTallyXml, recordsToCsv, sampleTemplateRow, tallyVoucherType } from '../../utils/tallyExport';
import { traceLot } from '../../utils/lotTrace';
import { computeRecordFields, RecordData } from '../evaluator';
import { parseOmd } from '../parser';
import { OmdConfig, OmdModuleRecord } from '../types';

const user = (id: string) => DEMO_USERS.find((u) => u.id === id)!;
const admin = user('usr_admin');
const owner = user('usr_owner');
const supervisor = user('usr_sup_a');
const outletB = user('usr_mgr_b');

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
const num = async (moduleId: string, pk: string, field: string) => Number((await row(moduleId, pk))[field]);
const run = (moduleId: string, rec: RecordData, name: string, who = admin, values: RecordData = {}) => {
  const c = cfg(moduleId);
  const tr = c.workflow!.transitions.find((t) => t.name === name)!;
  return branchManager.executeWorkflowTransition(c, rec, tr, modules, who, values);
};
const create = (moduleId: string, draft: RecordData, who = admin) =>
  branchManager.createRecordWithAutomation(cfg(moduleId), draft, modules, who);
const edit = (moduleId: string, rec: RecordData, who = admin) =>
  branchManager.updateRecordWithAutomation(cfg(moduleId), rec, who, undefined, moduleId, modules);

describe('stock counts: book vs counted, a reason, a second person, then posted', () => {
  it('takes the book figure from the system, needs a second approver and posts the variance', async () => {
    const stock = await num('raw_materials', 'RM-004', 'available_stock_kg');
    // A typed "book" figure is ignored: the count snapshots the system stock.
    const { savedRecord: count } = await create(
      'stock_counts',
      { item_kind: 'Raw_Material', material_sku: 'RM-004', book_qty: 9999, counted_qty: stock - 5, reason_code: 'Cycle_Count' },
      owner,
    );
    expect(count.book_qty).toBe(stock);
    expect(count.variance_qty).toBe(-5);

    await expect(run('stock_counts', count, 'approve_count', supervisor)).rejects.toThrow(/cannot run/);
    await expect(run('stock_counts', count, 'approve_count', owner)).rejects.toThrow(/someone else/);
    const { savedRecord: approved } = await run('stock_counts', count, 'approve_count', admin);
    expect(approved.approved_by).toBe(admin.name);
    expect(await num('raw_materials', 'RM-004', 'available_stock_kg')).toBe(stock - 5);

    // Approved counts are closed.
    await expect(edit('stock_counts', { ...approved, counted_qty: 1 })).rejects.toThrow(/locked/);
  });

  it('refuses typing a new stock figure on the master, and a write-off without a note', async () => {
    const rm = await row('raw_materials', 'RM-001');
    await expect(edit('raw_materials', { ...rm, available_stock_kg: 9000 })).rejects.toThrow(/stock count/);
    await expect(
      create('stock_counts', { item_kind: 'Finished_Good', fg_sku: 'FG-003', counted_qty: 10, reason_code: 'Theft_Loss' }),
    ).rejects.toThrow(/Write what happened/);
  });
});

describe('GST on sales and purchases', () => {
  const order = (extra: RecordData) =>
    create(
      'outlet_sales',
      { fg_sku: 'FG-001', customer_name: 'Tax Test', qty_pcs: 100, unit_price_inr: 10, ...extra },
      owner,
    );

  it('splits CGST + SGST inside Maharashtra and charges IGST across states', async () => {
    const { savedRecord: intra } = await order({ place_of_supply: 'Maharashtra' });
    expect(intra.hsn_code).toBe('7318');
    expect(intra.taxable_value_inr).toBe(1000);
    expect([intra.cgst_inr, intra.sgst_inr, intra.igst_inr]).toEqual([90, 90, null]);
    expect(intra.order_total_inr).toBe(1180);

    const { savedRecord: inter } = await order({ place_of_supply: 'Karnataka' });
    expect([inter.supply_type, inter.cgst_inr, inter.igst_inr]).toEqual(['Inter_State', null, 180]);
  });

  it('splits the GST so CGST + SGST is the GST to the paisa', () => {
    // Each half rounded on its own drifts a paisa (₹6.50 × 18%: 0.585 + 0.585 vs 1.17).
    for (const [id, base] of [
      ['outlet_sales', (q: number, p: number) => ({ qty_pcs: q, unit_price_inr: p })],
      ['purchase_orders', (q: number, p: number) => ({ received_qty_kg: q, accepted_qty_kg: q, po_rate_inr: p })],
    ] as const) {
      const c = cfg(id);
      for (let q = 1; q <= 20; q += 1) {
        for (const p of [6.5, 4.25, 0.35, 12.1, 7.77, 3.33]) {
          const r = computeRecordFields(c.schema, { ...base(q, p), gst_rate_pct: 18, supply_type: 'Intra_State' }, c.sub_schemas);
          expect(r.gst_inr).not.toBeNull();
          expect(Math.round((Number(r.cgst_inr) + Number(r.sgst_inr)) * 100)).toBe(Math.round(Number(r.gst_inr) * 100));
        }
      }
    }
  });

  it('checks the GSTIN format and asks for an e-way bill above ₹50,000 at dispatch', async () => {
    await expect(order({ customer_gstin: '27-not-a-gstin' })).rejects.toThrow(/doesn't look right/);
    const { savedRecord: big } = await order({ qty_pcs: 8000, unit_price_inr: 6.5 }); // ₹61,360 incl. GST
    await expect(run('outlet_sales', big, 'dispatch_order', owner)).rejects.toThrow(/e-way bill/);
    const withBill = (await edit('outlet_sales', { ...big, eway_bill_no: '271234567890' }, owner)).savedRecord;
    await expect(run('outlet_sales', withBill, 'dispatch_order', owner)).resolves.toBeTruthy();
  });

  it('bills the supplier on accepted kg with input GST, and a debit note for rejects', async () => {
    const po = await row('purchase_orders', 'PO-2026-0001'); // 400 kg brass from Gujarat at ₹640
    await expect(
      run('purchase_orders', po, 'receive_po', supervisor, { received_qty_kg: 390, accepted_qty_kg: 400, heat_lot_no: 'X' }),
    ).rejects.toThrow(/can't be more than the kg received/);
    await expect(
      run('purchase_orders', po, 'receive_po', supervisor, { received_qty_kg: 390, accepted_qty_kg: 380, heat_lot_no: '  ' }),
    ).rejects.toThrow(/Heat \/ Lot No/);
    const { savedRecord: got } = await run('purchase_orders', po, 'receive_po', supervisor, {
      received_qty_kg: 390,
      accepted_qty_kg: 380,
      heat_lot_no: 'JBE-C360-0533',
    });
    expect(got.rejected_qty_kg).toBe(10);
    expect(got.bill_taxable_inr).toBe(243200);
    expect([got.supply_type, got.igst_inr, got.cgst_inr]).toEqual(['Inter_State', 43776, null]);
    expect(got.bill_total_inr).toBe(286976);
    expect(got.debit_note_inr).toBe(7552);
  });
});

describe('moving-average cost and supplier rejects at goods receipt', () => {
  it('restocks only accepted kg and re-averages the material cost', async () => {
    const before = await row('raw_materials', 'RM-001'); // 1240 kg at ₹285 (minus any test use)
    const po = await row('purchase_orders', 'PO-2026-0002'); // 500 kg at ₹285
    const repriced = (await edit('purchase_orders', { ...po, po_rate_inr: 300 })).savedRecord;
    await run('purchase_orders', repriced, 'receive_po', supervisor, {
      received_qty_kg: 500,
      accepted_qty_kg: 480,
      heat_lot_no: 'JSL-H24002',
    });
    const after = await row('raw_materials', 'RM-001');
    const stock = Number(before.available_stock_kg);
    expect(Number(after.available_stock_kg)).toBe(stock + 480);
    const avg = (stock * Number(before.cost_per_kg_inr) + 480 * 300) / (stock + 480);
    expect(Number(after.cost_per_kg_inr)).toBeCloseTo(avg, 2);
    // The master's own formula follows the posting.
    expect(Number(after.stock_value_inr)).toBeCloseTo(Number(after.available_stock_kg) * Number(after.cost_per_kg_inr), 1);
  });
});

describe('heat / lot traceability from coil to customer', () => {
  it('needs a matching coil lot on every line before a batch completes', async () => {
    const { savedRecord: batch } = await create(
      'daily_batch_log',
      { machine_code: 'TR-04', materials: [{ material_sku: 'RM-002', qty_kg: 10 }], fg_sku: 'FG-002' },
      supervisor,
    );
    await expect(run('daily_batch_log', batch, 'complete_batch', supervisor, { good_output_pcs: 390 })).rejects.toThrow(
      /coil lot/,
    );
    await expect(
      edit('daily_batch_log', { ...batch, materials: [{ material_sku: 'RM-002', qty_kg: 10, lot_po_id: 'PO-2026-0003' }] }),
    ).rejects.toThrow(/different raw material/);
    const lotted = (
      await edit('daily_batch_log', { ...batch, materials: [{ material_sku: 'RM-002', qty_kg: 10, lot_po_id: 'PO-2026-0004' }] })
    ).savedRecord;
    expect((lotted.materials as RecordData[])[0].heat_lot_no).toBe('TSLP-8826');
    const { savedRecord: done } = await run('daily_batch_log', lotted, 'complete_batch', supervisor, { good_output_pcs: 390 });
    expect(done.status).toBe('Completed');
  });

  it('offers only lots of the line’s own material', async () => {
    const link = cfg('daily_batch_log').correlations.find((l) => l.local_field === 'materials.lot_po_id')!;
    const lots = await branchManager.queryCorrelationOptions(
      { ...link, local_field: 'lot_po_id' },
      admin,
      cfg('daily_batch_log'),
      { material_sku: 'RM-001' },
    );
    expect(lots.map((o) => o.key)).toContain('PO-2026-0003');
    expect(lots.every((o) => o.raw?.material_sku === 'RM-001')).toBe(true);
  });

  it('ships bulk orders only with a batch of the same product', async () => {
    const { savedRecord: order } = await create(
      'outlet_sales',
      { order_type: 'Bulk_Order', fg_sku: 'FG-001', customer_name: 'Trace Test', qty_pcs: 50, unit_price_inr: 6.5 },
      owner,
    );
    await expect(run('outlet_sales', order, 'dispatch_order', owner)).rejects.toThrow(/batch \(lot\) number/);
    await expect(edit('outlet_sales', { ...order, batch_ref: 'BTH-2026-0002' }, owner)).rejects.toThrow(/different product/);
    const traced = (await edit('outlet_sales', { ...order, batch_ref: 'BTH-2026-0001' }, owner)).savedRecord;
    await expect(run('outlet_sales', traced, 'dispatch_order', owner)).resolves.toBeTruthy();
  });
});

describe('pieces at a vendor are not sellable stock', () => {
  it('moves pieces out of FG when they leave, and back only as they return', async () => {
    const fg = () => row('finished_goods', 'FG-001');
    const start = await fg();
    const leg = (draft: RecordData) =>
      create(
        'vendor_works',
        {
          outlet_id: 'OUTLET-A',
          batch_ref: 'BTH-2026-0001',
          hop_seq: 3,
          from_place: 'Plant A dispatch bay',
          vendor_code: 'VND-001',
          to_place: 'Shree Balaji Zinc Coaters',
          process_step: 'Zinc_Coating',
          ...draft,
        },
        supervisor,
      );
    const { savedRecord: out } = await leg({ from_type: 'Plant', qty_sent_pcs: 500 });
    expect(out.fg_sku).toBe('FG-001');
    let now = await fg();
    expect(Number(now.available_pcs)).toBe(Number(start.available_pcs) - 500);
    expect(Number(now.at_vendor_pcs)).toBe(Number(start.at_vendor_pcs) + 500);

    // 50 go on from the coater to the lab; the rest come back, 10 lost.
    const { savedRecord: fwd } = await leg({
      from_type: 'Vendor',
      prev_work_id: out.work_id,
      vendor_code: 'VND-002',
      to_place: 'Deccan Metallurgical Testing Lab',
      qty_sent_pcs: 50,
    });
    await expect(
      leg({ from_type: 'Vendor', prev_work_id: out.work_id, vendor_code: 'VND-002', qty_sent_pcs: 460 }),
    ).rejects.toThrow(/still at that vendor/);
    const back = await row('vendor_works', String(out.work_id));
    expect(back.qty_forwarded_pcs).toBe(50);
    await expect(run('vendor_works', back, 'mark_returned', supervisor, { qty_returned_pcs: 460 })).rejects.toThrow(
      /More pieces back/,
    );
    const { savedRecord: closed } = await run('vendor_works', back, 'mark_returned', supervisor, { qty_returned_pcs: 440 });
    expect(closed.shortfall_pcs).toBe(10);
    now = await fg();
    expect(Number(now.available_pcs)).toBe(Number(start.available_pcs) - 500 + 440);
    expect(Number(now.at_vendor_pcs)).toBe(Number(start.at_vendor_pcs) + 50);

    // The stage helper the tower uses goes through the workflow too.
    await branchManager.advanceVendorWorkStage(cfg('vendor_works'), fwd, 'Returned', 'Call', 'Lab done', supervisor, 48, undefined, modules);
    expect((await row('vendor_works', String(fwd.work_id))).last_update_note).toBe('Lab done');
    now = await fg();
    expect(Number(now.available_pcs)).toBe(Number(start.available_pcs) - 500 + 440 + 48);
    expect(Number(now.at_vendor_pcs)).toBe(Number(start.at_vendor_pcs));
  });

  it('does not touch FG for a sample from a lot still on QC hold', async () => {
    const before = await num('finished_goods', 'FG-003', 'available_pcs');
    await create(
      'vendor_works',
      {
        outlet_id: 'OUTLET-A',
        batch_ref: 'BTH-2026-0003',
        hop_seq: 2,
        from_type: 'Plant',
        from_place: 'QC Hold Cage',
        vendor_code: 'VND-002',
        to_place: 'Deccan Metallurgical Testing Lab',
        process_step: 'Lab_Testing',
        qty_sent_pcs: 20,
      },
      admin,
    );
    expect(await num('finished_goods', 'FG-003', 'available_pcs')).toBe(before);
  });
});

describe('customer returns and part payments', () => {
  it('records part payments, refuses overpaying, and credits the invoice for a return', async () => {
    const inv = await row('outlet_sales', 'INV-2026-0002'); // ₹16,284 incl. GST, ₹8,000 paid
    expect([inv.amount_paid_inr, inv.balance_due_inr, inv.payment_status]).toEqual([8000, 8284, 'Partial']);
    await expect(branchManager.recordPayment(cfg('outlet_sales'), inv, 9000, outletB)).rejects.toThrow(/outstanding/);

    // 20 pcs come back; 15 pass inspection.
    const fgBefore = await num('finished_goods', 'FG-003', 'available_pcs');
    const { savedRecord: rma } = await create(
      'customer_returns',
      { outlet_id: 'OUTLET-B', order_id: 'INV-2026-0002', qty_returned_pcs: 20, reason: 'Thread_Damage' },
      outletB,
    );
    expect(rma.credit_note_inr).toBe(271.4);
    expect([rma.taxable_value_inr, rma.cgst_inr, rma.sgst_inr, rma.igst_inr]).toEqual([230, 20.7, 20.7, null]);
    await run('customer_returns', rma, 'inspect', owner, { qty_restock_pcs: 15 });
    expect(await num('finished_goods', 'FG-003', 'available_pcs')).toBe(fgBefore + 15);
    const credited = await row('outlet_sales', 'INV-2026-0002');
    expect(credited.credited_inr).toBe(271.4);

    // The balance left after the credit note settles it.
    await branchManager.markRecordPaid(cfg('outlet_sales'), credited, outletB);
    const paid = await row('outlet_sales', 'INV-2026-0002');
    expect([paid.balance_due_inr, paid.payment_status]).toEqual([0, 'Paid']);
    expect((paid.payments as RecordData[]).length).toBe(2);
    expect(paid.paid_at).toBeTruthy();
  });

  it('takes payments on a received (locked) PO but no other edits', async () => {
    const po = await row('purchase_orders', 'PO-2026-0006'); // received, unpaid
    await expect(edit('purchase_orders', { ...po, po_rate_inr: 1 })).rejects.toThrow(/locked/);
    const { savedRecord } = await branchManager.recordPayment(cfg('purchase_orders'), po, 50000, owner, 'Bank', 'UTR-1');
    expect([savedRecord.payment_status, savedRecord.balance_due_inr]).toEqual(['Partial', 60005.5]);
  });
});

describe('stock never goes below zero', () => {
  it('refuses deleting a completed batch whose output has been sold', async () => {
    const fgStock = await num('finished_goods', 'FG-002', 'available_pcs');
    const { savedRecord: big } = await create(
      'outlet_sales',
      { fg_sku: 'FG-002', customer_name: 'Drain', qty_pcs: fgStock, unit_price_inr: 1, eway_bill_no: '271234567891' },
      owner,
    );
    await run('outlet_sales', big, 'dispatch_order', owner);
    await expect(branchManager.deleteRecord(cfg('daily_batch_log'), 'BTH-2026-0002', admin, modules)).rejects.toThrow(
      /Not enough on FG-002/,
    );
    expect(await row('daily_batch_log', 'BTH-2026-0002')).toBeTruthy();
  });

  it('refuses raising a running batch’s material above what is in stock', async () => {
    const stock = await num('raw_materials', 'RM-003', 'available_stock_kg');
    const batch = await row('daily_batch_log', 'BTH-2026-0004');
    const lines = batch.materials as RecordData[];
    await expect(
      edit('daily_batch_log', { ...batch, materials: [...lines, { material_sku: 'RM-003', qty_kg: stock + 1 }] }),
    ).rejects.toThrow(/Not enough on RM-003/);
    expect(await num('raw_materials', 'RM-003', 'available_stock_kg')).toBe(stock);
  });
});

describe('Excel import is history, and admin-only where it skips a process', () => {
  it('refuses a non-admin, never overwrites, and posts nothing', async () => {
    const rows = [{ order_id: 'INV-2026-0001', fg_sku: 'FG-001', customer_name: 'Dup', qty_pcs: 1, unit_price_inr: 1 }];
    await expect(branchManager.bulkImportRecords(cfg('outlet_sales'), rows, owner)).rejects.toThrow(/Only an admin/);
    const fg = await num('finished_goods', 'FG-001', 'available_pcs');
    const res = await branchManager.bulkImportRecords(
      cfg('outlet_sales'),
      [
        ...rows,
        { order_id: 'INV-2025-0900', outlet_id: 'OUTLET-A', fg_sku: 'FG-001', customer_name: 'Old', qty_pcs: 100, unit_price_inr: 6, status: 'Dispatched' },
      ],
      admin,
    );
    expect(res.imported).toBe(1);
    expect(res.errors[0]).toMatch(/already exists/);
    expect(await num('finished_goods', 'FG-001', 'available_pcs')).toBe(fg);
    // Deleting imported history reverses nothing, because nothing was posted.
    await branchManager.deleteRecord(cfg('outlet_sales'), 'INV-2025-0900', admin, modules);
    expect(await num('finished_goods', 'FG-001', 'available_pcs')).toBe(fg);
  });
});

describe('small engine fixes', () => {
  it('notes that a machine was freed by a delete, not a completion', async () => {
    const { savedRecord: b } = await create(
      'daily_batch_log',
      { machine_code: 'CH-01', materials: [{ material_sku: 'RM-001', qty_kg: 5 }], fg_sku: 'FG-001' },
      admin,
    );
    await branchManager.deleteRecord(cfg('daily_batch_log'), String(b.batch_id), admin, modules);
    const ch01 = (await branchManager.readBranchSnapshot(cfg('machines'))).find((m) => m.machine_code === 'CH-01')!;
    expect(ch01.last_batch_summary).toMatch(/deleted/);
  });
});

describe('Tally export carries GST on its own ledgers', () => {
  it('splits a sales voucher into party, sales and CGST/SGST, with GSTIN and place of supply', async () => {
    const { generateTallyXml } = await import('../../utils/tallyExport');
    const inv = await row('outlet_sales', 'INV-2026-0001');
    const xml = generateTallyXml(cfg('outlet_sales'), [inv]);
    expect(xml).toContain('<PARTYGSTIN>27AABCB4521K1Z3</PARTYGSTIN>');
    expect(xml).toContain('<PLACEOFSUPPLY>Maharashtra</PLACEOFSUPPLY>');
    expect(xml).toMatch(/<LEDGERNAME>Bharat Auto Components Pvt Ltd<\/LEDGERNAME>\s*<ISDEEMEDPOSITIVE>Yes<\/ISDEEMEDPOSITIVE>\s*<AMOUNT>-17641.00/);
    expect(xml).toMatch(/>Sales A\/c<\/LEDGERNAME>\s*<ISDEEMEDPOSITIVE>No<\/ISDEEMEDPOSITIVE>\s*<AMOUNT>14950.00/);
    expect(xml).toMatch(/Output CGST<\/LEDGERNAME>\s*<ISDEEMEDPOSITIVE>No<\/ISDEEMEDPOSITIVE>\s*<AMOUNT>1345.50/);
    expect(xml).not.toContain('Output IGST');
    expect(xml).toContain('<GSTHSNCODE>7318</GSTHSNCODE>');
  });

  it('exports only what has happened: no draft orders, open POs or uninspected returns', async () => {
    const { generateTallyXml } = await import('../../utils/tallyExport');
    const ids = (moduleId: string, rows: RecordData[]) => {
      const xml = generateTallyXml(cfg(moduleId), rows);
      return [...xml.matchAll(/<VOUCHERNUMBER>([^<]*)</g)].map((m) => m[1]);
    };
    expect(ids('outlet_sales', [{ order_id: 'S-DRAFT', status: 'Draft' }, { order_id: 'S-SENT', status: 'Dispatched' }])).toEqual(['S-SENT']);
    expect(
      ids('purchase_orders', [{ po_id: 'P-ROAD', po_status: 'In_Transit' }, { po_id: 'P-IN', po_status: 'Received' }]),
    ).toEqual(['P-IN']);
    expect(ids('customer_returns', [{ rma_id: 'R-OPEN', status: 'Received' }, { rma_id: 'R-DONE', status: 'Inspected' }])).toEqual([
      'R-DONE',
    ]);
  });

  it('books a received PO as a purchase with input GST', async () => {
    const { generateTallyXml } = await import('../../utils/tallyExport');
    const xml = generateTallyXml(cfg('purchase_orders'), [await row('purchase_orders', 'PO-2026-0003')]);
    expect(xml).toContain('<VOUCHER VCHTYPE="Purchase" ACTION="Create">');
    expect(xml).toMatch(/Input IGST<\/LEDGERNAME>\s*<ISDEEMEDPOSITIVE>Yes<\/ISDEEMEDPOSITIVE>\s*<AMOUNT>-66177.00/);
  });
});

describe('engine-side validation', () => {
  it('enforces required fields in the engine, not just the form', async () => {
    await expect(create('outlet_sales', { fg_sku: 'FG-001', qty_pcs: 1, unit_price_inr: 1 }, owner)).rejects.toThrow(
      /"Customer \/ Buyer" is required/,
    );
  });
});

describe('one write at a time', () => {
  it.each([
    ['Web Locks', false],
    ['no Web Locks (plain http)', true],
  ])('posts a double-clicked dispatch once (%s)', async (_name, hideLocks) => {
    if (hideLocks) vi.stubGlobal('navigator', {});
    const before = await num('finished_goods', 'FG-003', 'available_pcs');
    const { savedRecord: order } = await create(
      'outlet_sales',
      { fg_sku: 'FG-003', customer_name: 'Double Click', qty_pcs: 100, unit_price_inr: 1 },
      owner,
    );
    const clicks = await Promise.allSettled([
      run('outlet_sales', order, 'dispatch_order', owner),
      run('outlet_sales', order, 'dispatch_order', owner),
    ]);
    vi.unstubAllGlobals();
    expect(clicks.map((c) => c.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await num('finished_goods', 'FG-003', 'available_pcs')).toBe(before - 100);
  });

  it('opens a branch database once when screens ask for it together', async () => {
    const [a, b] = await Promise.all([
      branchManager.openBranchDb('race_test_branch', 'things', 'id'),
      branchManager.openBranchDb('race_test_branch', 'things', 'id'),
    ]);
    expect(a).toBe(b);
  });
});

describe('payments are written only by Record Payment', () => {
  const sale = (name: string) =>
    create('outlet_sales', { fg_sku: 'FG-001', customer_name: name, qty_pcs: 10, unit_price_inr: 6.5 }, owner);

  it('starts a copy of a paid invoice with no payments', async () => {
    const paid = await row('outlet_sales', 'INV-2026-0001');
    const { savedRecord: copy } = await create(
      'outlet_sales',
      { fg_sku: 'FG-001', customer_name: 'Clone', qty_pcs: 10, unit_price_inr: 6.5, payments: paid.payments },
      owner,
    );
    expect(copy.payments).toEqual([]);
    expect([copy.amount_paid_inr, copy.payment_status]).toEqual([0, 'Unpaid']);
  });

  it('keeps a payment when an older copy of the order is saved or moved on', async () => {
    const { savedRecord: stale } = await sale('Stale Tab');
    await branchManager.recordPayment(cfg('outlet_sales'), stale, 20, owner);
    const { savedRecord: edited } = await edit('outlet_sales', { ...stale, customer_name: 'Stale Tab Ltd' }, owner);
    expect([(edited.payments as RecordData[]).length, edited.amount_paid_inr]).toEqual([1, 20]);
    const { savedRecord: sent } = await run('outlet_sales', stale, 'dispatch_order', owner);
    expect([(sent.payments as RecordData[]).length, sent.amount_paid_inr]).toEqual([1, 20]);
    expect(sent.customer_name).toBe('Stale Tab Ltd'); // the step doesn't put back the older screen's name
  });
});

describe('returns are capped by what is left on the invoice', () => {
  const rma = (qty: number, who = owner, extra: RecordData = {}) =>
    create('customer_returns', { order_id: 'INV-2026-0001', qty_returned_pcs: qty, reason: 'Wrong_Item', ...extra }, who);

  it('counts every RMA against the invoice, refuses the one that would go over, and frees it on delete', async () => {
    // INV-2026-0001 shipped 2,300 pcs; RMA-2026-0001 already has 120 of them.
    expect(await num('outlet_sales', 'INV-2026-0001', 'returned_pcs')).toBe(120);
    const { savedRecord: first } = await rma(2000);
    expect(await num('outlet_sales', 'INV-2026-0001', 'returned_pcs')).toBe(2120);
    await expect(rma(2000)).rejects.toThrow(/left on this invoice/);
    await expect(rma(181)).rejects.toThrow(/left on this invoice/);
    // The count was made at creation, so the quantity can't be typed over afterwards.
    await expect(edit('customer_returns', { ...first, qty_returned_pcs: 2100 }, owner)).rejects.toThrow(/locked/);
    await branchManager.deleteRecord(cfg('customer_returns'), String(first.rma_id), admin, modules);
    expect(await num('outlet_sales', 'INV-2026-0001', 'returned_pcs')).toBe(120);
  });

  it('takes the outlet from the invoice, so the count and credit reach it', async () => {
    const inv = await row('outlet_sales', 'INV-2026-0002'); // OUTLET-B
    const { savedRecord: back } = await create(
      'customer_returns',
      { outlet_id: 'OUTLET-A', order_id: 'INV-2026-0002', qty_returned_pcs: 1, reason: 'Wrong_Item' },
      admin,
    );
    expect(back.outlet_id).toBe('OUTLET-B');
    await run('customer_returns', back, 'inspect', admin, { qty_restock_pcs: 1 });
    const after = await row('outlet_sales', 'INV-2026-0002');
    expect(Number(after.returned_pcs)).toBe((Number(inv.returned_pcs) || 0) + 1);
    expect(Number(after.credited_inr)).toBeCloseTo(Number(inv.credited_inr) + Number(back.credit_note_inr), 2);
  });
});

describe('lot trace', () => {
  it('follows a heat number from the coil to the customer', async () => {
    const data: Record<string, RecordData[]> = {};
    for (const id of ['purchase_orders', 'daily_batch_log', 'outlet_sales', 'vendor_works']) {
      data[cfg(id).database.store] = await branchManager.readBranchSnapshot(cfg(id));
    }
    const chain = traceLot('jsl-h23117', data)!;
    expect(chain.lots.map((p) => p.po_id)).toEqual(['PO-2026-0003']);
    expect(chain.batches.map((b) => b.batch_id)).toContain('BTH-2026-0001');
    expect(chain.orders.map((o) => o.order_id)).toContain('INV-2026-0001');
    expect(traceLot('  ', data)).toBeNull();
  });
});

describe('exports and IDs', () => {
  it('keeps spreadsheet formulas out of CSV exports', () => {
    const csv = recordsToCsv(cfg('outlet_sales'), [
      { order_id: 'INV-X', customer_name: '=HYPERLINK("http://example.com","Pay here")', qty_pcs: -5 },
    ]);
    expect(csv).toContain(`"'=HYPERLINK(""http://example.com"",""Pay here"")"`);
    expect(csv).toContain(',-5,'); // numbers stay numbers
  });

  it('builds the import template from the module’s own typed fields', () => {
    const cols = Object.keys(sampleTemplateRow(cfg('outlet_sales')));
    expect(cols).toEqual(expect.arrayContaining(['fg_sku', 'customer_name', 'qty_pcs', 'unit_price_inr']));
    for (const gone of ['items', 'order_date', 'payment_terms', 'order_id', 'hsn_code', 'order_total_inr', 'payments']) {
      expect(cols).not.toContain(gone);
    }
  });

  it('stamps new numbers with the current year', async () => {
    const stamped = DEFAULT_MODULES.filter((m) => /auto_id_format: "[^"]*20\d\d/.test(m.source)).map((m) => m.id);
    expect(stamped).toEqual([]);
    const { savedRecord } = await create('outlet_sales', { fg_sku: 'FG-001', customer_name: 'Year', qty_pcs: 1, unit_price_inr: 1 }, owner);
    expect(String(savedRecord.order_id)).toMatch(new RegExp(`^INV-${new Date().getFullYear()}-\\d{4}$`));
  });
});

describe('an app update never wipes the browser', () => {
  it('keeps records when the demo moves on, and says the demo is out of date', async () => {
    const { savedRecord } = await create('outlet_sales', { fg_sku: 'FG-001', customer_name: 'Keep Me', qty_pcs: 1, unit_price_inr: 1 }, owner);
    const version = await branchManager.getSeedVersion();
    await branchManager.setSeedVersion(version - 1);
    expect(await isDemoDataOutdated()).toBe(true);
    await ensureDemoSeeded(false);
    expect(await row('outlet_sales', String(savedRecord.order_id))).toBeTruthy();
    await branchManager.setSeedVersion(version);
    expect(await isDemoDataOutdated()).toBe(false);
  });
});

describe('Tally gets only real vouchers, and each one balances', () => {
  const signed = (xml: string) =>
    xml.split('<VOUCHER ').slice(1).map((v) => {
      const amounts = [...v.matchAll(/<ALLLEDGERENTRIES\.LIST>[\s\S]*?<AMOUNT>(-?[\d.]+)<\/AMOUNT>/g)].map((m) => Number(m[1]));
      return { id: /<VOUCHERNUMBER>([^<]*)</.exec(v)?.[1], sum: amounts.reduce((a, b) => a + b, 0), lines: amounts.length };
    });

  it('books sales, purchases, credit notes and expenses; not masters or production logs', () => {
    expect(['raw_materials', 'daily_batch_log', 'machines', 'finished_goods', 'stock_counts'].map((id) => tallyVoucherType(cfg(id)))).toEqual([
      null, null, null, null, null,
    ]);
    expect(['outlet_sales', 'purchase_orders', 'customer_returns', 'expenses_ledger'].map((id) => tallyVoucherType(cfg(id)))).toEqual([
      'Sales', 'Purchase', 'Credit Note', 'Journal',
    ]);
    expect(generateTallyXml(cfg('raw_materials'), [{ sku_code: 'RM-001', stock_value_inr: 100 }])).not.toContain('<VOUCHER');
  });

  it('balances every voucher of both companies, credit notes with their GST', async () => {
    for (const id of ['outlet_sales', 'purchase_orders', 'customer_returns', 'expenses_ledger', 'cl_sales_orders', 'cl_purchase_orders', 'cl_customer_returns', 'cl_expenses']) {
      const c = cfg(id);
      const rows = await branchManager.readBranchSnapshot(c);
      // Open returns and POs don't export: inspect / receive them on paper first.
      const paper: Record<string, (r: RecordData) => RecordData> = {
        returns: (r) => ({ ...r, status: 'Inspected', qty_restock_pcs: 0 }),
        purchase_orders: (r) => ({ ...r, po_status: 'Received', received_qty_kg: r.ordered_qty_kg, accepted_qty_kg: r.ordered_qty_kg }),
      };
      const done = paper[c.database.store];
      const ready = done ? rows.map((r) => computeRecordFields(c.schema, done(r), c.sub_schemas)) : rows;
      const vouchers = signed(generateTallyXml(c, ready));
      expect(vouchers.length, id).toBeGreaterThan(0);
      for (const v of vouchers) {
        expect(v.lines, `${id} ${v.id}`).toBeGreaterThan(1);
        expect(Math.abs(v.sum), `${id} ${v.id}`).toBeLessThan(0.005);
      }
    }
  });

  it('books an expense as a journal against Expenses Payable, and a return with output GST', async () => {
    const exp = generateTallyXml(cfg('expenses_ledger'), [{ expense_id: 'EXP-T', category: 'Electricity_Bill', amount_inr: 4200 }]);
    expect(exp).toContain('<VOUCHER VCHTYPE="Journal" ACTION="Create">');
    expect(exp).toMatch(/Expenses Payable<\/LEDGERNAME>\s*<ISDEEMEDPOSITIVE>No<\/ISDEEMEDPOSITIVE>\s*<AMOUNT>4200.00/);
    expect(exp).toMatch(/Electricity Bill A\/c<\/LEDGERNAME>\s*<ISDEEMEDPOSITIVE>Yes<\/ISDEEMEDPOSITIVE>\s*<AMOUNT>-4200.00/);
    expect(exp).not.toContain('ALLINVENTORYENTRIES');

    const c = cfg('customer_returns');
    const rma = (await branchManager.readBranchSnapshot(c)).find((r) => r.rma_id === 'RMA-2026-0001')!;
    const credit = generateTallyXml(c, [{ ...rma, status: 'Inspected' }], 'Apex Precision Fasteners Pvt Ltd');
    expect(credit).toMatch(/Output CGST<\/LEDGERNAME>\s*<ISDEEMEDPOSITIVE>Yes<\/ISDEEMEDPOSITIVE>\s*<AMOUNT>-70.20/);
    expect(credit).toMatch(/Sales Returns A\/c<\/LEDGERNAME>\s*<ISDEEMEDPOSITIVE>Yes<\/ISDEEMEDPOSITIVE>\s*<AMOUNT>-780.00/);
    expect(credit).toContain('<SVCURRENTCOMPANY>Apex Precision Fasteners Pvt Ltd</SVCURRENTCOMPANY>');
  });
});

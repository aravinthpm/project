import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import { branchManager } from '../../db/branchManager';
import { DEFAULT_MODULES, ensureDemoSeeded } from '../../db/seedData';
import { DEMO_USERS } from '../../types/auth';
import { OmdConfig, OmdModuleRecord } from '../types';
import { parseOmd } from '../parser';

const user = (id: string) => DEMO_USERS.find((u) => u.id === id)!;
const outletBManager = user('usr_mgr_b'); // Priya, OUTLET-B only
const plantAdmin = user('usr_admin'); // Aarav, HQ across outlets
const mothkurLead = user('cl_mothkur'); // Lakshmi, Mothkur only
const regionalManager = user('cl_regional_mgr'); // Srinivas, both clusters

const config = (id: string): OmdConfig => {
  const parsed = parseOmd(DEFAULT_MODULES.find((m) => m.id === id)!.source);
  if (!parsed.ok) throw new Error(`Unparseable seed module ${id}`);
  return parsed.config;
};

const rows = (id: string) => branchManager.readBranchSnapshot(config(id));
const stockOf = async (sku: string) =>
  Number((await rows('cl_raw_materials')).find((r) => r.sku_code === sku)!.available_stock_kg);

let modules: OmdModuleRecord[];

beforeAll(async () => {
  modules = await ensureDemoSeeded(true);
});

describe('@tenancy strict wall: only a superior may cross outlets', () => {
  it('refuses a record an outlet manager files under another outlet', async () => {
    const sales = config('outlet_sales');
    const draft = {
      outlet_id: 'OUTLET-A',
      customer_name: 'Cross-outlet attempt',
      order_type: 'Outlet_Sale',
      fg_sku: 'FG-001',
      qty_pcs: 5,
      unit_price_inr: 10,
    };

    await expect(
      branchManager.createRecordWithAutomation(sales, { ...draft }, modules, outletBManager),
    ).rejects.toThrow(/cannot create records belonging to OUTLET-A/);

    // Her own records are stamped for her outlet, whatever the draft said.
    const { savedRecord } = await branchManager.createRecordWithAutomation(
      sales,
      { ...draft, outlet_id: '' },
      modules,
      outletBManager,
    );
    expect(savedRecord.outlet_id).toBe('OUTLET-B');
  });

  it('lets a superior file for either outlet', async () => {
    const sales = config('outlet_sales');
    const { savedRecord } = await branchManager.createRecordWithAutomation(
      sales,
      {
        outlet_id: 'OUTLET-A',
        customer_name: 'Filed by admin',
        order_type: 'Outlet_Sale',
        fg_sku: 'FG-001',
        qty_pcs: 1,
        unit_price_inr: 10,
      },
      modules,
      plantAdmin,
    );
    expect(savedRecord.outlet_id).toBe('OUTLET-A');
  });

  it('keeps another cluster out of lookup dropdowns', async () => {
    const batch = config('cl_batch_log');
    for (const field of ['materials.material_sku', 'machine_code', 'fg_sku']) {
      const link = batch.correlations.find((l) => l.local_field === field)!;
      const mine = await branchManager.queryCorrelationOptions(link, mothkurLead, batch);
      expect(mine.length).toBeGreaterThan(0);
      expect(mine.every((o) => o.raw.cluster_id === 'MOTHKUR_HANDLOOM')).toBe(true);

      const both = await branchManager.queryCorrelationOptions(link, regionalManager, batch);
      expect(both.length).toBeGreaterThan(mine.length);
    }
  });

  it("refuses to spend another cluster's stock, and leaves it untouched", async () => {
    const batch = config('cl_batch_log');
    const foreign = (await rows('cl_raw_materials')).find(
      (r) => r.cluster_id === 'PEMBARTHY_METALWARE',
    )!;
    const sku = String(foreign.sku_code);
    const before = await stockOf(sku);

    await expect(
      branchManager.createRecordWithAutomation(
        batch,
        {
          machine_code: 'LOOM-02',
          fg_sku: 'CFG-001',
          artisan_name: 'Test Weaver',
          materials: [{ material_sku: sku, qty_kg: 3 }],
        },
        modules,
        mothkurLead,
      ),
    ).rejects.toThrow(/belongs to PEMBARTHY_METALWARE/);

    expect(await stockOf(sku)).toBe(before);
  });

  it("still deducts the cluster's own stock", async () => {
    const batch = config('cl_batch_log');
    const before = await stockOf('CRM-001');
    await branchManager.createRecordWithAutomation(
      batch,
      {
        machine_code: 'LOOM-02',
        fg_sku: 'CFG-001',
        artisan_name: 'Test Weaver',
        materials: [{ material_sku: 'CRM-001', qty_kg: 4 }],
      },
      modules,
      mothkurLead,
    );
    expect(await stockOf('CRM-001')).toBe(before - 4);
  });
});

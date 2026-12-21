import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import { branchManager } from '../../db/branchManager';
import { DEFAULT_MODULES, ensureDemoSeeded } from '../../db/seedData';
import { DEMO_USERS } from '../../types/auth';
import { OmdConfig, OmdModuleRecord } from '../types';
import { parseOmd } from '../parser';

const user = (id: string) => DEMO_USERS.find((u) => u.id === id)!;
const outletBManager = user('usr_mgr_b');
const supervisorA = user('usr_sup_a');
const pembarthyLead = user('cl_pembarthy');
const mothkurLead = user('cl_mothkur');
const regionalManager = user('cl_regional_mgr');

const config = (id: string): OmdConfig => {
  const parsed = parseOmd(DEFAULT_MODULES.find((m) => m.id === id)!.source);
  if (!parsed.ok) throw new Error(`Unparseable seed module ${id}`);
  return parsed.config;
};

let modules: OmdModuleRecord[];

beforeAll(async () => {
  modules = await ensureDemoSeeded(true);
});

describe('@access is enforced by the data layer, not only by hidden buttons', () => {
  it('refuses a batch from a role outside can_create', async () => {
    const draft = {
      machine_code: 'CH-01',
      materials: [{ material_sku: 'RM-001', qty_kg: 10 }],
      fg_sku: 'FG-001',
      status: 'Running',
    };
    await expect(
      branchManager.createRecordWithAutomation(config('daily_batch_log'), draft, modules, outletBManager),
    ).rejects.toThrow(/cannot create/);
  });

  it('refuses Mark Paid from a role outside can_edit', async () => {
    const po = (await branchManager.readBranchSnapshot(config('purchase_orders')))[0];
    await expect(
      branchManager.markRecordPaid(config('purchase_orders'), po, supervisorA),
    ).rejects.toThrow(/cannot edit/);
  });

  it('still lets an allowed role create', async () => {
    const { savedRecord } = await branchManager.createRecordWithAutomation(
      config('daily_batch_log'),
      {
        machine_code: 'TR-04',
        materials: [{ material_sku: 'RM-002', qty_kg: 5 }],
        fg_sku: 'FG-002',
        status: 'Running',
      },
      modules,
      supervisorA,
    );
    expect(savedRecord.outlet_id).toBe('OUTLET-A');
  });
});

describe('comments respect the cluster wall', () => {
  it('hides another cluster’s notes but shows them to the regional manager', async () => {
    const pembarthy = await branchManager.getComments('nimsme_clusters', pembarthyLead);
    expect(pembarthy.some((c) => c.tenantId === 'MOTHKUR_HANDLOOM')).toBe(false);

    const mothkur = await branchManager.getComments('nimsme_clusters', mothkurLead);
    expect(mothkur.some((c) => c.tenantId === 'MOTHKUR_HANDLOOM')).toBe(true);

    const regional = await branchManager.getComments('nimsme_clusters', regionalManager);
    expect(regional.length).toBeGreaterThanOrEqual(mothkur.length);
  });

  it('hides Plant A vendor notes from the Outlet B manager', async () => {
    const notes = await branchManager.getComments('apex_precision', outletBManager);
    expect(notes.some((c) => c.tenantId === 'OUTLET-A')).toBe(false);
  });
});

describe('seed text is clean UTF-8', () => {
  it('has no double-encoded characters', () => {
    for (const m of DEFAULT_MODULES) expect(m.source).not.toMatch(/â|Ã/);
  });
});

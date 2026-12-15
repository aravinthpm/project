import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import { branchManager } from '../../db/branchManager';
import { DEFAULT_MODULES, ensureDemoSeeded } from '../../db/seedData';
import { DEMO_USERS } from '../../types/auth';
import { computeVendorWorkAnalytics } from '../../utils/vendorAnalytics';
import { parseOmd } from '../parser';
import { OmdConfig } from '../types';

const admin = DEMO_USERS.find((u) => u.id === 'usr_admin')!;

const configOf = (id: string): OmdConfig => {
  const parsed = parseOmd(DEFAULT_MODULES.find((m) => m.id === id)!.source);
  if (!parsed.ok) throw new Error(`Failed parsing ${id}`);
  return parsed.config;
};

beforeAll(async () => {
  await ensureDemoSeeded(true);
});

describe('3rd-Party Vendors, Multi-Hop Works, Analytics & Admin Workspace Deletion', () => {
  it('stores 3rd-party vendor directory and vendor works in separate isolated branches', async () => {
    const vCfg = configOf('vendors');
    const wCfg = configOf('vendor_works');
    expect(vCfg.database.branch).toBe('vendor_directory_branch');
    expect(wCfg.database.branch).toBe('vendor_works_branch');

    const vendors = await branchManager.readBranchSnapshot(vCfg, admin);
    const works = await branchManager.readBranchSnapshot(wCfg, admin);
    expect(vendors.length).toBeGreaterThanOrEqual(3);
    expect(works.length).toBeGreaterThanOrEqual(4);

    const { vendorStats, hopsByBatch, overdueHops } = computeVendorWorkAnalytics(
      vendors,
      works,
    );
    const sahyadri = vendorStats.find((s) => s.vendorCode === 'VND-003');
    expect(sahyadri?.delayedWorks).toBeGreaterThanOrEqual(1);
    expect(sahyadri?.onTimePct).toBeLessThan(100);
    expect(overdueHops.some((h) => h.vendorCode === 'VND-003')).toBe(true);

    const bth1 = hopsByBatch.find((g) => g.batchRef === 'BTH-2026-0001');
    expect(bth1?.hops.map((h) => h.hopSeq)).toEqual([1, 2]);
  });

  it('logs Call / WhatsApp check-ins via advanceVendorWorkStage and posts to Comment Center', async () => {
    const wCfg = configOf('vendor_works');
    const works = await branchManager.readBranchSnapshot(wCfg, admin);
    const target = works.find((w) => w.work_id === 'VW-2026-0004')!;

    await branchManager.advanceVendorWorkStage(
      wCfg,
      target,
      'In_Process',
      'WhatsApp',
      'Suresh shared zinc bath temperature update on WhatsApp.',
      admin,
    );

    const comments = await branchManager.getComments('apex_precision');
    expect(
      comments.some(
        (c) =>
          c.recordId === 'VW-2026-0004' &&
          c.channel === 'WhatsApp' &&
          c.message.includes('zinc bath temperature'),
      ),
    ).toBe(true);
  });

  it('deletes a workspace permanently without ensureDemoSeeded(false) restoring it', async () => {
    const modsBefore = await branchManager.getAllModules('apex_precision');
    const vendorsMod = modsBefore.find((m) => m.id === 'vendors')!;
    expect(vendorsMod).toBeDefined();

    await branchManager.deleteWorkspace(vendorsMod, false);
    const modsAfter = await ensureDemoSeeded(false);
    expect(modsAfter.some((m) => m.id === 'vendors')).toBe(false);

    // Restore clean seeded state
    await ensureDemoSeeded(true);
    const restored = await branchManager.getAllModules('apex_precision');
    expect(restored.some((m) => m.id === 'vendors')).toBe(true);
  });
});

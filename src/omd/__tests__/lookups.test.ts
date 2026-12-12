import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import { branchManager } from '../../db/branchManager';
import { DEFAULT_MODULES, ensureDemoSeeded } from '../../db/seedData';
import { DEMO_USERS } from '../../types/auth';
import { OmdConfig } from '../types';
import { parseOmd } from '../parser';

const config = (id: string): OmdConfig => {
  const parsed = parseOmd(DEFAULT_MODULES.find((m) => m.id === id)!.source);
  if (!parsed.ok) throw new Error(`Unparseable seed module ${id}`);
  return parsed.config;
};

const admin = DEMO_USERS.find((u) => u.id === 'cl_regional_mgr')!;

beforeAll(async () => {
  await ensureDemoSeeded(true);
});

describe('@correlations lookups', () => {
  it('reads a store keyed by something other than the link field, without losing rows', async () => {
    const batch = config('cl_batch_log');
    const machines = config('cl_machines');
    const link = batch.correlations.find((l) => l.local_field === 'machine_code')!;

    // The link points at a secondary key, not the store's primary key.
    expect(link.key_field).not.toBe(machines.database.primary_key);

    const before = await branchManager.readBranchSnapshot(machines);
    expect(before.length).toBeGreaterThan(0);

    // Opening a module closes every other branch, as the UI does on navigation.
    await branchManager.mountScreenBranch(batch, admin);
    const options = await branchManager.queryCorrelationOptions(link, admin, batch);

    expect(options.length).toBeGreaterThan(0);
    expect(options.every((o) => o.key)).toBe(true);
    const after = await branchManager.readBranchSnapshot(machines);
    expect(after.length).toBe(before.length);
  });
});

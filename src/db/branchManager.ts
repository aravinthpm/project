import Dexie, { Table } from 'dexie';
import {
  computeRecordFields,
  evaluateExpression,
  evaluateFilter,
  evaluateSlaStatus,
  RecordData,
} from '../omd/evaluator';
import { parseOmd } from '../omd/parser';
import { serializeOmd } from '../omd/serializer';
import {
  AssetHistoryEvent,
  AutomationRule,
  AutomationTrigger,
  CompanyBranding,
  CorrelationLink,
  DashboardLayoutConfig,
  FieldSchema,
  GovernanceRequest,
  OmdConfig,
  OmdModuleRecord,
  OperationalComment,
  StaticChangeRecord,
  TenantGuard,
  WorkflowTransition,
} from '../omd/types';
import { COMPANIES, CompanyId, DemoUser } from '../types/auth';

/**
 * Batch records keep their raw materials in the "materials" line table.
 * Older drafts (notebook lines, imports, seed rows) carry one material_sku +
 * qty_issued_kg pair, which is turned into a single line here.
 */
export function normalizeMaterialLines(
  config: OmdConfig,
  record: RecordData,
): RecordData {
  if (!config.sub_schemas.some((s) => s.name === 'materials')) return record;
  let rows = (Array.isArray(record.materials) ? record.materials : []) as RecordData[];
  rows = rows.filter((r) => r.material_sku || Number(r.qty_kg) > 0);
  if (rows.length === 0 && record.material_sku) {
    rows = [
      {
        material_sku: record.material_sku,
        qty_kg: record.qty_issued_kg,
        rate_inr: record.unit_cost_inr,
      },
    ];
  }
  if (rows.length === 0) return record;
  return {
    ...record,
    materials: rows,
    material_sku: rows.map((r) => String(r.material_sku ?? '')).join(' + '),
  };
}

export function describeMaterials(record: RecordData): string {
  const rows = record.materials;
  if (Array.isArray(rows) && rows.length > 0) {
    return (rows as RecordData[])
      .map((r) => `${String(r.material_sku)} ${String(r.qty_kg)}kg`)
      .join(' + ');
  }
  return `${String(record.material_sku ?? '')} ${String(record.qty_issued_kg ?? '')}kg`;
}

function invertTrigger(t: AutomationTrigger): AutomationTrigger {
  return { ...t, action: t.action === 'increment' ? 'decrement' : 'increment' };
}

export interface TelemetryEvent {
  id: string;
  timestamp: string;
  type:
    | 'MOUNT_BRANCH'
    | 'CORRELATION_QUERY'
    | 'AUTOMATION_RULE'
    | 'AUTOMATION_TRIGGER'
    | 'WRITE_RECORD'
    | 'CONSTRAINT_BLOCK'
    | 'TENANCY_BLOCK'
    | 'WORKFLOW_TRANSITION'
    | 'GOVERNANCE_REQUEST'
    | 'STATIC_HISTORY'
    | 'ASSET_LOG'
    | 'COMMENT_LOG'
    | 'WORKSPACE_ADMIN'
    | 'SCHEMA_MIGRATION'
    | 'BULK_IMPORT'
    | 'RESET_DEMO';
  branch: string;
  store?: string;
  detail: string;
}

export interface CorrelationOption {
  key: string;
  display: string;
  subtext?: string;
  raw: RecordData;
}

export interface SaveExecutionResult {
  savedRecord: RecordData;
  appliedRules: string[];
  executedTriggers: string[];
  staticChangesLogged?: number;
}

interface BranchRegistryEntry {
  branch: string;
  stores: Record<string, string>;
}

interface SchemaMigrationEntry {
  moduleId: string;
  version: number;
}

const CATALOG_DB_NAME = 'omd_system_catalog_v4';
const BRANCH_DB_PREFIX = 'omd_branch_';

class SystemCatalogDb extends Dexie {
  modules!: Table<OmdModuleRecord, string>;
  branchSchemas!: Table<BranchRegistryEntry, string>;
  governanceRequests!: Table<GovernanceRequest, string>;
  migrations!: Table<SchemaMigrationEntry, string>;
  dashboardLayouts!: Table<DashboardLayoutConfig, string>;
  staticHistory!: Table<StaticChangeRecord, string>;
  assetLogs!: Table<AssetHistoryEvent, string>;
  companyBranding!: Table<CompanyBranding, string>;
  operationalComments!: Table<OperationalComment, string>;

  constructor() {
    super(CATALOG_DB_NAME);
    this.version(1).stores({
      modules: 'id, companyId, filename, updatedAt',
      branchSchemas: 'branch',
      governanceRequests: 'id, companyId, status, moduleId, requestedAt',
      migrations: 'moduleId',
      dashboardLayouts: 'companyId',
      staticHistory: 'id, companyId, moduleId, recordId, changedAt',
      assetLogs: 'id, companyId, assetKey, occurredAt',
    });
    this.version(2).stores({
      modules: 'id, companyId, filename, updatedAt',
      branchSchemas: 'branch',
      governanceRequests: 'id, companyId, status, moduleId, requestedAt',
      migrations: 'moduleId',
      dashboardLayouts: 'companyId',
      staticHistory: 'id, companyId, moduleId, recordId, changedAt',
      assetLogs: 'id, companyId, assetKey, occurredAt',
      companyBranding: 'companyId',
      operationalComments: 'id, companyId, recordId, batchId, createdAt',
    });
  }
}

export class ConstraintError extends Error {
  constructor(
    public readonly ruleName: string,
    message: string,
  ) {
    super(message);
    this.name = 'ConstraintError';
  }
}

export class BranchDatabaseManager {
  private catalogDb = new SystemCatalogDb();
  private branchInstances = new Map<string, Dexie>();
  private telemetry: TelemetryEvent[] = [];
  private telemetrySeq = 0;
  private telemetryListeners = new Set<() => void>();
  private activeBranch: string | null = null;

  subscribeTelemetry(listener: () => void): () => void {
    this.telemetryListeners.add(listener);
    return () => {
      this.telemetryListeners.delete(listener);
    };
  }

  getTelemetry(): TelemetryEvent[] {
    return this.telemetry;
  }

  /** The activity feed names records and values, so it doesn't outlive the user who caused it. */
  clearTelemetry(): void {
    this.telemetry = [];
    this.telemetryListeners.forEach((fn) => fn());
  }

  getActiveBranch(): string | null {
    return this.activeBranch;
  }

  getOpenBranches(): string[] {
    return Array.from(this.branchInstances.keys());
  }

  private emitTelemetry(event: Omit<TelemetryEvent, 'id' | 'timestamp'>): void {
    this.telemetrySeq += 1;
    const entry: TelemetryEvent = {
      ...event,
      id: `${Date.now()}-${this.telemetrySeq}`,
      timestamp: new Date().toLocaleTimeString(),
    };
    this.telemetry = [entry, ...this.telemetry].slice(0, 80);
    for (const listener of this.telemetryListeners) {
      listener();
    }
  }

  async getAllModules(companyId?: CompanyId): Promise<OmdModuleRecord[]> {
    const all = await this.catalogDb.modules.orderBy('id').toArray();
    if (!companyId) return all;
    return all.filter((m) => (m.companyId ?? 'apex_precision') === companyId);
  }

  async saveModule(mod: OmdModuleRecord, config: OmdConfig): Promise<void> {
    await this.catalogDb.modules.put(mod);
    await this.registerBranchStore(
      config.database.branch,
      config.database.store,
      config.database.primary_key,
      config.database.secondary_keys,
    );
    await this.migrateIfNeeded(mod.id, config);
  }

  async deleteModule(id: string): Promise<void> {
    await this.catalogDb.modules.delete(id);
  }

  async getSeedVersion(): Promise<number> {
    const entry = await this.catalogDb.migrations.get('__seed_version__');
    return entry?.version ?? 0;
  }

  async setSeedVersion(version: number): Promise<void> {
    await this.catalogDb.migrations.put({ moduleId: '__seed_version__', version });
  }

  async deleteWorkspace(
    mod: OmdModuleRecord,
    wipeBranchData: boolean,
  ): Promise<void> {
    const parsed = parseOmd(mod.source);
    await this.catalogDb.modules.delete(mod.id);
    await this.catalogDb.migrations.delete(mod.id);

    const companyId = (mod.companyId ?? 'apex_precision') as CompanyId;
    const layout = await this.getDashboardLayout(companyId);
    const nextBreakdowns = { ...(layout.workflowBreakdowns ?? {}) };
    delete nextBreakdowns[mod.id];
    await this.saveDashboardLayout({
      ...layout,
      pinnedModuleIds: layout.pinnedModuleIds.filter((id) => id !== mod.id),
      customWidgets: layout.customWidgets.filter((w) => w.moduleId !== mod.id),
      workflowBreakdowns: nextBreakdowns,
    });

    if (wipeBranchData && parsed.ok) {
      const branch = parsed.config.database.branch;
      const remaining = await this.getAllModules();
      const shared = remaining.some((m) => {
        const p = parseOmd(m.source);
        return p.ok && p.config.database.branch === branch;
      });
      if (!shared) {
        const inst = this.branchInstances.get(branch);
        if (inst) {
          inst.close();
          this.branchInstances.delete(branch);
        }
        await Dexie.delete(`${BRANCH_DB_PREFIX}${branch}`);
        await this.catalogDb.branchSchemas.delete(branch);
      }
    }

    this.emitTelemetry({
      type: 'WORKSPACE_ADMIN',
      branch: parsed.ok ? parsed.config.database.branch : 'system',
      detail: `Deleted workspace "${mod.title}"${wipeBranchData ? ' + isolated branch DB' : ''}`,
    });
  }

  async getCompanyBranding(companyId: CompanyId): Promise<CompanyBranding> {
    const existing = await this.catalogDb.companyBranding.get(companyId);
    if (existing) return existing;
    const def = COMPANIES.find((c) => c.id === companyId);
    return {
      companyId,
      name: def?.name ?? 'Operations OS',
      tagline: def?.tagline ?? '',
      badge: def?.badge ?? 'OS',
      iconName: companyId === 'apex_precision' ? 'Factory' : 'Layers',
    };
  }

  async saveCompanyBranding(branding: CompanyBranding): Promise<void> {
    await this.catalogDb.companyBranding.put(branding);
    this.emitTelemetry({
      type: 'WORKSPACE_ADMIN',
      branch: 'catalog',
      detail: `Updated branding for ${branding.name} (${branding.badge})`,
    });
  }

  async getComments(companyId: CompanyId, user?: DemoUser): Promise<OperationalComment[]> {
    const all = await this.catalogDb.operationalComments
      .where('companyId')
      .equals(companyId)
      .reverse()
      .sortBy('createdAt');
    // Same wall as asset logs: walled users see their own tenant's notes plus untagged ones.
    if (user && user.role !== 'admin' && user.role !== 'owner' && user.outletId !== 'HQ') {
      return all.filter((c) => !c.tenantId || c.tenantId === user.outletId);
    }
    return all;
  }

  async addComment(
    input: Omit<OperationalComment, 'id' | 'createdAt'> & { createdAt?: string },
  ): Promise<OperationalComment> {
    const entry: OperationalComment = {
      ...input,
      id: `CMT-${Date.now().toString(36)}-${++this.telemetrySeq}`,
      createdAt: input.createdAt ?? new Date().toISOString(),
    };
    await this.catalogDb.operationalComments.put(entry);
    this.emitTelemetry({
      type: 'COMMENT_LOG',
      branch: 'catalog',
      detail: `[${entry.channel}] ${entry.recordId}: ${entry.message.slice(0, 70)}`,
    });
    return entry;
  }

  async seedComments(comments: OperationalComment[]): Promise<void> {
    await this.catalogDb.operationalComments.bulkPut(comments);
  }

  async advanceVendorWorkStage(
    config: OmdConfig,
    workRecord: RecordData,
    nextStatus: string,
    channel: 'Call' | 'WhatsApp' | 'Floor_Note' | 'Manager_Reply',
    note: string,
    user: DemoUser,
    returnedQtyPcs?: number,
    nextDueAt?: string,
  ): Promise<RecordData> {
    const nowIso = new Date().toISOString();
    const updated: RecordData = {
      ...workRecord,
      status: nextStatus,
      last_channel: channel === 'Floor_Note' || channel === 'Manager_Reply' ? 'In_Person' : channel,
      last_update_note: note.trim() || String(workRecord.last_update_note ?? ''),
      last_checkin_at: nowIso,
      updated_at: nowIso,
    };

    if (nextStatus === 'Dispatched' && !updated.dispatched_at) {
      updated.dispatched_at = nowIso;
    }
    if (nextStatus === 'Vendor_Received' && !updated.received_by_vendor_at) {
      updated.received_by_vendor_at = nowIso;
    }
    if (returnedQtyPcs !== undefined && Number.isFinite(returnedQtyPcs)) {
      updated.qty_returned_pcs = returnedQtyPcs;
    }
    if (nextDueAt) {
      updated.due_at = nextDueAt;
    }
    if (nextStatus === 'Returned' || nextStatus === 'Completed_By_Vendor') {
      updated.completed_at = nowIso;
      const startMs = updated.dispatched_at ? Date.parse(String(updated.dispatched_at)) : NaN;
      if (Number.isFinite(startMs)) {
        updated.actual_hours =
          Math.round(((Date.now() - startMs) / 3600_000) * 10) / 10;
      }
    }

    const res = await this.updateRecordWithAutomation(config, updated, user);
    const tenant = this.recordTenant(config, res.savedRecord);
    await this.addComment({
      companyId: user.companyId,
      tenantId: tenant?.value,
      recordId: String(updated[config.database.primary_key] ?? ''),
      batchId: updated.batch_ref ? String(updated.batch_ref) : undefined,
      vendorCode: updated.vendor_code ? String(updated.vendor_code) : undefined,
      moduleId: 'vendor_works',
      channel,
      author: user.name,
      authorRole: user.role,
      phaseLabel: `${String(updated.from_place ?? '')} → ${String(updated.to_place ?? '')} (${nextStatus})`,
      message: note.trim() || `Moved status to ${nextStatus}`,
      severity: nextStatus === 'Delayed_Issue' ? 'warning' : nextStatus === 'Returned' ? 'resolved' : 'info',
    });
    return res.savedRecord;
  }

  async getDashboardLayout(companyId: CompanyId): Promise<DashboardLayoutConfig> {
    const existing = await this.catalogDb.dashboardLayouts.get(companyId);
    if (existing) return existing;
    return {
      companyId,
      hiddenBuiltInCards: [],
      cardOrder: ['kpi_fleet', 'kpi_inventory', 'kpi_sales', 'kpi_sla'],
      customWidgets: [],
      pinnedModuleIds: [],
    };
  }

  async saveDashboardLayout(layout: DashboardLayoutConfig): Promise<void> {
    await this.catalogDb.dashboardLayouts.put(layout);
  }

  async getStaticHistory(
    companyId: CompanyId,
    user?: DemoUser,
  ): Promise<StaticChangeRecord[]> {
    const all = await this.catalogDb.staticHistory
      .where('companyId')
      .equals(companyId)
      .reverse()
      .sortBy('changedAt');
    if (!user || user.role === 'admin' || user.role === 'owner' || user.outletId === 'HQ') {
      return all;
    }
    return all.filter((r) => !r.tenantId || r.tenantId === user.outletId);
  }

  async getAssetLogs(
    companyId: CompanyId,
    user?: DemoUser,
    assetKey?: string,
  ): Promise<AssetHistoryEvent[]> {
    const all = await this.catalogDb.assetLogs
      .where('companyId')
      .equals(companyId)
      .reverse()
      .sortBy('occurredAt');
    let filtered = all;
    if (user && user.role !== 'admin' && user.role !== 'owner' && user.outletId !== 'HQ') {
      filtered = filtered.filter((l) => !l.tenantId || l.tenantId === user.outletId);
    }
    if (assetKey) {
      filtered = filtered.filter((l) => l.assetKey === assetKey);
    }
    return filtered;
  }

  async seedStaticHistory(records: StaticChangeRecord[]): Promise<void> {
    await this.catalogDb.staticHistory.bulkPut(records);
  }

  async seedAssetLogs(logs: AssetHistoryEvent[]): Promise<void> {
    await this.catalogDb.assetLogs.bulkPut(logs);
  }

  private async logAssetEvent(ev: Omit<AssetHistoryEvent, 'id'>): Promise<void> {
    const entry: AssetHistoryEvent = {
      ...ev,
      id: `AST-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    };
    await this.catalogDb.assetLogs.put(entry);
    this.emitTelemetry({
      type: 'ASSET_LOG',
      branch: 'maintenance',
      detail: `${ev.assetKey} (${ev.eventType}): ${ev.detail}`,
    });
  }

  private buildStoreIndexSpec(primaryKey: string, secondaryKeys?: string[]): string {
    if (!secondaryKeys || secondaryKeys.length === 0) return primaryKey;
    const uniqueSk = secondaryKeys.filter((k) => k && k !== primaryKey);
    return uniqueSk.length > 0 ? `${primaryKey}, ${uniqueSk.join(', ')}` : primaryKey;
  }

  async registerBranchStore(
    branch: string,
    store: string,
    primaryKey: string,
    secondaryKeys?: string[],
  ): Promise<void> {
    const existing = await this.catalogDb.branchSchemas.get(branch);
    const indexSpec = this.buildStoreIndexSpec(primaryKey, secondaryKeys);
    const nextStores = { ...(existing?.stores ?? {}), [store]: indexSpec };
    await this.catalogDb.branchSchemas.put({ branch, stores: nextStores });
  }

  private async migrateIfNeeded(moduleId: string, config: OmdConfig): Promise<void> {
    const targetVersion = config.meta?.schema_version ?? 1;
    const prev = await this.catalogDb.migrations.get(moduleId);
    if (prev && prev.version >= targetVersion) {
      return;
    }

    if (prev && prev.version < targetVersion) {
      const db = await this.openBranchDb(
        config.database.branch,
        config.database.store,
        config.database.primary_key,
        config.database.secondary_keys,
      );
      const table = db.table(config.database.store);
      const rows = (await table.toArray()) as RecordData[];
      if (rows.length > 0) {
        const migrated = rows.map((row) => {
          const nextRow = { ...row };
          for (const field of config.schema) {
            if (nextRow[field.name] === undefined && field.default !== undefined) {
              nextRow[field.name] = field.default;
            }
          }
          return computeRecordFields(config.schema, nextRow, config.sub_schemas);
        });
        await table.bulkPut(migrated);
        this.emitTelemetry({
          type: 'SCHEMA_MIGRATION',
          branch: config.database.branch,
          store: config.database.store,
          detail: `Safely migrated ${migrated.length} records to schema_version ${targetVersion}`,
        });
      }
    }

    await this.catalogDb.migrations.put({ moduleId, version: targetVersion });
  }

  async addDynamicFieldToModule(
    mod: OmdModuleRecord,
    newField: FieldSchema,
  ): Promise<{ updatedMod: OmdModuleRecord; updatedConfig: OmdConfig }> {
    const parsed = parseOmd(mod.source);
    if (!parsed.ok) {
      throw new Error('Cannot add field: .omd source has syntax errors.');
    }
    const cfg = parsed.config;
    if (cfg.schema.some((f) => f.name === newField.name)) {
      throw new Error(`Field "${newField.name}" already exists.`);
    }
    const updatedConfig: OmdConfig = {
      ...cfg,
      meta: {
        ...(cfg.meta ?? { schema_version: 1 }),
        schema_version: (cfg.meta?.schema_version ?? 1) + 1,
      },
      schema: [...cfg.schema, newField],
    };
    const updatedSource = serializeOmd(updatedConfig);
    const updatedMod: OmdModuleRecord = {
      ...mod,
      source: updatedSource,
      updatedAt: new Date().toISOString(),
    };
    await this.saveModule(updatedMod, updatedConfig);
    return { updatedMod, updatedConfig };
  }

  /**
   * Open a branch to read a store another module owns.
   *
   * The store must be opened under the primary key it was created with: a
   * correlation's key_field is often a secondary key (machines are keyed by
   * machine_uid but looked up by machine_code), and opening it under that name
   * makes IndexedDB drop and recreate the store, taking every row with it.
   */
  private async openBranchStoreForLookup(
    branch: string,
    store: string,
    fallbackKey: string,
  ): Promise<Dexie> {
    const registry = await this.catalogDb.branchSchemas.get(branch);
    const spec = registry?.stores?.[store];
    if (!spec) {
      return this.openBranchDb(branch, store, fallbackKey);
    }
    const [primaryKey, ...secondaryKeys] = spec
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    return this.openBranchDb(branch, store, primaryKey, secondaryKeys);
  }

  async openBranchDb(
    branch: string,
    store: string,
    primaryKey: string,
    secondaryKeys?: string[],
  ): Promise<Dexie> {
    await this.registerBranchStore(branch, store, primaryKey, secondaryKeys);
    const registry = await this.catalogDb.branchSchemas.get(branch);
    const indexSpec = this.buildStoreIndexSpec(primaryKey, secondaryKeys);
    const desiredStores = { ...(registry?.stores ?? {}), [store]: indexSpec };

    const existing = this.branchInstances.get(branch);
    if (existing && existing.isOpen()) {
      const hasAllStores = Object.keys(desiredStores).every((s) =>
        existing.tables.some((t) => t.name === s),
      );
      if (hasAllStores) {
        return existing;
      }
      existing.close();
      this.branchInstances.delete(branch);
    }

    const dbName = `${BRANCH_DB_PREFIX}${branch}`;
    const probe = new Dexie(dbName);
    let currentVersion = 0;
    let existingStoreDefs: Record<string, string> = {};

    try {
      await probe.open();
      currentVersion = probe.verno;
      for (const table of probe.tables) {
        const idxNames = table.schema.indexes.map((i) => i.name);
        existingStoreDefs[table.name] =
          idxNames.length > 0
            ? `${table.schema.primKey.name}, ${idxNames.join(', ')}`
            : table.schema.primKey.name;
      }
      probe.close();
    } catch {
      probe.close();
    }

    const hasPkChange = Object.entries(desiredStores).some(([s, spec]) => {
      if (!existingStoreDefs[s]) return false;
      const existingPk = existingStoreDefs[s].split(',')[0].trim();
      const desiredPk = spec.split(',')[0].trim();
      return existingPk !== desiredPk;
    });

    if (hasPkChange) {
      await Dexie.delete(dbName);
      currentVersion = 0;
      existingStoreDefs = {};
    }

    const mergedStores: Record<string, string> = {
      ...existingStoreDefs,
      ...desiredStores,
    };

    const needsUpgrade =
      currentVersion === 0 ||
      Object.entries(desiredStores).some(([s]) => !existingStoreDefs[s]);

    const db = new Dexie(dbName);
    const targetVersion = needsUpgrade
      ? Math.max(1, currentVersion + 1)
      : Math.max(1, currentVersion);
    db.version(targetVersion).stores(mergedStores);
    await db.open();
    this.branchInstances.set(branch, db);
    return db;
  }

  /**
   * The tenant a user is confined to, or null when they may act across tenants
   * (a superior: a role listed in @tenancy parent_rollup_roles).
   */
  private tenantGuard(config: OmdConfig, user?: DemoUser): TenantGuard | null {
    if (!config.tenancy || !user) return null;
    if (this.isTenantBypassAllowed(config, user)) return null;
    return { field: config.tenancy.tenant_field, value: user.outletId };
  }

  /** The tenant a saved record belongs to, used to keep its side effects at home. */
  private recordTenant(config: OmdConfig, record: RecordData): TenantGuard | null {
    const field = config.tenancy?.tenant_field;
    const value = field ? String(record[field] ?? '') : '';
    return field && value ? { field, value } : null;
  }

  /** A row with no tenant stamp is shared; one stamped for another tenant is off limits. */
  private isRowWithinTenant(guard: TenantGuard | null, row: RecordData): boolean {
    if (!guard) return true;
    const owner = String(row[guard.field] ?? '');
    return !owner || owner === guard.value;
  }

  /** @access is enforced here too, so a screen that forgets to hide a button cannot bypass it. */
  private assertRoleAllowed(
    config: OmdConfig,
    user: DemoUser | undefined,
    action: 'can_create' | 'can_edit' | 'can_delete',
  ): void {
    if (!user || config.access[action].includes(user.role)) return;
    const verb = action.slice(4);
    throw new ConstraintError(
      `access_${verb}`,
      `Role "${user.role}" cannot ${verb} records in ${config.meta?.title ?? config.database.store}.`,
    );
  }

  private isTenantBypassAllowed(config: OmdConfig, user?: DemoUser): boolean {
    if (!config.tenancy || config.tenancy.mode !== 'strict_wall') return true;
    if (!user) return true;
    return config.tenancy.parent_rollup_roles.includes(user.role);
  }

  private assertTenantWriteAllowed(
    config: OmdConfig,
    targetRecord: RecordData,
    user?: DemoUser,
    actionLabel = 'modify',
  ): void {
    if (this.isTenantBypassAllowed(config, user)) return;
    if (!config.tenancy || !user) return;
    const tf = config.tenancy.tenant_field;
    const recTenant = String(targetRecord[tf] ?? '');
    if (recTenant && recTenant !== user.outletId) {
      this.emitTelemetry({
        type: 'TENANCY_BLOCK',
        branch: config.database.branch,
        store: config.database.store,
        detail: `Blocked ${user.role} (${user.outletId}) from attempting to ${actionLabel} ${recTenant} data`,
      });
      throw new ConstraintError(
        'tenancy_strict_wall',
        `Tenant isolation block: your account (${user.outletId}) cannot ${actionLabel} records belonging to ${recTenant}.`,
      );
    }
  }

  private applyScopeFilters(
    config: OmdConfig,
    rows: RecordData[],
    user?: DemoUser,
  ): RecordData[] {
    let result = rows;

    if (!this.isTenantBypassAllowed(config, user) && config.tenancy && user) {
      const tf = config.tenancy.tenant_field;
      result = result.filter((r) => String(r[tf] ?? '') === user.outletId);
    }

    if (config.access.row_scope && user) {
      result = result.filter((r) =>
        evaluateFilter(config.access.row_scope, r, r, user),
      );
    }

    return result;
  }

  async mountScreenBranch(
    config: OmdConfig,
    user?: DemoUser,
  ): Promise<RecordData[]> {
    const { branch, store, primary_key, secondary_keys } = config.database;

    for (const [openBranch, instance] of this.branchInstances.entries()) {
      if (openBranch !== branch) {
        instance.close();
        this.branchInstances.delete(openBranch);
      }
    }

    const db = await this.openBranchDb(branch, store, primary_key, secondary_keys);
    this.activeBranch = branch;
    const allRows = (await db.table(store).toArray()) as RecordData[];
    const scopedRows = this.applyScopeFilters(config, allRows, user);

    this.emitTelemetry({
      type: 'MOUNT_BRANCH',
      branch,
      store,
      detail: `Mounted "${BRANCH_DB_PREFIX}${branch}" (${scopedRows.length}/${allRows.length} visible rows in "${store}")`,
    });

    return scopedRows;
  }

  async readBranchSnapshot(
    config: OmdConfig,
    user?: DemoUser,
  ): Promise<RecordData[]> {
    const { branch, store, primary_key, secondary_keys } = config.database;
    const db = await this.openBranchDb(branch, store, primary_key, secondary_keys);
    const allRows = (await db.table(store).toArray()) as RecordData[];
    return this.applyScopeFilters(config, allRows, user);
  }

  async queryCorrelationOptions(
    link: CorrelationLink,
    user?: DemoUser,
    sourceConfig?: OmdConfig,
  ): Promise<CorrelationOption[]> {
    const db = await this.openBranchStoreForLookup(
      link.target_branch,
      link.target_store,
      link.key_field,
    );
    const rows = (await db.table(link.target_store).toArray()) as RecordData[];
    const guard = sourceConfig ? this.tenantGuard(sourceConfig, user) : null;
    const filtered = rows.filter(
      (row) =>
        this.isRowWithinTenant(guard, row) &&
        evaluateFilter(link.filter, row, row, user),
    );

    this.emitTelemetry({
      type: 'CORRELATION_QUERY',
      branch: link.target_branch,
      store: link.target_store,
      detail: `On-demand lookup for "${link.local_field}" → ${filtered.length}/${rows.length} available options`,
    });

    return filtered.map((row) => ({
      key: String(row[link.key_field] ?? ''),
      display: String(row[link.display_field] ?? row[link.key_field] ?? ''),
      subtext:
        link.subtext_field && row[link.subtext_field] !== undefined
          ? String(row[link.subtext_field])
          : undefined,
      raw: row,
    }));
  }

  private async findLinkedRow(
    link: CorrelationLink,
    key: string,
  ): Promise<RecordData | undefined> {
    const db = await this.openBranchStoreForLookup(
      link.target_branch,
      link.target_store,
      link.key_field,
    );
    const table = db.table(link.target_store);
    const direct = (await table.get(key)) as RecordData | undefined;
    if (direct) return direct;
    const all = (await table.toArray()) as RecordData[];
    return all.find((r) => String(r[link.key_field] ?? '') === key);
  }

  private async resolveLookupsForRecord(
    config: OmdConfig,
    record: RecordData,
  ): Promise<Record<string, RecordData>> {
    const lookups: Record<string, RecordData> = {};
    for (const link of config.correlations) {
      const selectedKey = record[link.local_field];
      if (!selectedKey) continue;
      const match = await this.findLinkedRow(link, String(selectedKey));
      if (match) {
        lookups[link.local_field] = match;
      }
    }
    return lookups;
  }

  /**
   * A confined user may only point at rows of their own tenant. Without this a
   * manager could spend another outlet's stock through a lookup field.
   */
  private async assertReferencesWithinTenant(
    config: OmdConfig,
    record: RecordData,
    user?: DemoUser,
  ): Promise<void> {
    const guard = this.tenantGuard(config, user);
    if (!guard) return;

    for (const link of config.correlations) {
      const [head, column] = link.local_field.split('.');
      const keys = column
        ? (Array.isArray(record[head]) ? (record[head] as RecordData[]) : []).map(
            (row) => row[column],
          )
        : [record[head]];

      for (const key of keys) {
        if (!key) continue;
        const row = await this.findLinkedRow(link, String(key));
        if (!row || this.isRowWithinTenant(guard, row)) continue;
        this.emitTelemetry({
          type: 'TENANCY_BLOCK',
          branch: link.target_branch,
          store: link.target_store,
          detail: `Blocked ${user?.role} (${guard.value}) from using ${String(key)}, owned by ${String(row[guard.field])}`,
        });
        throw new ConstraintError(
          'tenancy_strict_wall',
          `Tenant isolation block: "${String(key)}" belongs to ${String(
            row[guard.field],
          )}, so your account (${guard.value}) cannot use it.`,
        );
      }
    }
  }

  private assertSecondaryKeysUnique(
    config: OmdConfig,
    record: RecordData,
    existingRows: RecordData[],
  ): void {
    const sks = config.database.secondary_keys ?? [];
    if (sks.length === 0) return;
    const pk = config.database.primary_key;
    const recPk = String(record[pk] ?? '');

    for (const sk of sks) {
      const val = record[sk];
      if (val === undefined || val === null || val === '') continue;
      const conflict = existingRows.find(
        (other) =>
          String(other[pk] ?? '') !== recPk &&
          String(other[sk] ?? '').toLowerCase() === String(val).toLowerCase(),
      );
      if (conflict) {
        throw new ConstraintError(
          `unique_${sk}`,
          `Duplicate Secondary Key "${sk}": value "${String(val)}" already exists on ${String(
            conflict[pk],
          )}.`,
        );
      }
    }
  }

  /** event: "create", "update" or the transition name. A rule without `on` covers create + update. */
  private async assertConstraints(
    config: OmdConfig,
    record: RecordData,
    user: DemoUser | undefined,
    event: string,
  ): Promise<void> {
    const rules = config.constraints.filter((r) =>
      r.on ? r.on.includes(event) : event === 'create' || event === 'update',
    );
    if (rules.length === 0) return;
    const lookups = await this.resolveLookupsForRecord(config, record);

    for (const rule of rules) {
      let violated = false;
      if (rule.for_each && Array.isArray(record[rule.for_each])) {
        const links = this.lineLinks(config, rule.for_each);
        for (const row of record[rule.for_each] as RecordData[]) {
          const scope = { ...record, ...row };
          const rowLookups = await this.resolveLookupsForRecord(
            { ...config, correlations: links },
            row,
          );
          violated ||= evaluateFilter(rule.when, scope, scope, user, {
            ...lookups,
            ...rowLookups,
          });
        }
      } else {
        violated = evaluateFilter(rule.when, record, record, user, lookups);
      }
      if (violated) {
        this.emitTelemetry({
          type: 'CONSTRAINT_BLOCK',
          branch: config.database.branch,
          store: config.database.store,
          detail: `Constraint "${rule.name}" blocked save: ${rule.error_message}`,
        });
        throw new ConstraintError(rule.name, rule.error_message);
      }
    }
  }

  /**
   * Fill blanks declared in a link's auto_fill (e.g. material rate, std weight per piece).
   * Done on save so records made outside the form (Control Tower, notebook) get them too.
   */
  private async fillLineAutoValues(
    config: OmdConfig,
    record: RecordData,
  ): Promise<void> {
    const topLinks = config.correlations.filter((l) => !l.local_field.includes('.') && l.auto_fill);
    if (topLinks.length) {
      const lookups = await this.resolveLookupsForRecord({ ...config, correlations: topLinks }, record);
      for (const link of topLinks) {
        const remote = lookups[link.local_field];
        for (const [local, src] of Object.entries(link.auto_fill ?? {})) {
          const missing = record[local] === undefined || record[local] === '' || record[local] === null;
          if (missing && remote?.[src] !== undefined) record[local] = remote[src];
        }
      }
    }
    for (const table of config.sub_schemas) {
      const rows = record[table.name];
      if (!Array.isArray(rows)) continue;
      const links = this.lineLinks(config, table.name);
      record[table.name] = await Promise.all(
        (rows as RecordData[]).map(async (row) => {
          const next = { ...row };
          const lookups = await this.resolveLookupsForRecord(
            { ...config, correlations: links },
            next,
          );
          for (const link of links) {
            const remote = lookups[link.local_field];
            for (const [local, src] of Object.entries(link.auto_fill ?? {})) {
              const missing = next[local] === undefined || next[local] === '';
              if (missing && remote?.[src] !== undefined) next[local] = remote[src];
            }
          }
          return next;
        }),
      );
    }
  }

  /** Links named "<table>.<column>", re-keyed by column name. */
  private lineLinks(config: OmdConfig, table: string): CorrelationLink[] {
    const prefix = `${table}.`;
    return config.correlations
      .filter((l) => l.local_field.startsWith(prefix))
      .map((l) => ({ ...l, local_field: l.local_field.slice(prefix.length) }));
  }

  private assertMaterialLines(config: OmdConfig, record: RecordData): void {
    if (!config.sub_schemas.some((s) => s.name === 'materials')) return;
    const rows = (Array.isArray(record.materials) ? record.materials : []) as RecordData[];
    const fail = (message: string) => {
      throw new ConstraintError('material_lines', message);
    };
    if (rows.length === 0) fail('Add at least one raw material.');
    const seen = new Set<string>();
    for (const row of rows) {
      const sku = String(row.material_sku ?? '');
      if (!sku || !(Number(row.qty_kg) > 0)) {
        fail('Every material line needs a material and a quantity above 0 kg.');
      }
      if (seen.has(sku)) fail(`${sku} is listed twice. Combine it into one line.`);
      seen.add(sku);
    }
  }

  private syncSlaTimers(config: OmdConfig, record: RecordData): void {
    if (config.sla_timers.length === 0) return;
    const now = Date.now();
    const meta: Record<string, number> = {
      ...((record._sla_started_at as Record<string, number> | undefined) ?? {}),
    };

    for (const timer of config.sla_timers) {
      const started = evaluateFilter(timer.start_when, record, record);
      const stopped = evaluateFilter(timer.stop_when, record, record);
      if (started && !stopped && !meta[timer.name]) {
        meta[timer.name] = now;
      } else if (stopped && meta[timer.name]) {
        delete meta[timer.name];
      }
    }
    record._sla_started_at = meta;
    record._updated_at_ms = now;
  }

  private stampOperationalTimestamps(
    config: OmdConfig,
    record: RecordData,
    isNew: boolean,
  ): void {
    const nowIso = new Date().toISOString();
    if (isNew && !record.created_at) {
      record.created_at = nowIso;
    }
    record.updated_at = nowIso;

    if (record.payment_status === 'Paid' && !record.paid_at) {
      record.paid_at = nowIso;
    }
    if (record.payment_status === 'Unpaid') {
      record.paid_at = '';
    }

    if (
      config.database.store.includes('batch') &&
      isNew &&
      !record.started_at
    ) {
      record.started_at = nowIso;
    }
    if (
      config.database.store.includes('batch') &&
      record.status === 'Completed' &&
      !record.completed_at
    ) {
      record.completed_at = nowIso;
    }

    if (config.database.store.includes('machines')) {
      if (record.status === 'Busy' && !record.in_operation_since) {
        record.in_operation_since = nowIso;
        record.down_since = '';
      } else if (
        (record.status === 'Maintenance' || record.status === 'Offline') &&
        !record.down_since
      ) {
        record.down_since = nowIso;
        record.in_operation_since = '';
      } else if (record.status === 'Operational') {
        record.in_operation_since = '';
        record.down_since = '';
      }
    }
  }

  generateNextId(config: OmdConfig, existingRecords: RecordData[]): string {
    const format = config.database.auto_id_format;
    const pk = config.database.primary_key;
    if (!format) {
      return '';
    }

    const year = String(new Date().getFullYear());
    let output = format.replace(/\{YYYY\}/g, year);

    const seqMatch = /\{SEQ:(\d+)\}/.exec(output);
    if (seqMatch) {
      const width = Number(seqMatch[1]);
      let maxSeq = 0;
      for (const rec of existingRecords) {
        const val = String(rec[pk] ?? '');
        const numMatch = /(\d+)$/.exec(val);
        if (numMatch) {
          const n = Number(numMatch[1]);
          if (n > maxSeq) maxSeq = n;
        }
      }
      const nextSeq = String(Math.max(maxSeq + 1, existingRecords.length + 1)).padStart(
        width,
        '0',
      );
      output = output.replace(seqMatch[0], nextSeq);
    }

    return output;
  }

  async createRecordWithAutomation(
    config: OmdConfig,
    draft: RecordData,
    allModules: OmdModuleRecord[],
    user?: DemoUser,
  ): Promise<SaveExecutionResult> {
    this.assertRoleAllowed(config, user, 'can_create');
    const { branch, store, primary_key, secondary_keys } = config.database;
    const db = await this.openBranchDb(branch, store, primary_key, secondary_keys);
    const table = db.table(store);
    const existing = (await table.toArray()) as RecordData[];

    const prepared = normalizeMaterialLines(config, draft);
    await this.fillLineAutoValues(config, prepared);

    let record: RecordData = computeRecordFields(
      config.schema,
      prepared,
      config.sub_schemas,
    );

    if (!record[primary_key]) {
      const generated = this.generateNextId(config, existing);
      if (!generated) {
        throw new ConstraintError(
          'missing_pk',
          `Primary Key "${primary_key}" is required.`,
        );
      }
      record[primary_key] = generated;
    }

    // A new record starts in the initial state; later states are reached only through
    // transitions, which run the stock/machine triggers.
    if (config.workflow?.initial) {
      record[config.workflow.state_field] = config.workflow.initial;
    }

    // Output fields a transition asks for are unknown while the record is new.
    if (
      config.workflow?.initial &&
      record[config.workflow.state_field] === config.workflow.initial
    ) {
      for (const t of config.workflow.transitions) {
        for (const name of t.requires ?? []) delete record[name];
      }
    }

    if (config.tenancy && user) {
      const tf = config.tenancy.tenant_field;
      if (!this.isTenantBypassAllowed(config, user)) {
        if (record[tf] && String(record[tf]) !== user.outletId) {
          this.assertTenantWriteAllowed(config, record, user, 'create');
        }
        record[tf] = user.outletId;
      } else if (!record[tf]) {
        const defaultOpt = config.schema.find((f) => f.name === tf)?.default;
        record[tf] = defaultOpt ?? 'OUTLET-A';
      }
    }

    if (user) {
      if (!record.created_by) record.created_by = user.id;
      if (!record.created_by_name) record.created_by_name = user.name;
    }

    const appliedRules: string[] = [];
    for (const item of config.automations) {
      if (item.kind === 'rule' && item.on === 'before_save') {
        const matched = this.applyRuleIfMatched(item, record);
        if (matched) {
          appliedRules.push(`${item.name} (${item.set_field} = ${String(item.to_value)})`);
          this.emitTelemetry({
            type: 'AUTOMATION_RULE',
            branch,
            store,
            detail: `Rule "${item.name}" set ${item.set_field} → "${String(item.to_value)}"`,
          });
        }
      }
    }

    this.stampOperationalTimestamps(config, record, true);
    record = computeRecordFields(config.schema, record, config.sub_schemas);
    this.assertSecondaryKeysUnique(config, record, existing);
    this.assertMaterialLines(config, record);
    await this.assertReferencesWithinTenant(config, record, user);
    await this.assertConstraints(config, record, user, 'create');
    this.syncSlaTimers(config, record);

    const firing = config.automations.filter(
      (item): item is AutomationTrigger =>
        item.kind === 'trigger' &&
        item.on === 'record_created' &&
        (!item.when || evaluateFilter(item.when, record, record, user)),
    );
    // Set even when empty, so a cloned draft can't carry another record's postings.
    record._posted_triggers = firing.map((t) => t.name);

    await table.put(record);
    this.emitTelemetry({
      type: 'WRITE_RECORD',
      branch,
      store,
      detail: `Created ${String(record[primary_key])} in "${store}"`,
    });

    // Record automatic asset log if batch created
    if (store.includes('batch') && record.machine_code) {
      await this.logAssetEvent({
        companyId: user?.companyId ?? 'apex_precision',
        tenantId: String(record[config.tenancy?.tenant_field ?? 'outlet_id'] ?? ''),
        assetKey: String(record.machine_code),
        assetName: String(record.machine_code),
        location: String(record[config.tenancy?.tenant_field ?? 'outlet_id'] ?? 'Shop Floor'),
        eventType: record.status === 'QC_Hold' ? 'QC_HOLD' : 'BATCH_STARTED',
        detail: `Started batch ${String(record[primary_key])} (${describeMaterials(record)})`,
        occurredAt: String(record.created_at),
        actor: user?.name ?? 'Operator',
      });
    }

    const executedTriggers: string[] = [];
    for (const item of firing) {
      const summary = await this.runTrigger(
        item,
        record,
        allModules,
        user,
        this.recordTenant(config, record),
      );
      if (summary) executedTriggers.push(summary);
    }

    return { savedRecord: record, appliedRules, executedTriggers };
  }

  async updateRecordWithAutomation(
    config: OmdConfig,
    draft: RecordData,
    user?: DemoUser,
    staticChangeReason?: string,
    moduleId?: string,
    allModules?: OmdModuleRecord[],
  ): Promise<SaveExecutionResult> {
    this.assertRoleAllowed(config, user, 'can_edit');
    const { branch, store, primary_key, secondary_keys } = config.database;
    const db = await this.openBranchDb(branch, store, primary_key, secondary_keys);
    const table = db.table(store);
    const existingAll = (await table.toArray()) as RecordData[];
    const pkVal = String(draft[primary_key] ?? '');
    const original = existingAll.find((r) => String(r[primary_key] ?? '') === pkVal);

    if (original) {
      this.assertTenantWriteAllowed(config, original, user, 'update');
    }
    this.assertTenantWriteAllowed(config, draft, user, 'update');

    if (!this.isTenantBypassAllowed(config, user) && config.tenancy && user && original) {
      draft[config.tenancy.tenant_field] = original[config.tenancy.tenant_field];
    }

    const sf = config.workflow?.state_field;
    if (sf && original && String(draft[sf] ?? '') !== String(original[sf] ?? '')) {
      throw new ConstraintError(
        'workflow_state',
        `"${String(original[sf])}" can only change through a workflow action, not an edit.`,
      );
    }

    const prepared = normalizeMaterialLines(config, draft);
    await this.fillLineAutoValues(config, prepared);

    let record: RecordData = computeRecordFields(
      config.schema,
      prepared,
      config.sub_schemas,
    );

    const appliedRules: string[] = [];
    for (const item of config.automations) {
      if (item.kind === 'rule' && item.on === 'before_save') {
        const matched = this.applyRuleIfMatched(item, record);
        if (matched) {
          appliedRules.push(`${item.name} (${item.set_field} = ${String(item.to_value)})`);
          this.emitTelemetry({
            type: 'AUTOMATION_RULE',
            branch,
            store,
            detail: `Rule "${item.name}" set ${item.set_field} → "${String(item.to_value)}"`,
          });
        }
      }
    }

    this.stampOperationalTimestamps(config, record, false);
    record = computeRecordFields(config.schema, record, config.sub_schemas);
    this.assertSecondaryKeysUnique(config, record, existingAll);
    this.assertMaterialLines(config, record);
    await this.assertReferencesWithinTenant(config, record, user);
    await this.assertConstraints(config, record, user, 'update');
    if (original) this.assertPostedKeysUnchanged(config, original, record, user);
    this.syncSlaTimers(config, record);

    // Preserve immutable old record snapshot if any tier: "static" attribute changed!
    let staticChangesLogged = 0;
    if (original) {
      const staticChanges: StaticChangeRecord['changes'] = [];
      for (const f of config.schema) {
        if (f.tier === 'static' && original[f.name] !== record[f.name]) {
          staticChanges.push({
            field: f.name,
            label: f.label,
            oldValue: original[f.name],
            newValue: record[f.name],
          });
        }
      }

      if (staticChanges.length > 0) {
        const tf = config.tenancy?.tenant_field ?? 'outlet_id';
        const historyEntry: StaticChangeRecord = {
          id: `SH-${Date.now().toString(36).toUpperCase()}-${++this.telemetrySeq}`,
          companyId: user?.companyId ?? 'apex_precision',
          moduleId: moduleId ?? store,
          moduleTitle: config.meta?.title ?? store,
          branch,
          store,
          recordId: pkVal,
          tenantId: original[tf] ? String(original[tf]) : undefined,
          changedAt: new Date().toISOString(),
          changedBy: user?.name ?? 'System',
          reason: staticChangeReason?.trim() || 'Static master specification update',
          changes: staticChanges,
          oldRecordSnapshot: { ...original },
        };
        await this.catalogDb.staticHistory.put(historyEntry);
        staticChangesLogged = staticChanges.length;
        this.emitTelemetry({
          type: 'STATIC_HISTORY',
          branch,
          store,
          detail: `Archived old snapshot for ${pkVal}: ${staticChanges
            .map((c) => `${c.field} (${String(c.oldValue)} → ${String(c.newValue)})`)
            .join(', ')}`,
        });
      }
    }

    await table.put(record);
    this.emitTelemetry({
      type: 'WRITE_RECORD',
      branch,
      store,
      detail: `Updated ${String(record[primary_key])} in "${store}"`,
    });
    if (original && allModules) {
      await this.postQuantityDeltas(config, original, record, allModules, user);
    }

    return { savedRecord: record, appliedRules, executedTriggers: [], staticChangesLogged };
  }

  async markRecordPaid(
    config: OmdConfig,
    record: RecordData,
    user?: DemoUser,
  ): Promise<SaveExecutionResult> {
    const updated: RecordData = {
      ...record,
      payment_status: 'Paid',
      paid_at: new Date().toISOString(),
    };
    return this.updateRecordWithAutomation(config, updated, user);
  }

  async executeWorkflowTransition(
    config: OmdConfig,
    record: RecordData,
    transition: WorkflowTransition,
    allModules: OmdModuleRecord[],
    user?: DemoUser,
    values: RecordData = {},
  ): Promise<SaveExecutionResult> {
    if (!config.workflow) {
      throw new Error('Module does not define @workflow');
    }
    this.assertTenantWriteAllowed(config, record, user, 'transition');

    const stateField = config.workflow.state_field;
    const currentState = String(record[stateField] ?? '');
    if (!transition.from.includes(currentState)) {
      throw new Error(`Cannot transition from "${currentState}" via "${transition.label}"`);
    }
    if (user && !transition.allowed_roles.includes(user.role)) {
      throw new Error(`Role "${user.role}" cannot run "${transition.label}"`);
    }

    const nowIso = new Date().toISOString();
    let updated: RecordData = {
      ...record,
      [stateField]: transition.to,
      updated_at: nowIso,
    };

    const appliedRules: string[] = [];
    if (transition.requires?.length) {
      for (const name of transition.requires) {
        const field = config.schema.find((f) => f.name === name);
        const value = values[name] ?? record[name];
        const min = field?.min ?? 0;
        if (value === undefined || value === '' || !(Number(value) >= min)) {
          throw new ConstraintError(
            `requires_${name}`,
            `Enter "${field?.label ?? name}" (at least ${min}) to ${transition.label}.`,
          );
        }
        updated[name] = Number(value);
      }
      updated = computeRecordFields(config.schema, updated, config.sub_schemas);
      // Rules such as the scrap QC hold can only be judged once output is known.
      // A record already in the rule's target state has passed that review.
      for (const item of config.automations) {
        if (
          item.kind === 'rule' &&
          item.on === 'before_save' &&
          String(item.to_value) !== currentState &&
          this.applyRuleIfMatched(item, updated)
        ) {
          appliedRules.push(`${item.name} (${item.set_field} = ${String(item.to_value)})`);
        }
      }
    }
    const nextState = String(updated[stateField]);
    await this.assertConstraints(config, updated, user, transition.name);

    if (config.database.store.includes('batch') && nextState === 'Completed') {
      updated.completed_at = nowIso;
      const startMs = Date.parse(String(record.started_at ?? ''));
      // Hours the machine was held by this batch (it stays Busy through a QC hold).
      if (Number.isFinite(startMs)) {
        updated.run_hours = Math.round(((Date.now() - startMs) / 3_600_000) * 100) / 100;
      }
    }
    if (config.database.store.includes('purchase') && transition.to === 'Received') {
      updated.received_at = nowIso;
    }
    if (config.database.store.includes('machines')) {
      if (transition.to === 'Maintenance') {
        updated.down_since = nowIso;
        updated.in_operation_since = '';
      } else if (transition.to === 'Operational') {
        updated.last_maintenance_at = nowIso;
        updated.down_since = '';
      }
    }

    this.syncSlaTimers(config, updated);

    const prev = this.postedTriggers(config, record, user).map((t) => t.name);
    // A posting happens once per record, even if the record re-enters the state.
    const firing = config.automations.filter(
      (item): item is AutomationTrigger =>
        item.kind === 'trigger' &&
        item.on === 'state_changed' &&
        !prev.includes(item.name) &&
        (!item.when || evaluateFilter(item.when, updated, updated, user)),
    );
    updated._posted_triggers = [...prev, ...firing.map((t) => t.name)];

    const { branch, store, primary_key, secondary_keys } = config.database;
    const db = await this.openBranchDb(branch, store, primary_key, secondary_keys);
    await db.table(store).put(updated);

    this.emitTelemetry({
      type: 'WORKFLOW_TRANSITION',
      branch,
      store,
      detail: `${String(updated[primary_key])}: ${currentState} → ${nextState} (${transition.label})`,
    });

    // Write Asset History Log for machine/batch lifecycle transitions
    const tf = config.tenancy?.tenant_field ?? 'outlet_id';
    if (store.includes('machines')) {
      const startedAt = record.down_since ? Date.parse(String(record.down_since)) : undefined;
      const durationMin =
        startedAt && transition.to === 'Operational'
          ? Math.max(1, Math.round((Date.now() - startedAt) / 60000))
          : undefined;
      await this.logAssetEvent({
        companyId: user?.companyId ?? 'apex_precision',
        tenantId: String(updated[tf] ?? ''),
        assetKey: String(updated.machine_code ?? updated[primary_key]),
        assetName: String(updated.machine_name ?? ''),
        location: String(updated.line_zone ?? updated[tf] ?? ''),
        eventType:
          transition.to === 'Maintenance'
            ? 'MAINTENANCE_STARTED'
            : transition.to === 'Operational'
              ? 'MAINTENANCE_COMPLETED'
              : 'ASSET_OFFLINE',
        detail: `${transition.label} (${currentState} → ${transition.to})`,
        occurredAt: nowIso,
        durationMinutes: durationMin,
        actor: user?.name ?? 'Technician',
      });
    } else if (store.includes('batch') && updated.machine_code) {
      const startMs = record.started_at ? Date.parse(String(record.started_at)) : undefined;
      const durationMin =
        startMs && nextState === 'Completed'
          ? Math.max(1, Math.round((Date.now() - startMs) / 60000))
          : undefined;
      await this.logAssetEvent({
        companyId: user?.companyId ?? 'apex_precision',
        tenantId: String(updated[tf] ?? ''),
        assetKey: String(updated.machine_code),
        assetName: String(updated.machine_code),
        location: String(updated[tf] ?? 'Shop Floor'),
        eventType: nextState === 'Completed' ? 'BATCH_COMPLETED' : 'QC_HOLD',
        detail: `Batch ${String(updated[primary_key])}: ${currentState} → ${nextState}`,
        occurredAt: nowIso,
        durationMinutes: durationMin,
        actor: user?.name ?? 'Operator',
      });
    }

    const executedTriggers: string[] = [];
    for (const item of firing) {
      const summary = await this.runTrigger(
        item,
        updated,
        allModules,
        user,
        this.recordTenant(config, updated),
      );
      if (summary) executedTriggers.push(summary);
    }

    return { savedRecord: updated, appliedRules, executedTriggers };
  }

  async submitGovernanceChangeRequest(
    module: OmdModuleRecord,
    config: OmdConfig,
    originalRecord: RecordData,
    proposedRecord: RecordData,
    reason: string,
    user: DemoUser,
  ): Promise<GovernanceRequest> {
    this.assertTenantWriteAllowed(config, originalRecord, user, 'propose change on');

    const pk = config.database.primary_key;
    const tracked = config.governance?.tracked_fields ?? [];
    const diffs: GovernanceRequest['diffs'] = [];
    const patch: Record<string, unknown> = {};

    for (const field of config.schema) {
      const oldVal = originalRecord[field.name];
      const newVal = proposedRecord[field.name];
      if (oldVal !== newVal && (tracked.length === 0 || tracked.includes(field.name))) {
        diffs.push({
          field: field.name,
          label: field.label,
          old_value: oldVal,
          new_value: newVal,
        });
        patch[field.name] = newVal;
      }
    }

    for (const table of config.sub_schemas) {
      const oldRows = originalRecord[table.name];
      const newRows = proposedRecord[table.name];
      if (JSON.stringify(oldRows) === JSON.stringify(newRows)) continue;
      const show = (rows: unknown) =>
        Array.isArray(rows)
          ? (rows as RecordData[])
              .map((r) =>
                table.fields
                  .filter((c) => !c.visible_to)
                  .map((c) => String(r[c.name] ?? ''))
                  .join(' '),
              )
              .join(' + ')
          : '';
      diffs.push({
        field: table.name,
        label: table.label,
        old_value: show(oldRows),
        new_value: show(newRows),
      });
      patch[table.name] = newRows;
    }

    if (diffs.length === 0) {
      for (const field of config.schema) {
        if (originalRecord[field.name] !== proposedRecord[field.name]) {
          diffs.push({
            field: field.name,
            label: field.label,
            old_value: originalRecord[field.name],
            new_value: proposedRecord[field.name],
          });
          patch[field.name] = proposedRecord[field.name];
        }
      }
    }

    const req: GovernanceRequest = {
      id: `CR-${Date.now().toString(36).toUpperCase()}-${++this.telemetrySeq}`,
      companyId: module.companyId ?? user.companyId,
      moduleId: module.id,
      moduleTitle: config.meta?.title ?? module.title,
      branch: config.database.branch,
      store: config.database.store,
      primaryKey: pk,
      recordId: String(originalRecord[pk] ?? ''),
      requestedBy: user.name,
      requestedByRole: user.role,
      requestedAt: new Date().toISOString(),
      reason,
      status: 'pending',
      diffs,
      proposedPatch: patch,
    };

    await this.catalogDb.governanceRequests.put(req);
    this.emitTelemetry({
      type: 'GOVERNANCE_REQUEST',
      branch: config.database.branch,
      store: config.database.store,
      detail: `Created Change Request ${req.id} for ${req.recordId} (${diffs.length} field diff)`,
    });
    return req;
  }

  async getGovernanceRequests(companyId?: CompanyId): Promise<GovernanceRequest[]> {
    const all = await this.catalogDb.governanceRequests
      .orderBy('requestedAt')
      .reverse()
      .toArray();
    if (!companyId) return all;
    return all.filter((r) => (r.companyId ?? 'apex_precision') === companyId);
  }

  async resolveGovernanceRequest(
    requestId: string,
    decision: 'approved' | 'rejected',
    reviewer: DemoUser,
    allModules: OmdModuleRecord[],
  ): Promise<void> {
    const req = await this.catalogDb.governanceRequests.get(requestId);
    if (!req || req.status !== 'pending') return;
    const mod = allModules.find((m) => m.id === req.moduleId);
    const parsed = mod ? parseOmd(mod.source) : null;
    const approvers = parsed?.ok ? parsed.config.governance?.approver_roles : undefined;
    if (approvers && !approvers.includes(reviewer.role)) {
      throw new ConstraintError('governance_role', `Role "${reviewer.role}" cannot review ${req.id}.`);
    }
    // Maker-checker: the person who asked for a change can't approve it.
    if (decision === 'approved' && req.requestedBy === reviewer.name) {
      throw new ConstraintError(
        'governance_self',
        `You raised ${req.id}; another approver (${approvers?.join(' / ') ?? 'admin'}) must approve it.`,
      );
    }

    if (decision === 'approved') {
      const db = await this.openBranchDb(req.branch, req.store, req.primaryKey);
      const table = db.table(req.store);
      const existing = (await table.get(req.recordId)) as RecordData | undefined;
      if (existing) {
        let updated: RecordData = {
          ...existing,
          ...req.proposedPatch,
          updated_at: new Date().toISOString(),
        };
        if (parsed && parsed.ok) {
          updated = normalizeMaterialLines(parsed.config, updated);
          updated = computeRecordFields(
            parsed.config.schema,
            updated,
            parsed.config.sub_schemas,
          );
          this.assertPostedKeysUnchanged(parsed.config, existing, updated, reviewer);
          await this.assertConstraints(parsed.config, updated, reviewer, 'update');
        }
        await table.put(updated);
        if (parsed && parsed.ok) {
          await this.postQuantityDeltas(parsed.config, existing, updated, allModules, reviewer);
        }
      }
    }

    await this.catalogDb.governanceRequests.put({
      ...req,
      status: decision,
      reviewedBy: reviewer.name,
      reviewedAt: new Date().toISOString(),
    });

    this.emitTelemetry({
      type: 'GOVERNANCE_REQUEST',
      branch: req.branch,
      store: req.store,
      detail: `${decision === 'approved' ? 'Approved' : 'Rejected'} Change Request ${req.id} for ${req.recordId}`,
    });
  }

  /**
   * A stock trigger already posted this record's quantity (e.g. good output into FG stock).
   * When an edit or approved correction changes that quantity, post only the difference.
   */
  private async postQuantityDeltas(
    config: OmdConfig,
    before: RecordData,
    after: RecordData,
    allModules: OmdModuleRecord[],
    user?: DemoUser,
  ): Promise<void> {
    for (const item of this.postedTriggers(config, before, user)) {
      if (item.action !== 'increment' && item.action !== 'decrement') continue;
      if (item.for_each) {
        // Line tables (materials issued): undo the old lines, post the new ones.
        const same =
          JSON.stringify(before[item.for_each] ?? []) ===
          JSON.stringify(after[item.for_each] ?? []);
        if (same) continue;
        await this.runTrigger(invertTrigger(item), before, allModules, user, this.recordTenant(config, before));
        await this.runTrigger(item, after, allModules, user, this.recordTenant(config, after));
        continue;
      }
      const delta =
        Number(evaluateExpression(item.by_value, after, after) ?? 0) -
        Number(evaluateExpression(item.by_value, before, before) ?? 0);
      if (!Number.isFinite(delta) || delta === 0) continue;
      await this.executeTrigger(
        { ...item, by_value: String(delta) },
        after,
        allModules,
        user,
        this.recordTenant(config, after),
      );
    }
  }

  /** Triggers that have already changed another branch for this record. */
  private postedTriggers(config: OmdConfig, rec: RecordData, user?: DemoUser): AutomationTrigger[] {
    const posted = Array.isArray(rec._posted_triggers) ? (rec._posted_triggers as string[]) : null;
    return config.automations.filter(
      (t): t is AutomationTrigger =>
        t.kind === 'trigger' &&
        (posted
          ? posted.includes(t.name)
          : !t.when || evaluateFilter(t.when, rec, rec, user)), // records seeded before tracking
    );
  }

  /** A field a posted trigger used to find its target (machine, SKU) can't move to another target. */
  private assertPostedKeysUnchanged(
    config: OmdConfig,
    before: RecordData,
    after: RecordData,
    user?: DemoUser,
  ): void {
    for (const t of this.postedTriggers(config, before, user)) {
      if (t.for_each) continue; // line tables are re-posted instead
      for (const [, f] of t.match_key.matchAll(/this\.([a-zA-Z0-9_]+)/g)) {
        if (String(before[f] ?? '') === String(after[f] ?? '')) continue;
        const label = config.schema.find((x) => x.name === f)?.label ?? f;
        throw new ConstraintError(
          'posted_key',
          `"${label}" can't change from ${String(before[f])} to ${String(after[f] ?? '(blank)')}: ` +
            `${t.name} already posted against ${String(before[f])}. Delete the record and enter it again.`,
        );
      }
    }
  }

  /** Undo what a record posted to other branches, so deleting it leaves stock as if it never happened. */
  private async reversePostings(
    config: OmdConfig,
    rec: RecordData,
    allModules: OmdModuleRecord[],
    user?: DemoUser,
  ): Promise<void> {
    const posted = this.postedTriggers(config, rec, user);
    const tenant = this.recordTenant(config, rec);
    for (const t of posted) {
      if (t.action === 'increment' || t.action === 'decrement') {
        await this.runTrigger(invertTrigger(t), rec, allModules, user, tenant);
      } else if (t.on === 'record_created') {
        // A hold set at creation (machine Busy) is lifted by the module's own release trigger.
        const release = config.automations.find(
          (r): r is AutomationTrigger =>
            r.kind === 'trigger' &&
            r.on === 'state_changed' &&
            r.action === 'set' &&
            r.target_store === t.target_store &&
            r.target_field === t.target_field &&
            !posted.includes(r),
        );
        if (release) await this.executeTrigger(release, rec, allModules, user, tenant);
      }
    }
  }

  async bulkImportRecords(
    config: OmdConfig,
    rows: RecordData[],
    user: DemoUser,
  ): Promise<{ imported: number; skipped: number; errors: string[] }> {
    this.assertRoleAllowed(config, user, 'can_create');
    const { branch, store, primary_key, secondary_keys } = config.database;
    const db = await this.openBranchDb(branch, store, primary_key, secondary_keys);
    const table = db.table(store);
    const existing = (await table.toArray()) as RecordData[];
    const runningList = [...existing];

    let imported = 0;
    let skipped = 0;
    const errors: string[] = [];

    for (let i = 0; i < rows.length; i += 1) {
      const raw = rows[i];
      let rec: RecordData = { ...raw };

      for (const field of config.schema) {
        if (rec[field.name] === undefined && field.default !== undefined) {
          rec[field.name] = field.default;
        }
      }

      if (!rec[primary_key]) {
        const gen = this.generateNextId(config, runningList);
        rec[primary_key] = gen || `IMP-${Date.now()}-${i + 1}`;
      }

      if (config.workflow?.initial && !rec[config.workflow.state_field]) {
        rec[config.workflow.state_field] = config.workflow.initial;
      }

      if (config.tenancy) {
        const tf = config.tenancy.tenant_field;
        if (!this.isTenantBypassAllowed(config, user)) {
          if (rec[tf] && String(rec[tf]) !== user.outletId) {
            skipped += 1;
            errors.push(
              `Row ${i + 1}: Blocked cross-tenant import (${String(rec[tf])} != ${user.outletId}).`,
            );
            continue;
          }
          rec[tf] = user.outletId;
        } else if (!rec[tf]) {
          const defOpt = config.schema.find((f) => f.name === tf)?.default;
          rec[tf] = defOpt ?? 'OUTLET-A';
        }
      }

      rec.created_by = rec.created_by ?? user.id;
      rec.created_by_name = rec.created_by_name ?? user.name;

      for (const item of config.automations) {
        if (item.kind === 'rule' && item.on === 'before_save') {
          this.applyRuleIfMatched(item, rec);
        }
      }

      this.stampOperationalTimestamps(config, rec, true);
      rec = computeRecordFields(config.schema, rec, config.sub_schemas);

      try {
        this.assertSecondaryKeysUnique(config, rec, runningList);
        await this.assertConstraints(config, rec, user, 'create');
        this.syncSlaTimers(config, rec);
        await table.put(rec);
        runningList.push(rec);
        imported += 1;
      } catch (err) {
        skipped += 1;
        errors.push(`Row ${i + 1}: ${err instanceof Error ? err.message : 'Constraint failed'}`);
      }
    }

    this.emitTelemetry({
      type: 'BULK_IMPORT',
      branch,
      store,
      detail: `Imported ${imported} records into "${store}" (${skipped} skipped)`,
    });

    return { imported, skipped, errors };
  }

  async deleteRecord(
    config: OmdConfig,
    primaryKeyValue: string,
    user?: DemoUser,
    allModules?: OmdModuleRecord[],
  ): Promise<void> {
    this.assertRoleAllowed(config, user, 'can_delete');
    const { branch, store, primary_key, secondary_keys } = config.database;
    const db = await this.openBranchDb(branch, store, primary_key, secondary_keys);
    const existing = (await db.table(store).get(primaryKeyValue)) as RecordData | undefined;
    if (existing) {
      this.assertTenantWriteAllowed(config, existing, user, 'delete');
      if (allModules) await this.reversePostings(config, existing, allModules, user);
    }
    await db.table(store).delete(primaryKeyValue);
    this.emitTelemetry({
      type: 'WRITE_RECORD',
      branch,
      store,
      detail: `Deleted ${primaryKeyValue} from "${store}"`,
    });
  }

  async seedBranchRecords(
    config: OmdConfig,
    records: RecordData[],
  ): Promise<void> {
    const { branch, store, primary_key, secondary_keys } = config.database;
    const db = await this.openBranchDb(branch, store, primary_key, secondary_keys);
    const computed = records.map((r) => {
      const row = normalizeMaterialLines(config, r);
      if (row[config.workflow?.state_field ?? ''] === config.workflow?.initial) {
        for (const t of config.workflow?.transitions ?? []) {
          for (const name of t.requires ?? []) delete row[name];
        }
      }
      const next = computeRecordFields(config.schema, row, config.sub_schemas);
      this.syncSlaTimers(config, next);
      return next;
    });
    await db.table(store).bulkPut(computed);
  }

  async seedGovernanceRequests(requests: GovernanceRequest[]): Promise<void> {
    await this.catalogDb.governanceRequests.bulkPut(requests);
  }

  async listIndexedDatabases(): Promise<{ name: string; version?: number }[]> {
    if (typeof indexedDB !== 'undefined' && 'databases' in indexedDB) {
      const dbs = await indexedDB.databases();
      const byName = new Map<string, number | undefined>();
      for (const d of dbs) {
        if (!d.name) continue;
        const prev = byName.get(d.name);
        if (prev === undefined || (d.version ?? 0) > prev) {
          byName.set(d.name, d.version);
        }
      }
      return Array.from(byName.entries()).map(([name, version]) => ({
        name,
        version,
      }));
    }
    return this.getOpenBranches().map((b) => ({ name: `${BRANCH_DB_PREFIX}${b}` }));
  }

  async clearAllDatabases(): Promise<void> {
    for (const [, instance] of this.branchInstances.entries()) {
      instance.close();
    }
    this.branchInstances.clear();
    this.activeBranch = null;

    const branchSchemas = await this.catalogDb.branchSchemas.toArray();
    for (const entry of branchSchemas) {
      await Dexie.delete(`${BRANCH_DB_PREFIX}${entry.branch}`);
    }

    if (typeof indexedDB !== 'undefined' && 'databases' in indexedDB) {
      const dbs = await indexedDB.databases();
      for (const dbInfo of dbs) {
        if (dbInfo.name && dbInfo.name.startsWith(BRANCH_DB_PREFIX)) {
          await Dexie.delete(dbInfo.name);
        }
      }
    }

    await this.catalogDb.modules.clear();
    await this.catalogDb.branchSchemas.clear();
    await this.catalogDb.governanceRequests.clear();
    await this.catalogDb.migrations.clear();
    await this.catalogDb.dashboardLayouts.clear();
    await this.catalogDb.staticHistory.clear();
    await this.catalogDb.assetLogs.clear();
    await this.catalogDb.companyBranding.clear();
    await this.catalogDb.operationalComments.clear();
    this.emitTelemetry({
      type: 'RESET_DEMO',
      branch: 'system',
      detail: 'Cleared all child-branch IndexedDB databases and re-seeded v4 operational data',
    });
  }

  private applyRuleIfMatched(rule: AutomationRule, record: RecordData): boolean {
    const matches = evaluateFilter(rule.when, record, record);
    if (!matches) return false;
    record[rule.set_field] = rule.to_value;
    return true;
  }

  /** Run a trigger once, or once per line when it declares for_each. */
  private async runTrigger(
    trigger: AutomationTrigger,
    record: RecordData,
    allModules: OmdModuleRecord[],
    user?: DemoUser,
    tenant?: TenantGuard | null,
  ): Promise<string | null> {
    const rows = trigger.for_each ? record[trigger.for_each] : undefined;
    if (!Array.isArray(rows)) {
      return this.executeTrigger(trigger, record, allModules, user, tenant);
    }
    const summaries: string[] = [];
    for (const row of rows as RecordData[]) {
      const summary = await this.executeTrigger(
        trigger,
        { ...record, ...row },
        allModules,
        user,
        tenant,
      );
      if (summary) summaries.push(summary);
    }
    return summaries.length ? summaries.join('; ') : null;
  }

  private async executeTrigger(
    trigger: AutomationTrigger,
    sourceRecord: RecordData,
    allModules: OmdModuleRecord[],
    user?: DemoUser,
    tenant?: TenantGuard | null,
  ): Promise<string | null> {
    const targetMod = allModules.find((m) => {
      const parsed = parseOmd(m.source);
      return (
        parsed.ok &&
        parsed.config.database.branch === trigger.target_branch &&
        parsed.config.database.store === trigger.target_store
      );
    });
    const targetConfig = targetMod ? parseOmd(targetMod.source) : null;
    const targetPk =
      targetConfig && targetConfig.ok ? targetConfig.config.database.primary_key : 'id';
    const targetSks =
      targetConfig && targetConfig.ok ? targetConfig.config.database.secondary_keys : undefined;

    const targetDb = targetConfig?.ok
      ? await this.openBranchDb(
          trigger.target_branch,
          trigger.target_store,
          targetPk,
          targetSks,
        )
      : await this.openBranchStoreForLookup(
          trigger.target_branch,
          trigger.target_store,
          targetPk,
        );
    const table = targetDb.table(trigger.target_store);
    const rows = (await table.toArray()) as RecordData[];
    const matchedRows = rows.filter(
      (row) =>
        this.isRowWithinTenant(tenant ?? null, row) &&
        evaluateFilter(trigger.match_key, row, sourceRecord),
    );

    if (matchedRows.length === 0) return null;

    const byValRaw = evaluateExpression(trigger.by_value, sourceRecord, sourceRecord);
    const byNum = Number(byValRaw);

    for (const targetRow of matchedRows) {
      const updated: RecordData = { ...targetRow, updated_at: new Date().toISOString() };
      const currentNum = Number(updated[trigger.target_field] ?? 0);

      if (trigger.action === 'increment' && Number.isFinite(byNum)) {
        updated[trigger.target_field] = Math.round((currentNum + byNum) * 100) / 100;
      } else if (trigger.action === 'decrement' && Number.isFinite(byNum)) {
        updated[trigger.target_field] =
          Math.round(Math.max(0, currentNum - byNum) * 100) / 100;
      } else if (trigger.action === 'set') {
        updated[trigger.target_field] = byValRaw;
      }

      if (trigger.target_store.includes('machines') && trigger.target_field === 'status') {
        const nowIso = new Date().toISOString();
        if (byValRaw === 'Busy') {
          updated.in_operation_since = nowIso;
          updated.down_since = '';
          updated.last_batch_summary = `${String(
            sourceRecord.batch_id ?? '',
          )} (${String(sourceRecord.material_sku ?? '')})`;
        } else if (byValRaw === 'Operational') {
          updated.in_operation_since = '';
          updated.last_batch_summary = `Completed ${String(
            sourceRecord.batch_id ?? '',
          )}`;
        }
      }

      if (targetConfig && targetConfig.ok) {
        for (const item of targetConfig.config.automations) {
          if (item.kind === 'rule' && item.on === 'before_save') {
            this.applyRuleIfMatched(item, updated);
          }
        }
      }

      await table.put(updated);
    }

    const summary = `${trigger.name}: ${trigger.action} ${trigger.target_branch}.${trigger.target_store}.${trigger.target_field} (${String(byValRaw)})`;
    this.emitTelemetry({
      type: 'AUTOMATION_TRIGGER',
      branch: trigger.target_branch,
      store: trigger.target_store,
      detail: `Trigger "${trigger.name}" ran ${trigger.action} on ${trigger.target_field} → ${String(byValRaw)} (${matchedRows.length} record)`,
    });

    void user;
    return summary;
  }
}

export const branchManager = new BranchDatabaseManager();

export function summarizeSlaBreaches(
  config: OmdConfig,
  records: RecordData[],
): number {
  if (config.sla_timers.length === 0) return 0;
  let breaches = 0;
  const now = Date.now();
  for (const rec of records) {
    const statuses = evaluateSlaStatus(config.sla_timers, rec, now);
    if (statuses.some((s) => s.active && s.breached)) {
      breaches += 1;
    }
  }
  return breaches;
}

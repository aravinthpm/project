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
  CorrelationLink,
  DashboardLayoutConfig,
  FieldSchema,
  GovernanceRequest,
  OmdConfig,
  OmdModuleRecord,
  StaticChangeRecord,
  WorkflowTransition,
} from '../omd/types';
import { CompanyId, DemoUser } from '../types/auth';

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
  ): Promise<CorrelationOption[]> {
    const db = await this.openBranchDb(
      link.target_branch,
      link.target_store,
      link.key_field,
    );
    const rows = (await db.table(link.target_store).toArray()) as RecordData[];
    const filtered = rows.filter((row) => evaluateFilter(link.filter, row, row, user));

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

  private async resolveLookupsForRecord(
    config: OmdConfig,
    record: RecordData,
  ): Promise<Record<string, RecordData>> {
    const lookups: Record<string, RecordData> = {};
    for (const link of config.correlations) {
      const selectedKey = record[link.local_field];
      if (!selectedKey) continue;
      const db = await this.openBranchDb(
        link.target_branch,
        link.target_store,
        link.key_field,
      );
      const table = db.table(link.target_store);
      let match = (await table.get(String(selectedKey))) as RecordData | undefined;
      if (!match) {
        const all = (await table.toArray()) as RecordData[];
        match = all.find((r) => String(r[link.key_field] ?? '') === String(selectedKey));
      }
      if (match) {
        lookups[link.local_field] = match;
      }
    }
    return lookups;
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

  private async assertConstraints(
    config: OmdConfig,
    record: RecordData,
    user?: DemoUser,
  ): Promise<void> {
    if (config.constraints.length === 0) return;
    const lookups = await this.resolveLookupsForRecord(config, record);

    for (const rule of config.constraints) {
      const violated = evaluateFilter(rule.when, record, record, user, lookups);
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
    const { branch, store, primary_key, secondary_keys } = config.database;
    const db = await this.openBranchDb(branch, store, primary_key, secondary_keys);
    const table = db.table(store);
    const existing = (await table.toArray()) as RecordData[];

    let record: RecordData = computeRecordFields(
      config.schema,
      draft,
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

    if (config.workflow?.initial && !record[config.workflow.state_field]) {
      record[config.workflow.state_field] = config.workflow.initial;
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
    await this.assertConstraints(config, record, user);
    this.syncSlaTimers(config, record);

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
        detail: `Started batch ${String(record[primary_key])} (${String(
          record.material_sku ?? '',
        )}, ${String(record.qty_issued_kg ?? '')}kg → ${String(
          record.good_output_pcs ?? '',
        )} pcs)`,
        occurredAt: String(record.created_at),
        actor: user?.name ?? 'Operator',
      });
    }

    const executedTriggers: string[] = [];
    for (const item of config.automations) {
      if (item.kind === 'trigger' && item.on === 'record_created') {
        if (!item.when || evaluateFilter(item.when, record, record, user)) {
          const summary = await this.executeTrigger(
            item,
            record,
            allModules,
            user,
          );
          if (summary) executedTriggers.push(summary);
        }
      }
    }

    return { savedRecord: record, appliedRules, executedTriggers };
  }

  async updateRecordWithAutomation(
    config: OmdConfig,
    draft: RecordData,
    user?: DemoUser,
    staticChangeReason?: string,
    moduleId?: string,
  ): Promise<SaveExecutionResult> {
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

    let record: RecordData = computeRecordFields(
      config.schema,
      draft,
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
    await this.assertConstraints(config, record, user);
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
    const updated: RecordData = {
      ...record,
      [stateField]: transition.to,
      updated_at: nowIso,
    };

    if (config.database.store.includes('batch') && transition.to === 'Completed') {
      updated.completed_at = nowIso;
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

    const { branch, store, primary_key, secondary_keys } = config.database;
    const db = await this.openBranchDb(branch, store, primary_key, secondary_keys);
    await db.table(store).put(updated);

    this.emitTelemetry({
      type: 'WORKFLOW_TRANSITION',
      branch,
      store,
      detail: `${String(updated[primary_key])}: ${currentState} → ${transition.to} (${transition.label})`,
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
        startMs && transition.to === 'Completed'
          ? Math.max(1, Math.round((Date.now() - startMs) / 60000))
          : undefined;
      await this.logAssetEvent({
        companyId: user?.companyId ?? 'apex_precision',
        tenantId: String(updated[tf] ?? ''),
        assetKey: String(updated.machine_code),
        assetName: String(updated.machine_code),
        location: String(updated[tf] ?? 'Shop Floor'),
        eventType: transition.to === 'Completed' ? 'BATCH_COMPLETED' : 'QC_HOLD',
        detail: `Batch ${String(updated[primary_key])}: ${currentState} → ${transition.to}`,
        occurredAt: nowIso,
        durationMinutes: durationMin,
        actor: user?.name ?? 'Operator',
      });
    }

    const executedTriggers: string[] = [];
    for (const item of config.automations) {
      if (item.kind === 'trigger' && item.on === 'state_changed') {
        if (!item.when || evaluateFilter(item.when, updated, updated, user)) {
          const summary = await this.executeTrigger(
            item,
            updated,
            allModules,
            user,
          );
          if (summary) executedTriggers.push(summary);
        }
      }
    }

    return { savedRecord: updated, appliedRules: [], executedTriggers };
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
        const mod = allModules.find((m) => m.id === req.moduleId);
        const parsed = mod ? parseOmd(mod.source) : null;
        if (parsed && parsed.ok) {
          updated = computeRecordFields(
            parsed.config.schema,
            updated,
            parsed.config.sub_schemas,
          );
        }
        await table.put(updated);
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

  async bulkImportRecords(
    config: OmdConfig,
    rows: RecordData[],
    user: DemoUser,
  ): Promise<{ imported: number; skipped: number; errors: string[] }> {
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
        await this.assertConstraints(config, rec, user);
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
  ): Promise<void> {
    const { branch, store, primary_key, secondary_keys } = config.database;
    const db = await this.openBranchDb(branch, store, primary_key, secondary_keys);
    const existing = (await db.table(store).get(primaryKeyValue)) as RecordData | undefined;
    if (existing) {
      this.assertTenantWriteAllowed(config, existing, user, 'delete');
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
      const next = computeRecordFields(config.schema, r, config.sub_schemas);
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

  private async executeTrigger(
    trigger: AutomationTrigger,
    sourceRecord: RecordData,
    allModules: OmdModuleRecord[],
    user?: DemoUser,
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

    const targetDb = await this.openBranchDb(
      trigger.target_branch,
      trigger.target_store,
      targetPk,
      targetSks,
    );
    const table = targetDb.table(trigger.target_store);
    const rows = (await table.toArray()) as RecordData[];
    const matchedRows = rows.filter((row) =>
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

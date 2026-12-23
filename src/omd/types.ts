export type DbFieldType =
  | 'string'
  | 'text'
  | 'integer'
  | 'float'
  | 'currency'
  | 'enum'
  | 'boolean'
  | 'date'
  | 'datetime'
  | 'foreign_key'
  | 'computed_float'
  | 'computed_int'
  | 'computed_currency';

export type UiInputType =
  | 'text_box'
  | 'textarea'
  | 'readonly_badge'
  | 'number_box'
  | 'currency_box'
  | 'dropdown'
  | 'searchable_dropdown'
  | 'segmented_buttons'
  | 'date_picker'
  | 'datetime_picker'
  | 'live_formula_pill'
  | 'toggle';

export type OmdPrimitive = string | number | boolean | string[];

export interface MetaConfig {
  title?: string;
  icon?: string;
  code?: string;
  schema_version: number;
  category?: string;
  description?: string;
}

export interface SubPagesConfig {
  page_field: string;
  page_title_field: string;
  page_store: string;
  page_branch: string;
  allow_create_page: boolean;
  allow_dynamic_fields: boolean;
  stages: string[];
  child_modules?: string[];
}

export interface TenancyConfig {
  mode: 'strict_wall' | 'shared';
  tenant_field: string;
  parent_rollup_roles: string[];
}

export interface DatabaseConfig {
  branch: string;
  store: string;
  primary_key: string;
  auto_id_format?: string;
  secondary_keys?: string[];
}

export interface AccessConfig {
  roles: string[];
  screen_view: string[];
  can_create: string[];
  can_edit: string[];
  can_delete: string[];
  row_scope?: string;
}

export interface FieldSchema {
  name: string;
  label: string;
  db_type: DbFieldType;
  ui_input: UiInputType;
  tier?: 'static' | 'dynamic';
  options?: string[];
  default?: string | number | boolean;
  min?: number;
  placeholder?: string;
  required?: boolean;
  formula?: string;
  compute_when?: string;
  precision?: number;
  alert_if?: string;
  visible_to?: string[];
  visible_when?: string;
  mask_unless?: string[];
  suggest_from_history?: boolean;
  /** Set by the system (auto_fill, formulas, triggers); typed values are ignored. */
  readonly?: boolean;
  /** Typed when the record is created (opening balance); afterwards only triggers change it. */
  posted_only?: boolean;
  /** A regular expression a typed value must match (e.g. a GSTIN). */
  pattern?: string;
  show_in_form: boolean;
  show_in_table: boolean;
}

export interface SubSchemaTable {
  name: string;
  label: string;
  fields: FieldSchema[];
}

export interface CorrelationLink {
  local_field: string;
  target_branch: string;
  target_store: string;
  key_field: string;
  display_field: string;
  subtext_field?: string;
  filter?: string;
  auto_fill?: Record<string, string>;
}

export interface ConstraintRule {
  name: string;
  when: string;
  error_message: string;
  for_each?: string;
  /** When the rule is checked: "create", "update" and/or transition names. Absent = create + update. */
  on?: string[];
}

export interface WorkflowTransition {
  name: string;
  from: string[];
  to: string;
  label: string;
  allowed_roles: string[];
  requires?: string[];
  /** The person who created the record cannot run this transition (maker-checker). */
  not_by_creator?: boolean;
}

export interface WorkflowConfig {
  state_field: string;
  initial?: string;
  lock_editing_in: string[];
  /** Fields (and line tables, append-only) that stay editable in a locked state. */
  editable_when_locked?: string[];
  transitions: WorkflowTransition[];
}

/** A tenant a user or record is confined to, e.g. { field: "outlet_id", value: "OUTLET-B" }. */
export interface TenantGuard {
  field: string;
  value: string;
}

export interface GovernanceConfig {
  tracked_fields: string[];
  require_reason: boolean;
  approver_roles: string[];
}

export interface SlaTimerConfig {
  name: string;
  start_when: string;
  stop_when: string;
  max_duration: string;
  escalate_to: string;
}

export interface AutomationTrigger {
  kind: 'trigger';
  name: string;
  on: 'record_created' | 'state_changed';
  when?: string;
  for_each?: string;
  target_branch: string;
  target_store: string;
  match_key: string;
  action: 'increment' | 'decrement' | 'set';
  target_field: string;
  by_value: string;
}

export interface AutomationRule {
  kind: 'rule';
  name: string;
  on: 'before_save';
  when: string;
  set_field: string;
  to_value: string | number | boolean;
}

export type AutomationItem = AutomationTrigger | AutomationRule;

export interface KpiView {
  title: string;
  aggregate: string;
  unit?: string;
  filter?: string;
}

export interface ViewsConfig {
  kpis: KpiView[];
  default_sort?: string;
  exports: string[];
  export_roles?: string[];
}

export interface OmdConfig {
  meta?: MetaConfig;
  sub_pages?: SubPagesConfig;
  tenancy?: TenancyConfig;
  database: DatabaseConfig;
  access: AccessConfig;
  schema: FieldSchema[];
  sub_schemas: SubSchemaTable[];
  correlations: CorrelationLink[];
  constraints: ConstraintRule[];
  workflow?: WorkflowConfig;
  governance?: GovernanceConfig;
  sla_timers: SlaTimerConfig[];
  automations: AutomationItem[];
  views: KpiView[];
  views_meta?: ViewsConfig;
}

export interface ParseError {
  message: string;
  line: number;
  column: number;
}

export type ParseResult =
  | { ok: true; config: OmdConfig }
  | { ok: false; errors: ParseError[] };

export interface OmdModuleRecord {
  id: string;
  companyId?: string;
  filename: string;
  title: string;
  description?: string;
  source: string;
  updatedAt: string;
}

export interface GovernanceRequest {
  id: string;
  companyId?: string;
  moduleId: string;
  moduleTitle: string;
  branch: string;
  store: string;
  primaryKey: string;
  recordId: string;
  requestedBy: string;
  requestedByRole: string;
  requestedAt: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewedBy?: string;
  reviewedAt?: string;
  diffs: {
    field: string;
    label: string;
    old_value: unknown;
    new_value: unknown;
  }[];
  proposedPatch: Record<string, unknown>;
}

export interface StaticChangeRecord {
  id: string;
  companyId: string;
  moduleId: string;
  moduleTitle: string;
  branch: string;
  store: string;
  recordId: string;
  tenantId?: string;
  changedAt: string;
  changedBy: string;
  reason: string;
  changes: {
    field: string;
    label: string;
    oldValue: unknown;
    newValue: unknown;
  }[];
  oldRecordSnapshot: Record<string, unknown>;
}

export interface AssetHistoryEvent {
  id: string;
  companyId: string;
  tenantId?: string;
  assetKey: string;
  assetName: string;
  location: string;
  eventType:
    | 'BATCH_STARTED'
    | 'BATCH_COMPLETED'
    | 'QC_HOLD'
    | 'MAINTENANCE_STARTED'
    | 'MAINTENANCE_COMPLETED'
    | 'ASSET_OFFLINE'
    | 'STATIC_SPEC_UPDATED';
  detail: string;
  occurredAt: string;
  durationMinutes?: number;
  actor: string;
}

export interface CustomDashboardWidget {
  id: string;
  title: string;
  moduleId: string;
  aggregate: string;
  unit?: string;
  filter?: string;
  kind?: 'kpi' | 'alert';
  alertThreshold?: number;
}

export interface CompanyBranding {
  companyId: string;
  name: string;
  tagline: string;
  badge: string;
  iconName?: string;
  logoUrl?: string;
}

export interface WorkflowPhaseTemplate {
  id: string;
  order: number;
  placeName: string;
  taskTitle: string;
  assignedTo: string;
  assignedRole: string;
  targetHours: number;
}

export interface OperationalComment {
  id: string;
  companyId: string;
  /** Outlet / cluster the note is about; absent means visible company-wide. */
  tenantId?: string;
  recordId: string;
  batchId?: string;
  vendorCode?: string;
  moduleId: string;
  channel: 'Call' | 'WhatsApp' | 'Floor_Note' | 'Manager_Reply';
  author: string;
  authorRole: string;
  phaseLabel?: string;
  message: string;
  severity: 'info' | 'warning' | 'resolved';
  createdAt: string;
}

export interface DashboardLayoutConfig {
  companyId: string;
  hiddenBuiltInCards: string[];
  cardOrder: string[];
  /** Control Tower zone ids the user has hidden. */
  hiddenTowerZones?: string[];
  /** Control Tower zone ids in display order. */
  towerZoneOrder?: string[];
  customWidgets: CustomDashboardWidget[];
  pinnedModuleIds: string[];
  /** Admin-defined modular phase breakdowns ("From place -> Next place") per workspace. */
  workflowBreakdowns?: Record<string, WorkflowPhaseTemplate[]>;
}

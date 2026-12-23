import {
  AutomationItem,
  FieldSchema,
  OmdConfig,
} from './types';

function q(val: string): string {
  return JSON.stringify(val);
}

function qArr(arr: string[]): string {
  return `[${arr.map((s) => q(s)).join(', ')}]`;
}

function formatPrimitive(val: string | number | boolean): string {
  if (typeof val === 'string') return q(val);
  return String(val);
}

function serializeField(f: FieldSchema, indent = '  '): string[] {
  const lines: string[] = [];
  lines.push(`${indent}field ${q(f.name)} {`);
  lines.push(`${indent}  label: ${q(f.label)}`);
  lines.push(`${indent}  db_type: ${q(f.db_type)}`);
  lines.push(`${indent}  ui_input: ${q(f.ui_input)}`);
  if (f.tier) {
    lines.push(`${indent}  tier: ${q(f.tier)}`);
  }
  if (f.options && f.options.length > 0) {
    lines.push(`${indent}  options: ${qArr(f.options)}`);
  }
  if (f.default !== undefined) {
    lines.push(`${indent}  default: ${formatPrimitive(f.default)}`);
  }
  if (f.min !== undefined) {
    lines.push(`${indent}  min: ${f.min}`);
  }
  if (f.placeholder) {
    lines.push(`${indent}  placeholder: ${q(f.placeholder)}`);
  }
  if (f.required) {
    lines.push(`${indent}  required: true`);
  }
  if (f.formula) {
    lines.push(`${indent}  formula: ${q(f.formula)}`);
  }
  if (f.compute_when) {
    lines.push(`${indent}  compute_when: ${q(f.compute_when)}`);
  }
  if (f.precision !== undefined) {
    lines.push(`${indent}  precision: ${f.precision}`);
  }
  if (f.alert_if) {
    lines.push(`${indent}  alert_if: ${q(f.alert_if)}`);
  }
  if (f.visible_to && f.visible_to.length > 0) {
    lines.push(`${indent}  visible_to: ${qArr(f.visible_to)}`);
  }
  if (f.visible_when) {
    lines.push(`${indent}  visible_when: ${q(f.visible_when)}`);
  }
  if (f.mask_unless && f.mask_unless.length > 0) {
    lines.push(`${indent}  mask_unless: ${qArr(f.mask_unless)}`);
  }
  if (f.suggest_from_history) {
    lines.push(`${indent}  suggest_from_history: true`);
  }
  if (f.readonly) lines.push(`${indent}  readonly: true`);
  if (f.posted_only) lines.push(`${indent}  posted_only: true`);
  if (f.pattern) lines.push(`${indent}  pattern: ${q(f.pattern)}`);
  lines.push(`${indent}  show_in_form: ${f.show_in_form}`);
  lines.push(`${indent}  show_in_table: ${f.show_in_table}`);
  lines.push(`${indent}}`);
  return lines;
}

export function serializeOmd(config: OmdConfig): string {
  const out: string[] = [];

  if (config.meta) {
    out.push('@meta {');
    if (config.meta.title) out.push(`  title: ${q(config.meta.title)}`);
    if (config.meta.code) out.push(`  code: ${q(config.meta.code)}`);
    if (config.meta.icon) out.push(`  icon: ${q(config.meta.icon)}`);
    if (config.meta.category) out.push(`  category: ${q(config.meta.category)}`);
    out.push(`  schema_version: ${config.meta.schema_version}`);
    if (config.meta.description) out.push(`  description: ${q(config.meta.description)}`);
    out.push('}', '');
  }

  if (config.sub_pages) {
    out.push('@sub_pages {');
    out.push(`  page_field: ${q(config.sub_pages.page_field)}`);
    out.push(`  page_title_field: ${q(config.sub_pages.page_title_field)}`);
    out.push(`  page_store: ${q(config.sub_pages.page_store)}`);
    out.push(`  page_branch: ${q(config.sub_pages.page_branch)}`);
    out.push(`  allow_create_page: ${config.sub_pages.allow_create_page}`);
    out.push(`  allow_dynamic_fields: ${config.sub_pages.allow_dynamic_fields}`);
    if (config.sub_pages.stages.length > 0) {
      out.push(`  stages: ${qArr(config.sub_pages.stages)}`);
    }
    if (config.sub_pages.child_modules && config.sub_pages.child_modules.length > 0) {
      out.push(`  child_modules: ${qArr(config.sub_pages.child_modules)}`);
    }
    out.push('}', '');
  }

  if (config.tenancy) {
    out.push('@tenancy {');
    out.push(`  mode: ${q(config.tenancy.mode)}`);
    out.push(`  tenant_field: ${q(config.tenancy.tenant_field)}`);
    out.push(`  parent_rollup_roles: ${qArr(config.tenancy.parent_rollup_roles)}`);
    out.push('}', '');
  }

  out.push('@database {');
  out.push(`  branch: ${q(config.database.branch)}`);
  out.push(`  store: ${q(config.database.store)}`);
  out.push(`  primary_key: ${q(config.database.primary_key)}`);
  if (config.database.auto_id_format) {
    out.push(`  auto_id_format: ${q(config.database.auto_id_format)}`);
  }
  if (config.database.secondary_keys && config.database.secondary_keys.length > 0) {
    out.push(`  secondary_keys: ${qArr(config.database.secondary_keys)}`);
  }
  out.push('}', '');

  out.push('@access {');
  out.push(`  roles: ${qArr(config.access.roles)}`);
  out.push(`  screen_view: ${qArr(config.access.screen_view)}`);
  out.push(`  can_create: ${qArr(config.access.can_create)}`);
  out.push(`  can_edit: ${qArr(config.access.can_edit)}`);
  if (config.access.can_delete.length > 0) {
    out.push(`  can_delete: ${qArr(config.access.can_delete)}`);
  }
  if (config.access.row_scope) {
    out.push(`  row_scope: ${q(config.access.row_scope)}`);
  }
  out.push('}', '');

  out.push('@schema {');
  for (const f of config.schema) {
    out.push(...serializeField(f, '  '));
  }
  out.push('}', '');

  if (config.sub_schemas.length > 0) {
    out.push('@sub_schema {');
    for (const table of config.sub_schemas) {
      out.push(`  table ${q(table.name)} {`);
      out.push(`    label: ${q(table.label)}`);
      for (const f of table.fields) {
        out.push(...serializeField(f, '    '));
      }
      out.push('  }');
    }
    out.push('}', '');
  }

  if (config.correlations.length > 0) {
    out.push('@correlations {');
    for (const link of config.correlations) {
      out.push(`  link ${q(link.local_field)} {`);
      out.push(`    target_branch: ${q(link.target_branch)}`);
      out.push(`    target_store: ${q(link.target_store)}`);
      out.push(`    key_field: ${q(link.key_field)}`);
      out.push(`    display_field: ${q(link.display_field)}`);
      if (link.subtext_field) out.push(`    subtext_field: ${q(link.subtext_field)}`);
      if (link.filter) out.push(`    filter: ${q(link.filter)}`);
      if (link.auto_fill && Object.keys(link.auto_fill).length > 0) {
        out.push('    auto_fill {');
        for (const [k, v] of Object.entries(link.auto_fill)) {
          out.push(`      ${k}: ${q(v)}`);
        }
        out.push('    }');
      }
      out.push('  }');
    }
    out.push('}', '');
  }

  if (config.constraints.length > 0) {
    out.push('@constraints {');
    for (const c of config.constraints) {
      out.push(`  rule ${q(c.name)} {`);
      if (c.for_each) out.push(`    for_each: ${q(c.for_each)}`);
      if (c.on?.length) out.push(`    on: ${qArr(c.on)}`);
      out.push(`    when: ${q(c.when)}`);
      out.push(`    error_message: ${q(c.error_message)}`);
      out.push('  }');
    }
    out.push('}', '');
  }

  if (config.workflow) {
    out.push('@workflow {');
    out.push(`  state_field: ${q(config.workflow.state_field)}`);
    if (config.workflow.initial) {
      out.push(`  initial: ${q(config.workflow.initial)}`);
    }
    if (config.workflow.lock_editing_in.length > 0) {
      out.push(`  lock_editing_in: ${qArr(config.workflow.lock_editing_in)}`);
    }
    if (config.workflow.editable_when_locked?.length) {
      out.push(`  editable_when_locked: ${qArr(config.workflow.editable_when_locked)}`);
    }
    for (const tr of config.workflow.transitions) {
      out.push(`  transition ${q(tr.name)} {`);
      out.push(`    from: ${tr.from.length === 1 ? q(tr.from[0]) : qArr(tr.from)}`);
      out.push(`    to: ${q(tr.to)}`);
      out.push(`    label: ${q(tr.label)}`);
      out.push(`    allowed_roles: ${qArr(tr.allowed_roles)}`);
      if (tr.requires?.length) out.push(`    requires: ${qArr(tr.requires)}`);
      if (tr.not_by_creator) out.push('    not_by_creator: true');
      out.push('  }');
    }
    out.push('}', '');
  }

  if (config.governance) {
    out.push('@governance {');
    out.push(`  tracked_fields: ${qArr(config.governance.tracked_fields)}`);
    out.push(`  require_reason: ${config.governance.require_reason}`);
    out.push(`  approver_roles: ${qArr(config.governance.approver_roles)}`);
    out.push('}', '');
  }

  if (config.sla_timers.length > 0) {
    out.push('@sla_timers {');
    for (const t of config.sla_timers) {
      out.push(`  timer ${q(t.name)} {`);
      out.push(`    start_when: ${q(t.start_when)}`);
      out.push(`    stop_when: ${q(t.stop_when)}`);
      out.push(`    max_duration: ${q(t.max_duration)}`);
      out.push(`    escalate_to: ${q(t.escalate_to)}`);
      out.push('  }');
    }
    out.push('}', '');
  }

  if (config.automations.length > 0) {
    out.push('@automation {');
    for (const item of config.automations as AutomationItem[]) {
      if (item.kind === 'trigger') {
        out.push(`  trigger ${q(item.name)} {`);
        out.push(`    on: ${q(item.on)}`);
        if (item.when) out.push(`    when: ${q(item.when)}`);
        if (item.for_each) out.push(`    for_each: ${q(item.for_each)}`);
        out.push(`    target_branch: ${q(item.target_branch)}`);
        out.push(`    target_store: ${q(item.target_store)}`);
        out.push(`    match_key: ${q(item.match_key)}`);
        out.push(`    action: ${q(item.action)}`);
        out.push(`    target_field: ${q(item.target_field)}`);
        out.push(`    by_value: ${q(item.by_value)}`);
        out.push('  }');
      } else {
        out.push(`  rule ${q(item.name)} {`);
        out.push(`    on: ${q(item.on)}`);
        out.push(`    when: ${q(item.when)}`);
        out.push(`    set_field: ${q(item.set_field)}`);
        out.push(`    to_value: ${formatPrimitive(item.to_value)}`);
        out.push('  }');
      }
    }
    out.push('}', '');
  }

  if (config.views.length > 0 || config.views_meta) {
    out.push('@views {');
    for (const kpi of config.views) {
      out.push(`  kpi ${q(kpi.title)} {`);
      out.push(`    aggregate: ${q(kpi.aggregate)}`);
      if (kpi.unit) out.push(`    unit: ${q(kpi.unit)}`);
      if (kpi.filter) out.push(`    filter: ${q(kpi.filter)}`);
      out.push('  }');
    }
    if (config.views_meta?.default_sort) {
      out.push(`  default_sort: ${q(config.views_meta.default_sort)}`);
    }
    if (config.views_meta?.exports && config.views_meta.exports.length > 0) {
      out.push(`  exports: ${qArr(config.views_meta.exports)}`);
    }
    if (config.views_meta?.export_roles && config.views_meta.export_roles.length > 0) {
      out.push(`  export_roles: ${qArr(config.views_meta.export_roles)}`);
    }
    out.push('}');
  }

  return out.join('\n').trimEnd() + '\n';
}

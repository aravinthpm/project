import { parseOmd } from '../omd/parser';
import { serializeOmd } from '../omd/serializer';
import { DbFieldType, FieldSchema, OmdConfig, UiInputType } from '../omd/types';

export type MigrationStorageMode =
  | 'shared_branch'
  | 'isolated_branches'
  | 'sub_pages';

export interface ExcelMigrationOptions {
  sheetName: string;
  moduleTitle: string;
  storageMode: MigrationStorageMode;
  sharedBranchName?: string;
  subPageColumn?: string;
  rows: Record<string, unknown>[];
}

export interface GeneratedOmdMigration {
  title: string;
  filename: string;
  code: string;
  branch: string;
  store: string;
  source: string;
  config: OmdConfig;
  mappedRows: Record<string, unknown>[];
}

function slugify(raw: string): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '') || 'imported_data'
  );
}

function inferFieldType(
  colName: string,
  values: unknown[],
): { db_type: DbFieldType; ui_input: UiInputType; options?: string[] } {
  const nonEmpty = values.filter(
    (v) => v !== null && v !== undefined && String(v).trim() !== '',
  );
  const lower = colName.toLowerCase();

  if (lower.includes('date') || lower === 'timestamp') {
    return { db_type: 'date', ui_input: 'date_picker' };
  }

  const allNumeric =
    nonEmpty.length > 0 &&
    nonEmpty.every((v) => !Number.isNaN(Number(String(v).replace(/[₹,]/g, ''))));

  if (allNumeric) {
    if (
      lower.includes('amount') ||
      lower.includes('price') ||
      lower.includes('cost') ||
      lower.includes('inr') ||
      lower.includes('budget') ||
      lower.includes('total') ||
      lower.includes('rate')
    ) {
      return { db_type: 'currency', ui_input: 'currency_box' };
    }
    const allInts = nonEmpty.every((v) =>
      Number.isInteger(Number(String(v).replace(/[₹,]/g, ''))),
    );
    return allInts
      ? { db_type: 'integer', ui_input: 'number_box' }
      : { db_type: 'float', ui_input: 'number_box' };
  }

  const uniqueStrs = Array.from(new Set(nonEmpty.map((v) => String(v).trim())));
  if (
    uniqueStrs.length >= 2 &&
    uniqueStrs.length <= 6 &&
    nonEmpty.length >= 3 &&
    uniqueStrs.every((s) => s.length <= 24)
  ) {
    return {
      db_type: 'enum',
      ui_input: uniqueStrs.length <= 3 ? 'segmented_buttons' : 'dropdown',
      options: uniqueStrs,
    };
  }

  if (uniqueStrs.some((s) => s.length > 60)) {
    return { db_type: 'text', ui_input: 'textarea' };
  }

  return { db_type: 'string', ui_input: 'text_box' };
}

export function generateOmdFromSpreadsheet(
  opts: ExcelMigrationOptions,
): GeneratedOmdMigration {
  const slug = slugify(opts.moduleTitle || opts.sheetName);
  const branch =
    opts.storageMode === 'shared_branch'
      ? slugify(opts.sharedBranchName || 'migrated_workspace_branch')
      : `${slug}_branch`;
  const store = `${slug}_records`;
  const code = slug
    .replace(/[^a-z0-9]/gi, '')
    .slice(0, 2)
    .toUpperCase()
    .padEnd(2, 'X');

  const rawHeaders =
    opts.rows.length > 0 ? Object.keys(opts.rows[0]) : ['title', 'value'];

  const headerToFieldKey = new Map<string, string>();
  const fields: FieldSchema[] = [];

  // Always provide an explicit Primary Key
  const pkField = 'record_id';
  fields.push({
    name: pkField,
    label: 'Record ID',
    db_type: 'string',
    ui_input: 'readonly_badge',
    show_in_form: true,
    show_in_table: true,
  });

  for (const h of rawHeaders) {
    let key = slugify(h);
    if (key === pkField) key = `${key}_ext`;
    headerToFieldKey.set(h, key);

    const sampleVals = opts.rows.map((r) => r[h]);
    const inferred = inferFieldType(h, sampleVals);

    fields.push({
      name: key,
      label: h.trim() || key,
      db_type: inferred.db_type,
      ui_input: inferred.ui_input,
      options: inferred.options,
      suggest_from_history: inferred.db_type === 'string',
      show_in_form: true,
      show_in_table: fields.length < 9,
    });
  }

  const firstNumeric = fields.find(
    (f) =>
      f.db_type === 'currency' || f.db_type === 'integer' || f.db_type === 'float',
  );

  const subPageColKey = opts.subPageColumn
    ? headerToFieldKey.get(opts.subPageColumn) ?? slugify(opts.subPageColumn)
    : undefined;

  const config: OmdConfig = {
    meta: {
      title: opts.moduleTitle || opts.sheetName,
      code,
      icon: 'FileSpreadsheet',
      category: 'Migrated Data',
      schema_version: 1,
      description: `Auto-generated .omd from Excel/CSV (${opts.storageMode})`,
    },
    ...(opts.storageMode === 'sub_pages' && subPageColKey
      ? {
          sub_pages: {
            page_field: subPageColKey,
            page_title_field: subPageColKey,
            page_store: store,
            page_branch: branch,
            allow_create_page: true,
            allow_dynamic_fields: true,
            stages: [],
          },
        }
      : {}),
    database: {
      branch,
      store,
      primary_key: pkField,
      auto_id_format: `${code}-2026-{SEQ:4}`,
    },
    access: {
      roles: ['admin', 'owner', 'floor_supervisor', 'outlet_manager', 'event_lead'],
      screen_view: ['admin', 'owner', 'floor_supervisor', 'outlet_manager', 'event_lead'],
      can_create: ['admin', 'owner', 'floor_supervisor', 'outlet_manager', 'event_lead'],
      can_edit: ['admin', 'owner'],
      can_delete: ['admin'],
    },
    schema: fields,
    sub_schemas: [],
    correlations: [],
    constraints: [],
    sla_timers: [],
    automations: [],
    views: [
      {
        title: 'Total Records',
        aggregate: `COUNT(${pkField})`,
      },
      ...(firstNumeric
        ? [
            {
              title: `Total ${firstNumeric.label}`,
              aggregate: `SUM(${firstNumeric.name})`,
              unit: firstNumeric.db_type === 'currency' ? '₹' : undefined,
            },
          ]
        : []),
    ],
    views_meta: {
      kpis: [],
      default_sort: `${pkField} desc`,
      exports: ['csv', 'json', 'tally_xml'],
    },
  };

  const source = serializeOmd(config);
  const verified = parseOmd(source);
  const finalConfig = verified.ok ? verified.config : config;

  const mappedRows = opts.rows.map((raw) => {
    const rec: Record<string, unknown> = {};
    for (const [h, key] of headerToFieldKey.entries()) {
      let val = raw[h];
      const fieldDef = fields.find((f) => f.name === key);
      if (
        fieldDef &&
        (fieldDef.db_type === 'integer' ||
          fieldDef.db_type === 'float' ||
          fieldDef.db_type === 'currency') &&
        val !== '' &&
        val !== null &&
        val !== undefined
      ) {
        const num = Number(String(val).replace(/[₹,]/g, ''));
        if (!Number.isNaN(num)) val = num;
      }
      rec[key] = val;
    }
    return rec;
  });

  return {
    title: opts.moduleTitle || opts.sheetName,
    filename: `${slug}.omd`,
    code,
    branch,
    store,
    source,
    config: finalConfig,
    mappedRows,
  };
}

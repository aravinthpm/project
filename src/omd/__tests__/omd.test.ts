import { describe, expect, it } from 'vitest';
import {
  CL_BATCH_LOG_OMD,
  CL_EXPENSES_OMD,
  CL_MACHINES_OMD,
  DAILY_BATCH_LOG_OMD,
  DEFAULT_MODULES,
  MACHINES_OMD,
  OUTLET_SALES_OMD,
} from '../../db/seedData';
import { generateOmdFromSpreadsheet } from '../../utils/excelToOmd';
import { parseMultiLineNotebook, parseQuickCaptureLine } from '../../utils/quickCapture';
import { generateTallyXml } from '../../utils/tallyExport';
import {
  computeRecordFields,
  evaluateAlertIf,
  evaluateExpression,
  evaluateFilter,
  evaluateKpi,
  evaluateNumericFormula,
  evaluateSlaStatus,
  maskValueIfRestricted,
} from '../evaluator';
import { parseOmd } from '../parser';
import { serializeOmd } from '../serializer';

describe('.omd v4 14-block parser & serializer (Apex + ni-msme Clusters)', () => {
  it('parses all 20 seeded operational modules across both companies cleanly', () => {
    expect(DEFAULT_MODULES).toHaveLength(20);
    for (const mod of DEFAULT_MODULES) {
      const parsed = parseOmd(mod.source);
      expect(parsed.ok, `Failed parsing ${mod.filename}`).toBe(true);
    }

    const machines = parseOmd(MACHINES_OMD);
    expect(machines.ok).toBe(true);
    if (machines.ok) {
      expect(machines.config.database.primary_key).toBe('machine_uid');
      expect(machines.config.database.secondary_keys).toEqual([
        'machine_code',
        'asset_serial_no',
      ]);
      const nameField = machines.config.schema.find((f) => f.name === 'machine_name');
      const statusField = machines.config.schema.find((f) => f.name === 'status');
      expect(nameField?.tier).toBe('static');
      expect(statusField?.tier).toBe('dynamic');
    }

    const clMachines = parseOmd(CL_MACHINES_OMD);
    expect(clMachines.ok).toBe(true);
    if (clMachines.ok) {
      expect(clMachines.config.tenancy?.mode).toBe('strict_wall');
      expect(clMachines.config.tenancy?.tenant_field).toBe('cluster_id');
      expect(clMachines.config.tenancy?.parent_rollup_roles).toEqual(['admin']);
    }
  });

  it('round-trips tier (static/dynamic), datetime, @sub_pages, and secondary_keys cleanly through serializeOmd', () => {
    const machInitial = parseOmd(CL_MACHINES_OMD);
    const salesInitial = parseOmd(OUTLET_SALES_OMD);
    expect(machInitial.ok && salesInitial.ok).toBe(true);
    if (!machInitial.ok || !salesInitial.ok) return;

    const reparsedMach = parseOmd(serializeOmd(machInitial.config));
    const reparsedSales = parseOmd(serializeOmd(salesInitial.config));
    expect(reparsedMach.ok && reparsedSales.ok).toBe(true);
    if (reparsedMach.ok && reparsedSales.ok) {
      expect(reparsedMach.config.database.secondary_keys).toEqual(['machine_code']);
      expect(reparsedMach.config.schema.find((f) => f.name === 'machine_name')?.tier).toBe(
        'static',
      );
      expect(reparsedSales.config.schema.find((f) => f.name === 'paid_at')?.db_type).toBe(
        'datetime',
      );
      expect(reparsedSales.config.schema.find((f) => f.name === 'paid_at')?.ui_input).toBe(
        'datetime_picker',
      );
    }
  });

  it('returns clear errors on malformed .omd', () => {
    const invalid = `@schema { field "a" { label: "A" db_type: "unknown_type" ui_input: "text_box" } }`;
    const result = parseOmd(invalid);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.length).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('.omd v4 Quick Capture, Multi-Line Notebook & Excel-to-.omd Generator', () => {
  it('parses natural 1-line Quick Capture & multi-line paper notebook for factories and clusters', () => {
    const batchCfg = parseOmd(DAILY_BATCH_LOG_OMD);
    expect(batchCfg.ok).toBe(true);
    if (batchCfg.ok) {
      const qc = parseQuickCaptureLine('CH-01 RM-001 50kg 4880pcs', batchCfg.config);
      expect(qc?.draft.machine_code).toBe('CH-01');
      expect(qc?.draft.material_sku).toBe('RM-001');
      expect(qc?.draft.qty_issued_kg).toBe(50);
      expect(qc?.draft.good_output_pcs).toBe(4880);
    }

    const clBatchCfg = parseOmd(CL_BATCH_LOG_OMD);
    expect(clBatchCfg.ok).toBe(true);
    if (clBatchCfg.ok) {
      const drafts = parseMultiLineNotebook(
        'LOOM-01 CRM-001 12kg 24pcs\nPMB-01 CRM-003 18kg 45pcs',
        clBatchCfg.config,
      );
      expect(drafts).toHaveLength(2);
      expect(drafts[0].machine_code).toBe('LOOM-01');
      expect(drafts[0].qty_issued_kg).toBe(12);
      expect(drafts[1].machine_code).toBe('PMB-01');
      expect(drafts[1].good_output_pcs).toBe(45);
    }

    const expCfg = parseOmd(CL_EXPENSES_OMD);
    expect(expCfg.ok).toBe(true);
    if (expCfg.ok) {
      const expQc = parseQuickCaptureLine('2400 Electricity bill Nov', expCfg.config);
      expect(expQc?.draft.amount_inr).toBe(2400);
    }
  });

  it('generates valid .omd schemas from spreadsheets in shared, isolated, and sub_pages modes', () => {
    const rows = [
      { Campaign: 'Diwali_2026', Lead: 'Suresh', Spend_INR: 15000, Date: '2026-12-01' },
      { Campaign: 'EV_Expo', Lead: 'Meera', Spend_INR: 28000, Date: '2026-12-04' },
    ];

    const isolated = generateOmdFromSpreadsheet({
      sheetName: 'Campaigns',
      moduleTitle: 'Campaigns',
      storageMode: 'isolated_branches',
      rows,
    });
    expect(isolated.branch).toBe('campaigns_branch');
    expect(parseOmd(isolated.source).ok).toBe(true);

    const shared = generateOmdFromSpreadsheet({
      sheetName: 'Campaigns',
      moduleTitle: 'Campaigns',
      storageMode: 'shared_branch',
      sharedBranchName: 'marketing_hub_branch',
      rows,
    });
    expect(shared.branch).toBe('marketing_hub_branch');

    const subPaged = generateOmdFromSpreadsheet({
      sheetName: 'Campaigns',
      moduleTitle: 'Campaigns',
      storageMode: 'sub_pages',
      subPageColumn: 'Campaign',
      rows,
    });
    const parsedSub = parseOmd(subPaged.source);
    expect(parsedSub.ok).toBe(true);
    if (parsedSub.ok) {
      expect(parsedSub.config.sub_pages?.page_field).toBe('campaign');
    }
  });
});

describe('.omd evaluator, sub_schema, constraints, masking, SLA & Tally XML', () => {
  it('computes live scrap_pct formula and triggers alert_if > 5.0', () => {
    const formula = '((qty_issued_kg - good_output_pcs * unit_weight_kg) / qty_issued_kg) * 100';
    const lowScrap = evaluateNumericFormula(
      formula,
      { qty_issued_kg: 50, good_output_pcs: 2440, unit_weight_kg: 0.02 },
      2,
    );
    expect(lowScrap).toBe(2.4);
    expect(evaluateAlertIf('> 5.0', lowScrap, {})).toBe(false);

    const highScrap = evaluateNumericFormula(
      formula,
      { qty_issued_kg: 40, good_output_pcs: 1840, unit_weight_kg: 0.02 },
      2,
    );
    expect(highScrap).toBe(8);
    expect(evaluateAlertIf('> 5.0', highScrap, {})).toBe(true);
  });

  it('computes Outlet Sales formulas and @sub_schema SUM rollup cleanly', () => {
    const parsed = parseOmd(OUTLET_SALES_OMD);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const row = computeRecordFields(
      parsed.config.schema,
      {
        order_id: 'INV-1',
        outlet_id: 'OUTLET-A',
        fg_sku: 'FG-001',
        customer_name: 'Bharat Auto',
        qty_pcs: 100,
        unit_price_inr: 6.5,
        gst_rate_pct: 18,
        supply_type: 'Intra_State',
      },
      parsed.config.sub_schemas,
    );
    expect(row.taxable_value_inr).toBe(650);
    expect(row.cgst_inr).toBe(58.5);
    expect(row.igst_inr).toBeNull();
    expect(row.order_total_inr).toBe(767);

    const subSchemaSample = `
@database { branch: "b" store: "s" primary_key: "id" }
@access { roles: ["admin"] screen_view: ["admin"] can_create: ["admin"] can_edit: ["admin"] can_delete: ["admin"] }
@schema {
  field "id" { label: "ID" db_type: "string" ui_input: "text_box" }
  field "total" { label: "Total" db_type: "computed_currency" ui_input: "live_formula_pill" formula: "SUM(items.line_total)" precision: 2 }
}
@sub_schema {
  table "items" {
    label: "Items"
    field "qty" { label: "Qty" db_type: "integer" ui_input: "number_box" }
    field "rate" { label: "Rate" db_type: "currency" ui_input: "currency_box" }
    field "line_total" { label: "Total" db_type: "computed_currency" ui_input: "live_formula_pill" formula: "qty * rate" precision: 2 }
  }
}`;
    const subParsed = parseOmd(subSchemaSample);
    expect(subParsed.ok).toBe(true);
    if (!subParsed.ok) return;
    const subComputed = computeRecordFields(
      subParsed.config.schema,
      {
        id: 'INV-SUB',
        items: [
          { qty: 100, rate: 5 },
          { qty: 200, rate: 2.5 },
        ],
      },
      subParsed.config.sub_schemas,
    );
    expect(subComputed.total).toBe(1000);
  });

  it('evaluates lookup.* constraints, mask_unless, SLA timers, KPIs & Tally XML', () => {
    const blocked = evaluateFilter(
      "lookup.machine_code.status != 'Operational'",
      { machine_code: 'CG-02' },
      { machine_code: 'CG-02' },
      undefined,
      { machine_code: { status: 'Busy' } },
    );
    expect(blocked).toBe(true);

    const batchParsed = parseOmd(DAILY_BATCH_LOG_OMD);
    expect(batchParsed.ok).toBe(true);
    if (!batchParsed.ok) return;

    const phoneField = {
      name: 'supervisor_phone',
      label: 'Supervisor Phone',
      db_type: 'string' as const,
      ui_input: 'text_box' as const,
      mask_unless: ['owner'],
      show_in_form: true,
      show_in_table: true,
    };
    expect(maskValueIfRestricted(phoneField, '+91-98220-44821', 'floor_supervisor').masked).toBe(true);
    expect(maskValueIfRestricted(phoneField, '+91-98220-44821', 'owner').masked).toBe(false);

    const now = Date.now();
    const sla = evaluateSlaStatus(
      batchParsed.config.sla_timers,
      {
        status: 'QC_Hold',
        _sla_started_at: { qc_resolution_sla: now - 3 * 3600_000 },
      },
      now,
    );
    expect(sla[0].active).toBe(true);
    expect(sla[0].breached).toBe(true);

    expect(
      evaluateExpression(
        'this.qty_issued_kg',
        { qty_issued_kg: 45 },
        { qty_issued_kg: 45 },
      ),
    ).toBe(45);

    const salesParsed = parseOmd(OUTLET_SALES_OMD);
    expect(salesParsed.ok).toBe(true);
    if (!salesParsed.ok) return;

    const row = computeRecordFields(
      salesParsed.config.schema,
      {
        order_id: 'INV-2026-0001',
        outlet_id: 'OUTLET-A',
        fg_sku: 'FG-001',
        order_date: '2026-12-06',
        customer_name: 'Bharat Auto Components',
        qty_pcs: 2500,
        unit_price_inr: 6.5,
        status: 'Invoiced',
      },
      salesParsed.config.sub_schemas,
    );

    expect(evaluateKpi(salesParsed.config.views[0], [row]).value).toBe(16250);

    const xml = generateTallyXml(salesParsed.config, [row]);
    expect(xml).toContain('<VOUCHER VCHTYPE="Sales" ACTION="Create">');
    expect(xml).toContain('<COSTCENTRENAME>OUTLET-A</COSTCENTRENAME>');
    expect(xml).toContain('<STOCKITEMNAME>FG-001</STOCKITEMNAME>');
  });
});

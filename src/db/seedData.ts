import { RecordData } from '../omd/evaluator';
import { parseOmd } from '../omd/parser';
import {
  AssetHistoryEvent,
  GovernanceRequest,
  OmdModuleRecord,
  OperationalComment,
  StaticChangeRecord,
  WorkflowPhaseTemplate,
} from '../omd/types';
import { branchManager } from './branchManager';

const nowMs = Date.now();
const isoAgo = (minutes: number) => new Date(nowMs - minutes * 60_000).toISOString();
const isoAhead = (minutes: number) => new Date(nowMs + minutes * 60_000).toISOString();

// =========================================================================
// WORKSPACE 1: APEX PRECISION FASTENERS (7 Connected Operational Modules)
// =========================================================================

export const DAILY_BATCH_LOG_OMD = `@meta {
  title: "Daily Batch Log"
  code: "BL"
  icon: "Factory"
  category: "Production"
  schema_version: 6
  description: "Time-stamped fastener batches: material issued by coil lot (heat no.), busy-machine lock & FG output sync"
}

@tenancy {
  mode: "strict_wall"
  tenant_field: "outlet_id"
  parent_rollup_roles: ["admin", "owner"]
}

@database {
  branch: "production_branch"
  store: "batch_logs"
  primary_key: "batch_id"
  auto_id_format: "BTH-{YYYY}-{SEQ:4}"
}

@access {
  roles: ["admin", "owner", "floor_supervisor"]
  screen_view: ["admin", "owner", "floor_supervisor"]
  can_create: ["admin", "owner", "floor_supervisor"]
  can_edit: ["admin", "owner"]
  can_delete: ["admin"]
}

@schema {
  field "batch_id" {
    label: "Batch ID"
    db_type: "string"
    ui_input: "readonly_badge"
    tier: "dynamic"
    show_in_form: true
    show_in_table: true
  }
  field "outlet_id" {
    label: "Plant / Outlet"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "static"
    options: ["OUTLET-A", "OUTLET-B"]
    default: "OUTLET-A"
    visible_to: ["admin", "owner"]
    show_in_form: true
    show_in_table: true
  }
  field "machine_code" {
    label: "Machine Key"
    db_type: "foreign_key"
    ui_input: "searchable_dropdown"
    tier: "dynamic"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "machine_name_snapshot" {
    label: "Machine & Bay (Static)"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    placeholder: "Auto-filled from machine key"
    show_in_form: true
    show_in_table: false
  }
  field "material_sku" {
    label: "Materials"
    db_type: "string"
    ui_input: "readonly_badge"
    tier: "dynamic"
    show_in_form: false
    show_in_table: true
  }
  field "fg_sku" {
    label: "Target Finished Good"
    db_type: "foreign_key"
    ui_input: "searchable_dropdown"
    tier: "dynamic"
    show_in_form: true
    show_in_table: true
  }
  field "qty_issued_kg" {
    label: "Total Raw Issued (kg)"
    db_type: "computed_float"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    formula: "SUM(materials.qty_kg)"
    compute_when: "COUNT(materials) > 0"
    show_in_form: true
    show_in_table: true
  }
  field "unit_weight_kg" {
    label: "Std Material / pc (kg)"
    db_type: "float"
    precision: 3
    ui_input: "number_box"
    tier: "static"
    readonly: true
    show_in_form: false
    show_in_table: true
  }
  field "good_output_pcs" {
    label: "Good Output (pcs)"
    db_type: "integer"
    ui_input: "number_box"
    tier: "dynamic"
    min: 1
    visible_when: "status != 'Running'"
    show_in_form: true
    show_in_table: true
  }
  field "scrap_pct" {
    label: "Scrap %"
    db_type: "computed_float"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    formula: "((qty_issued_kg - good_output_pcs * unit_weight_kg) / qty_issued_kg) * 100"
    compute_when: "good_output_pcs > 0 && unit_weight_kg > 0"
    precision: 2
    alert_if: "> 5.0"
    show_in_form: true
    show_in_table: true
  }
  field "unit_cost_inr" {
    label: "Avg Material Rate / kg (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "static"
    formula: "SUM(materials.line_cost_inr) / SUM(materials.qty_kg)"
    compute_when: "SUM(materials.line_cost_inr) > 0"
    visible_to: ["admin", "owner"]
    show_in_form: true
    show_in_table: true
  }
  field "started_at" {
    label: "Started At"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    show_in_form: false
    show_in_table: true
  }
  field "completed_at" {
    label: "Completed At"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    show_in_form: false
    show_in_table: true
  }
  field "run_hours" {
    label: "Machine Hours"
    db_type: "float"
    ui_input: "number_box"
    tier: "dynamic"
    show_in_form: false
    show_in_table: true
  }
  field "operator_notes" {
    label: "Floor Notes"
    db_type: "text"
    ui_input: "text_box"
    tier: "dynamic"
    placeholder: "e.g., SS-304 M8x30 hex flange run"
    suggest_from_history: true
    show_in_form: true
    show_in_table: false
  }
  field "status" {
    label: "Batch Status"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "dynamic"
    options: ["Running", "QC_Hold", "Completed"]
    default: "Running"
    show_in_form: true
    show_in_table: true
  }
}

@sub_schema {
  table "materials" {
    label: "Raw Materials Used"
    field "material_sku" {
      label: "Raw Material"
      db_type: "foreign_key"
      ui_input: "searchable_dropdown"
      show_in_form: true
      show_in_table: true
    }
    field "qty_kg" {
      label: "Qty (kg)"
      db_type: "float"
      ui_input: "number_box"
      min: 0.1
      show_in_form: true
      show_in_table: true
    }
    field "rate_inr" {
      label: "Rate / kg (₹)"
      db_type: "currency"
      ui_input: "currency_box"
      visible_to: ["admin", "owner"]
      show_in_form: true
      show_in_table: true
    }
    field "line_cost_inr" {
      label: "Line Cost (₹)"
      db_type: "computed_currency"
      ui_input: "live_formula_pill"
      formula: "qty_kg * rate_inr"
      visible_to: ["admin", "owner"]
      show_in_form: true
      show_in_table: true
    }
    field "lot_po_id" {
      label: "Coil Lot (PO)"
      db_type: "foreign_key"
      ui_input: "searchable_dropdown"
      show_in_form: true
      show_in_table: true
    }
    field "heat_lot_no" {
      label: "Heat / Lot No."
      db_type: "string"
      ui_input: "text_box"
      readonly: true
      show_in_form: true
      show_in_table: true
    }
  }
}

@correlations {
  link "machine_code" {
    target_branch: "maintenance_branch"
    target_store: "machines"
    key_field: "machine_code"
    display_field: "machine_name"
    subtext_field: "line_zone"
    filter: "status == 'Operational'"
    auto_fill {
      machine_name_snapshot: "machine_name"
    }
  }
  link "materials.material_sku" {
    target_branch: "inventory_branch"
    target_store: "raw_materials"
    key_field: "sku_code"
    display_field: "material_name"
    subtext_field: "available_stock_kg"
    filter: "available_stock_kg > 0"
    auto_fill {
      rate_inr: "cost_per_kg_inr"
    }
  }
  link "materials.lot_po_id" {
    target_branch: "po_branch"
    target_store: "purchase_orders"
    key_field: "po_id"
    display_field: "heat_lot_no"
    subtext_field: "supplier_name"
    filter: "po_status == 'Received' && material_sku == this.material_sku"
    auto_fill {
      heat_lot_no: "heat_lot_no"
    }
  }
  link "fg_sku" {
    target_branch: "fg_branch"
    target_store: "finished_goods"
    key_field: "fg_sku"
    display_field: "item_name"
    subtext_field: "available_pcs"
    auto_fill {
      unit_weight_kg: "unit_weight_kg"
    }
  }
}

@constraints {
  rule "prevent_busy_machine" {
    on: ["create"]
    when: "lookup.machine_code.status != 'Operational'"
    error_message: "Selected machine is Busy or in Maintenance. Complete its active batch first."
  }
  rule "prevent_stock_overdraw" {
    on: ["create"]
    for_each: "materials"
    when: "this.qty_kg > lookup.material_sku.available_stock_kg"
    error_message: "Cannot issue more raw material (kg) than available in inventory."
  }
  rule "fg_required_to_complete" {
    on: ["complete_batch", "accept_qc"]
    when: "!this.fg_sku"
    error_message: "Pick the finished good this batch makes before completing it, or the output has nowhere to go."
  }
  rule "output_within_material" {
    on: ["complete_batch", "accept_qc", "update"]
    when: "this.scrap_pct < 0"
    error_message: "Good output is more than the issued material can make at the standard weight per piece. Recount, or fix the FG standard."
  }
  rule "lot_matches_material" {
    for_each: "materials"
    when: "this.lot_po_id && lookup.lot_po_id.material_sku != this.material_sku"
    error_message: "That coil lot (PO) is a delivery of a different raw material. Pick a lot of the same material."
  }
  rule "lot_required_to_complete" {
    on: ["complete_batch", "accept_qc"]
    for_each: "materials"
    when: "!this.lot_po_id"
    error_message: "Record the coil lot (PO / heat no.) on every material line before completing: it is how a complaint is traced back to the steel. Edit the batch in Daily Batch Log to add it."
  }
}

@workflow {
  state_field: "status"
  initial: "Running"
  lock_editing_in: ["Completed"]
  transition "flag_qc_hold" {
    from: "Running"
    to: "QC_Hold"
    label: "Hold for QC"
    allowed_roles: ["admin", "owner", "floor_supervisor"]
  }
  transition "release_qc_hold" {
    from: "QC_Hold"
    to: "Running"
    label: "Resume Run"
    allowed_roles: ["admin", "owner"]
  }
  transition "complete_batch" {
    from: ["Running"]
    to: "Completed"
    label: "Complete & Stock FG"
    allowed_roles: ["admin", "owner", "floor_supervisor"]
    requires: ["good_output_pcs"]
  }
  transition "accept_qc" {
    from: ["QC_Hold"]
    to: "Completed"
    label: "QC Accept & Stock FG"
    allowed_roles: ["admin", "owner"]
    requires: ["good_output_pcs"]
  }
}

@governance {
  tracked_fields: ["good_output_pcs", "qty_issued_kg", "unit_cost_inr"]
  require_reason: true
  approver_roles: ["admin", "owner"]
}

@sla_timers {
  timer "qc_resolution_sla" {
    start_when: "status == 'QC_Hold'"
    stop_when: "status == 'Completed'"
    max_duration: "2h"
    escalate_to: "owner"
  }
}

@automation {
  trigger "deduct_raw_material" {
    on: "record_created"
    for_each: "materials"
    target_branch: "inventory_branch"
    target_store: "raw_materials"
    match_key: "sku_code == this.material_sku"
    action: "decrement"
    target_field: "available_stock_kg"
    by_value: "this.qty_kg"
  }
  trigger "log_machine_runtime" {
    on: "state_changed"
    when: "this.status == 'Completed'"
    target_branch: "maintenance_branch"
    target_store: "machines"
    match_key: "machine_code == this.machine_code"
    action: "increment"
    target_field: "total_run_hours"
    by_value: "this.run_hours"
  }
  trigger "lock_machine_busy" {
    on: "record_created"
    when: "this.status == 'Running'"
    target_branch: "maintenance_branch"
    target_store: "machines"
    match_key: "machine_code == this.machine_code"
    action: "set"
    target_field: "status"
    by_value: "'Busy'"
  }
  trigger "release_machine_idle" {
    on: "state_changed"
    when: "this.status == 'Completed'"
    target_branch: "maintenance_branch"
    target_store: "machines"
    match_key: "machine_code == this.machine_code"
    action: "set"
    target_field: "status"
    by_value: "'Operational'"
  }
  trigger "credit_finished_goods" {
    on: "state_changed"
    when: "this.status == 'Completed'"
    target_branch: "fg_branch"
    target_store: "finished_goods"
    match_key: "fg_sku == this.fg_sku"
    action: "increment"
    target_field: "available_pcs"
    by_value: "this.good_output_pcs"
  }
  rule "auto_qc_hold" {
    on: "before_save"
    when: "this.scrap_pct > 5.0"
    set_field: "status"
    to_value: "QC_Hold"
  }
}

@views {
  kpi "Good Output" {
    aggregate: "SUM(good_output_pcs)"
    unit: "pcs"
  }
  kpi "Average Scrap Rate" {
    aggregate: "AVG(scrap_pct)"
    unit: "%"
  }
  kpi "Batches in QC Hold" {
    aggregate: "COUNT(batch_id)"
    filter: "status == 'QC_Hold'"
  }
  default_sort: "batch_id desc"
  exports: ["csv", "json"]
}`;

export const MACHINES_OMD = `@meta {
  title: "Machines & Asset Ledger"
  code: "MC"
  icon: "Cpu"
  category: "Assets & Maintenance"
  schema_version: 4
  description: "Static asset specs vs dynamic runtime/maintenance timestamps with full diagnostic asset logs"
}

@database {
  branch: "maintenance_branch"
  store: "machines"
  primary_key: "machine_uid"
  auto_id_format: "MCH-INT-{SEQ:4}"
  secondary_keys: ["machine_code", "asset_serial_no"]
}

@access {
  roles: ["admin", "owner", "floor_supervisor"]
  screen_view: ["admin", "owner", "floor_supervisor"]
  can_create: ["admin", "owner"]
  can_edit: ["admin", "owner", "floor_supervisor"]
  can_delete: ["admin"]
}

@schema {
  field "machine_uid" {
    label: "System PK"
    db_type: "string"
    ui_input: "readonly_badge"
    tier: "static"
    show_in_form: true
    show_in_table: true
  }
  field "machine_code" {
    label: "Machine Key (SK)"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    placeholder: "e.g., CH-01"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "asset_serial_no" {
    label: "OEM Serial No (SK)"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    required: true
    show_in_form: true
    show_in_table: false
  }
  field "machine_name" {
    label: "Machine Name"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "line_zone" {
    label: "Bay / Place"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "static"
    options: ["Bay_A_Forming", "Bay_B_Threading", "Bay_C_Finishing", "Bay_D_Heat_Treat"]
    default: "Bay_A_Forming"
    show_in_form: true
    show_in_table: true
  }
  field "hourly_power_cost_inr" {
    label: "Power Cost / Hr (₹)"
    db_type: "currency"
    ui_input: "currency_box"
    tier: "static"
    default: 320
    visible_to: ["admin", "owner"]
    show_in_form: true
    show_in_table: true
  }
  field "status" {
    label: "Current State"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "dynamic"
    options: ["Operational", "Busy", "Maintenance", "Offline"]
    default: "Operational"
    show_in_form: true
    show_in_table: true
  }
  field "in_operation_since" {
    label: "In Operation Since"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    show_in_form: false
    show_in_table: true
  }
  field "down_since" {
    label: "Down / Maint Since"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    show_in_form: false
    show_in_table: true
  }
  field "last_maintenance_at" {
    label: "Last Maintenance"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    show_in_form: true
    show_in_table: true
  }
  field "last_batch_summary" {
    label: "Last / Active Run"
    db_type: "string"
    ui_input: "text_box"
    tier: "dynamic"
    show_in_form: false
    show_in_table: true
  }
  field "total_run_hours" {
    label: "Total Run Hrs"
    db_type: "float"
    ui_input: "number_box"
    tier: "dynamic"
    min: 0
    default: 0
    alert_if: "> 1500"
    show_in_form: true
    show_in_table: true
  }
}

@workflow {
  state_field: "status"
  initial: "Operational"
  lock_editing_in: ["Busy"]
  transition "send_to_pm" {
    from: ["Operational", "Offline"]
    to: "Maintenance"
    label: "Start Maintenance"
    allowed_roles: ["admin", "owner", "floor_supervisor"]
  }
  transition "mark_operational" {
    from: ["Maintenance", "Offline", "Busy"]
    to: "Operational"
    label: "Finish Maint / Ready"
    allowed_roles: ["admin", "owner", "floor_supervisor"]
  }
}

@views {
  kpi "Operational Ready" {
    aggregate: "COUNT(machine_uid)"
    filter: "status == 'Operational'"
  }
  kpi "Busy (Active Run)" {
    aggregate: "COUNT(machine_uid)"
    filter: "status == 'Busy'"
  }
  kpi "In Maintenance" {
    aggregate: "COUNT(machine_uid)"
    filter: "status == 'Maintenance'"
  }
  default_sort: "machine_code asc"
  exports: ["csv", "json"]
}`;

export const RAW_MATERIALS_OMD = `@meta {
  title: "Raw Materials"
  code: "RM"
  icon: "Boxes"
  category: "Inventory"
  schema_version: 4
  description: "Static supplier/cost master specs (with old-record change history), GST/HSN, and stock that only postings move"
}

@database {
  branch: "inventory_branch"
  store: "raw_materials"
  primary_key: "sku_code"
  auto_id_format: "RM-{SEQ:3}"
}

@access {
  roles: ["admin", "owner"]
  screen_view: ["admin", "owner"]
  can_create: ["admin", "owner"]
  can_edit: ["admin", "owner"]
  can_delete: ["admin"]
}

@schema {
  field "sku_code" {
    label: "SKU Code"
    db_type: "string"
    ui_input: "readonly_badge"
    tier: "static"
    show_in_form: true
    show_in_table: true
  }
  field "material_name" {
    label: "Material Name"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    suggest_from_history: true
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "alloy_grade" {
    label: "Alloy / Grade"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "static"
    options: ["SS-304", "SS-316L", "EN-8", "EN-19", "Brass-C360"]
    default: "SS-304"
    show_in_form: true
    show_in_table: true
  }
  field "supplier_name" {
    label: "Primary Supplier"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    suggest_from_history: true
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "supplier_state" {
    label: "Supplier State"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "static"
    options: ["Maharashtra", "Gujarat", "Karnataka", "Telangana", "Andhra_Pradesh", "Tamil_Nadu", "Haryana", "Jharkhand", "Delhi", "Other_State"]
    default: "Maharashtra"
    show_in_form: true
    show_in_table: false
  }
  field "hsn_code" {
    label: "HSN Code"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    placeholder: "e.g., 7221"
    pattern: "^[0-9]{4,8}$"
    show_in_form: true
    show_in_table: true
  }
  field "gst_rate_pct" {
    label: "GST Rate (%)"
    db_type: "float"
    ui_input: "number_box"
    tier: "static"
    default: 18
    min: 0
    show_in_form: true
    show_in_table: true
  }
  field "cost_per_kg_inr" {
    label: "Cost / kg (₹, moving avg)"
    db_type: "currency"
    ui_input: "currency_box"
    tier: "static"
    default: 245
    visible_to: ["admin", "owner"]
    show_in_form: true
    show_in_table: true
  }
  field "available_stock_kg" {
    label: "Available Stock (kg)"
    db_type: "float"
    ui_input: "number_box"
    tier: "dynamic"
    min: 0
    required: true
    posted_only: true
    alert_if: "available_stock_kg <= reorder_level_kg"
    show_in_form: true
    show_in_table: true
  }
  field "reorder_level_kg" {
    label: "Reorder Threshold (kg)"
    db_type: "float"
    ui_input: "number_box"
    tier: "static"
    min: 10
    default: 150
    show_in_form: true
    show_in_table: true
  }
  field "stock_value_inr" {
    label: "Stock Valuation (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    formula: "available_stock_kg * cost_per_kg_inr"
    precision: 2
    visible_to: ["admin", "owner"]
    show_in_form: true
    show_in_table: true
  }
  field "stock_status" {
    label: "Stock Status"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "dynamic"
    options: ["In_Stock", "Low_Stock", "Out_of_Stock"]
    default: "In_Stock"
    show_in_form: true
    show_in_table: true
  }
}

@automation {
  rule "auto_low_stock" {
    on: "before_save"
    when: "this.available_stock_kg > 0 && this.available_stock_kg <= this.reorder_level_kg"
    set_field: "stock_status"
    to_value: "Low_Stock"
  }
  rule "auto_out_of_stock" {
    on: "before_save"
    when: "this.available_stock_kg <= 0"
    set_field: "stock_status"
    to_value: "Out_of_Stock"
  }
  rule "auto_in_stock" {
    on: "before_save"
    when: "this.available_stock_kg > this.reorder_level_kg"
    set_field: "stock_status"
    to_value: "In_Stock"
  }
}

@views {
  kpi "Total Raw Steel Stock" {
    aggregate: "SUM(available_stock_kg)"
    unit: "kg"
  }
  kpi "Active SKUs" {
    aggregate: "COUNT(sku_code)"
    filter: "available_stock_kg > 0"
  }
  kpi "Low Stock Alerts" {
    aggregate: "COUNT(sku_code)"
    filter: "stock_status == 'Low_Stock'"
  }
  default_sort: "sku_code asc"
  exports: ["csv", "json"]
}`;

export const PURCHASE_ORDERS_OMD = `@meta {
  title: "Purchase Orders (PO)"
  code: "PO"
  icon: "Truck"
  category: "Procurement"
  schema_version: 3
  description: "Raw material POs: delivery tracking, goods receipt with incoming QC and heat-lot capture, GST bill on accepted kg, part payments and moving-average cost"
}

@database {
  branch: "po_branch"
  store: "purchase_orders"
  primary_key: "po_id"
  auto_id_format: "PO-{YYYY}-{SEQ:4}"
}

@access {
  roles: ["admin", "owner", "floor_supervisor"]
  screen_view: ["admin", "owner", "floor_supervisor"]
  can_create: ["admin", "owner", "floor_supervisor"]
  can_edit: ["admin", "owner"]
  can_delete: ["admin"]
}

@schema {
  field "po_id" {
    label: "PO Number"
    db_type: "string"
    ui_input: "readonly_badge"
    tier: "dynamic"
    show_in_form: true
    show_in_table: true
  }
  field "material_sku" {
    label: "Raw Material SKU"
    db_type: "foreign_key"
    ui_input: "searchable_dropdown"
    tier: "dynamic"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "supplier_name" {
    label: "Supplier"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "supplier_state" {
    label: "Supplier State"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "static"
    options: ["Maharashtra", "Gujarat", "Karnataka", "Telangana", "Andhra_Pradesh", "Tamil_Nadu", "Haryana", "Jharkhand", "Delhi", "Other_State"]
    default: "Maharashtra"
    show_in_form: true
    show_in_table: false
  }
  field "supply_type" {
    label: "Supply"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "dynamic"
    options: ["Intra_State", "Inter_State"]
    readonly: true
    show_in_form: false
    show_in_table: true
  }
  field "hsn_code" {
    label: "HSN"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    readonly: true
    show_in_form: false
    show_in_table: true
  }
  field "gst_rate_pct" {
    label: "GST %"
    db_type: "float"
    ui_input: "number_box"
    tier: "static"
    readonly: true
    show_in_form: true
    show_in_table: true
  }
  field "ordered_qty_kg" {
    label: "Ordered Qty (kg)"
    db_type: "float"
    ui_input: "number_box"
    tier: "dynamic"
    min: 1
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "po_rate_inr" {
    label: "PO Rate / kg (₹)"
    db_type: "currency"
    ui_input: "currency_box"
    tier: "static"
    visible_to: ["admin", "owner"]
    show_in_form: true
    show_in_table: true
  }
  field "po_total_inr" {
    label: "Order Value excl. GST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "ordered_qty_kg * po_rate_inr"
    visible_to: ["admin", "owner"]
    show_in_form: true
    show_in_table: true
  }
  field "expected_delivery_at" {
    label: "Expected Delivery"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "received_qty_kg" {
    label: "Received (kg)"
    db_type: "float"
    ui_input: "number_box"
    tier: "dynamic"
    min: 0.1
    show_in_form: false
    show_in_table: true
  }
  field "accepted_qty_kg" {
    label: "Accepted after QC (kg)"
    db_type: "float"
    ui_input: "number_box"
    tier: "dynamic"
    min: 0
    show_in_form: false
    show_in_table: true
  }
  field "rejected_qty_kg" {
    label: "Rejected at Receipt (kg)"
    db_type: "computed_float"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "received_qty_kg - accepted_qty_kg"
    compute_when: "received_qty_kg > 0 && accepted_qty_kg >= 0"
    alert_if: "> 0"
    show_in_form: false
    show_in_table: true
  }
  field "rejection_note" {
    label: "Rejection Reason"
    db_type: "string"
    ui_input: "text_box"
    tier: "dynamic"
    placeholder: "e.g., surface seams on 2 coils"
    show_in_form: true
    show_in_table: false
  }
  field "heat_lot_no" {
    label: "Heat / Lot No."
    db_type: "string"
    ui_input: "text_box"
    tier: "dynamic"
    placeholder: "From the coil tag"
    show_in_form: false
    show_in_table: true
  }
  field "mtc_no" {
    label: "Mill Test Cert No."
    db_type: "string"
    ui_input: "text_box"
    tier: "dynamic"
    placeholder: "Can be added after receipt"
    show_in_form: true
    show_in_table: false
  }
  field "received_at" {
    label: "Received At"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    show_in_form: false
    show_in_table: true
  }
  field "bill_taxable_inr" {
    label: "Bill excl. GST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "accepted_qty_kg * po_rate_inr"
    compute_when: "accepted_qty_kg > 0"
    visible_to: ["admin", "owner"]
    show_in_form: false
    show_in_table: true
  }
  field "gst_inr" {
    label: "Input GST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "bill_taxable_inr * gst_rate_pct / 100"
    compute_when: "accepted_qty_kg > 0"
    visible_to: ["admin", "owner"]
    show_in_form: false
    show_in_table: true
  }
  field "cgst_inr" {
    label: "CGST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "bill_taxable_inr * gst_rate_pct / 200"
    compute_when: "accepted_qty_kg > 0 && supply_type == 'Intra_State'"
    show_in_form: false
    show_in_table: true
  }
  field "sgst_inr" {
    label: "SGST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "gst_inr - cgst_inr"
    compute_when: "accepted_qty_kg > 0 && supply_type == 'Intra_State'"
    show_in_form: false
    show_in_table: true
  }
  field "igst_inr" {
    label: "IGST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "bill_taxable_inr * gst_rate_pct / 100"
    compute_when: "accepted_qty_kg > 0 && supply_type == 'Inter_State'"
    show_in_form: false
    show_in_table: true
  }
  field "bill_total_inr" {
    label: "Bill Total incl. GST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "bill_taxable_inr + gst_inr"
    compute_when: "accepted_qty_kg > 0"
    visible_to: ["admin", "owner"]
    show_in_form: false
    show_in_table: true
  }
  field "debit_note_inr" {
    label: "Debit Note for Rejects (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "rejected_qty_kg * po_rate_inr * (1 + gst_rate_pct / 100)"
    compute_when: "rejected_qty_kg > 0"
    visible_to: ["admin", "owner"]
    show_in_form: false
    show_in_table: true
  }
  field "amount_paid_inr" {
    label: "Paid (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "SUM(payments.amount_inr)"
    show_in_form: false
    show_in_table: true
  }
  field "balance_due_inr" {
    label: "Balance Due (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "bill_total_inr - amount_paid_inr"
    compute_when: "accepted_qty_kg > 0"
    show_in_form: false
    show_in_table: true
  }
  field "payment_status" {
    label: "Payment Status"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "dynamic"
    options: ["Unpaid", "Partial", "Paid"]
    default: "Unpaid"
    readonly: true
    show_in_form: false
    show_in_table: true
  }
  field "paid_at" {
    label: "Fully Paid At"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    show_in_form: false
    show_in_table: true
  }
  field "po_status" {
    label: "Delivery Status"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "dynamic"
    options: ["Ordered", "In_Transit", "Delayed", "Received"]
    default: "Ordered"
    show_in_form: true
    show_in_table: true
  }
}

@sub_schema {
  table "payments" {
    label: "Payments"
    field "paid_on" {
      label: "Paid On"
      db_type: "datetime"
      ui_input: "datetime_picker"
      show_in_form: false
      show_in_table: true
    }
    field "amount_inr" {
      label: "Amount (₹)"
      db_type: "currency"
      ui_input: "currency_box"
      min: 0.01
      show_in_form: false
      show_in_table: true
    }
    field "mode" {
      label: "Mode"
      db_type: "enum"
      ui_input: "dropdown"
      options: ["Bank", "UPI", "Cash", "Cheque"]
      default: "Bank"
      show_in_form: false
      show_in_table: true
    }
    field "reference" {
      label: "UTR / Cheque No."
      db_type: "string"
      ui_input: "text_box"
      show_in_form: false
      show_in_table: true
    }
    field "recorded_by" {
      label: "Recorded By"
      db_type: "string"
      ui_input: "text_box"
      show_in_form: false
      show_in_table: true
    }
  }
}

@correlations {
  link "material_sku" {
    target_branch: "inventory_branch"
    target_store: "raw_materials"
    key_field: "sku_code"
    display_field: "material_name"
    subtext_field: "supplier_name"
    auto_fill {
      supplier_name: "supplier_name"
      supplier_state: "supplier_state"
      po_rate_inr: "cost_per_kg_inr"
      hsn_code: "hsn_code"
      gst_rate_pct: "gst_rate_pct"
    }
  }
}

@constraints {
  rule "gst_rate_set" {
    on: ["create"]
    when: "!(this.gst_rate_pct >= 0)"
    error_message: "Set the GST rate (and HSN) on the raw material master before raising a PO for it."
  }
  rule "over_receipt_tolerance" {
    on: ["receive_po"]
    when: "this.received_qty_kg > this.ordered_qty_kg * 1.1"
    error_message: "Received more than 10% over the PO quantity. Amend the PO before booking the excess."
  }
  rule "accepted_within_received" {
    on: ["receive_po"]
    when: "this.accepted_qty_kg > this.received_qty_kg"
    error_message: "Accepted kg can't be more than the kg received."
  }
}

@workflow {
  state_field: "po_status"
  initial: "Ordered"
  lock_editing_in: ["Received"]
  editable_when_locked: ["payments", "mtc_no", "rejection_note"]
  transition "mark_in_transit" {
    from: ["Ordered", "Delayed"]
    to: "In_Transit"
    label: "Mark In Transit"
    allowed_roles: ["admin", "owner", "floor_supervisor"]
  }
  transition "mark_delayed" {
    from: ["Ordered", "In_Transit"]
    to: "Delayed"
    label: "Flag Delay"
    allowed_roles: ["admin", "owner", "floor_supervisor"]
  }
  transition "receive_po" {
    from: ["Ordered", "In_Transit", "Delayed"]
    to: "Received"
    label: "Receive & Restock"
    allowed_roles: ["admin", "owner", "floor_supervisor"]
    requires: ["received_qty_kg", "accepted_qty_kg", "heat_lot_no"]
  }
}

@automation {
  trigger "revalue_material" {
    on: "state_changed"
    when: "this.po_status == 'Received' && this.accepted_qty_kg > 0"
    target_branch: "inventory_branch"
    target_store: "raw_materials"
    match_key: "sku_code == this.material_sku"
    action: "set"
    target_field: "cost_per_kg_inr"
    by_value: "(target.available_stock_kg * target.cost_per_kg_inr + this.accepted_qty_kg * this.po_rate_inr) / (target.available_stock_kg + this.accepted_qty_kg)"
  }
  trigger "restock_raw_material" {
    on: "state_changed"
    when: "this.po_status == 'Received'"
    target_branch: "inventory_branch"
    target_store: "raw_materials"
    match_key: "sku_code == this.material_sku"
    action: "increment"
    target_field: "available_stock_kg"
    by_value: "this.accepted_qty_kg"
  }
  rule "intra_state_supply" {
    on: "before_save"
    when: "this.supplier_state == 'Maharashtra'"
    set_field: "supply_type"
    to_value: "Intra_State"
  }
  rule "inter_state_supply" {
    on: "before_save"
    when: "this.supplier_state != 'Maharashtra'"
    set_field: "supply_type"
    to_value: "Inter_State"
  }
  rule "payment_paid" {
    on: "before_save"
    when: "this.balance_due_inr <= 0 && (this.amount_paid_inr > 0)"
    set_field: "payment_status"
    to_value: "Paid"
  }
  rule "payment_partial" {
    on: "before_save"
    when: "this.amount_paid_inr > 0 && this.balance_due_inr > 0"
    set_field: "payment_status"
    to_value: "Partial"
  }
  rule "payment_unpaid" {
    on: "before_save"
    when: "!(this.amount_paid_inr > 0)"
    set_field: "payment_status"
    to_value: "Unpaid"
  }
}

@views {
  kpi "Open / Delayed POs" {
    aggregate: "COUNT(po_id)"
    filter: "po_status != 'Received'"
  }
  kpi "Payables Due" {
    aggregate: "SUM(balance_due_inr)"
    unit: "₹"
    filter: "balance_due_inr > 0"
  }
  kpi "Rejected at Receipt" {
    aggregate: "SUM(rejected_qty_kg)"
    unit: "kg"
  }
  default_sort: "po_id desc"
  exports: ["csv", "json", "tally_xml"]
}`;

export const FINISHED_GOODS_OMD = `@meta {
  title: "Finished Goods Stock"
  code: "FG"
  icon: "PackageCheck"
  category: "Inventory"
  schema_version: 3
  description: "Finished fastener inventory: credited by batch completion, debited by dispatch, held separately while at a vendor"
}

@database {
  branch: "fg_branch"
  store: "finished_goods"
  primary_key: "fg_sku"
  auto_id_format: "FG-{SEQ:3}"
}

@access {
  roles: ["admin", "owner", "floor_supervisor", "outlet_manager"]
  screen_view: ["admin", "owner", "floor_supervisor", "outlet_manager"]
  can_create: ["admin", "owner"]
  can_edit: ["admin", "owner"]
  can_delete: ["admin"]
}

@schema {
  field "fg_sku" {
    label: "FG SKU"
    db_type: "string"
    ui_input: "readonly_badge"
    tier: "static"
    show_in_form: true
    show_in_table: true
  }
  field "item_name" {
    label: "Finished Product"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "warehouse_bin" {
    label: "Warehouse Bin"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    default: "RACK-A1"
    show_in_form: true
    show_in_table: true
  }
  field "unit_selling_price_inr" {
    label: "Selling Price / pc (₹)"
    db_type: "currency"
    ui_input: "currency_box"
    tier: "static"
    default: 6.5
    show_in_form: true
    show_in_table: true
  }
  field "unit_weight_kg" {
    label: "Std Material / pc (kg)"
    db_type: "float"
    precision: 3
    ui_input: "number_box"
    tier: "static"
    placeholder: "e.g., 0.020 for an M8x30 bolt"
    show_in_form: true
    show_in_table: true
  }
  field "hsn_code" {
    label: "HSN Code"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    placeholder: "e.g., 7318"
    pattern: "^[0-9]{4,8}$"
    show_in_form: true
    show_in_table: true
  }
  field "gst_rate_pct" {
    label: "GST Rate (%)"
    db_type: "float"
    ui_input: "number_box"
    tier: "static"
    default: 18
    min: 0
    show_in_form: true
    show_in_table: true
  }
  field "available_pcs" {
    label: "Ready Stock (pcs)"
    db_type: "integer"
    ui_input: "number_box"
    tier: "dynamic"
    min: 0
    default: 0
    posted_only: true
    alert_if: "< 1000"
    show_in_form: true
    show_in_table: true
  }
  field "at_vendor_pcs" {
    label: "At Vendors (pcs)"
    db_type: "integer"
    ui_input: "number_box"
    tier: "dynamic"
    default: 0
    readonly: true
    show_in_form: false
    show_in_table: true
  }
  field "fg_valuation_inr" {
    label: "Stock Value @ Sale Price (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    formula: "available_pcs * unit_selling_price_inr"
    precision: 2
    visible_to: ["admin", "owner"]
    show_in_form: true
    show_in_table: true
  }
}

@views {
  kpi "Total Ready Stock" {
    aggregate: "SUM(available_pcs)"
    unit: "pcs"
  }
  kpi "Total FG Value" {
    aggregate: "SUM(fg_valuation_inr)"
    unit: "₹"
  }
  kpi "Out at Vendors" {
    aggregate: "SUM(at_vendor_pcs)"
    unit: "pcs"
  }
  default_sort: "fg_sku asc"
  exports: ["csv", "json"]
}`;

export const OUTLET_SALES_OMD = `@meta {
  title: "Outlet & Bulk Sales"
  code: "SL"
  icon: "ShoppingBag"
  category: "Sales & CA"
  schema_version: 3
  description: "Outlet & bulk orders: GST invoice (CGST/SGST or IGST), e-way bill, lot shipped, part payments and credit notes"
}

@tenancy {
  mode: "strict_wall"
  tenant_field: "outlet_id"
  parent_rollup_roles: ["admin", "owner"]
}

@database {
  branch: "sales_branch"
  store: "outlet_orders"
  primary_key: "order_id"
  auto_id_format: "INV-{YYYY}-{SEQ:4}"
}

@access {
  roles: ["admin", "owner", "outlet_manager"]
  screen_view: ["admin", "owner", "outlet_manager"]
  can_create: ["admin", "owner", "outlet_manager"]
  can_edit: ["admin", "owner", "outlet_manager"]
  can_delete: ["admin"]
}

@schema {
  field "order_id" {
    label: "Invoice ID"
    db_type: "string"
    ui_input: "readonly_badge"
    tier: "dynamic"
    show_in_form: true
    show_in_table: true
  }
  field "outlet_id" {
    label: "Outlet"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "static"
    options: ["OUTLET-A", "OUTLET-B"]
    default: "OUTLET-A"
    show_in_form: true
    show_in_table: true
  }
  field "order_type" {
    label: "Channel"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "dynamic"
    options: ["Outlet_Sale", "Bulk_Order"]
    default: "Outlet_Sale"
    show_in_form: true
    show_in_table: true
  }
  field "fg_sku" {
    label: "Finished Good SKU"
    db_type: "foreign_key"
    ui_input: "searchable_dropdown"
    tier: "dynamic"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "customer_name" {
    label: "Customer / Buyer"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    required: true
    suggest_from_history: true
    show_in_form: true
    show_in_table: true
  }
  field "customer_gstin" {
    label: "Customer GSTIN"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    placeholder: "27ABCDE1234F1Z5"
    pattern: "^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$"
    show_in_form: true
    show_in_table: false
  }
  field "place_of_supply" {
    label: "Place of Supply"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "static"
    options: ["Maharashtra", "Gujarat", "Karnataka", "Telangana", "Andhra_Pradesh", "Tamil_Nadu", "Haryana", "Jharkhand", "Delhi", "Other_State"]
    default: "Maharashtra"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "supply_type" {
    label: "Supply"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "dynamic"
    options: ["Intra_State", "Inter_State"]
    readonly: true
    show_in_form: false
    show_in_table: true
  }
  field "batch_ref" {
    label: "Batch / Lot Shipped"
    db_type: "foreign_key"
    ui_input: "searchable_dropdown"
    tier: "dynamic"
    placeholder: "Needed for bulk orders"
    show_in_form: true
    show_in_table: true
  }
  field "qty_pcs" {
    label: "Qty (pcs)"
    db_type: "integer"
    ui_input: "number_box"
    tier: "dynamic"
    default: 500
    min: 1
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "unit_price_inr" {
    label: "Price / pc excl. GST (₹)"
    db_type: "currency"
    ui_input: "currency_box"
    tier: "static"
    default: 6.5
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "hsn_code" {
    label: "HSN"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    readonly: true
    show_in_form: false
    show_in_table: true
  }
  field "gst_rate_pct" {
    label: "GST %"
    db_type: "float"
    ui_input: "number_box"
    tier: "static"
    readonly: true
    show_in_form: true
    show_in_table: true
  }
  field "taxable_value_inr" {
    label: "Taxable Value (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "qty_pcs * unit_price_inr"
    show_in_form: true
    show_in_table: true
  }
  field "gst_inr" {
    label: "GST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "taxable_value_inr * gst_rate_pct / 100"
    show_in_form: false
    show_in_table: true
  }
  field "cgst_inr" {
    label: "CGST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "taxable_value_inr * gst_rate_pct / 200"
    compute_when: "supply_type == 'Intra_State'"
    show_in_form: false
    show_in_table: true
  }
  field "sgst_inr" {
    label: "SGST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "gst_inr - cgst_inr"
    compute_when: "supply_type == 'Intra_State'"
    show_in_form: false
    show_in_table: true
  }
  field "igst_inr" {
    label: "IGST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "taxable_value_inr * gst_rate_pct / 100"
    compute_when: "supply_type == 'Inter_State'"
    show_in_form: false
    show_in_table: true
  }
  field "order_total_inr" {
    label: "Invoice Total incl. GST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "taxable_value_inr + gst_inr"
    show_in_form: true
    show_in_table: true
  }
  field "eway_bill_no" {
    label: "E-way Bill No."
    db_type: "string"
    ui_input: "text_box"
    tier: "dynamic"
    placeholder: "12 digits, needed above ₹50,000"
    pattern: "^[0-9]{12}$"
    show_in_form: true
    show_in_table: false
  }
  field "amount_paid_inr" {
    label: "Paid (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "SUM(payments.amount_inr)"
    show_in_form: false
    show_in_table: true
  }
  field "credited_inr" {
    label: "Credit Notes (₹)"
    db_type: "currency"
    ui_input: "currency_box"
    tier: "dynamic"
    default: 0
    readonly: true
    show_in_form: false
    show_in_table: true
  }
  field "returned_pcs" {
    label: "Returned (pcs)"
    db_type: "integer"
    ui_input: "number_box"
    tier: "dynamic"
    default: 0
    readonly: true
    show_in_form: false
    show_in_table: false
  }
  field "balance_due_inr" {
    label: "Balance Due (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "order_total_inr - amount_paid_inr - credited_inr"
    show_in_form: false
    show_in_table: true
  }
  field "payment_status" {
    label: "Payment Status"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "dynamic"
    options: ["Unpaid", "Partial", "Paid"]
    default: "Unpaid"
    readonly: true
    show_in_form: false
    show_in_table: true
  }
  field "paid_at" {
    label: "Fully Paid At"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    show_in_form: false
    show_in_table: true
  }
  field "dispatched_at" {
    label: "Dispatched At"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    show_in_form: false
    show_in_table: false
  }
  field "invoiced_at" {
    label: "Invoiced At"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    show_in_form: false
    show_in_table: true
  }
  field "status" {
    label: "Dispatch Status"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "dynamic"
    options: ["Draft", "Dispatched", "Invoiced"]
    default: "Draft"
    show_in_form: true
    show_in_table: true
  }
}

@sub_schema {
  table "payments" {
    label: "Payments"
    field "paid_on" {
      label: "Paid On"
      db_type: "datetime"
      ui_input: "datetime_picker"
      show_in_form: false
      show_in_table: true
    }
    field "amount_inr" {
      label: "Amount (₹)"
      db_type: "currency"
      ui_input: "currency_box"
      min: 0.01
      show_in_form: false
      show_in_table: true
    }
    field "mode" {
      label: "Mode"
      db_type: "enum"
      ui_input: "dropdown"
      options: ["Bank", "UPI", "Cash", "Cheque"]
      default: "Bank"
      show_in_form: false
      show_in_table: true
    }
    field "reference" {
      label: "UTR / Cheque No."
      db_type: "string"
      ui_input: "text_box"
      show_in_form: false
      show_in_table: true
    }
    field "recorded_by" {
      label: "Recorded By"
      db_type: "string"
      ui_input: "text_box"
      show_in_form: false
      show_in_table: true
    }
  }
}

@correlations {
  link "fg_sku" {
    target_branch: "fg_branch"
    target_store: "finished_goods"
    key_field: "fg_sku"
    display_field: "item_name"
    subtext_field: "available_pcs"
    filter: "available_pcs > 0"
    auto_fill {
      unit_price_inr: "unit_selling_price_inr"
      hsn_code: "hsn_code"
      gst_rate_pct: "gst_rate_pct"
    }
  }
  link "batch_ref" {
    target_branch: "production_branch"
    target_store: "batch_logs"
    key_field: "batch_id"
    display_field: "batch_id"
    subtext_field: "good_output_pcs"
    filter: "status == 'Completed' && fg_sku == this.fg_sku"
  }
}

@constraints {
  rule "prevent_fg_overdraw" {
    on: ["create", "dispatch_order"]
    when: "this.qty_pcs > lookup.fg_sku.available_pcs"
    error_message: "Insufficient finished goods stock for this order."
  }
  rule "gst_rate_set" {
    on: ["create"]
    when: "!(this.gst_rate_pct >= 0)"
    error_message: "Set the GST rate (and HSN) on the finished good before invoicing it."
  }
  rule "eway_bill_needed" {
    on: ["dispatch_order"]
    when: "this.order_total_inr > 50000 && !this.eway_bill_no"
    error_message: "Goods worth more than ₹50,000 need an e-way bill. Enter its 12-digit number on the order, then dispatch."
  }
  rule "bulk_needs_batch" {
    on: ["dispatch_order"]
    when: "this.order_type == 'Bulk_Order' && !this.batch_ref"
    error_message: "Bulk orders ship with their batch (lot) number so a complaint can be traced. Pick the batch on the order, then dispatch."
  }
  rule "batch_matches_item" {
    when: "this.batch_ref && lookup.batch_ref.fg_sku != this.fg_sku"
    error_message: "That batch made a different product. Pick a batch of this finished good."
  }
}

@workflow {
  state_field: "status"
  initial: "Draft"
  lock_editing_in: ["Invoiced"]
  editable_when_locked: ["payments"]
  transition "dispatch_order" {
    from: "Draft"
    to: "Dispatched"
    label: "Dispatch & Deduct FG"
    allowed_roles: ["admin", "owner", "outlet_manager"]
  }
  transition "finalize_invoice" {
    from: ["Dispatched"]
    to: "Invoiced"
    label: "Lock Invoice (CA)"
    allowed_roles: ["admin", "owner"]
  }
}

@automation {
  trigger "deduct_fg_on_dispatch" {
    on: "state_changed"
    when: "this.status == 'Dispatched'"
    target_branch: "fg_branch"
    target_store: "finished_goods"
    match_key: "fg_sku == this.fg_sku"
    action: "decrement"
    target_field: "available_pcs"
    by_value: "this.qty_pcs"
  }
  rule "intra_state_supply" {
    on: "before_save"
    when: "this.place_of_supply == 'Maharashtra'"
    set_field: "supply_type"
    to_value: "Intra_State"
  }
  rule "inter_state_supply" {
    on: "before_save"
    when: "this.place_of_supply != 'Maharashtra'"
    set_field: "supply_type"
    to_value: "Inter_State"
  }
  rule "payment_paid" {
    on: "before_save"
    when: "this.balance_due_inr <= 0 && (this.amount_paid_inr > 0 || this.credited_inr > 0)"
    set_field: "payment_status"
    to_value: "Paid"
  }
  rule "payment_partial" {
    on: "before_save"
    when: "this.amount_paid_inr > 0 && this.balance_due_inr > 0"
    set_field: "payment_status"
    to_value: "Partial"
  }
  rule "payment_unpaid" {
    on: "before_save"
    when: "!(this.amount_paid_inr > 0 || this.credited_inr > 0)"
    set_field: "payment_status"
    to_value: "Unpaid"
  }
}

@governance {
  tracked_fields: ["unit_price_inr", "customer_name", "qty_pcs"]
  require_reason: true
  approver_roles: ["admin", "owner"]
}

@views {
  kpi "Sales excl. GST" {
    aggregate: "SUM(taxable_value_inr)"
    unit: "₹"
  }
  kpi "Receivables Due" {
    aggregate: "SUM(balance_due_inr)"
    unit: "₹"
    filter: "balance_due_inr > 0 && status != 'Draft'"
  }
  kpi "Output GST" {
    aggregate: "SUM(gst_inr)"
    unit: "₹"
  }
  default_sort: "order_id desc"
  exports: ["csv", "json", "tally_xml"]
}`;

export const EXPENSES_OMD = `@meta {
  title: "Operating Expenses"
  code: "EX"
  icon: "Wallet"
  category: "Finance"
  schema_version: 2
  description: "Electricity bills, maintenance costs, rent & wages with payment status and paid timestamps"
}

@tenancy {
  mode: "strict_wall"
  tenant_field: "outlet_id"
  parent_rollup_roles: ["admin", "owner"]
}

@database {
  branch: "expense_branch"
  store: "expenses"
  primary_key: "expense_id"
  auto_id_format: "EXP-{YYYY}-{SEQ:4}"
}

@access {
  roles: ["admin", "owner", "outlet_manager"]
  screen_view: ["admin", "owner", "outlet_manager"]
  can_create: ["admin", "owner", "outlet_manager"]
  can_edit: ["admin", "owner"]
  can_delete: ["admin"]
}

@schema {
  field "expense_id" {
    label: "Expense ID"
    db_type: "string"
    ui_input: "readonly_badge"
    tier: "dynamic"
    show_in_form: true
    show_in_table: true
  }
  field "outlet_id" {
    label: "Outlet / Plant"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "static"
    options: ["OUTLET-A", "OUTLET-B"]
    default: "OUTLET-A"
    show_in_form: true
    show_in_table: true
  }
  field "category" {
    label: "Expense Type"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "static"
    options: ["Electricity_Bill", "Maintenance_Cost", "Workshop_Rent", "Wages"]
    default: "Electricity_Bill"
    show_in_form: true
    show_in_table: true
  }
  field "description" {
    label: "Details"
    db_type: "string"
    ui_input: "text_box"
    tier: "dynamic"
    suggest_from_history: true
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "amount_inr" {
    label: "Amount (₹)"
    db_type: "currency"
    ui_input: "currency_box"
    tier: "dynamic"
    min: 1
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "amount_paid_inr" {
    label: "Paid (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "SUM(payments.amount_inr)"
    show_in_form: false
    show_in_table: true
  }
  field "balance_due_inr" {
    label: "Balance Due (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "amount_inr - amount_paid_inr"
    show_in_form: false
    show_in_table: true
  }
  field "payment_status" {
    label: "Payment Status"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "dynamic"
    options: ["Unpaid", "Partial", "Paid"]
    default: "Unpaid"
    readonly: true
    show_in_form: false
    show_in_table: true
  }
  field "paid_at" {
    label: "Fully Paid At"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    show_in_form: false
    show_in_table: true
  }
}

@sub_schema {
  table "payments" {
    label: "Payments"
    field "paid_on" {
      label: "Paid On"
      db_type: "datetime"
      ui_input: "datetime_picker"
      show_in_form: false
      show_in_table: true
    }
    field "amount_inr" {
      label: "Amount (₹)"
      db_type: "currency"
      ui_input: "currency_box"
      min: 0.01
      show_in_form: false
      show_in_table: true
    }
    field "mode" {
      label: "Mode"
      db_type: "enum"
      ui_input: "dropdown"
      options: ["Bank", "UPI", "Cash", "Cheque"]
      default: "Bank"
      show_in_form: false
      show_in_table: true
    }
    field "reference" {
      label: "UTR / Cheque No."
      db_type: "string"
      ui_input: "text_box"
      show_in_form: false
      show_in_table: true
    }
    field "recorded_by" {
      label: "Recorded By"
      db_type: "string"
      ui_input: "text_box"
      show_in_form: false
      show_in_table: true
    }
  }
}

@automation {
  rule "payment_paid" {
    on: "before_save"
    when: "this.balance_due_inr <= 0 && (this.amount_paid_inr > 0)"
    set_field: "payment_status"
    to_value: "Paid"
  }
  rule "payment_partial" {
    on: "before_save"
    when: "this.amount_paid_inr > 0 && this.balance_due_inr > 0"
    set_field: "payment_status"
    to_value: "Partial"
  }
  rule "payment_unpaid" {
    on: "before_save"
    when: "!(this.amount_paid_inr > 0)"
    set_field: "payment_status"
    to_value: "Unpaid"
  }
}

@views {
  kpi "Total Expenses" {
    aggregate: "SUM(amount_inr)"
    unit: "₹"
  }
  kpi "Unpaid Bills" {
    aggregate: "SUM(balance_due_inr)"
    unit: "₹"
    filter: "balance_due_inr > 0"
  }
  default_sort: "expense_id desc"
  exports: ["csv", "json", "tally_xml"]
}`;

export const VENDORS_OMD = `@meta {
  title: "3rd-Party Vendors"
  code: "VN"
  icon: "Users"
  category: "External Partners"
  schema_version: 1
  description: "Separate 3rd-party coating, heat-treatment & testing vendor directory with turnaround SLA benchmarks"
}

@database {
  branch: "vendor_directory_branch"
  store: "vendors"
  primary_key: "vendor_uid"
  auto_id_format: "VND-INT-{SEQ:4}"
  secondary_keys: ["vendor_code"]
}

@access {
  roles: ["admin", "owner", "floor_supervisor"]
  screen_view: ["admin", "owner", "floor_supervisor"]
  can_create: ["admin", "owner"]
  can_edit: ["admin", "owner"]
  can_delete: ["admin"]
}

@schema {
  field "vendor_uid" {
    label: "System PK"
    db_type: "string"
    ui_input: "readonly_badge"
    tier: "static"
    show_in_form: true
    show_in_table: true
  }
  field "vendor_code" {
    label: "Vendor Code (SK)"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    placeholder: "e.g., VND-001"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "vendor_name" {
    label: "3rd-Party Vendor Name"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "process_specialty" {
    label: "Process Specialty"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "static"
    options: ["Zinc_Coating", "Lab_Testing", "Heat_Treatment", "Surface_Passivation"]
    default: "Zinc_Coating"
    show_in_form: true
    show_in_table: true
  }
  field "location" {
    label: "Plant / Lab Location"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    show_in_form: true
    show_in_table: true
  }
  field "contact_person" {
    label: "Contact Person"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    show_in_form: true
    show_in_table: true
  }
  field "phone" {
    label: "Call / WhatsApp No."
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "sla_hours" {
    label: "Promised Turnaround (hrs)"
    db_type: "float"
    ui_input: "number_box"
    tier: "static"
    min: 1
    default: 24
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "status" {
    label: "Partner Status"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "dynamic"
    options: ["Active", "Delayed_Flag", "Paused"]
    default: "Active"
    show_in_form: true
    show_in_table: true
  }
}

@views {
  kpi "Total 3rd-Party Vendors" {
    aggregate: "COUNT(vendor_uid)"
    unit: "vendors"
  }
  kpi "Active Partners" {
    aggregate: "COUNT(vendor_uid)"
    filter: "status == 'Active'"
    unit: "vendors"
  }
  default_sort: "vendor_code asc"
  exports: ["csv", "json"]
}`;

export const VENDOR_WORKS_OMD = `@meta {
  title: "3rd-Party Works & Handoffs"
  code: "VW"
  icon: "GitFork"
  category: "External Process"
  schema_version: 2
  description: "Leg-by-leg outsourced work: pieces leave FG stock while at a vendor and come back only as returned, with turnaround & delay analysis"
}

@tenancy {
  mode: "strict_wall"
  tenant_field: "outlet_id"
  parent_rollup_roles: ["admin", "owner"]
}

@database {
  branch: "vendor_works_branch"
  store: "vendor_works"
  primary_key: "work_id"
  auto_id_format: "VW-{YYYY}-{SEQ:4}"
}

@access {
  roles: ["admin", "owner", "floor_supervisor"]
  screen_view: ["admin", "owner", "floor_supervisor"]
  can_create: ["admin", "owner", "floor_supervisor"]
  can_edit: ["admin", "owner", "floor_supervisor"]
  can_delete: ["admin"]
}

@schema {
  field "work_id" {
    label: "Work Leg ID"
    db_type: "string"
    ui_input: "readonly_badge"
    tier: "dynamic"
    show_in_form: true
    show_in_table: true
  }
  field "outlet_id" {
    label: "Plant / Outlet"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "static"
    options: ["OUTLET-A", "OUTLET-B"]
    default: "OUTLET-A"
    show_in_form: true
    show_in_table: true
  }
  field "batch_ref" {
    label: "Batch ID"
    db_type: "foreign_key"
    ui_input: "searchable_dropdown"
    tier: "dynamic"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "fg_sku" {
    label: "Finished Good"
    db_type: "string"
    ui_input: "text_box"
    tier: "dynamic"
    readonly: true
    show_in_form: true
    show_in_table: true
  }
  field "origin_batch_status" {
    label: "Batch Status at Dispatch"
    db_type: "string"
    ui_input: "text_box"
    tier: "dynamic"
    readonly: true
    show_in_form: false
    show_in_table: false
  }
  field "from_type" {
    label: "Pieces Come From"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "dynamic"
    options: ["Plant", "Vendor"]
    default: "Plant"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "prev_work_id" {
    label: "From Leg (vendor holding them)"
    db_type: "foreign_key"
    ui_input: "searchable_dropdown"
    tier: "dynamic"
    visible_when: "from_type == 'Vendor'"
    show_in_form: true
    show_in_table: true
  }
  field "hop_seq" {
    label: "Handoff Step #"
    db_type: "integer"
    ui_input: "number_box"
    tier: "dynamic"
    min: 1
    default: 1
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "from_place" {
    label: "From Place"
    db_type: "string"
    ui_input: "text_box"
    tier: "dynamic"
    suggest_from_history: true
    placeholder: "e.g., Bay A Forming (CH-01)"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "vendor_code" {
    label: "3rd-Party Vendor"
    db_type: "foreign_key"
    ui_input: "searchable_dropdown"
    tier: "dynamic"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "to_place" {
    label: "Next Place (Destination)"
    db_type: "string"
    ui_input: "text_box"
    tier: "dynamic"
    suggest_from_history: true
    placeholder: "e.g., Shree Balaji Zinc Coaters"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "process_step" {
    label: "Outsourced Process"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "dynamic"
    options: ["Zinc_Coating", "Lab_Testing", "Heat_Treatment", "Surface_Passivation"]
    default: "Zinc_Coating"
    show_in_form: true
    show_in_table: true
  }
  field "assigned_to" {
    label: "Coordinator / Owner"
    db_type: "string"
    ui_input: "text_box"
    tier: "dynamic"
    suggest_from_history: true
    default: "Ramesh Nair"
    show_in_form: true
    show_in_table: true
  }
  field "qty_sent_pcs" {
    label: "Qty Sent (pcs)"
    db_type: "integer"
    ui_input: "number_box"
    tier: "dynamic"
    min: 1
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "qty_returned_pcs" {
    label: "Qty Back In-House (pcs)"
    db_type: "integer"
    ui_input: "number_box"
    tier: "dynamic"
    min: 0
    default: 0
    show_in_form: false
    show_in_table: true
  }
  field "qty_forwarded_pcs" {
    label: "Sent On to Next Vendor (pcs)"
    db_type: "integer"
    ui_input: "number_box"
    tier: "dynamic"
    default: 0
    readonly: true
    show_in_form: false
    show_in_table: true
  }
  field "shortfall_pcs" {
    label: "Lost / Rejected at Vendor (pcs)"
    db_type: "computed_int"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    formula: "qty_sent_pcs - qty_returned_pcs - qty_forwarded_pcs"
    compute_when: "status == 'Returned'"
    alert_if: "> 0"
    show_in_form: false
    show_in_table: true
  }
  field "dispatched_at" {
    label: "Dispatched At"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    show_in_form: true
    show_in_table: true
  }
  field "due_at" {
    label: "Expected Return Due"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    show_in_form: true
    show_in_table: true
  }
  field "completed_at" {
    label: "Vendor Done / Returned At"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    show_in_form: true
    show_in_table: true
  }
  field "actual_hours" {
    label: "Time Taken (hrs)"
    db_type: "float"
    ui_input: "number_box"
    tier: "dynamic"
    default: 0
    show_in_form: true
    show_in_table: true
  }
  field "last_channel" {
    label: "Last Update Via"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "dynamic"
    options: ["Call", "WhatsApp", "In_Person"]
    default: "Call"
    show_in_form: true
    show_in_table: true
  }
  field "last_update_note" {
    label: "Latest Call / WhatsApp Note"
    db_type: "text"
    ui_input: "textarea"
    tier: "dynamic"
    show_in_form: true
    show_in_table: false
  }
  field "vendor_cost_inr" {
    label: "Job Charge (₹)"
    db_type: "currency"
    ui_input: "currency_box"
    tier: "dynamic"
    default: 0
    visible_to: ["admin", "owner"]
    show_in_form: true
    show_in_table: true
  }
  field "status" {
    label: "Current Leg Status"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "dynamic"
    options: ["Dispatched", "Vendor_Received", "In_Process", "Ready_For_Pickup", "Returned", "Delayed_Issue"]
    default: "Dispatched"
    show_in_form: true
    show_in_table: true
  }
}

@correlations {
  link "prev_work_id" {
    target_branch: "vendor_works_branch"
    target_store: "vendor_works"
    key_field: "work_id"
    display_field: "to_place"
    subtext_field: "qty_sent_pcs"
    filter: "status != 'Returned' && batch_ref == this.batch_ref"
    auto_fill {
      fg_sku: "fg_sku"
      origin_batch_status: "origin_batch_status"
    }
  }
  link "batch_ref" {
    target_branch: "production_branch"
    target_store: "batch_logs"
    key_field: "batch_id"
    display_field: "batch_id"
    subtext_field: "status"
    auto_fill {
      fg_sku: "fg_sku"
      origin_batch_status: "status"
    }
  }
  link "fg_sku" {
    target_branch: "fg_branch"
    target_store: "finished_goods"
    key_field: "fg_sku"
    display_field: "item_name"
    subtext_field: "available_pcs"
  }
  link "vendor_code" {
    target_branch: "vendor_directory_branch"
    target_store: "vendors"
    key_field: "vendor_code"
    display_field: "vendor_name"
    subtext_field: "phone"
    filter: "status != 'Paused'"
    auto_fill {
      to_place: "vendor_name"
    }
  }
}

@constraints {
  rule "vendor_leg_needs_source" {
    on: ["create"]
    when: "this.from_type == 'Vendor' && !this.prev_work_id"
    error_message: "Pick the leg the pieces are coming from (the vendor that has them now)."
  }
  rule "source_leg_still_out" {
    on: ["create"]
    when: "this.from_type == 'Vendor' && lookup.prev_work_id.status == 'Returned'"
    error_message: "That leg is already back in-house. Send the pieces from the plant instead."
  }
  rule "forward_within_source" {
    on: ["create"]
    when: "this.from_type == 'Vendor' && this.qty_sent_pcs > lookup.prev_work_id.qty_sent_pcs - lookup.prev_work_id.qty_forwarded_pcs"
    error_message: "More pieces than are still at that vendor."
  }
  rule "send_within_fg_stock" {
    on: ["create"]
    when: "this.from_type == 'Plant' && this.origin_batch_status == 'Completed' && this.qty_sent_pcs > lookup.fg_sku.available_pcs"
    error_message: "Not enough of this finished good in stock to send out."
  }
  rule "return_within_custody" {
    on: ["mark_returned"]
    when: "this.qty_returned_pcs + this.qty_forwarded_pcs > this.qty_sent_pcs"
    error_message: "More pieces back than were with this vendor (sent minus sent on)."
  }
}

@workflow {
  state_field: "status"
  initial: "Dispatched"
  lock_editing_in: ["Returned"]
  editable_when_locked: ["last_update_note", "last_channel", "vendor_cost_inr", "completed_at", "actual_hours"]
  transition "vendor_received" {
    from: ["Dispatched", "Delayed_Issue"]
    to: "Vendor_Received"
    label: "Vendor Received"
    allowed_roles: ["admin", "owner", "floor_supervisor"]
  }
  transition "in_process" {
    from: ["Dispatched", "Vendor_Received", "Ready_For_Pickup", "Delayed_Issue"]
    to: "In_Process"
    label: "In Process"
    allowed_roles: ["admin", "owner", "floor_supervisor"]
  }
  transition "ready_for_pickup" {
    from: ["Dispatched", "Vendor_Received", "In_Process", "Delayed_Issue"]
    to: "Ready_For_Pickup"
    label: "Ready for Pickup"
    allowed_roles: ["admin", "owner", "floor_supervisor"]
  }
  transition "flag_issue" {
    from: ["Dispatched", "Vendor_Received", "In_Process", "Ready_For_Pickup"]
    to: "Delayed_Issue"
    label: "Flag Delay / Defect"
    allowed_roles: ["admin", "owner", "floor_supervisor"]
  }
  transition "mark_returned" {
    from: ["Dispatched", "Vendor_Received", "In_Process", "Ready_For_Pickup", "Delayed_Issue"]
    to: "Returned"
    label: "Mark Returned"
    allowed_roles: ["admin", "owner", "floor_supervisor"]
    requires: ["qty_returned_pcs"]
  }
}

@automation {
  trigger "take_fg_out" {
    on: "record_created"
    when: "this.from_type == 'Plant' && this.origin_batch_status == 'Completed'"
    target_branch: "fg_branch"
    target_store: "finished_goods"
    match_key: "fg_sku == this.fg_sku"
    action: "decrement"
    target_field: "available_pcs"
    by_value: "this.qty_sent_pcs"
  }
  trigger "count_at_vendor" {
    on: "record_created"
    when: "this.from_type == 'Plant' && this.origin_batch_status == 'Completed'"
    target_branch: "fg_branch"
    target_store: "finished_goods"
    match_key: "fg_sku == this.fg_sku"
    action: "increment"
    target_field: "at_vendor_pcs"
    by_value: "this.qty_sent_pcs"
  }
  trigger "forward_from_source" {
    on: "record_created"
    when: "this.from_type == 'Vendor'"
    target_branch: "vendor_works_branch"
    target_store: "vendor_works"
    match_key: "work_id == this.prev_work_id"
    action: "increment"
    target_field: "qty_forwarded_pcs"
    by_value: "this.qty_sent_pcs"
  }
  trigger "return_fg" {
    on: "state_changed"
    when: "this.status == 'Returned' && this.origin_batch_status == 'Completed'"
    target_branch: "fg_branch"
    target_store: "finished_goods"
    match_key: "fg_sku == this.fg_sku"
    action: "increment"
    target_field: "available_pcs"
    by_value: "this.qty_returned_pcs"
  }
  trigger "clear_at_vendor" {
    on: "state_changed"
    when: "this.status == 'Returned' && this.origin_batch_status == 'Completed'"
    target_branch: "fg_branch"
    target_store: "finished_goods"
    match_key: "fg_sku == this.fg_sku"
    action: "decrement"
    target_field: "at_vendor_pcs"
    by_value: "this.qty_sent_pcs - this.qty_forwarded_pcs"
  }
}

@views {
  kpi "Outside Jobs Active" {
    aggregate: "COUNT(work_id)"
    filter: "status != 'Returned'"
    unit: "jobs"
  }
  kpi "Delayed / Issue Hops" {
    aggregate: "COUNT(work_id)"
    filter: "status == 'Delayed_Issue'"
    unit: "alerts"
  }
  kpi "Lost at Vendors" {
    aggregate: "SUM(shortfall_pcs)"
    unit: "pcs"
  }
  kpi "Average Turnaround" {
    aggregate: "AVG(actual_hours)"
    filter: "actual_hours > 0"
    unit: "hrs"
  }
  default_sort: "work_id desc"
  exports: ["csv", "json"]
}`;

// =========================================================================
// WORKSPACE 2: ni-msme ARTISAN CLUSTERS (Mothkur Handloom + Pembarthy Metalware)
// =========================================================================

export const CL_BATCH_LOG_OMD = `@meta {
  title: "Cluster Production Log"
  code: "BL"
  icon: "Factory"
  category: "Production"
  schema_version: 2
  description: "Production batches for Mothkur Handloom & Pembarthy Metalware with strict cluster isolation"
}

@tenancy {
  mode: "strict_wall"
  tenant_field: "cluster_id"
  parent_rollup_roles: ["admin"]
}

@database {
  branch: "cl_production_branch"
  store: "batch_logs"
  primary_key: "batch_id"
  auto_id_format: "CLB-{YYYY}-{SEQ:4}"
}

@access {
  roles: ["admin", "cluster_lead"]
  screen_view: ["admin", "cluster_lead"]
  can_create: ["admin", "cluster_lead"]
  can_edit: ["admin", "cluster_lead"]
  can_delete: ["admin"]
}

@schema {
  field "batch_id" {
    label: "Batch ID"
    db_type: "string"
    ui_input: "readonly_badge"
    tier: "dynamic"
    show_in_form: true
    show_in_table: true
  }
  field "cluster_id" {
    label: "Cluster"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "static"
    options: ["MOTHKUR_HANDLOOM", "PEMBARTHY_METALWARE"]
    default: "MOTHKUR_HANDLOOM"
    show_in_form: true
    show_in_table: true
  }
  field "machine_code" {
    label: "Loom / Machine Key"
    db_type: "foreign_key"
    ui_input: "searchable_dropdown"
    tier: "dynamic"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "material_sku" {
    label: "Materials"
    db_type: "string"
    ui_input: "readonly_badge"
    tier: "dynamic"
    show_in_form: false
    show_in_table: true
  }
  field "fg_sku" {
    label: "Finished Product"
    db_type: "foreign_key"
    ui_input: "searchable_dropdown"
    tier: "dynamic"
    show_in_form: true
    show_in_table: true
  }
  field "artisan_name" {
    label: "Artisan / Weaver"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    suggest_from_history: true
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "qty_issued_kg" {
    label: "Total Material Used (kg)"
    db_type: "computed_float"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    formula: "SUM(materials.qty_kg)"
    compute_when: "COUNT(materials) > 0"
    show_in_form: true
    show_in_table: true
  }
  field "unit_weight_kg" {
    label: "Std Material / pc (kg)"
    db_type: "float"
    precision: 3
    ui_input: "number_box"
    tier: "static"
    readonly: true
    show_in_form: false
    show_in_table: true
  }
  field "good_output_pcs" {
    label: "Good Pieces Made"
    db_type: "integer"
    ui_input: "number_box"
    tier: "dynamic"
    min: 1
    visible_when: "status != 'Running'"
    show_in_form: true
    show_in_table: true
  }
  field "scrap_pct" {
    label: "Defect / Waste %"
    db_type: "computed_float"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    formula: "((qty_issued_kg - good_output_pcs * unit_weight_kg) / qty_issued_kg) * 100"
    compute_when: "good_output_pcs > 0 && unit_weight_kg > 0"
    precision: 2
    alert_if: "> 10.0"
    show_in_form: true
    show_in_table: true
  }
  field "started_at" {
    label: "Started At"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    show_in_form: false
    show_in_table: true
  }
  field "status" {
    label: "Batch Status"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "dynamic"
    options: ["Running", "QC_Hold", "Completed"]
    default: "Running"
    show_in_form: true
    show_in_table: true
  }
}

@sub_schema {
  table "materials" {
    label: "Raw Materials Used"
    field "material_sku" {
      label: "Thread / Dye / Metal"
      db_type: "foreign_key"
      ui_input: "searchable_dropdown"
      show_in_form: true
      show_in_table: true
    }
    field "qty_kg" {
      label: "Qty (kg)"
      db_type: "float"
      ui_input: "number_box"
      min: 0.1
      show_in_form: true
      show_in_table: true
    }
  }
}

@correlations {
  link "machine_code" {
    target_branch: "cl_maintenance_branch"
    target_store: "machines"
    key_field: "machine_code"
    display_field: "machine_name"
    subtext_field: "cluster_id"
    filter: "status == 'Operational'"
  }
  link "materials.material_sku" {
    target_branch: "cl_inventory_branch"
    target_store: "raw_materials"
    key_field: "sku_code"
    display_field: "material_name"
    subtext_field: "available_stock_kg"
    filter: "available_stock_kg > 0"
  }
  link "fg_sku" {
    target_branch: "cl_fg_branch"
    target_store: "finished_goods"
    key_field: "fg_sku"
    display_field: "item_name"
    subtext_field: "available_pcs"
    auto_fill {
      unit_weight_kg: "unit_weight_kg"
    }
  }
}

@constraints {
  rule "prevent_busy_loom_or_machine" {
    on: ["create"]
    when: "lookup.machine_code.status != 'Operational'"
    error_message: "This Loom / Machine is currently Busy or under Maintenance."
  }
  rule "fg_required_to_complete" {
    on: ["complete_cluster_batch"]
    when: "!this.fg_sku"
    error_message: "Pick the product this batch makes before completing it."
  }
  rule "output_within_material" {
    on: ["complete_cluster_batch", "update"]
    when: "this.scrap_pct < 0"
    error_message: "More pieces than the material issued can make at the standard material per piece. Recount, or fix the product standard."
  }
  rule "prevent_material_overdraw" {
    on: ["create"]
    for_each: "materials"
    when: "this.qty_kg > lookup.material_sku.available_stock_kg"
    error_message: "Not enough thread/dye/metal stock in cluster inventory."
  }
}

@workflow {
  state_field: "status"
  initial: "Running"
  lock_editing_in: ["Completed"]
  transition "hold_qc" {
    from: "Running"
    to: "QC_Hold"
    label: "Flag Defect"
    allowed_roles: ["admin", "cluster_lead"]
  }
  transition "complete_cluster_batch" {
    from: ["Running", "QC_Hold"]
    to: "Completed"
    label: "Complete & Send to Outlet Stock"
    allowed_roles: ["admin", "cluster_lead"]
    requires: ["good_output_pcs"]
  }
}

@automation {
  trigger "deduct_cluster_material" {
    on: "record_created"
    for_each: "materials"
    target_branch: "cl_inventory_branch"
    target_store: "raw_materials"
    match_key: "sku_code == this.material_sku"
    action: "decrement"
    target_field: "available_stock_kg"
    by_value: "this.qty_kg"
  }
  trigger "lock_cluster_machine" {
    on: "record_created"
    when: "this.status == 'Running'"
    target_branch: "cl_maintenance_branch"
    target_store: "machines"
    match_key: "machine_code == this.machine_code"
    action: "set"
    target_field: "status"
    by_value: "'Busy'"
  }
  trigger "free_cluster_machine" {
    on: "state_changed"
    when: "this.status == 'Completed'"
    target_branch: "cl_maintenance_branch"
    target_store: "machines"
    match_key: "machine_code == this.machine_code"
    action: "set"
    target_field: "status"
    by_value: "'Operational'"
  }
  trigger "credit_cluster_fg" {
    on: "state_changed"
    when: "this.status == 'Completed'"
    target_branch: "cl_fg_branch"
    target_store: "finished_goods"
    match_key: "fg_sku == this.fg_sku"
    action: "increment"
    target_field: "available_pcs"
    by_value: "this.good_output_pcs"
  }
}

@views {
  kpi "Total Good Pieces" {
    aggregate: "SUM(good_output_pcs)"
    unit: "pcs"
  }
  kpi "Active Batches" {
    aggregate: "COUNT(batch_id)"
    filter: "status == 'Running'"
  }
  kpi "QC / Defect Holds" {
    aggregate: "COUNT(batch_id)"
    filter: "status == 'QC_Hold'"
  }
  default_sort: "batch_id desc"
  exports: ["csv", "json"]
}`;

export const CL_MACHINES_OMD = `@meta {
  title: "Cluster Looms & Machines"
  code: "MC"
  icon: "Cpu"
  category: "Assets"
  schema_version: 1
  description: "Mothkur Handlooms & Pembarthy Metalware machines with maintenance & runtime timestamps"
}

@tenancy {
  mode: "strict_wall"
  tenant_field: "cluster_id"
  parent_rollup_roles: ["admin"]
}

@database {
  branch: "cl_maintenance_branch"
  store: "machines"
  primary_key: "machine_uid"
  auto_id_format: "CLA-{SEQ:4}"
  secondary_keys: ["machine_code"]
}

@access {
  roles: ["admin", "cluster_lead"]
  screen_view: ["admin", "cluster_lead"]
  can_create: ["admin"]
  can_edit: ["admin", "cluster_lead"]
  can_delete: ["admin"]
}

@schema {
  field "machine_uid" {
    label: "System PK"
    db_type: "string"
    ui_input: "readonly_badge"
    tier: "static"
    show_in_form: true
    show_in_table: true
  }
  field "cluster_id" {
    label: "Cluster"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "static"
    options: ["MOTHKUR_HANDLOOM", "PEMBARTHY_METALWARE"]
    default: "MOTHKUR_HANDLOOM"
    show_in_form: true
    show_in_table: true
  }
  field "machine_code" {
    label: "Asset Key (SK)"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "machine_name" {
    label: "Asset Name"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "line_zone" {
    label: "Shed / Workshop"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    show_in_form: true
    show_in_table: true
  }
  field "status" {
    label: "Status"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "dynamic"
    options: ["Operational", "Busy", "Maintenance", "Offline"]
    default: "Operational"
    show_in_form: true
    show_in_table: true
  }
  field "in_operation_since" {
    label: "Running Since"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    show_in_form: false
    show_in_table: true
  }
  field "down_since" {
    label: "Down Since"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    show_in_form: false
    show_in_table: true
  }
  field "last_maintenance_at" {
    label: "Last Maintenance"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    show_in_form: true
    show_in_table: true
  }
  field "total_run_hours" {
    label: "Run Hours"
    db_type: "float"
    ui_input: "number_box"
    tier: "dynamic"
    default: 0
    show_in_form: true
    show_in_table: true
  }
}

@workflow {
  state_field: "status"
  initial: "Operational"
  lock_editing_in: ["Busy"]
  transition "start_maint" {
    from: ["Operational", "Offline"]
    to: "Maintenance"
    label: "Log Maintenance"
    allowed_roles: ["admin", "cluster_lead"]
  }
  transition "finish_maint" {
    from: ["Maintenance", "Offline", "Busy"]
    to: "Operational"
    label: "Mark Working"
    allowed_roles: ["admin", "cluster_lead"]
  }
}

@views {
  kpi "Working Assets" {
    aggregate: "COUNT(machine_uid)"
    filter: "status == 'Operational'"
  }
  kpi "Currently Busy" {
    aggregate: "COUNT(machine_uid)"
    filter: "status == 'Busy'"
  }
  kpi "Under Maintenance" {
    aggregate: "COUNT(machine_uid)"
    filter: "status == 'Maintenance'"
  }
  default_sort: "machine_code asc"
  exports: ["csv", "json"]
}`;

export const CL_RAW_MATERIALS_OMD = `@meta {
  title: "Threads, Dyes & Metals"
  code: "RM"
  icon: "Boxes"
  category: "Inventory"
  schema_version: 2
  description: "Cluster raw materials with static supplier/cost history & strict cluster isolation"
}

@tenancy {
  mode: "strict_wall"
  tenant_field: "cluster_id"
  parent_rollup_roles: ["admin"]
}

@database {
  branch: "cl_inventory_branch"
  store: "raw_materials"
  primary_key: "sku_code"
  auto_id_format: "CRM-{SEQ:3}"
}

@access {
  roles: ["admin", "cluster_lead"]
  screen_view: ["admin", "cluster_lead"]
  can_create: ["admin", "cluster_lead"]
  can_edit: ["admin", "cluster_lead"]
  can_delete: ["admin"]
}

@schema {
  field "sku_code" {
    label: "SKU"
    db_type: "string"
    ui_input: "readonly_badge"
    tier: "static"
    show_in_form: true
    show_in_table: true
  }
  field "cluster_id" {
    label: "Cluster"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "static"
    options: ["MOTHKUR_HANDLOOM", "PEMBARTHY_METALWARE"]
    default: "MOTHKUR_HANDLOOM"
    show_in_form: true
    show_in_table: true
  }
  field "material_name" {
    label: "Material Name"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "supplier_name" {
    label: "Supplier"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "supplier_state" {
    label: "Supplier State"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "static"
    options: ["Maharashtra", "Gujarat", "Karnataka", "Telangana", "Andhra_Pradesh", "Tamil_Nadu", "Haryana", "Jharkhand", "Delhi", "Other_State"]
    default: "Telangana"
    show_in_form: true
    show_in_table: false
  }
  field "hsn_code" {
    label: "HSN Code"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    placeholder: "e.g., 5205"
    pattern: "^[0-9]{4,8}$"
    show_in_form: true
    show_in_table: true
  }
  field "gst_rate_pct" {
    label: "GST Rate (%)"
    db_type: "float"
    ui_input: "number_box"
    tier: "static"
    default: 5
    min: 0
    show_in_form: true
    show_in_table: true
  }
  field "cost_per_kg_inr" {
    label: "Rate / kg (₹, moving avg)"
    db_type: "currency"
    ui_input: "currency_box"
    tier: "static"
    default: 420
    show_in_form: true
    show_in_table: true
  }
  field "available_stock_kg" {
    label: "Stock (kg)"
    db_type: "float"
    ui_input: "number_box"
    tier: "dynamic"
    min: 0
    alert_if: "available_stock_kg <= reorder_level_kg"
    required: true
    posted_only: true
    show_in_form: true
    show_in_table: true
  }
  field "reorder_level_kg" {
    label: "Reorder Level (kg)"
    db_type: "float"
    ui_input: "number_box"
    tier: "static"
    min: 1
    default: 40
    show_in_form: true
    show_in_table: true
  }
  field "stock_status" {
    label: "Status"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "dynamic"
    options: ["In_Stock", "Low_Stock", "Out_of_Stock"]
    default: "In_Stock"
    show_in_form: true
    show_in_table: true
  }
}

@automation {
  rule "cl_low_stock" {
    on: "before_save"
    when: "this.available_stock_kg > 0 && this.available_stock_kg <= this.reorder_level_kg"
    set_field: "stock_status"
    to_value: "Low_Stock"
  }
  rule "cl_out_of_stock" {
    on: "before_save"
    when: "this.available_stock_kg <= 0"
    set_field: "stock_status"
    to_value: "Out_of_Stock"
  }
  rule "cl_in_stock" {
    on: "before_save"
    when: "this.available_stock_kg > this.reorder_level_kg"
    set_field: "stock_status"
    to_value: "In_Stock"
  }
}

@views {
  kpi "Total Stock" {
    aggregate: "SUM(available_stock_kg)"
    unit: "kg"
  }
  kpi "Low Stock Warnings" {
    aggregate: "COUNT(sku_code)"
    filter: "stock_status == 'Low_Stock'"
  }
  default_sort: "sku_code asc"
  exports: ["csv", "json"]
}`;

export const CL_PURCHASE_ORDERS_OMD = `@meta {
  title: "Cluster Material POs"
  code: "PO"
  icon: "Truck"
  category: "Procurement"
  schema_version: 3
  description: "Thread, dye & brass POs: delivery delays, goods receipt with QC rejects and lot capture, GST bill, part payments and moving-average cost"
}

@tenancy {
  mode: "strict_wall"
  tenant_field: "cluster_id"
  parent_rollup_roles: ["admin"]
}

@database {
  branch: "cl_po_branch"
  store: "purchase_orders"
  primary_key: "po_id"
  auto_id_format: "CPO-{YYYY}-{SEQ:4}"
}

@access {
  roles: ["admin", "cluster_lead"]
  screen_view: ["admin", "cluster_lead"]
  can_create: ["admin", "cluster_lead"]
  can_edit: ["admin", "cluster_lead"]
  can_delete: ["admin"]
}

@schema {
  field "po_id" {
    label: "PO Number"
    db_type: "string"
    ui_input: "readonly_badge"
    tier: "dynamic"
    show_in_form: true
    show_in_table: true
  }
  field "cluster_id" {
    label: "Cluster"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "static"
    options: ["MOTHKUR_HANDLOOM", "PEMBARTHY_METALWARE"]
    default: "MOTHKUR_HANDLOOM"
    show_in_form: true
    show_in_table: true
  }
  field "material_sku" {
    label: "Raw Material SKU"
    db_type: "foreign_key"
    ui_input: "searchable_dropdown"
    tier: "dynamic"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "supplier_name" {
    label: "Supplier"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "supplier_state" {
    label: "Supplier State"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "static"
    options: ["Maharashtra", "Gujarat", "Karnataka", "Telangana", "Andhra_Pradesh", "Tamil_Nadu", "Haryana", "Jharkhand", "Delhi", "Other_State"]
    default: "Telangana"
    show_in_form: true
    show_in_table: false
  }
  field "supply_type" {
    label: "Supply"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "dynamic"
    options: ["Intra_State", "Inter_State"]
    readonly: true
    show_in_form: false
    show_in_table: true
  }
  field "hsn_code" {
    label: "HSN"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    readonly: true
    show_in_form: false
    show_in_table: true
  }
  field "gst_rate_pct" {
    label: "GST %"
    db_type: "float"
    ui_input: "number_box"
    tier: "static"
    readonly: true
    show_in_form: true
    show_in_table: true
  }
  field "ordered_qty_kg" {
    label: "Ordered Qty (kg)"
    db_type: "float"
    ui_input: "number_box"
    tier: "dynamic"
    min: 1
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "po_rate_inr" {
    label: "PO Rate / kg (₹)"
    db_type: "currency"
    ui_input: "currency_box"
    tier: "static"
    visible_to: ["admin", "cluster_lead"]
    show_in_form: true
    show_in_table: true
  }
  field "po_total_inr" {
    label: "Order Value excl. GST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "ordered_qty_kg * po_rate_inr"
    visible_to: ["admin", "cluster_lead"]
    show_in_form: true
    show_in_table: true
  }
  field "expected_delivery_at" {
    label: "Expected Delivery"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "received_qty_kg" {
    label: "Received (kg)"
    db_type: "float"
    ui_input: "number_box"
    tier: "dynamic"
    min: 0.1
    show_in_form: false
    show_in_table: true
  }
  field "accepted_qty_kg" {
    label: "Accepted after QC (kg)"
    db_type: "float"
    ui_input: "number_box"
    tier: "dynamic"
    min: 0
    show_in_form: false
    show_in_table: true
  }
  field "rejected_qty_kg" {
    label: "Rejected at Receipt (kg)"
    db_type: "computed_float"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "received_qty_kg - accepted_qty_kg"
    compute_when: "received_qty_kg > 0 && accepted_qty_kg >= 0"
    alert_if: "> 0"
    show_in_form: false
    show_in_table: true
  }
  field "rejection_note" {
    label: "Rejection Reason"
    db_type: "string"
    ui_input: "text_box"
    tier: "dynamic"
    placeholder: "e.g., surface seams on 2 coils"
    show_in_form: true
    show_in_table: false
  }
  field "heat_lot_no" {
    label: "Supplier Lot No."
    db_type: "string"
    ui_input: "text_box"
    tier: "dynamic"
    placeholder: "From the bag / drum label"
    show_in_form: false
    show_in_table: true
  }
  field "mtc_no" {
    label: "Test / Quality Cert No."
    db_type: "string"
    ui_input: "text_box"
    tier: "dynamic"
    placeholder: "Can be added after receipt"
    show_in_form: true
    show_in_table: false
  }
  field "received_at" {
    label: "Received At"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    show_in_form: false
    show_in_table: true
  }
  field "bill_taxable_inr" {
    label: "Bill excl. GST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "accepted_qty_kg * po_rate_inr"
    compute_when: "accepted_qty_kg > 0"
    visible_to: ["admin", "cluster_lead"]
    show_in_form: false
    show_in_table: true
  }
  field "gst_inr" {
    label: "Input GST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "bill_taxable_inr * gst_rate_pct / 100"
    compute_when: "accepted_qty_kg > 0"
    visible_to: ["admin", "cluster_lead"]
    show_in_form: false
    show_in_table: true
  }
  field "cgst_inr" {
    label: "CGST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "bill_taxable_inr * gst_rate_pct / 200"
    compute_when: "accepted_qty_kg > 0 && supply_type == 'Intra_State'"
    show_in_form: false
    show_in_table: true
  }
  field "sgst_inr" {
    label: "SGST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "gst_inr - cgst_inr"
    compute_when: "accepted_qty_kg > 0 && supply_type == 'Intra_State'"
    show_in_form: false
    show_in_table: true
  }
  field "igst_inr" {
    label: "IGST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "bill_taxable_inr * gst_rate_pct / 100"
    compute_when: "accepted_qty_kg > 0 && supply_type == 'Inter_State'"
    show_in_form: false
    show_in_table: true
  }
  field "bill_total_inr" {
    label: "Bill Total incl. GST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "bill_taxable_inr + gst_inr"
    compute_when: "accepted_qty_kg > 0"
    visible_to: ["admin", "cluster_lead"]
    show_in_form: false
    show_in_table: true
  }
  field "debit_note_inr" {
    label: "Debit Note for Rejects (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "rejected_qty_kg * po_rate_inr * (1 + gst_rate_pct / 100)"
    compute_when: "rejected_qty_kg > 0"
    visible_to: ["admin", "cluster_lead"]
    show_in_form: false
    show_in_table: true
  }
  field "amount_paid_inr" {
    label: "Paid (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "SUM(payments.amount_inr)"
    show_in_form: false
    show_in_table: true
  }
  field "balance_due_inr" {
    label: "Balance Due (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "bill_total_inr - amount_paid_inr"
    compute_when: "accepted_qty_kg > 0"
    show_in_form: false
    show_in_table: true
  }
  field "payment_status" {
    label: "Payment Status"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "dynamic"
    options: ["Unpaid", "Partial", "Paid"]
    default: "Unpaid"
    readonly: true
    show_in_form: false
    show_in_table: true
  }
  field "paid_at" {
    label: "Fully Paid At"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    show_in_form: false
    show_in_table: true
  }
  field "po_status" {
    label: "Delivery Status"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "dynamic"
    options: ["Ordered", "In_Transit", "Delayed", "Received"]
    default: "Ordered"
    show_in_form: true
    show_in_table: true
  }
}

@sub_schema {
  table "payments" {
    label: "Payments"
    field "paid_on" {
      label: "Paid On"
      db_type: "datetime"
      ui_input: "datetime_picker"
      show_in_form: false
      show_in_table: true
    }
    field "amount_inr" {
      label: "Amount (₹)"
      db_type: "currency"
      ui_input: "currency_box"
      min: 0.01
      show_in_form: false
      show_in_table: true
    }
    field "mode" {
      label: "Mode"
      db_type: "enum"
      ui_input: "dropdown"
      options: ["Bank", "UPI", "Cash", "Cheque"]
      default: "Bank"
      show_in_form: false
      show_in_table: true
    }
    field "reference" {
      label: "UTR / Cheque No."
      db_type: "string"
      ui_input: "text_box"
      show_in_form: false
      show_in_table: true
    }
    field "recorded_by" {
      label: "Recorded By"
      db_type: "string"
      ui_input: "text_box"
      show_in_form: false
      show_in_table: true
    }
  }
}

@correlations {
  link "material_sku" {
    target_branch: "cl_inventory_branch"
    target_store: "raw_materials"
    key_field: "sku_code"
    display_field: "material_name"
    subtext_field: "supplier_name"
    auto_fill {
      supplier_name: "supplier_name"
      supplier_state: "supplier_state"
      po_rate_inr: "cost_per_kg_inr"
      hsn_code: "hsn_code"
      gst_rate_pct: "gst_rate_pct"
    }
  }
}

@constraints {
  rule "gst_rate_set" {
    on: ["create"]
    when: "!(this.gst_rate_pct >= 0)"
    error_message: "Set the GST rate (and HSN) on the raw material master before raising a PO for it."
  }
  rule "over_receipt_tolerance" {
    on: ["receive_cl_po"]
    when: "this.received_qty_kg > this.ordered_qty_kg * 1.1"
    error_message: "Received more than 10% over the PO quantity. Amend the PO before booking the excess."
  }
  rule "accepted_within_received" {
    on: ["receive_cl_po"]
    when: "this.accepted_qty_kg > this.received_qty_kg"
    error_message: "Accepted kg can't be more than the kg received."
  }
}

@workflow {
  state_field: "po_status"
  initial: "Ordered"
  lock_editing_in: ["Received"]
  editable_when_locked: ["payments", "mtc_no", "rejection_note"]
  transition "mark_cl_in_transit" {
    from: ["Ordered", "Delayed"]
    to: "In_Transit"
    label: "Mark In Transit"
    allowed_roles: ["admin", "cluster_lead"]
  }
  transition "mark_cl_delayed" {
    from: ["Ordered", "In_Transit"]
    to: "Delayed"
    label: "Flag Delay"
    allowed_roles: ["admin", "cluster_lead"]
  }
  transition "receive_cl_po" {
    from: ["Ordered", "In_Transit", "Delayed"]
    to: "Received"
    label: "Receive & Restock"
    allowed_roles: ["admin", "cluster_lead"]
    requires: ["received_qty_kg", "accepted_qty_kg"]
  }
}

@automation {
  trigger "revalue_cl_material" {
    on: "state_changed"
    when: "this.po_status == 'Received' && this.accepted_qty_kg > 0"
    target_branch: "cl_inventory_branch"
    target_store: "raw_materials"
    match_key: "sku_code == this.material_sku"
    action: "set"
    target_field: "cost_per_kg_inr"
    by_value: "(target.available_stock_kg * target.cost_per_kg_inr + this.accepted_qty_kg * this.po_rate_inr) / (target.available_stock_kg + this.accepted_qty_kg)"
  }
  trigger "restock_cl_material" {
    on: "state_changed"
    when: "this.po_status == 'Received'"
    target_branch: "cl_inventory_branch"
    target_store: "raw_materials"
    match_key: "sku_code == this.material_sku"
    action: "increment"
    target_field: "available_stock_kg"
    by_value: "this.accepted_qty_kg"
  }
  rule "intra_state_supply" {
    on: "before_save"
    when: "this.supplier_state == 'Telangana'"
    set_field: "supply_type"
    to_value: "Intra_State"
  }
  rule "inter_state_supply" {
    on: "before_save"
    when: "this.supplier_state != 'Telangana'"
    set_field: "supply_type"
    to_value: "Inter_State"
  }
  rule "payment_paid" {
    on: "before_save"
    when: "this.balance_due_inr <= 0 && (this.amount_paid_inr > 0)"
    set_field: "payment_status"
    to_value: "Paid"
  }
  rule "payment_partial" {
    on: "before_save"
    when: "this.amount_paid_inr > 0 && this.balance_due_inr > 0"
    set_field: "payment_status"
    to_value: "Partial"
  }
  rule "payment_unpaid" {
    on: "before_save"
    when: "!(this.amount_paid_inr > 0)"
    set_field: "payment_status"
    to_value: "Unpaid"
  }
}

@views {
  kpi "Open / Delayed POs" {
    aggregate: "COUNT(po_id)"
    filter: "po_status != 'Received'"
  }
  kpi "Payables Due" {
    aggregate: "SUM(balance_due_inr)"
    unit: "₹"
    filter: "balance_due_inr > 0"
  }
  kpi "Rejected at Receipt" {
    aggregate: "SUM(rejected_qty_kg)"
    unit: "kg"
  }
  default_sort: "po_id desc"
  exports: ["csv", "json", "tally_xml"]
}`;

export const CL_FINISHED_GOODS_OMD = `@meta {
  title: "Cluster Finished Goods"
  code: "FG"
  icon: "PackageCheck"
  category: "Inventory"
  schema_version: 2
  description: "Handloom sarees & Pembarthy brassware stock ready for outlet & bulk orders"
}

@tenancy {
  mode: "strict_wall"
  tenant_field: "cluster_id"
  parent_rollup_roles: ["admin"]
}

@database {
  branch: "cl_fg_branch"
  store: "finished_goods"
  primary_key: "fg_sku"
  auto_id_format: "CFG-{SEQ:3}"
}

@access {
  roles: ["admin", "cluster_lead"]
  screen_view: ["admin", "cluster_lead"]
  can_create: ["admin", "cluster_lead"]
  can_edit: ["admin", "cluster_lead"]
  can_delete: ["admin"]
}

@schema {
  field "fg_sku" {
    label: "Product SKU"
    db_type: "string"
    ui_input: "readonly_badge"
    tier: "static"
    show_in_form: true
    show_in_table: true
  }
  field "cluster_id" {
    label: "Cluster"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "static"
    options: ["MOTHKUR_HANDLOOM", "PEMBARTHY_METALWARE"]
    default: "MOTHKUR_HANDLOOM"
    show_in_form: true
    show_in_table: true
  }
  field "item_name" {
    label: "Finished Item Name"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "unit_selling_price_inr" {
    label: "Outlet Price (₹)"
    db_type: "currency"
    ui_input: "currency_box"
    tier: "static"
    default: 1800
    show_in_form: true
    show_in_table: true
  }
  field "unit_weight_kg" {
    label: "Std Material / pc (kg)"
    db_type: "float"
    precision: 3
    ui_input: "number_box"
    tier: "static"
    placeholder: "e.g., 0.55 for a cotton saree"
    show_in_form: true
    show_in_table: true
  }
  field "hsn_code" {
    label: "HSN Code"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    placeholder: "e.g., 5208"
    pattern: "^[0-9]{4,8}$"
    show_in_form: true
    show_in_table: true
  }
  field "gst_rate_pct" {
    label: "GST Rate (%)"
    db_type: "float"
    ui_input: "number_box"
    tier: "static"
    default: 5
    min: 0
    show_in_form: true
    show_in_table: true
  }
  field "available_pcs" {
    label: "Ready Stock (pcs)"
    db_type: "integer"
    ui_input: "number_box"
    tier: "dynamic"
    min: 0
    posted_only: true
    alert_if: "< 15"
    show_in_form: true
    show_in_table: true
  }
}

@views {
  kpi "Finished Pieces Ready" {
    aggregate: "SUM(available_pcs)"
    unit: "pcs"
  }
  default_sort: "fg_sku asc"
  exports: ["csv", "json"]
}`;

export const CL_SALES_ORDERS_OMD = `@meta {
  title: "Outlet & Bulk Sales"
  code: "SL"
  icon: "ShoppingBag"
  category: "Sales & CA"
  schema_version: 3
  description: "Cluster outlet sales & wholesale orders: GST invoice, e-way bill, part payments and credit notes"
}

@tenancy {
  mode: "strict_wall"
  tenant_field: "cluster_id"
  parent_rollup_roles: ["admin"]
}

@database {
  branch: "cl_sales_branch"
  store: "outlet_orders"
  primary_key: "order_id"
  auto_id_format: "CSL-{YYYY}-{SEQ:4}"
}

@access {
  roles: ["admin", "cluster_lead"]
  screen_view: ["admin", "cluster_lead"]
  can_create: ["admin", "cluster_lead"]
  can_edit: ["admin", "cluster_lead"]
  can_delete: ["admin"]
}

@schema {
  field "order_id" {
    label: "Invoice ID"
    db_type: "string"
    ui_input: "readonly_badge"
    tier: "dynamic"
    show_in_form: true
    show_in_table: true
  }
  field "cluster_id" {
    label: "Cluster"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "static"
    options: ["MOTHKUR_HANDLOOM", "PEMBARTHY_METALWARE"]
    default: "MOTHKUR_HANDLOOM"
    show_in_form: true
    show_in_table: true
  }
  field "order_type" {
    label: "Channel"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "dynamic"
    options: ["Outlet_Sale", "Bulk_Order"]
    default: "Outlet_Sale"
    show_in_form: true
    show_in_table: true
  }
  field "fg_sku" {
    label: "Finished Good SKU"
    db_type: "foreign_key"
    ui_input: "searchable_dropdown"
    tier: "dynamic"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "customer_name" {
    label: "Customer / Buyer"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    required: true
    suggest_from_history: true
    show_in_form: true
    show_in_table: true
  }
  field "customer_gstin" {
    label: "Customer GSTIN"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    placeholder: "27ABCDE1234F1Z5"
    pattern: "^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$"
    show_in_form: true
    show_in_table: false
  }
  field "place_of_supply" {
    label: "Place of Supply"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "static"
    options: ["Maharashtra", "Gujarat", "Karnataka", "Telangana", "Andhra_Pradesh", "Tamil_Nadu", "Haryana", "Jharkhand", "Delhi", "Other_State"]
    default: "Telangana"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "supply_type" {
    label: "Supply"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "dynamic"
    options: ["Intra_State", "Inter_State"]
    readonly: true
    show_in_form: false
    show_in_table: true
  }
  field "qty_pcs" {
    label: "Qty (pcs)"
    db_type: "integer"
    ui_input: "number_box"
    tier: "dynamic"
    default: 10
    min: 1
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "unit_price_inr" {
    label: "Price / pc excl. GST (₹)"
    db_type: "currency"
    ui_input: "currency_box"
    tier: "static"
    default: 1800
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "hsn_code" {
    label: "HSN"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    readonly: true
    show_in_form: false
    show_in_table: true
  }
  field "gst_rate_pct" {
    label: "GST %"
    db_type: "float"
    ui_input: "number_box"
    tier: "static"
    readonly: true
    show_in_form: true
    show_in_table: true
  }
  field "taxable_value_inr" {
    label: "Taxable Value (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "qty_pcs * unit_price_inr"
    show_in_form: true
    show_in_table: true
  }
  field "gst_inr" {
    label: "GST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "taxable_value_inr * gst_rate_pct / 100"
    show_in_form: false
    show_in_table: true
  }
  field "cgst_inr" {
    label: "CGST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "taxable_value_inr * gst_rate_pct / 200"
    compute_when: "supply_type == 'Intra_State'"
    show_in_form: false
    show_in_table: true
  }
  field "sgst_inr" {
    label: "SGST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "gst_inr - cgst_inr"
    compute_when: "supply_type == 'Intra_State'"
    show_in_form: false
    show_in_table: true
  }
  field "igst_inr" {
    label: "IGST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "taxable_value_inr * gst_rate_pct / 100"
    compute_when: "supply_type == 'Inter_State'"
    show_in_form: false
    show_in_table: true
  }
  field "order_total_inr" {
    label: "Invoice Total incl. GST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "taxable_value_inr + gst_inr"
    show_in_form: true
    show_in_table: true
  }
  field "eway_bill_no" {
    label: "E-way Bill No."
    db_type: "string"
    ui_input: "text_box"
    tier: "dynamic"
    placeholder: "12 digits, needed above ₹50,000"
    pattern: "^[0-9]{12}$"
    show_in_form: true
    show_in_table: false
  }
  field "amount_paid_inr" {
    label: "Paid (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "SUM(payments.amount_inr)"
    show_in_form: false
    show_in_table: true
  }
  field "credited_inr" {
    label: "Credit Notes (₹)"
    db_type: "currency"
    ui_input: "currency_box"
    tier: "dynamic"
    default: 0
    readonly: true
    show_in_form: false
    show_in_table: true
  }
  field "returned_pcs" {
    label: "Returned (pcs)"
    db_type: "integer"
    ui_input: "number_box"
    tier: "dynamic"
    default: 0
    readonly: true
    show_in_form: false
    show_in_table: false
  }
  field "balance_due_inr" {
    label: "Balance Due (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "order_total_inr - amount_paid_inr - credited_inr"
    show_in_form: false
    show_in_table: true
  }
  field "payment_status" {
    label: "Payment Status"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "dynamic"
    options: ["Unpaid", "Partial", "Paid"]
    default: "Unpaid"
    readonly: true
    show_in_form: false
    show_in_table: true
  }
  field "paid_at" {
    label: "Fully Paid At"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    show_in_form: false
    show_in_table: true
  }
  field "dispatched_at" {
    label: "Dispatched At"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    show_in_form: false
    show_in_table: false
  }
  field "invoiced_at" {
    label: "Invoiced At"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    show_in_form: false
    show_in_table: true
  }
  field "status" {
    label: "Dispatch Status"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "dynamic"
    options: ["Draft", "Dispatched", "Invoiced"]
    default: "Draft"
    show_in_form: true
    show_in_table: true
  }
}

@sub_schema {
  table "payments" {
    label: "Payments"
    field "paid_on" {
      label: "Paid On"
      db_type: "datetime"
      ui_input: "datetime_picker"
      show_in_form: false
      show_in_table: true
    }
    field "amount_inr" {
      label: "Amount (₹)"
      db_type: "currency"
      ui_input: "currency_box"
      min: 0.01
      show_in_form: false
      show_in_table: true
    }
    field "mode" {
      label: "Mode"
      db_type: "enum"
      ui_input: "dropdown"
      options: ["Bank", "UPI", "Cash", "Cheque"]
      default: "Bank"
      show_in_form: false
      show_in_table: true
    }
    field "reference" {
      label: "UTR / Cheque No."
      db_type: "string"
      ui_input: "text_box"
      show_in_form: false
      show_in_table: true
    }
    field "recorded_by" {
      label: "Recorded By"
      db_type: "string"
      ui_input: "text_box"
      show_in_form: false
      show_in_table: true
    }
  }
}

@correlations {
  link "fg_sku" {
    target_branch: "cl_fg_branch"
    target_store: "finished_goods"
    key_field: "fg_sku"
    display_field: "item_name"
    subtext_field: "available_pcs"
    filter: "available_pcs > 0"
    auto_fill {
      unit_price_inr: "unit_selling_price_inr"
      hsn_code: "hsn_code"
      gst_rate_pct: "gst_rate_pct"
    }
  }
}

@constraints {
  rule "prevent_cl_fg_overdraw" {
    on: ["create", "dispatch_cl_order"]
    when: "this.qty_pcs > lookup.fg_sku.available_pcs"
    error_message: "Not enough finished goods stock in cluster outlet."
  }
  rule "gst_rate_set" {
    on: ["create"]
    when: "!(this.gst_rate_pct >= 0)"
    error_message: "Set the GST rate (and HSN) on the finished good before invoicing it."
  }
  rule "eway_bill_needed" {
    on: ["dispatch_cl_order"]
    when: "this.order_total_inr > 50000 && !this.eway_bill_no"
    error_message: "Goods worth more than ₹50,000 need an e-way bill. Enter its 12-digit number on the order, then dispatch."
  }
}

@workflow {
  state_field: "status"
  initial: "Draft"
  lock_editing_in: ["Invoiced"]
  editable_when_locked: ["payments"]
  transition "dispatch_cl_order" {
    from: "Draft"
    to: "Dispatched"
    label: "Dispatch Order"
    allowed_roles: ["admin", "cluster_lead"]
  }
  transition "invoice_cl_order" {
    from: ["Dispatched"]
    to: "Invoiced"
    label: "Finalize Audit"
    allowed_roles: ["admin"]
  }
}

@automation {
  trigger "deduct_cl_fg" {
    on: "state_changed"
    when: "this.status == 'Dispatched'"
    target_branch: "cl_fg_branch"
    target_store: "finished_goods"
    match_key: "fg_sku == this.fg_sku"
    action: "decrement"
    target_field: "available_pcs"
    by_value: "this.qty_pcs"
  }
  rule "intra_state_supply" {
    on: "before_save"
    when: "this.place_of_supply == 'Telangana'"
    set_field: "supply_type"
    to_value: "Intra_State"
  }
  rule "inter_state_supply" {
    on: "before_save"
    when: "this.place_of_supply != 'Telangana'"
    set_field: "supply_type"
    to_value: "Inter_State"
  }
  rule "payment_paid" {
    on: "before_save"
    when: "this.balance_due_inr <= 0 && (this.amount_paid_inr > 0 || this.credited_inr > 0)"
    set_field: "payment_status"
    to_value: "Paid"
  }
  rule "payment_partial" {
    on: "before_save"
    when: "this.amount_paid_inr > 0 && this.balance_due_inr > 0"
    set_field: "payment_status"
    to_value: "Partial"
  }
  rule "payment_unpaid" {
    on: "before_save"
    when: "!(this.amount_paid_inr > 0 || this.credited_inr > 0)"
    set_field: "payment_status"
    to_value: "Unpaid"
  }
}

@views {
  kpi "Cluster Sales excl. GST" {
    aggregate: "SUM(taxable_value_inr)"
    unit: "₹"
  }
  kpi "Receivables Due" {
    aggregate: "SUM(balance_due_inr)"
    unit: "₹"
    filter: "balance_due_inr > 0 && status != 'Draft'"
  }
  default_sort: "order_id desc"
  exports: ["csv", "json", "tally_xml"]
}`;

export const CL_EXPENSES_OMD = `@meta {
  title: "Bills, Rent & Maintenance"
  code: "EX"
  icon: "Wallet"
  category: "Finance"
  schema_version: 2
  description: "Current/electricity bills, shed rent, loom/lathe maintenance & wages with payment timestamps"
}

@tenancy {
  mode: "strict_wall"
  tenant_field: "cluster_id"
  parent_rollup_roles: ["admin"]
}

@database {
  branch: "cl_expense_branch"
  store: "expenses"
  primary_key: "expense_id"
  auto_id_format: "CEX-{YYYY}-{SEQ:4}"
}

@access {
  roles: ["admin", "cluster_lead"]
  screen_view: ["admin", "cluster_lead"]
  can_create: ["admin", "cluster_lead"]
  can_edit: ["admin", "cluster_lead"]
  can_delete: ["admin"]
}

@schema {
  field "expense_id" {
    label: "Bill ID"
    db_type: "string"
    ui_input: "readonly_badge"
    tier: "dynamic"
    show_in_form: true
    show_in_table: true
  }
  field "cluster_id" {
    label: "Cluster"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "static"
    options: ["MOTHKUR_HANDLOOM", "PEMBARTHY_METALWARE"]
    default: "MOTHKUR_HANDLOOM"
    show_in_form: true
    show_in_table: true
  }
  field "category" {
    label: "Expense Category"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "static"
    options: ["Electricity_Bill", "Maintenance_Cost", "Shed_Rent", "Artisan_Wages"]
    default: "Electricity_Bill"
    show_in_form: true
    show_in_table: true
  }
  field "description" {
    label: "Description"
    db_type: "string"
    ui_input: "text_box"
    tier: "dynamic"
    suggest_from_history: true
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "amount_inr" {
    label: "Amount (₹)"
    db_type: "currency"
    ui_input: "currency_box"
    tier: "dynamic"
    min: 1
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "amount_paid_inr" {
    label: "Paid (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "SUM(payments.amount_inr)"
    show_in_form: false
    show_in_table: true
  }
  field "balance_due_inr" {
    label: "Balance Due (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "amount_inr - amount_paid_inr"
    show_in_form: false
    show_in_table: true
  }
  field "payment_status" {
    label: "Payment Status"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "dynamic"
    options: ["Unpaid", "Partial", "Paid"]
    default: "Unpaid"
    readonly: true
    show_in_form: false
    show_in_table: true
  }
  field "paid_at" {
    label: "Fully Paid At"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    show_in_form: false
    show_in_table: true
  }
}

@sub_schema {
  table "payments" {
    label: "Payments"
    field "paid_on" {
      label: "Paid On"
      db_type: "datetime"
      ui_input: "datetime_picker"
      show_in_form: false
      show_in_table: true
    }
    field "amount_inr" {
      label: "Amount (₹)"
      db_type: "currency"
      ui_input: "currency_box"
      min: 0.01
      show_in_form: false
      show_in_table: true
    }
    field "mode" {
      label: "Mode"
      db_type: "enum"
      ui_input: "dropdown"
      options: ["Bank", "UPI", "Cash", "Cheque"]
      default: "Bank"
      show_in_form: false
      show_in_table: true
    }
    field "reference" {
      label: "UTR / Cheque No."
      db_type: "string"
      ui_input: "text_box"
      show_in_form: false
      show_in_table: true
    }
    field "recorded_by" {
      label: "Recorded By"
      db_type: "string"
      ui_input: "text_box"
      show_in_form: false
      show_in_table: true
    }
  }
}

@automation {
  rule "payment_paid" {
    on: "before_save"
    when: "this.balance_due_inr <= 0 && (this.amount_paid_inr > 0)"
    set_field: "payment_status"
    to_value: "Paid"
  }
  rule "payment_partial" {
    on: "before_save"
    when: "this.amount_paid_inr > 0 && this.balance_due_inr > 0"
    set_field: "payment_status"
    to_value: "Partial"
  }
  rule "payment_unpaid" {
    on: "before_save"
    when: "!(this.amount_paid_inr > 0)"
    set_field: "payment_status"
    to_value: "Unpaid"
  }
}

@views {
  kpi "Total Cluster Expenses" {
    aggregate: "SUM(amount_inr)"
    unit: "₹"
  }
  kpi "Unpaid Bills" {
    aggregate: "SUM(balance_due_inr)"
    unit: "₹"
    filter: "balance_due_inr > 0"
  }
  default_sort: "expense_id desc"
  exports: ["csv", "json", "tally_xml"]
}`;

export const STOCK_COUNTS_OMD = `@meta {
  title: "Stock Counts & Adjustments"
  code: "SC"
  icon: "ClipboardCheck"
  category: "Inventory"
  schema_version: 1
  description: "Cycle counts and write-offs: counted vs book with a reason, approved by a second person, then posted to stock"
}

@database {
  branch: "stock_count_branch"
  store: "stock_counts"
  primary_key: "count_id"
  auto_id_format: "STC-{YYYY}-{SEQ:4}"
}

@access {
  roles: ["admin", "owner", "floor_supervisor"]
  screen_view: ["admin", "owner", "floor_supervisor"]
  can_create: ["admin", "owner", "floor_supervisor"]
  can_edit: ["admin", "owner", "floor_supervisor"]
  can_delete: ["admin"]
}

@schema {
  field "count_id" {
    label: "Count No."
    db_type: "string"
    ui_input: "readonly_badge"
    tier: "dynamic"
    show_in_form: true
    show_in_table: true
  }
  field "item_kind" {
    label: "Item Counted"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "dynamic"
    options: ["Raw_Material", "Finished_Good"]
    default: "Raw_Material"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "material_sku" {
    label: "Raw Material"
    db_type: "foreign_key"
    ui_input: "searchable_dropdown"
    tier: "dynamic"
    visible_when: "item_kind == 'Raw_Material'"
    show_in_form: true
    show_in_table: true
  }
  field "fg_sku" {
    label: "Finished Good"
    db_type: "foreign_key"
    ui_input: "searchable_dropdown"
    tier: "dynamic"
    visible_when: "item_kind == 'Finished_Good'"
    show_in_form: true
    show_in_table: true
  }
  field "book_qty" {
    label: "Book Qty (system, at count)"
    db_type: "float"
    ui_input: "number_box"
    tier: "dynamic"
    readonly: true
    show_in_form: true
    show_in_table: true
  }
  field "counted_qty" {
    label: "Counted Qty"
    db_type: "float"
    ui_input: "number_box"
    tier: "dynamic"
    min: 0
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "variance_qty" {
    label: "Variance"
    db_type: "computed_float"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "counted_qty - book_qty"
    alert_if: "< 0"
    show_in_form: true
    show_in_table: true
  }
  field "unit_value_inr" {
    label: "Value / Unit (₹)"
    db_type: "currency"
    ui_input: "currency_box"
    tier: "dynamic"
    readonly: true
    visible_to: ["admin", "owner"]
    show_in_form: true
    show_in_table: true
  }
  field "variance_value_inr" {
    label: "Variance Value (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "variance_qty * unit_value_inr"
    visible_to: ["admin", "owner"]
    show_in_form: true
    show_in_table: true
  }
  field "reason_code" {
    label: "Reason"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "dynamic"
    options: ["Cycle_Count", "Damage", "Theft_Loss", "Data_Entry_Error", "Scrap_Writeoff", "Found_Stock", "Opening_Balance"]
    default: "Cycle_Count"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "notes" {
    label: "What Happened"
    db_type: "text"
    ui_input: "textarea"
    tier: "dynamic"
    placeholder: "Needed for damage, loss and scrap write-offs"
    show_in_form: true
    show_in_table: false
  }
  field "created_by_name" {
    label: "Counted By"
    db_type: "string"
    ui_input: "text_box"
    tier: "dynamic"
    readonly: true
    show_in_form: false
    show_in_table: true
  }
  field "approved_by" {
    label: "Approved By"
    db_type: "string"
    ui_input: "text_box"
    tier: "dynamic"
    show_in_form: false
    show_in_table: true
  }
  field "approved_at" {
    label: "Approved At"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    show_in_form: false
    show_in_table: true
  }
  field "status" {
    label: "Status"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "dynamic"
    options: ["Draft", "Approved", "Rejected"]
    default: "Draft"
    show_in_form: true
    show_in_table: true
  }
}

@correlations {
  link "material_sku" {
    target_branch: "inventory_branch"
    target_store: "raw_materials"
    key_field: "sku_code"
    display_field: "material_name"
    subtext_field: "available_stock_kg"
    auto_fill {
      book_qty: "available_stock_kg"
      unit_value_inr: "cost_per_kg_inr"
    }
  }
  link "fg_sku" {
    target_branch: "fg_branch"
    target_store: "finished_goods"
    key_field: "fg_sku"
    display_field: "item_name"
    subtext_field: "available_pcs"
    auto_fill {
      book_qty: "available_pcs"
      unit_value_inr: "unit_selling_price_inr"
    }
  }
}

@constraints {
  rule "item_picked" {
    when: "(this.item_kind == 'Raw_Material' && !this.material_sku) || (this.item_kind == 'Finished_Good' && !this.fg_sku)"
    error_message: "Pick the item you counted."
  }
  rule "one_item_per_count" {
    when: "this.material_sku && this.fg_sku"
    error_message: "A count is for one item. Make a separate count for the other one."
  }
  rule "writeoff_needs_note" {
    when: "(this.reason_code == 'Damage' || this.reason_code == 'Theft_Loss' || this.reason_code == 'Scrap_Writeoff') && !this.notes"
    error_message: "Write what happened: damage, loss and scrap write-offs need a note for the approver."
  }
}

@workflow {
  state_field: "status"
  initial: "Draft"
  lock_editing_in: ["Approved", "Rejected"]
  transition "approve_count" {
    from: "Draft"
    to: "Approved"
    label: "Approve & Post"
    allowed_roles: ["admin", "owner"]
    not_by_creator: true
  }
  transition "reject_count" {
    from: "Draft"
    to: "Rejected"
    label: "Reject (Recount)"
    allowed_roles: ["admin", "owner"]
  }
}

@automation {
  trigger "post_raw_variance" {
    on: "state_changed"
    when: "this.status == 'Approved' && this.item_kind == 'Raw_Material'"
    target_branch: "inventory_branch"
    target_store: "raw_materials"
    match_key: "sku_code == this.material_sku"
    action: "increment"
    target_field: "available_stock_kg"
    by_value: "this.variance_qty"
  }
  trigger "post_fg_variance" {
    on: "state_changed"
    when: "this.status == 'Approved' && this.item_kind == 'Finished_Good'"
    target_branch: "fg_branch"
    target_store: "finished_goods"
    match_key: "fg_sku == this.fg_sku"
    action: "increment"
    target_field: "available_pcs"
    by_value: "this.variance_qty"
  }
}

@views {
  kpi "Awaiting Approval" {
    aggregate: "COUNT(count_id)"
    filter: "status == 'Draft'"
  }
  kpi "Net Variance Posted" {
    aggregate: "SUM(variance_value_inr)"
    unit: "₹"
    filter: "status == 'Approved'"
  }
  kpi "Write-offs" {
    aggregate: "COUNT(count_id)"
    filter: "status == 'Approved' && variance_qty < 0"
  }
  default_sort: "count_id desc"
  exports: ["csv", "json"]
}`;

export const CUSTOMER_RETURNS_OMD = `@meta {
  title: "Customer Returns (RMA)"
  code: "RT"
  icon: "Undo2"
  category: "Sales & CA"
  schema_version: 1
  description: "Returned pieces are inspected before any re-enter FG stock; the invoice is credited for what came back"
}

@tenancy {
  mode: "strict_wall"
  tenant_field: "outlet_id"
  parent_rollup_roles: ["admin", "owner"]
}

@database {
  branch: "returns_branch"
  store: "returns"
  primary_key: "rma_id"
  auto_id_format: "RMA-{YYYY}-{SEQ:4}"
}

@access {
  roles: ["admin", "owner", "outlet_manager"]
  screen_view: ["admin", "owner", "outlet_manager"]
  can_create: ["admin", "owner", "outlet_manager"]
  can_edit: ["admin", "owner"]
  can_delete: ["admin"]
}

@schema {
  field "rma_id" {
    label: "RMA No."
    db_type: "string"
    ui_input: "readonly_badge"
    tier: "dynamic"
    show_in_form: true
    show_in_table: true
  }
  field "outlet_id" {
    label: "Outlet"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "static"
    options: ["OUTLET-A", "OUTLET-B"]
    default: "OUTLET-A"
    readonly: true
    show_in_form: true
    show_in_table: true
  }
  field "order_id" {
    label: "Original Invoice"
    db_type: "foreign_key"
    ui_input: "searchable_dropdown"
    tier: "dynamic"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "customer_name" {
    label: "Customer"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    readonly: true
    show_in_form: true
    show_in_table: true
  }
  field "fg_sku" {
    label: "Finished Good"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    readonly: true
    show_in_form: true
    show_in_table: true
  }
  field "unit_price_inr" {
    label: "Invoiced Price / pc (₹)"
    db_type: "currency"
    ui_input: "currency_box"
    tier: "static"
    readonly: true
    show_in_form: true
    show_in_table: true
  }
  field "gst_rate_pct" {
    label: "GST %"
    db_type: "float"
    ui_input: "number_box"
    tier: "static"
    readonly: true
    show_in_form: true
    show_in_table: false
  }
  field "qty_returned_pcs" {
    label: "Qty Returned (pcs)"
    db_type: "integer"
    ui_input: "number_box"
    tier: "dynamic"
    min: 1
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "reason" {
    label: "Reason"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "dynamic"
    options: ["Thread_Damage", "Plating_Defect", "Wrong_Item", "Excess_Qty"]
    default: "Thread_Damage"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "qty_restock_pcs" {
    label: "Passed Inspection (pcs)"
    db_type: "integer"
    ui_input: "number_box"
    tier: "dynamic"
    min: 0
    show_in_form: false
    show_in_table: true
  }
  field "reject_pct" {
    label: "Rejected %"
    db_type: "computed_float"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 1
    formula: "((qty_returned_pcs - qty_restock_pcs) / qty_returned_pcs) * 100"
    compute_when: "qty_restock_pcs >= 0"
    alert_if: "> 20"
    show_in_form: false
    show_in_table: true
  }
  field "supply_type" {
    label: "Supply Type"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "static"
    options: ["Intra_State", "Inter_State"]
    readonly: true
    show_in_form: false
    show_in_table: false
  }
  field "taxable_value_inr" {
    label: "Taxable Value (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "qty_returned_pcs * unit_price_inr"
    show_in_form: false
    show_in_table: false
  }
  field "gst_inr" {
    label: "GST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "taxable_value_inr * gst_rate_pct / 100"
    show_in_form: false
    show_in_table: false
  }
  field "cgst_inr" {
    label: "CGST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "taxable_value_inr * gst_rate_pct / 200"
    compute_when: "supply_type == 'Intra_State'"
    show_in_form: false
    show_in_table: false
  }
  field "sgst_inr" {
    label: "SGST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "gst_inr - cgst_inr"
    compute_when: "supply_type == 'Intra_State'"
    show_in_form: false
    show_in_table: false
  }
  field "igst_inr" {
    label: "IGST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "gst_inr"
    compute_when: "supply_type == 'Inter_State'"
    show_in_form: false
    show_in_table: false
  }
  field "credit_note_inr" {
    label: "Credit Note incl. GST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "taxable_value_inr + gst_inr"
    show_in_form: true
    show_in_table: true
  }
  field "inspected_at" {
    label: "Inspected At"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    show_in_form: false
    show_in_table: true
  }
  field "inspected_by" {
    label: "Inspected By"
    db_type: "string"
    ui_input: "text_box"
    tier: "dynamic"
    show_in_form: false
    show_in_table: true
  }
  field "status" {
    label: "Status"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "dynamic"
    options: ["Received", "Inspected"]
    default: "Received"
    show_in_form: true
    show_in_table: true
  }
}

@correlations {
  link "order_id" {
    target_branch: "sales_branch"
    target_store: "outlet_orders"
    key_field: "order_id"
    display_field: "customer_name"
    subtext_field: "fg_sku"
    filter: "status != 'Draft'"
    auto_fill {
      outlet_id: "outlet_id"
      customer_name: "customer_name"
      fg_sku: "fg_sku"
      unit_price_inr: "unit_price_inr"
      gst_rate_pct: "gst_rate_pct"
      supply_type: "supply_type"
    }
  }
}

@constraints {
  rule "no_more_than_shipped" {
    when: "this.qty_returned_pcs > lookup.order_id.qty_pcs"
    error_message: "More pieces are coming back than were shipped on this invoice."
  }
  rule "no_more_than_left" {
    on: ["create"]
    when: "this.qty_returned_pcs > lookup.order_id.qty_pcs - lookup.order_id.returned_pcs"
    error_message: "More pieces are coming back than are left on this invoice (shipped minus earlier returns)."
  }
  rule "restock_within_return" {
    on: ["inspect"]
    when: "this.qty_restock_pcs > this.qty_returned_pcs"
    error_message: "You cannot restock more pieces than came back."
  }
}

@workflow {
  state_field: "status"
  initial: "Received"
  lock_editing_in: ["Received", "Inspected"]
  editable_when_locked: ["reason"]
  transition "inspect" {
    from: "Received"
    to: "Inspected"
    label: "Inspect, Restock & Credit"
    allowed_roles: ["admin", "owner"]
    requires: ["qty_restock_pcs"]
  }
}

@automation {
  trigger "restock_good_pieces" {
    on: "state_changed"
    when: "this.status == 'Inspected'"
    target_branch: "fg_branch"
    target_store: "finished_goods"
    match_key: "fg_sku == this.fg_sku"
    action: "increment"
    target_field: "available_pcs"
    by_value: "this.qty_restock_pcs"
  }
  trigger "count_the_return" {
    on: "record_created"
    target_branch: "sales_branch"
    target_store: "outlet_orders"
    match_key: "order_id == this.order_id"
    action: "increment"
    target_field: "returned_pcs"
    by_value: "this.qty_returned_pcs"
  }
  trigger "credit_the_invoice" {
    on: "state_changed"
    when: "this.status == 'Inspected'"
    target_branch: "sales_branch"
    target_store: "outlet_orders"
    match_key: "order_id == this.order_id"
    action: "increment"
    target_field: "credited_inr"
    by_value: "this.credit_note_inr"
  }
}

@views {
  kpi "Open Returns" {
    aggregate: "COUNT(rma_id)"
    filter: "status == 'Received'"
  }
  kpi "Pieces Back in Stock" {
    aggregate: "SUM(qty_restock_pcs)"
    unit: "pcs"
  }
  kpi "Credit Notes" {
    aggregate: "SUM(credit_note_inr)"
    unit: "₹"
    filter: "status == 'Inspected'"
  }
  default_sort: "rma_id desc"
  exports: ["csv", "json", "tally_xml"]
}`;

export const CL_STOCK_COUNTS_OMD = `@meta {
  title: "Stock Counts & Adjustments"
  code: "SC"
  icon: "ClipboardCheck"
  category: "Inventory"
  schema_version: 1
  description: "Cycle counts and write-offs: counted vs book with a reason, approved by a second person, then posted to stock"
}

@tenancy {
  mode: "strict_wall"
  tenant_field: "cluster_id"
  parent_rollup_roles: ["admin"]
}
@database {
  branch: "cl_stock_count_branch"
  store: "stock_counts"
  primary_key: "count_id"
  auto_id_format: "CSC-{YYYY}-{SEQ:4}"
}

@access {
  roles: ["admin", "cluster_lead"]
  screen_view: ["admin", "cluster_lead"]
  can_create: ["admin", "cluster_lead"]
  can_edit: ["admin", "cluster_lead"]
  can_delete: ["admin"]
}

@schema {
  field "count_id" {
    label: "Count No."
    db_type: "string"
    ui_input: "readonly_badge"
    tier: "dynamic"
    show_in_form: true
    show_in_table: true
  }
  field "cluster_id" {
    label: "Cluster"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "static"
    options: ["MOTHKUR_HANDLOOM", "PEMBARTHY_METALWARE"]
    default: "MOTHKUR_HANDLOOM"
    show_in_form: true
    show_in_table: true
  }
  field "item_kind" {
    label: "Item Counted"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "dynamic"
    options: ["Raw_Material", "Finished_Good"]
    default: "Raw_Material"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "material_sku" {
    label: "Raw Material"
    db_type: "foreign_key"
    ui_input: "searchable_dropdown"
    tier: "dynamic"
    visible_when: "item_kind == 'Raw_Material'"
    show_in_form: true
    show_in_table: true
  }
  field "fg_sku" {
    label: "Finished Good"
    db_type: "foreign_key"
    ui_input: "searchable_dropdown"
    tier: "dynamic"
    visible_when: "item_kind == 'Finished_Good'"
    show_in_form: true
    show_in_table: true
  }
  field "book_qty" {
    label: "Book Qty (system, at count)"
    db_type: "float"
    ui_input: "number_box"
    tier: "dynamic"
    readonly: true
    show_in_form: true
    show_in_table: true
  }
  field "counted_qty" {
    label: "Counted Qty"
    db_type: "float"
    ui_input: "number_box"
    tier: "dynamic"
    min: 0
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "variance_qty" {
    label: "Variance"
    db_type: "computed_float"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "counted_qty - book_qty"
    alert_if: "< 0"
    show_in_form: true
    show_in_table: true
  }
  field "unit_value_inr" {
    label: "Value / Unit (₹)"
    db_type: "currency"
    ui_input: "currency_box"
    tier: "dynamic"
    readonly: true
    visible_to: ["admin", "cluster_lead"]
    show_in_form: true
    show_in_table: true
  }
  field "variance_value_inr" {
    label: "Variance Value (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "variance_qty * unit_value_inr"
    visible_to: ["admin", "cluster_lead"]
    show_in_form: true
    show_in_table: true
  }
  field "reason_code" {
    label: "Reason"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "dynamic"
    options: ["Cycle_Count", "Damage", "Theft_Loss", "Data_Entry_Error", "Scrap_Writeoff", "Found_Stock", "Opening_Balance"]
    default: "Cycle_Count"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "notes" {
    label: "What Happened"
    db_type: "text"
    ui_input: "textarea"
    tier: "dynamic"
    placeholder: "Needed for damage, loss and scrap write-offs"
    show_in_form: true
    show_in_table: false
  }
  field "created_by_name" {
    label: "Counted By"
    db_type: "string"
    ui_input: "text_box"
    tier: "dynamic"
    readonly: true
    show_in_form: false
    show_in_table: true
  }
  field "approved_by" {
    label: "Approved By"
    db_type: "string"
    ui_input: "text_box"
    tier: "dynamic"
    show_in_form: false
    show_in_table: true
  }
  field "approved_at" {
    label: "Approved At"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    show_in_form: false
    show_in_table: true
  }
  field "status" {
    label: "Status"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "dynamic"
    options: ["Draft", "Approved", "Rejected"]
    default: "Draft"
    show_in_form: true
    show_in_table: true
  }
}

@correlations {
  link "material_sku" {
    target_branch: "cl_inventory_branch"
    target_store: "raw_materials"
    key_field: "sku_code"
    display_field: "material_name"
    subtext_field: "available_stock_kg"
    auto_fill {
      book_qty: "available_stock_kg"
      unit_value_inr: "cost_per_kg_inr"
    }
  }
  link "fg_sku" {
    target_branch: "cl_fg_branch"
    target_store: "finished_goods"
    key_field: "fg_sku"
    display_field: "item_name"
    subtext_field: "available_pcs"
    auto_fill {
      book_qty: "available_pcs"
      unit_value_inr: "unit_selling_price_inr"
    }
  }
}

@constraints {
  rule "item_picked" {
    when: "(this.item_kind == 'Raw_Material' && !this.material_sku) || (this.item_kind == 'Finished_Good' && !this.fg_sku)"
    error_message: "Pick the item you counted."
  }
  rule "one_item_per_count" {
    when: "this.material_sku && this.fg_sku"
    error_message: "A count is for one item. Make a separate count for the other one."
  }
  rule "writeoff_needs_note" {
    when: "(this.reason_code == 'Damage' || this.reason_code == 'Theft_Loss' || this.reason_code == 'Scrap_Writeoff') && !this.notes"
    error_message: "Write what happened: damage, loss and scrap write-offs need a note for the approver."
  }
}

@workflow {
  state_field: "status"
  initial: "Draft"
  lock_editing_in: ["Approved", "Rejected"]
  transition "approve_count" {
    from: "Draft"
    to: "Approved"
    label: "Approve & Post"
    allowed_roles: ["admin", "cluster_lead"]
    not_by_creator: true
  }
  transition "reject_count" {
    from: "Draft"
    to: "Rejected"
    label: "Reject (Recount)"
    allowed_roles: ["admin", "cluster_lead"]
  }
}

@automation {
  trigger "post_raw_variance" {
    on: "state_changed"
    when: "this.status == 'Approved' && this.item_kind == 'Raw_Material'"
    target_branch: "cl_inventory_branch"
    target_store: "raw_materials"
    match_key: "sku_code == this.material_sku"
    action: "increment"
    target_field: "available_stock_kg"
    by_value: "this.variance_qty"
  }
  trigger "post_fg_variance" {
    on: "state_changed"
    when: "this.status == 'Approved' && this.item_kind == 'Finished_Good'"
    target_branch: "cl_fg_branch"
    target_store: "finished_goods"
    match_key: "fg_sku == this.fg_sku"
    action: "increment"
    target_field: "available_pcs"
    by_value: "this.variance_qty"
  }
}

@views {
  kpi "Awaiting Approval" {
    aggregate: "COUNT(count_id)"
    filter: "status == 'Draft'"
  }
  kpi "Net Variance Posted" {
    aggregate: "SUM(variance_value_inr)"
    unit: "₹"
    filter: "status == 'Approved'"
  }
  kpi "Write-offs" {
    aggregate: "COUNT(count_id)"
    filter: "status == 'Approved' && variance_qty < 0"
  }
  default_sort: "count_id desc"
  exports: ["csv", "json"]
}`;

export const CL_CUSTOMER_RETURNS_OMD = `@meta {
  title: "Customer Returns (RMA)"
  code: "RT"
  icon: "Undo2"
  category: "Sales & CA"
  schema_version: 1
  description: "Returned pieces are inspected before any re-enter FG stock; the invoice is credited for what came back"
}

@tenancy {
  mode: "strict_wall"
  tenant_field: "cluster_id"
  parent_rollup_roles: ["admin"]
}

@database {
  branch: "cl_returns_branch"
  store: "returns"
  primary_key: "rma_id"
  auto_id_format: "CRMA-{YYYY}-{SEQ:4}"
}

@access {
  roles: ["admin", "cluster_lead"]
  screen_view: ["admin", "cluster_lead"]
  can_create: ["admin", "cluster_lead"]
  can_edit: ["admin", "cluster_lead"]
  can_delete: ["admin"]
}

@schema {
  field "rma_id" {
    label: "RMA No."
    db_type: "string"
    ui_input: "readonly_badge"
    tier: "dynamic"
    show_in_form: true
    show_in_table: true
  }
  field "cluster_id" {
    label: "Cluster"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "static"
    options: ["MOTHKUR_HANDLOOM", "PEMBARTHY_METALWARE"]
    default: "MOTHKUR_HANDLOOM"
    readonly: true
    show_in_form: true
    show_in_table: true
  }
  field "order_id" {
    label: "Original Invoice"
    db_type: "foreign_key"
    ui_input: "searchable_dropdown"
    tier: "dynamic"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "customer_name" {
    label: "Customer"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    readonly: true
    show_in_form: true
    show_in_table: true
  }
  field "fg_sku" {
    label: "Finished Good"
    db_type: "string"
    ui_input: "text_box"
    tier: "static"
    readonly: true
    show_in_form: true
    show_in_table: true
  }
  field "unit_price_inr" {
    label: "Invoiced Price / pc (₹)"
    db_type: "currency"
    ui_input: "currency_box"
    tier: "static"
    readonly: true
    show_in_form: true
    show_in_table: true
  }
  field "gst_rate_pct" {
    label: "GST %"
    db_type: "float"
    ui_input: "number_box"
    tier: "static"
    readonly: true
    show_in_form: true
    show_in_table: false
  }
  field "qty_returned_pcs" {
    label: "Qty Returned (pcs)"
    db_type: "integer"
    ui_input: "number_box"
    tier: "dynamic"
    min: 1
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "reason" {
    label: "Reason"
    db_type: "enum"
    ui_input: "dropdown"
    tier: "dynamic"
    options: ["Weave_Defect", "Colour_Bleed", "Wrong_Item", "Excess_Qty"]
    default: "Weave_Defect"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "qty_restock_pcs" {
    label: "Passed Inspection (pcs)"
    db_type: "integer"
    ui_input: "number_box"
    tier: "dynamic"
    min: 0
    show_in_form: false
    show_in_table: true
  }
  field "reject_pct" {
    label: "Rejected %"
    db_type: "computed_float"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 1
    formula: "((qty_returned_pcs - qty_restock_pcs) / qty_returned_pcs) * 100"
    compute_when: "qty_restock_pcs >= 0"
    alert_if: "> 20"
    show_in_form: false
    show_in_table: true
  }
  field "supply_type" {
    label: "Supply Type"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "static"
    options: ["Intra_State", "Inter_State"]
    readonly: true
    show_in_form: false
    show_in_table: false
  }
  field "taxable_value_inr" {
    label: "Taxable Value (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "qty_returned_pcs * unit_price_inr"
    show_in_form: false
    show_in_table: false
  }
  field "gst_inr" {
    label: "GST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "taxable_value_inr * gst_rate_pct / 100"
    show_in_form: false
    show_in_table: false
  }
  field "cgst_inr" {
    label: "CGST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "taxable_value_inr * gst_rate_pct / 200"
    compute_when: "supply_type == 'Intra_State'"
    show_in_form: false
    show_in_table: false
  }
  field "sgst_inr" {
    label: "SGST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "gst_inr - cgst_inr"
    compute_when: "supply_type == 'Intra_State'"
    show_in_form: false
    show_in_table: false
  }
  field "igst_inr" {
    label: "IGST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "gst_inr"
    compute_when: "supply_type == 'Inter_State'"
    show_in_form: false
    show_in_table: false
  }
  field "credit_note_inr" {
    label: "Credit Note incl. GST (₹)"
    db_type: "computed_currency"
    ui_input: "live_formula_pill"
    tier: "dynamic"
    precision: 2
    formula: "taxable_value_inr + gst_inr"
    show_in_form: true
    show_in_table: true
  }
  field "inspected_at" {
    label: "Inspected At"
    db_type: "datetime"
    ui_input: "datetime_picker"
    tier: "dynamic"
    show_in_form: false
    show_in_table: true
  }
  field "inspected_by" {
    label: "Inspected By"
    db_type: "string"
    ui_input: "text_box"
    tier: "dynamic"
    show_in_form: false
    show_in_table: true
  }
  field "status" {
    label: "Status"
    db_type: "enum"
    ui_input: "segmented_buttons"
    tier: "dynamic"
    options: ["Received", "Inspected"]
    default: "Received"
    show_in_form: true
    show_in_table: true
  }
}

@correlations {
  link "order_id" {
    target_branch: "cl_sales_branch"
    target_store: "outlet_orders"
    key_field: "order_id"
    display_field: "customer_name"
    subtext_field: "fg_sku"
    filter: "status != 'Draft'"
    auto_fill {
      cluster_id: "cluster_id"
      customer_name: "customer_name"
      fg_sku: "fg_sku"
      unit_price_inr: "unit_price_inr"
      gst_rate_pct: "gst_rate_pct"
      supply_type: "supply_type"
    }
  }
}

@constraints {
  rule "no_more_than_shipped" {
    when: "this.qty_returned_pcs > lookup.order_id.qty_pcs"
    error_message: "More pieces are coming back than were shipped on this invoice."
  }
  rule "no_more_than_left" {
    on: ["create"]
    when: "this.qty_returned_pcs > lookup.order_id.qty_pcs - lookup.order_id.returned_pcs"
    error_message: "More pieces are coming back than are left on this invoice (shipped minus earlier returns)."
  }
  rule "restock_within_return" {
    on: ["inspect"]
    when: "this.qty_restock_pcs > this.qty_returned_pcs"
    error_message: "You cannot restock more pieces than came back."
  }
}

@workflow {
  state_field: "status"
  initial: "Received"
  lock_editing_in: ["Received", "Inspected"]
  editable_when_locked: ["reason"]
  transition "inspect" {
    from: "Received"
    to: "Inspected"
    label: "Inspect, Restock & Credit"
    allowed_roles: ["admin", "cluster_lead"]
    requires: ["qty_restock_pcs"]
  }
}

@automation {
  trigger "restock_good_pieces" {
    on: "state_changed"
    when: "this.status == 'Inspected'"
    target_branch: "cl_fg_branch"
    target_store: "finished_goods"
    match_key: "fg_sku == this.fg_sku"
    action: "increment"
    target_field: "available_pcs"
    by_value: "this.qty_restock_pcs"
  }
  trigger "count_the_return" {
    on: "record_created"
    target_branch: "cl_sales_branch"
    target_store: "outlet_orders"
    match_key: "order_id == this.order_id"
    action: "increment"
    target_field: "returned_pcs"
    by_value: "this.qty_returned_pcs"
  }
  trigger "credit_the_invoice" {
    on: "state_changed"
    when: "this.status == 'Inspected'"
    target_branch: "cl_sales_branch"
    target_store: "outlet_orders"
    match_key: "order_id == this.order_id"
    action: "increment"
    target_field: "credited_inr"
    by_value: "this.credit_note_inr"
  }
}

@views {
  kpi "Open Returns" {
    aggregate: "COUNT(rma_id)"
    filter: "status == 'Received'"
  }
  kpi "Pieces Back in Stock" {
    aggregate: "SUM(qty_restock_pcs)"
    unit: "pcs"
  }
  kpi "Credit Notes" {
    aggregate: "SUM(credit_note_inr)"
    unit: "₹"
    filter: "status == 'Inspected'"
  }
  default_sort: "rma_id desc"
  exports: ["csv", "json", "tally_xml"]
}`;

export const DEFAULT_MODULES: OmdModuleRecord[] = [
  // Apex Precision Fasteners
  {
    id: 'daily_batch_log',
    companyId: 'apex_precision',
    filename: 'daily_batch_log.omd',
    title: 'Daily Batch Log',
    description: 'Time-stamped production batches with static snapshots & busy-machine lock',
    source: DAILY_BATCH_LOG_OMD,
    updatedAt: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'machines',
    companyId: 'apex_precision',
    filename: 'machines.omd',
    title: 'Machines & Asset Ledger',
    description: 'Static asset specs vs dynamic runtime/maintenance timestamps',
    source: MACHINES_OMD,
    updatedAt: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'raw_materials',
    companyId: 'apex_precision',
    filename: 'raw_materials.omd',
    title: 'Raw Materials',
    description: 'Static supplier/cost master specs & dynamic stock levels',
    source: RAW_MATERIALS_OMD,
    updatedAt: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'purchase_orders',
    companyId: 'apex_precision',
    filename: 'purchase_orders.omd',
    title: 'Purchase Orders (PO)',
    description: 'Raw material POs, delivery delays, payment status & auto-restock',
    source: PURCHASE_ORDERS_OMD,
    updatedAt: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'finished_goods',
    companyId: 'apex_precision',
    filename: 'finished_goods.omd',
    title: 'Finished Goods Stock',
    description: 'Ready fastener inventory fed by batches & deducted on sales dispatch',
    source: FINISHED_GOODS_OMD,
    updatedAt: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'outlet_sales',
    companyId: 'apex_precision',
    filename: 'outlet_sales.omd',
    title: 'Outlet & Bulk Sales',
    description: 'Multi-outlet & bulk orders with payment timestamps & Tally export',
    source: OUTLET_SALES_OMD,
    updatedAt: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'expenses_ledger',
    companyId: 'apex_precision',
    filename: 'expenses_ledger.omd',
    title: 'Operating Expenses',
    description: 'Electricity, maintenance, rent & wages with payment tracking',
    source: EXPENSES_OMD,
    updatedAt: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'vendors',
    companyId: 'apex_precision',
    filename: 'vendors.omd',
    title: '3rd-Party Vendors',
    description: 'External coating, heat-treatment & testing vendor directory with SLA benchmarks',
    source: VENDORS_OMD,
    updatedAt: '2026-12-15T00:00:00.000Z',
  },
  {
    id: 'vendor_works',
    companyId: 'apex_precision',
    filename: 'vendor_works.omd',
    title: '3rd-Party Works & Handoffs',
    description: 'Place-to-place outsourced work logs tracking turnaround & vendor delays',
    source: VENDOR_WORKS_OMD,
    updatedAt: '2026-12-15T00:00:00.000Z',
  },
  {
    id: 'stock_counts',
    companyId: 'apex_precision',
    filename: 'stock_counts.omd',
    title: 'Stock Counts & Adjustments',
    description: 'Cycle counts and write-offs with a reason and a second approver',
    source: STOCK_COUNTS_OMD,
    updatedAt: '2026-12-22T00:00:00.000Z',
  },
  {
    id: 'customer_returns',
    companyId: 'apex_precision',
    filename: 'customer_returns.omd',
    title: 'Customer Returns (RMA)',
    description: 'Returns inspected before restock; invoices credited',
    source: CUSTOMER_RETURNS_OMD,
    updatedAt: '2026-12-22T00:00:00.000Z',
  },

  // ni-msme Artisan Clusters
  {
    id: 'cl_batch_log',
    companyId: 'nimsme_clusters',
    filename: 'cl_batch_log.omd',
    title: 'Cluster Production Log',
    description: 'Handloom & metalware production batches strictly walled by cluster',
    source: CL_BATCH_LOG_OMD,
    updatedAt: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'cl_machines',
    companyId: 'nimsme_clusters',
    filename: 'cl_machines.omd',
    title: 'Cluster Looms & Machines',
    description: 'Mothkur pit looms & Pembarthy brass lathes with runtime & maintenance logs',
    source: CL_MACHINES_OMD,
    updatedAt: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'cl_raw_materials',
    companyId: 'nimsme_clusters',
    filename: 'cl_raw_materials.omd',
    title: 'Threads, Dyes & Metals',
    description: 'Cluster raw materials with supplier/price change history',
    source: CL_RAW_MATERIALS_OMD,
    updatedAt: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'cl_purchase_orders',
    companyId: 'nimsme_clusters',
    filename: 'cl_purchase_orders.omd',
    title: 'Cluster Material POs',
    description: 'Cluster POs with delay tracking, payment status & stock auto-credit',
    source: CL_PURCHASE_ORDERS_OMD,
    updatedAt: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'cl_finished_goods',
    companyId: 'nimsme_clusters',
    filename: 'cl_finished_goods.omd',
    title: 'Cluster Finished Goods',
    description: 'Handloom sarees & Pembarthy brassware ready for outlet & bulk orders',
    source: CL_FINISHED_GOODS_OMD,
    updatedAt: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'cl_sales_orders',
    companyId: 'nimsme_clusters',
    filename: 'cl_sales_orders.omd',
    title: 'Outlet & Bulk Sales',
    description: 'Mothkur & Pembarthy outlet sales and bulk wholesale orders',
    source: CL_SALES_ORDERS_OMD,
    updatedAt: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'cl_expenses',
    companyId: 'nimsme_clusters',
    filename: 'cl_expenses.omd',
    title: 'Bills, Rent & Maintenance',
    description: 'Electricity bills, maintenance, shed rent & wages with payment status',
    source: CL_EXPENSES_OMD,
    updatedAt: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'cl_stock_counts',
    companyId: 'nimsme_clusters',
    filename: 'cl_stock_counts.omd',
    title: 'Stock Counts & Adjustments',
    description: 'Cluster cycle counts and write-offs with a reason and a second approver',
    source: CL_STOCK_COUNTS_OMD,
    updatedAt: '2026-12-22T00:00:00.000Z',
  },
  {
    id: 'cl_customer_returns',
    companyId: 'nimsme_clusters',
    filename: 'cl_customer_returns.omd',
    title: 'Customer Returns (RMA)',
    description: 'Cluster returns inspected before restock; invoices credited',
    source: CL_CUSTOMER_RETURNS_OMD,
    updatedAt: '2026-12-22T00:00:00.000Z',
  },
];

// --- SEED RECORDS: APEX PRECISION FASTENERS ---
const SEED_MACHINES: RecordData[] = [
  {
    machine_uid: 'MCH-INT-0001',
    machine_code: 'CH-01',
    asset_serial_no: 'NAT-2023-8801',
    machine_name: 'National 5-Die Cold Header CH-01',
    line_zone: 'Bay_A_Forming',
    hourly_power_cost_inr: 480,
    status: 'Operational',
    in_operation_since: '',
    down_since: '',
    last_maintenance_at: isoAgo(1800),
    last_batch_summary: 'Completed BTH-2026-0001 (SS-304)',
    total_run_hours: 1142.5,
  },
  {
    machine_uid: 'MCH-INT-0002',
    machine_code: 'TR-04',
    asset_serial_no: 'SAS-2024-4410',
    machine_name: 'Saspi Flat-Die Thread Roller TR-04',
    line_zone: 'Bay_B_Threading',
    hourly_power_cost_inr: 310,
    status: 'Operational',
    in_operation_since: '',
    down_since: '',
    last_maintenance_at: isoAgo(900),
    last_batch_summary: 'Completed BTH-2026-0002 (EN-8)',
    total_run_hours: 874.0,
  },
  {
    machine_uid: 'MCH-INT-0003',
    machine_code: 'CG-02',
    asset_serial_no: 'CIN-2022-1930',
    machine_name: 'Cincinnati Centerless Grinder CG-02',
    line_zone: 'Bay_C_Finishing',
    hourly_power_cost_inr: 390,
    status: 'Busy',
    in_operation_since: isoAgo(95),
    down_since: '',
    last_maintenance_at: isoAgo(3200),
    last_batch_summary: 'BTH-2026-0004 (RM-004)',
    total_run_hours: 1410.0,
  },
  {
    machine_uid: 'MCH-INT-0004',
    machine_code: 'HT-01',
    asset_serial_no: 'FUR-2021-5520',
    machine_name: 'Continuous Mesh Belt Furnace HT-01',
    line_zone: 'Bay_D_Heat_Treat',
    hourly_power_cost_inr: 760,
    status: 'Maintenance',
    in_operation_since: '',
    down_since: isoAgo(420),
    last_maintenance_at: isoAgo(8000),
    last_batch_summary: 'Thermocouple calibration',
    total_run_hours: 1825.0,
  },
];

const SEED_RAW_MATERIALS: RecordData[] = [
  {
    sku_code: 'RM-001',
    supplier_state: 'Haryana',
    hsn_code: '7221',
    gst_rate_pct: 18,
    material_name: 'SS-304 Cold Heading Wire Rod (8mm)',
    alloy_grade: 'SS-304',
    supplier_name: 'Jindal Stainless Wire Ltd',
    cost_per_kg_inr: 285,
    available_stock_kg: 1240,
    reorder_level_kg: 300,
    stock_status: 'In_Stock',
  },
  {
    sku_code: 'RM-002',
    supplier_state: 'Jharkhand',
    hsn_code: '7213',
    gst_rate_pct: 18,
    material_name: 'EN-8 Carbon Steel Coil (10mm)',
    alloy_grade: 'EN-8',
    supplier_name: 'Tata Steel Long Products',
    cost_per_kg_inr: 118,
    available_stock_kg: 860,
    reorder_level_kg: 250,
    stock_status: 'In_Stock',
  },
  {
    sku_code: 'RM-003',
    supplier_state: 'Gujarat',
    hsn_code: '7407',
    gst_rate_pct: 18,
    material_name: 'Brass C360 Hex Bar (12mm)',
    alloy_grade: 'Brass-C360',
    supplier_name: 'Jamnagar Brass Extrusions',
    cost_per_kg_inr: 640,
    available_stock_kg: 135,
    reorder_level_kg: 150,
    stock_status: 'Low_Stock',
  },
  {
    sku_code: 'RM-004',
    supplier_state: 'Maharashtra',
    hsn_code: '7228',
    gst_rate_pct: 18,
    material_name: 'EN-19 High-Tensile Alloy Rod (12mm)',
    alloy_grade: 'EN-19',
    supplier_name: 'Mahindra Sanyo Special Steel',
    cost_per_kg_inr: 165,
    available_stock_kg: 520,
    reorder_level_kg: 200,
    stock_status: 'In_Stock',
  },
];

const SEED_POS: RecordData[] = [
  {
    po_id: 'PO-2026-0001',
    material_sku: 'RM-003',
    supplier_name: 'Jamnagar Brass Extrusions',
    supplier_state: 'Gujarat',
    supply_type: 'Inter_State',
    hsn_code: '7407',
    gst_rate_pct: 18,
    ordered_qty_kg: 400,
    po_rate_inr: 640,
    expected_delivery_at: isoAgo(180), // Delayed!
    po_status: 'Delayed',
    payment_status: 'Unpaid',
  },
  {
    po_id: 'PO-2026-0002',
    material_sku: 'RM-001',
    supplier_name: 'Jindal Stainless Wire Ltd',
    supplier_state: 'Haryana',
    supply_type: 'Inter_State',
    hsn_code: '7221',
    gst_rate_pct: 18,
    ordered_qty_kg: 500,
    po_rate_inr: 285,
    expected_delivery_at: isoAhead(1440),
    po_status: 'In_Transit',
    payment_status: 'Unpaid',
  },
  // Received deliveries: each is a coil lot (heat no.) that batches draw from.
  {
    po_id: 'PO-2026-0003',
    material_sku: 'RM-001',
    supplier_name: 'Jindal Stainless Wire Ltd',
    supplier_state: 'Haryana',
    supply_type: 'Inter_State',
    hsn_code: '7221',
    gst_rate_pct: 18,
    ordered_qty_kg: 1300,
    po_rate_inr: 285,
    expected_delivery_at: isoAgo(20400),
    received_qty_kg: 1300,
    accepted_qty_kg: 1290,
    rejection_note: 'Surface seams on the outer turns of one coil',
    heat_lot_no: 'JSL-H23117',
    mtc_no: 'JSL/MTC/23117',
    received_at: isoAgo(20160),
    po_status: 'Received',
    payments: [{ paid_on: isoAgo(19000), amount_inr: 433827, mode: 'Bank', reference: 'UTR-HDFC-88120', recorded_by: 'Vikram Patel' }],
    payment_status: 'Paid',
    paid_at: isoAgo(19000),
  },
  {
    po_id: 'PO-2026-0004',
    material_sku: 'RM-002',
    supplier_name: 'Tata Steel Long Products',
    supplier_state: 'Jharkhand',
    supply_type: 'Inter_State',
    hsn_code: '7213',
    gst_rate_pct: 18,
    ordered_qty_kg: 900,
    po_rate_inr: 118,
    expected_delivery_at: isoAgo(14600),
    received_qty_kg: 920,
    accepted_qty_kg: 920,
    heat_lot_no: 'TSLP-8826',
    mtc_no: 'TSLP/QA/8826',
    received_at: isoAgo(14400),
    po_status: 'Received',
    payments: [{ paid_on: isoAgo(12000), amount_inr: 60000, mode: 'Bank', reference: 'UTR-SBI-77310', recorded_by: 'Vikram Patel' }],
    payment_status: 'Partial',
  },
  {
    po_id: 'PO-2026-0005',
    material_sku: 'RM-003',
    supplier_name: 'Jamnagar Brass Extrusions',
    supplier_state: 'Gujarat',
    supply_type: 'Inter_State',
    hsn_code: '7407',
    gst_rate_pct: 18,
    ordered_qty_kg: 170,
    po_rate_inr: 640,
    expected_delivery_at: isoAgo(4500),
    received_qty_kg: 170,
    accepted_qty_kg: 165,
    rejection_note: 'Two bar ends out of size',
    heat_lot_no: 'JBE-C360-0412',
    received_at: isoAgo(4320),
    po_status: 'Received',
    payment_status: 'Unpaid',
  },
  {
    po_id: 'PO-2026-0006',
    material_sku: 'RM-004',
    supplier_name: 'Mahindra Sanyo Special Steel',
    supplier_state: 'Maharashtra',
    supply_type: 'Intra_State',
    hsn_code: '7228',
    gst_rate_pct: 18,
    ordered_qty_kg: 565,
    po_rate_inr: 165,
    expected_delivery_at: isoAgo(10200),
    received_qty_kg: 565,
    accepted_qty_kg: 565,
    heat_lot_no: 'MSSS-44871',
    mtc_no: 'MSSS/TC/44871',
    received_at: isoAgo(10080),
    po_status: 'Received',
    payment_status: 'Unpaid',
  },
];

const SEED_FG: RecordData[] = [
  {
    fg_sku: 'FG-001',
    hsn_code: '7318',
    gst_rate_pct: 18,
    at_vendor_pcs: 80,
    unit_weight_kg: 0.02,
    item_name: 'M8x30 SS-304 Hex Flange Bolt',
    warehouse_bin: 'RACK-A1',
    unit_selling_price_inr: 6.5,
    available_pcs: 14500,
  },
  {
    fg_sku: 'FG-002',
    hsn_code: '7318',
    gst_rate_pct: 18,
    at_vendor_pcs: 2330,
    unit_weight_kg: 0.025,
    item_name: 'M10x40 EN-8 High-Tensile Stud',
    warehouse_bin: 'RACK-B3',
    unit_selling_price_inr: 8.0,
    available_pcs: 9200,
  },
  {
    fg_sku: 'FG-003',
    hsn_code: '7318',
    gst_rate_pct: 18,
    at_vendor_pcs: 0,
    unit_weight_kg: 0.016,
    item_name: 'M12 Brass C360 Spacer Nut',
    warehouse_bin: 'RACK-C2',
    unit_selling_price_inr: 11.5,
    available_pcs: 3400,
  },
];

const SEED_BATCH_LOGS: RecordData[] = [
  {
    batch_id: 'BTH-2026-0001',
    outlet_id: 'OUTLET-A',
    machine_code: 'CH-01',
    machine_name_snapshot: 'National 5-Die Cold Header CH-01',
    materials: [
      { material_sku: 'RM-001', qty_kg: 50, rate_inr: 285, lot_po_id: 'PO-2026-0003', heat_lot_no: 'JSL-H23117' },
    ],
    fg_sku: 'FG-001',
    unit_weight_kg: 0.02,
    good_output_pcs: 2440,
    started_at: isoAgo(520),
    completed_at: isoAgo(390),
    operator_notes: 'SS-304 M8x30 hex flange bolts — smooth cold heading run.',
    status: 'Completed',
    created_by: 'usr_sup_a',
  },
  {
    batch_id: 'BTH-2026-0002',
    outlet_id: 'OUTLET-A',
    machine_code: 'TR-04',
    machine_name_snapshot: 'Saspi Flat-Die Thread Roller TR-04',
    materials: [
      { material_sku: 'RM-002', qty_kg: 60, rate_inr: 118, lot_po_id: 'PO-2026-0004', heat_lot_no: 'TSLP-8826' },
    ],
    fg_sku: 'FG-002',
    unit_weight_kg: 0.025,
    good_output_pcs: 2330,
    started_at: isoAgo(350),
    completed_at: isoAgo(210),
    operator_notes: 'EN-8 M10 thread rolling run.',
    status: 'Completed',
    created_by: 'usr_sup_a',
  },
  {
    batch_id: 'BTH-2026-0003',
    outlet_id: 'OUTLET-A',
    machine_code: 'CH-01',
    machine_name_snapshot: 'National 5-Die Cold Header CH-01',
    materials: [
      { material_sku: 'RM-003', qty_kg: 30, rate_inr: 640, lot_po_id: 'PO-2026-0005', heat_lot_no: 'JBE-C360-0412' },
    ],
    fg_sku: 'FG-003',
    unit_weight_kg: 0.016,
    good_output_pcs: 1720,
    started_at: isoAgo(160),
    completed_at: '',
    operator_notes: 'Brass C360 slight die wear observed; flagged for QC inspection.',
    status: 'QC_Hold',
    created_by: 'usr_sup_a',
    _sla_started_at: { qc_resolution_sla: nowMs - 150 * 60_000 },
    _updated_at_ms: nowMs - 150 * 60_000,
  },
  {
    batch_id: 'BTH-2026-0004',
    outlet_id: 'OUTLET-A',
    machine_code: 'CG-02',
    machine_name_snapshot: 'Cincinnati Centerless Grinder CG-02',
    materials: [
      { material_sku: 'RM-004', qty_kg: 45, rate_inr: 165, lot_po_id: 'PO-2026-0006', heat_lot_no: 'MSSS-44871' },
    ],
    fg_sku: 'FG-002',
    unit_weight_kg: 0.025,
    started_at: isoAgo(95),
    completed_at: '',
    operator_notes: 'Precision shaft grinding for Grade 10.9 studs.',
    status: 'Running',
    created_by: 'usr_sup_a',
  },
];

const SEED_OUTLET_SALES: RecordData[] = [
  {
    order_id: 'INV-2026-0001',
    outlet_id: 'OUTLET-A',
    order_type: 'Bulk_Order',
    fg_sku: 'FG-001',
    batch_ref: 'BTH-2026-0001',
    customer_name: 'Bharat Auto Components Pvt Ltd',
    customer_gstin: '27AABCB4521K1Z3',
    place_of_supply: 'Maharashtra',
    supply_type: 'Intra_State',
    hsn_code: '7318',
    gst_rate_pct: 18,
    qty_pcs: 2300,
    unit_price_inr: 6.5,
    credited_inr: 0,
    returned_pcs: 120,
    payments: [{ paid_on: isoAgo(720), amount_inr: 17641, mode: 'Bank', reference: 'UTR-ICICI-55021', recorded_by: 'Vikram Patel' }],
    payment_status: 'Paid',
    paid_at: isoAgo(720),
    dispatched_at: isoAgo(2900),
    invoiced_at: isoAgo(2880),
    status: 'Invoiced',
    // Shipped before it was invoiced: lets a delete return its pieces.
    _posted_triggers: ['deduct_fg_on_dispatch'],
    created_by: 'usr_owner',
  },
  {
    order_id: 'INV-2026-0002',
    outlet_id: 'OUTLET-B',
    order_type: 'Outlet_Sale',
    fg_sku: 'FG-003',
    customer_name: 'Nashik Precision Motors',
    place_of_supply: 'Maharashtra',
    supply_type: 'Intra_State',
    hsn_code: '7318',
    gst_rate_pct: 18,
    qty_pcs: 1200,
    unit_price_inr: 11.5,
    credited_inr: 0,
    payments: [{ paid_on: isoAgo(1500), amount_inr: 8000, mode: 'UPI', reference: 'UPI-NPM-4471', recorded_by: 'Priya Deshmukh' }],
    payment_status: 'Partial',
    dispatched_at: isoAgo(50400),
    status: 'Dispatched',
    created_by: 'usr_mgr_b',
  },
  {
    order_id: 'INV-2026-0003',
    outlet_id: 'OUTLET-B',
    order_type: 'Bulk_Order',
    fg_sku: 'FG-002',
    customer_name: 'Godavari Agri Machinery',
    customer_gstin: '36AAGCG7712M1Z8',
    place_of_supply: 'Telangana',
    supply_type: 'Inter_State',
    hsn_code: '7318',
    gst_rate_pct: 18,
    qty_pcs: 800,
    unit_price_inr: 8.0,
    credited_inr: 0,
    payment_status: 'Unpaid',
    status: 'Draft',
    created_by: 'usr_mgr_b',
  },
];

const SEED_EXPENSES: RecordData[] = [
  {
    expense_id: 'EXP-2026-0001',
    outlet_id: 'OUTLET-A',
    category: 'Electricity_Bill',
    description: 'MSEDCL Plant A 3-Phase Industrial Power Bill',
    amount_inr: 42500,
    payment_status: 'Unpaid',
    paid_at: '',
  },
  {
    expense_id: 'EXP-2026-0002',
    outlet_id: 'OUTLET-B',
    category: 'Workshop_Rent',
    description: 'Nashik Depot Monthly Warehouse Rent',
    amount_inr: 18000,
    payments: [{ paid_on: isoAgo(2880), amount_inr: 18000, mode: 'Bank', reference: 'NEFT-DEPOT-1203', recorded_by: 'Vikram Patel' }],
    payment_status: 'Paid',
    paid_at: isoAgo(2880),
  },
];

const SEED_VENDORS: RecordData[] = [
  {
    vendor_uid: 'VND-INT-0001',
    vendor_code: 'VND-001',
    vendor_name: 'Shree Balaji Zinc Coaters',
    process_specialty: 'Zinc_Coating',
    location: 'Chakan MIDC Phase II, Plot 42',
    contact_person: 'Suresh Pawar',
    phone: '+91-98230-77101',
    sla_hours: 24,
    status: 'Active',
  },
  {
    vendor_uid: 'VND-INT-0002',
    vendor_code: 'VND-002',
    vendor_name: 'Deccan Metallurgical Testing Lab',
    process_specialty: 'Lab_Testing',
    location: 'Bhosari MIDC Sector 7',
    contact_person: 'Dr. Meera Kulkarni',
    phone: '+91-98220-33912',
    sla_hours: 12,
    status: 'Active',
  },
  {
    vendor_uid: 'VND-INT-0003',
    vendor_code: 'VND-003',
    vendor_name: 'Sahyadri Heat Treaters',
    process_specialty: 'Heat_Treatment',
    location: 'Pimpri Industrial Belt, Shed 9',
    contact_person: 'Rajesh Bhosale',
    phone: '+91-97650-11804',
    sla_hours: 18,
    status: 'Delayed_Flag',
  },
];

const SEED_VENDOR_WORKS: RecordData[] = [
  {
    work_id: 'VW-2026-0001',
    outlet_id: 'OUTLET-A',
    batch_ref: 'BTH-2026-0001',
    fg_sku: 'FG-001',
    origin_batch_status: 'Completed',
    from_type: 'Plant',
    hop_seq: 1,
    from_place: 'Bay A Forming (CH-01)',
    vendor_code: 'VND-001',
    to_place: 'Shree Balaji Zinc Coaters',
    process_step: 'Zinc_Coating',
    assigned_to: 'Ramesh Nair',
    qty_sent_pcs: 2440,
    qty_returned_pcs: 2345,
    qty_forwarded_pcs: 80, // the lab sample went on to VW-2026-0002
    dispatched_at: isoAgo(1800),
    due_at: isoAgo(360),
    completed_at: isoAgo(570),
    actual_hours: 20.5,
    last_channel: 'WhatsApp',
    last_update_note: 'Coating done, 9.2um clear pass. 2,345 back in-house, 80 sent on to the lab, 15 rejected for patchy coating.',
    vendor_cost_inr: 6400,
    status: 'Returned',
  },
  {
    work_id: 'VW-2026-0002',
    outlet_id: 'OUTLET-A',
    batch_ref: 'BTH-2026-0001',
    fg_sku: 'FG-001',
    origin_batch_status: 'Completed',
    from_type: 'Vendor',
    prev_work_id: 'VW-2026-0001',
    hop_seq: 2,
    from_place: 'Shree Balaji Zinc Coaters',
    vendor_code: 'VND-002',
    to_place: 'Deccan Metallurgical Testing Lab',
    process_step: 'Lab_Testing',
    assigned_to: 'Vikram Patel',
    qty_sent_pcs: 80,
    qty_returned_pcs: 0,
    qty_forwarded_pcs: 0,
    dispatched_at: isoAgo(480),
    due_at: isoAhead(240),
    completed_at: '',
    actual_hours: 0,
    last_channel: 'Call',
    last_update_note: 'Dr. Meera confirmed salt-spray chamber running; report expected evening.',
    vendor_cost_inr: 1850,
    status: 'In_Process',
  },
  {
    work_id: 'VW-2026-0003',
    outlet_id: 'OUTLET-A',
    batch_ref: 'BTH-2026-0002',
    fg_sku: 'FG-002',
    origin_batch_status: 'Completed',
    from_type: 'Plant',
    hop_seq: 1,
    from_place: 'Bay B Threading (TR-04)',
    vendor_code: 'VND-003',
    to_place: 'Sahyadri Heat Treaters',
    process_step: 'Heat_Treatment',
    assigned_to: 'Ramesh Nair',
    qty_sent_pcs: 2330,
    qty_returned_pcs: 0,
    qty_forwarded_pcs: 0,
    dispatched_at: isoAgo(1920),
    due_at: isoAgo(840),
    completed_at: '',
    actual_hours: 0,
    last_channel: 'Call',
    last_update_note: 'Called Rajesh at 11 AM — furnace thermocouple tripped, delayed by 14h.',
    vendor_cost_inr: 9200,
    status: 'Delayed_Issue',
  },
  {
    work_id: 'VW-2026-0004',
    outlet_id: 'OUTLET-A',
    batch_ref: 'BTH-2026-0003',
    fg_sku: 'FG-003',
    origin_batch_status: 'QC_Hold',
    from_type: 'Plant',
    hop_seq: 1,
    from_place: 'QC Hold Cage (CH-01 lot)',
    vendor_code: 'VND-002',
    to_place: 'Deccan Metallurgical Testing Lab',
    process_step: 'Lab_Testing',
    assigned_to: 'Aarav Mehta',
    qty_sent_pcs: 40,
    qty_returned_pcs: 0,
    qty_forwarded_pcs: 0,
    dispatched_at: isoAgo(210),
    due_at: isoAhead(1230),
    completed_at: '',
    actual_hours: 0,
    last_channel: 'WhatsApp',
    last_update_note: 'Lab confirmed the 40-pc sample from the held brass lot is logged for thread gauge and hardness.',
    vendor_cost_inr: 1800,
    status: 'Vendor_Received',
  },
];

// --- SEED RECORDS: ni-msme ARTISAN CLUSTERS (Mothkur Handloom + Pembarthy Metalware) ---
const SEED_CL_MACHINES: RecordData[] = [
  // Mothkur Handloom
  {
    machine_uid: 'CLA-0001',
    cluster_id: 'MOTHKUR_HANDLOOM',
    machine_code: 'LOOM-01',
    machine_name: 'Pit Loom #01 (Jacquard Saree)',
    line_zone: 'Mothkur Shed A',
    status: 'Busy',
    in_operation_since: isoAgo(110),
    down_since: '',
    last_maintenance_at: isoAgo(2400),
    total_run_hours: 412,
  },
  {
    machine_uid: 'CLA-0002',
    cluster_id: 'MOTHKUR_HANDLOOM',
    machine_code: 'LOOM-02',
    machine_name: 'Frame Loom #02 (Cotton Ikat)',
    line_zone: 'Mothkur Shed A',
    status: 'Operational',
    in_operation_since: '',
    down_since: '',
    last_maintenance_at: isoAgo(1200),
    total_run_hours: 318,
  },
  {
    machine_uid: 'CLA-0003',
    cluster_id: 'MOTHKUR_HANDLOOM',
    machine_code: 'LOOM-03',
    machine_name: 'Pit Loom #03 (Zari Border)',
    line_zone: 'Mothkur Shed B',
    status: 'Maintenance',
    in_operation_since: '',
    down_since: isoAgo(300),
    last_maintenance_at: isoAgo(6500),
    total_run_hours: 589,
  },
  // Pembarthy Metalware
  {
    machine_uid: 'CLA-0004',
    cluster_id: 'PEMBARTHY_METALWARE',
    machine_code: 'PMB-01',
    machine_name: 'Heavy Brass Spinning Lathe #01',
    line_zone: 'Pembarthy Foundry Bay',
    status: 'Operational',
    in_operation_since: '',
    down_since: '',
    last_maintenance_at: isoAgo(1500),
    total_run_hours: 620,
  },
  {
    machine_uid: 'CLA-0005',
    cluster_id: 'PEMBARTHY_METALWARE',
    machine_code: 'PMB-02',
    machine_name: 'High-Speed Buffing & Polishing #02',
    line_zone: 'Pembarthy Finishing Shed',
    status: 'Busy',
    in_operation_since: isoAgo(65),
    down_since: '',
    last_maintenance_at: isoAgo(2100),
    total_run_hours: 485,
  },
  {
    machine_uid: 'CLA-0006',
    cluster_id: 'PEMBARTHY_METALWARE',
    machine_code: 'PMB-03',
    machine_name: 'Lost-Wax Brass Casting Furnace #03',
    line_zone: 'Pembarthy Foundry Bay',
    status: 'Operational',
    in_operation_since: '',
    down_since: '',
    last_maintenance_at: isoAgo(900),
    total_run_hours: 740,
  },
];

const SEED_CL_RAW_MATERIALS: RecordData[] = [
  {
    sku_code: 'CRM-001',
    supplier_state: 'Telangana',
    hsn_code: '5205',
    gst_rate_pct: 5,
    reorder_level_kg: 40,
    cluster_id: 'MOTHKUR_HANDLOOM',
    material_name: 'Mercerized 80s Cotton Warp Thread',
    supplier_name: 'Pochampally Yarn Co-op',
    cost_per_kg_inr: 460,
    available_stock_kg: 145,
    stock_status: 'In_Stock',
  },
  {
    sku_code: 'CRM-002',
    supplier_state: 'Telangana',
    hsn_code: '3204',
    gst_rate_pct: 18,
    reorder_level_kg: 30,
    cluster_id: 'MOTHKUR_HANDLOOM',
    material_name: 'Natural Indigo & Crimson Vat Dye',
    supplier_name: 'Nalgonda Eco Dyes',
    cost_per_kg_inr: 1250,
    available_stock_kg: 24,
    stock_status: 'Low_Stock',
  },
  {
    sku_code: 'CRM-003',
    supplier_state: 'Telangana',
    hsn_code: '7409',
    gst_rate_pct: 18,
    reorder_level_kg: 60,
    cluster_id: 'PEMBARTHY_METALWARE',
    material_name: '20-Gauge Sheet Brass Roll',
    supplier_name: 'Secunderabad Non-Ferrous Metals',
    cost_per_kg_inr: 690,
    available_stock_kg: 210,
    stock_status: 'In_Stock',
  },
  {
    sku_code: 'CRM-004',
    supplier_state: 'Telangana',
    hsn_code: '7403',
    gst_rate_pct: 18,
    reorder_level_kg: 50,
    cluster_id: 'PEMBARTHY_METALWARE',
    material_name: 'Bell-Metal Bronze Casting Ingot',
    supplier_name: 'Warangal Alloy Traders',
    cost_per_kg_inr: 840,
    available_stock_kg: 32,
    stock_status: 'Low_Stock',
  },
];

const SEED_CL_POS: RecordData[] = [
  {
    po_id: 'CPO-2026-0001',
    cluster_id: 'MOTHKUR_HANDLOOM',
    material_sku: 'CRM-002',
    supplier_name: 'Nalgonda Eco Dyes',
    ordered_qty_kg: 50,
    po_rate_inr: 1250,
    supplier_state: 'Telangana',
    supply_type: 'Intra_State',
    hsn_code: '3204',
    gst_rate_pct: 18,
    expected_delivery_at: isoAgo(240), // Delayed
    po_status: 'Delayed',
    payment_status: 'Unpaid',
  },
  {
    po_id: 'CPO-2026-0002',
    cluster_id: 'PEMBARTHY_METALWARE',
    material_sku: 'CRM-004',
    supplier_name: 'Warangal Alloy Traders',
    ordered_qty_kg: 120,
    po_rate_inr: 840,
    supplier_state: 'Telangana',
    supply_type: 'Intra_State',
    hsn_code: '7403',
    gst_rate_pct: 18,
    expected_delivery_at: isoAhead(720),
    po_status: 'Ordered',
    payment_status: 'Unpaid',
  },
];

const SEED_CL_FG: RecordData[] = [
  {
    fg_sku: 'CFG-001',
    hsn_code: '5208',
    gst_rate_pct: 5,
    unit_weight_kg: 0.55,
    cluster_id: 'MOTHKUR_HANDLOOM',
    item_name: 'Mothkur Ikat Cotton Saree (Crimson)',
    unit_selling_price_inr: 2200,
    available_pcs: 46,
  },
  {
    fg_sku: 'CFG-002',
    hsn_code: '6214',
    gst_rate_pct: 5,
    unit_weight_kg: 0.22,
    cluster_id: 'MOTHKUR_HANDLOOM',
    item_name: 'Handloom Dupatta & Stole Bundle',
    unit_selling_price_inr: 950,
    available_pcs: 84,
  },
  {
    fg_sku: 'CFG-003',
    hsn_code: '7418',
    gst_rate_pct: 5,
    unit_weight_kg: 2.4,
    cluster_id: 'PEMBARTHY_METALWARE',
    item_name: 'Pembarthy Engraved Brass Urli Bowl (14")',
    unit_selling_price_inr: 3400,
    available_pcs: 28,
  },
  {
    fg_sku: 'CFG-004',
    hsn_code: '7418',
    gst_rate_pct: 5,
    unit_weight_kg: 0.85,
    cluster_id: 'PEMBARTHY_METALWARE',
    item_name: 'Hand-Beaten Temple Deepam Lamp',
    unit_selling_price_inr: 1650,
    available_pcs: 12,
  },
];

const SEED_CL_BATCHES: RecordData[] = [
  {
    batch_id: 'CLB-2026-0001',
    cluster_id: 'MOTHKUR_HANDLOOM',
    machine_code: 'LOOM-01',
    material_sku: 'CRM-001',
    fg_sku: 'CFG-001',
    artisan_name: 'Satyamma Weaver (20+ team)',
    qty_issued_kg: 8,
    unit_weight_kg: 0.55,
    started_at: isoAgo(110),
    status: 'Running',
  },
  {
    batch_id: 'CLB-2026-0002',
    cluster_id: 'PEMBARTHY_METALWARE',
    machine_code: 'PMB-02',
    material_sku: 'CRM-003',
    fg_sku: 'CFG-003',
    artisan_name: 'Malleshwari & Ramulu Artisans',
    qty_issued_kg: 12,
    unit_weight_kg: 2.4,
    started_at: isoAgo(65),
    status: 'Running',
  },
];

const SEED_CL_SALES: RecordData[] = [
  {
    order_id: 'CSL-2026-0001',
    cluster_id: 'MOTHKUR_HANDLOOM',
    order_type: 'Bulk_Order',
    fg_sku: 'CFG-001',
    customer_name: 'Telangana Handloom Emporium (Hyderabad)',
    customer_gstin: '36AAATT5512Q1Z4',
    place_of_supply: 'Telangana',
    supply_type: 'Intra_State',
    hsn_code: '5208',
    gst_rate_pct: 5,
    eway_bill_no: '361204553187',
    qty_pcs: 25,
    unit_price_inr: 2200,
    credited_inr: 0,
    returned_pcs: 2,
    payments: [{ paid_on: isoAgo(600), amount_inr: 57750, mode: 'Bank', reference: 'UTR-APGVB-30211', recorded_by: 'Srinivas Rao' }],
    payment_status: 'Paid',
    paid_at: isoAgo(600),
    dispatched_at: isoAgo(1500),
    status: 'Dispatched',
  },
  {
    order_id: 'CSL-2026-0002',
    cluster_id: 'MOTHKUR_HANDLOOM',
    order_type: 'Outlet_Sale',
    fg_sku: 'CFG-002',
    customer_name: 'Mothkur Retail Outlet Counter',
    place_of_supply: 'Telangana',
    supply_type: 'Intra_State',
    hsn_code: '6214',
    gst_rate_pct: 5,
    qty_pcs: 10,
    unit_price_inr: 950,
    credited_inr: 0,
    payment_status: 'Unpaid',
    status: 'Draft',
  },
  {
    order_id: 'CSL-2026-0003',
    cluster_id: 'PEMBARTHY_METALWARE',
    order_type: 'Bulk_Order',
    fg_sku: 'CFG-003',
    customer_name: 'Lepakshi Handicrafts Bulk Indent',
    customer_gstin: '37AAACL3349F1Z6',
    place_of_supply: 'Andhra_Pradesh',
    supply_type: 'Inter_State',
    hsn_code: '7418',
    gst_rate_pct: 5,
    qty_pcs: 15,
    unit_price_inr: 3400,
    credited_inr: 0,
    payment_status: 'Unpaid',
    status: 'Draft',
  },
];

const SEED_CL_EXPENSES: RecordData[] = [
  {
    expense_id: 'CEX-2026-0001',
    cluster_id: 'MOTHKUR_HANDLOOM',
    category: 'Electricity_Bill',
    description: 'Mothkur Dyeing & Loom Shed Current Bill',
    amount_inr: 6400,
    payment_status: 'Unpaid',
    paid_at: '',
  },
  {
    expense_id: 'CEX-2026-0002',
    cluster_id: 'MOTHKUR_HANDLOOM',
    category: 'Shed_Rent',
    description: 'Mothkur Sales Outlet & Weaving Shed Rent',
    amount_inr: 12000,
    payments: [{ paid_on: isoAgo(4000), amount_inr: 12000, mode: 'Bank', reference: 'NEFT-SHED-0912', recorded_by: 'Srinivas Rao' }],
    payment_status: 'Paid',
    paid_at: isoAgo(4000),
  },
  {
    expense_id: 'CEX-2026-0003',
    cluster_id: 'PEMBARTHY_METALWARE',
    category: 'Maintenance_Cost',
    description: 'Lathe Bearing & Buffing Wheel Replacement',
    amount_inr: 4800,
    payment_status: 'Unpaid',
    paid_at: '',
  },
];

// --- SEED: stock counts and customer returns ---
const SEED_STOCK_COUNTS: RecordData[] = [
  {
    count_id: 'STC-2026-0001',
    item_kind: 'Raw_Material',
    material_sku: 'RM-002',
    book_qty: 860,
    counted_qty: 852,
    unit_value_inr: 118,
    reason_code: 'Cycle_Count',
    notes: 'Coil ends re-weighed on the floor scale; 8 kg short of book.',
    status: 'Draft',
    created_by: 'usr_sup_a',
    created_by_name: 'Ramesh Nair',
    created_at: isoAgo(90),
  },
];

const SEED_RETURNS: RecordData[] = [
  {
    rma_id: 'RMA-2026-0001',
    outlet_id: 'OUTLET-A',
    order_id: 'INV-2026-0001',
    customer_name: 'Bharat Auto Components Pvt Ltd',
    fg_sku: 'FG-001',
    unit_price_inr: 6.5,
    gst_rate_pct: 18,
    supply_type: 'Intra_State',
    qty_returned_pcs: 120,
    reason: 'Plating_Defect',
    status: 'Received',
    created_by: 'usr_owner',
    created_at: isoAgo(300),
  },
];

const SEED_CL_STOCK_COUNTS: RecordData[] = [
  {
    count_id: 'CSC-2026-0001',
    cluster_id: 'MOTHKUR_HANDLOOM',
    item_kind: 'Finished_Good',
    fg_sku: 'CFG-002',
    book_qty: 84,
    counted_qty: 82,
    unit_value_inr: 950,
    reason_code: 'Damage',
    notes: 'Two dupattas water-stained after the shed roof leak.',
    status: 'Draft',
    created_by: 'cl_mothkur',
    created_by_name: 'Lakshmi Devi',
    created_at: isoAgo(120),
  },
];

const SEED_CL_RETURNS: RecordData[] = [
  {
    rma_id: 'CRMA-2026-0001',
    cluster_id: 'MOTHKUR_HANDLOOM',
    order_id: 'CSL-2026-0001',
    customer_name: 'Telangana Handloom Emporium (Hyderabad)',
    fg_sku: 'CFG-001',
    unit_price_inr: 2200,
    gst_rate_pct: 5,
    supply_type: 'Intra_State',
    qty_returned_pcs: 2,
    reason: 'Weave_Defect',
    status: 'Received',
    created_by: 'cl_regional_mgr',
    created_at: isoAgo(200),
  },
];

// --- SEED STATIC CHANGE HISTORY & ASSET LOGS ---
const SEED_STATIC_HISTORY: StaticChangeRecord[] = [
  {
    id: 'SH-SEED01',
    companyId: 'apex_precision',
    moduleId: 'raw_materials',
    moduleTitle: 'Raw Materials',
    branch: 'inventory_branch',
    store: 'raw_materials',
    recordId: 'RM-001',
    tenantId: 'OUTLET-A',
    changedAt: isoAgo(4320),
    changedBy: 'Vikram Patel',
    reason: 'Q4 stainless wire rod supplier revision & steel surcharge',
    changes: [
      {
        field: 'supplier_name',
        label: 'Primary Supplier',
        oldValue: 'Viraj Profiles Steel',
        newValue: 'Jindal Stainless Wire Ltd',
      },
      {
        field: 'cost_per_kg_inr',
        label: 'Cost / kg (₹)',
        oldValue: 268,
        newValue: 285,
      },
    ],
    oldRecordSnapshot: {
      sku_code: 'RM-001',
      supplier_name: 'Viraj Profiles Steel',
      cost_per_kg_inr: 268,
    },
  },
  {
    id: 'SH-SEED02',
    companyId: 'nimsme_clusters',
    moduleId: 'cl_raw_materials',
    moduleTitle: 'Threads, Dyes & Metals',
    branch: 'cl_inventory_branch',
    store: 'raw_materials',
    recordId: 'CRM-001',
    tenantId: 'MOTHKUR_HANDLOOM',
    changedAt: isoAgo(5760),
    changedBy: 'Srinivas Rao',
    reason: 'Switched to direct Pochampally yarn co-op bulk rate',
    changes: [
      {
        field: 'cost_per_kg_inr',
        label: 'Rate / kg (₹)',
        oldValue: 495,
        newValue: 460,
      },
    ],
    oldRecordSnapshot: {
      sku_code: 'CRM-001',
      cost_per_kg_inr: 495,
    },
  },
];

const SEED_ASSET_LOGS: AssetHistoryEvent[] = [
  {
    id: 'AST-SEED01',
    companyId: 'apex_precision',
    tenantId: 'OUTLET-A',
    assetKey: 'CH-01',
    assetName: 'National 5-Die Cold Header CH-01',
    location: 'Bay_A_Forming',
    eventType: 'BATCH_COMPLETED',
    detail: 'Completed BTH-2026-0001 (2,440 pcs SS-304 Hex Bolts)',
    occurredAt: isoAgo(390),
    durationMinutes: 130,
    actor: 'Ramesh Nair',
  },
  {
    id: 'AST-SEED02',
    companyId: 'apex_precision',
    tenantId: 'OUTLET-A',
    assetKey: 'HT-01',
    assetName: 'Continuous Mesh Belt Furnace HT-01',
    location: 'Bay_D_Heat_Treat',
    eventType: 'MAINTENANCE_STARTED',
    detail: 'Thermocouple calibration & belt tensioning started',
    occurredAt: isoAgo(420),
    actor: 'Ramesh Nair',
  },
  {
    id: 'AST-SEED03',
    companyId: 'nimsme_clusters',
    tenantId: 'MOTHKUR_HANDLOOM',
    assetKey: 'LOOM-03',
    assetName: 'Pit Loom #03 (Zari Border)',
    location: 'Mothkur Shed B',
    eventType: 'MAINTENANCE_STARTED',
    detail: 'Jacquard reed & warp beam alignment maintenance',
    occurredAt: isoAgo(300),
    actor: 'Lakshmi Devi',
  },
  {
    id: 'AST-SEED04',
    companyId: 'nimsme_clusters',
    tenantId: 'PEMBARTHY_METALWARE',
    assetKey: 'PMB-02',
    assetName: 'High-Speed Buffing & Polishing #02',
    location: 'Pembarthy Finishing Shed',
    eventType: 'BATCH_STARTED',
    detail: 'Started CLB-2026-0002 (52 Brass Urli Bowls)',
    occurredAt: isoAgo(65),
    actor: 'Narasimha Chary',
  },
];

const SEED_GOVERNANCE: GovernanceRequest[] = [
  {
    id: 'CR-SEED01',
    companyId: 'apex_precision',
    moduleId: 'daily_batch_log',
    moduleTitle: 'Daily Batch Log',
    branch: 'production_branch',
    store: 'batch_logs',
    primaryKey: 'batch_id',
    recordId: 'BTH-2026-0002',
    requestedBy: 'Ramesh Nair',
    requestedByRole: 'floor_supervisor',
    requestedAt: isoAgo(90),
    reason: 'Recounted finished crate after ultrasonic wash; +35 good pieces recovered.',
    status: 'pending',
    diffs: [
      {
        field: 'good_output_pcs',
        label: 'Good Output (pcs)',
        old_value: 2330,
        new_value: 2365,
      },
    ],
    proposedPatch: { good_output_pcs: 2365 },
  },
];

const SEED_COMMENTS: OperationalComment[] = [
  {
    id: 'CMT-SEED01',
    tenantId: 'OUTLET-A',
    companyId: 'apex_precision',
    recordId: 'VW-2026-0003',
    batchId: 'BTH-2026-0002',
    vendorCode: 'VND-003',
    moduleId: 'vendor_works',
    channel: 'Call',
    author: 'Ramesh Nair',
    authorRole: 'floor_supervisor',
    phaseLabel: 'Bay B Threading (TR-04) → Sahyadri Heat Treaters',
    message: 'Called Rajesh at 11 AM: furnace thermocouple tripped, holding 5,820 studs. Promised re-run tonight.',
    severity: 'warning',
    createdAt: isoAgo(180),
  },
  {
    id: 'CMT-SEED02',
    tenantId: 'OUTLET-A',
    companyId: 'apex_precision',
    recordId: 'VW-2026-0002',
    batchId: 'BTH-2026-0001',
    vendorCode: 'VND-002',
    moduleId: 'vendor_works',
    channel: 'Call',
    author: 'Vikram Patel',
    authorRole: 'owner',
    phaseLabel: 'Shree Balaji Zinc Coaters → Deccan Lab',
    message: 'Dr. Meera confirmed salt-spray test started on 80 sample bolts; certificate by evening.',
    severity: 'info',
    createdAt: isoAgo(95),
  },
  {
    id: 'CMT-SEED03',
    tenantId: 'OUTLET-A',
    companyId: 'apex_precision',
    recordId: 'VW-2026-0004',
    batchId: 'BTH-2026-0003',
    vendorCode: 'VND-002',
    moduleId: 'vendor_works',
    channel: 'WhatsApp',
    author: 'Aarav Mehta',
    authorRole: 'admin',
    phaseLabel: 'QC Hold Cage → Deccan Metallurgical Testing Lab',
    message: 'WhatsApp from the lab: "40 brass spacer nuts received. Thread gauge and hardness report by tomorrow noon."',
    severity: 'resolved',
    createdAt: isoAgo(70),
  },
  {
    id: 'CMT-SEED04',
    tenantId: 'MOTHKUR_HANDLOOM',
    companyId: 'nimsme_clusters',
    recordId: 'CLB-2026-0001',
    batchId: 'CLB-2026-0001',
    moduleId: 'cl_batch_log',
    channel: 'Floor_Note',
    author: 'Lakshmi Devi',
    authorRole: 'cluster_lead',
    phaseLabel: 'Mothkur Shed A (LOOM-01) → Cluster Outlet',
    message: 'Zari border loom running smoothly; 18 sarees expected off the beam by 6 PM.',
    severity: 'info',
    createdAt: isoAgo(50),
  },
];

const DEFAULT_APEX_WORKFLOW_PHASES: WorkflowPhaseTemplate[] = [
  {
    id: 'wf-1',
    order: 1,
    placeName: 'In-House Cold Forming / Threading',
    taskTitle: 'Log batch materials & machine run',
    assignedTo: 'Ramesh Nair',
    assignedRole: 'floor_supervisor',
    targetHours: 4,
  },
  {
    id: 'wf-2',
    order: 2,
    placeName: 'Shree Balaji Zinc Coaters (3rd Party)',
    taskTitle: 'Track dispatch, WhatsApp gate receipt & coating check-in',
    assignedTo: 'Ramesh Nair',
    assignedRole: 'floor_supervisor',
    targetHours: 24,
  },
  {
    id: 'wf-3',
    order: 3,
    placeName: 'Deccan Metallurgical Lab (3rd Party)',
    taskTitle: 'Confirm hardness & salt-spray test report',
    assignedTo: 'Vikram Patel',
    assignedRole: 'owner',
    targetHours: 12,
  },
  {
    id: 'wf-4',
    order: 4,
    placeName: 'Plant A Return QC & Finished Goods Store',
    taskTitle: 'Verify returned piece count & credit Finished Goods',
    assignedTo: 'Aarav Mehta',
    assignedRole: 'admin',
    targetHours: 2,
  },
];

const SEED_VERSION = 9;

let activeSeedPromise: Promise<OmdModuleRecord[]> | null = null;

/** True when this browser holds data from an older demo than the app ships. */
export async function isDemoDataOutdated(): Promise<boolean> {
  return (await branchManager.getSeedVersion()) < SEED_VERSION && (await branchManager.getAllModules()).length > 0;
}

export async function ensureDemoSeeded(forceReset = false): Promise<OmdModuleRecord[]> {
  if (activeSeedPromise) {
    return activeSeedPromise;
  }

  activeSeedPromise = (async () => {
    try {
      if (!forceReset) {
        // Records typed into this browser are never wiped by an app update, even when the demo
        // changed: isDemoDataOutdated() tells the screen, and only Reset Demo Data erases.
        const existing = await branchManager.getAllModules();
        if (existing.length > 0) return existing;
      } else {
        await branchManager.clearAllDatabases();
      }

      const seedMap: Record<string, RecordData[]> = {
        machines: SEED_MACHINES,
        raw_materials: SEED_RAW_MATERIALS,
        purchase_orders: SEED_POS,
        finished_goods: SEED_FG,
        daily_batch_log: SEED_BATCH_LOGS,
        outlet_sales: SEED_OUTLET_SALES,
        expenses_ledger: SEED_EXPENSES,
        vendors: SEED_VENDORS,
        vendor_works: SEED_VENDOR_WORKS,
        cl_machines: SEED_CL_MACHINES,
        cl_raw_materials: SEED_CL_RAW_MATERIALS,
        cl_purchase_orders: SEED_CL_POS,
        cl_finished_goods: SEED_CL_FG,
        cl_batch_log: SEED_CL_BATCHES,
        cl_sales_orders: SEED_CL_SALES,
        cl_expenses: SEED_CL_EXPENSES,
        stock_counts: SEED_STOCK_COUNTS,
        customer_returns: SEED_RETURNS,
        cl_stock_counts: SEED_CL_STOCK_COUNTS,
        cl_customer_returns: SEED_CL_RETURNS,
      };

      for (const mod of DEFAULT_MODULES) {
        const parsed = parseOmd(mod.source);
        if (!parsed.ok) {
          throw new Error(`Invalid seed .omd in ${mod.filename}: ${parsed.errors[0]?.message}`);
        }
        await branchManager.saveModule(mod, parsed.config);
        const rows = seedMap[mod.id];
        if (rows) {
          await branchManager.seedBranchRecords(parsed.config, rows);
        }
      }

      await branchManager.seedGovernanceRequests(SEED_GOVERNANCE);
      await branchManager.seedStaticHistory(SEED_STATIC_HISTORY);
      await branchManager.seedAssetLogs(SEED_ASSET_LOGS);
      await branchManager.seedComments(SEED_COMMENTS);

      const apexLayout = await branchManager.getDashboardLayout('apex_precision');
      await branchManager.saveDashboardLayout({
        ...apexLayout,
        workflowBreakdowns: {
          ...(apexLayout.workflowBreakdowns ?? {}),
          daily_batch_log: DEFAULT_APEX_WORKFLOW_PHASES,
          vendor_works: DEFAULT_APEX_WORKFLOW_PHASES,
        },
      });

      await branchManager.setSeedVersion(SEED_VERSION);
      return branchManager.getAllModules();
    } finally {
      activeSeedPromise = null;
    }
  })();

  return activeSeedPromise;
}

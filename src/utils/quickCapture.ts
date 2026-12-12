import { RecordData } from '../omd/evaluator';
import { OmdConfig } from '../omd/types';

export interface QuickCaptureResult {
  draft: RecordData;
  matchedFields: string[];
  summary: string;
}

export function getQuickCaptureHint(config: OmdConfig): string {
  const store = config.database.store;
  if (store === 'batch_logs') {
    return 'Quick Log: e.g. "CH-01 RM-001 50kg" or "LOOM-02 CRM-001 12kg CRM-002 2kg"';
  }
  if (store === 'outlet_orders') {
    return 'Quick Order: e.g. "Bharat Auto 1500pcs @8"';
  }
  if (store === 'expenses') {
    return 'Quick Bill: e.g. "Electricity_Bill 6400 Shed power bill"';
  }
  return `Quick Entry: type values or key:value pairs for ${config.meta?.title ?? store}`;
}

export function parseQuickCaptureLine(
  input: string,
  config: OmdConfig,
): QuickCaptureResult | null {
  const raw = input.trim();
  if (!raw) return null;

  const draft: RecordData = {};
  const matchedFields: string[] = [];
  const store = config.database.store;

  const kvRegex = /([a-zA-Z0-9_]+):(?:"([^"]+)"|'([^']+)'|(\S+))/g;
  let remaining = raw;
  let match: RegExpExecArray | null;
  while ((match = kvRegex.exec(raw)) !== null) {
    const k = match[1];
    const v = match[2] ?? match[3] ?? match[4] ?? '';
    const f = config.schema.find((col) => col.name === k);
    if (f) {
      draft[k] =
        f.db_type === 'integer' || f.db_type === 'float' || f.db_type === 'currency'
          ? Number(v)
          : v;
      matchedFields.push(k);
      remaining = remaining.replace(match[0], '').trim();
    }
  }

  for (const field of config.schema) {
    if (field.db_type === 'enum' && field.options && draft[field.name] === undefined) {
      for (const opt of field.options) {
        const re = new RegExp(`\\b${opt}\\b`, 'i');
        if (re.test(remaining)) {
          draft[field.name] = opt;
          matchedFields.push(field.name);
          remaining = remaining.replace(re, '').trim();
          break;
        }
      }
    }
  }

  if (store === 'batch_logs') {
    const mach = /\b((?:CH|TR|CG|HT|LOOM|PMB)-\d{2,4})\b/i.exec(remaining);
    if (mach) {
      draft.machine_code = mach[1].toUpperCase();
      matchedFields.push('machine_code');
      remaining = remaining.replace(mach[0], '').trim();
    }
    // "RM-001 40kg RM-002 5kg" -> several material lines.
    const pairRe = /\b((?:C?RM)-\d{3,4})\b\s+(\d+(?:\.\d+)?)\s*kg\b/gi;
    const pairs = [...remaining.matchAll(pairRe)];
    if (pairs.length > 1) {
      draft.materials = pairs.map((p) => ({
        material_sku: p[1].toUpperCase(),
        qty_kg: Number(p[2]),
      }));
      matchedFields.push('materials');
      for (const p of pairs) remaining = remaining.replace(p[0], '').trim();
    }
    const sku = /\b((?:C?RM)-\d{3,4})\b/i.exec(remaining);
    if (sku) {
      draft.material_sku = sku[1].toUpperCase();
      matchedFields.push('material_sku');
      remaining = remaining.replace(sku[0], '').trim();
    }
    const fg = /\b((?:C?FG)-\d{3,4})\b/i.exec(remaining);
    if (fg) {
      draft.fg_sku = fg[1].toUpperCase();
      matchedFields.push('fg_sku');
      remaining = remaining.replace(fg[0], '').trim();
    }
    const kg = /(\d+(?:\.\d+)?)\s*kg\b/i.exec(remaining);
    if (kg) {
      draft.qty_issued_kg = Number(kg[1]);
      matchedFields.push('qty_issued_kg');
      remaining = remaining.replace(kg[0], '').trim();
    }
    const pcs = /(\d+)\s*pcs?\b/i.exec(remaining);
    if (pcs) {
      draft.good_output_pcs = Number(pcs[1]);
      matchedFields.push('good_output_pcs');
      remaining = remaining.replace(pcs[0], '').trim();
    }
    if (remaining.length > 2) {
      if (config.schema.some((f) => f.name === 'artisan_name') && !draft.artisan_name) {
        draft.artisan_name = remaining;
        matchedFields.push('artisan_name');
      } else {
        draft.operator_notes = remaining;
        matchedFields.push('operator_notes');
      }
    }
  } else if (store === 'expenses') {
    const amt = /(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)/i.exec(remaining);
    if (amt) {
      draft.amount_inr = Number(amt[1]);
      matchedFields.push('amount_inr');
      remaining = remaining.replace(amt[0], '').trim();
    }
    if (remaining) {
      draft.description = remaining;
      matchedFields.push('description');
    }
  } else if (store === 'outlet_orders') {
    const qtyMatch = /(\d+)\s*pcs?\b/i.exec(remaining);
    const rateMatch = /@\s*(\d+(?:\.\d+)?)/.exec(remaining);
    if (qtyMatch) {
      draft.qty_pcs = Number(qtyMatch[1]);
      matchedFields.push('qty_pcs');
      remaining = remaining.replace(qtyMatch[0], '').trim();
    }
    if (rateMatch) {
      draft.unit_price_inr = Number(rateMatch[1]);
      matchedFields.push('unit_price_inr');
      remaining = remaining.replace(rateMatch[0], '').trim();
    }
    if (remaining) {
      draft.customer_name = remaining;
      matchedFields.push('customer_name');
    }
  } else if (remaining && matchedFields.length === 0) {
    const firstText = config.schema.find(
      (f) =>
        f.name !== config.database.primary_key &&
        (f.db_type === 'string' || f.db_type === 'text') &&
        f.show_in_form,
    );
    if (firstText) {
      draft[firstText.name] = remaining;
      matchedFields.push(firstText.name);
    }
  }

  if (matchedFields.length === 0) return null;

  return {
    draft,
    matchedFields,
    summary: matchedFields
      .map((f) =>
        f === 'materials'
          ? `materials=${(draft.materials as RecordData[])
              .map((r) => `${String(r.material_sku)} ${String(r.qty_kg)}kg`)
              .join(' + ')}`
          : `${f}=${String(draft[f])}`,
      )
      .join(' · '),
  };
}

export function parseMultiLineNotebook(
  blockText: string,
  config: OmdConfig,
): RecordData[] {
  const lines = blockText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const drafts: RecordData[] = [];
  for (const line of lines) {
    const parsed = parseQuickCaptureLine(line, config);
    if (parsed) {
      drafts.push(parsed.draft);
    }
  }
  return drafts;
}

export interface RepeatPreset {
  id: string;
  label: string;
  draft: RecordData;
}

export function buildRepeatPresets(
  config: OmdConfig,
  records: RecordData[],
): RepeatPreset[] {
  if (records.length === 0) return [];
  const pk = config.database.primary_key;
  const recent = [...records].slice(-2).reverse();

  return recent.map((rec, idx) => {
    const clone: RecordData = { ...rec };
    delete clone[pk];
    delete clone._sla_started_at;
    delete clone._updated_at_ms;
    delete clone.created_at;
    delete clone.updated_at;
    delete clone.started_at;
    delete clone.completed_at;
    if (config.workflow?.initial) {
      clone[config.workflow.state_field] = config.workflow.initial;
    }

    const summaryCols = config.schema
      .filter(
        (f) =>
          f.name !== pk &&
          f.show_in_table &&
          rec[f.name] !== undefined &&
          rec[f.name] !== '',
      )
      .slice(0, 3)
      .map((f) => String(rec[f.name]));

    return {
      id: `repeat-${idx}`,
      label: `Repeat: ${summaryCols.join(' • ')}`,
      draft: clone,
    };
  });
}

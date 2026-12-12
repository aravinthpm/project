import * as XLSX from 'xlsx';
import { RecordData } from '../omd/evaluator';
import { OmdConfig } from '../omd/types';

function escapeXml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toTallyDate(dateStr: unknown): string {
  const raw = String(dateStr ?? '').trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (m) return `${m[1]}${m[2]}${m[3]}`;
  const now = new Date();
  const y = now.getFullYear();
  const mo = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}${mo}${d}`;
}

export function generateTallyXml(
  config: OmdConfig,
  records: RecordData[],
  companyName = 'Apex Precision Fasteners Pvt Ltd',
): string {
  const pk = config.database.primary_key;
  const isSales =
    config.database.store.includes('order') ||
    config.database.branch.includes('sales');
  const vchType = isSales ? 'Sales' : 'Stock Journal';

  const messages = records.map((rec) => {
    const vchNumber = escapeXml(rec[pk] ?? '');
    const vchDate = toTallyDate(rec.order_date ?? rec.last_cleaned_date);
    const outlet = escapeXml(rec.outlet_id ?? 'OUTLET-A');
    const party = escapeXml(
      rec.customer_name ?? rec.material_name ?? `Shop Floor (${outlet})`,
    );

    const amount = Number(
      rec.order_total_inr ??
        rec.stock_value_inr ??
        (Number(rec.qty_issued_kg ?? 0) * Number(rec.unit_cost_inr ?? 0) || 0),
    );
    const safeAmount = Number.isFinite(amount) ? amount.toFixed(2) : '0.00';

    const items = Array.isArray(rec.items) ? (rec.items as RecordData[]) : [];
    const inventoryXml =
      items.length > 0
        ? items
            .map((it) => {
              const itemName = escapeXml(it.sku_name ?? 'Fastener Item');
              const qty = Number(it.qty_pcs ?? 0);
              const rate = Number(it.rate_inr ?? 0).toFixed(2);
              const total = Number(it.line_total ?? qty * Number(rate)).toFixed(2);
              return `
          <ALLINVENTORYENTRIES.LIST>
            <STOCKITEMNAME>${itemName}</STOCKITEMNAME>
            <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
            <RATE>${rate}/pcs</RATE>
            <AMOUNT>${total}</AMOUNT>
            <ACTUALQTY>${qty} pcs</ACTUALQTY>
            <BILLEDQTY>${qty} pcs</BILLEDQTY>
          </ALLINVENTORYENTRIES.LIST>`;
            })
            .join('')
        : `
          <ALLINVENTORYENTRIES.LIST>
            <STOCKITEMNAME>${escapeXml(
              rec.fg_sku ?? rec.material_name ?? rec.material_sku ?? rec.machine_code ?? 'Operational Item',
            )}</STOCKITEMNAME>
            <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
            <AMOUNT>${safeAmount}</AMOUNT>
            <ACTUALQTY>${Number(rec.qty_pcs ?? rec.good_output_pcs ?? (rec.batch_id ? 0 : rec.available_stock_kg ?? 1))}</ACTUALQTY>
          </ALLINVENTORYENTRIES.LIST>`;

    return `
      <TALLYMESSAGE xmlns:UDF="TallyUDF">
        <VOUCHER VCHTYPE="${vchType}" ACTION="Create">
          <DATE>${vchDate}</DATE>
          <VOUCHERTYPENAME>${vchType}</VOUCHERTYPENAME>
          <VOUCHERNUMBER>${vchNumber}</VOUCHERNUMBER>
          <PARTYLEDGERNAME>${party}</PARTYLEDGERNAME>
          <COSTCENTRENAME>${outlet}</COSTCENTRENAME>
          <NARRATION>Exported from .omd branch ${escapeXml(config.database.branch)} (${vchNumber})</NARRATION>
          <ALLLEDGERENTRIES.LIST>
            <LEDGERNAME>${party}</LEDGERNAME>
            <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>
            <AMOUNT>-${safeAmount}</AMOUNT>
          </ALLLEDGERENTRIES.LIST>
          <ALLLEDGERENTRIES.LIST>
            <LEDGERNAME>${isSales ? 'Fasteners Sales A/c' : 'Manufacturing Consumption A/c'}</LEDGERNAME>
            <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
            <AMOUNT>${safeAmount}</AMOUNT>
          </ALLLEDGERENTRIES.LIST>${inventoryXml}
        </VOUCHER>
      </TALLYMESSAGE>`;
  });

  return `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Import Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>Vouchers</REPORTNAME>
        <STATICVARIABLES>
          <SVCURRENTCOMPANY>${escapeXml(companyName)}</SVCURRENTCOMPANY>
        </STATICVARIABLES>
      </REQUESTDESC>
      <REQUESTDATA>${messages.join('\n')}
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>
`;
}

export function recordsToCsv(config: OmdConfig, records: RecordData[]): string {
  const cols = config.schema.map((f) => f.name);
  const escapeCsv = (val: unknown) => {
    const str =
      typeof val === 'object' && val !== null ? JSON.stringify(val) : String(val ?? '');
    if (/[",\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const header = cols.join(',');
  const rows = records.map((r) => cols.map((c) => escapeCsv(r[c])).join(','));
  return [header, ...rows].join('\n');
}

export function triggerDownload(
  content: BlobPart,
  filename: string,
  mimeType: string,
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportModuleData(
  config: OmdConfig,
  records: RecordData[],
  format: 'csv' | 'json' | 'tally_xml' | 'xlsx',
): void {
  const base = `${config.database.branch}_${config.database.store}`;
  if (format === 'json') {
    triggerDownload(
      JSON.stringify(records, null, 2),
      `${base}.json`,
      'application/json',
    );
    return;
  }
  if (format === 'tally_xml') {
    triggerDownload(
      generateTallyXml(config, records),
      `${base}_tally.xml`,
      'application/xml',
    );
    return;
  }
  if (format === 'xlsx') {
    const flatRows = records.map((r) => {
      const obj: Record<string, unknown> = {};
      for (const f of config.schema) {
        const val = r[f.name];
        obj[f.name] = typeof val === 'object' && val !== null ? JSON.stringify(val) : val;
      }
      return obj;
    });
    const ws = XLSX.utils.json_to_sheet(flatRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, config.database.store.slice(0, 31));
    XLSX.writeFile(wb, `${base}.xlsx`);
    return;
  }
  triggerDownload(recordsToCsv(config, records), `${base}.csv`, 'text/csv;charset=utf-8');
}

export function downloadSampleExcelTemplate(config: OmdConfig): void {
  const isSales = config.database.store === 'outlet_orders';
  const rows: Record<string, unknown>[] = isSales
    ? [
        {
          outlet_id: 'OUTLET-A',
          order_date: '2026-12-08',
          customer_name: 'Kalyani Forge Traders',
          customer_gstin: '27AABCK1234R1Z5',
          payment_terms: 'Credit_30D',
          status: 'Draft',
          items: JSON.stringify([
            { sku_name: 'M8x30 SS-304 Bolt', qty_pcs: 1000, rate_inr: 6.5 },
          ]),
        },
        {
          outlet_id: 'OUTLET-B',
          order_date: '2026-12-08',
          customer_name: 'Nashik Auto Spares',
          customer_gstin: '27AADCN9988K1Z1',
          payment_terms: 'UPI_NEFT',
          status: 'Dispatched',
          items: JSON.stringify([
            { sku_name: 'M10 EN-8 Hex Nut', qty_pcs: 2000, rate_inr: 4.25 },
          ]),
        },
        {
          outlet_id: 'OUTLET-C',
          order_date: '2026-12-08',
          customer_name: 'Aurangabad Agro Hardware',
          customer_gstin: '27AAECA5521M1Z8',
          payment_terms: 'Advance',
          status: 'Draft',
          items: JSON.stringify([
            { sku_name: 'Brass C360 Spacer', qty_pcs: 500, rate_inr: 12.0 },
          ]),
        },
      ]
    : [
        Object.fromEntries(
          config.schema
            .filter((f) => f.name !== config.database.primary_key && !f.formula)
            .map((f) => [
              f.name,
              f.default ?? (f.db_type === 'integer' || f.db_type === 'float' ? 100 : 'Sample Value'),
            ]),
        ),
      ];

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'import_template');
  XLSX.writeFile(wb, `${config.database.store}_import_template.xlsx`);
}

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

/**
 * The Tally voucher a module's records become: sales, purchases, returns (credit notes) and
 * expenses (journals). Masters and production logs keep no vouchers, so they get null.
 */
export function tallyVoucherType(config: OmdConfig): 'Sales' | 'Purchase' | 'Credit Note' | 'Journal' | null {
  const { store, branch } = config.database;
  // "purchase_orders" contains "order": decide purchase first, or POs export as sales vouchers.
  if (store.includes('purchase')) return 'Purchase';
  if (store.includes('order') || branch.includes('sales')) return 'Sales';
  if (store === 'returns') return 'Credit Note';
  if (store === 'expenses') return 'Journal';
  return null;
}

/** companyName must match the company's name in Tally (Workspace Settings → Branding). */
export function generateTallyXml(
  config: OmdConfig,
  records: RecordData[],
  companyName = 'Apex Precision Fasteners',
): string {
  const pk = config.database.primary_key;
  const vchType = tallyVoucherType(config);
  const isSales = vchType === 'Sales';
  const isPurchase = vchType === 'Purchase';
  const isReturn = vchType === 'Credit Note';
  const isExpense = vchType === 'Journal';
  // Tally signs: a debit is ISDEEMEDPOSITIVE Yes with a negative amount.
  const ledger = (name: unknown, amount: number, debit: boolean) =>
    amount > 0
      ? `
          <ALLLEDGERENTRIES.LIST>
            <LEDGERNAME>${escapeXml(name)}</LEDGERNAME>
            <ISDEEMEDPOSITIVE>${debit ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>
            <AMOUNT>${debit ? '-' : ''}${amount.toFixed(2)}</AMOUNT>
          </ALLLEDGERENTRIES.LIST>`
      : '';

  // Only what has happened becomes a voucher: no draft orders, open POs or uninspected returns.
  const sf = config.workflow?.state_field;
  const happened = (r: RecordData) => {
    if (!sf) return true;
    if (isPurchase) return r[sf] === 'Received';
    if (isSales || isReturn) return r[sf] !== config.workflow?.initial;
    return true;
  };

  const messages = (vchType ? records.filter(happened) : []).map((rec) => {
    const vchNumber = escapeXml(rec[pk] ?? '');
    const vchDate = toTallyDate(
      rec.invoiced_at ?? rec.received_at ?? rec.inspected_at ?? rec.order_date ?? rec.created_at,
    );
    const outlet = escapeXml(rec.outlet_id ?? rec.cluster_id ?? 'OUTLET-A');
    // An expense bill is owed until paid; its payments are booked in Tally against Expenses Payable.
    const party = escapeXml(
      isExpense ? 'Expenses Payable' : (rec.customer_name ?? rec.supplier_name ?? `Cash (${outlet})`),
    );

    const amount = Number(rec.order_total_inr ?? rec.bill_total_inr ?? rec.credit_note_inr ?? rec.amount_inr ?? 0);
    const total = Number.isFinite(amount) ? amount : 0;
    // GST is kept on its own ledgers so the CA can file GSTR-1 / claim input credit from the import.
    const cgst = Number(rec.cgst_inr) || 0;
    const sgst = Number(rec.sgst_inr) || 0;
    const igst = Number(rec.igst_inr) || 0;
    const taxable = Math.max(0, total - cgst - sgst - igst);
    const gstin = rec.customer_gstin ? `\n          <PARTYGSTIN>${escapeXml(rec.customer_gstin)}</PARTYGSTIN>` : '';
    const pos = rec.place_of_supply ?? rec.supplier_state;
    const placeOfSupply = pos ? `\n          <PLACEOFSUPPLY>${escapeXml(String(pos).replace(/_/g, ' '))}</PLACEOFSUPPLY>` : '';

    const inventoryXml = isExpense
      ? ''
      : `
          <ALLINVENTORYENTRIES.LIST>
            <STOCKITEMNAME>${escapeXml(rec.fg_sku ?? rec.material_name ?? rec.material_sku ?? '')}</STOCKITEMNAME>
            <ISDEEMEDPOSITIVE>${isPurchase || isReturn ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>${
              rec.hsn_code ? `\n            <GSTHSNCODE>${escapeXml(rec.hsn_code)}</GSTHSNCODE>` : ''
            }
            <AMOUNT>${taxable.toFixed(2)}</AMOUNT>
            <ACTUALQTY>${Number(rec.qty_pcs ?? rec.accepted_qty_kg ?? rec.qty_returned_pcs ?? 0)}</ACTUALQTY>
          </ALLINVENTORYENTRIES.LIST>`;

    // Sales: party Dr, sales + output GST Cr. Purchase, credit note and expense: the other way round.
    const partyIsDebit = isSales;
    const book = isSales
      ? 'Sales A/c'
      : isPurchase
        ? 'Purchases A/c'
        : isReturn
          ? 'Sales Returns A/c'
          : `${String(rec.category ?? 'Operating Expenses').replace(/_/g, ' ')} A/c`;
    const side = isSales ? 'Output' : 'Input';
    const taxSide = isReturn ? 'Output' : side;

    return `
      <TALLYMESSAGE xmlns:UDF="TallyUDF">
        <VOUCHER VCHTYPE="${vchType}" ACTION="Create">
          <DATE>${vchDate}</DATE>
          <VOUCHERTYPENAME>${vchType}</VOUCHERTYPENAME>
          <VOUCHERNUMBER>${vchNumber}</VOUCHERNUMBER>
          <PARTYLEDGERNAME>${party}</PARTYLEDGERNAME>${gstin}${placeOfSupply}
          <COSTCENTRENAME>${outlet}</COSTCENTRENAME>
          <NARRATION>Exported from .omd branch ${escapeXml(config.database.branch)} (${vchNumber})</NARRATION>${ledger(
            party,
            total,
            partyIsDebit,
          )}${ledger(book, taxable, !partyIsDebit)}${ledger(`${taxSide} CGST`, cgst, !partyIsDebit)}${ledger(
            `${taxSide} SGST`,
            sgst,
            !partyIsDebit,
          )}${ledger(`${taxSide} IGST`, igst, !partyIsDebit)}${inventoryXml}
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
    let str =
      typeof val === 'object' && val !== null ? JSON.stringify(val) : String(val ?? '');
    // Text starting with = + - @ runs as a formula in Excel; a leading ' keeps it text.
    if (typeof val === 'string' && /^[=+\-@\t\r]/.test(str)) str = `'${str}`;
    if (/[",\n\r]/.test(str)) {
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
  companyName?: string,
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
      generateTallyXml(config, records, companyName),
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

/** One sample row with the columns an import of this module reads: typed fields, not system ones. */
export function sampleTemplateRow(config: OmdConfig): Record<string, unknown> {
  return Object.fromEntries(
    config.schema
      .filter((f) => f.name !== config.database.primary_key && !f.formula && !f.readonly)
      .map((f) => [
        f.name,
        f.default ??
          f.options?.[0] ??
          f.placeholder ??
          (['integer', 'float', 'currency'].includes(f.db_type) ? 100 : 'Sample Value'),
      ]),
  );
}

export function downloadSampleExcelTemplate(config: OmdConfig): void {
  const ws = XLSX.utils.json_to_sheet([sampleTemplateRow(config)]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'import_template');
  XLSX.writeFile(wb, `${config.database.store}_import_template.xlsx`);
}

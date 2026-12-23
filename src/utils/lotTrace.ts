import { RecordData } from '../omd/evaluator';

/** The coil lots (received PO ids) a batch drew on, one per material line. */
export const lotsOf = (batch: RecordData): string[] =>
  ((Array.isArray(batch.materials) ? batch.materials : []) as RecordData[])
    .map((l) => String(l.lot_po_id ?? ''))
    .filter(Boolean);

/**
 * Coil to customer and back: a heat no., PO, batch, invoice or customer finds every lot,
 * batch, outside process and shipment on the same chain (what a complaint or recall needs).
 * `data` holds rows by store: purchase_orders, batch_logs, outlet_orders, vendor_works.
 */
export function traceLot(query: string, data: Record<string, RecordData[]>) {
  const needle = query.trim().toLowerCase();
  const lots = (data.purchase_orders ?? []).filter((p) => p.po_status === 'Received');
  const batches = data.batch_logs ?? [];
  const orders = data.outlet_orders ?? [];
  if (!needle) return null;
  const has = (...vals: unknown[]) => vals.some((v) => String(v ?? '').toLowerCase().includes(needle));

  const lotIds = new Set(lots.filter((p) => has(p.po_id, p.heat_lot_no, p.mtc_no)).map((p) => String(p.po_id)));
  const batchIds = new Set(batches.filter((b) => has(b.batch_id)).map((b) => String(b.batch_id)));
  const orderHits = orders.filter((o) => has(o.order_id, o.customer_name));
  for (const o of orderHits) if (o.batch_ref) batchIds.add(String(o.batch_ref));
  // From lots forward to the batches that drew on them, and from batches back to their lots.
  for (const b of batches) if (lotsOf(b).some((id) => lotIds.has(id))) batchIds.add(String(b.batch_id));
  for (const b of batches) if (batchIds.has(String(b.batch_id))) lotsOf(b).forEach((id) => lotIds.add(id));
  const orderIds = new Set(orderHits.map((o) => String(o.order_id)));
  for (const o of orders) if (batchIds.has(String(o.batch_ref ?? ''))) orderIds.add(String(o.order_id));

  return {
    lots: lots.filter((p) => lotIds.has(String(p.po_id))),
    batches: batches.filter((b) => batchIds.has(String(b.batch_id))),
    legs: (data.vendor_works ?? []).filter((w) => batchIds.has(String(w.batch_ref))),
    orders: orders.filter((o) => orderIds.has(String(o.order_id))),
  };
}

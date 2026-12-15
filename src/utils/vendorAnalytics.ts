import { RecordData } from '../omd/evaluator';

export interface VendorPerformanceRow {
  vendorCode: string;
  vendorName: string;
  specialty: string;
  phone: string;
  slaHours: number;
  totalWorks: number;
  activeWorks: number;
  completedWorks: number;
  delayedWorks: number;
  avgActualHours: number;
  totalDelayHours: number;
  onTimePct: number;
}

export interface BatchRouteHop {
  workId: string;
  batchRef: string;
  hopSeq: number;
  fromPlace: string;
  toPlace: string;
  vendorCode: string;
  processStep: string;
  assignedTo: string;
  qtySent: number;
  qtyReturned: number;
  status: string;
  lastChannel: string;
  lastNote: string;
  dispatchedAt: string;
  dueAt: string;
  completedAt: string;
  actualHours: number;
  isOverdue: boolean;
  overdueHours: number;
  raw: RecordData;
}

export function computeVendorWorkAnalytics(
  vendors: RecordData[],
  vendorWorks: RecordData[],
  nowMs = Date.now(),
): {
  vendorStats: VendorPerformanceRow[];
  hopsByBatch: { batchRef: string; hops: BatchRouteHop[] }[];
  allHops: BatchRouteHop[];
  overdueHops: BatchRouteHop[];
} {
  const slaByVendor = new Map<string, number>();
  for (const v of vendors) {
    slaByVendor.set(String(v.vendor_code ?? ''), Number(v.sla_hours ?? 24) || 24);
  }

  const allHops: BatchRouteHop[] = vendorWorks.map((w) => {
    const status = String(w.status ?? 'Dispatched');
    const dueStr = String(w.due_at ?? '');
    const dueMs = dueStr ? Date.parse(dueStr) : NaN;
    const dispatchedMs = w.dispatched_at ? Date.parse(String(w.dispatched_at)) : NaN;
    const completedMs = w.completed_at ? Date.parse(String(w.completed_at)) : NaN;
    const actualHours = Number(w.actual_hours ?? 0) || 0;
    const vCode = String(w.vendor_code ?? '');
    const sla = slaByVendor.get(vCode) ?? 24;

    let overdueHours = 0;
    const isFinished = status === 'Returned';
    if (isFinished) {
      if (actualHours > sla) {
        overdueHours = Math.round((actualHours - sla) * 10) / 10;
      } else if (Number.isFinite(completedMs) && Number.isFinite(dueMs) && completedMs > dueMs) {
        overdueHours = Math.round(((completedMs - dueMs) / 3600_000) * 10) / 10;
      }
    } else if (Number.isFinite(dueMs) && nowMs > dueMs) {
      overdueHours = Math.round(((nowMs - dueMs) / 3600_000) * 10) / 10;
    } else if (
      status === 'Delayed_Issue' &&
      Number.isFinite(dispatchedMs) &&
      nowMs - dispatchedMs > sla * 3600_000
    ) {
      overdueHours = Math.round(((nowMs - dispatchedMs) / 3600_000 - sla) * 10) / 10;
    }

    const isOverdue = status === 'Delayed_Issue' || overdueHours > 0;

    return {
      workId: String(w.work_id ?? ''),
      batchRef: String(w.batch_ref ?? ''),
      hopSeq: Number(w.hop_seq ?? 1) || 1,
      fromPlace: String(w.from_place ?? ''),
      toPlace: String(w.to_place ?? ''),
      vendorCode: vCode,
      processStep: String(w.process_step ?? ''),
      assignedTo: String(w.assigned_to ?? ''),
      qtySent: Number(w.qty_sent_pcs ?? 0) || 0,
      qtyReturned: Number(w.qty_returned_pcs ?? 0) || 0,
      status,
      lastChannel: String(w.last_channel ?? 'Call'),
      lastNote: String(w.last_update_note ?? ''),
      dispatchedAt: String(w.dispatched_at ?? ''),
      dueAt: dueStr,
      completedAt: String(w.completed_at ?? ''),
      actualHours,
      isOverdue,
      overdueHours,
      raw: w,
    };
  });

  const vendorStats: VendorPerformanceRow[] = vendors.map((v) => {
    const code = String(v.vendor_code ?? '');
    const jobs = allHops.filter((h) => h.vendorCode === code);
    const completed = jobs.filter((h) => h.status === 'Returned' || h.actualHours > 0);
    const active = jobs.filter((h) => h.status !== 'Returned');
    const delayed = jobs.filter((h) => h.isOverdue);

    const hoursSum = completed.reduce((s, h) => s + h.actualHours, 0);
    const delaySum = jobs.reduce((s, h) => s + h.overdueHours, 0);
    const avgActualHours =
      completed.length > 0 ? Math.round((hoursSum / completed.length) * 10) / 10 : 0;
    const onTimeCount = jobs.length - delayed.length;
    const onTimePct =
      jobs.length > 0 ? Math.round((onTimeCount / jobs.length) * 100) : 100;

    return {
      vendorCode: code,
      vendorName: String(v.vendor_name ?? code),
      specialty: String(v.process_specialty ?? ''),
      phone: String(v.phone ?? ''),
      slaHours: Number(v.sla_hours ?? 24) || 24,
      totalWorks: jobs.length,
      activeWorks: active.length,
      completedWorks: completed.length,
      delayedWorks: delayed.length,
      avgActualHours,
      totalDelayHours: Math.round(delaySum * 10) / 10,
      onTimePct,
    };
  });

  const grouped = new Map<string, BatchRouteHop[]>();
  for (const h of allHops) {
    const key = h.batchRef || h.workId;
    const arr = grouped.get(key) ?? [];
    arr.push(h);
    grouped.set(key, arr);
  }
  const hopsByBatch = Array.from(grouped.entries()).map(([batchRef, hops]) => ({
    batchRef,
    hops: [...hops].sort((a, b) => a.hopSeq - b.hopSeq),
  }));

  const overdueHops = allHops.filter((h) => h.isOverdue && h.status !== 'Returned');

  return { vendorStats, hopsByBatch, allHops, overdueHops };
}

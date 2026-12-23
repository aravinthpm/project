import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Factory, Search, Truck, Users } from 'lucide-react';
import { branchManager } from '../db/branchManager';
import { RecordData } from '../omd/evaluator';
import { parseOmd } from '../omd/parser';
import { OmdConfig, OmdModuleRecord } from '../omd/types';
import { DemoUser } from '../types/auth';
import { lotsOf, traceLot } from '../utils/lotTrace';

interface LotTraceProps {
  currentUser: DemoUser;
  modules: OmdModuleRecord[];
}

const day = (v: unknown) => {
  const d = new Date(String(v ?? ''));
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
};

const Column: React.FC<{ title: string; icon: React.ReactNode; children: React.ReactNode; count: number }> = ({
  title,
  icon,
  children,
  count,
}) => (
  <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
    <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-700 flex items-center gap-1.5">
      {icon}
      {title} ({count})
    </div>
    <div className="divide-y divide-slate-100">
      {count === 0 ? <p className="px-4 py-6 text-xs text-slate-400 text-center">None on this chain.</p> : children}
    </div>
  </div>
);

/** The recall screen: search one link of the chain, see the whole chain (see traceLot). */
export const LotTrace: React.FC<LotTraceProps> = ({ currentUser, modules }) => {
  const [q, setQ] = useState('');
  const [data, setData] = useState<Record<string, RecordData[]>>({});

  useEffect(() => {
    let live = true;
    const load = async () => {
      const out: Record<string, RecordData[]> = {};
      for (const mod of modules) {
        const parsed = parseOmd(mod.source);
        if (!parsed.ok) continue;
        const cfg: OmdConfig = parsed.config;
        if (!cfg.access.screen_view.includes(currentUser.role)) continue;
        const store = cfg.database.store;
        if (!['purchase_orders', 'batch_logs', 'outlet_orders', 'vendor_works'].includes(store)) continue;
        out[store] = await branchManager.readBranchSnapshot(cfg, currentUser);
      }
      if (live) setData(out);
    };
    void load();
    return () => {
      live = false;
    };
  }, [modules, currentUser]);

  const chain = useMemo(() => traceLot(q, data), [q, data]);

  const heatOf = (poId: string) =>
    String((data.purchase_orders ?? []).find((p) => String(p.po_id) === poId)?.heat_lot_no ?? poId);

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-2">
        <label className="text-xs font-semibold text-slate-700" htmlFor="lot-trace-q">
          Trace a heat no., PO, batch, invoice or customer
        </label>
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            id="lot-trace-q"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="e.g. JSL-H23117, BTH-2026-0001, INV-2026-0001 or Bharat Auto"
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500"
          />
        </div>
        <p className="text-[11px] text-slate-500">
          Coil lots come from received POs; batches record the lot on each material line; bulk shipments record the batch.
        </p>
      </div>

      {chain && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          <Column title="Coil / material lots" icon={<Truck className="w-3.5 h-3.5 text-indigo-600" />} count={chain.lots.length}>
            {chain.lots.map((p) => (
              <div key={String(p.po_id)} className="px-4 py-2.5 text-xs space-y-0.5">
                <div className="font-mono font-semibold text-slate-900">{String(p.heat_lot_no || '—')}</div>
                <div className="text-slate-600">
                  {String(p.po_id)} · {String(p.material_sku)} · {String(p.supplier_name)}
                </div>
                <div className="text-[11px] text-slate-500">
                  {p.mtc_no ? `MTC ${String(p.mtc_no)} · ` : 'No mill cert on file · '}received {day(p.received_at)}
                  {Number(p.rejected_qty_kg) > 0 ? ` · ${String(p.rejected_qty_kg)} kg rejected` : ''}
                </div>
              </div>
            ))}
          </Column>
          <Column title="Batches made" icon={<Factory className="w-3.5 h-3.5 text-emerald-600" />} count={chain.batches.length}>
            {chain.batches.map((b) => (
              <div key={String(b.batch_id)} className="px-4 py-2.5 text-xs space-y-0.5">
                <div className="font-mono font-semibold text-slate-900 flex items-center gap-1">
                  {String(b.batch_id)} <ArrowRight className="w-3 h-3 text-slate-400" /> {String(b.fg_sku ?? '—')}
                </div>
                <div className="text-slate-600">
                  {String(b.machine_code)} · {String(b.status)}
                  {b.good_output_pcs ? ` · ${Number(b.good_output_pcs).toLocaleString('en-IN')} good` : ''}
                  {b.completed_at ? ` · ${day(b.completed_at)}` : ''}
                </div>
                <div className="text-[11px] text-slate-500">
                  Lots: {lotsOf(b).map(heatOf).join(', ') || 'not recorded'}
                </div>
                {chain.legs
                  .filter((w) => String(w.batch_ref) === String(b.batch_id))
                  .map((w) => (
                    <div key={String(w.work_id)} className="text-[11px] text-amber-700">
                      Outside: {String(w.process_step ?? '').replace(/_/g, ' ')} at {String(w.to_place)} ·{' '}
                      {String(w.status).replace(/_/g, ' ')}
                    </div>
                  ))}
              </div>
            ))}
          </Column>
          <Column title="Shipped to" icon={<Users className="w-3.5 h-3.5 text-sky-600" />} count={chain.orders.length}>
            {chain.orders.map((o) => (
              <div key={String(o.order_id)} className="px-4 py-2.5 text-xs space-y-0.5">
                <div className="font-mono font-semibold text-slate-900">{String(o.order_id)}</div>
                <div className="text-slate-600">{String(o.customer_name)}</div>
                <div className="text-[11px] text-slate-500">
                  {Number(o.qty_pcs ?? 0).toLocaleString('en-IN')} pcs {String(o.fg_sku)} · {String(o.status)}
                  {o.batch_ref ? ` · batch ${String(o.batch_ref)}` : ' · no batch recorded'}
                </div>
              </div>
            ))}
          </Column>
        </div>
      )}
    </div>
  );
};

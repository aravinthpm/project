import React, { useEffect, useState } from 'react';
import { Clock, Cpu, GitBranch, History, Layers } from 'lucide-react';
import { branchManager } from '../db/branchManager';
import { AssetHistoryEvent, OmdModuleRecord, StaticChangeRecord } from '../omd/types';
import { DemoUser } from '../types/auth';
import { LotTrace } from './LotTrace';

interface DiagnosticHistoryViewProps {
  currentUser: DemoUser;
  modules: OmdModuleRecord[];
}

export const DiagnosticHistoryView: React.FC<DiagnosticHistoryViewProps> = ({
  currentUser,
  modules,
}) => {
  const [tab, setTab] = useState<'static' | 'asset' | 'trace'>('static');
  const [staticLogs, setStaticLogs] = useState<StaticChangeRecord[]>([]);
  const [assetLogs, setAssetLogs] = useState<AssetHistoryEvent[]>([]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const [sLogs, aLogs] = await Promise.all([
        branchManager.getStaticHistory(currentUser.companyId, currentUser),
        branchManager.getAssetLogs(currentUser.companyId, currentUser),
      ]);
      if (!cancelled) {
        setStaticLogs(sLogs);
        setAssetLogs(aLogs);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [currentUser]);

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-center">
            <History className="w-5 h-5 text-indigo-600" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Diagnostic Time-Series &amp; Static Change Ledger
            </h2>
            <p className="text-xs text-slate-500">
              Immutable old-record snapshots for price/supplier/spec changes plus exact
              when/where/what asset logs.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200">
          <button
            type="button"
            onClick={() => setTab('static')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
              tab === 'static' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-amber-600" />
            Static Master History ({staticLogs.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('asset')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
              tab === 'asset' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <Cpu className="w-3.5 h-3.5 text-indigo-600" />
            Asset Maintenance &amp; Run Logs ({assetLogs.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('trace')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
              tab === 'trace' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5 text-emerald-600" />
            Lot Trace
          </button>
        </div>
      </div>

      {tab === 'trace' ? (
        <LotTrace currentUser={currentUser} modules={modules} />
      ) : tab === 'static' ? (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs divide-y divide-slate-100 overflow-hidden">
          {staticLogs.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400">
              No static attribute changes recorded yet. Edit a static field (like
              Supplier or Cost / kg) to archive its previous snapshot here.
            </div>
          ) : (
            staticLogs.map((entry) => (
              <div key={entry.id} className="p-5 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold px-2 py-0.5 rounded keep-dark bg-slate-900 text-white">
                      {entry.recordId}
                    </span>
                    <span className="font-semibold text-slate-800">
                      {entry.moduleTitle}
                    </span>
                    {entry.tenantId && (
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                        {entry.tenantId}
                      </span>
                    )}
                  </div>
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-500">
                    <Clock className="w-3 h-3" />
                    {new Date(entry.changedAt).toLocaleString()} · by {entry.changedBy}
                  </span>
                </div>

                <p className="text-slate-600">
                  <strong>Reason:</strong> {entry.reason}
                </p>

                <div className="flex flex-wrap gap-2">
                  {entry.changes.map((c) => (
                    <span
                      key={c.field}
                      className="inline-flex items-center gap-1.5 font-mono text-[11px] px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-slate-800"
                    >
                      <span className="text-slate-500">{c.label}:</span>
                      <span className="text-rose-600 line-through">
                        {String(c.oldValue)}
                      </span>
                      <span>→</span>
                      <span className="text-emerald-700 font-semibold">
                        {String(c.newValue)}
                      </span>
                    </span>
                  ))}
                </div>

                <details className="pt-1">
                  <summary className="text-[11px] font-medium text-indigo-600 cursor-pointer">
                    View Preserved Old Record Snapshot (Backend Archive)
                  </summary>
                  <pre className="mt-2 p-3 rounded-lg bg-slate-50 border border-slate-200 font-mono text-[10px] text-slate-700 overflow-x-auto">
                    {JSON.stringify(entry.oldRecordSnapshot, null, 2)}
                  </pre>
                </details>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs divide-y divide-slate-100 overflow-hidden">
          {assetLogs.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400">
              No asset timeline events recorded yet.
            </div>
          ) : (
            assetLogs.map((ev) => (
              <div
                key={ev.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                      {ev.assetKey}
                    </span>
                    <span className="font-semibold text-slate-900">
                      {ev.eventType}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-600">{ev.location}</span>
                    {ev.durationMinutes !== undefined && (
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                        {ev.durationMinutes} min
                      </span>
                    )}
                  </div>
                  <p className="text-slate-700">{ev.detail}</p>
                </div>
                <div className="text-[11px] font-mono text-slate-500 shrink-0 text-right">
                  <div>{new Date(ev.occurredAt).toLocaleString()}</div>
                  <div className="text-slate-400">by {ev.actor}</div>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};

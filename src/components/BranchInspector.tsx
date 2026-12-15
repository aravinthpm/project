import React, { useEffect, useState } from 'react';
import {
  Activity,
  Database,
  GitBranch,
  RefreshCw,
  Zap,
} from 'lucide-react';
import { branchManager, TelemetryEvent } from '../db/branchManager';

interface BranchInspectorProps {
  activeBranch: string | null;
}

const EVENT_BADGE: Record<TelemetryEvent['type'], string> = {
  MOUNT_BRANCH: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  CORRELATION_QUERY: 'bg-sky-50 text-sky-700 border-sky-200',
  AUTOMATION_RULE: 'bg-amber-50 text-amber-700 border-amber-200',
  AUTOMATION_TRIGGER: 'bg-purple-50 text-purple-700 border-purple-200',
  WRITE_RECORD: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  CONSTRAINT_BLOCK: 'bg-rose-50 text-rose-700 border-rose-200',
  TENANCY_BLOCK: 'bg-red-50 text-red-800 border-red-300',
  WORKFLOW_TRANSITION: 'bg-cyan-50 text-cyan-700 border-cyan-200',
  GOVERNANCE_REQUEST: 'bg-orange-50 text-orange-700 border-orange-200',
  SCHEMA_MIGRATION: 'bg-teal-50 text-teal-700 border-teal-200',
  BULK_IMPORT: 'bg-lime-50 text-lime-700 border-lime-200',
  STATIC_HISTORY: 'bg-violet-50 text-violet-700 border-violet-200',
  ASSET_LOG: 'bg-sky-50 text-sky-700 border-sky-200',
  COMMENT_LOG: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  WORKSPACE_ADMIN: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  RESET_DEMO: 'bg-slate-100 text-slate-700 border-slate-200',
};

export const BranchInspector: React.FC<BranchInspectorProps> = ({
  activeBranch,
}) => {
  const [dbList, setDbList] = useState<{ name: string; version?: number }[]>([]);
  const [telemetry, setTelemetry] = useState<TelemetryEvent[]>(() =>
    branchManager.getTelemetry(),
  );

  const refreshDatabases = async () => {
    const list = await branchManager.listIndexedDatabases();
    setDbList(list);
  };

  useEffect(() => {
    void refreshDatabases();
    const unsub = branchManager.subscribeTelemetry(() => {
      setTelemetry(branchManager.getTelemetry());
      void refreshDatabases();
    });
    return unsub;
  }, [activeBranch]);

  const openBranches = branchManager.getOpenBranches();

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
      {/* Isolated IndexedDB Databases */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-indigo-600" />
            <h3 className="text-sm font-semibold text-slate-900">
              IndexedDB Child Branches
            </h3>
          </div>
          <button
            type="button"
            onClick={() => void refreshDatabases()}
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            title="Refresh browser IndexedDB list"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>

        <p className="text-xs text-slate-500">
          Each <code className="font-mono text-slate-700">@database.branch</code> is stored
          as an independent IndexedDB database. Only the active screen&apos;s branch is
          mounted in state.
        </p>

        <div className="space-y-2">
          {dbList.map((db) => {
            const isBranch = db.name.startsWith('omd_branch_');
            const branchName = isBranch ? db.name.replace('omd_branch_', '') : db.name;
            const isMounted = branchName === activeBranch;
            const isOpen = openBranches.includes(branchName);

            return (
              <div
                key={db.name}
                className={`p-3 rounded-lg border flex items-center justify-between gap-2 ${
                  isMounted
                    ? 'bg-indigo-50/70 border-indigo-200'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <GitBranch
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isMounted ? 'text-indigo-600' : 'text-slate-400'
                      }`}
                    />
                    <span className="font-mono text-xs font-semibold text-slate-800 truncate">
                      {db.name}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 pl-5">
                    {isBranch ? `branch: ${branchName}` : 'module catalog metadata'}
                    {db.version ? ` · v${db.version}` : ''}
                  </div>
                </div>

                <span
                  className={`shrink-0 text-[10px] font-mono uppercase px-2 py-0.5 rounded-full border ${
                    isMounted
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : isOpen
                        ? 'bg-sky-100 text-sky-700 border-sky-200'
                        : 'bg-white text-slate-500 border-slate-200'
                  }`}
                >
                  {isMounted ? 'mounted' : isOpen ? 'on-demand' : 'dormant'}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Live Isolation & Automation Telemetry */}
      <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-indigo-600" />
            <h3 className="text-sm font-semibold text-slate-900">
              Branch Isolation &amp; Automation Telemetry
            </h3>
          </div>
          <span className="text-[11px] font-mono text-slate-400">
            {telemetry.length} events
          </span>
        </div>

        <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto border border-slate-200 rounded-lg">
          {telemetry.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              No branch events recorded yet.
            </div>
          ) : (
            telemetry.map((ev) => (
              <div
                key={ev.id}
                className="px-4 py-2.5 flex items-start justify-between gap-3 text-xs hover:bg-slate-50"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`inline-flex items-center gap-1 font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                        EVENT_BADGE[ev.type]
                      }`}
                    >
                      <Zap className="w-2.5 h-2.5" />
                      {ev.type}
                    </span>
                    <span className="font-mono text-[11px] text-slate-600">
                      {ev.branch}
                      {ev.store ? `.${ev.store}` : ''}
                    </span>
                  </div>
                  <p className="text-slate-700">{ev.detail}</p>
                </div>
                <span className="font-mono text-[11px] text-slate-400 shrink-0">
                  {ev.timestamp}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

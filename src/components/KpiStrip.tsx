import React from 'react';
import { BarChart3, Filter } from 'lucide-react';
import { evaluateKpi, RecordData } from '../omd/evaluator';
import { KpiView } from '../omd/types';

interface KpiStripProps {
  views: KpiView[];
  records: RecordData[];
}

export const KpiStrip: React.FC<KpiStripProps> = ({ views, records }) => {
  if (views.length === 0) return null;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {views.map((kpi) => {
        const result = evaluateKpi(kpi, records);
        return (
          <div
            key={kpi.title}
            className="bg-white rounded-xl border border-slate-200 px-5 py-4 shadow-xs flex flex-col justify-between"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 uppercase tracking-wide">
                {kpi.title}
              </span>
              <BarChart3 className="w-4 h-4 text-indigo-500 shrink-0" />
            </div>

            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
                {result.formatted}
              </span>
              {kpi.unit && (
                <span className="text-sm font-medium text-slate-500">{kpi.unit}</span>
              )}
            </div>

            <div className="mt-2.5 flex items-center gap-2 text-[11px] font-mono text-slate-400">
              <span>{kpi.aggregate}</span>
              {kpi.filter && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                  <Filter className="w-2.5 h-2.5" />
                  {kpi.filter}
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};

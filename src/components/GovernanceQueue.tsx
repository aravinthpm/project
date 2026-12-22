import React from 'react';
import { Check, Clock, ShieldCheck, X } from 'lucide-react';
import { GovernanceRequest } from '../omd/types';
import { DemoUser } from '../types/auth';

interface GovernanceQueueProps {
  currentUser: DemoUser;
  requests: GovernanceRequest[];
  onResolve: (id: string, decision: 'approved' | 'rejected') => Promise<void>;
}

export const GovernanceQueue: React.FC<GovernanceQueueProps> = ({
  currentUser,
  requests,
  onResolve,
}) => {
  const canApprove = ['admin', 'owner'].includes(currentUser.role);

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center">
            <ShieldCheck className="w-5 h-5 text-amber-600" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              @governance Change Management Queue
            </h2>
            <p className="text-xs text-slate-500">
              Tracked field edits on locked/approved records require reason &amp; dual-control sign-off.
            </p>
          </div>
        </div>
        <span className="text-xs font-mono text-slate-500">
          {requests.filter((r) => r.status === 'pending').length} pending
        </span>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-xs divide-y divide-slate-100 overflow-hidden">
        {requests.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-400">
            No governance change requests submitted yet.
          </div>
        ) : (
          requests.map((req) => (
            <div
              key={req.id}
              className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded keep-dark bg-slate-900 text-white">
                    {req.id}
                  </span>
                  <span className="font-mono font-semibold text-slate-800">
                    {req.recordId}
                  </span>
                  <span className="text-slate-500">in {req.moduleTitle}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase border ${
                      req.status === 'pending'
                        ? 'bg-amber-50 text-amber-700 border-amber-200'
                        : req.status === 'approved'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-rose-50 text-rose-700 border-rose-200'
                    }`}
                  >
                    {req.status}
                  </span>
                </div>

                <p className="text-slate-700">
                  <strong>Reason:</strong> {req.reason}
                </p>

                <div className="flex flex-wrap gap-2">
                  {req.diffs.map((d) => (
                    <span
                      key={d.field}
                      className="inline-flex items-center gap-1.5 font-mono text-[11px] px-2.5 py-1 rounded-md bg-slate-50 border border-slate-200"
                    >
                      <span className="text-slate-500">{d.label}:</span>
                      <span className="text-rose-600 line-through">
                        {String(d.old_value)}
                      </span>
                      <span>→</span>
                      <span className="text-emerald-700 font-semibold">
                        {String(d.new_value)}
                      </span>
                    </span>
                  ))}
                </div>

                <div className="text-[11px] text-slate-400 flex items-center gap-2">
                  <Clock className="w-3 h-3" />
                  <span>
                    Requested by {req.requestedBy} ({req.requestedByRole})
                  </span>
                  {req.reviewedBy && (
                    <span>
                      · Reviewed by {req.reviewedBy}
                    </span>
                  )}
                </div>
              </div>

              {req.status === 'pending' && canApprove && (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void onResolve(req.id, 'approved')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Approve &amp; Apply
                  </button>
                  <button
                    type="button"
                    onClick={() => void onResolve(req.id, 'rejected')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-white hover:bg-rose-50 text-rose-700 border border-rose-200"
                  >
                    <X className="w-3.5 h-3.5" />
                    Reject
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};

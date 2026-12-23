import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Clock,
  Copy,
  Download,
  Lock,
  Pencil,
  Search,
  ShieldAlert,
  Table2,
  Trash2,
} from 'lucide-react';
import {
  evaluateAlertIf,
  evaluateFilter,
  evaluateSlaStatus,
  maskValueIfRestricted,
  RecordData,
} from '../omd/evaluator';
import { FieldSchema, OmdConfig, WorkflowTransition } from '../omd/types';
import { DemoUser } from '../types/auth';
import { tallyVoucherType } from '../utils/tallyExport';

interface DataTableProps {
  config: OmdConfig;
  currentUser: DemoUser;
  records: RecordData[];
  initialSearch?: string;
  onEditRecord: (record: RecordData) => void;
  onCloneRecord?: (record: RecordData) => void;
  onDeleteRecord: (pkValue: string) => void;
  onWorkflowTransition: (record: RecordData, transition: WorkflowTransition) => void;
  onMarkPaid?: (record: RecordData) => void;
  onExport: (format: 'csv' | 'json' | 'tally_xml') => void;
}

function getStatusBadgeClass(val: string): string {
  const normalized = val.toLowerCase();
  if (
    normalized === 'completed' ||
    normalized === 'operational' ||
    normalized === 'in_stock' ||
    normalized === 'invoiced' ||
    normalized === 'paid' ||
    normalized === 'received' ||
    normalized === 'delivered' ||
    normalized === 'approved'
  ) {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  }
  if (
    normalized === 'running' ||
    normalized === 'dispatched' ||
    normalized === 'in_transit' ||
    normalized === 'ordered'
  ) {
    return 'bg-sky-50 text-sky-700 border-sky-200';
  }
  if (
    normalized === 'qc_hold' ||
    normalized === 'offline' ||
    normalized === 'out_of_stock' ||
    normalized === 'delayed' ||
    normalized === 'overdue' ||
    normalized === 'unpaid'
  ) {
    return 'bg-rose-50 text-rose-700 border-rose-200';
  }
  if (
    normalized === 'maintenance' ||
    normalized === 'low_stock' ||
    normalized === 'busy' ||
    normalized === 'draft' ||
    normalized === 'partial'
  ) {
    return 'bg-amber-50 text-amber-700 border-amber-200';
  }
  return 'bg-slate-100 text-slate-700 border-slate-200';
}

function formatDurationShort(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export const DataTable: React.FC<DataTableProps> = ({
  config,
  currentUser,
  records,
  initialSearch = '',
  onEditRecord,
  onCloneRecord,
  onDeleteRecord,
  onWorkflowTransition,
  onMarkPaid,
  onExport,
}) => {
  const [search, setSearch] = useState(initialSearch);
  // Header click: ascending, then descending, then back to the module's default order.
  const [sortBy, setSortBy] = useState<{ field: string; desc: boolean } | null>(null);
  const cycleSort = (field: string) =>
    setSortBy((cur) =>
      cur?.field !== field ? { field, desc: false } : cur.desc ? null : { field, desc: true },
    );

  useEffect(() => {
    setSearch(initialSearch);
  }, [initialSearch]);

  const currentRole = currentUser.role;
  const canCreate = config.access.can_create.includes(currentRole);
  const canEdit = config.access.can_edit.includes(currentRole);
  const canDelete = config.access.can_delete.includes(currentRole);
  const hasWorkflow = Boolean(config.workflow);
  const hasGovernance = Boolean(config.governance);
  const hasPaymentLines = config.sub_schemas.some((t) => t.name === 'payments');
  // Fields a closed record still takes (e.g. a mill cert that arrives after receipt).
  const lockedEditable = (config.workflow?.editable_when_locked ?? []).filter((n) =>
    config.schema.some((f) => f.name === n && f.show_in_form),
  );
  const showActions = canCreate || canEdit || canDelete || hasWorkflow || hasGovernance;

  const visibleColumns: FieldSchema[] = useMemo(
    () =>
      config.schema.filter((f) => {
        if (!f.show_in_table) return false;
        if (f.visible_to && !f.visible_to.includes(currentRole)) return false;
        if (f.visible_when && records.length > 0) {
          const anyVisible = records.some((r) =>
            evaluateFilter(f.visible_when, r, r, currentUser),
          );
          if (!anyVisible) return false;
        }
        return true;
      }),
    [config.schema, currentRole, records, currentUser],
  );

  const sortedAndFilteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = [...records];

    const [defField, defDir] = (config.views_meta?.default_sort ?? '').trim().split(/\s+/);
    const sort = sortBy ?? (defField ? { field: defField, desc: defDir?.toLowerCase() === 'desc' } : null);
    if (sort) {
      list.sort((a, b) => {
        const av = a[sort.field];
        const bv = b[sort.field];
        const cmp =
          typeof av === 'number' && typeof bv === 'number'
            ? av - bv
            : String(av ?? '').localeCompare(String(bv ?? ''), undefined, { numeric: true });
        return sort.desc ? -cmp : cmp;
      });
    } else {
      list.reverse();
    }

    if (!q) return list;
    return list.filter((rec) =>
      visibleColumns.some((col) =>
        String(rec[col.name] ?? '')
          .toLowerCase()
          .includes(q),
      ),
    );
  }, [records, search, visibleColumns, config.views_meta?.default_sort, sortBy]);

  const pkField = config.database.primary_key;
  const exportsList = (config.views_meta?.exports ?? ['csv', 'json']).filter(
    (fmt) => fmt !== 'tally_xml' || tallyVoucherType(config),
  );
  const canExport =
    !config.views_meta?.export_roles ||
    config.views_meta.export_roles.includes(currentRole);

  const renderCell = (col: FieldSchema, rec: RecordData) => {
    const raw = rec[col.name];
    const maskInfo = maskValueIfRestricted(col, raw, currentRole);
    if (maskInfo.masked) {
      return (
        <span className="font-mono text-xs text-slate-400 bg-slate-100 px-2 py-0.5 rounded">
          {maskInfo.display}
        </span>
      );
    }

    const isAlert = evaluateAlertIf(col.alert_if, raw, rec);

    if (raw === undefined || raw === null || raw === '') {
      return <span className="text-slate-300">—</span>;
    }

    if (col.name === pkField || col.db_type === 'foreign_key') {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md font-mono text-xs font-medium bg-slate-100 text-slate-800 border border-slate-200">
          {String(raw)}
        </span>
      );
    }

    if (col.db_type === 'enum') {
      return (
        <span
          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${getStatusBadgeClass(
            String(raw),
          )}`}
        >
          {String(raw)}
        </span>
      );
    }

    if (col.db_type === 'currency' || col.db_type === 'computed_currency') {
      return (
        <span className="font-mono text-xs text-slate-800 tabular-nums">
          ₹
          {Number(raw).toLocaleString('en-IN', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}
        </span>
      );
    }

    if (
      col.db_type === 'float' ||
      col.db_type === 'computed_float' ||
      col.db_type === 'integer' ||
      col.db_type === 'computed_int'
    ) {
      const num = Number(raw);
      const formatted =
        col.db_type === 'integer' || col.db_type === 'computed_int'
          ? num.toLocaleString()
          : num.toFixed(col.precision ?? 2);

      return (
        <span
          className={`inline-flex items-center gap-1 font-mono text-xs tabular-nums ${
            isAlert
              ? 'px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200 font-semibold'
              : 'text-slate-800'
          }`}
        >
          {isAlert && <AlertTriangle className="w-3 h-3 text-rose-600" />}
          {formatted}
        </span>
      );
    }

    if (col.db_type === 'boolean') {
      return (
        <span className="text-xs font-medium text-slate-700">
          {raw ? 'Yes' : 'No'}
        </span>
      );
    }

    if (col.db_type === 'datetime') {
      const d = new Date(String(raw));
      const formatted = Number.isNaN(d.getTime())
        ? String(raw)
        : d.toLocaleString('en-IN', {
            day: '2-digit',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
          });
      return (
        <span
          className="font-mono text-xs text-slate-600"
          title={String(raw)}
        >
          {formatted}
        </span>
      );
    }

    return <span className="text-sm text-slate-700">{String(raw)}</span>;
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
      <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <Table2 className="w-4 h-4 text-slate-500" />
          <h3 className="text-sm font-semibold text-slate-800">
            Records ({sortedAndFilteredRecords.length})
          </h3>
          <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-600">
            {config.database.branch}.{config.database.store}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-56">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter table..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-500"
            />
          </div>

          {canExport &&
            exportsList.map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => onExport(fmt as 'csv' | 'json' | 'tally_xml')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 transition-colors"
                title={`Export as ${fmt.toUpperCase()}`}
              >
                <Download className="w-3 h-3" />
                {fmt === 'tally_xml' ? 'Tally XML' : fmt.toUpperCase()}
              </button>
            ))}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50/90 border-b border-slate-200">
              {visibleColumns.map((col) => {
                const isPk = col.name === pkField;
                const isSk = Boolean(config.database.secondary_keys?.includes(col.name));
                const sorted = sortBy?.field === col.name ? sortBy : null;
                return (
                  <th
                    key={col.name}
                    aria-sort={sorted ? (sorted.desc ? 'descending' : 'ascending') : undefined}
                    className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap"
                  >
                    <button
                      type="button"
                      onClick={() => cycleSort(col.name)}
                      title={`Sort by ${col.label}`}
                      className="inline-flex items-center gap-1 uppercase tracking-wider hover:text-slate-800"
                    >
                      {col.label}
                      {sorted &&
                        (sorted.desc ? <ArrowDown className="w-3 h-3" /> : <ArrowUp className="w-3 h-3" />)}
                      {isPk && (
                        <span className="text-[9px] font-mono px-1 rounded bg-indigo-100 text-indigo-700">
                          PK
                        </span>
                      )}
                      {isSk && (
                        <span className="text-[9px] font-mono px-1 rounded bg-amber-100 text-amber-800">
                          SK
                        </span>
                      )}
                    </button>
                  </th>
                );
              })}
              {config.sla_timers.length > 0 && (
                <th className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap">
                  SLA Timer
                </th>
              )}
              {showActions && (
                <th className="sticky right-0 bg-slate-50 shadow-[-6px_0_6px_-6px_rgb(0_0_0/0.15)] px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 text-right whitespace-nowrap">
                  Actions
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sortedAndFilteredRecords.length === 0 ? (
              <tr>
                <td
                  colSpan={
                    visibleColumns.length +
                    (config.sla_timers.length > 0 ? 1 : 0) +
                    (showActions ? 1 : 0)
                  }
                  className="px-4 py-10 text-center text-sm text-slate-400"
                >
                  No records visible for current role/outlet filter.
                </td>
              </tr>
            ) : (
              sortedAndFilteredRecords.map((rec) => {
                const pkVal = String(rec[pkField] ?? '');
                const currentState = config.workflow
                  ? String(rec[config.workflow.state_field] ?? '')
                  : '';
                const isLocked = Boolean(
                  config.workflow?.lock_editing_in.includes(currentState),
                );
                const availableTransitions = (config.workflow?.transitions ?? []).filter(
                  (tr) =>
                    tr.from.includes(currentState) &&
                    tr.allowed_roles.includes(currentRole),
                );
                const slaResults = evaluateSlaStatus(config.sla_timers, rec);
                const activeSla = slaResults.find((s) => s.active);

                return (
                  <tr key={pkVal} className="group hover:bg-slate-50 transition-colors">
                    {visibleColumns.map((col) => (
                      <td key={col.name} className="px-4 py-3 whitespace-nowrap">
                        {renderCell(col, rec)}
                      </td>
                    ))}

                    {config.sla_timers.length > 0 && (
                      <td className="px-4 py-3 whitespace-nowrap">
                        {activeSla ? (
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono border ${
                              activeSla.breached
                                ? 'bg-rose-50 text-rose-700 border-rose-200 font-semibold'
                                : 'bg-amber-50 text-amber-700 border-amber-200'
                            }`}
                          >
                            <Clock className="w-3 h-3" />
                            {activeSla.breached
                              ? `BREACHED → ${activeSla.timer.escalate_to}`
                              : `${formatDurationShort(activeSla.remainingMs)} left`}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-300">—</span>
                        )}
                      </td>
                    )}

                    {showActions && (
                      <td className="sticky right-0 bg-white group-hover:bg-slate-50 shadow-[-6px_0_6px_-6px_rgb(0_0_0/0.15)] px-4 py-3 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-1.5 justify-end">
                          {availableTransitions.map((tr) => (
                            <button
                              key={tr.name}
                              type="button"
                              onClick={() => onWorkflowTransition(rec, tr)}
                              className="px-2 py-1 rounded-md text-[11px] font-medium bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 transition-colors"
                            >
                              {tr.label}
                            </button>
                          ))}

                          {Boolean(
                            onMarkPaid &&
                              canEdit &&
                              (hasPaymentLines
                                ? Number(rec.balance_due_inr) > 0
                                : rec.payment_status && String(rec.payment_status) !== 'Paid'),
                          ) && (
                              <button
                                type="button"
                                onClick={() => onMarkPaid?.(rec)}
                                className="px-2 py-1 rounded-md text-[11px] font-medium bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 transition-colors"
                                title={hasPaymentLines ? 'Record money received or paid (part or full)' : 'Mark payment settled & stamp paid_at'}
                              >
                                {hasPaymentLines ? 'Record Payment' : 'Mark Paid'}
                              </button>
                            )}

                          {isLocked ? (
                            hasGovernance ? (
                              <button
                                type="button"
                                onClick={() => onEditRecord(rec)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 transition-colors"
                                title="Locked record — propose @governance Change Request"
                              >
                                <ShieldAlert className="w-3 h-3" />
                                Propose CR
                              </button>
                            ) : canEdit && lockedEditable.length > 0 ? (
                              <button
                                type="button"
                                onClick={() => onEditRecord(rec)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-slate-600 bg-slate-100 hover:bg-slate-200"
                                title={`${currentState}: only ${lockedEditable.join(', ')} can still change`}
                              >
                                <Lock className="w-3 h-3" />
                                Edit notes
                              </button>
                            ) : (
                              <span
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-slate-400 bg-slate-100"
                                title={`Locked in ${currentState}`}
                              >
                                <Lock className="w-3 h-3" />
                                Locked
                              </span>
                            )
                          ) : (
                            canEdit && (
                              <button
                                type="button"
                                onClick={() => onEditRecord(rec)}
                                className="p-1.5 rounded-md text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 transition-colors"
                                title="Edit record"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )
                          )}

                          {canCreate && onCloneRecord && (
                            <button
                              type="button"
                              onClick={() => onCloneRecord(rec)}
                              className="p-1.5 rounded-md text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 transition-colors"
                              title="Clone row into new entry"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {canDelete && (
                            <button
                              type="button"
                              onClick={() =>
                                window.confirm(
                                  `Delete ${pkVal}? Stock and machine changes it made are reversed.`,
                                ) && onDeleteRecord(pkVal)
                              }
                              className="p-1.5 rounded-md text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                              title="Delete record"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

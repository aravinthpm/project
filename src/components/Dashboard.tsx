import React, { useEffect, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  BellRing,
  Check,
  Clock,
  Cpu,
  Database,
  Eye,
  EyeOff,
  Factory,
  FileSpreadsheet,
  GitFork,
  History,
  PackageCheck,
  Pencil,
  Plus,
  Radar,
  ShieldAlert,
  ShoppingBag,
  Trash2,
  Truck,
  Wallet,
  X,
} from 'lucide-react';
import { branchManager, summarizeSlaBreaches } from '../db/branchManager';
import { evaluateKpi, RecordData } from '../omd/evaluator';
import { parseOmd } from '../omd/parser';
import {
  CompanyBranding,
  CustomDashboardWidget,
  DashboardLayoutConfig,
  GovernanceRequest,
  OmdModuleRecord,
  OperationalComment,
} from '../omd/types';
import { COMPANIES, DemoUser } from '../types/auth';
import { computeVendorWorkAnalytics } from '../utils/vendorAnalytics';
import { CommentCenter } from './CommentCenter';
import { NavSection } from './Sidebar';

interface DashboardProps {
  currentUser: DemoUser;
  modules: OmdModuleRecord[];
  governanceRequests: GovernanceRequest[];
  branding?: CompanyBranding | null;
  onNavigate: (section: NavSection, moduleId?: string) => void;
  onResolveGovernance: (id: string, decision: 'approved' | 'rejected') => Promise<void>;
}

interface ModuleSummary {
  module: OmdModuleRecord;
  code: string;
  branch: string;
  recordCount: number;
  slaBreaches: number;
  primaryKpi?: { label: string; value: string; unit?: string };
  records: RecordData[];
}

export const Dashboard: React.FC<DashboardProps> = ({
  currentUser,
  modules,
  governanceRequests,
  branding,
  onNavigate,
  onResolveGovernance,
}) => {
  const [summaries, setSummaries] = useState<ModuleSummary[]>([]);
  const [comments, setComments] = useState<OperationalComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [editMode, setEditMode] = useState(false);
  const [layout, setLayout] = useState<DashboardLayoutConfig>({
    companyId: currentUser.companyId,
    hiddenBuiltInCards: [],
    cardOrder: [
      'kpi_fleet',
      'kpi_inventory',
      'kpi_sales',
      'kpi_sla',
      'alert_po_delay',
      'alert_prod_delay',
      'alert_maint',
      'alert_unpaid',
    ],
    customWidgets: [],
    pinnedModuleIds: [],
  });

  const [widgetKind, setWidgetKind] = useState<'kpi' | 'alert'>('kpi');
  const [widgetTitle, setWidgetTitle] = useState('');
  const [widgetModId, setWidgetModId] = useState('');
  const [widgetFn, setWidgetFn] = useState<'SUM' | 'AVG' | 'COUNT'>('SUM');
  const [widgetField, setWidgetField] = useState('');
  const [widgetFilter, setWidgetFilter] = useState('');
  const [widgetUnit, setWidgetUnit] = useState('');
  const [widgetThreshold, setWidgetThreshold] = useState('0');

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        const savedLayout = await branchManager.getDashboardLayout(currentUser.companyId);
        // Ensure alert cards exist in cardOrder
        const defaultOrder = [
          'kpi_fleet',
          'kpi_inventory',
          'kpi_sales',
          'kpi_sla',
          'alert_vendor_delay',
          'alert_po_delay',
          'alert_prod_delay',
          'alert_maint',
          'alert_unpaid',
        ];
        const mergedOrder = Array.from(
          new Set([...savedLayout.cardOrder, ...defaultOrder]),
        );
        if (!cancelled) setLayout({ ...savedLayout, cardOrder: mergedOrder });

        const loadedComments = await branchManager.getComments(currentUser.companyId, currentUser);
        if (!cancelled) setComments(loadedComments);

        const list: ModuleSummary[] = [];
        for (const mod of modules) {
          const parsed = parseOmd(mod.source);
          if (!parsed.ok) continue;
          const cfg = parsed.config;
          if (!cfg.access.screen_view.includes(currentUser.role)) continue;

          let rows: RecordData[] = [];
          try {
            rows = await branchManager.readBranchSnapshot(cfg, currentUser);
          } catch {
            rows = [];
          }
          const firstKpi = cfg.views[0];
          const kpiVal = firstKpi ? evaluateKpi(firstKpi, rows) : undefined;
          list.push({
            module: mod,
            code: cfg.meta?.code ?? mod.title.slice(0, 2).toUpperCase(),
            branch: cfg.database.branch,
            recordCount: rows.length,
            slaBreaches: summarizeSlaBreaches(cfg, rows),
            primaryKpi:
              firstKpi && kpiVal
                ? { label: firstKpi.title, value: kpiVal.formatted, unit: firstKpi.unit }
                : undefined,
            records: rows,
          });
        }
        if (!cancelled) {
          setSummaries(list);
          if (list.length > 0 && !list.some((s) => s.module.id === widgetModId)) {
            setWidgetModId(list[0].module.id);
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [modules, currentUser]);

  const persistLayout = async (next: DashboardLayoutConfig) => {
    setLayout(next);
    await branchManager.saveDashboardLayout(next);
  };

  const toggleBuiltInCard = (cardId: string) => {
    const hidden = layout.hiddenBuiltInCards.includes(cardId)
      ? layout.hiddenBuiltInCards.filter((id) => id !== cardId)
      : [...layout.hiddenBuiltInCards, cardId];
    void persistLayout({ ...layout, hiddenBuiltInCards: hidden });
  };

  const moveCard = (cardId: string, dir: -1 | 1) => {
    const order = [...layout.cardOrder];
    const idx = order.indexOf(cardId);
    if (idx === -1) return;
    const swapIdx = idx + dir;
    if (swapIdx < 0 || swapIdx >= order.length) return;
    [order[idx], order[swapIdx]] = [order[swapIdx], order[idx]];
    void persistLayout({ ...layout, cardOrder: order });
  };

  const handleAddCustomWidget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!widgetTitle.trim() || !widgetModId || !widgetField) return;
    const newWidget: CustomDashboardWidget = {
      id: `cw-${Date.now().toString(36)}`,
      title: widgetTitle.trim(),
      moduleId: widgetModId,
      aggregate: `${widgetFn}(${widgetField})`,
      unit: widgetUnit.trim() || undefined,
      filter: widgetFilter.trim() || undefined,
      kind: widgetKind,
      alertThreshold: widgetKind === 'alert' ? Number(widgetThreshold) || 0 : undefined,
    };
    await persistLayout({
      ...layout,
      customWidgets: [...layout.customWidgets, newWidget],
    });
    setWidgetTitle('');
    setWidgetFilter('');
    setWidgetUnit('');
  };

  const handleDeleteCustomWidget = async (widgetId: string) => {
    await persistLayout({
      ...layout,
      customWidgets: layout.customWidgets.filter((w) => w.id !== widgetId),
    });
  };

  const company = COMPANIES.find((c) => c.id === currentUser.companyId);
  const pendingReqs = governanceRequests.filter((r) => r.status === 'pending');
  const totalSlaBreaches = summaries.reduce((acc, s) => acc + s.slaBreaches, 0);

  const findSummary = (suffix: string) =>
    summaries.find((s) => s.module.id === suffix || s.module.id.endsWith(suffix));

  const machinesSummary = findSummary('machines');
  const rawSummary = findSummary('raw_materials');
  const poSummary = findSummary('purchase_orders');
  const batchSummary = findSummary('batch_log');
  const salesSummary =
    findSummary('outlet_sales') ?? findSummary('sales_orders');
  const expSummary =
    findSummary('expenses_ledger') ?? findSummary('expenses');
  const vendorsSummary = findSummary('vendors');
  const vendorWorksSummary = findSummary('vendor_works');

  const vendorAnalytics = computeVendorWorkAnalytics(
    vendorsSummary?.records ?? [],
    vendorWorksSummary?.records ?? [],
  );

  const operationalMachines = (machinesSummary?.records ?? []).filter(
    (r) => r.status === 'Operational',
  ).length;
  const busyMachines = (machinesSummary?.records ?? []).filter(
    (r) => r.status === 'Busy',
  ).length;
  const downMachines = (machinesSummary?.records ?? []).filter(
    (r) => r.status === 'Maintenance' || r.status === 'Offline',
  );

  const lowStockItems = (rawSummary?.records ?? []).filter(
    (r) => r.stock_status === 'Low_Stock' || r.stock_status === 'Out_of_Stock',
  );
  const delayedPos = (poSummary?.records ?? []).filter(
    (r) =>
      r.po_status === 'Delayed' ||
      (r.po_status !== 'Received' &&
        r.expected_delivery_at &&
        Date.parse(String(r.expected_delivery_at)) < Date.now()),
  );
  const qcHoldBatches = (batchSummary?.records ?? []).filter(
    (r) => r.status === 'QC_Hold',
  );

  const totalSales = (salesSummary?.records ?? []).reduce(
    (sum, r) => sum + (Number(r.order_total_inr) || 0),
    0,
  );
  const unpaidPosVal = (poSummary?.records ?? [])
    .filter((p) => p.payment_status !== 'Paid')
    .reduce((s, p) => s + (Number(p.po_total_inr) || 0), 0);
  const unpaidExpVal = (expSummary?.records ?? [])
    .filter((e) => e.payment_status !== 'Paid')
    .reduce((s, e) => s + (Number(e.amount_inr) || 0), 0);
  const totalUnpaidDues = unpaidPosVal + unpaidExpVal;

  const builtInCards: Record<
    string,
    {
      label: string;
      value: string;
      sub: string;
      icon: React.ReactNode;
      visible: boolean;
      isAlert?: boolean;
      severity?: 'danger' | 'warn' | 'ok';
      targetModuleId?: string;
    }
  > = {
    kpi_fleet: {
      label: 'Asset Availability',
      value: `${operationalMachines} ready / ${busyMachines} busy`,
      sub: 'Tap Control Tower to start or complete runs',
      icon: <Cpu className="w-4 h-4 text-indigo-500" />,
      visible: Boolean(machinesSummary),
      targetModuleId: machinesSummary?.module.id,
    },
    kpi_inventory: {
      label: 'Raw Material Health',
      value: `${lowStockItems.length} low-stock SKUs`,
      sub: `${rawSummary?.recordCount ?? 0} tracked raw materials`,
      icon: <PackageCheck className="w-4 h-4 text-amber-500" />,
      visible: Boolean(rawSummary),
      targetModuleId: rawSummary?.module.id,
    },
    kpi_sales: {
      label: 'Outlet & Bulk Sales',
      value: `₹${totalSales.toLocaleString('en-IN')}`,
      sub:
        currentUser.outletId !== 'HQ' && currentUser.role !== 'owner'
          ? `Strict wall: ${currentUser.outletId}`
          : 'Cross-outlet / cluster rollup',
      icon: <ShoppingBag className="w-4 h-4 text-emerald-500" />,
      visible: Boolean(salesSummary),
      targetModuleId: salesSummary?.module.id,
    },
    kpi_sla: {
      label: 'SLA & Governance',
      value: `${totalSlaBreaches} SLA · ${pendingReqs.length} CRs`,
      sub: 'Escalations & change approvals',
      icon: <Clock className="w-4 h-4 text-rose-500" />,
      visible: true,
    },
    alert_vendor_delay: {
      label: 'ALERT: 3rd-Party Vendor Delays',
      value:
        vendorAnalytics.overdueHops.length > 0
          ? `${vendorAnalytics.overdueHops.length} Overdue Outside Job(s)`
          : `${vendorAnalytics.allHops.filter((h) => h.status !== 'Returned').length} Active Vendor Hops`,
      sub:
        vendorAnalytics.overdueHops.length > 0
          ? `${vendorAnalytics.overdueHops[0].toPlace} (+${vendorAnalytics.overdueHops[0].overdueHours}h late)`
          : 'All outsourced coating/testing on track',
      icon: <GitFork className="w-4 h-4 text-rose-600" />,
      visible: Boolean(vendorWorksSummary),
      isAlert: true,
      severity: vendorAnalytics.overdueHops.length > 0 ? 'danger' : 'ok',
      targetModuleId: vendorWorksSummary?.module.id,
    },
    alert_po_delay: {
      label: 'ALERT: Raw Material Delay',
      value:
        delayedPos.length > 0
          ? `${delayedPos.length} Delayed PO(s)`
          : 'All POs On Schedule',
      sub:
        delayedPos.length > 0
          ? `${String(delayedPos[0].po_id)} (${String(delayedPos[0].material_sku)})`
          : 'No overdue inbound deliveries',
      icon: <Truck className="w-4 h-4 text-rose-600" />,
      visible: Boolean(poSummary),
      isAlert: true,
      severity: delayedPos.length > 0 ? 'danger' : 'ok',
      targetModuleId: poSummary?.module.id,
    },
    alert_prod_delay: {
      label: 'ALERT: Production / QC Delay',
      value:
        qcHoldBatches.length > 0 || totalSlaBreaches > 0
          ? `${qcHoldBatches.length} QC Hold · ${totalSlaBreaches} SLA`
          : 'Production Flowing',
      sub:
        qcHoldBatches.length > 0
          ? `Check ${String(qcHoldBatches[0].batch_id)} on ${String(
              qcHoldBatches[0].machine_code,
            )}`
          : 'Zero production bottlenecks',
      icon: <AlertOctagon className="w-4 h-4 text-rose-600" />,
      visible: Boolean(batchSummary),
      isAlert: true,
      severity: qcHoldBatches.length > 0 ? 'danger' : 'ok',
      targetModuleId: batchSummary?.module.id,
    },
    alert_maint: {
      label: 'ALERT: Assets in Maintenance',
      value:
        downMachines.length > 0
          ? `${downMachines.length} Machine(s) Down`
          : '100% Fleet Healthy',
      sub:
        downMachines.length > 0
          ? `${String(downMachines[0].machine_code)} down (${String(
              downMachines[0].line_zone,
            )})`
          : 'No active breakdowns',
      icon: <AlertTriangle className="w-4 h-4 text-amber-600" />,
      visible: Boolean(machinesSummary),
      isAlert: true,
      severity: downMachines.length > 0 ? 'warn' : 'ok',
      targetModuleId: machinesSummary?.module.id,
    },
    alert_unpaid: {
      label: 'ALERT: Unpaid POs & Bills',
      value: `₹${totalUnpaidDues.toLocaleString('en-IN')}`,
      sub:
        totalUnpaidDues > 0
          ? 'Pending vendor POs or electricity/rent bills'
          : 'All bills & POs settled',
      icon: <Wallet className="w-4 h-4 text-amber-600" />,
      visible: Boolean(poSummary || expSummary),
      isAlert: true,
      severity: totalUnpaidDues > 0 ? 'warn' : 'ok',
      targetModuleId: expSummary?.module.id ?? poSummary?.module.id,
    },
  };

  const selectedWidgetMod = modules.find((m) => m.id === widgetModId);
  const selectedWidgetParsed = selectedWidgetMod ? parseOmd(selectedWidgetMod.source) : null;
  const widgetFieldOptions =
    selectedWidgetParsed && selectedWidgetParsed.ok
      ? selectedWidgetParsed.config.schema
      : [];

  const canApprove = ['admin', 'owner'].includes(currentUser.role);
  const kpiIds = layout.cardOrder.filter((id) => !builtInCards[id]?.isAlert);
  const alertIds = layout.cardOrder.filter((id) => builtInCards[id]?.isAlert);

  const renderCard = (cardId: string) => {
    const card = builtInCards[cardId];
    if (!card || !card.visible) return null;
    const isHidden = layout.hiddenBuiltInCards.includes(cardId);
    if (isHidden && !editMode) return null;

    const borderStyle = isHidden
      ? 'border-dashed border-slate-300 opacity-50 bg-white'
      : card.isAlert
        ? card.severity === 'danger'
          ? 'border-rose-300 bg-rose-50/70'
          : card.severity === 'warn'
            ? 'border-amber-300 bg-amber-50/70'
            : 'border-emerald-200 bg-emerald-50/40'
        : 'border-slate-200 bg-white';

    return (
      <div
        key={cardId}
        onClick={() => {
          if (!editMode && card.targetModuleId) {
            onNavigate('module', card.targetModuleId);
          }
        }}
        className={`rounded-xl border p-4 shadow-xs transition-all ${borderStyle} ${
          !editMode && card.targetModuleId ? 'cursor-pointer hover:shadow-sm' : ''
        }`}
      >
        <div className="flex items-center justify-between text-xs text-slate-600 font-medium">
          <span className="truncate">{card.label}</span>
          {editMode ? (
            <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => moveCard(cardId, -1)}
                className="p-0.5 rounded hover:bg-slate-200"
                title="Move left"
              >
                <ArrowLeft className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => moveCard(cardId, 1)}
                className="p-0.5 rounded hover:bg-slate-200"
                title="Move right"
              >
                <ArrowRight className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => toggleBuiltInCard(cardId)}
                className="p-0.5 rounded hover:bg-slate-200"
                title={isHidden ? 'Show card' : 'Hide card'}
              >
                {isHidden ? (
                  <Eye className="w-3 h-3 text-emerald-600" />
                ) : (
                  <EyeOff className="w-3 h-3 text-slate-500" />
                )}
              </button>
            </div>
          ) : (
            card.icon
          )}
        </div>
        <div className="mt-2 text-lg font-bold text-slate-900 tabular-nums">
          {card.value}
        </div>
        <p className="mt-1 text-[11px] text-slate-600 truncate">{card.sub}</p>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 rounded-2xl p-6 text-white shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-indigo-300 bg-white/10 px-2.5 py-0.5 rounded-full">
            <span>{branding?.name ?? company?.name}</span>
            <span>·</span>
            <span>{currentUser.outletName}</span>
          </div>
          <h2 className="text-xl font-bold tracking-tight">
            Editable Operational Command Center
          </h2>
          <p className="text-xs text-slate-300 max-w-2xl">
            Real-time alerts for delayed POs, production holds, machine downtime &amp;
            unpaid dues. Launch the 2D Control Tower for visual floor entry.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('control_tower')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-sm transition-colors"
          >
            <Radar className="w-4 h-4" />
            2D Control Tower
          </button>
          {/* Layout is shared company-wide, so only admins may edit it. */}
          {currentUser.canConfigureSystem && (
          <button
            type="button"
            onClick={() => setEditMode((p) => !p)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border transition-colors ${
              editMode
                ? 'bg-amber-500 text-slate-950 border-amber-400 font-semibold'
                : 'bg-white/10 hover:bg-white/20 text-white border-white/15'
            }`}
          >
            <Pencil className="w-3.5 h-3.5" />
            {editMode ? 'Done Editing' : 'Edit Command Center'}
          </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('visual_db')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-white/10 hover:bg-white/20 text-white border border-white/15 transition-colors"
          >
            <GitFork className="w-3.5 h-3.5 text-indigo-300" />
            Visual DB Flow
          </button>
          <button
            type="button"
            onClick={() => onNavigate('import_export')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-indigo-500 hover:bg-indigo-400 text-white shadow-sm transition-colors"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Excel-to-.omd
          </button>
        </div>
      </div>

      {/* Add Custom KPI or Alert Widget Panel */}
      {editMode && (
        <form
          onSubmit={handleAddCustomWidget}
          className="bg-amber-50/70 border border-amber-200 rounded-xl p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-amber-950 flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-amber-700" />
              Add Custom KPI or Operational Alert Card
            </span>
            <div className="flex items-center gap-1 bg-white p-0.5 rounded-lg border border-amber-200">
              <button
                type="button"
                onClick={() => setWidgetKind('kpi')}
                className={`px-2.5 py-1 rounded text-[11px] font-medium ${
                  widgetKind === 'kpi' ? 'bg-indigo-600 text-white' : 'text-slate-600'
                }`}
              >
                KPI Metric
              </button>
              <button
                type="button"
                onClick={() => setWidgetKind('alert')}
                className={`px-2.5 py-1 rounded text-[11px] font-medium ${
                  widgetKind === 'alert' ? 'bg-rose-600 text-white' : 'text-slate-600'
                }`}
              >
                Alert Rule (&gt; threshold)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
            <input
              type="text"
              value={widgetTitle}
              onChange={(e) => setWidgetTitle(e.target.value)}
              placeholder={
                widgetKind === 'alert' ? 'Alert Title (e.g. High Scrap)' : 'KPI Title'
              }
              required
              className="px-2.5 py-1.5 text-xs bg-white border border-amber-300 rounded-lg"
            />
            <select
              value={widgetModId}
              onChange={(e) => {
                setWidgetModId(e.target.value);
                setWidgetField('');
              }}
              className="px-2.5 py-1.5 text-xs bg-white border border-amber-300 rounded-lg"
            >
              {summaries.map((s) => (
                <option key={s.module.id} value={s.module.id}>
                  {s.module.title}
                </option>
              ))}
            </select>
            <select
              value={widgetFn}
              onChange={(e) =>
                setWidgetFn(e.target.value as 'SUM' | 'AVG' | 'COUNT')
              }
              className="px-2.5 py-1.5 text-xs bg-white border border-amber-300 rounded-lg"
            >
              <option value="SUM">SUM</option>
              <option value="AVG">AVG</option>
              <option value="COUNT">COUNT</option>
            </select>
            <select
              value={widgetField}
              onChange={(e) => setWidgetField(e.target.value)}
              required
              className="px-2.5 py-1.5 text-xs bg-white border border-amber-300 rounded-lg"
            >
              <option value="">Select field...</option>
              {widgetFieldOptions.map((f) => (
                <option key={f.name} value={f.name}>
                  {f.label} ({f.name})
                </option>
              ))}
            </select>
            {widgetKind === 'alert' ? (
              <input
                type="number"
                value={widgetThreshold}
                onChange={(e) => setWidgetThreshold(e.target.value)}
                placeholder="Alert if > N"
                className="px-2.5 py-1.5 text-xs bg-white border border-rose-300 rounded-lg"
              />
            ) : (
              <input
                type="text"
                value={widgetUnit}
                onChange={(e) => setWidgetUnit(e.target.value)}
                placeholder="Unit (₹, kg, pcs)"
                className="px-2.5 py-1.5 text-xs bg-white border border-amber-300 rounded-lg"
              />
            )}
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white"
            >
              + Pin Card
            </button>
          </div>
        </form>
      )}

      {/* LIVE OPERATIONAL ALERTS STRIP */}
      <div>
        <div className="flex items-center justify-between mb-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <BellRing className="w-3.5 h-3.5 text-rose-600" />
            Live Operational Alerts (Editable)
          </h3>
          <button
            type="button"
            onClick={() => onNavigate('logs')}
            className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-700"
          >
            <History className="w-3.5 h-3.5" />
            View Static Change &amp; Asset History
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {alertIds.map((id) => renderCard(id))}
          {layout.customWidgets
            .filter((w) => w.kind === 'alert')
            .map((w) => {
              const modSum = summaries.find((s) => s.module.id === w.moduleId);
              const kpiRes = evaluateKpi(
                { title: w.title, aggregate: w.aggregate, unit: w.unit, filter: w.filter },
                modSum?.records ?? [],
              );
              const triggered = kpiRes.value > (w.alertThreshold ?? 0);
              return (
                <div
                  key={w.id}
                  className={`rounded-xl border p-4 shadow-xs ${
                    triggered
                      ? 'bg-rose-50 border-rose-300'
                      : 'bg-emerald-50/40 border-emerald-200'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-medium text-rose-800">
                    <span>ALERT: {w.title}</span>
                    {editMode ? (
                      <button
                        type="button"
                        onClick={() => void handleDeleteCustomWidget(w.id)}
                        className="p-0.5 text-rose-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <BellRing className="w-4 h-4 text-rose-600" />
                    )}
                  </div>
                  <div className="mt-2 text-lg font-bold text-slate-900 tabular-nums">
                    {kpiRes.formatted} (Threshold &gt; {w.alertThreshold ?? 0})
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {modSum?.module.title ?? w.moduleId}
                  </p>
                </div>
              );
            })}
        </div>
      </div>

      {/* KPI SUMMARY CARDS */}
      <div>
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2.5">
          Key Performance Indicators
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {kpiIds.map((id) => renderCard(id))}
          {layout.customWidgets
            .filter((w) => w.kind !== 'alert')
            .map((w) => {
              const modSum = summaries.find((s) => s.module.id === w.moduleId);
              const kpiRes = evaluateKpi(
                { title: w.title, aggregate: w.aggregate, unit: w.unit, filter: w.filter },
                modSum?.records ?? [],
              );
              return (
                <div
                  key={w.id}
                  className="bg-white rounded-xl border border-indigo-200 p-4 shadow-xs"
                >
                  <div className="flex items-center justify-between text-xs text-indigo-600 font-medium">
                    <span>{w.title}</span>
                    {editMode ? (
                      <button
                        type="button"
                        onClick={() => void handleDeleteCustomWidget(w.id)}
                        className="p-0.5 text-rose-500 hover:text-rose-700"
                        title="Remove custom widget"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <BarChart3 className="w-4 h-4 text-indigo-500" />
                    )}
                  </div>
                  <div className="mt-2 text-lg font-bold text-slate-900 tabular-nums">
                    {kpiRes.formatted}{' '}
                    {w.unit && (
                      <span className="text-sm font-medium text-slate-500">{w.unit}</span>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400">
                    {modSum?.module.title ?? w.moduleId}
                  </p>
                </div>
              );
            })}
        </div>
      </div>

      {/* 3RD-PARTY VENDOR TURNAROUND + COMMENT & TASK CENTER */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {vendorAnalytics.vendorStats.length > 0 && (
          <div className="xl:col-span-6 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <GitFork className="w-4 h-4 text-indigo-600" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  3rd-Party Vendor Turnaround &amp; Delay Scorecard
                </h3>
              </div>
              {vendorWorksSummary && (
                <button
                  type="button"
                  onClick={() => onNavigate('module', vendorWorksSummary.module.id)}
                  className="text-[11px] font-medium text-indigo-600 hover:underline"
                >
                  Open Works Log →
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50/70 border-b border-slate-200 text-[10px] uppercase text-slate-500">
                    <th className="px-3.5 py-2">3rd-Party Vendor</th>
                    <th className="px-3 py-2">SLA</th>
                    <th className="px-3 py-2">Avg Taken</th>
                    <th className="px-3 py-2">Delayed</th>
                    <th className="px-3 py-2 text-right">On-Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {vendorAnalytics.vendorStats.map((vs) => (
                    <tr key={vs.vendorCode} className="hover:bg-slate-50">
                      <td className="px-3.5 py-2.5">
                        <div className="font-semibold text-slate-800">
                          {vs.vendorName}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {vs.specialty.replace(/_/g, ' ')} · {vs.activeWorks} active
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-600">
                        {vs.slaHours}h
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-800">
                        {vs.avgActualHours > 0 ? `${vs.avgActualHours}h` : '—'}
                      </td>
                      <td className="px-3 py-2.5">
                        {vs.delayedWorks > 0 ? (
                          <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 font-semibold">
                            {vs.delayedWorks} ({vs.totalDelayHours}h late)
                          </span>
                        ) : (
                          <span className="text-emerald-600 font-medium">0</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold text-slate-800">
                        {vs.onTimePct}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className={vendorAnalytics.vendorStats.length > 0 ? 'xl:col-span-6' : 'xl:col-span-12'}>
          <CommentCenter
            comments={comments}
            compact
            recordChoices={[
              ...vendorAnalytics.allHops.map((h) => ({
                id: h.workId,
                label: `${h.workId} (${h.toPlace})`,
                batchId: h.batchRef,
                vendorCode: h.vendorCode,
              })),
              ...(batchSummary?.records ?? []).slice(0, 5).map((b) => ({
                id: String(b.batch_id),
                label: `${String(b.batch_id)} (${String(b.machine_code)})`,
                batchId: String(b.batch_id),
              })),
            ]}
            onPostComment={async (payload) => {
              const target =
                vendorAnalytics.allHops.find((h) => h.workId === payload.recordId)?.raw ??
                (batchSummary?.records ?? []).find((b) => String(b.batch_id) === payload.recordId);
              const tenantId = String(
                target?.cluster_id ?? target?.outlet_id ??
                  (currentUser.outletId !== 'HQ' ? currentUser.outletId : ''),
              );
              await branchManager.addComment({
                companyId: currentUser.companyId,
                tenantId: tenantId || undefined,
                moduleId: payload.vendorCode
                  ? (findSummary('vendor_works')?.module.id ?? 'vendor_works')
                  : (batchSummary?.module.id ?? 'daily_batch_log'),
                recordId: payload.recordId,
                batchId: payload.batchId,
                vendorCode: payload.vendorCode,
                channel: payload.channel,
                author: currentUser.name,
                authorRole: currentUser.role,
                message: payload.message,
                severity: payload.severity,
              });
              setComments(await branchManager.getComments(currentUser.companyId, currentUser));
            }}
          />
        </div>
      </div>

      {/* Workspaces Grid */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-slate-800 flex items-center gap-2">
            <Factory className="w-4 h-4 text-indigo-600" />
            Operational Ledgers &amp; Isolated Branches
          </h3>
          <span className="text-xs text-slate-500">
            {loading ? 'Refreshing...' : `${summaries.length} accessible workspaces`}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {summaries.map((s) => {
            const parsed = parseOmd(s.module.source);
            return (
              <div
                key={s.module.id}
                className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs hover:border-indigo-300 transition-colors flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-900 text-white">
                        {s.code}
                      </span>
                      <h4 className="text-sm font-semibold text-slate-900 truncate">
                        {parsed.ok ? parsed.config.meta?.title ?? s.module.title : s.module.title}
                      </h4>
                    </div>
                    <p className="text-[11px] text-slate-500 line-clamp-2">
                      {s.module.description}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 font-mono text-[10px] px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 shrink-0">
                    <Database className="w-2.5 h-2.5" />
                    {s.branch}
                  </span>
                </div>

                <div className="flex items-center justify-between pt-2.5 border-t border-slate-100 text-xs">
                  <span className="text-slate-600">
                    <strong className="text-slate-900">{s.recordCount}</strong> rows
                    {s.primaryKpi && (
                      <span className="ml-2 text-slate-500">
                        · {s.primaryKpi.value} {s.primaryKpi.unit ?? ''}
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate('module', s.module.id)}
                    className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:text-indigo-700"
                  >
                    Open
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Pending Governance Queue */}
      {canApprove && pendingReqs.length > 0 && (
        <div className="bg-white rounded-xl border border-amber-200 shadow-xs overflow-hidden">
          <div className="px-5 py-3.5 bg-amber-50/70 border-b border-amber-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-600" />
              <h3 className="text-sm font-semibold text-slate-900">
                Pending @governance Change Requests ({pendingReqs.length})
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('governance')}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
            >
              View All
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {pendingReqs.map((req) => (
              <div
                key={req.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 text-xs">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-semibold text-slate-900">
                      {req.recordId}
                    </span>
                    <span className="text-slate-500">({req.moduleTitle})</span>
                    <span className="text-slate-600">
                      Requested by <strong>{req.requestedBy}</strong>
                    </span>
                  </div>
                  <p className="text-slate-600">Reason: &quot;{req.reason}&quot;</p>
                  <div className="flex flex-wrap gap-2 pt-0.5">
                    {req.diffs.map((d) => (
                      <span
                        key={d.field}
                        className="inline-flex items-center gap-1 font-mono text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-700"
                      >
                        {d.field}:{' '}
                        <span className="text-rose-600 line-through">
                          {String(d.old_value)}
                        </span>{' '}
                        →{' '}
                        <span className="text-emerald-700 font-semibold">
                          {String(d.new_value)}
                        </span>
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void onResolveGovernance(req.id, 'approved')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => void onResolveGovernance(req.id, 'rejected')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-white hover:bg-rose-50 text-rose-700 border border-rose-200"
                  >
                    <X className="w-3.5 h-3.5" />
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

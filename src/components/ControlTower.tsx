import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Boxes,
  CheckCircle2,
  Clock,
  Cpu,
  CreditCard,
  Eye,
  EyeOff,
  Factory,
  GitFork,
  Hand,
  ListChecks,
  MessageCircle,
  PackageCheck,
  Phone,
  Play,
  Radar,
  SlidersHorizontal,
  Truck,
  Users,
  Wallet,
  Wrench,
} from 'lucide-react';
import { branchManager, describeMaterials } from '../db/branchManager';
import { RecordData } from '../omd/evaluator';
import { parseOmd } from '../omd/parser';
import {
  AssetHistoryEvent,
  DashboardLayoutConfig,
  OmdConfig,
  OmdModuleRecord,
  OperationalComment,
} from '../omd/types';
import { DemoUser } from '../types/auth';
import { parseQuickCaptureLine } from '../utils/quickCapture';
import { computeVendorWorkAnalytics } from '../utils/vendorAnalytics';
import { resolveZoneOrder, swapInOrder } from '../utils/zoneLayout';
import { CommentCenter } from './CommentCenter';

const TOWER_GRID_ZONES: { id: string; label: string }[] = [
  { id: 'z1', label: '1. Raw Materials & POs' },
  { id: 'z2', label: '2. 2D Shop Floor' },
  { id: 'z_output', label: 'Output Column (zones 3-5)' },
];

const TOWER_STACK_ZONES: { id: string; label: string }[] = [
  { id: 'z3', label: '3. Active Batches' },
  { id: 'z4', label: '4. Finished Goods' },
  { id: 'z5', label: '5. Payments' },
];

interface ControlTowerProps {
  currentUser: DemoUser;
  modules: OmdModuleRecord[];
  onOpenModule: (moduleId: string) => void;
}

function formatShortTime(iso: unknown): string {
  const str = String(iso ?? '').trim();
  if (!str) return '—';
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return str;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatElapsedSince(iso: unknown): string {
  const str = String(iso ?? '').trim();
  if (!str) return '';
  const ms = Date.parse(str);
  if (Number.isNaN(ms)) return '';
  const mins = Math.max(1, Math.round((Date.now() - ms) / 60000));
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return `${hrs}h ${rem}m`;
}

export const ControlTower: React.FC<ControlTowerProps> = ({
  currentUser,
  modules,
  onOpenModule,
}) => {
  const isClusters = currentUser.companyId === 'nimsme_clusters';
  const canSwitchTenant = currentUser.role === 'admin' || currentUser.role === 'owner';
  const [towerEditMode, setTowerEditMode] = useState(false);
  const [towerLayout, setTowerLayout] = useState<DashboardLayoutConfig | null>(null);

  useEffect(() => {
    let cancelled = false;
    void branchManager
      .getDashboardLayout(currentUser.companyId)
      .then((saved) => {
        if (!cancelled) setTowerLayout(saved);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [currentUser.companyId]);

  const hiddenZones = towerLayout?.hiddenTowerZones ?? [];
  const isZoneHidden = (id: string) => hiddenZones.includes(id);

  // Zones reorder only within their own container: CSS `order` cannot move a child
  // between the outer grid and the output column.
  // shortcut: no cross-column moves, upgrade to a flat zone list if users ask for it
  const groupIds = (id: string) =>
    TOWER_GRID_ZONES.some((z) => z.id === id)
      ? TOWER_GRID_ZONES.map((z) => z.id)
      : TOWER_STACK_ZONES.map((z) => z.id);

  const orderedGroup = (id: string) =>
    resolveZoneOrder(towerLayout?.towerZoneOrder ?? [], groupIds(id));

  const zoneOrderOf = (id: string) => orderedGroup(id).indexOf(id);

  // A zone exists for this role only if it may view a module the zone shows.
  // Called at render time, after the module refs below are initialised.
  const isZoneAvailable = (id: string): boolean => {
    switch (id) {
      case 'z1': return !!(rawRef.cfg || poRef.cfg);
      case 'z2': return !!machRef.cfg;
      case 'z3': return !!batchRef.cfg;
      case 'z4': return !!(fgRef.cfg || salesRef.cfg);
      case 'z5': return !!(salesRef.cfg || expRef.cfg);
      case 'z_output': return TOWER_STACK_ZONES.some((z) => isZoneAvailable(z.id));
      default: return false;
    }
  };
  const isZoneShown = (id: string): boolean =>
    isZoneAvailable(id) &&
    !isZoneHidden(id) &&
    (id !== 'z_output' || TOWER_STACK_ZONES.some((z) => isZoneShown(z.id)));

  // Hiding a zone must not leave a dead gap: reflow the 12-col grid over whatever is left.
  const zoneSpan = (id: string) => {
    const visibleGridZones = TOWER_GRID_ZONES.map((z) => z.id).filter(isZoneShown);
    if (visibleGridZones.length <= 1) return 'xl:col-span-12';
    if (visibleGridZones.length === 2) {
      if (!visibleGridZones.includes('z2')) return 'xl:col-span-6';
      return id === 'z2' ? 'xl:col-span-7' : 'xl:col-span-5';
    }
    return id === 'z1' ? 'xl:col-span-3' : id === 'z2' ? 'xl:col-span-5' : 'xl:col-span-4';
  };

  const persistTowerLayout = async (next: DashboardLayoutConfig) => {
    setTowerLayout(next);
    await branchManager.saveDashboardLayout(next);
  };

  const toggleZone = (id: string) => {
    if (!towerLayout) return;
    const hidden = isZoneHidden(id)
      ? hiddenZones.filter((z) => z !== id)
      : [...hiddenZones, id];
    void persistTowerLayout({ ...towerLayout, hiddenTowerZones: hidden });
  };

  const moveZone = (id: string, dir: -1 | 1) => {
    if (!towerLayout) return;
    const ordered = swapInOrder(orderedGroup(id), id, dir);
    const ids = groupIds(id);
    const others = (towerLayout.towerZoneOrder ?? []).filter((z) => !ids.includes(z));
    void persistTowerLayout({ ...towerLayout, towerZoneOrder: [...others, ...ordered] });
  };


  const [clusterScope, setClusterScope] = useState<string>(
    currentUser.outletId === 'HQ' ? 'ALL' : currentUser.outletId,
  );
  const [dataByRole, setDataByRole] = useState<{
    machines: RecordData[];
    raw: RecordData[];
    pos: RecordData[];
    batches: RecordData[];
    fg: RecordData[];
    sales: RecordData[];
    expenses: RecordData[];
    vendors: RecordData[];
    vendorWorks: RecordData[];
  }>({
    machines: [],
    raw: [],
    pos: [],
    batches: [],
    fg: [],
    sales: [],
    expenses: [],
    vendors: [],
    vendorWorks: [],
  });
  const [assetLogs, setAssetLogs] = useState<AssetHistoryEvent[]>([]);
  const [comments, setComments] = useState<OperationalComment[]>([]);
  const [selectedAssetCode, setSelectedAssetCode] = useState<string>('');
  const [entryTab, setEntryTab] = useState<'tap_pad' | 'notebook'>('tap_pad');

  // 3rd-Party Call / Free-form WhatsApp check-in & dispatch state
  const [activeWorkCheckinId, setActiveWorkCheckinId] = useState<string>('');
  const [checkinChannel, setCheckinChannel] = useState<'Call' | 'WhatsApp'>('Call');
  const [checkinStatus, setCheckinStatus] = useState<string>('In_Process');
  const [checkinNote, setCheckinNote] = useState<string>('');
  const [checkinReturnedQty, setCheckinReturnedQty] = useState<string>('');
  const [showNewHopForm, setShowNewHopForm] = useState(false);
  const [newHopBatch, setNewHopBatch] = useState('');
  const [newHopFrom, setNewHopFrom] = useState('Bay A Forming');
  // '' = from the plant; otherwise the open leg (vendor) the pieces go on from.
  const [newHopFromLeg, setNewHopFromLeg] = useState('');
  const [newHopVendor, setNewHopVendor] = useState('');
  const [newHopStep, setNewHopStep] = useState('Zinc_Coating');
  const [newHopQty, setNewHopQty] = useState('1000');
  const [newHopOwner, setNewHopOwner] = useState(currentUser.name);
  const [onlyMyTasks, setOnlyMyTasks] = useState(false);

  // Tap-Pad state (zero typing!)
  const [tapMachine, setTapMachine] = useState<string>('');
  // Selected material SKU -> kg for the batch being started.
  const [tapLines, setTapLines] = useState<Record<string, number>>({});
  // Coil lot (received PO) each tapped material is drawn from; needed before the batch completes.
  const [tapLots, setTapLots] = useState<Record<string, string>>({});
  const [outputDraft, setOutputDraft] = useState<Record<string, string>>({});
  const [receiveDraft, setReceiveDraft] = useState<Record<string, string>>({});
  const [acceptDraft, setAcceptDraft] = useState<Record<string, string>>({});
  const [heatDraft, setHeatDraft] = useState<Record<string, string>>({});
  const [tapFg, setTapFg] = useState<string>('');
  const [tapArtisan, setTapArtisan] = useState<string>('');

  // Multi-Line Notebook Register
  const [notebookText, setNotebookText] = useState<string>('');
  const [actionBanner, setActionBanner] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyOp, setBusyOp] = useState(false);

  // Only modules this role may view, same rule as Sidebar/Dashboard; pass anyRole for lookups.
  const findCfg = useCallback(
    (suffix: string, anyRole = false): { mod?: OmdModuleRecord; cfg?: OmdConfig } => {
      const mod = modules.find(
        (m) => m.id === suffix || m.id === `cl_${suffix}` || m.id.endsWith(suffix),
      );
      if (!mod) return {};
      const parsed = parseOmd(mod.source);
      if (!parsed.ok) return {};
      if (!anyRole && !parsed.config.access.screen_view.includes(currentUser.role)) return {};
      return { mod, cfg: parsed.config };
    },
    [modules, currentUser.role],
  );
  const can = (cfg: OmdConfig | undefined, action: 'can_create' | 'can_edit') =>
    !!cfg && cfg.access[action].includes(currentUser.role);
  // Same checks executeWorkflowTransition enforces, so we never offer a button that can only fail.
  const canRun = (cfg: OmdConfig | undefined, transitionName: string, rec: RecordData) =>
    !!cfg?.workflow?.transitions.some(
      (t) =>
        t.name === transitionName &&
        t.allowed_roles.includes(currentUser.role) &&
        t.from.includes(String(rec[cfg.workflow!.state_field] ?? '')),
    );

  const machRef = useMemo(() => findCfg('machines'), [findCfg]);
  const rawRef = useMemo(() => findCfg('raw_materials'), [findCfg]);
  // Tap pad picks materials like a form lookup does, even for roles that cannot open the stock screen.
  const rawLookupRef = useMemo(() => findCfg('raw_materials', true), [findCfg]);
  const poRef = useMemo(() => findCfg('purchase_orders'), [findCfg]);
  const batchRef = useMemo(() => findCfg('batch_log'), [findCfg]);
  const fgRef = useMemo(() => findCfg('finished_goods'), [findCfg]);
  const salesRef = useMemo(
    () =>
      findCfg(isClusters ? 'sales_orders' : 'outlet_sales'),
    [findCfg, isClusters],
  );
  const expRef = useMemo(
    () =>
      findCfg(isClusters ? 'expenses' : 'expenses_ledger'),
    [findCfg, isClusters],
  );
  const vendorsRef = useMemo(() => findCfg('vendors'), [findCfg]);
  const vendorWorksRef = useMemo(() => findCfg('vendor_works'), [findCfg]);

  const canStartBatch = can(batchRef.cfg, 'can_create');
  const stockCfg = rawRef.cfg ?? (canStartBatch ? rawLookupRef.cfg : undefined);

  const loadAll = useCallback(async () => {
    const readIf = async (cfg?: OmdConfig) =>
      cfg ? branchManager.readBranchSnapshot(cfg, currentUser) : [];

    const [
      machines,
      raw,
      pos,
      batches,
      fg,
      sales,
      expenses,
      vendors,
      vendorWorks,
      logs,
      loadedComments,
    ] = await Promise.all([
      readIf(machRef.cfg),
      readIf(stockCfg),
      readIf(poRef.cfg),
      readIf(batchRef.cfg),
      readIf(fgRef.cfg),
      readIf(salesRef.cfg),
      readIf(expRef.cfg),
      readIf(vendorsRef.cfg),
      readIf(vendorWorksRef.cfg),
      branchManager.getAssetLogs(currentUser.companyId, currentUser),
      branchManager.getComments(currentUser.companyId, currentUser),
    ]);

    setDataByRole({
      machines,
      raw,
      pos,
      batches,
      fg,
      sales,
      expenses,
      vendors,
      vendorWorks,
    });
    setAssetLogs(logs);
    setComments(loadedComments);
  }, [
    currentUser,
    machRef.cfg,
    stockCfg,
    poRef.cfg,
    batchRef.cfg,
    fgRef.cfg,
    salesRef.cfg,
    expRef.cfg,
    vendorsRef.cfg,
    vendorWorksRef.cfg,
  ]);

  useEffect(() => {
    setClusterScope(currentUser.outletId === 'HQ' ? 'ALL' : currentUser.outletId);
  }, [currentUser.outletId, currentUser.companyId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const filterTenant = useCallback(
    (rows: RecordData[]) => {
      if (clusterScope === 'ALL') return rows;
      return rows.filter((r) => {
        const t = String(r.cluster_id ?? r.outlet_id ?? '');
        return !t || t === clusterScope;
      });
    },
    [clusterScope],
  );

  const machines = useMemo(
    () => filterTenant(dataByRole.machines),
    [dataByRole.machines, filterTenant],
  );
  const rawMaterials = useMemo(
    () => filterTenant(dataByRole.raw),
    [dataByRole.raw, filterTenant],
  );
  const owed = (r: RecordData) =>
    r.balance_due_inr !== undefined && r.balance_due_inr !== null
      ? Number(r.balance_due_inr) > 0
      : r.payment_status !== 'Paid';
  const purchaseOrders = useMemo(
    () => filterTenant(dataByRole.pos),
    [dataByRole.pos, filterTenant],
  );
  const batches = useMemo(
    () => filterTenant(dataByRole.batches),
    [dataByRole.batches, filterTenant],
  );
  const finishedGoods = useMemo(
    () => filterTenant(dataByRole.fg),
    [dataByRole.fg, filterTenant],
  );
  const salesOrders = useMemo(
    () => filterTenant(dataByRole.sales),
    [dataByRole.sales, filterTenant],
  );
  const expenses = useMemo(
    () => filterTenant(dataByRole.expenses),
    [dataByRole.expenses, filterTenant],
  );
  const incomingPos = purchaseOrders.filter((po) => po.po_status !== 'Received');
  const money = (n: number) =>
    `₹${n.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
  // Money still owed either way: customer balances, supplier bills (received POs) and expenses.
  const pendingPayments = [
    // A receivable starts at dispatch; a draft order is not owed yet.
    ...salesOrders.filter((r) => r.status !== 'Draft' && owed(r)).map((r) => ({
      id: String(r.order_id),
      party: String(r.customer_name ?? ''),
      due: Number(r.balance_due_inr ?? r.order_total_inr ?? 0),
      paid: Number(r.amount_paid_inr ?? 0),
      incoming: true,
      cfg: salesRef.cfg,
      rec: r,
    })),
    ...purchaseOrders
      .filter((r) => r.po_status === 'Received' && owed(r))
      .map((r) => ({
        id: String(r.po_id),
        party: String(r.supplier_name ?? ''),
        due: Number(r.balance_due_inr ?? 0),
        paid: Number(r.amount_paid_inr ?? 0),
        incoming: false,
        cfg: poRef.cfg,
        rec: r,
      })),
    ...expenses.filter(owed).map((r) => ({
      id: String(r.expense_id),
      party: `${String(r.category ?? '').replace(/_/g, ' ')}: ${String(r.description ?? '')}`,
      due: Number(r.balance_due_inr ?? r.amount_inr ?? 0),
      paid: Number(r.amount_paid_inr ?? 0),
      incoming: false,
      cfg: expRef.cfg,
      rec: r,
    })),
  ];
  const vendors = dataByRole.vendors;
  const vendorWorks = useMemo(
    () => filterTenant(dataByRole.vendorWorks),
    [dataByRole.vendorWorks, filterTenant],
  );
  const vendorAnalytics = useMemo(
    () => computeVendorWorkAnalytics(vendors, vendorWorks),
    [vendors, vendorWorks],
  );
  const workflowPhases = useMemo(() => {
    const map = towerLayout?.workflowBreakdowns ?? {};
    // "Enter Piece" opens the module, so skip steps whose module is gone or not viewable.
    const viewable = new Set(
      modules
        .filter((m) => {
          const parsed = parseOmd(m.source);
          return parsed.ok && parsed.config.access.screen_view.includes(currentUser.role);
        })
        .map((m) => m.id),
    );
    const list = Object.entries(map)
      .filter(([modId]) => viewable.has(modId))
      .flatMap(([modId, phases]) => phases.map((p) => ({ ...p, modId })));
    if (!onlyMyTasks) return list;
    return list.filter(
      (p) =>
        p.assignedTo.toLowerCase().includes(currentUser.name.split(' ')[0].toLowerCase()) ||
        p.assignedRole === currentUser.role,
    );
  }, [towerLayout?.workflowBreakdowns, onlyMyTasks, currentUser.name, currentUser.role, modules]);

  // No steps set up anywhere: drop the empty task panel and give the comments the full row.
  const anySteps = Object.values(towerLayout?.workflowBreakdowns ?? {}).some((p) => p.length > 0);

  const readyMachines = machines.filter((m) => m.status === 'Operational');
  const selectedAsset = machines.find(
    (m) => String(m.machine_code) === selectedAssetCode,
  );
  const selectedAssetLogs = assetLogs.filter(
    (l) => l.assetKey === selectedAssetCode,
  );

  // Keep tap-pad picks valid: after a batch starts its machine is busy, and a scope
  // switch can leave a machine/material/product from the other tenant selected.
  useEffect(() => {
    if (!readyMachines.some((m) => String(m.machine_code) === tapMachine)) {
      setTapMachine(readyMachines.length > 0 ? String(readyMachines[0].machine_code) : '');
    }
    if (!finishedGoods.some((fg) => String(fg.fg_sku) === tapFg)) {
      setTapFg(finishedGoods.length > 0 ? String(finishedGoods[0].fg_sku) : '');
    }
    const skus = new Set(rawMaterials.map((r) => String(r.sku_code)));
    if (Object.keys(tapLines).some((sku) => !skus.has(sku))) {
      setTapLines((prev) =>
        Object.fromEntries(Object.entries(prev).filter(([sku]) => skus.has(sku))),
      );
    }
  }, [readyMachines, rawMaterials, finishedGoods, tapMachine, tapFg, tapLines]);

  const tapMaterials = Object.entries(tapLines).map(([material_sku, qty_kg]) => ({
    material_sku,
    qty_kg,
    ...(tapLots[material_sku] ? { lot_po_id: tapLots[material_sku] } : {}),
  }));
  const lotsOf = (sku: string) =>
    purchaseOrders.filter((po) => po.po_status === 'Received' && String(po.material_sku) === sku);
  const toggleMaterial = (sku: string) =>
    setTapLines((prev) => {
      const next = { ...prev };
      if (sku in next) delete next[sku];
      else next[sku] = 10;
      return next;
    });

  const runSafe = async (fn: () => Promise<void>, successText: string) => {
    setActionError(null);
    setActionBanner(null);
    setBusyOp(true);
    try {
      await fn();
      await loadAll();
      setActionBanner(successText);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Operation failed');
    } finally {
      setBusyOp(false);
    }
  };

  const handleTapSubmitBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canStartBatch || !batchRef.cfg || !tapMachine || tapMaterials.length === 0) return;
    const machObj = machines.find((m) => String(m.machine_code) === tapMachine);
    const tenantVal = String(
      machObj?.cluster_id ??
        machObj?.outlet_id ??
        (clusterScope !== 'ALL'
          ? clusterScope
          : isClusters
            ? 'MOTHKUR_HANDLOOM'
            : 'OUTLET-A'),
    );

    const draft: RecordData = {
      ...(isClusters ? { cluster_id: tenantVal } : { outlet_id: tenantVal }),
      machine_code: tapMachine,
      materials: tapMaterials,
      fg_sku: tapFg,
      status: 'Running',
      ...(isClusters
        ? { artisan_name: tapArtisan.trim() || `${tapMachine} Artisan Team` }
        : { operator_notes: `Logged via 2D Control Tower Tap Pad` }),
    };

    await runSafe(async () => {
      await branchManager.createRecordWithAutomation(
        batchRef.cfg!,
        draft,
        modules,
        currentUser,
      );
      setTapLines({});
      setTapLots({});
    }, `Started batch on ${tapMachine} using ${describeMaterials(draft)}`);
  };

  const handleNotebookBulkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canStartBatch || !batchRef.cfg || !notebookText.trim()) return;
    // Check every line first and write nothing unless all pass, so a typo never
    // half-logs a shift or lands a batch on a machine the user cannot see.
    const lines = notebookText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const skus = new Set(rawMaterials.map((r) => String(r.sku_code)));
    const usedOn = new Map<string, number>();
    const needKg = new Map<string, number>();
    const problems: string[] = [];
    const drafts: RecordData[] = [];
    lines.forEach((line, i) => {
      const n = i + 1;
      const d = parseQuickCaptureLine(line, batchRef.cfg!)?.draft;
      const code = String(d?.machine_code ?? '');
      if (!d || !code) {
        problems.push(`Line ${n}: no machine code found`);
        return;
      }
      const mach = machines.find((m) => String(m.machine_code) === code);
      if (!mach) {
        problems.push(`Line ${n}: ${code} is not one of your machines`);
        return;
      }
      if (mach.status !== 'Operational') {
        problems.push(`Line ${n}: ${code} is ${String(mach.status)}, not ready`);
        return;
      }
      if (usedOn.has(code)) {
        problems.push(`Line ${n}: ${code} already used on line ${usedOn.get(code)}`);
        return;
      }
      usedOn.set(code, n);
      const lineSkus = Array.isArray(d.materials)
        ? (d.materials as RecordData[]).map((m) => String(m.material_sku))
        : d.material_sku && Number(d.qty_issued_kg) > 0
          ? [String(d.material_sku)]
          : [];
      if (lineSkus.length === 0) {
        problems.push(`Line ${n}: add a material and kg (e.g. "${code} ${String(rawMaterials[0]?.sku_code ?? 'RM-001')} 10kg")`);
        return;
      }
      const unknown = lineSkus.filter((sku) => !skus.has(sku));
      if (unknown.length > 0) {
        problems.push(`Line ${n}: unknown material ${unknown.join(', ')}`);
        return;
      }
      const lineKg = Array.isArray(d.materials)
        ? (d.materials as RecordData[]).map((m) => [String(m.material_sku), Number(m.qty_kg)] as const)
        : [[String(d.material_sku), Number(d.qty_issued_kg)] as const];
      for (const [sku, kg] of lineKg) needKg.set(sku, (needKg.get(sku) ?? 0) + (kg || 0));
      drafts.push(d);
    });
    // Stock is checked for the whole register up front, so a shortage on line 3 can't half-log the shift.
    for (const [sku, kg] of needKg) {
      const have = Number(rawMaterials.find((r) => String(r.sku_code) === sku)?.available_stock_kg ?? 0);
      if (kg > have) problems.push(`${sku}: ${kg} kg asked across the register, only ${have} kg in stock`);
    }
    if (problems.length > 0) {
      setActionBanner(null);
      setActionError(`Nothing logged. ${problems.join('; ')}.`);
      return;
    }

    await runSafe(async () => {
      const logged: string[] = [];
      for (const [i, d] of drafts.entries()) {
        const mach = machines.find(
          (m) => String(m.machine_code) === String(d.machine_code ?? ''),
        );
        const tenantVal = String(
          mach?.cluster_id ??
            mach?.outlet_id ??
            (clusterScope !== 'ALL'
              ? clusterScope
              : isClusters
                ? 'MOTHKUR_HANDLOOM'
                : 'OUTLET-A'),
        );
        try {
          const res = await branchManager.createRecordWithAutomation(
            batchRef.cfg!,
            {
              ...d,
              ...(isClusters ? { cluster_id: tenantVal } : { outlet_id: tenantVal }),
              fg_sku: d.fg_sku ?? tapFg,
              ...(isClusters && !d.artisan_name
                ? { artisan_name: 'Paper Register Entry' }
                : {}),
            },
            modules,
            currentUser,
          );
          logged.push(String(res.savedRecord[batchRef.cfg!.database.primary_key]));
        } catch (err) {
          // Say exactly what was saved, so nobody re-enters (and double-books) those lines.
          setNotebookText(lines.slice(i).join('\n'));
          throw new Error(
            `${logged.length ? `Logged ${logged.join(', ')}. ` : ''}Line ${i + 1} not logged: ${
              err instanceof Error ? err.message : String(err)
            } The unlogged lines are left in the box.`,
          );
        }
      }
      setNotebookText('');
    }, `Logged ${drafts.length} handwritten notebook entries across isolated branches.`);
  };

  const handleTransition = async (
    cfg: OmdConfig | undefined,
    rec: RecordData,
    transitionName: string,
    msg: string,
    values?: RecordData,
  ) => {
    if (!cfg?.workflow) return;
    const tr = cfg.workflow.transitions.find((t) => t.name === transitionName);
    if (!tr) return;
    let savedState = '';
    let heldMsg = '';
    await runSafe(async () => {
      const res = await branchManager.executeWorkflowTransition(
        cfg,
        rec,
        tr,
        modules,
        currentUser,
        values,
      );
      savedState = String(res.savedRecord[cfg.workflow!.state_field]);
      if (savedState !== tr.to) {
        heldMsg = `Moved to ${savedState} instead of ${tr.to}: ${res.appliedRules.join(', ')}. Stock not added yet.`;
      }
    }, msg);
    if (heldMsg) setActionBanner(heldMsg);
  };

  const handleMarkPaid = async (
    cfg: OmdConfig | undefined,
    rec: RecordData,
    idLabel: string,
  ) => {
    if (!cfg) return;
    await runSafe(
      () => branchManager.markRecordPaid(cfg, rec, currentUser).then(() => undefined),
      `Marked ${idLabel} as Paid (timestamp recorded).`,
    );
  };

  return (
    <div className="space-y-5">
      {/* Control Tower Header */}
      <div className="keep-dark bg-slate-900 text-white rounded-2xl p-5 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Radar className="w-5 h-5 text-emerald-400" />
            <h2 className="text-lg font-bold tracking-tight">
              2D Live Operational Control Tower
            </h2>
            <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
              Live Floor Map
            </span>
          </div>
          <p className="text-xs text-slate-300">
            See what is moving, idle, delayed, or flagged—tap any machine, batch, PO, or
            payment to act directly.
          </p>
        </div>

        {canSwitchTenant && (
          <div className="flex flex-wrap items-center gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800">
            {(isClusters
              ? [
                  { id: 'ALL', label: 'All Clusters (ni-msme)' },
                  { id: 'MOTHKUR_HANDLOOM', label: 'Mothkur Handloom' },
                  { id: 'PEMBARTHY_METALWARE', label: 'Pembarthy Metalware' },
                ]
              : [
                  { id: 'ALL', label: 'All Plants' },
                  { id: 'OUTLET-A', label: 'Plant A' },
                  { id: 'OUTLET-B', label: 'Outlet B' },
                ]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setClusterScope(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  clusterScope === opt.id
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
      </div>
      {/* Zone customization: company-wide layout, so admins only (same rule as workspace settings) */}
      {currentUser.canConfigureSystem && (
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-white border border-slate-200">
        <button
          type="button"
          onClick={() => setTowerEditMode((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 hover:text-indigo-600"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          {towerEditMode ? 'Done customizing' : 'Customize zones'}
        </button>
        {hiddenZones.length > 0 && !towerEditMode && (
          <span className="text-[11px] text-slate-500">{hiddenZones.length} zone(s) hidden</span>
        )}
      </div>
      )}
      {towerEditMode && currentUser.canConfigureSystem && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 space-y-2">
          {[...TOWER_GRID_ZONES, ...TOWER_STACK_ZONES].filter((z) => isZoneAvailable(z.id)).map((z) => (
            <div
              key={z.id}
              className="flex items-center justify-between gap-3 rounded-lg bg-white px-3 py-2 border border-slate-200"
            >
              <span
                className={`text-xs font-medium ${
                  isZoneHidden(z.id) ? 'text-slate-400 line-through' : 'text-slate-700'
                }`}
              >
                {z.label}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => moveZone(z.id, -1)}
                  title="Move earlier"
                  className="p-1 rounded hover:bg-slate-100 text-slate-500"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => moveZone(z.id, 1)}
                  title="Move later"
                  className="p-1 rounded hover:bg-slate-100 text-slate-500"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => toggleZone(z.id)}
                  title={isZoneHidden(z.id) ? 'Show zone' : 'Hide zone'}
                  className="p-1 rounded hover:bg-slate-100 text-slate-500"
                >
                  {isZoneHidden(z.id) ? (
                    <EyeOff className="w-3.5 h-3.5" />
                  ) : (
                    <Eye className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>
          ))}
          <p className="text-[11px] text-indigo-900/70">
            Saved per company. Zones reorder within their own column.
          </p>
        </div>
      )}

      {actionBanner && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{actionBanner}</span>
        </div>
      )}

      {actionError && (
        <div className="px-4 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* 2D PIPELINE GRID */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* ZONE 1: INBOUND RAW MATERIALS & POs */}
        {isZoneShown('z1') && (
        <div style={{ order: zoneOrderOf('z1') }} className={`${zoneSpan('z1')} bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex flex-col`}>
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Boxes className="w-4 h-4 text-amber-600" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                1. Raw Materials &amp; POs
              </h3>
            </div>
            {poRef.mod && (
              <button
                type="button"
                onClick={() => onOpenModule(poRef.mod!.id)}
                className="text-[11px] font-medium text-indigo-600 hover:underline"
              >
                POs →
              </button>
            )}
          </div>

          <div className="p-4 space-y-3 flex-1 overflow-y-auto max-h-[720px]">
            {rawRef.cfg && rawMaterials.map((rm) => {
              const qty = Number(rm.available_stock_kg ?? 0);
              const isLow = rm.stock_status !== 'In_Stock';
              const pct = Math.min(100, Math.round((qty / (isClusters ? 200 : 1200)) * 100));
              return (
                <div
                  key={String(rm.sku_code)}
                  className={`p-2.5 rounded-xl border text-xs ${
                    isLow
                      ? 'bg-rose-50/70 border-rose-200'
                      : 'bg-slate-50/70 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-[11px] text-slate-800">
                      {String(rm.sku_code)}
                    </span>
                    <span
                      className={`font-mono font-semibold ${
                        isLow ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    >
                      {qty} kg
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-700 truncate mt-0.5">
                    {String(rm.material_name)}
                  </div>
                  <div className="mt-1.5 h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        isLow ? 'bg-rose-500' : 'bg-emerald-500'
                      }`}
                      style={{ width: `${Math.max(8, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}

            {incomingPos.length > 0 && (
              <div className="pt-2 border-t border-slate-200 space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                  <Truck className="w-3.5 h-3.5 text-indigo-500" />
                  Incoming POs ({incomingPos.length})
                </div>
                {incomingPos.map((po) => {
                  const isDelayed = po.po_status === 'Delayed';
                  const isReceived = po.po_status === 'Received';
                  const receiveTr = isClusters ? 'receive_cl_po' : 'receive_po';
                  const poId = String(po.po_id);
                  // Book what was weighed in at the gate, not what was ordered; stock gets what passed QC.
                  const receivedKg = receiveDraft[poId] ?? String(po.ordered_qty_kg ?? '');
                  const acceptedKg = acceptDraft[poId] ?? receivedKg;
                  const heatNo = heatDraft[poId] ?? '';
                  const lotNeeded = !isClusters;
                  const canReceive =
                    Number(receivedKg) > 0 &&
                    Number(acceptedKg) >= 0 &&
                    Number(acceptedKg) <= Number(receivedKg) &&
                    (!lotNeeded || heatNo.trim() !== '');
                  return (
                    <div
                      key={String(po.po_id)}
                      className={`p-2.5 rounded-xl border text-[11px] space-y-1.5 ${
                        isDelayed
                          ? 'bg-rose-50 border-rose-300'
                          : isReceived
                            ? 'bg-emerald-50/50 border-emerald-200'
                            : 'bg-amber-50/50 border-amber-200'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-slate-900">
                          {String(po.po_id)}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                            isDelayed
                              ? 'bg-rose-600 text-white'
                              : isReceived
                                ? 'bg-emerald-600 text-white'
                                : 'bg-amber-200 text-amber-900'
                          }`}
                        >
                          {String(po.po_status)}
                        </span>
                      </div>
                      <div className="text-slate-600 truncate">
                        {String(po.material_sku)} · {String(po.ordered_qty_kg)}kg
                        {isReceived && po.received_qty_kg !== undefined
                          ? ` (rcvd ${String(po.received_qty_kg)}kg)`
                          : ''}{' '}
                        · {String(po.supplier_name)}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        ETA: {formatShortTime(po.expected_delivery_at)}
                      </div>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {!isReceived && canRun(poRef.cfg, receiveTr, po) && (<>
                          <label className="flex items-center gap-1 text-[10px] text-slate-500">
                            Rcvd
                            <input
                              type="number"
                              min="0.1"
                              step="0.1"
                              value={receivedKg}
                              onChange={(e) =>
                                setReceiveDraft((prev) => ({ ...prev, [poId]: e.target.value }))
                              }
                              aria-label={`Kg received against ${poId}`}
                              title="Weighed-in kg at the gate"
                              className="w-14 px-1.5 py-1 text-[10px] border border-slate-300 rounded bg-white font-mono"
                            />
                          </label>
                          <label className="flex items-center gap-1 text-[10px] text-slate-500">
                            OK
                            <input
                              type="number"
                              min="0"
                              step="0.1"
                              value={acceptedKg}
                              onChange={(e) =>
                                setAcceptDraft((prev) => ({ ...prev, [poId]: e.target.value }))
                              }
                              aria-label={`Kg accepted after QC against ${poId}`}
                              title="Kg that passed incoming QC; the rest is a debit note"
                              className="w-14 px-1.5 py-1 text-[10px] border border-slate-300 rounded bg-white font-mono"
                            />
                          </label>
                          <input
                            type="text"
                            value={heatNo}
                            onChange={(e) => setHeatDraft((prev) => ({ ...prev, [poId]: e.target.value }))}
                            aria-label={`${lotNeeded ? 'Heat / lot no.' : 'Lot no.'} for ${poId}`}
                            placeholder={lotNeeded ? 'Heat / lot no.' : 'Lot no. (optional)'}
                            title="From the coil tag or bag label"
                            className="w-28 px-1.5 py-1 text-[10px] border border-slate-300 rounded bg-white font-mono"
                          />
                          <button
                            type="button"
                            disabled={busyOp || !canReceive}
                            onClick={() =>
                              void handleTransition(
                                poRef.cfg,
                                po,
                                receiveTr,
                                `Received ${poId}: ${acceptedKg} of ${receivedKg}kg accepted into stock.`,
                                {
                                  received_qty_kg: Number(receivedKg),
                                  accepted_qty_kg: Number(acceptedKg),
                                  heat_lot_no: heatNo.trim(),
                                },
                              )
                            }
                            className="px-2 py-1 rounded bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-semibold disabled:opacity-40"
                          >
                            Receive &amp; Restock
                          </button>
                        </>)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
        )}

        {/* ZONE 2: 2D SHOP FLOOR MACHINES / LOOMS */}
        {isZoneShown('z2') && (
        <div style={{ order: zoneOrderOf('z2') }} className={`${zoneSpan('z2')} keep-dark bg-slate-950 text-slate-100 rounded-2xl border border-slate-800 shadow-sm overflow-hidden flex flex-col`}>
          <div className="px-4 py-3 bg-slate-900 border-b border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-indigo-400" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                2. 2D Shop Floor — Tap Any Asset
              </h3>
            </div>
            <div className="flex items-center gap-2 text-[10px] font-mono">
              <span className="text-emerald-400">● Running</span>
              <span className="text-sky-400">● Ready</span>
              <span className="text-amber-400">● Maint</span>
            </div>
          </div>

          <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
            {machines.map((m) => {
              const code = String(m.machine_code);
              const status = String(m.status);
              const isBusy = status === 'Busy';
              const isMaint = status === 'Maintenance' || status === 'Offline';
              const isSelected = selectedAssetCode === code;
              const activeBatch = batches.find(
                (b) =>
                  String(b.machine_code) === code &&
                  (b.status === 'Running' || b.status === 'QC_Hold'),
              );
              const hasMistake = activeBatch?.status === 'QC_Hold';

              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => {
                    setSelectedAssetCode(code);
                    if (status === 'Operational') setTapMachine(code);
                  }}
                  className={`text-left p-3.5 rounded-xl border transition-all relative overflow-hidden ${
                    isSelected ? 'ring-2 ring-indigo-400 ' : ''
                  }${
                    hasMistake
                      ? 'bg-rose-950/60 border-rose-500/70'
                      : isBusy
                        ? 'bg-emerald-950/40 border-emerald-500/60'
                        : isMaint
                          ? 'bg-amber-950/40 border-amber-500/60'
                          : 'bg-slate-900 border-slate-700 hover:border-sky-400'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-white px-2 py-0.5 rounded bg-slate-800 border border-slate-700">
                      {code}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded-full ${
                        hasMistake
                          ? 'bg-rose-500 text-white'
                          : isBusy
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : isMaint
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                              : 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                      }`}
                    >
                      {isBusy && (
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                      )}
                      {hasMistake ? 'QC MISTAKE' : status}
                    </span>
                  </div>

                  <div className="mt-2 text-xs font-semibold text-slate-100 truncate">
                    {String(m.machine_name)}
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">
                    {String(m.line_zone ?? m.cluster_id ?? '')}
                  </div>

                  <div className="mt-2.5 pt-2 border-t border-slate-800/80 text-[10px] font-mono text-slate-400 flex items-center justify-between">
                    {isBusy && m.in_operation_since ? (
                      <span className="text-emerald-300">
                        Running {formatElapsedSince(m.in_operation_since)}
                      </span>
                    ) : isMaint && m.down_since ? (
                      <span className="text-amber-300">
                        Down {formatElapsedSince(m.down_since)}
                      </span>
                    ) : (
                      <span>Last PM: {formatShortTime(m.last_maintenance_at)}</span>
                    )}
                    <span>{String(m.total_run_hours ?? 0)}h</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Selected Asset Drawer */}
          {selectedAsset && (
            <div className="mx-4 mb-4 p-3.5 rounded-xl bg-slate-900 border border-indigo-500/40 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-white">
                    {String(selectedAsset.machine_code)} —{' '}
                    {String(selectedAsset.machine_name)}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Last Maintenance: {formatShortTime(selectedAsset.last_maintenance_at)}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {selectedAsset.status === 'Operational' &&
                    canRun(machRef.cfg, isClusters ? 'start_maint' : 'send_to_pm', selectedAsset) && (
                    <button
                      type="button"
                      disabled={busyOp}
                      onClick={() =>
                        void handleTransition(
                          machRef.cfg,
                          selectedAsset,
                          isClusters ? 'start_maint' : 'send_to_pm',
                          `${String(selectedAsset.machine_code)} placed into Maintenance.`,
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-amber-600 hover:bg-amber-500 text-white"
                    >
                      <Wrench className="w-3 h-3" />
                      Log Maintenance
                    </button>
                  )}
                  {(selectedAsset.status === 'Maintenance' ||
                    selectedAsset.status === 'Offline') &&
                    canRun(machRef.cfg, isClusters ? 'finish_maint' : 'mark_operational', selectedAsset) && (
                    <button
                      type="button"
                      disabled={busyOp}
                      onClick={() =>
                        void handleTransition(
                          machRef.cfg,
                          selectedAsset,
                          isClusters ? 'finish_maint' : 'mark_operational',
                          `${String(selectedAsset.machine_code)} marked Operational.`,
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-emerald-600 hover:bg-emerald-500 text-white"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      Finish Maint
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-1 max-h-28 overflow-y-auto">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Timestamped Asset History
                </div>
                {selectedAssetLogs.length === 0 ? (
                  <p className="text-[11px] text-slate-500">No historical events yet.</p>
                ) : (
                  selectedAssetLogs.slice(0, 4).map((ev) => (
                    <div
                      key={ev.id}
                      className="text-[11px] text-slate-300 flex items-center justify-between gap-2 bg-slate-950/60 px-2.5 py-1 rounded"
                    >
                      <span className="truncate">
                        <strong className="text-indigo-300">{ev.eventType}</strong>:{' '}
                        {ev.detail}
                      </span>
                      <span className="font-mono text-[10px] text-slate-500 shrink-0">
                        {formatShortTime(ev.occurredAt)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
        )}

        {/* ZONE 3, 4 & 5: ACTIVE BATCHES, FINISHED GOODS, PAYMENTS */}
        {isZoneShown('z_output') && (
        <div style={{ order: zoneOrderOf('z_output') }} className={`${zoneSpan('z_output')} flex flex-col gap-5`}>
          {/* Zone 3: Active Batches */}
          {isZoneShown('z3') && (
          <div style={{ order: zoneOrderOf('z3') }} className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Factory className="w-4 h-4 text-indigo-600" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  3. Active Batches &amp; Mistakes
                </h3>
              </div>
              {batchRef.mod && (
                <button
                  type="button"
                  onClick={() => onOpenModule(batchRef.mod!.id)}
                  className="text-[11px] font-medium text-indigo-600 hover:underline"
                >
                  All Batches →
                </button>
              )}
            </div>

            <div className="p-3.5 space-y-2 max-h-56 overflow-y-auto">
              {batches
                .filter((b) => b.status !== 'Completed')
                .map((b) => {
                  const isHold = b.status === 'QC_Hold';
                  // Apex: a held lot is released by QC (owner/admin), not by the floor.
                  const completeTr = isClusters
                    ? 'complete_cluster_batch'
                    : isHold
                      ? 'accept_qc'
                      : 'complete_batch';
                  const holdTr = isClusters ? 'hold_qc' : 'flag_qc_hold';
                  const batchId = String(b.batch_id);
                  const output =
                    outputDraft[batchId] ?? String(b.good_output_pcs ?? '');
                  return (
                    <div
                      key={String(b.batch_id)}
                      className={`p-2.5 rounded-xl border text-xs space-y-1.5 ${
                        isHold
                          ? 'bg-rose-50 border-rose-300'
                          : 'bg-sky-50/50 border-sky-200'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-slate-900">
                          {String(b.batch_id)} · {String(b.machine_code)}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                            isHold
                              ? 'bg-rose-600 text-white'
                              : 'bg-sky-600 text-white'
                          }`}
                        >
                          {String(b.status)}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600 flex items-center justify-between">
                        <span>
                          {describeMaterials(b)}
                        </span>
                        <span className="font-mono text-[10px] text-slate-500">
                          <Clock className="w-2.5 h-2.5 inline mr-0.5" />
                          {formatElapsedSince(b.started_at)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {canRun(batchRef.cfg, completeTr, b) && (<>
                        <input
                          type="number"
                          min="1"
                          value={output}
                          onChange={(e) =>
                            setOutputDraft((prev) => ({
                              ...prev,
                              [batchId]: e.target.value,
                            }))
                          }
                          placeholder="Good pcs"
                          aria-label={`Good pieces made in ${batchId}`}
                          className="w-20 px-2 py-1 text-[11px] border border-slate-300 rounded bg-white font-mono"
                        />
                        <button
                          type="button"
                          disabled={busyOp || !(Number(output) >= 1)}
                          onClick={() =>
                            void handleTransition(
                              batchRef.cfg,
                              b,
                              completeTr,
                              `Completed ${String(b.batch_id)}, freed ${String(
                                b.machine_code,
                              )} & added ${output} pcs to Finished Goods.`,
                              { good_output_pcs: Number(output) },
                            )
                          }
                          className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-semibold"
                        >
                          {completeTr === 'accept_qc' ? 'QC Accept & Stock FG' : 'Complete & Stock FG'}
                        </button>
                        </>)}
                        {!isHold && canRun(batchRef.cfg, holdTr, b) && (
                          <button
                            type="button"
                            disabled={busyOp}
                            onClick={() =>
                              void handleTransition(
                                batchRef.cfg,
                                b,
                                holdTr,
                                `Flagged ${String(b.batch_id)} for QC inspection.`,
                              )
                            }
                            className="px-2 py-1 rounded bg-white hover:bg-rose-100 text-rose-700 border border-rose-200 text-[10px] font-semibold"
                          >
                            Flag QC
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              {batches.filter((b) => b.status !== 'Completed').length === 0 && (
                <p className="text-xs text-slate-400 text-center py-4">
                  No active batches running. Tap below to start one!
                </p>
              )}
            </div>
          </div>
          )}

          {/* Zone 4: Finished Goods & Dispatch */}
          {isZoneShown('z4') && (
          <div style={{ order: zoneOrderOf('z4') }} className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <PackageCheck className="w-4 h-4 text-emerald-600" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  4. Finished Goods
                </h3>
              </div>
              {salesRef.mod && (
                <button
                  type="button"
                  onClick={() => onOpenModule(salesRef.mod!.id)}
                  className="text-[11px] font-medium text-indigo-600 hover:underline"
                >
                  Sales →
                </button>
              )}
            </div>

            <div className="p-3.5 space-y-2.5 max-h-64 overflow-y-auto">
              <div className="grid grid-cols-2 gap-2">
                {finishedGoods.map((fg) => (
                  <div
                    key={String(fg.fg_sku)}
                    className="p-2 rounded-lg bg-emerald-50/60 border border-emerald-200 text-[11px]"
                  >
                    <div className="font-mono font-bold text-emerald-900">
                      {String(fg.fg_sku)} · {String(fg.available_pcs)} pcs
                    </div>
                    {Number(fg.at_vendor_pcs) > 0 && (
                      <div className="text-[10px] text-amber-700">+{String(fg.at_vendor_pcs)} at vendors</div>
                    )}
                    <div className="text-slate-700 truncate">
                      {String(fg.item_name)}
                    </div>
                  </div>
                ))}
              </div>

              {salesOrders
                .filter((s) => s.status === 'Draft')
                .map((s) => {
                  const dispatchTr = isClusters
                    ? 'dispatch_cl_order'
                    : 'dispatch_order';
                  return (
                    <div
                      key={String(s.order_id)}
                      className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-mono font-semibold text-slate-800 truncate">
                          {String(s.order_id)} · {String(s.customer_name)}
                        </div>
                        <div className="text-slate-500">
                          {String(s.order_type)} · ₹
                          {Number(s.order_total_inr ?? 0).toLocaleString('en-IN')}
                        </div>
                      </div>
                      <div className="flex gap-1 shrink-0">
                        {s.status === 'Draft' && canRun(salesRef.cfg, dispatchTr, s) && (
                          <button
                            type="button"
                            disabled={busyOp}
                            onClick={() =>
                              void handleTransition(
                                salesRef.cfg,
                                s,
                                dispatchTr,
                                `Dispatched ${String(s.order_id)} & deducted FG stock.`,
                              )
                            }
                            className="px-2 py-1 rounded bg-indigo-600 text-white text-[10px] font-semibold"
                          >
                            Dispatch
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
          )}

          {/* Zone 5: Money still owed, either way */}
          {isZoneShown('z5') && (
          <div style={{ order: zoneOrderOf('z5') }} className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center gap-2">
              <Wallet className="w-4 h-4 text-amber-600" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                5. Payments Pending
              </h3>
            </div>
            <div className="p-3.5 space-y-2.5 max-h-64 overflow-y-auto">
              {pendingPayments.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-4">Nothing pending.</p>
              ) : (
                pendingPayments.map((p) => (
                  <div
                    key={p.id}
                    className={`p-2.5 rounded-xl border text-[11px] flex items-center justify-between gap-2 ${
                      p.incoming ? 'bg-slate-50 border-slate-200' : 'bg-amber-50/70 border-amber-200'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-semibold text-slate-800 truncate">
                        {p.id} · {p.party}
                      </div>
                      <div className="text-slate-500">
                        {p.incoming ? 'To collect' : 'To pay'} · {money(p.due)}
                        {p.paid > 0 ? ` (${money(p.paid)} paid)` : ''}
                      </div>
                    </div>
                    {can(p.cfg, 'can_edit') && (
                      <button
                        type="button"
                        disabled={busyOp}
                        onClick={() => void handleMarkPaid(p.cfg, p.rec, p.id)}
                        title="Record the full balance as paid"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-semibold shrink-0"
                      >
                        <CreditCard className="w-3 h-3" />
                        Mark Paid
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
          )}
        </div>
        )}
      </div>

      {/* DIRECT FRICTIONLESS ENTRY PANEL: GUIDED VISUAL TAP PAD + MULTI-LINE PAPER NOTEBOOK REGISTER */}
      {canStartBatch && (
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {entryTab === 'tap_pad' ? (
              <Hand className="w-4 h-4 text-indigo-600" />
            ) : (
              <BookOpen className="w-4 h-4 text-indigo-600" />
            )}
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Start a Batch
              </h3>
              <p className="text-[11px] text-slate-500">
                Tap fixed machine/material names directly or transcribe a shift&apos;s
                handwritten paper notes in one shot.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 bg-slate-200/70 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setEntryTab('tap_pad')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                entryTab === 'tap_pad'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Tap Pad
            </button>
            <button
              type="button"
              onClick={() => setEntryTab('notebook')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                entryTab === 'notebook'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Notebook Register
            </button>
          </div>
        </div>

        {entryTab === 'tap_pad' ? (
          <form onSubmit={handleTapSubmitBatch} className="p-5 space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Step 1: Tap Fixed Machine */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  1. Tap Ready Machine / Loom
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {readyMachines.length === 0 ? (
                    <span className="text-xs text-amber-700">
                      All machines are currently Busy or in Maintenance.
                    </span>
                  ) : (
                    readyMachines.map((m) => {
                      const code = String(m.machine_code);
                      const active = tapMachine === code;
                      return (
                        <button
                          key={code}
                          type="button"
                          onClick={() => setTapMachine(code)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-all ${
                            active
                              ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-indigo-300'
                          }`}
                        >
                          <span className="font-mono font-bold mr-1">{code}</span>
                          <span className="opacity-80">
                            {String(m.machine_name).split(' ')[0]}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Step 2: Tap Fixed Material */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  2. Tap Raw Materials (one or more)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {rawMaterials.map((rm) => {
                    const sku = String(rm.sku_code);
                    const active = sku in tapLines;
                    return (
                      <button
                        key={sku}
                        type="button"
                        onClick={() => toggleMaterial(sku)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-all ${
                          active
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-indigo-300'
                        }`}
                      >
                        <span className="font-mono font-bold mr-1">{sku}</span>
                        <span>{String(rm.material_name).split(' ').slice(0, 2).join(' ')}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step 3: Tap Target Finished Product */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  3. Tap Finished Product
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {finishedGoods.map((fg) => {
                    const sku = String(fg.fg_sku);
                    const active = tapFg === sku;
                    return (
                      <button
                        key={sku}
                        type="button"
                        onClick={() => setTapFg(sku)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-all ${
                          active
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-indigo-300'
                        }`}
                      >
                        <span className="font-mono font-bold mr-1">{sku}</span>
                        <span>{String(fg.item_name).split(' ').slice(0, 2).join(' ')}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-4">
                {tapMaterials.length === 0 && (
                  <span className="text-xs text-slate-500">
                    Tap a material to enter its quantity.
                  </span>
                )}
                {tapMaterials.map(({ material_sku, qty_kg }) => (
                  <label key={material_sku} className="flex items-center gap-1.5">
                    <span className="text-xs font-mono font-medium text-slate-600">
                      {material_sku} (kg):
                    </span>
                    <input
                      type="number"
                      step="0.5"
                      min="0.5"
                      value={qty_kg}
                      onChange={(e) =>
                        setTapLines((prev) => ({
                          ...prev,
                          [material_sku]: Number(e.target.value),
                        }))
                      }
                      className="w-20 px-2 py-1 text-xs border border-slate-300 rounded-lg font-mono"
                    />
                    {lotsOf(material_sku).length > 0 && (
                      <select
                        value={tapLots[material_sku] ?? ''}
                        onChange={(e) => setTapLots((prev) => ({ ...prev, [material_sku]: e.target.value }))}
                        aria-label={`Coil lot for ${material_sku}`}
                        className="px-2 py-1 text-xs border border-slate-300 rounded-lg font-mono bg-white"
                      >
                        <option value="">Lot: pick before completing</option>
                        {lotsOf(material_sku).map((po) => (
                          <option key={String(po.po_id)} value={String(po.po_id)}>
                            {String(po.heat_lot_no || po.po_id)} · {String(po.po_id)}
                          </option>
                        ))}
                      </select>
                    )}
                  </label>
                ))}

                {isClusters && (
                  <input
                    type="text"
                    value={tapArtisan}
                    onChange={(e) => setTapArtisan(e.target.value)}
                    placeholder="Artisan / Team Name (optional)"
                    className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                )}
              </div>

              <button
                type="submit"
                disabled={busyOp || !tapMachine || tapMaterials.length === 0}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm disabled:opacity-40"
              >
                <Play className="w-3.5 h-3.5" />
                Start Batch on {tapMachine || '...'}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleNotebookBulkSubmit} className="p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-slate-600">
                Guided fixed codes available:{' '}
                <span className="font-mono text-indigo-700">
                  {readyMachines.map((m) => String(m.machine_code)).join(', ') || 'None ready'}
                </span>{' '}
                · Materials:{' '}
                <span className="font-mono text-emerald-700">
                  {rawMaterials.map((r) => String(r.sku_code)).join(', ')}
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  setNotebookText(
                    isClusters
                      ? `LOOM-02 CFG-001 CRM-001 10kg CRM-002 2kg Satyamma Team\nPMB-01 CRM-003 CFG-003 15kg Ramulu Brass`
                      : `CH-01 FG-001 RM-001 40kg\nTR-04 FG-002 RM-002 35kg`,
                  )
                }
                className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
              >
                Insert Sample Handwritten Shift Notes
              </button>
            </div>
            <textarea
              rows={3}
              value={notebookText}
              onChange={(e) => setNotebookText(e.target.value)}
              placeholder={
                isClusters
                  ? 'One paper line per batch: LOOM-02 CFG-001 CRM-001 10kg CRM-002 2kg Satyamma Team'
                  : 'One paper line per batch: CH-01 FG-001 RM-001 40kg'
              }
              className="w-full p-3 rounded-xl bg-slate-50 border border-slate-300 font-mono text-xs focus:outline-none focus:border-indigo-500"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busyOp || !notebookText.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-40"
              >
                <BookOpen className="w-3.5 h-3.5" />
                Parse &amp; Log All Paper Lines
              </button>
            </div>
          </form>
        )}
      </div>
      )}

      {/* 3RD-PARTY VENDOR HANDOFF ROUTE (FROM PLACE -> NEXT PLACE), CALL/WHATSAPP CHECK-IN & DELAY ANALYTICS */}
      {(vendorWorksRef.cfg || vendorsRef.cfg) && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="keep-dark px-5 py-3.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <GitFork className="w-4 h-4 text-sky-400" />
              <div>
                <h3 className="text-sm font-semibold">
                  3rd-Party Vendor Handoffs (From Place → Next Place) &amp; Turnaround Analytics
                </h3>
                <p className="text-[11px] text-slate-400">
                  Separate Vendor Directory &amp; Work Logs · Log Call or free-form WhatsApp updates to eliminate blind spots
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {vendorsRef.mod && (
                <button
                  type="button"
                  onClick={() => onOpenModule(vendorsRef.mod!.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                >
                  <Users className="w-3 h-3 text-sky-400" />
                  Vendors ({vendors.length})
                </button>
              )}
              {vendorWorksRef.mod && (
                <button
                  type="button"
                  onClick={() => onOpenModule(vendorWorksRef.mod!.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                >
                  Works Table ({vendorWorks.length})
                </button>
              )}
              {can(vendorWorksRef.cfg, 'can_create') && (
                <button
                  type="button"
                  onClick={() => {
                    setNewHopBatch(String(batches[0]?.batch_id ?? ''));
                    setNewHopVendor(String(vendors[0]?.vendor_code ?? ''));
                    setShowNewHopForm((p) => !p);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-indigo-600 hover:bg-indigo-500 text-white"
                >
                  <Truck className="w-3.5 h-3.5" />
                  + Dispatch Next Handoff
                </button>
              )}
            </div>
          </div>

          {showNewHopForm && can(vendorWorksRef.cfg, 'can_create') && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newHopBatch || !newHopVendor) return;
                const qtySent = Number(newHopQty);
                if (!(Number.isInteger(qtySent) && qtySent > 0)) {
                  setActionBanner(null);
                  setActionError('Qty sent must be a whole number above 0.');
                  return;
                }
                const made = Number(
                  batches.find((b) => String(b.batch_id) === newHopBatch)?.good_output_pcs,
                );
                const sourceLeg = vendorWorks.find((w) => String(w.work_id) === newHopFromLeg);
                if (!sourceLeg && made > 0 && qtySent > made) {
                  setActionBanner(null);
                  setActionError(`Only ${made} good pcs were made in ${newHopBatch}. You can't send ${qtySent}.`);
                  return;
                }
                const fromPlace = sourceLeg ? String(sourceLeg.to_place ?? '') : newHopFrom.trim() || 'In-House Plant A';
                const vObj = vendors.find((v) => String(v.vendor_code) === newHopVendor);
                const sla = Number(vObj?.sla_hours ?? 24) || 24;
                const existingHops = vendorWorks.filter(
                  (w) => String(w.batch_ref) === newHopBatch,
                );
                // The hop belongs wherever its batch lives, not to the scope filter.
                const batchObj = batches.find((b) => String(b.batch_id) === newHopBatch);
                const tenantVal = String(
                  batchObj?.outlet_id ?? (clusterScope !== 'ALL' ? clusterScope : 'OUTLET-A'),
                );
                await runSafe(async () => {
                  await branchManager.createRecordWithAutomation(
                    vendorWorksRef.cfg!,
                    {
                      outlet_id: tenantVal,
                      batch_ref: newHopBatch,
                      hop_seq: existingHops.length + 1,
                      from_type: sourceLeg ? 'Vendor' : 'Plant',
                      prev_work_id: sourceLeg ? newHopFromLeg : '',
                      from_place: fromPlace,
                      vendor_code: newHopVendor,
                      to_place: String(vObj?.vendor_name ?? newHopVendor),
                      process_step: newHopStep,
                      assigned_to: newHopOwner.trim() || currentUser.name,
                      qty_sent_pcs: qtySent,
                      qty_returned_pcs: 0,
                      dispatched_at: new Date().toISOString(),
                      due_at: new Date(Date.now() + sla * 3600_000).toISOString(),
                      last_channel: 'In_Person',
                      last_update_note: `Dispatched from ${fromPlace} to ${String(
                        vObj?.vendor_name ?? newHopVendor,
                      )}`,
                      status: 'Dispatched',
                    },
                    modules,
                    currentUser,
                  );
                  setShowNewHopForm(false);
                  setNewHopFromLeg('');
                }, `Dispatched ${newHopBatch} from ${fromPlace} → ${String(vObj?.vendor_name ?? newHopVendor)}`);
              }}
              className="p-4 bg-indigo-50/60 border-b border-indigo-200 grid grid-cols-1 sm:grid-cols-6 gap-2.5 items-end"
            >
              <div>
                <label className="block text-[10px] font-semibold text-slate-600 mb-1">
                  Batch ID
                </label>
                <select
                  value={newHopBatch}
                  onChange={(e) => setNewHopBatch(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                >
                  {batches.map((b) => (
                    <option key={String(b.batch_id)} value={String(b.batch_id)}>
                      {String(b.batch_id)} ({String(b.machine_code)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-slate-600 mb-1">
                  From Place
                </label>
                <select
                  value={newHopFromLeg}
                  onChange={(e) => setNewHopFromLeg(e.target.value)}
                  aria-label="Pieces come from"
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg mb-1"
                >
                  <option value="">Plant (in-house)</option>
                  {vendorWorks
                    .filter((w) => String(w.batch_ref) === newHopBatch && w.status !== 'Returned')
                    .map((w) => {
                      const left =
                        Number(w.qty_sent_pcs ?? 0) - Number(w.qty_forwarded_pcs ?? 0);
                      return (
                        <option key={String(w.work_id)} value={String(w.work_id)}>
                          {String(w.to_place)} ({left} pcs there, {String(w.work_id)})
                        </option>
                      );
                    })}
                </select>
                {!newHopFromLeg && (
                  <input
                    type="text"
                    value={newHopFrom}
                    onChange={(e) => setNewHopFrom(e.target.value)}
                    aria-label="Bay or store the pieces leave from"
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                    required
                  />
                )}
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-slate-600 mb-1">
                  Next Place (3rd-Party Vendor)
                </label>
                <select
                  value={newHopVendor}
                  onChange={(e) => setNewHopVendor(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                >
                  {vendors.map((v) => (
                    <option key={String(v.vendor_code)} value={String(v.vendor_code)}>
                      {String(v.vendor_name)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-slate-600 mb-1">
                  Process Step
                </label>
                <select
                  value={newHopStep}
                  onChange={(e) => setNewHopStep(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                >
                  <option value="Zinc_Coating">Zinc Coating</option>
                  <option value="Lab_Testing">Lab Testing</option>
                  <option value="Heat_Treatment">Heat Treatment</option>
                  <option value="Surface_Passivation">Surface Passivation</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-slate-600 mb-1">
                  Qty Sent / Assigned To
                </label>
                <div className="flex gap-1">
                  <input
                    type="number"
                    min="1"
                    value={newHopQty}
                    onChange={(e) => setNewHopQty(e.target.value)}
                    className="w-20 px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-mono"
                  />
                  <input
                    type="text"
                    value={newHopOwner}
                    onChange={(e) => setNewHopOwner(e.target.value)}
                    className="flex-1 min-w-0 px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="flex gap-1.5 justify-end">
                <button
                  type="submit"
                  disabled={busyOp}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white"
                >
                  Dispatch
                </button>
                <button
                  type="button"
                  onClick={() => setShowNewHopForm(false)}
                  className="px-2.5 py-1.5 rounded-lg text-xs bg-white border border-slate-300 text-slate-600"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          <div className="p-5 grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* Multi-Hop Batch Route Cards + Call/WhatsApp Check-in */}
            <div className="xl:col-span-7 space-y-3">
              {vendorAnalytics.hopsByBatch.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
                  No 3rd-party handoffs recorded yet. Click &quot;+ Dispatch Next Handoff&quot; above.
                </div>
              ) : (
                vendorAnalytics.hopsByBatch.map((group) => (
                  <div
                    key={group.batchRef}
                    className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-slate-900">
                        Batch {group.batchRef}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {group.hops.length} handoff stage(s)
                      </span>
                    </div>

                    <div className="space-y-2">
                      {group.hops.map((hop) => {
                        const isCheckinOpen = activeWorkCheckinId === hop.workId;
                        const vObj = vendors.find(
                          (v) => String(v.vendor_code) === hop.vendorCode,
                        );
                        return (
                          <div
                            key={hop.workId}
                            className={`p-3 rounded-xl border text-xs space-y-2 ${
                              hop.isOverdue && hop.status !== 'Returned'
                                ? 'bg-rose-50/80 border-rose-300'
                                : hop.status === 'Returned'
                                  ? 'bg-emerald-50/50 border-emerald-200'
                                  : 'bg-white border-slate-200'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded keep-dark bg-slate-900 text-white">
                                  Hop {hop.hopSeq}
                                </span>
                                <span className="font-semibold text-slate-800">
                                  {hop.fromPlace}
                                </span>
                                <ArrowRight className="w-3 h-3 text-indigo-500" />
                                <span className="font-semibold text-indigo-700">
                                  {hop.toPlace}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                {hop.isOverdue && hop.status !== 'Returned' && (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-600 text-white">
                                    +{hop.overdueHours}h DELAYED
                                  </span>
                                )}
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                                  {hop.status.replace(/_/g, ' ')}
                                </span>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                              <span>
                                {hop.processStep.replace(/_/g, ' ')} · {hop.qtySent.toLocaleString()} pcs · Owner:{' '}
                                <strong>{hop.assignedTo}</strong>
                                {vObj?.phone ? ` · Tel: ${String(vObj.phone)}` : ''}
                              </span>
                              <span className="font-mono text-[10px] text-slate-500">
                                Via {hop.lastChannel}
                                {hop.actualHours > 0 ? ` · Taken: ${hop.actualHours}h` : ''}
                              </span>
                            </div>

                            {hop.lastNote && (
                              <p className="text-[11px] text-slate-700 bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-100">
                                &quot;{hop.lastNote}&quot;
                              </p>
                            )}

                            {hop.status !== 'Returned' && can(vendorWorksRef.cfg, 'can_edit') && (
                              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isCheckinOpen) {
                                      setActiveWorkCheckinId('');
                                    } else {
                                      setActiveWorkCheckinId(hop.workId);
                                      setCheckinChannel('Call');
                                      setCheckinStatus(
                                        hop.status === 'Dispatched'
                                          ? 'Vendor_Received'
                                          : hop.status === 'Vendor_Received'
                                            ? 'In_Process'
                                            : 'Ready_For_Pickup',
                                      );
                                      setCheckinNote('');
                                      setCheckinReturnedQty(String(hop.qtySent - Number(hop.raw.qty_forwarded_pcs ?? 0)));
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200"
                                >
                                  <Phone className="w-3 h-3" />
                                  Log Call / WhatsApp Update
                                </button>
                                <button
                                  type="button"
                                  disabled={busyOp}
                                  onClick={() =>
                                    void runSafe(
                                      () =>
                                        branchManager
                                          .advanceVendorWorkStage(
                                            vendorWorksRef.cfg!,
                                            hop.raw,
                                            'Returned',
                                            'Call',
                                            'Confirmed physically returned back in-house.',
                                            currentUser,
                                            hop.qtySent - Number(hop.raw.qty_forwarded_pcs ?? 0),
                                            undefined,
                                            modules,
                                          )
                                          .then(() => undefined),
                                      `Marked ${hop.workId} returned in-house`,
                                    )
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white"
                                >
                                  <CheckCircle2 className="w-3 h-3" />
                                  Mark Returned
                                </button>
                              </div>
                            )}

                            {isCheckinOpen && can(vendorWorksRef.cfg, 'can_edit') && (
                              <div className="mt-2 p-3 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setCheckinChannel('Call')}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                                      checkinChannel === 'Call'
                                        ? 'bg-sky-600 text-white border-sky-600'
                                        : 'bg-white text-slate-600 border-slate-200'
                                    }`}
                                  >
                                    <Phone className="w-3 h-3" />
                                    Phone Call
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setCheckinChannel('WhatsApp')}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                                      checkinChannel === 'WhatsApp'
                                        ? 'bg-emerald-600 text-white border-emerald-600'
                                        : 'bg-white text-slate-600 border-slate-200'
                                    }`}
                                  >
                                    <MessageCircle className="w-3 h-3" />
                                    WhatsApp Message
                                  </button>

                                  <select
                                    value={checkinStatus}
                                    onChange={(e) => setCheckinStatus(e.target.value)}
                                    className="px-2.5 py-1 text-[11px] bg-white border border-slate-300 rounded-lg font-medium"
                                  >
                                    <option value="Vendor_Received">Vendor Received</option>
                                    <option value="In_Process">In Process (Coating / Testing)</option>
                                    <option value="Ready_For_Pickup">Ready for Pickup</option>
                                    <option value="Returned">Returned In-House</option>
                                    <option value="Delayed_Issue">Delayed / Defect Issue</option>
                                  </select>

                                  {checkinStatus === 'Returned' && (
                                    <input
                                      type="number"
                                      min="0"
                                      value={checkinReturnedQty}
                                      onChange={(e) => setCheckinReturnedQty(e.target.value)}
                                      placeholder="Qty returned"
                                      className="w-24 px-2 py-1 text-[11px] bg-white border border-slate-300 rounded-lg font-mono"
                                    />
                                  )}
                                </div>
                                <div className="flex gap-2">
                                  <input
                                    type="text"
                                    value={checkinNote}
                                    onChange={(e) => setCheckinNote(e.target.value)}
                                    placeholder="Type call outcome or paste vendor WhatsApp message (any free-form text)..."
                                    className="flex-1 px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                                  />
                                  <button
                                    type="button"
                                    disabled={busyOp}
                                    onClick={() =>
                                      void runSafe(async () => {
                                        // Blank means "all came back"; 0 is a real answer (all scrapped).
                                        const held = hop.qtySent - Number(hop.raw.qty_forwarded_pcs ?? 0);
                                        const returned =
                                          checkinReturnedQty.trim() === ''
                                            ? held
                                            : Number(checkinReturnedQty);
                                        if (
                                          checkinStatus === 'Returned' &&
                                          !(Number.isInteger(returned) && returned >= 0 && returned <= held)
                                        ) {
                                          throw new Error(
                                            `Returned qty must be a whole number from 0 to ${held}.`,
                                          );
                                        }
                                        await branchManager.advanceVendorWorkStage(
                                          vendorWorksRef.cfg!,
                                          hop.raw,
                                          checkinStatus,
                                          checkinChannel,
                                          checkinNote || `${checkinChannel} update -> ${checkinStatus}`,
                                          currentUser,
                                          checkinStatus === 'Returned' ? returned : undefined,
                                          undefined,
                                          modules,
                                        );
                                        setActiveWorkCheckinId('');
                                      }, `Logged ${checkinChannel} check-in on ${hop.workId} (${checkinStatus})`)
                                    }
                                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white"
                                  >
                                    Save Update
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Right: Vendor SLA & Delay Leaderboard */}
            <div className="xl:col-span-5 space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Who Delayed &amp; Turnaround Time by 3rd-Party Vendor
              </h4>
              <div className="space-y-2.5">
                {vendorAnalytics.vendorStats.map((vs) => (
                  <div
                    key={vs.vendorCode}
                    className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
                      vs.delayedWorks > 0
                        ? 'bg-rose-50/60 border-rose-200'
                        : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {vs.vendorName}
                      </span>
                      <span
                        className={`font-mono text-[11px] font-bold px-2 py-0.5 rounded-full ${
                          vs.delayedWorks > 0
                            ? 'bg-rose-600 text-white'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {vs.onTimePct}% On-Time
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                      <span>
                        SLA: <strong>{vs.slaHours}h</strong> · Avg Taken:{' '}
                        <strong>
                          {vs.avgActualHours > 0 ? `${vs.avgActualHours}h` : 'Pending'}
                        </strong>
                      </span>
                      <span>
                        Jobs: <strong>{vs.totalWorks}</strong> · Delayed:{' '}
                        <strong className={vs.delayedWorks > 0 ? 'text-rose-700' : ''}>
                          {vs.delayedWorks}
                          {vs.totalDelayHours > 0 ? ` (+${vs.totalDelayHours}h)` : ''}
                        </strong>
                      </span>
                    </div>
                    <div className="text-[10px] font-mono text-slate-500">
                      {vs.specialty.replace(/_/g, ' ')} · Contact: {vs.phone}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODULAR TASK BREAKDOWN & LIVE COMMENT CENTER */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {anySteps && (
        <div className="xl:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex flex-col">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ListChecks className="w-4 h-4 text-indigo-600" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Modular Task Breakdown ({workflowPhases.length})
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setOnlyMyTasks((p) => !p)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                onlyMyTasks
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {onlyMyTasks ? 'Showing My Tasks' : 'Filter: My Tasks'}
            </button>
          </div>
          <div className="p-3.5 space-y-2 max-h-80 overflow-y-auto">
            {workflowPhases.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-6">
                No assigned workflow stages match your filter. Admins can customize steps in Workspace Settings.
              </p>
            ) : (
              workflowPhases.map((step, idx) => (
                <div
                  key={`${step.modId}-${step.id}-${idx}`}
                  className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 flex items-start justify-between gap-3 text-xs"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800">
                        Step {step.order}
                      </span>
                      <span className="font-semibold text-slate-900 truncate">
                        {step.placeName}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600">{step.taskTitle}</p>
                    <div className="text-[10px] text-slate-500">
                      Assigned to <strong className="text-slate-700">{step.assignedTo}</strong> · Target {step.targetHours}h
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenModule(step.modId)}
                    className="px-2 py-1 rounded-lg text-[10px] font-semibold bg-white border border-slate-300 hover:border-indigo-400 text-indigo-700 shrink-0"
                  >
                    Enter Piece
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
        )}

        <div className={anySteps ? 'xl:col-span-7' : 'xl:col-span-12'}>
          <CommentCenter
            comments={
              clusterScope === 'ALL'
                ? comments
                : comments.filter((c) => !c.tenantId || c.tenantId === clusterScope)
            }
            recordChoices={[
              ...vendorAnalytics.allHops.map((h) => ({
                id: h.workId,
                label: `${h.workId} (${h.toPlace})`,
                batchId: h.batchRef,
                vendorCode: h.vendorCode,
              })),
              ...batches.slice(0, 6).map((b) => ({
                id: String(b.batch_id),
                label: `${String(b.batch_id)} (${String(b.machine_code)})`,
                batchId: String(b.batch_id),
              })),
            ]}
            onPostComment={async (payload) => {
              // A note belongs to the tenant of the batch / handoff it is about.
              const target =
                vendorAnalytics.allHops.find((h) => h.workId === payload.recordId)?.raw ??
                batches.find((b) => String(b.batch_id) === payload.recordId);
              const tenantId = String(
                target?.cluster_id ?? target?.outlet_id ??
                  (currentUser.outletId !== 'HQ' ? currentUser.outletId : ''),
              );
              await branchManager.addComment({
                companyId: currentUser.companyId,
                tenantId: tenantId || undefined,
                moduleId: payload.vendorCode
                  ? (vendorWorksRef.mod?.id ?? 'vendor_works')
                  : (batchRef.mod?.id ?? 'daily_batch_log'),
                recordId: payload.recordId,
                batchId: payload.batchId,
                vendorCode: payload.vendorCode,
                channel: payload.channel,
                author: currentUser.name,
                authorRole: currentUser.role,
                message: payload.message,
                severity: payload.severity,
              });
              await loadAll();
            }}
          />
        </div>
      </div>
    </div>
  );
};

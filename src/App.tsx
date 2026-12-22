import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Code2,
  Database,
  GitBranch,
  Layers,
  Settings,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { AccountSwitcherButton, AuthLoginScreen } from './components/AuthGate';
import { BranchInspector } from './components/BranchInspector';
import { ControlTower } from './components/ControlTower';
import { Dashboard } from './components/Dashboard';
import { DataTable } from './components/DataTable';
import { DiagnosticHistoryView } from './components/DiagnosticHistoryView';
import { DynamicForm } from './components/DynamicForm';
import { GovernanceQueue } from './components/GovernanceQueue';
import { ImportExportHub } from './components/ImportExportHub';
import { KpiStrip } from './components/KpiStrip';
import { NewModuleModal } from './components/NewModuleModal';
import { OmdEditor } from './components/OmdEditor';
import { QuickJumpBar, QuickJumpTarget } from './components/QuickJumpBar';
import { NavSection, Sidebar } from './components/Sidebar';
import { SubPagesWorkspace } from './components/SubPagesWorkspace';
import { VisualDbFlow } from './components/VisualDbFlow';
import { WorkspaceSettingsModal } from './components/WorkspaceSettingsModal';
import { branchManager, SaveExecutionResult } from './db/branchManager';
import { ensureDemoSeeded } from './db/seedData';
import { RecordData } from './omd/evaluator';
import { parseOmd } from './omd/parser';
import {
  CompanyBranding,
  DashboardLayoutConfig,
  GovernanceRequest,
  OmdConfig,
  OmdModuleRecord,
  WorkflowPhaseTemplate,
  WorkflowTransition,
} from './omd/types';
import { DEMO_USERS, DemoUser } from './types/auth';
import { exportModuleData } from './utils/tallyExport';

type ModuleTab = 'operations' | 'source' | 'inspector';

export function App() {
  const [currentUser, setCurrentUser] = useState<DemoUser | null>(() => {
    try {
      const savedId = sessionStorage.getItem('omd_demo_user_id');
      return savedId ? DEMO_USERS.find((u) => u.id === savedId) ?? null : null;
    } catch {
      return null;
    }
  });

  const [modules, setModules] = useState<OmdModuleRecord[]>([]);
  const [governanceRequests, setGovernanceRequests] = useState<GovernanceRequest[]>([]);
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [activeModuleId, setActiveModuleId] = useState<string>('');
  const [moduleTab, setModuleTab] = useState<ModuleTab>('operations');

  const [records, setRecords] = useState<RecordData[]>([]);
  const [editingRecord, setEditingRecord] = useState<RecordData | null>(null);
  const [clonedDraft, setClonedDraft] = useState<RecordData | null>(null);
  const [tableSearchOverride, setTableSearchOverride] = useState<string>('');
  const [isInitializing, setIsInitializing] = useState(true);
  const [loadingScreen, setLoadingScreen] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [isNewModalOpen, setIsNewModalOpen] = useState(false);
  const [branding, setBranding] = useState<CompanyBranding | null>(null);
  const [dashboardLayout, setDashboardLayout] = useState<DashboardLayoutConfig | null>(
    null,
  );
  const [settingsModal, setSettingsModal] = useState<{
    open: boolean;
    tab: 'workspace' | 'branding';
    moduleId?: string;
  }>({ open: false, tab: 'workspace' });
  const [banner, setBanner] = useState<{
    title: string;
    details: string[];
  } | null>(null);

  const refreshCatalogForUser = useCallback(async (user: DemoUser | null) => {
    await ensureDemoSeeded(false);
    if (!user) return;
    const [compMods, reqs, brand, layout] = await Promise.all([
      branchManager.getAllModules(user.companyId),
      branchManager.getGovernanceRequests(user.companyId),
      branchManager.getCompanyBranding(user.companyId),
      branchManager.getDashboardLayout(user.companyId),
    ]);
    setModules(compMods);
    setGovernanceRequests(reqs);
    setBranding(brand);
    setDashboardLayout(layout);
    setActiveModuleId((prev) =>
      compMods.some((m) => m.id === prev) ? prev : (compMods[0]?.id ?? ''),
    );
  }, []);

  useEffect(() => {
    let mounted = true;
    const init = async () => {
      setIsInitializing(true);
      try {
        await refreshCatalogForUser(currentUser);
      } finally {
        if (mounted) setIsInitializing(false);
      }
    };
    void init();
    return () => {
      mounted = false;
    };
  }, [currentUser, refreshCatalogForUser]);

  const handleLogin = (user: DemoUser) => {
    setCurrentUser(user);
    try {
      sessionStorage.setItem('omd_demo_user_id', user.id);
    } catch {
      // ignore storage errors
    }
    setActiveSection('dashboard');
    setBanner(null);
    setEditingRecord(null);
    setClonedDraft(null);
  };

  const handleSignOut = () => {
    setCurrentUser(null);
    try {
      sessionStorage.removeItem('omd_demo_user_id');
    } catch {
      // ignore
    }
  };

  const activeModule = useMemo(
    () => modules.find((m) => m.id === activeModuleId) ?? modules[0] ?? null,
    [modules, activeModuleId],
  );

  const parsedActive = useMemo(() => {
    if (!activeModule) return null;
    return parseOmd(activeModule.source);
  }, [activeModule]);

  const mountActiveModuleBranch = useCallback(async () => {
    if (activeSection !== 'module' || !currentUser || !parsedActive || !parsedActive.ok) {
      setRecords([]);
      return;
    }
    if (!parsedActive.config.access.screen_view.includes(currentUser.role)) {
      setRecords([]);
      return;
    }
    setLoadingScreen(true);
    try {
      const loaded = await branchManager.mountScreenBranch(
        parsedActive.config,
        currentUser,
      );
      setRecords(loaded);
    } finally {
      setLoadingScreen(false);
    }
  }, [activeSection, currentUser, parsedActive]);

  useEffect(() => {
    setEditingRecord(null);
    setClonedDraft(null);
    setBanner(null);
    void mountActiveModuleBranch();
  }, [mountActiveModuleBranch]);

  // Prevent blank screen if active user lacks access to current module after role switch
  useEffect(() => {
    if (
      activeSection === 'module' &&
      currentUser &&
      parsedActive?.ok &&
      !parsedActive.config.access.screen_view.includes(currentUser.role)
    ) {
      setActiveSection('dashboard');
    }
  }, [activeSection, currentUser, parsedActive]);

  const quickJumpTargets: QuickJumpTarget[] = useMemo(() => {
    const base: QuickJumpTarget[] = [
      {
        code: 'DB',
        label: 'Command Center',
        subtitle: 'Editable cross-branch KPIs & alerts',
        section: 'dashboard',
      },
      {
        code: 'CT',
        label: '2D Control Tower',
        subtitle: 'Visual floor map, Tap Pad & Notebook',
        section: 'control_tower',
      },
      {
        code: 'VF',
        label: 'Visual Data Flow',
        subtitle: 'Inspect & edit database links visually',
        section: 'visual_db',
      },
      {
        code: 'IE',
        label: 'Excel-to-.omd & Tally',
        subtitle: 'Generate .omd from Excel or export Tally XML',
        section: 'import_export',
      },
      {
        code: 'LG',
        label: 'Change & Asset Logs',
        subtitle: 'Static snapshot ledger & machine timeline',
        section: 'logs',
      },
    ];

    if (currentUser && ['admin', 'owner'].includes(currentUser.role)) {
      base.push({
        code: 'GV',
        label: 'Change Approvals',
        subtitle: 'Pending @governance requests',
        section: 'governance',
      });
    }

    // Zero-leak: only include modules user can actually view
    for (const mod of modules) {
      const parsed = parseOmd(mod.source);
      if (!parsed.ok) continue;
      if (currentUser && !parsed.config.access.screen_view.includes(currentUser.role)) {
        continue;
      }
      const code = parsed.config.meta?.code ?? mod.title.slice(0, 2).toUpperCase();
      const title = parsed.config.meta?.title ?? mod.title;
      base.push({
        code,
        label: title,
        subtitle: `${mod.filename} · ${parsed.config.database.branch}`,
        section: 'module',
        moduleId: mod.id,
      });
    }
    return base;
  }, [modules, currentUser]);

  const formatSaveBanner = (
    config: OmdConfig,
    result: SaveExecutionResult,
  ): { title: string; details: string[] } => {
    const pk = String(result.savedRecord[config.database.primary_key] ?? '');
    const details: string[] = [];
    if (result.appliedRules.length > 0) {
      details.push(`before_save rule: ${result.appliedRules.join(' • ')}`);
    }
    if (result.executedTriggers.length > 0) {
      details.push(`Cross-branch triggers: ${result.executedTriggers.join(' • ')}`);
    }
    return {
      title: `Saved record ${pk} in isolated branch ${config.database.branch}`,
      details,
    };
  };

  const handleSubmitRecord = async (
    draft: RecordData,
    isEdit: boolean,
    governanceReason?: string,
    staticChangeReason?: string,
  ) => {
    if (!currentUser || !activeModule || !parsedActive || !parsedActive.ok) return;
    const config = parsedActive.config;

    if (isEdit && editingRecord && governanceReason !== undefined) {
      const req = await branchManager.submitGovernanceChangeRequest(
        activeModule,
        config,
        editingRecord,
        draft,
        governanceReason,
        currentUser,
      );
      setEditingRecord(null);
      setGovernanceRequests(
        await branchManager.getGovernanceRequests(currentUser.companyId),
      );
      setBanner({
        title: `Submitted @governance Change Request ${req.id} for ${req.recordId}`,
        details: [
          `Pending approval by [${config.governance?.approver_roles.join(', ')}]`,
        ],
      });
      return;
    }

    const result = isEdit
      ? await branchManager.updateRecordWithAutomation(
          config,
          draft,
          currentUser,
          staticChangeReason,
          activeModule.id,
          modules,
        )
      : await branchManager.createRecordWithAutomation(
          config,
          draft,
          modules,
          currentUser,
        );

    setEditingRecord(null);
    setClonedDraft(null);
    const refreshed = await branchManager.mountScreenBranch(config, currentUser);
    setRecords(refreshed);
    setBanner(formatSaveBanner(config, result));
  };

  const handleWorkflowTransition = async (
    record: RecordData,
    transition: WorkflowTransition,
  ) => {
    if (!currentUser || !parsedActive || !parsedActive.ok) return;
    const config = parsedActive.config;
    const values: Record<string, unknown> = {};
    for (const name of transition.requires ?? []) {
      const label = config.schema.find((f) => f.name === name)?.label ?? name;
      const answer = window.prompt(label, String(record[name] ?? ''));
      if (answer === null) return;
      values[name] = answer.trim();
    }
    let res;
    try {
      res = await branchManager.executeWorkflowTransition(
        config,
        record,
        transition,
        modules,
        currentUser,
        values,
      );
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Transition failed');
      return;
    }
    const refreshed = await branchManager.mountScreenBranch(config, currentUser);
    setRecords(refreshed);
    setBanner({
      title: `Workflow transition "${transition.label}" → ${String(
        res.savedRecord[config.workflow?.state_field ?? 'status'],
      )}`,
      details: [...res.appliedRules, ...res.executedTriggers],
    });
  };

  const handleMarkRecordPaid = async (record: RecordData) => {
    if (!currentUser || !parsedActive || !parsedActive.ok) return;
    const config = parsedActive.config;
    const pkVal = String(record[config.database.primary_key] ?? '');
    if (!pkVal) return;
    try {
      const res = await branchManager.markRecordPaid(config, record, currentUser);
      setBanner({
        title: `Marked ${pkVal} as Paid`,
        details: [`Settled at ${String(res.savedRecord.paid_at ?? '')}`],
      });
    } catch (err) {
      setBanner({
        title: `Could not mark ${pkVal} as Paid`,
        details: [err instanceof Error ? err.message : 'Operation failed'],
      });
    }
    setRecords(await branchManager.mountScreenBranch(config, currentUser));
  };

  const handleDeleteRecord = async (pkValue: string) => {
    if (!currentUser || !parsedActive || !parsedActive.ok) return;
    await branchManager.deleteRecord(parsedActive.config, pkValue, currentUser);
    const refreshed = await branchManager.mountScreenBranch(
      parsedActive.config,
      currentUser,
    );
    setRecords(refreshed);
  };

  const handleSaveModuleSource = async (updatedSource: string) => {
    if (!activeModule || !currentUser) return;
    const parsed = parseOmd(updatedSource);
    if (!parsed.ok) return;
    const updatedMod: OmdModuleRecord = {
      ...activeModule,
      title: parsed.config.meta?.title ?? activeModule.title,
      description: parsed.config.meta?.description ?? activeModule.description,
      source: updatedSource,
      updatedAt: new Date().toISOString(),
    };
    await branchManager.saveModule(updatedMod, parsed.config);
    await refreshCatalogForUser(currentUser);
    if (activeSection === 'module') {
      const refreshed = await branchManager.mountScreenBranch(
        parsed.config,
        currentUser,
      );
      setRecords(refreshed);
    }
  };

  const handleSaveVisualFlowConfig = async (
    moduleId: string,
    newSource: string,
    newConfig: OmdConfig,
  ) => {
    if (!currentUser) return;
    const mod = modules.find((m) => m.id === moduleId);
    if (!mod) return;
    const updatedMod: OmdModuleRecord = {
      ...mod,
      source: newSource,
      updatedAt: new Date().toISOString(),
    };
    await branchManager.saveModule(updatedMod, newConfig);
    await refreshCatalogForUser(currentUser);
    setBanner({
      title: `Visual DB flow updated & compiled to ${mod.filename}`,
      details: [
        `Branch ${newConfig.database.branch} synced (schema v${
          newConfig.meta?.schema_version ?? 1
        })`,
      ],
    });
  };

  const handleCreateNewModule = async (payload: {
    title: string;
    filename: string;
    source: string;
    config: OmdConfig;
  }) => {
    if (!currentUser) return;
    const id = `${payload.filename.replace(/\.omd$/i, '')}_${Date.now().toString(36)}`;
    const newMod: OmdModuleRecord = {
      id,
      companyId: currentUser.companyId,
      filename: payload.filename,
      title: payload.title,
      description:
        payload.config.meta?.description ??
        `Custom .omd module (${payload.config.database.branch}.${payload.config.database.store})`,
      source: payload.source,
      updatedAt: new Date().toISOString(),
    };
    await branchManager.saveModule(newMod, payload.config);
    await refreshCatalogForUser(currentUser);
    setActiveModuleId(id);
    setActiveSection('module');
    setModuleTab('operations');
  };

  const handleProvisionMigratedModule = async (payload: {
    title: string;
    filename: string;
    source: string;
    config: OmdConfig;
    rows: Record<string, unknown>[];
  }) => {
    if (!currentUser) return;
    const id = `${payload.filename.replace(/\.omd$/i, '')}_${Date.now().toString(36)}`;
    const newMod: OmdModuleRecord = {
      id,
      companyId: currentUser.companyId,
      filename: payload.filename,
      title: payload.title,
      description: payload.config.meta?.description,
      source: payload.source,
      updatedAt: new Date().toISOString(),
    };
    await branchManager.saveModule(newMod, payload.config);
    await branchManager.bulkImportRecords(payload.config, payload.rows, currentUser);
    await refreshCatalogForUser(currentUser);
    setActiveModuleId(id);
  };

  const handleResolveGovernance = async (
    id: string,
    decision: 'approved' | 'rejected',
  ) => {
    if (!currentUser) return;
    await branchManager.resolveGovernanceRequest(id, decision, currentUser, modules);
    setGovernanceRequests(
      await branchManager.getGovernanceRequests(currentUser.companyId),
    );
    if (activeSection === 'module' && parsedActive && parsedActive.ok) {
      const refreshed = await branchManager.mountScreenBranch(
        parsedActive.config,
        currentUser,
      );
      setRecords(refreshed);
    }
  };

  const handleResetDemo = async () => {
    setIsResetting(true);
    try {
      await ensureDemoSeeded(true);
      await refreshCatalogForUser(currentUser);
      setEditingRecord(null);
      setClonedDraft(null);
      setBanner(null);
      if (activeSection === 'module' && currentUser && activeModule) {
        const parsed = parseOmd(activeModule.source);
        if (parsed.ok) {
          const loaded = await branchManager.mountScreenBranch(
            parsed.config,
            currentUser,
          );
          setRecords(loaded);
        }
      }
    } finally {
      setIsResetting(false);
    }
  };

  if (isInitializing) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-center space-y-2">
          <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center mx-auto animate-pulse">
            <Database className="w-5 h-5" />
          </div>
          <p className="text-sm font-medium text-slate-700">
            Initializing isolated child-branch IndexedDB stores...
          </p>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return <AuthLoginScreen onLogin={handleLogin} />;
  }

  const config = parsedActive && parsedActive.ok ? parsedActive.config : null;
  const canViewScreen = config
    ? config.access.screen_view.includes(currentUser.role)
    : false;
  const pendingGovCount = governanceRequests.filter(
    (r) => r.status === 'pending',
  ).length;

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      <Sidebar
        currentUser={currentUser}
        modules={modules}
        activeSection={activeSection}
        activeModuleId={activeModule?.id ?? ''}
        pendingGovernanceCount={pendingGovCount}
        branding={branding}
        onSelectSection={(sec, modId) => {
          setActiveSection(sec);
          if (modId) {
            setActiveModuleId(modId);
            setModuleTab('operations');
            setTableSearchOverride('');
          }
          setBanner(null);
        }}
        onOpenNewModule={() => setIsNewModalOpen(true)}
        onOpenWorkspaceSettings={(modId) =>
          setSettingsModal({ open: true, tab: 'workspace', moduleId: modId })
        }
        onOpenBrandingSettings={() =>
          setSettingsModal({ open: true, tab: 'branding', moduleId: activeModule?.id })
        }
        onResetDemo={handleResetDemo}
        isResetting={isResetting}
      />

      <main className="flex-1 min-w-0 flex flex-col">
        {/* Global Top Header */}
        <header className="bg-white border-b border-slate-200 px-6 py-3 sticky top-0 z-20">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
            <QuickJumpBar
              targets={quickJumpTargets}
              onSelectTarget={(target, filterQuery) => {
                setActiveSection(target.section);
                if (target.moduleId) {
                  setActiveModuleId(target.moduleId);
                  setModuleTab('operations');
                  setTableSearchOverride(filterQuery ?? '');
                }
              }}
            />

            <div className="flex items-center gap-3">
              {activeSection === 'module' && config && canViewScreen && (
                <div className="hidden xl:flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setModuleTab('operations')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                      moduleTab === 'operations'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5" />
                    Workspace
                  </button>
                  {currentUser.canConfigureSystem && (
                    <button
                      type="button"
                      onClick={() => setModuleTab('source')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                        moduleTab === 'source'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Code2 className="w-3.5 h-3.5" />
                      .omd Studio
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setModuleTab('inspector')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                      moduleTab === 'inspector'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Activity className="w-3.5 h-3.5" />
                    DB Inspector
                  </button>
                </div>
              )}

              <AccountSwitcherButton
                currentUser={currentUser}
                onSwitchUser={handleLogin}
                onSignOut={handleSignOut}
              />
            </div>
          </div>

          {activeSection === 'module' && activeModule && canViewScreen && (
            <div className="max-w-7xl mx-auto mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 flex-wrap">
                {config?.meta?.code && (
                  <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-slate-900 text-white">
                    {config.meta.code}
                  </span>
                )}
                <h2 className="text-base font-semibold text-slate-900">
                  {config?.meta?.title ?? activeModule.title}
                </h2>
                {currentUser.canConfigureSystem && (
                  <button
                    type="button"
                    onClick={() =>
                      setSettingsModal({
                        open: true,
                        tab: 'workspace',
                        moduleId: activeModule.id,
                      })
                    }
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200"
                    title="Edit workspace title, subtitle, logo, shortcut, workflow steps or delete"
                  >
                    <Settings className="w-3 h-3" />
                    Settings / Delete
                  </button>
                )}
                {config && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                    <GitBranch className="w-3 h-3" />
                    {config.database.branch}
                  </span>
                )}
                {config?.tenancy?.mode === 'strict_wall' && (
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                    @tenancy:{' '}
                    {config.tenancy.parent_rollup_roles.includes(currentUser.role)
                      ? 'All Outlets (Rollup)'
                      : `${currentUser.outletId} (Strict Write Wall)`}
                  </span>
                )}
              </div>

              <div className="flex xl:hidden items-center gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200">
                <button
                  type="button"
                  onClick={() => setModuleTab('operations')}
                  className={`px-2.5 py-1 rounded text-xs font-medium ${
                    moduleTab === 'operations' ? 'bg-white shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Workspace
                </button>
                {currentUser.canConfigureSystem && (
                  <button
                    type="button"
                    onClick={() => setModuleTab('source')}
                    className={`px-2.5 py-1 rounded text-xs font-medium ${
                      moduleTab === 'source' ? 'bg-white shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    .omd
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setModuleTab('inspector')}
                  className={`px-2.5 py-1 rounded text-xs font-medium ${
                    moduleTab === 'inspector' ? 'bg-white shadow-xs' : 'text-slate-600'
                  }`}
                >
                  DB
                </button>
              </div>
            </div>
          )}
        </header>

        {/* Main Body */}
        <div className="flex-1 px-6 py-6">
          <div className="max-w-7xl mx-auto space-y-6">
            {banner && (
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 text-xs text-emerald-900">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-semibold">{banner.title}</p>
                    {banner.details.map((d, idx) => (
                      <p key={idx} className="flex items-center gap-1.5 text-emerald-800">
                        <Sparkles className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span>{d}</span>
                      </p>
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setBanner(null)}
                  className="text-emerald-700 hover:text-emerald-950 p-1"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {activeSection === 'dashboard' && (
              <Dashboard
                currentUser={currentUser}
                modules={modules}
                governanceRequests={governanceRequests}
                branding={branding}
                onNavigate={(sec, modId) => {
                  setActiveSection(sec);
                  if (modId) {
                    setActiveModuleId(modId);
                    setModuleTab('operations');
                  }
                }}
                onResolveGovernance={handleResolveGovernance}
              />
            )}

            {activeSection === 'control_tower' && (
              <ControlTower
                currentUser={currentUser}
                modules={modules}
                onOpenModule={(modId) => {
                  setActiveModuleId(modId);
                  setActiveSection('module');
                  setModuleTab('operations');
                }}
              />
            )}

            {activeSection === 'logs' && (
              <DiagnosticHistoryView currentUser={currentUser} />
            )}

            {activeSection === 'visual_db' && (
              <VisualDbFlow
                currentUser={currentUser}
                modules={modules}
                onSaveModuleConfig={handleSaveVisualFlowConfig}
                onJumpToModule={(modId) => {
                  setActiveModuleId(modId);
                  setActiveSection('module');
                  setModuleTab('operations');
                }}
              />
            )}

            {activeSection === 'import_export' && (
              <ImportExportHub
                currentUser={currentUser}
                modules={modules}
                onImportComplete={(modId) => {
                  setActiveModuleId(modId);
                }}
                onProvisionMigratedModule={handleProvisionMigratedModule}
              />
            )}

            {activeSection === 'governance' && (
              <GovernanceQueue
                currentUser={currentUser}
                requests={governanceRequests}
                onResolve={handleResolveGovernance}
              />
            )}

            {activeSection === 'module' &&
              moduleTab === 'operations' &&
              config &&
              canViewScreen && (
                <>
                  {loadingScreen ? (
                    <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-xs text-slate-500">
                      Mounting isolated branch{' '}
                      <code className="font-mono">{config.database.branch}</code>...
                    </div>
                  ) : config.sub_pages && activeModule ? (
                    <SubPagesWorkspace
                      parentModule={activeModule}
                      parentConfig={config}
                      allModules={modules}
                      currentUser={currentUser}
                      pages={records}
                      onRefreshParent={mountActiveModuleBranch}
                      onModulesUpdated={() => refreshCatalogForUser(currentUser)}
                    />
                  ) : (
                    <>
                      <KpiStrip views={config.views} records={records} />
                      <DynamicForm
                        config={config}
                        currentUser={currentUser}
                        existingRecords={records}
                        editingRecord={editingRecord}
                        clonedDraft={clonedDraft}
                        onCancelEdit={() => {
                          setEditingRecord(null);
                          setClonedDraft(null);
                        }}
                        onSubmitRecord={handleSubmitRecord}
                      />
                      <DataTable
                        config={config}
                        currentUser={currentUser}
                        records={records}
                        initialSearch={tableSearchOverride}
                        onEditRecord={(rec) => {
                          setEditingRecord(rec);
                          setClonedDraft(null);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        onCloneRecord={(rec) => {
                          const clone = { ...rec };
                          delete clone[config.database.primary_key];
                          delete clone._sla_started_at;
                          delete clone._updated_at_ms;
                          if (config.workflow?.initial) {
                            clone[config.workflow.state_field] = config.workflow.initial;
                          }
                          setEditingRecord(null);
                          setClonedDraft(clone);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        onDeleteRecord={(pkVal) => void handleDeleteRecord(pkVal)}
                        onWorkflowTransition={(rec, tr) =>
                          void handleWorkflowTransition(rec, tr)
                        }
                        onMarkPaid={
                          config.schema.some((f) => f.name === 'payment_status') &&
                          config.access.can_edit.includes(currentUser.role)
                            ? (rec) => void handleMarkRecordPaid(rec)
                            : undefined
                        }
                        onExport={(fmt) => exportModuleData(config, records, fmt)}
                      />
                    </>
                  )}
                </>
              )}

            {activeSection === 'module' &&
              moduleTab === 'operations' &&
              parsedActive &&
              !parsedActive.ok && (
                <div className="bg-rose-50 border border-rose-200 rounded-xl p-6 text-rose-900 space-y-2">
                  <div className="flex items-center gap-2 font-semibold text-sm">
                    <ShieldAlert className="w-4 h-4 text-rose-600" />
                    Module .omd has syntax errors
                  </div>
                  <p className="text-xs">
                    Switch to <strong>.omd Studio</strong> to fix line{' '}
                    {parsedActive.errors[0]?.line}.
                  </p>
                </div>
              )}

            {activeSection === 'module' &&
              moduleTab === 'source' &&
              activeModule &&
              currentUser.canConfigureSystem && (
                <OmdEditor
                  moduleRecord={activeModule}
                  onSaveSource={handleSaveModuleSource}
                />
              )}

            {activeSection === 'module' && moduleTab === 'inspector' && (
              <BranchInspector activeBranch={config?.database.branch ?? null} />
            )}
          </div>
        </div>
      </main>

      <NewModuleModal
        isOpen={isNewModalOpen}
        onClose={() => setIsNewModalOpen(false)}
        onCreate={handleCreateNewModule}
      />

      {branding && (
        <WorkspaceSettingsModal
          isOpen={settingsModal.open}
          initialTab={settingsModal.tab}
          moduleRecord={
            modules.find((m) => m.id === settingsModal.moduleId) ?? activeModule ?? null
          }
          branding={branding}
          initialPhases={
            dashboardLayout?.workflowBreakdowns?.[
              settingsModal.moduleId ?? activeModule?.id ?? ''
            ] ?? []
          }
          onClose={() => setSettingsModal((prev) => ({ ...prev, open: false }))}
          onSaveWorkspace={async (
            modId: string,
            nextTitle: string,
            nextDesc: string,
            updatedSource: string,
            updatedConfig: OmdConfig,
            phases: WorkflowPhaseTemplate[],
          ) => {
            const target = modules.find((m) => m.id === modId);
            if (!target) return;
            const updatedMod: OmdModuleRecord = {
              ...target,
              title: nextTitle,
              description: nextDesc,
              source: updatedSource,
              updatedAt: new Date().toISOString(),
            };
            await branchManager.saveModule(updatedMod, updatedConfig);
            // Re-read: the Control Tower / Command Center may have saved layout changes since login.
            const curLayout = await branchManager.getDashboardLayout(currentUser.companyId);
            const nextLayout: DashboardLayoutConfig = {
              ...curLayout,
              workflowBreakdowns: {
                ...(curLayout.workflowBreakdowns ?? {}),
                [modId]: phases,
              },
            };
            await branchManager.saveDashboardLayout(nextLayout);
            await refreshCatalogForUser(currentUser);
            setBanner({
              title: `Updated workspace "${nextTitle}" (${updatedConfig.meta?.code ?? ''})`,
              details: [
                `${phases.length} modular workflow step(s) saved`,
              ],
            });
          }}
          onDeleteWorkspace={async (modId: string, wipeBranchDb: boolean) => {
            const target = modules.find((m) => m.id === modId);
            if (!target) return;
            await branchManager.deleteWorkspace(target, wipeBranchDb);
            await refreshCatalogForUser(currentUser);
            if (activeModuleId === modId) {
              setActiveSection('dashboard');
            }
            setBanner({
              title: `Deleted workspace "${target.title}"`,
              details: [
                wipeBranchDb
                  ? 'Removed module and deleted its isolated IndexedDB branch'
                  : 'Removed workspace from navigation',
              ],
            });
          }}
          onSaveBranding={async (nextBranding: CompanyBranding) => {
            await branchManager.saveCompanyBranding(nextBranding);
            setBranding(nextBranding);
            setBanner({
              title: `Updated company branding: ${nextBranding.name} (${nextBranding.badge})`,
              details: [nextBranding.tagline || 'Applied across navigation & Command Center'],
            });
          }}
        />
      )}
    </div>
  );
}

export default App;

import React from 'react';
import {
  FileSpreadsheet,
  GitFork,
  History,
  LayoutDashboard,
  Monitor,
  Plus,
  RotateCcw,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import { parseOmd } from '../omd/parser';
import { CompanyBranding, OmdModuleRecord } from '../omd/types';
import { COMPANIES, DemoUser } from '../types/auth';
import { renderIconByName } from './WorkspaceSettingsModal';

export type NavSection =
  | 'dashboard'
  | 'control_tower'
  | 'module'
  | 'visual_db'
  | 'import_export'
  | 'governance'
  | 'logs';

interface SidebarProps {
  currentUser: DemoUser;
  modules: OmdModuleRecord[];
  activeSection: NavSection;
  activeModuleId: string;
  pendingGovernanceCount: number;
  branding?: CompanyBranding | null;
  onSelectSection: (section: NavSection, moduleId?: string) => void;
  onOpenNewModule: () => void;
  onOpenWorkspaceSettings?: (moduleId: string) => void;
  onOpenBrandingSettings?: () => void;
  onResetDemo: () => void;
  isResetting: boolean;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentUser,
  modules,
  activeSection,
  activeModuleId,
  pendingGovernanceCount,
  branding,
  onSelectSection,
  onOpenNewModule,
  onOpenWorkspaceSettings,
  onOpenBrandingSettings,
  onResetDemo,
  isResetting,
}) => {
  const canApproveGovernance = ['admin', 'owner'].includes(currentUser.role);
  const company = COMPANIES.find((c) => c.id === currentUser.companyId);

  // Zero-leak visibility: hide restricted modules completely (no lock icon)
  const visibleModules = modules.filter((mod) => {
    const parsed = parseOmd(mod.source);
    if (!parsed.ok) return currentUser.canConfigureSystem;
    return parsed.config.access.screen_view.includes(currentUser.role);
  });

  return (
    <aside className="w-72 shrink-0 bg-slate-900 text-slate-100 flex flex-col border-r border-slate-800 h-screen sticky top-0">
      {/* Brand Header */}
      <div className="px-5 py-4 border-b border-slate-800">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            {branding?.logoUrl ? (
              <img
                src={branding.logoUrl}
                alt="Logo"
                className="w-8 h-8 rounded-lg object-cover bg-white shrink-0"
              />
            ) : (
              <div className="w-8 h-8 rounded-lg bg-indigo-500 flex items-center justify-center shadow-sm shrink-0">
                {renderIconByName(branding?.iconName ?? 'Database', 'w-4 h-4 text-white')}
              </div>
            )}
            <div className="min-w-0">
              <h1 className="text-sm font-semibold tracking-tight text-white truncate">
                {branding?.name ?? company?.name ?? 'Operations OS'}
              </h1>
              <p className="text-[11px] text-slate-400 truncate">
                {branding?.tagline || currentUser.outletName}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <span className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-800 text-indigo-300 border border-slate-700">
              {branding?.badge ?? company?.badge ?? 'OS'}
            </span>
            {currentUser.canConfigureSystem && onOpenBrandingSettings && (
              <button
                type="button"
                onClick={onOpenBrandingSettings}
                className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                title="Edit company logo, title & subtitle"
              >
                <Settings className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Navigation */}
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        {/* Overview */}
        <div>
          <div className="px-2 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Overview
          </div>
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => onSelectSection('dashboard')}
              className={`w-full text-left px-3 py-2 rounded-xl transition-all flex items-center justify-between border ${
                activeSection === 'dashboard'
                  ? 'bg-indigo-600/20 border-indigo-500/50 text-white'
                  : 'border-transparent text-slate-300 hover:bg-slate-800/60 hover:text-white'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <LayoutDashboard
                  className={`w-4 h-4 ${
                    activeSection === 'dashboard' ? 'text-indigo-400' : 'text-slate-400'
                  }`}
                />
                <span className="text-sm font-medium">Command Center</span>
              </div>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                DB
              </span>
            </button>

            <button
              type="button"
              onClick={() => onSelectSection('control_tower')}
              className={`w-full text-left px-3 py-2 rounded-xl transition-all flex items-center justify-between border ${
                activeSection === 'control_tower'
                  ? 'bg-emerald-600/20 border-emerald-500/50 text-white'
                  : 'border-transparent text-slate-300 hover:bg-slate-800/60 hover:text-white'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Monitor
                  className={`w-4 h-4 ${
                    activeSection === 'control_tower' ? 'text-emerald-400' : 'text-slate-400'
                  }`}
                />
                <span className="text-sm font-medium">2D Control Tower</span>
              </div>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                CT
              </span>
            </button>
          </div>
        </div>

        {/* Operational Workspaces (Zero-Leak Filtered) */}
        <div>
          <div className="flex items-center justify-between px-2 mb-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Workspaces
            </span>
            {currentUser.canConfigureSystem && (
              <button
                type="button"
                onClick={onOpenNewModule}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-300 hover:text-indigo-200 px-1.5 py-0.5 rounded hover:bg-slate-800 transition-colors"
              >
                <Plus className="w-3 h-3" />
                New
              </button>
            )}
          </div>

          <nav className="space-y-1">
            {visibleModules.map((mod) => {
              const parsed = parseOmd(mod.source);
              const meta = parsed.ok ? parsed.config.meta : undefined;
              const isActive =
                activeSection === 'module' && mod.id === activeModuleId;
              const code = meta?.code ?? mod.title.slice(0, 2).toUpperCase();

              return (
                <div
                  key={mod.id}
                  className={`group rounded-xl transition-all border flex items-center justify-between gap-1 ${
                    isActive
                      ? 'bg-slate-800 border-indigo-500/60 text-white shadow-sm'
                      : 'border-transparent text-slate-300 hover:bg-slate-800/50 hover:text-white'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectSection('module', mod.id)}
                    className="flex-1 min-w-0 text-left px-3 py-2 flex items-center gap-2.5"
                  >
                    {renderIconByName(
                      meta?.icon,
                      `w-4 h-4 shrink-0 ${isActive ? 'text-indigo-400' : 'text-slate-400'}`,
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate">
                        {meta?.title ?? mod.title}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {meta?.category ?? (parsed.ok ? parsed.config.database.branch : '')}
                      </div>
                    </div>
                  </button>
                  <div className="pr-2 flex items-center gap-1 shrink-0">
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                      {code}
                    </span>
                    {currentUser.canConfigureSystem && onOpenWorkspaceSettings && (
                      <button
                        type="button"
                        onClick={() => onOpenWorkspaceSettings(mod.id)}
                        className="p-1 rounded-md text-slate-500 hover:text-white hover:bg-slate-700 opacity-70 group-hover:opacity-100 transition-opacity"
                        title="Edit workspace title, logo, shortcut, workflow or delete"
                      >
                        <Settings className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </nav>
        </div>

        {/* Data Flow & Migration */}
        <div>
          <div className="px-2 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Data &amp; Migration
          </div>
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => onSelectSection('visual_db')}
              className={`w-full text-left px-3 py-2 rounded-xl transition-all flex items-center justify-between border ${
                activeSection === 'visual_db'
                  ? 'bg-slate-800 border-indigo-500/60 text-white'
                  : 'border-transparent text-slate-300 hover:bg-slate-800/50 hover:text-white'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <GitFork
                  className={`w-4 h-4 ${
                    activeSection === 'visual_db' ? 'text-indigo-400' : 'text-slate-400'
                  }`}
                />
                <span className="text-sm font-medium">Visual Data Flow</span>
              </div>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                VF
              </span>
            </button>

            <button
              type="button"
              onClick={() => onSelectSection('import_export')}
              className={`w-full text-left px-3 py-2 rounded-xl transition-all flex items-center justify-between border ${
                activeSection === 'import_export'
                  ? 'bg-slate-800 border-indigo-500/60 text-white'
                  : 'border-transparent text-slate-300 hover:bg-slate-800/50 hover:text-white'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <FileSpreadsheet
                  className={`w-4 h-4 ${
                    activeSection === 'import_export'
                      ? 'text-emerald-400'
                      : 'text-slate-400'
                  }`}
                />
                <span className="text-sm font-medium">Excel-to-.omd &amp; Tally</span>
              </div>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                IE
              </span>
            </button>

            {canApproveGovernance && (
              <button
                type="button"
                onClick={() => onSelectSection('governance')}
                className={`w-full text-left px-3 py-2 rounded-xl transition-all flex items-center justify-between border ${
                  activeSection === 'governance'
                    ? 'bg-slate-800 border-indigo-500/60 text-white'
                    : 'border-transparent text-slate-300 hover:bg-slate-800/50 hover:text-white'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <ShieldCheck
                    className={`w-4 h-4 ${
                      activeSection === 'governance' ? 'text-amber-400' : 'text-slate-400'
                    }`}
                  />
                  <span className="text-sm font-medium">Change Approvals</span>
                </div>
                <div className="flex items-center gap-1">
                  {pendingGovernanceCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-slate-950">
                      {pendingGovernanceCount}
                    </span>
                  )}
                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                    GV
                  </span>
                </div>
              </button>
            )}

            <button
              type="button"
              onClick={() => onSelectSection('logs')}
              className={`w-full text-left px-3 py-2 rounded-xl transition-all flex items-center justify-between border ${
                activeSection === 'logs'
                  ? 'bg-slate-800 border-indigo-500/60 text-white'
                  : 'border-transparent text-slate-300 hover:bg-slate-800/50 hover:text-white'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <History
                  className={`w-4 h-4 ${
                    activeSection === 'logs' ? 'text-violet-400' : 'text-slate-400'
                  }`}
                />
                <span className="text-sm font-medium">Change &amp; Asset Logs</span>
              </div>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                LG
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Footer Actions */}
      <div className="p-4 border-t border-slate-800 space-y-2">
        {currentUser.canConfigureSystem ? (
          <button
            type="button"
            onClick={onResetDemo}
            disabled={isResetting}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors disabled:opacity-50"
          >
            <RotateCcw className={`w-3.5 h-3.5 ${isResetting ? 'animate-spin' : ''}`} />
            {isResetting ? 'Resetting Branches...' : 'Reset Demo Data'}
          </button>
        ) : (
          <div className="px-3 py-2 rounded-xl bg-slate-800/50 border border-slate-800 text-[11px] text-slate-400 text-center">
            Signed in as <strong className="text-slate-200">{currentUser.title}</strong>
          </div>
        )}
      </div>
    </aside>
  );
};

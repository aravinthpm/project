import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Boxes,
  Building2,
  Cpu,
  Factory,
  FileCode2,
  FileSpreadsheet,
  GitFork,
  Layers,
  Plus,
  ReceiptText,
  Save,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Truck,
  Upload,
  Users,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import { parseOmd } from '../omd/parser';
import { serializeOmd } from '../omd/serializer';
import {
  CompanyBranding,
  OmdConfig,
  OmdModuleRecord,
  WorkflowPhaseTemplate,
} from '../omd/types';

export const WORKSPACE_ICON_OPTIONS = [
  { name: 'Factory', label: 'Factory', Icon: Factory },
  { name: 'Cpu', label: 'Machine', Icon: Cpu },
  { name: 'Boxes', label: 'Inventory', Icon: Boxes },
  { name: 'ShoppingBag', label: 'Orders', Icon: ShoppingBag },
  { name: 'Wallet', label: 'Finance', Icon: Wallet },
  { name: 'Users', label: 'Vendors / Team', Icon: Users },
  { name: 'GitFork', label: 'Handoffs / Flow', Icon: GitFork },
  { name: 'Truck', label: 'Dispatch', Icon: Truck },
  { name: 'Wrench', label: 'Maintenance', Icon: Wrench },
  { name: 'ShieldCheck', label: 'QC / Guard', Icon: ShieldCheck },
  { name: 'ReceiptText', label: 'PO / Bills', Icon: ReceiptText },
  { name: 'FileSpreadsheet', label: 'Ledger', Icon: FileSpreadsheet },
  { name: 'Layers', label: 'Clusters', Icon: Layers },
  { name: 'Building2', label: 'Company', Icon: Building2 },
] as const;

export function renderIconByName(iconName?: string, className = 'w-4 h-4') {
  const match = WORKSPACE_ICON_OPTIONS.find((i) => i.name === iconName);
  const Comp = match?.Icon ?? FileCode2;
  return <Comp className={className} />;
}

interface WorkspaceSettingsModalProps {
  isOpen: boolean;
  initialTab: 'workspace' | 'branding';
  moduleRecord: OmdModuleRecord | null;
  branding: CompanyBranding;
  initialPhases: WorkflowPhaseTemplate[];
  onClose: () => void;
  onSaveWorkspace: (
    moduleId: string,
    title: string,
    description: string,
    updatedSource: string,
    updatedConfig: OmdConfig,
    phases: WorkflowPhaseTemplate[],
  ) => Promise<void>;
  onDeleteWorkspace: (moduleId: string, wipeBranchDb: boolean) => Promise<void>;
  onSaveBranding: (branding: CompanyBranding) => Promise<void>;
}

export const WorkspaceSettingsModal: React.FC<WorkspaceSettingsModalProps> = ({
  isOpen,
  initialTab,
  moduleRecord,
  branding,
  initialPhases,
  onClose,
  onSaveWorkspace,
  onDeleteWorkspace,
  onSaveBranding,
}) => {
  const [tab, setTab] = useState<'workspace' | 'branding'>(initialTab);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [code, setCode] = useState('');
  const [category, setCategory] = useState('');
  const [iconName, setIconName] = useState('Factory');
  const [phases, setPhases] = useState<WorkflowPhaseTemplate[]>([]);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [wipeBranch, setWipeBranch] = useState(false);

  const [brandName, setBrandName] = useState(branding.name);
  const [brandTagline, setBrandTagline] = useState(branding.tagline);
  const [brandBadge, setBrandBadge] = useState(branding.badge);
  const [brandIcon, setBrandIcon] = useState(branding.iconName ?? 'Factory');
  const [brandLogoUrl, setBrandLogoUrl] = useState(branding.logoUrl ?? '');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setTab(moduleRecord ? initialTab : 'branding');
    setConfirmDelete(false);
    setWipeBranch(false);
    setError(null);

    if (moduleRecord) {
      const parsed = parseOmd(moduleRecord.source);
      const meta = parsed.ok ? parsed.config.meta : undefined;
      setTitle(meta?.title ?? moduleRecord.title);
      setSubtitle(meta?.description ?? moduleRecord.description ?? '');
      setCode(meta?.code ?? moduleRecord.title.slice(0, 2).toUpperCase());
      setCategory(meta?.category ?? 'Operations');
      setIconName(meta?.icon ?? 'Factory');
    }
    setPhases(
      initialPhases.map((p, idx) => ({ ...p, order: idx + 1 })),
    );

    setBrandName(branding.name);
    setBrandTagline(branding.tagline);
    setBrandBadge(branding.badge);
    setBrandIcon(branding.iconName ?? 'Factory');
    setBrandLogoUrl(branding.logoUrl ?? '');
  }, [isOpen, initialTab, moduleRecord, branding, initialPhases]);

  if (!isOpen) return null;

  const handleSaveWorkspaceClick = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moduleRecord) return;
    if (!title.trim()) {
      setError('Workspace title is required.');
      return;
    }
    const parsed = parseOmd(moduleRecord.source);
    if (!parsed.ok) {
      setError('This .omd file has syntax errors; fix them in .omd Studio first.');
      return;
    }
    const cleanCode =
      code
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 4) || title.trim().slice(0, 2).toUpperCase();

    const updatedConfig: OmdConfig = {
      ...parsed.config,
      meta: {
        ...(parsed.config.meta ?? { schema_version: 1 }),
        title: title.trim(),
        description: subtitle.trim() || undefined,
        code: cleanCode,
        category: category.trim() || undefined,
        icon: iconName,
      },
    };
    const updatedSource = serializeOmd(updatedConfig);
    setSaving(true);
    try {
      await onSaveWorkspace(
        moduleRecord.id,
        title.trim(),
        subtitle.trim(),
        updatedSource,
        updatedConfig,
        phases.map((p, idx) => ({ ...p, order: idx + 1 })),
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update workspace');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBrandingClick = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!brandName.trim()) {
      setError('Company name cannot be empty.');
      return;
    }
    setSaving(true);
    try {
      await onSaveBranding({
        companyId: branding.companyId,
        name: brandName.trim(),
        tagline: brandTagline.trim(),
        badge: brandBadge.trim().toUpperCase().slice(0, 5) || 'OS',
        iconName: brandIcon,
        logoUrl: brandLogoUrl || undefined,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setBrandLogoUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const addPhase = () => {
    setPhases((prev) => [
      ...prev,
      {
        id: `wf-${Date.now().toString(36)}`,
        order: prev.length + 1,
        placeName: 'Next Station / 3rd-Party Vendor',
        taskTitle: 'Confirm handoff & update status',
        assignedTo: 'Ramesh Nair',
        assignedRole: 'floor_supervisor',
        targetHours: 12,
      },
    ]);
  };

  const movePhase = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= phases.length) return;
    const copy = [...phases];
    [copy[idx], copy[nextIdx]] = [copy[nextIdx], copy[idx]];
    setPhases(copy.map((p, i) => ({ ...p, order: i + 1 })));
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="keep-dark px-6 py-4 bg-slate-900 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-500 flex items-center justify-center">
              {tab === 'workspace' ? (
                renderIconByName(iconName, 'w-5 h-5 text-white')
              ) : (
                renderIconByName(brandIcon, 'w-5 h-5 text-white')
              )}
            </div>
            <div>
              <h2 className="text-sm font-semibold">
                Admin Customization &amp; Correction Studio
              </h2>
              <p className="text-[11px] text-slate-400">
                Edit titles, subtitles, logos, quick shortcuts, modular workflows, or remove workspaces
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-6 pt-3 pb-0 bg-slate-50 border-b border-slate-200 flex items-center gap-2">
          {moduleRecord && (
            <button
              type="button"
              onClick={() => setTab('workspace')}
              className={`px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors ${
                tab === 'workspace'
                  ? 'border-indigo-600 text-indigo-700'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Workspace: {title || moduleRecord.title}
            </button>
          )}
          <button
            type="button"
            onClick={() => setTab('branding')}
            className={`px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors ${
              tab === 'branding'
                ? 'border-indigo-600 text-indigo-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Company Logo, Title &amp; Subtitle
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {tab === 'workspace' && moduleRecord ? (
            <form id="ws-settings-form" onSubmit={handleSaveWorkspaceClick} className="space-y-6">
              {/* Metadata & Shortcuts */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
                <div className="sm:col-span-6">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Workspace Title
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500"
                    required
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Shortcut Code
                  </label>
                  <input
                    type="text"
                    value={code}
                    maxLength={4}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    placeholder="e.g., VW"
                    className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Category
                  </label>
                  <input
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div className="sm:col-span-12">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Workspace Subtitle / Purpose
                  </label>
                  <input
                    type="text"
                    value={subtitle}
                    onChange={(e) => setSubtitle(e.target.value)}
                    placeholder="Describe what team enters or monitors here..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* Icon / Logo Picker */}
              <div className="space-y-2">
                <label className="block text-xs font-medium text-slate-700">
                  Workspace Icon / Logo
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {WORKSPACE_ICON_OPTIONS.map((opt) => {
                    const active = iconName === opt.name;
                    const IconComp = opt.Icon;
                    return (
                      <button
                        key={opt.name}
                        type="button"
                        onClick={() => setIconName(opt.name)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border transition-colors ${
                          active
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-indigo-300'
                        }`}
                      >
                        <IconComp className="w-3.5 h-3.5" />
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Modular Workflow Breakdown Editor */}
              <div className="border-t border-slate-200 pt-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                      Modular Workflow Breakdown (From Place → Next Place)
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Split work into small steps assigned to specific people/vendors for Control Tower tracking.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={addPhase}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Step
                  </button>
                </div>

                {phases.length === 0 ? (
                  <div className="p-4 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-xs text-slate-500 text-center">
                    No modular workflow steps configured yet. Click &quot;Add Step&quot; to break this workflow into assigned handoffs.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {phases.map((p, idx) => (
                      <div
                        key={p.id}
                        className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
                      >
                        <div className="sm:col-span-4">
                          <label className="text-[10px] font-semibold uppercase text-slate-400">
                            Step {idx + 1}: Place / Vendor
                          </label>
                          <input
                            type="text"
                            value={p.placeName}
                            onChange={(e) => {
                              const next = [...phases];
                              next[idx] = { ...p, placeName: e.target.value };
                              setPhases(next);
                            }}
                            className="w-full px-2.5 py-1 text-xs bg-white border border-slate-300 rounded-md"
                          />
                        </div>
                        <div className="sm:col-span-4">
                          <label className="text-[10px] font-semibold uppercase text-slate-400">
                            Small Data-Entry Task
                          </label>
                          <input
                            type="text"
                            value={p.taskTitle}
                            onChange={(e) => {
                              const next = [...phases];
                              next[idx] = { ...p, taskTitle: e.target.value };
                              setPhases(next);
                            }}
                            className="w-full px-2.5 py-1 text-xs bg-white border border-slate-300 rounded-md"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="text-[10px] font-semibold uppercase text-slate-400">
                            Assigned To
                          </label>
                          <input
                            type="text"
                            value={p.assignedTo}
                            onChange={(e) => {
                              const next = [...phases];
                              next[idx] = { ...p, assignedTo: e.target.value };
                              setPhases(next);
                            }}
                            className="w-full px-2.5 py-1 text-xs bg-white border border-slate-300 rounded-md"
                          />
                        </div>
                        <div className="sm:col-span-2 flex items-end justify-end gap-1 pt-3 sm:pt-4">
                          <button
                            type="button"
                            onClick={() => movePhase(idx, -1)}
                            disabled={idx === 0}
                            className="p-1 rounded border border-slate-200 bg-white text-slate-500 disabled:opacity-30"
                            title="Move earlier"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => movePhase(idx, 1)}
                            disabled={idx === phases.length - 1}
                            className="p-1 rounded border border-slate-200 bg-white text-slate-500 disabled:opacity-30"
                            title="Move later"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setPhases((prev) =>
                                prev
                                  .filter((_, i) => i !== idx)
                                  .map((item, i) => ({ ...item, order: i + 1 })),
                              )
                            }
                            className="p-1 rounded border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100"
                            title="Remove step"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Danger Zone: Delete Workspace */}
              <div className="border border-rose-200 bg-rose-50/60 rounded-xl p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-rose-900">
                      Delete Workspace ({moduleRecord.filename})
                    </h4>
                    <p className="text-[11px] text-rose-700">
                      Remove a workspace created by mistake from navigation and Quick Jump.
                    </p>
                  </div>
                  {!confirmDelete ? (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-rose-300 text-rose-700 hover:bg-rose-100"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete Workspace
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-rose-900">
                        <input
                          type="checkbox"
                          checked={wipeBranch}
                          onChange={(e) => setWipeBranch(e.target.checked)}
                          className="rounded border-rose-300 text-rose-600"
                        />
                        Also delete local IndexedDB records
                      </label>
                      <button
                        type="button"
                        onClick={async () => {
                          setSaving(true);
                          try {
                            await onDeleteWorkspace(moduleRecord.id, wipeBranch);
                            onClose();
                          } finally {
                            setSaving(false);
                          }
                        }}
                        disabled={saving}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white"
                      >
                        Confirm Permanent Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white border border-slate-200 text-slate-600"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </form>
          ) : (
            <form id="brand-settings-form" onSubmit={handleSaveBrandingClick} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
                <div className="sm:col-span-8">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Company / Organization Title
                  </label>
                  <input
                    type="text"
                    value={brandName}
                    onChange={(e) => setBrandName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500"
                    required
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Short Badge
                  </label>
                  <input
                    type="text"
                    value={brandBadge}
                    maxLength={5}
                    onChange={(e) => setBrandBadge(e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div className="sm:col-span-12">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Subtitle / Operations Tagline
                  </label>
                  <input
                    type="text"
                    value={brandTagline}
                    onChange={(e) => setBrandTagline(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-medium text-slate-700">
                  Company Logo Icon
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {WORKSPACE_ICON_OPTIONS.slice(0, 8).map((opt) => {
                    const active = brandIcon === opt.name && !brandLogoUrl;
                    const IconComp = opt.Icon;
                    return (
                      <button
                        key={opt.name}
                        type="button"
                        onClick={() => {
                          setBrandIcon(opt.name);
                          setBrandLogoUrl('');
                        }}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border transition-colors ${
                          active
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-indigo-300'
                        }`}
                      >
                        <IconComp className="w-3.5 h-3.5" />
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  {brandLogoUrl ? (
                    <img
                      src={brandLogoUrl}
                      alt="Company logo"
                      className="w-10 h-10 rounded-lg object-cover border border-slate-300 bg-white"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-lg bg-indigo-600 text-white flex items-center justify-center">
                      {renderIconByName(brandIcon, 'w-5 h-5')}
                    </div>
                  )}
                  <div>
                    <div className="text-xs font-semibold text-slate-800">
                      Custom Image Logo (Optional)
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Upload PNG/SVG to replace the default sidebar icon
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    Upload Logo
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleLogoUpload}
                      className="hidden"
                    />
                  </label>
                  {brandLogoUrl && (
                    <button
                      type="button"
                      onClick={() => setBrandLogoUrl('')}
                      className="px-2.5 py-1.5 rounded-lg text-xs text-rose-600 hover:bg-rose-50"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            </form>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-200/70"
          >
            Cancel
          </button>
          <button
            type="submit"
            form={tab === 'workspace' ? 'ws-settings-form' : 'brand-settings-form'}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </div>
    </div>
  );
};

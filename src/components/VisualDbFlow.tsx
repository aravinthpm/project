import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Database,
  GitBranch,
  GitFork,
  Lock,
  Plus,
  Trash2,
  Zap,
} from 'lucide-react';
import { branchManager } from '../db/branchManager';
import { parseOmd } from '../omd/parser';
import { serializeOmd } from '../omd/serializer';
import {
  AutomationTrigger,
  CorrelationLink,
  OmdConfig,
  OmdModuleRecord,
} from '../omd/types';
import { DemoUser } from '../types/auth';

interface VisualDbFlowProps {
  currentUser: DemoUser;
  modules: OmdModuleRecord[];
  onSaveModuleConfig: (moduleId: string, newSource: string, newConfig: OmdConfig) => Promise<void>;
  onJumpToModule: (moduleId: string) => void;
}

interface ParsedNode {
  module: OmdModuleRecord;
  config: OmdConfig;
  rowCount: number;
  x: number;
  y: number;
}

interface FlowEdge {
  id: string;
  kind: 'correlation' | 'automation';
  fromModuleId: string;
  toModuleId: string;
  label: string;
  sublabel: string;
  correlation?: CorrelationLink;
  trigger?: AutomationTrigger;
}

export const VisualDbFlow: React.FC<VisualDbFlowProps> = ({
  currentUser,
  modules,
  onSaveModuleConfig,
  onJumpToModule,
}) => {
  const [rowCounts, setRowCounts] = useState<Record<string, number>>({});
  const [selectedNodeId, setSelectedNodeId] = useState<string>(modules[0]?.id ?? '');
  const [saving, setSaving] = useState(false);

  // Visual Link Builder state
  const [newCorrField, setNewCorrField] = useState('');
  const [newCorrTargetModuleId, setNewCorrTargetModuleId] = useState('');
  const [newCorrFilter, setNewCorrFilter] = useState('');

  // Visual Trigger Builder state
  const [newTrigName, setNewTrigName] = useState('');
  const [newTrigOn, setNewTrigOn] = useState<'record_created' | 'state_changed'>('record_created');
  const [newTrigTargetModuleId, setNewTrigTargetModuleId] = useState('');
  const [newTrigMatchKey, setNewTrigMatchKey] = useState('');
  const [newTrigAction, setNewTrigAction] = useState<'increment' | 'decrement' | 'set'>('increment');
  const [newTrigTargetField, setNewTrigTargetField] = useState('');
  const [newTrigByValue, setNewTrigByValue] = useState('1');

  // Visual Field Builder state
  const [newFieldName, setNewFieldName] = useState('');
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [newFieldType, setNewFieldType] = useState<'string' | 'float' | 'integer' | 'currency'>('string');

  const isAdmin = currentUser.canConfigureSystem;

  useEffect(() => {
    let cancelled = false;
    const loadCounts = async () => {
      const counts: Record<string, number> = {};
      for (const mod of modules) {
        const parsed = parseOmd(mod.source);
        if (!parsed.ok) continue;
        if (!parsed.config.access.screen_view.includes(currentUser.role)) continue;
        const rows = await branchManager.readBranchSnapshot(parsed.config, currentUser);
        counts[mod.id] = rows.length;
      }
      if (!cancelled) setRowCounts(counts);
    };
    void loadCounts();
    return () => {
      cancelled = true;
    };
  }, [modules, currentUser]);

  const nodes: ParsedNode[] = useMemo(() => {
    const list: ParsedNode[] = [];
    const visibleMods = modules.filter((mod) => {
      const parsed = parseOmd(mod.source);
      return parsed.ok && parsed.config.access.screen_view.includes(currentUser.role);
    });
    visibleMods.forEach((mod, idx) => {
      const parsed = parseOmd(mod.source);
      if (!parsed.ok) return;
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      list.push({
        module: mod,
        config: parsed.config,
        rowCount: rowCounts[mod.id] ?? 0,
        x: 16 + col * 258,
        y: 20 + row * 205,
      });
    });
    return list;
  }, [modules, rowCounts, currentUser.role]);

  const edges: FlowEdge[] = useMemo(() => {
    const result: FlowEdge[] = [];
    for (const n of nodes) {
      for (const corr of n.config.correlations) {
        const target = nodes.find(
          (t) =>
            t.config.database.branch === corr.target_branch &&
            t.config.database.store === corr.target_store,
        );
        if (target) {
          result.push({
            id: `corr-${n.module.id}-${corr.local_field}`,
            kind: 'correlation',
            fromModuleId: n.module.id,
            toModuleId: target.module.id,
            label: `@link ${corr.local_field}`,
            sublabel: corr.auto_fill ? 'lookup + auto_fill' : 'lookup',
            correlation: corr,
          });
        }
      }
      for (const auto of n.config.automations) {
        if (auto.kind !== 'trigger') continue;
        const target = nodes.find(
          (t) =>
            t.config.database.branch === auto.target_branch &&
            t.config.database.store === auto.target_store,
        );
        if (target) {
          result.push({
            id: `auto-${n.module.id}-${auto.name}`,
            kind: 'automation',
            fromModuleId: n.module.id,
            toModuleId: target.module.id,
            label: `${auto.action} ${auto.target_field}`,
            sublabel: auto.on,
            trigger: auto,
          });
        }
      }
    }
    return result;
  }, [nodes]);

  const selectedNode = nodes.find((n) => n.module.id === selectedNodeId) ?? nodes[0];

  const handleRemoveCorrelation = async (localField: string) => {
    if (!selectedNode || !isAdmin) return;
    setSaving(true);
    try {
      const nextConfig: OmdConfig = {
        ...selectedNode.config,
        correlations: selectedNode.config.correlations.filter(
          (c) => c.local_field !== localField,
        ),
      };
      await onSaveModuleConfig(
        selectedNode.module.id,
        serializeOmd(nextConfig),
        nextConfig,
      );
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveTrigger = async (triggerName: string) => {
    if (!selectedNode || !isAdmin) return;
    setSaving(true);
    try {
      const nextConfig: OmdConfig = {
        ...selectedNode.config,
        automations: selectedNode.config.automations.filter(
          (a) => !(a.kind === 'trigger' && a.name === triggerName),
        ),
      };
      await onSaveModuleConfig(
        selectedNode.module.id,
        serializeOmd(nextConfig),
        nextConfig,
      );
    } finally {
      setSaving(false);
    }
  };

  const handleAddCorrelation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedNode || !isAdmin || !newCorrField || !newCorrTargetModuleId) return;
    const target = nodes.find((n) => n.module.id === newCorrTargetModuleId);
    if (!target) return;

    const firstDisplay =
      target.config.schema.find((f) => f.name !== target.config.database.primary_key)
        ?.name ?? target.config.database.primary_key;

    const link: CorrelationLink = {
      local_field: newCorrField,
      target_branch: target.config.database.branch,
      target_store: target.config.database.store,
      key_field: target.config.database.primary_key,
      display_field: firstDisplay,
      filter: newCorrFilter.trim() || undefined,
    };

    setSaving(true);
    try {
      const nextConfig: OmdConfig = {
        ...selectedNode.config,
        correlations: [
          ...selectedNode.config.correlations.filter(
            (c) => c.local_field !== newCorrField,
          ),
          link,
        ],
      };
      await onSaveModuleConfig(
        selectedNode.module.id,
        serializeOmd(nextConfig),
        nextConfig,
      );
      setNewCorrField('');
      setNewCorrFilter('');
    } finally {
      setSaving(false);
    }
  };

  const handleAddTrigger = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !selectedNode ||
      !isAdmin ||
      !newTrigName.trim() ||
      !newTrigTargetModuleId ||
      !newTrigMatchKey.trim() ||
      !newTrigTargetField.trim()
    ) {
      return;
    }
    const target = nodes.find((n) => n.module.id === newTrigTargetModuleId);
    if (!target) return;

    const trig: AutomationTrigger = {
      kind: 'trigger',
      name: newTrigName.trim().toLowerCase().replace(/\s+/g, '_'),
      on: newTrigOn,
      target_branch: target.config.database.branch,
      target_store: target.config.database.store,
      match_key: newTrigMatchKey.trim(),
      action: newTrigAction,
      target_field: newTrigTargetField.trim(),
      by_value: newTrigByValue.trim() || '1',
    };

    setSaving(true);
    try {
      const nextConfig: OmdConfig = {
        ...selectedNode.config,
        automations: [...selectedNode.config.automations, trig],
      };
      await onSaveModuleConfig(
        selectedNode.module.id,
        serializeOmd(nextConfig),
        nextConfig,
      );
      setNewTrigName('');
      setNewTrigMatchKey('');
      setNewTrigTargetField('');
    } finally {
      setSaving(false);
    }
  };

  const handleAddField = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedNode || !isAdmin || !newFieldName.trim()) return;
    const cleanName = newFieldName.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
    if (selectedNode.config.schema.some((f) => f.name === cleanName)) return;

    const uiInput =
      newFieldType === 'currency'
        ? 'currency_box'
        : newFieldType === 'integer' || newFieldType === 'float'
          ? 'number_box'
          : 'text_box';

    setSaving(true);
    try {
      const nextConfig: OmdConfig = {
        ...selectedNode.config,
        meta: {
          ...(selectedNode.config.meta ?? { schema_version: 1 }),
          schema_version: (selectedNode.config.meta?.schema_version ?? 1) + 1,
        },
        schema: [
          ...selectedNode.config.schema,
          {
            name: cleanName,
            label: newFieldLabel.trim() || cleanName,
            db_type: newFieldType,
            ui_input: uiInput,
            show_in_form: true,
            show_in_table: true,
          },
        ],
      };
      await onSaveModuleConfig(
        selectedNode.module.id,
        serializeOmd(nextConfig),
        nextConfig,
      );
      setNewFieldName('');
      setNewFieldLabel('');
    } finally {
      setSaving(false);
    }
  };

  const canvasHeight = Math.max(540, Math.ceil(nodes.length / 2) * 210 + 40);

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-center">
            <GitFork className="w-5 h-5 text-indigo-600" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Visual Database Architecture &amp; Data Flow Editor
            </h2>
            <p className="text-xs text-slate-500">
              Inspect isolated IndexedDB child branches and visually wire{' '}
              <code className="font-mono text-sky-700">@correlations</code> or{' '}
              <code className="font-mono text-emerald-700">@automation</code> data flows. Changes sync directly to <code className="font-mono">.omd</code>.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <span className="inline-flex items-center gap-1.5 text-sky-700 font-medium">
            <span className="w-3 h-0.5 bg-sky-500 inline-block" />
            Lookup (@correlations)
          </span>
          <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
            <span className="w-3 h-0.5 bg-emerald-500 inline-block" />
            Mutation (@automation)
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left: Visual Node & Edge Canvas */}
        <div className="xl:col-span-7 keep-dark bg-slate-950 rounded-2xl border border-slate-800 overflow-auto relative shadow-inner">
          <div className="relative min-w-[520px]" style={{ height: canvasHeight }}>
            {/* SVG Edges */}
            <svg
              className="absolute inset-0 w-full h-full pointer-events-none"
              viewBox={`0 0 520 ${canvasHeight}`}
            >
              <defs>
                <marker
                  id="arrow-corr"
                  markerWidth="8"
                  markerHeight="8"
                  refX="6"
                  refY="3"
                  orient="auto"
                >
                  <path d="M0,0 L0,6 L7,3 z" fill="#38bdf8" />
                </marker>
                <marker
                  id="arrow-auto"
                  markerWidth="8"
                  markerHeight="8"
                  refX="6"
                  refY="3"
                  orient="auto"
                >
                  <path d="M0,0 L0,6 L7,3 z" fill="#10b981" />
                </marker>
              </defs>

              {edges.map((edge, idx) => {
                const from = nodes.find((n) => n.module.id === edge.fromModuleId);
                const to = nodes.find((n) => n.module.id === edge.toModuleId);
                if (!from || !to) return null;

                const x1 = from.x + 122;
                const y1 = from.y + 80;
                const x2 = to.x + 122;
                const y2 = to.y + 80;
                const offset = ((idx % 3) - 1) * 28;
                const cx = (x1 + x2) / 2 + offset;
                const cy = (y1 + y2) / 2 - 30 + offset;
                const isCorr = edge.kind === 'correlation';

                return (
                  <g key={edge.id}>
                    <path
                      d={`M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`}
                      fill="none"
                      stroke={isCorr ? '#38bdf8' : '#10b981'}
                      strokeWidth="2"
                      strokeDasharray={isCorr ? '5 4' : undefined}
                      markerEnd={isCorr ? 'url(#arrow-corr)' : 'url(#arrow-auto)'}
                      opacity="0.78"
                    />
                  </g>
                );
              })}
            </svg>

            {/* Database Nodes */}
            {nodes.map((node) => {
              const isSelected = selectedNode?.module.id === node.module.id;
              return (
                <div
                  key={node.module.id}
                  onClick={() => setSelectedNodeId(node.module.id)}
                  style={{ left: node.x, top: node.y }}
                  className={`absolute w-[244px] rounded-xl border p-3 cursor-pointer transition-all bg-slate-900/95 backdrop-blur-xs ${
                    isSelected
                      ? 'border-indigo-400 ring-2 ring-indigo-500/30 shadow-lg'
                      : 'border-slate-700 hover:border-slate-500'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-600 text-white">
                        {node.config.meta?.code ?? node.module.title.slice(0, 2).toUpperCase()}
                      </span>
                      <span className="text-xs font-semibold text-white truncate">
                        {node.config.meta?.title ?? node.module.title}
                      </span>
                    </div>
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-emerald-300 border border-slate-700">
                      {node.rowCount} rows
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400 mb-2">
                    <Database className="w-3 h-3 text-indigo-400 shrink-0" />
                    <span className="truncate">
                      {node.config.database.branch}.{node.config.database.store}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1">
                    {node.config.schema.slice(0, 5).map((f) => {
                      const isPk = f.name === node.config.database.primary_key;
                      const isSk = Boolean(
                        node.config.database.secondary_keys?.includes(f.name),
                      );
                      return (
                        <span
                          key={f.name}
                          className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                            isPk
                              ? 'bg-indigo-950 text-indigo-300 border-indigo-700'
                              : isSk
                                ? 'bg-amber-950 text-amber-300 border-amber-700'
                                : 'bg-slate-800 text-slate-300 border-slate-700/80'
                          }`}
                        >
                          {isPk ? 'PK:' : isSk ? 'SK:' : ''}
                          {f.name}
                        </span>
                      );
                    })}
                    {node.config.schema.length > 5 && (
                      <span className="text-[10px] font-mono text-slate-500 px-1">
                        +{node.config.schema.length - 5}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Visual Flow & Schema Editor */}
        {selectedNode && (
          <div className="xl:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex flex-col">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <GitBranch className="w-4 h-4 text-indigo-600" />
                  <h3 className="text-sm font-semibold text-slate-900 truncate">
                    {selectedNode.config.meta?.title ?? selectedNode.module.title}
                  </h3>
                </div>
                <p className="text-[11px] font-mono text-slate-500">
                  omd_branch_{selectedNode.config.database.branch} · PK:{' '}
                  {selectedNode.config.database.primary_key}
                  {selectedNode.config.database.secondary_keys &&
                    selectedNode.config.database.secondary_keys.length > 0 &&
                    ` · SK: ${selectedNode.config.database.secondary_keys.join(', ')}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onJumpToModule(selectedNode.module.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 shrink-0"
              >
                Open Data
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            <div className="p-5 space-y-5 overflow-y-auto max-h-[600px]">
              {!isAdmin && (
                <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-center gap-2">
                  <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  Switch to <strong>System Admin</strong> to edit database connections &amp; fields visually.
                </div>
              )}

              {/* Outbound @correlations */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Cross-Branch Lookups (@correlations)
                </h4>
                {selectedNode.config.correlations.length === 0 ? (
                  <p className="text-xs text-slate-400">No outbound lookups defined.</p>
                ) : (
                  <div className="space-y-1.5">
                    {selectedNode.config.correlations.map((c) => (
                      <div
                        key={c.local_field}
                        className="px-3 py-2 rounded-lg bg-sky-50/70 border border-sky-200 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-mono font-semibold text-sky-900">
                            {c.local_field} → {c.target_branch}.{c.target_store}
                          </div>
                          {c.filter && (
                            <div className="font-mono text-[10px] text-sky-700">
                              filter: {c.filter}
                            </div>
                          )}
                        </div>
                        {isAdmin && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleRemoveCorrelation(c.local_field)}
                            className="p-1 text-sky-700 hover:text-rose-600"
                            title="Remove link"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {isAdmin && (
                  <form
                    onSubmit={handleAddCorrelation}
                    className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2"
                  >
                    <div className="text-[11px] font-semibold text-slate-700">
                      + Wire New Lookup Connection
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={newCorrField}
                        onChange={(e) => setNewCorrField(e.target.value)}
                        className="px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                      >
                        <option value="">Local field...</option>
                        {selectedNode.config.schema.map((f) => (
                          <option key={f.name} value={f.name}>
                            {f.name}
                          </option>
                        ))}
                      </select>
                      <select
                        value={newCorrTargetModuleId}
                        onChange={(e) => setNewCorrTargetModuleId(e.target.value)}
                        className="px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                      >
                        <option value="">Target branch...</option>
                        {nodes
                          .filter((n) => n.module.id !== selectedNode.module.id)
                          .map((n) => (
                            <option key={n.module.id} value={n.module.id}>
                              {n.config.database.branch}.{n.config.database.store}
                            </option>
                          ))}
                      </select>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={newCorrFilter}
                        onChange={(e) => setNewCorrFilter(e.target.value)}
                        placeholder="Optional filter (e.g., status == 'Operational')"
                        className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md font-mono"
                      />
                      <button
                        type="submit"
                        disabled={saving || !newCorrField || !newCorrTargetModuleId}
                        className="px-3 py-1.5 rounded-md text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white disabled:opacity-40"
                      >
                        Link
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Outbound @automation Triggers */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Cross-Branch Automations (@automation)
                </h4>
                {selectedNode.config.automations.filter((a) => a.kind === 'trigger')
                  .length === 0 ? (
                  <p className="text-xs text-slate-400">
                    No outbound cross-branch triggers defined.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {selectedNode.config.automations
                      .filter((a): a is AutomationTrigger => a.kind === 'trigger')
                      .map((tr) => (
                        <div
                          key={tr.name}
                          className="px-3 py-2 rounded-lg bg-emerald-50/70 border border-emerald-200 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-mono font-semibold text-emerald-900 flex items-center gap-1">
                              <Zap className="w-3 h-3 text-emerald-600" />
                              {tr.name} ({tr.on})
                            </div>
                            <div className="font-mono text-[10px] text-emerald-700">
                              {tr.action} {tr.target_branch}.{tr.target_store}.
                              {tr.target_field} by {tr.by_value}
                            </div>
                          </div>
                          {isAdmin && (
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void handleRemoveTrigger(tr.name)}
                              className="p-1 text-emerald-700 hover:text-rose-600"
                              title="Remove trigger"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                  </div>
                )}

                {isAdmin && (
                  <form
                    onSubmit={handleAddTrigger}
                    className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2"
                  >
                    <div className="text-[11px] font-semibold text-slate-700">
                      + Add Cross-Branch Trigger
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={newTrigName}
                        onChange={(e) => setNewTrigName(e.target.value)}
                        placeholder="Trigger name"
                        className="px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                      />
                      <select
                        value={newTrigOn}
                        onChange={(e) =>
                          setNewTrigOn(e.target.value as 'record_created' | 'state_changed')
                        }
                        className="px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                      >
                        <option value="record_created">record_created</option>
                        <option value="state_changed">state_changed</option>
                      </select>
                      <select
                        value={newTrigTargetModuleId}
                        onChange={(e) => setNewTrigTargetModuleId(e.target.value)}
                        className="px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                      >
                        <option value="">Target branch...</option>
                        {nodes
                          .filter((n) => n.module.id !== selectedNode.module.id)
                          .map((n) => (
                            <option key={n.module.id} value={n.module.id}>
                              {n.config.database.branch}.{n.config.database.store}
                            </option>
                          ))}
                      </select>
                      <select
                        value={newTrigAction}
                        onChange={(e) =>
                          setNewTrigAction(
                            e.target.value as 'increment' | 'decrement' | 'set',
                          )
                        }
                        className="px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                      >
                        <option value="increment">increment</option>
                        <option value="decrement">decrement</option>
                        <option value="set">set</option>
                      </select>
                      <input
                        type="text"
                        value={newTrigMatchKey}
                        onChange={(e) => setNewTrigMatchKey(e.target.value)}
                        placeholder="match_key (e.g. sku_code == this.material_sku)"
                        className="col-span-2 px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-md font-mono"
                      />
                      <input
                        type="text"
                        value={newTrigTargetField}
                        onChange={(e) => setNewTrigTargetField(e.target.value)}
                        placeholder="target_field"
                        className="px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-md font-mono"
                      />
                      <input
                        type="text"
                        value={newTrigByValue}
                        onChange={(e) => setNewTrigByValue(e.target.value)}
                        placeholder="by_value"
                        className="px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-md font-mono"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={
                        saving ||
                        !newTrigName ||
                        !newTrigTargetModuleId ||
                        !newTrigMatchKey ||
                        !newTrigTargetField
                      }
                      className="w-full py-1.5 rounded-md text-xs font-medium bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-40"
                    >
                      Save Trigger to .omd
                    </button>
                  </form>
                )}
              </div>

              {/* Quick Add Column (auto-increments schema_version) */}
              {isAdmin && (
                <form
                  onSubmit={handleAddField}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-700">
                      + Add Column (Auto-migrates schema v
                      {selectedNode.config.meta?.schema_version ?? 1} → v
                      {(selectedNode.config.meta?.schema_version ?? 1) + 1})
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="text"
                      value={newFieldName}
                      onChange={(e) => setNewFieldName(e.target.value)}
                      placeholder="field_key"
                      className="px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-md font-mono"
                    />
                    <input
                      type="text"
                      value={newFieldLabel}
                      onChange={(e) => setNewFieldLabel(e.target.value)}
                      placeholder="Display Label"
                      className="px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                    />
                    <select
                      value={newFieldType}
                      onChange={(e) =>
                        setNewFieldType(
                          e.target.value as 'string' | 'float' | 'integer' | 'currency',
                        )
                      }
                      className="px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                    >
                      <option value="string">string</option>
                      <option value="integer">integer</option>
                      <option value="float">float</option>
                      <option value="currency">currency</option>
                    </select>
                  </div>
                  <button
                    type="submit"
                    disabled={saving || !newFieldName.trim()}
                    className="inline-flex items-center justify-center gap-1 w-full py-1.5 rounded-md text-xs font-medium bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-40"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Field &amp; Migrate Store
                  </button>
                </form>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

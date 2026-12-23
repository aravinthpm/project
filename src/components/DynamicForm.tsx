import React, { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  GitFork,
  History,
  Loader2,
  Lock,
  Plus,
  PlusCircle,
  Save,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { branchManager, CorrelationOption, isSystemTable } from '../db/branchManager';
import {
  computeRecordFields,
  evaluateAlertIf,
  evaluateFilter,
  evaluateNumericFormula,
  isComputedDbType,
  maskValueIfRestricted,
  RecordData,
} from '../omd/evaluator';
import { CorrelationLink, FieldSchema, OmdConfig, SubSchemaTable } from '../omd/types';
import { DemoUser } from '../types/auth';
import {
  buildRepeatPresets,
  getQuickCaptureHint,
  parseQuickCaptureLine,
} from '../utils/quickCapture';

interface DynamicFormProps {
  config: OmdConfig;
  currentUser: DemoUser;
  existingRecords: RecordData[];
  editingRecord: RecordData | null;
  clonedDraft?: RecordData | null;
  onCancelEdit: () => void;
  onSubmitRecord: (
    draft: RecordData,
    isEdit: boolean,
    governanceReason?: string,
    staticChangeReason?: string,
  ) => Promise<void>;
}

function buildInitialDraft(
  config: OmdConfig,
  editingRecord: RecordData | null,
  currentUser: DemoUser,
): RecordData {
  if (editingRecord) {
    return { ...editingRecord };
  }
  const draft: RecordData = {};
  for (const field of config.schema) {
    if (field.default !== undefined) {
      draft[field.name] = field.default;
    } else if (field.db_type === 'boolean') {
      draft[field.name] = false;
    } else if (field.db_type === 'date') {
      draft[field.name] = new Date().toISOString().slice(0, 10);
    } else {
      draft[field.name] = '';
    }
  }
  if (config.tenancy && currentUser.outletId !== 'HQ') {
    draft[config.tenancy.tenant_field] = currentUser.outletId;
  }
  if (config.workflow?.initial) {
    draft[config.workflow.state_field] = config.workflow.initial;
  }
  for (const sub of config.sub_schemas) {
    if (isSystemTable(sub)) continue; // filled by the system (payments)
    const emptyRow: RecordData = {};
    for (const col of sub.fields) {
      if (col.default !== undefined) emptyRow[col.name] = col.default;
      else emptyRow[col.name] = '';
    }
    draft[sub.name] = [emptyRow];
  }
  return draft;
}

interface SearchableCorrelationSelectProps {
  field: FieldSchema;
  link?: CorrelationLink;
  value: string;
  currentUser: DemoUser;
  sourceConfig: OmdConfig;
  /** The record (or line over its record) being edited; a link filter reads it as this.<col>. */
  context?: RecordData;
  inputRef?: (el: HTMLElement | null) => void;
  onSelect: (value: string, raw?: RecordData) => void;
}

const SearchableCorrelationSelect: React.FC<SearchableCorrelationSelectProps> = ({
  field,
  link,
  value,
  currentUser,
  sourceConfig,
  context,
  inputRef,
  onSelect,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [options, setOptions] = useState<CorrelationOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasFetched, setHasFetched] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setOptions([]);
    setHasFetched(false);
  }, [link?.target_branch, link?.target_store, link?.filter]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const fetchOnDemand = async () => {
    if (!link) return;
    setLoading(true);
    try {
      const results = await branchManager.queryCorrelationOptions(
        link,
        currentUser,
        sourceConfig,
        context,
      );
      setOptions(results);
      setHasFetched(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (value && link && !hasFetched && !loading) {
      void fetchOnDemand();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, link?.target_branch, link?.target_store, link?.filter, currentUser.outletId]);

  const handleToggle = () => {
    const next = !isOpen;
    setIsOpen(next);
    if (next && link) {
      void fetchOnDemand();
    }
  };

  const selectedOption = options.find((o) => o.key === value);

  const displayList: CorrelationOption[] = useMemo(() => {
    if (!link) {
      return (field.options ?? []).map((opt) => ({
        key: opt,
        display: opt,
        raw: {},
      }));
    }
    return options;
  }, [link, field.options, options]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return displayList;
    return displayList.filter(
      (opt) =>
        opt.display.toLowerCase().includes(q) ||
        opt.key.toLowerCase().includes(q) ||
        (opt.subtext && opt.subtext.toLowerCase().includes(q)),
    );
  }, [displayList, search]);

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={inputRef}
        type="button"
        onClick={handleToggle}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg hover:border-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-left transition-colors"
      >
        <div className="min-w-0 flex-1">
          {value ? (
            <div className="flex items-center gap-2 truncate">
              <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                {value}
              </span>
              <span className="text-slate-800 truncate">
                {selectedOption ? selectedOption.display : 'Selected'}
              </span>
            </div>
          ) : (
            <span className="text-slate-400">
              {link
                ? `Select from ${link.target_branch}.${link.target_store}...`
                : `Select ${field.label}...`}
            </span>
          )}
        </div>
        <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
      </button>

      {isOpen && (
        <div className="absolute z-30 mt-1.5 w-full bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden">
          {link && (
            <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1 font-mono">
                <GitFork className="w-3 h-3 text-indigo-500" />
                {link.target_branch} / {link.target_store}
              </span>
              {link.filter && (
                <span className="font-mono text-[10px] text-slate-400 truncate max-w-[160px]">
                  {link.filter}
                </span>
              )}
            </div>
          )}

          <div className="p-2 border-b border-slate-100">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search options..."
                autoFocus
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-6 text-xs text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
                Querying child branch on demand...
              </div>
            ) : filtered.length === 0 ? (
              <div className="py-5 px-3 text-center text-xs text-slate-400">
                {hasFetched || !link
                  ? 'No available options (busy/depleted items excluded).'
                  : 'Click to query target branch.'}
              </div>
            ) : (
              filtered.map((opt) => {
                const active = opt.key === value;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      onSelect(opt.key, opt.raw);
                      setIsOpen(false);
                    }}
                    className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-indigo-50/60 transition-colors ${
                      active ? 'bg-indigo-50/80' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] font-medium text-indigo-600">
                          {opt.key}
                        </span>
                        <span className="text-xs font-medium text-slate-800 truncate">
                          {opt.display}
                        </span>
                      </div>
                      {opt.subtext !== undefined && (
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {link?.subtext_field}:{' '}
                          <span className="font-mono">{opt.subtext}</span>
                        </div>
                      )}
                    </div>
                    {active && <Check className="w-4 h-4 text-indigo-600 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

interface SuggestiveTextInputProps {
  value: string;
  placeholder?: string;
  suggestions: string[];
  disabled?: boolean;
  inputRef?: (el: HTMLInputElement | null) => void;
  onChange: (val: string) => void;
  onEnterNext?: () => void;
}

const SuggestiveTextInput: React.FC<SuggestiveTextInputProps> = ({
  value,
  placeholder,
  suggestions,
  disabled,
  inputRef,
  onChange,
  onEnterNext,
}) => {
  const [focused, setFocused] = useState(false);

  const matched = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q) return suggestions.slice(0, 5);
    return suggestions
      .filter((s) => s.toLowerCase().includes(q) && s.toLowerCase() !== q)
      .slice(0, 5);
  }, [value, suggestions]);

  return (
    <div className="relative">
      <input
        ref={inputRef}
        type="text"
        disabled={disabled}
        value={value}
        placeholder={placeholder}
        onFocus={() => setFocused(true)}
        onBlur={() => setTimeout(() => setFocused(false), 150)}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Tab' && matched.length > 0 && value.trim()) {
            e.preventDefault();
            onChange(matched[0]);
          } else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
            e.preventDefault();
            onEnterNext?.();
          }
        }}
        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 disabled:bg-slate-100"
      />
      {focused && matched.length > 0 && !disabled && (
        <div className="absolute z-20 mt-1 left-0 right-0 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden">
          <div className="px-2.5 py-1 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[10px] text-slate-500">
            <span className="inline-flex items-center gap-1 font-medium">
              <History className="w-2.5 h-2.5 text-indigo-500" />
              Repeat-input recommendations
            </span>
            <span className="font-mono">Tab to accept</span>
          </div>
          {matched.map((item) => (
            <button
              key={item}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                onChange(item);
                setFocused(false);
              }}
              className="w-full text-left px-3 py-1.5 text-xs text-slate-700 hover:bg-indigo-50 truncate transition-colors"
            >
              {item}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export const DynamicForm: React.FC<DynamicFormProps> = ({
  config,
  currentUser,
  existingRecords,
  editingRecord,
  clonedDraft,
  onCancelEdit,
  onSubmitRecord,
}) => {
  const currentRole = currentUser.role;
  const [draft, setDraft] = useState<RecordData>(() =>
    buildInitialDraft(config, editingRecord, currentUser),
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [govReason, setGovReason] = useState('');
  const [staticReason, setStaticReason] = useState('');
  const [quickText, setQuickText] = useState('');
  const [quickFeedback, setQuickFeedback] = useState<string | null>(null);
  const fieldRefs = useRef<Record<string, HTMLElement | null>>({});
  // The entry form starts folded so the records list is on screen; the choice is remembered.
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem('omd_entry_open') !== '1';
    } catch {
      return true;
    }
  });
  const setOpen = (open: boolean) => {
    setCollapsed(!open);
    try {
      localStorage.setItem('omd_entry_open', open ? '1' : '0');
    } catch {
      // private mode: lasts for this page only
    }
  };

  const isEdit = Boolean(editingRecord);
  const expanded = !collapsed || isEdit || Boolean(clonedDraft);
  const canCreate = config.access.can_create.includes(currentRole);
  const canEdit = config.access.can_edit.includes(currentRole);

  const isLockedState = Boolean(
    isEdit &&
      editingRecord &&
      config.workflow &&
      config.workflow.lock_editing_in.includes(
        String(editingRecord[config.workflow.state_field] ?? ''),
      ),
  );
  const isGovernanceMode = Boolean(isLockedState && config.governance);
  // A closed record without @governance opens with only its editable_when_locked fields live.
  const lockedOut = (f: FieldSchema) =>
    isLockedState && !isGovernanceMode && !(config.workflow?.editable_when_locked ?? []).includes(f.name);
  const hasStaticFields = useMemo(
    () => config.schema.some((f) => f.tier === 'static'),
    [config.schema],
  );

  useEffect(() => {
    const base = buildInitialDraft(config, editingRecord, currentUser);
    if (!editingRecord && clonedDraft) {
      setDraft({ ...base, ...clonedDraft });
    } else {
      setDraft(base);
    }
    setErrorMsg(null);
    setGovReason('');
    setStaticReason('');
    setQuickText('');
    setQuickFeedback(null);
  }, [config, editingRecord, clonedDraft, currentUser]);

  const repeatPresets = useMemo(
    () => (isEdit ? [] : buildRepeatPresets(config, existingRecords)),
    [isEdit, config, existingRecords],
  );

  const handleApplyQuickCapture = () => {
    const parsed = parseQuickCaptureLine(quickText, config);
    if (!parsed) {
      setQuickFeedback('Could not recognize values — try adding units like "50kg" or "4880pcs".');
      return;
    }
    const next = { ...parsed.draft };
    // A single quick-logged material replaces the line table.
    if (
      config.sub_schemas.some((s) => s.name === 'materials') &&
      !next.materials &&
      next.material_sku
    ) {
      next.materials = [
        { material_sku: next.material_sku, qty_kg: next.qty_issued_kg ?? '' },
      ];
    }
    setDraft((prev) => ({ ...prev, ...next }));
    setQuickFeedback(`Auto-filled: ${parsed.summary}`);
    setErrorMsg(null);
  };

  const nextAutoId = useMemo(
    () => branchManager.generateNextId(config, existingRecords),
    [config, existingRecords],
  );

  const computedDraft = useMemo(
    () => computeRecordFields(config.schema, draft, config.sub_schemas),
    [config.schema, config.sub_schemas, draft],
  );

  const visibleFields = useMemo(
    () =>
      config.schema.filter((f) => {
        if (!f.show_in_form) return false;
        if (f.visible_to && !f.visible_to.includes(currentRole)) return false;
        if (
          f.visible_when &&
          !evaluateFilter(f.visible_when, computedDraft, computedDraft, currentUser)
        ) {
          return false;
        }
        return true;
      }),
    [config.schema, currentRole, computedDraft, currentUser],
  );

  // Alt+N new entry, Alt+1..9 jump to a field, Ctrl+Enter submit.
  // e.code, not e.key: on a Mac, Alt+1 types "¡".
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const digit = /^Digit([1-9])$/.exec(e.code)?.[1];
      const targetField = e.altKey
        ? e.code === 'KeyN'
          ? visibleFields[0]
          : digit
            ? visibleFields[Number(digit) - 1]
            : undefined
        : undefined;
      if (targetField) {
        e.preventDefault();
        flushSync(() => setOpen(true));
        fieldRefs.current[targetField.name]?.focus();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        const activeTag = document.activeElement?.tagName;
        if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
          e.preventDefault();
          const formEl = document.getElementById('omd-dynamic-form') as HTMLFormElement | null;
          formEl?.requestSubmit();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visibleFields]);

  const correlationByField = useMemo(() => {
    const map = new Map<string, CorrelationLink>();
    for (const link of config.correlations) {
      map.set(link.local_field, link);
    }
    return map;
  }, [config.correlations]);

  const historySuggestionsByField = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const field of config.schema) {
      if (!field.suggest_from_history && field.ui_input !== 'text_box') continue;
      const seen = new Set<string>();
      for (const rec of existingRecords) {
        const val = rec[field.name];
        if (typeof val === 'string' && val.trim().length > 1) {
          seen.add(val.trim());
        }
      }
      map.set(field.name, Array.from(seen));
    }
    for (const sub of config.sub_schemas) {
      for (const col of sub.fields) {
        const seen = new Set<string>();
        for (const rec of existingRecords) {
          const rows = rec[sub.name];
          if (Array.isArray(rows)) {
            for (const row of rows) {
              const v = (row as RecordData)?.[col.name];
              if (typeof v === 'string' && v.trim().length > 1) seen.add(v.trim());
            }
          }
        }
        map.set(`${sub.name}.${col.name}`, Array.from(seen));
      }
    }
    return map;
  }, [config.schema, config.sub_schemas, existingRecords]);

  if (!isEdit && !canCreate) {
    return (
      <div className="bg-amber-50/70 border border-amber-200 rounded-xl px-5 py-4 text-xs text-amber-800 flex items-center justify-between">
        <span>
          Role <strong className="font-mono">{currentRole}</strong> has read-only access
          for creating records in this module.
        </span>
      </div>
    );
  }

  if (isEdit && !canEdit && !isGovernanceMode) {
    return (
      <div className="bg-amber-50/70 border border-amber-200 rounded-xl px-5 py-4 text-xs text-amber-800 flex items-center justify-between">
        <span>
          Role <strong className="font-mono">{currentRole}</strong> is not permitted to
          edit records directly.
        </span>
        <button
          type="button"
          onClick={onCancelEdit}
          className="px-2.5 py-1 rounded bg-white border border-amber-300 text-amber-900 font-medium"
        >
          Close
        </button>
      </div>
    );
  }

  const updateField = (field: FieldSchema, rawVal: unknown) => {
    setErrorMsg(null);
    let parsed: unknown = rawVal;
    if (field.db_type === 'integer') {
      parsed = rawVal === '' ? '' : parseInt(String(rawVal), 10);
    } else if (field.db_type === 'float' || field.db_type === 'currency') {
      parsed = rawVal === '' ? '' : parseFloat(String(rawVal));
    }
    setDraft((prev) => ({ ...prev, [field.name]: parsed }));
  };

  const handleCorrelationSelect = (
    field: FieldSchema,
    link: CorrelationLink | undefined,
    selectedKey: string,
    raw?: RecordData,
  ) => {
    setErrorMsg(null);
    setDraft((prev) => {
      const next: RecordData = { ...prev, [field.name]: selectedKey };
      if (link?.auto_fill && raw) {
        for (const [localTarget, remoteSrc] of Object.entries(link.auto_fill)) {
          if (raw[remoteSrc] !== undefined) {
            next[localTarget] = raw[remoteSrc];
          }
        }
      }
      return next;
    });
  };

  const focusNextField = (currentIndex: number) => {
    for (let i = currentIndex + 1; i < visibleFields.length; i += 1) {
      const f = visibleFields[i];
      if (f.ui_input !== 'readonly_badge' && f.ui_input !== 'live_formula_pill') {
        fieldRefs.current[f.name]?.focus();
        return;
      }
    }
  };

  const updateSubSchemaRow = (
    table: SubSchemaTable,
    rowIndex: number,
    col: FieldSchema,
    rawVal: unknown,
  ) => {
    setErrorMsg(null);
    let parsed: unknown = rawVal;
    if (col.db_type === 'integer') {
      parsed = rawVal === '' ? '' : parseInt(String(rawVal), 10);
    } else if (col.db_type === 'float' || col.db_type === 'currency') {
      parsed = rawVal === '' ? '' : parseFloat(String(rawVal));
    }
    setDraft((prev) => {
      const rows = Array.isArray(prev[table.name])
        ? [...(prev[table.name] as RecordData[])]
        : [];
      rows[rowIndex] = { ...rows[rowIndex], [col.name]: parsed };
      return { ...prev, [table.name]: rows };
    });
  };

  const addSubSchemaRow = (table: SubSchemaTable) => {
    const newRow: RecordData = {};
    for (const col of table.fields) {
      newRow[col.name] = col.default !== undefined ? col.default : '';
    }
    setDraft((prev) => {
      const rows = Array.isArray(prev[table.name])
        ? [...(prev[table.name] as RecordData[])]
        : [];
      return { ...prev, [table.name]: [...rows, newRow] };
    });
  };

  const removeSubSchemaRow = (table: SubSchemaTable, rowIndex: number) => {
    setDraft((prev) => {
      const rows = Array.isArray(prev[table.name])
        ? [...(prev[table.name] as RecordData[])]
        : [];
      rows.splice(rowIndex, 1);
      return { ...prev, [table.name]: rows };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (isGovernanceMode && config.governance?.require_reason && !govReason.trim()) {
      setErrorMsg('Please enter a Change Request reason for modifying a locked record.');
      return;
    }

    for (const field of visibleFields) {
      if (field.name === config.database.primary_key && !isEdit) continue;
      if (isComputedDbType(field.db_type) || field.readonly) continue;
      if (field.mask_unless && !field.mask_unless.includes(currentRole)) continue;

      const val = computedDraft[field.name];
      if (field.required && (val === '' || val === null || val === undefined)) {
        setErrorMsg(`"${field.label}" is required.`);
        return;
      }

      if (
        field.min !== undefined &&
        val !== '' &&
        val !== null &&
        val !== undefined &&
        Number(val) < field.min
      ) {
        setErrorMsg(`"${field.label}" must be at least ${field.min}.`);
        return;
      }
    }

    // A field hidden by visible_when (the raw material once "Finished Good" is picked) is not sent.
    const submitted: RecordData = { ...computedDraft };
    for (const f of config.schema) {
      if (f.visible_when && !evaluateFilter(f.visible_when, computedDraft, computedDraft, currentUser)) {
        delete submitted[f.name];
      }
    }

    setIsSaving(true);
    try {
      await onSubmitRecord(
        submitted,
        isEdit,
        isGovernanceMode ? govReason.trim() : undefined,
        isEdit && !isGovernanceMode ? staticReason.trim() || undefined : undefined,
      );
      if (!isEdit) {
        setDraft(buildInitialDraft(config, null, currentUser));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save record');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form
      id="omd-dynamic-form"
      onSubmit={handleSubmit}
      className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden"
    >
      <div className="px-5 py-3.5 bg-slate-50/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          disabled={isEdit || Boolean(clonedDraft)}
          onClick={() => setOpen(!expanded)}
          aria-expanded={expanded}
          className="flex items-center gap-2 text-left disabled:cursor-default"
        >
          {isGovernanceMode ? (
            <ShieldAlert className="w-4 h-4 text-amber-600" />
          ) : isEdit ? (
            <Save className="w-4 h-4 text-amber-600" />
          ) : (
            <PlusCircle className="w-4 h-4 text-indigo-600" />
          )}
          <span className="text-sm font-semibold text-slate-800">
            {isGovernanceMode
              ? `Propose @governance Change Request: ${String(
                  editingRecord?.[config.database.primary_key] ?? '',
                )}`
              : isEdit
                ? `Edit Record: ${String(
                    editingRecord?.[config.database.primary_key] ?? '',
                  )}`
                : `New Entry — ${config.meta?.title ?? config.database.store}`}
          </span>
          {!isEdit && !clonedDraft && (
            <ChevronDown
              className={`w-4 h-4 text-slate-400 transition-transform ${expanded ? 'rotate-180' : ''}`}
            />
          )}
        </button>

        <div className="flex items-center gap-2">
          <span className="hidden md:inline-block text-[10px] font-mono text-slate-400">
            Alt+N new · Alt+1..9 field · Enter next · Ctrl+Enter save
          </span>
          {isEdit && (
            <button
              type="button"
              onClick={onCancelEdit}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 bg-white border border-slate-300 rounded-md"
            >
              <X className="w-3.5 h-3.5" />
              Cancel
            </button>
          )}
        </div>
      </div>

      <div hidden={!expanded}>
      {/* Zero-Burden Quick Capture & Repeat-Last Presets */}
      {!isEdit && (
        <div className="px-5 py-3 bg-indigo-50/50 border-b border-indigo-100 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Zap className="w-4 h-4 text-indigo-600 shrink-0" />
            <input
              type="text"
              value={quickText}
              onChange={(e) => {
                setQuickText(e.target.value);
                setQuickFeedback(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleApplyQuickCapture();
                }
              }}
              placeholder={getQuickCaptureHint(config)}
              className="flex-1 min-w-[240px] px-3 py-1.5 text-xs bg-white border border-indigo-200 rounded-lg focus:outline-none focus:border-indigo-500"
            />
            <button
              type="button"
              onClick={handleApplyQuickCapture}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              Auto-Fill
            </button>
          </div>
          {(quickFeedback || repeatPresets.length > 0) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {repeatPresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setDraft((prev) => ({ ...prev, ...preset.draft }));
                    setQuickFeedback(`Loaded preset (${preset.label})`);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium bg-white hover:bg-indigo-100/70 text-slate-700 border border-slate-200 transition-colors"
                >
                  <History className="w-3 h-3 text-indigo-500" />
                  {preset.label}
                </button>
              ))}
              {quickFeedback && (
                <span className="text-[11px] font-medium text-indigo-700 ml-1">
                  {quickFeedback}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {isGovernanceMode && (
        <div className="mx-5 mt-4 p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-900">
            <Lock className="w-3.5 h-3.5 text-amber-600" />
            Record is locked in state &quot;
            {String(editingRecord?.[config.workflow!.state_field])}&quot; — edits require
            approval by [{config.governance?.approver_roles.join(', ')}]
          </div>
          <input
            type="text"
            value={govReason}
            onChange={(e) => setGovReason(e.target.value)}
            placeholder="Reason for change request (e.g., Recounted output after QC wash)..."
            className="w-full px-3 py-1.5 text-xs bg-white border border-amber-300 rounded-lg focus:outline-none focus:border-amber-500"
          />
        </div>
      )}

      {isEdit && !isGovernanceMode && hasStaticFields && (
        <div className="mx-5 mt-4 p-3 rounded-xl bg-amber-50/70 border border-amber-200 flex flex-col sm:flex-row sm:items-center gap-2">
          <span className="text-[11px] font-medium text-amber-900 shrink-0">
            Static attribute edits archive an immutable snapshot in Change Logs:
          </span>
          <input
            type="text"
            value={staticReason}
            onChange={(e) => setStaticReason(e.target.value)}
            placeholder="Optional reason (e.g., Supplier revised rate / Loom shifted)..."
            className="flex-1 px-2.5 py-1 text-xs bg-white border border-amber-200 rounded-lg focus:outline-none focus:border-amber-500"
          />
        </div>
      )}

      <div className="p-5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {visibleFields.map((field, idx) => {
          const isPk = field.name === config.database.primary_key;
          const isSk = Boolean(config.database.secondary_keys?.includes(field.name));
          const isTenantLocked = Boolean(
            config.tenancy?.mode === 'strict_wall' &&
              field.name === config.tenancy.tenant_field &&
              !config.tenancy.parent_rollup_roles.includes(currentRole),
          );
          const val = computedDraft[field.name];
          const link = correlationByField.get(field.name);
          const colSpanClass =
            field.ui_input === 'textarea' ? 'md:col-span-2 lg:col-span-3' : '';
          const shortcutHint = idx < 9 ? `Alt+${idx + 1}` : null;
          const maskInfo = maskValueIfRestricted(field, val, currentRole);

          const renderLabel = () => (
            <div className="flex items-center justify-between mb-1.5">
              <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                <span>
                  {field.label}
                  {field.required && <span className="text-rose-500 ml-0.5">*</span>}
                </span>
                {isPk && (
                  <span className="text-[9px] font-mono font-bold px-1 py-0.2 rounded bg-indigo-100 text-indigo-700">
                    PK
                  </span>
                )}
                {isSk && (
                  <span className="text-[9px] font-mono font-bold px-1 py-0.2 rounded bg-amber-100 text-amber-800">
                    SK
                  </span>
                )}
                {field.tier === 'static' && (
                  <span
                    className="text-[9px] font-mono font-semibold px-1 py-0.2 rounded bg-amber-50 text-amber-700 border border-amber-200"
                    title="Static master attribute — changes archive previous snapshots"
                  >
                    STATIC
                  </span>
                )}
                {field.tier === 'dynamic' && (
                  <span
                    className="text-[9px] font-mono font-semibold px-1 py-0.2 rounded bg-sky-50 text-sky-700 border border-sky-200"
                    title="Dynamic event/transaction attribute"
                  >
                    DYN
                  </span>
                )}
              </label>
              {shortcutHint && (
                <span className="text-[9px] font-mono text-slate-400">
                  {shortcutHint}
                </span>
              )}
            </div>
          );

          if (isTenantLocked) {
            return (
              <div key={field.name} className={colSpanClass}>
                {renderLabel()}
                <div className="px-3 py-2 rounded-lg bg-slate-100 border border-slate-200 text-xs font-mono font-semibold text-slate-700 flex items-center justify-between">
                  <span>{currentUser.outletId}</span>
                  <span className="text-[10px] font-sans font-normal text-slate-500">
                    Locked to your outlet
                  </span>
                </div>
              </div>
            );
          }

          if (maskInfo.masked) {
            return (
              <div key={field.name} className={colSpanClass}>
                {renderLabel()}
                <div className="px-3 py-2 rounded-lg bg-slate-100 border border-slate-200 text-xs font-mono text-slate-500 flex items-center justify-between">
                  <span>{maskInfo.display}</span>
                  <span className="text-[10px] font-sans text-slate-400">
                    Masked PII
                  </span>
                </div>
              </div>
            );
          }

          if (field.readonly || (isEdit && field.posted_only) || lockedOut(field)) {
            const shown =
              val === undefined || val === null || val === ''
                ? '—'
                : typeof val === 'number'
                  ? val.toLocaleString('en-IN')
                  : field.db_type === 'datetime' && !Number.isNaN(Date.parse(String(val)))
                    ? new Date(String(val)).toLocaleString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : String(val);
            return (
              <div key={field.name} className={colSpanClass}>
                {renderLabel()}
                <div className="px-3 py-2 rounded-lg bg-slate-100 border border-slate-200 text-sm text-slate-700 flex items-center justify-between gap-2">
                  <span className="font-mono truncate">{shown}</span>
                  <span className="text-[10px] text-slate-500 shrink-0">
                    {field.readonly
                      ? 'Set by the system'
                      : lockedOut(field)
                        ? `Locked: ${String(editingRecord?.[config.workflow?.state_field ?? ''] ?? '')}`
                        : 'Changes only via postings / stock count'}
                  </span>
                </div>
              </div>
            );
          }

          if (field.ui_input === 'readonly_badge') {
            const badgeText = isEdit ? String(val ?? '') : nextAutoId;
            return (
              <div key={field.name} className={colSpanClass}>
                {renderLabel()}
                <div className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-100 border border-slate-200 text-xs font-mono font-semibold text-slate-700">
                  <span>{badgeText}</span>
                  {!isEdit && (
                    <span className="text-[10px] font-sans font-normal text-slate-500">
                      (auto-ID)
                    </span>
                  )}
                </div>
              </div>
            );
          }

          if (field.ui_input === 'live_formula_pill') {
            const prec = field.db_type === 'computed_int' ? 0 : (field.precision ?? 2);
            const numVal =
              field.formula !== undefined
                ? evaluateNumericFormula(field.formula, computedDraft, prec)
                : null;
            const isAlert = evaluateAlertIf(field.alert_if, numVal, computedDraft);

            return (
              <div key={field.name} className={colSpanClass}>
                {renderLabel()}
                <div
                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-sm font-mono ${
                    isAlert
                      ? 'bg-rose-50 border-rose-300 text-rose-800'
                      : 'bg-indigo-50/70 border-indigo-200 text-indigo-800'
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    {isAlert ? (
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                    ) : (
                      <Sparkles className="w-4 h-4 text-indigo-500 shrink-0" />
                    )}
                    <span className="font-semibold">
                      {numVal !== null
                        ? field.db_type === 'computed_currency'
                          ? `₹${numVal.toLocaleString('en-IN', {
                              minimumFractionDigits: prec,
                              maximumFractionDigits: prec,
                            })}`
                          : numVal.toFixed(prec)
                        : '--'}
                    </span>
                  </div>
                  {isAlert && (
                    <span className="text-[10px] font-sans font-semibold px-1.5 py-0.5 rounded bg-rose-600 text-white">
                      ALERT {field.alert_if}
                    </span>
                  )}
                </div>
              </div>
            );
          }

          if (field.ui_input === 'searchable_dropdown') {
            return (
              <div key={field.name} className={colSpanClass}>
                {renderLabel()}
                <SearchableCorrelationSelect
                  field={field}
                  link={link}
                  value={String(val ?? '')}
                  currentUser={currentUser}
                  sourceConfig={config}
                  context={computedDraft}
                  inputRef={(el) => {
                    fieldRefs.current[field.name] = el;
                  }}
                  onSelect={(nextVal, raw) =>
                    handleCorrelationSelect(field, link, nextVal, raw)
                  }
                />
              </div>
            );
          }

          if (field.ui_input === 'segmented_buttons') {
            // Status moves only through workflow actions, which run the stock triggers.
            const isStateField = field.name === config.workflow?.state_field;
            return (
              <div key={field.name} className={colSpanClass}>
                {renderLabel()}
                <div
                  className="inline-flex flex-wrap gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200"
                  title={isStateField ? 'Change status with the workflow action buttons' : undefined}
                >
                  {(field.options ?? []).map((opt) => {
                    const selected = String(val ?? '') === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        disabled={isStateField}
                        onClick={() => updateField(field, opt)}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium transition-all ${
                          selected
                            ? 'bg-white text-indigo-700 shadow-xs border border-slate-200'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          }

          if (field.ui_input === 'dropdown') {
            return (
              <div key={field.name} className={colSpanClass}>
                {renderLabel()}
                <select
                  ref={(el) => {
                    fieldRefs.current[field.name] = el;
                  }}
                  value={String(val ?? '')}
                  onChange={(e) => updateField(field, e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                >
                  <option value="">Select...</option>
                  {(field.options ?? []).map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
            );
          }

          if (field.ui_input === 'textarea') {
            return (
              <div key={field.name} className={colSpanClass}>
                {renderLabel()}
                <textarea
                  ref={(el) => {
                    fieldRefs.current[field.name] = el;
                  }}
                  rows={2}
                  value={String(val ?? '')}
                  placeholder={field.placeholder ?? `Enter ${field.label.toLowerCase()}...`}
                  onChange={(e) => updateField(field, e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>
            );
          }

          if (field.ui_input === 'currency_box') {
            return (
              <div key={field.name} className={colSpanClass}>
                {renderLabel()}
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-400 font-medium">
                    ₹
                  </span>
                  <input
                    ref={(el) => {
                      fieldRefs.current[field.name] = el;
                    }}
                    type="number"
                    step="0.01"
                    min={field.min}
                    value={val === undefined || val === null ? '' : String(val)}
                    onChange={(e) => updateField(field, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
                        e.preventDefault();
                        focusNextField(idx);
                      }
                    }}
                    className="w-full pl-7 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 tabular-nums"
                  />
                </div>
              </div>
            );
          }

          if (field.ui_input === 'number_box') {
            return (
              <div key={field.name} className={colSpanClass}>
                {renderLabel()}
                <input
                  ref={(el) => {
                    fieldRefs.current[field.name] = el;
                  }}
                  type="number"
                  step={field.db_type === 'integer' ? '1' : 'any'}
                  min={field.min}
                  value={val === undefined || val === null ? '' : String(val)}
                  placeholder={field.placeholder ?? '0'}
                  onChange={(e) => updateField(field, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
                      e.preventDefault();
                      focusNextField(idx);
                    }
                  }}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 tabular-nums"
                />
              </div>
            );
          }

          if (field.ui_input === 'date_picker') {
            return (
              <div key={field.name} className={colSpanClass}>
                {renderLabel()}
                <input
                  ref={(el) => {
                    fieldRefs.current[field.name] = el;
                  }}
                  type="date"
                  value={String(val ?? '')}
                  onChange={(e) => updateField(field, e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>
            );
          }

          if (field.ui_input === 'datetime_picker') {
            const rawStr = String(val ?? '');
            const inputVal =
              rawStr.length >= 16 && rawStr.includes('T')
                ? rawStr.slice(0, 16)
                : rawStr;
            return (
              <div key={field.name} className={colSpanClass}>
                {renderLabel()}
                <input
                  ref={(el) => {
                    fieldRefs.current[field.name] = el;
                  }}
                  type="datetime-local"
                  value={inputVal}
                  onChange={(e) =>
                    updateField(
                      field,
                      e.target.value ? `${e.target.value}:00Z` : '',
                    )
                  }
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 font-mono"
                />
              </div>
            );
          }

          if (field.ui_input === 'toggle' || field.db_type === 'boolean') {
            return (
              <div key={field.name} className={`${colSpanClass} flex items-center pt-5`}>
                <label className="inline-flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(val)}
                    onChange={(e) => updateField(field, e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <span className="text-sm font-medium text-slate-700">{field.label}</span>
                </label>
              </div>
            );
          }

          return (
            <div key={field.name} className={colSpanClass}>
              {renderLabel()}
              <SuggestiveTextInput
                value={String(val ?? '')}
                placeholder={field.placeholder ?? ''}
                suggestions={historySuggestionsByField.get(field.name) ?? []}
                disabled={isEdit && isPk}
                inputRef={(el) => {
                  fieldRefs.current[field.name] = el;
                }}
                onChange={(nextVal) => updateField(field, nextVal)}
                onEnterNext={() => focusNextField(idx)}
              />
            </div>
          );
        })}
      </div>

      {/* @sub_schema Nested Line-Item Tables */}
      {config.sub_schemas.map((table) => {
        const rows = Array.isArray(computedDraft[table.name])
          ? (computedDraft[table.name] as RecordData[])
          : [];
        if (isSystemTable(table)) {
          if (!isEdit || rows.length === 0) return null;
          const cols = table.fields.filter((c) => c.show_in_table);
          return (
            <div key={table.name} className="px-5 pb-5">
              <div className="border border-slate-200 rounded-xl overflow-x-auto">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-700">
                  {table.label} ({rows.length}) · recorded by the system
                </div>
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="text-[11px] uppercase text-slate-500">
                      {cols.map((c) => (
                        <th key={c.name} className="px-3 py-2 font-semibold">{c.label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((r, i) => (
                      <tr key={i}>
                        {cols.map((c) => (
                          <td key={c.name} className="px-3 py-1.5 font-mono text-slate-700">
                            {c.db_type === 'datetime' && r[c.name]
                              ? new Date(String(r[c.name])).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
                              : c.db_type === 'currency'
                                ? `₹${Number(r[c.name] ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`
                                : String(r[c.name] ?? '—')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        }
        const columns = table.fields.filter(
          (c) => !c.visible_to || c.visible_to.includes(currentRole),
        );
        // Picker dropdowns must be able to spill outside the table.
        const hasPicker = columns.some((c) => c.db_type === 'foreign_key');
        return (
          <div key={table.name} className="px-5 pb-5">
            <div className="border border-slate-200 rounded-xl">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">
                  {table.label} ({rows.length})
                </span>
                <button
                  type="button"
                  onClick={() => addSubSchemaRow(table)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200"
                >
                  <Plus className="w-3 h-3" />
                  Add Row
                </button>
              </div>
              <div className={hasPicker ? '' : 'overflow-x-auto'}>
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50/50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                      {columns.map((col) => (
                        <th key={col.name} className="px-3 py-2 font-semibold">
                          {col.label}
                        </th>
                      ))}
                      <th className="px-3 py-2 w-10" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((row, rIdx) => (
                      <tr key={rIdx}>
                        {columns.map((col) => {
                          const cellVal = row[col.name];
                          if (col.db_type === 'foreign_key') {
                            const link = correlationByField.get(
                              `${table.name}.${col.name}`,
                            );
                            return (
                              <td key={col.name} className="px-3 py-1.5 min-w-[240px]">
                                <SearchableCorrelationSelect
                                  field={col}
                                  link={link}
                                  value={String(cellVal ?? '')}
                                  currentUser={currentUser}
                                  sourceConfig={config}
                                  context={{ ...computedDraft, ...row }}
                                  onSelect={(key, raw) => {
                                    updateSubSchemaRow(table, rIdx, col, key);
                                    // A pick that narrows another column (lots of this material) resets it.
                                    for (const other of table.fields) {
                                      const otherLink = correlationByField.get(`${table.name}.${other.name}`);
                                      if (other.name === col.name || !otherLink?.filter?.includes(`this.${col.name}`)) continue;
                                      updateSubSchemaRow(table, rIdx, other, '');
                                      for (const local of Object.keys(otherLink.auto_fill ?? {})) {
                                        const target = table.fields.find((f) => f.name === local);
                                        if (target) updateSubSchemaRow(table, rIdx, target, '');
                                      }
                                    }
                                    for (const [local, src] of Object.entries(
                                      link?.auto_fill ?? {},
                                    )) {
                                      const target = table.fields.find(
                                        (f) => f.name === local,
                                      );
                                      if (target && raw?.[src] !== undefined) {
                                        updateSubSchemaRow(table, rIdx, target, raw[src]);
                                      }
                                    }
                                  }}
                                />
                              </td>
                            );
                          }
                          if (col.readonly) {
                            return (
                              <td key={col.name} className="px-3 py-2 font-mono text-xs text-slate-700">
                                {cellVal === undefined || cellVal === null || cellVal === '' ? '—' : String(cellVal)}
                              </td>
                            );
                          }
                          if (isComputedDbType(col.db_type)) {
                            const num = Number(cellVal ?? 0);
                            return (
                              <td
                                key={col.name}
                                className="px-3 py-2 font-mono text-xs font-semibold text-indigo-700"
                              >
                                {col.db_type === 'computed_currency'
                                  ? `₹${num.toLocaleString('en-IN', {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                    })}`
                                  : num}
                              </td>
                            );
                          }
                          if (
                            col.ui_input === 'number_box' ||
                            col.ui_input === 'currency_box'
                          ) {
                            return (
                              <td key={col.name} className="px-3 py-1.5">
                                <input
                                  type="number"
                                  step={col.db_type === 'integer' ? '1' : 'any'}
                                  min={col.min}
                                  value={
                                    cellVal === undefined || cellVal === null
                                      ? ''
                                      : String(cellVal)
                                  }
                                  onChange={(e) =>
                                    updateSubSchemaRow(table, rIdx, col, e.target.value)
                                  }
                                  className="w-28 px-2 py-1 text-xs border border-slate-300 rounded-md tabular-nums"
                                />
                              </td>
                            );
                          }
                          return (
                            <td key={col.name} className="px-3 py-1.5 min-w-[200px]">
                              <SuggestiveTextInput
                                value={String(cellVal ?? '')}
                                placeholder={col.placeholder}
                                suggestions={
                                  historySuggestionsByField.get(
                                    `${table.name}.${col.name}`,
                                  ) ?? []
                                }
                                onChange={(v) => updateSubSchemaRow(table, rIdx, col, v)}
                              />
                            </td>
                          );
                        })}
                        <td className="px-3 py-1.5 text-right">
                          <button
                            type="button"
                            onClick={() => removeSubSchemaRow(table, rIdx)}
                            className="p-1 rounded text-slate-400 hover:text-rose-600"
                            title="Remove line item"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })}

      {errorMsg && (
        <div className="mx-5 mb-4 px-3.5 py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div className="text-[11px] text-slate-500">
          {config.constraints.length > 0 && (
            <span className="mr-3">
              Guards: {config.constraints.map((c) => c.name).join(', ')}
            </span>
          )}
          {config.automations.length > 0 && (
            <span>
              Automations: {config.automations.map((a) => a.name).join(', ')}
            </span>
          )}
        </div>

        <button
          type="submit"
          disabled={isSaving}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-white shadow-xs transition-colors disabled:opacity-50 ${
            isGovernanceMode
              ? 'bg-amber-600 hover:bg-amber-700'
              : 'bg-indigo-600 hover:bg-indigo-700'
          }`}
        >
          {isSaving ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : isGovernanceMode ? (
            <ShieldAlert className="w-4 h-4" />
          ) : isEdit ? (
            <Save className="w-4 h-4" />
          ) : (
            <PlusCircle className="w-4 h-4" />
          )}
          {isGovernanceMode
            ? 'Submit Change Request'
            : isEdit
              ? 'Save Changes'
              : 'Create Record'}
        </button>
      </div>
      </div>
    </form>
  );
};

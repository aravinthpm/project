import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Code2,
  Play,
  RotateCcw,
} from 'lucide-react';
import { parseOmd } from '../omd/parser';
import { OmdModuleRecord } from '../omd/types';

interface OmdEditorProps {
  moduleRecord: OmdModuleRecord;
  onSaveSource: (updatedSource: string) => Promise<void>;
}

export const OmdEditor: React.FC<OmdEditorProps> = ({
  moduleRecord,
  onSaveSource,
}) => {
  const [draftSource, setDraftSource] = useState(moduleRecord.source);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  useEffect(() => {
    setDraftSource(moduleRecord.source);
    setSaveSuccess(false);
  }, [moduleRecord.id, moduleRecord.source]);

  const parseResult = useMemo(() => parseOmd(draftSource), [draftSource]);
  const isDirty = draftSource !== moduleRecord.source;

  const handleSave = async () => {
    if (!parseResult.ok) return;
    setSaving(true);
    try {
      await onSaveSource(draftSource);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-5 gap-5">
      {/* Left: .omd Code Editor */}
      <div className="xl:col-span-3 keep-dark bg-slate-900 rounded-xl border border-slate-800 overflow-hidden shadow-sm flex flex-col">
        <div className="px-4 py-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Code2 className="w-4 h-4 text-indigo-400" />
            <span className="text-xs font-mono font-medium text-slate-200">
              {moduleRecord.filename}
            </span>
            {isDirty && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                Unsaved
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {isDirty && (
              <button
                type="button"
                onClick={() => setDraftSource(moduleRecord.source)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Revert
              </button>
            )}
            <button
              type="button"
              onClick={handleSave}
              disabled={!parseResult.ok || saving || !isDirty}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40 transition-colors"
            >
              <Play className="w-3.5 h-3.5" />
              {saving ? 'Compiling...' : 'Save & Compile'}
            </button>
          </div>
        </div>

        <textarea
          value={draftSource}
          onChange={(e) => {
            setDraftSource(e.target.value);
            setSaveSuccess(false);
          }}
          spellCheck={false}
          className="w-full flex-1 min-h-[540px] p-4 bg-slate-900 text-slate-100 font-mono text-xs leading-6 focus:outline-none resize-y"
        />
      </div>

      {/* Right: Live Compiler Output & AST Inspector */}
      <div className="xl:col-span-2 space-y-4">
        <div
          className={`rounded-xl border p-4 ${
            parseResult.ok
              ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {parseResult.ok ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span className="text-sm font-semibold">
              {parseResult.ok
                ? saveSuccess
                  ? 'Compiled & saved to module catalog'
                  : 'Valid .omd syntax'
                : `${parseResult.errors.length} Syntax Error(s)`}
            </span>
          </div>

          {!parseResult.ok && (
            <ul className="mt-3 space-y-1.5 text-xs font-mono">
              {parseResult.errors.map((err, idx) => (
                <li
                  key={idx}
                  className="bg-white/80 px-2.5 py-1.5 rounded border border-rose-200 text-rose-800"
                >
                  Line {err.line}:{err.column} — {err.message}
                </li>
              ))}
            </ul>
          )}
        </div>

        {parseResult.ok && (
          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-3">
              Compiled AST Summary
            </h4>
            <div className="space-y-3 text-xs">
              <div className="flex justify-between py-1.5 border-b border-slate-100">
                <span className="text-slate-500">Child Branch DB</span>
                <span className="font-mono font-medium text-indigo-600">
                  omd_branch_{parseResult.config.database.branch}
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100">
                <span className="text-slate-500">Store / Primary Key</span>
                <span className="font-mono text-slate-800">
                  {parseResult.config.database.store} ({parseResult.config.database.primary_key})
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100">
                <span className="text-slate-500">Schema Fields</span>
                <span className="font-mono text-slate-800">
                  {parseResult.config.schema.length} fields
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100">
                <span className="text-slate-500">@correlations Links</span>
                <span className="font-mono text-slate-800">
                  {parseResult.config.correlations.length} cross-branch
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100">
                <span className="text-slate-500">@automation Rules/Triggers</span>
                <span className="font-mono text-slate-800">
                  {parseResult.config.automations.length} active
                </span>
              </div>
              <div className="flex justify-between py-1.5">
                <span className="text-slate-500">@views KPIs</span>
                <span className="font-mono text-slate-800">
                  {parseResult.config.views.length} cards
                </span>
              </div>
            </div>

            <div className="mt-4">
              <span className="block text-[11px] font-medium text-slate-500 mb-1.5">
                Parsed JSON AST
              </span>
              <pre className="max-h-72 overflow-auto p-3 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-mono text-slate-700">
                {JSON.stringify(parseResult.config, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

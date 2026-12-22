import React, { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, FilePlus2, X } from 'lucide-react';
import { parseOmd } from '../omd/parser';
import { OmdConfig } from '../omd/types';

interface NewModuleModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreate: (payload: {
    title: string;
    filename: string;
    source: string;
    config: OmdConfig;
  }) => Promise<void>;
}

const STARTER_OMD = `@meta {
  title: "Quality Inspections"
  code: "QC"
  icon: "ShieldCheck"
  category: "Quality"
  schema_version: 1
}

@database {
  branch: "quality_branch"
  store: "qc_inspections"
  primary_key: "qc_id"
  auto_id_format: "QC-2026-{SEQ:4}"
}

@access {
  roles: ["admin", "owner", "floor_supervisor"]
  screen_view: ["admin", "owner", "floor_supervisor"]
  can_create: ["admin", "owner", "floor_supervisor"]
  can_edit: ["admin", "owner"]
  can_delete: ["admin"]
}

@schema {
  field "qc_id" {
    label: "Inspection ID"
    db_type: "string"
    ui_input: "readonly_badge"
    show_in_form: true
    show_in_table: true
  }
  field "batch_ref" {
    label: "Batch ID"
    db_type: "foreign_key"
    ui_input: "searchable_dropdown"
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "hardness_hrc" {
    label: "Hardness (HRC)"
    db_type: "float"
    ui_input: "number_box"
    min: 10
    required: true
    show_in_form: true
    show_in_table: true
  }
  field "verdict" {
    label: "QC Verdict"
    db_type: "enum"
    ui_input: "segmented_buttons"
    options: ["Pass", "Rework", "Scrap"]
    default: "Pass"
    show_in_form: true
    show_in_table: true
  }
}

@correlations {
  link "batch_ref" {
    target_branch: "production_branch"
    target_store: "batch_logs"
    key_field: "batch_id"
    display_field: "batch_id"
    subtext_field: "status"
  }
}

@views {
  kpi "Total Inspections" {
    aggregate: "COUNT(qc_id)"
  }
  kpi "Passed Batches" {
    aggregate: "COUNT(qc_id)"
    filter: "verdict == 'Pass'"
  }
}`;

export const NewModuleModal: React.FC<NewModuleModalProps> = ({
  isOpen,
  onClose,
  onCreate,
}) => {
  const [title, setTitle] = useState('QC Inspections');
  const [filename, setFilename] = useState('qc_inspections.omd');
  const [source, setSource] = useState(STARTER_OMD);
  const [creating, setCreating] = useState(false);

  const parsed = useMemo(() => parseOmd(source), [source]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!parsed.ok || !title.trim() || !filename.trim()) return;
    setCreating(true);
    try {
      await onCreate({
        title: title.trim(),
        filename: filename.trim().endsWith('.omd')
          ? filename.trim()
          : `${filename.trim()}.omd`,
        source,
        config: parsed.config,
      });
      onClose();
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-3xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FilePlus2 className="w-4 h-4 text-indigo-600" />
            <h2 className="text-sm font-semibold text-slate-900">
              Create New .omd Operational Module
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Module Display Title
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                .omd Filename
              </label>
              <input
                type="text"
                value={filename}
                onChange={(e) => setFilename(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-medium text-slate-700">
                Operational Markdown Source
              </label>
              {parsed.ok ? (
                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Valid ({parsed.config.database.branch}.{parsed.config.database.store})
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] text-rose-600 font-medium">
                  <AlertCircle className="w-3.5 h-3.5" />
                  Line {parsed.errors[0]?.line}: {parsed.errors[0]?.message}
                </span>
              )}
            </div>
            <textarea
              value={source}
              onChange={(e) => setSource(e.target.value)}
              spellCheck={false}
              rows={15}
              className="w-full rounded-xl border border-slate-800 keep-dark bg-slate-950 text-slate-100 p-4 font-mono text-xs leading-5 focus:outline-none"
            />
          </div>

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!parsed.ok || creating}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-40"
            >
              {creating ? 'Creating Branch...' : 'Compile & Mount Module'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

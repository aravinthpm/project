import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  CheckCircle2,
  Code2,
  Database,
  Download,
  FileSpreadsheet,
  FileUp,
  GitBranch,
  Landmark,
  Sparkles,
  Upload,
} from 'lucide-react';
import { branchManager } from '../db/branchManager';
import { RecordData } from '../omd/evaluator';
import { parseOmd } from '../omd/parser';
import { OmdConfig, OmdModuleRecord } from '../omd/types';
import { DemoUser } from '../types/auth';
import {
  GeneratedOmdMigration,
  generateOmdFromSpreadsheet,
  MigrationStorageMode,
} from '../utils/excelToOmd';
import {
  downloadSampleExcelTemplate,
  exportModuleData,
  generateTallyXml,
  tallyVoucherType,
  triggerDownload,
} from '../utils/tallyExport';

interface ImportExportHubProps {
  currentUser: DemoUser;
  modules: OmdModuleRecord[];
  companyName?: string;
  onImportComplete: (moduleId: string) => void;
  onProvisionMigratedModule: (payload: {
    title: string;
    filename: string;
    source: string;
    config: OmdConfig;
    rows: Record<string, unknown>[];
  }) => Promise<void>;
}

export const ImportExportHub: React.FC<ImportExportHubProps> = ({
  currentUser,
  modules,
  companyName,
  onImportComplete,
  onProvisionMigratedModule,
}) => {
  const visibleModules = useMemo(
    () =>
      modules.filter((m) => {
        const parsed = parseOmd(m.source);
        return parsed.ok && parsed.config.access.screen_view.includes(currentUser.role);
      }),
    [modules, currentUser.role],
  );

  const [hubTab, setHubTab] = useState<'excel_to_omd' | 'import_existing' | 'tally_export'>(
    'excel_to_omd',
  );

  // Tab 1: Excel -> Auto-Generate .omd & Migrate
  const [wbSheets, setWbSheets] = useState<
    { sheetName: string; rows: Record<string, unknown>[] }[]
  >([]);
  const [storageMode, setStorageMode] =
    useState<MigrationStorageMode>('isolated_branches');
  const [sharedBranchName, setSharedBranchName] = useState('migrated_ops_branch');
  const [subPageCol, setSubPageCol] = useState('');
  const [generatedList, setGeneratedList] = useState<GeneratedOmdMigration[]>([]);
  const [provisioning, setProvisioning] = useState(false);
  const [migrationBanner, setMigrationBanner] = useState<string | null>(null);

  // Tab 2 & 3: Existing Module Import & Tally Export
  const [selectedModuleId, setSelectedModuleId] = useState<string>(
    visibleModules.find((m) => m.id === 'outlet_sales')?.id ??
      visibleModules[0]?.id ??
      '',
  );
  const [records, setRecords] = useState<RecordData[]>([]);
  const [sheetHeaders, setSheetHeaders] = useState<string[]>([]);
  const [sheetRows, setSheetRows] = useState<Record<string, unknown>[]>([]);
  const [columnMap, setColumnMap] = useState<Record<string, string>>({});
  const [importStatus, setImportStatus] = useState<{
    imported: number;
    skipped: number;
    errors: string[];
  } | null>(null);
  const [importing, setImporting] = useState(false);
  const [showXmlPreview, setShowXmlPreview] = useState(false);

  const selectedModule = useMemo(
    () => visibleModules.find((m) => m.id === selectedModuleId) ?? visibleModules[0],
    [visibleModules, selectedModuleId],
  );

  const parsedConfig = useMemo(() => {
    if (!selectedModule) return null;
    const res = parseOmd(selectedModule.source);
    return res.ok ? res.config : null;
  }, [selectedModule]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!parsedConfig) {
        setRecords([]);
        return;
      }
      const rows = await branchManager.readBranchSnapshot(parsedConfig, currentUser);
      if (!cancelled) setRecords(rows);
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [parsedConfig, currentUser, importStatus]);

  // Re-generate .omd previews whenever workbook sheets or storageMode changes
  useEffect(() => {
    if (wbSheets.length === 0) {
      setGeneratedList([]);
      return;
    }
    const gens = wbSheets.map((s) =>
      generateOmdFromSpreadsheet({
        sheetName: s.sheetName,
        moduleTitle: s.sheetName,
        storageMode,
        sharedBranchName,
        subPageColumn: subPageCol || undefined,
        rows: s.rows,
      }),
    );
    setGeneratedList(gens);
  }, [wbSheets, storageMode, sharedBranchName, subPageCol]);

  const handleExcelToOmdUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMigrationBanner(null);

    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array' });
    const sheets: { sheetName: string; rows: Record<string, unknown>[] }[] = [];

    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
        defval: '',
      });
      if (rows.length > 0) {
        sheets.push({ sheetName, rows });
      }
    }

    setWbSheets(sheets);
    if (sheets[0] && sheets[0].rows[0]) {
      const headers = Object.keys(sheets[0].rows[0]);
      const candidate =
        headers.find((h) => /outlet|campaign|event|branch|store|category/i.test(h)) ??
        headers[0] ??
        '';
      setSubPageCol(candidate);
    }
  };

  const handleLoadSampleMultiSheet = () => {
    setMigrationBanner(null);
    setWbSheets([
      {
        sheetName: 'Campaign_Leads',
        rows: [
          {
            Campaign: 'Diwali_Promo_2026',
            Lead_Name: 'Suresh Auto Mart',
            City: 'Pune',
            Spend_INR: 18500,
            Expected_Revenue_INR: 95000,
            Stage: 'Qualified',
          },
          {
            Campaign: 'Diwali_Promo_2026',
            Lead_Name: 'Shree Ganesh Hardware',
            City: 'Nashik',
            Spend_INR: 12000,
            Expected_Revenue_INR: 62000,
            Stage: 'Converted',
          },
          {
            Campaign: 'EV_Expo_Campaign',
            Lead_Name: 'VoltMobility Spares',
            City: 'Bengaluru',
            Spend_INR: 34000,
            Expected_Revenue_INR: 180000,
            Stage: 'New',
          },
        ],
      },
      {
        sheetName: 'Marketing_Expenses',
        rows: [
          {
            Campaign: 'Diwali_Promo_2026',
            Channel: 'Meta_Ads',
            Amount_INR: 15000,
            Date: '2026-12-01',
          },
          {
            Campaign: 'EV_Expo_Campaign',
            Channel: 'Print_Banners',
            Amount_INR: 22000,
            Date: '2026-12-04',
          },
        ],
      },
    ]);
    setSubPageCol('Campaign');
  };

  const handleProvisionAll = async () => {
    if (generatedList.length === 0) return;
    setProvisioning(true);
    try {
      for (const gen of generatedList) {
        await onProvisionMigratedModule({
          title: gen.title,
          filename: gen.filename,
          source: gen.source,
          config: gen.config,
          rows: gen.mappedRows,
        });
      }
      setMigrationBanner(
        `Generated ${generatedList.length} .omd module(s) and migrated ${generatedList.reduce(
          (a, b) => a + b.mappedRows.length,
          0,
        )} rows into ${
          storageMode === 'shared_branch'
            ? `shared branch "${sharedBranchName}"`
            : 'isolated child branches'
        }.`,
      );
      setWbSheets([]);
    } finally {
      setProvisioning(false);
    }
  };

  const handleExistingFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file || !parsedConfig) return;
    setImportStatus(null);

    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array' });
    const firstSheet = workbook.SheetNames[0];
    const sheet = workbook.Sheets[firstSheet];
    const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
      defval: '',
    });

    if (jsonRows.length === 0) return;

    const headers = Object.keys(jsonRows[0]);
    setSheetHeaders(headers);
    setSheetRows(jsonRows);

    const autoMap: Record<string, string> = {};
    for (const h of headers) {
      const norm = h.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
      const matched = parsedConfig.schema.find(
        (f) =>
          f.name.toLowerCase().replace(/[^a-z0-9]/g, '') === norm ||
          f.label.toLowerCase().replace(/[^a-z0-9]/g, '') === norm,
      );
      if (matched) {
        autoMap[h] = matched.name;
      } else if (parsedConfig.sub_schemas.some((s) => s.name === h.trim())) {
        autoMap[h] = h.trim();
      }
    }
    setColumnMap(autoMap);
  };

  const handleRunImport = async () => {
    if (!parsedConfig || !selectedModule || sheetRows.length === 0) return;
    setImporting(true);
    try {
      const mappedRows: RecordData[] = sheetRows.map((rawRow) => {
        const rec: RecordData = {};
        for (const [srcCol, targetField] of Object.entries(columnMap)) {
          if (!targetField) continue;
          let val = rawRow[srcCol];
          if (
            typeof val === 'string' &&
            (val.trim().startsWith('[') || val.trim().startsWith('{'))
          ) {
            try {
              val = JSON.parse(val);
            } catch {
              // keep string
            }
          }
          const fieldDef = parsedConfig.schema.find((f) => f.name === targetField);
          if (
            fieldDef &&
            (fieldDef.db_type === 'integer' ||
              fieldDef.db_type === 'float' ||
              fieldDef.db_type === 'currency') &&
            val !== ''
          ) {
            const num = Number(val);
            if (!Number.isNaN(num)) val = num;
          }
          rec[targetField] = val;
        }
        return rec;
      });

      const res = await branchManager.bulkImportRecords(
        parsedConfig,
        mappedRows,
        currentUser,
      );
      setImportStatus(res);
      setSheetRows([]);
      setSheetHeaders([]);
      onImportComplete(selectedModule.id);
    } catch (err) {
      setImportStatus({
        imported: 0,
        skipped: sheetRows.length,
        errors: [err instanceof Error ? err.message : String(err)],
      });
    } finally {
      setImporting(false);
    }
  };

  const tallyKind = parsedConfig ? tallyVoucherType(parsedConfig) : null;
  const tallyPreview = useMemo(() => {
    if (!parsedConfig || !showXmlPreview) return '';
    return generateTallyXml(parsedConfig, records.slice(0, 5), companyName);
  }, [parsedConfig, records, showXmlPreview, companyName]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center">
            <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Excel-to-.omd Generator, Migration &amp; Tally Export
            </h2>
            <p className="text-xs text-slate-500">
              Turn existing Excel/CSV templates straight into `.omd` modules (same or isolated databases) or export CA-ready Tally XML.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 self-start">
          <button
            type="button"
            onClick={() => setHubTab('excel_to_omd')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              hubTab === 'excel_to_omd'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Excel → .omd Studio
          </button>
          <button
            type="button"
            onClick={() => setHubTab('import_existing')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              hubTab === 'import_existing'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Import into Module
          </button>
          <button
            type="button"
            onClick={() => setHubTab('tally_export')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              hubTab === 'tally_export'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Tally XML &amp; CA Export
          </button>
        </div>
      </div>

      {/* TAB 1: EXCEL -> AUTO-GENERATE .OMD */}
      {hubTab === 'excel_to_omd' && (
        <div className="space-y-5">
          {migrationBanner && (
            <div className="px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{migrationBanner}</span>
            </div>
          )}

          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Step 1: Upload Existing Excel (.xlsx/.xls) or CSV Template
                </h3>
                <p className="text-xs text-slate-500">
                  Every sheet is analyzed to infer field types and generate clean `.omd` files automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={handleLoadSampleMultiSheet}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Load Sample 2-Sheet Campaign Workbook
              </button>
            </div>

            <label className="block border-2 border-dashed border-slate-300 hover:border-indigo-400 rounded-xl p-6 text-center cursor-pointer transition-colors bg-slate-50/50">
              <Upload className="w-6 h-6 text-indigo-500 mx-auto mb-2" />
              <div className="text-xs font-semibold text-slate-800">
                Click or drop an Excel / CSV file to auto-generate .omd schema + data
              </div>
              <input
                type="file"
                accept=".csv,.xlsx,.xls"
                onChange={handleExcelToOmdUpload}
                className="hidden"
              />
            </label>

            {wbSheets.length > 0 && (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="text-xs font-semibold text-slate-800">
                  Step 2: Choose Database Isolation Strategy ({wbSheets.length} sheet
                  {wbSheets.length > 1 ? 's' : ''} loaded)
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <button
                    type="button"
                    onClick={() => setStorageMode('isolated_branches')}
                    className={`text-left p-3 rounded-xl border text-xs transition-all ${
                      storageMode === 'isolated_branches'
                        ? 'bg-indigo-50 border-indigo-400 text-indigo-950'
                        : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    <div className="font-semibold flex items-center gap-1.5">
                      <GitBranch className="w-3.5 h-3.5 text-indigo-600" />
                      Separate Child-Branch DBs
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Each sheet gets its own isolated IndexedDB database (`omd_branch_*`).
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setStorageMode('shared_branch')}
                    className={`text-left p-3 rounded-xl border text-xs transition-all ${
                      storageMode === 'shared_branch'
                        ? 'bg-indigo-50 border-indigo-400 text-indigo-950'
                        : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    <div className="font-semibold flex items-center gap-1.5">
                      <Database className="w-3.5 h-3.5 text-emerald-600" />
                      Same Shared Database
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Put all sheets as separate stores inside one shared branch DB.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setStorageMode('sub_pages')}
                    className={`text-left p-3 rounded-xl border text-xs transition-all ${
                      storageMode === 'sub_pages'
                        ? 'bg-indigo-50 border-indigo-400 text-indigo-950'
                        : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    <div className="font-semibold flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                      Group into @sub_pages
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Split rows into clean clickable sub-pages by Campaign/Outlet column.
                    </p>
                  </button>
                </div>

                {storageMode === 'shared_branch' && (
                  <div className="flex items-center gap-2 text-xs">
                    <label className="font-medium text-slate-600">
                      Shared Branch Name:
                    </label>
                    <input
                      type="text"
                      value={sharedBranchName}
                      onChange={(e) => setSharedBranchName(e.target.value)}
                      className="px-2.5 py-1 text-xs font-mono bg-white border border-slate-300 rounded-md"
                    />
                  </div>
                )}

                {storageMode === 'sub_pages' && wbSheets[0]?.rows[0] && (
                  <div className="flex items-center gap-2 text-xs">
                    <label className="font-medium text-slate-600">
                      Group Sub-Pages by Column:
                    </label>
                    <select
                      value={subPageCol}
                      onChange={(e) => setSubPageCol(e.target.value)}
                      className="px-2.5 py-1 text-xs bg-white border border-slate-300 rounded-md"
                    >
                      {Object.keys(wbSheets[0].rows[0]).map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}
          </div>

          {generatedList.length > 0 && (
            <div className="space-y-4">
              {generatedList.map((gen) => (
                <div
                  key={gen.filename}
                  className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs"
                >
                  <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs">
                      <Code2 className="w-4 h-4 text-indigo-600" />
                      <span className="font-mono font-semibold text-slate-900">
                        {gen.filename}
                      </span>
                      <span className="text-slate-500">
                        → branch: <code className="font-mono">{gen.branch}</code> ·{' '}
                        {gen.mappedRows.length} rows
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        triggerDownload(gen.source, gen.filename, 'text/plain')
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-white hover:bg-slate-100 text-slate-700 border border-slate-300"
                    >
                      <Download className="w-3 h-3" />
                      Download .omd
                    </button>
                  </div>
                  <pre className="keep-dark p-4 bg-slate-900 text-slate-100 font-mono text-[11px] leading-5 max-h-60 overflow-auto">
                    {gen.source}
                  </pre>
                </div>
              ))}

              <button
                type="button"
                disabled={provisioning}
                onClick={() => void handleProvisionAll()}
                className="w-full py-3 rounded-xl text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm disabled:opacity-50"
              >
                {provisioning
                  ? 'Provisioning Databases & Importing Rows...'
                  : `Create ${generatedList.length} Live .omd Module(s) & Import ${generatedList.reduce(
                      (a, b) => a + b.mappedRows.length,
                      0,
                    )} Rows`}
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: IMPORT INTO EXISTING MODULE */}
      {hubTab === 'import_existing' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileUp className="w-4 h-4 text-indigo-600" />
              <h3 className="text-sm font-semibold text-slate-800">
                Import Spreadsheet Rows into Existing Module
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={selectedModuleId}
                onChange={(e) => {
                  setSelectedModuleId(e.target.value);
                  setSheetHeaders([]);
                  setSheetRows([]);
                  setImportStatus(null);
                }}
                className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg"
              >
                {visibleModules.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title} ({m.filename})
                  </option>
                ))}
              </select>
              {parsedConfig && (
                <button
                  type="button"
                  onClick={() => downloadSampleExcelTemplate(parsedConfig)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-700"
                >
                  <Download className="w-3.5 h-3.5" />
                  Template
                </button>
              )}
            </div>
          </div>

          <div className="p-5 space-y-4">
            <label className="block border-2 border-dashed border-slate-300 hover:border-indigo-400 rounded-xl p-6 text-center cursor-pointer transition-colors bg-slate-50/50">
              <Upload className="w-6 h-6 text-indigo-500 mx-auto mb-2" />
              <div className="text-xs font-semibold text-slate-800">
                Drop or click to upload .xlsx, .xls, or .csv
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                Cross-outlet rows are strictly validated against your account&apos;s{' '}
                <code className="font-mono">@tenancy</code> permissions.
              </p>
              <input
                type="file"
                accept=".csv,.xlsx,.xls"
                onChange={handleExistingFileUpload}
                className="hidden"
              />
            </label>

            {importStatus && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  Imported {importStatus.imported} rows into{' '}
                  <code className="font-mono">{parsedConfig?.database.branch}</code>
                  {importStatus.skipped > 0 && ` (${importStatus.skipped} skipped)`}
                </div>
                {importStatus.errors.slice(0, 4).map((err, i) => (
                  <p key={i} className="text-[11px] text-rose-700">
                    {err}
                  </p>
                ))}
              </div>
            )}

            {sheetHeaders.length > 0 && parsedConfig && (
              <div className="space-y-3">
                <div className="text-xs font-semibold text-slate-700">
                  Column Mapping ({sheetRows.length} rows detected)
                </div>
                <div className="max-h-52 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                  {sheetHeaders.map((h) => (
                    <div
                      key={h}
                      className="px-3 py-2 flex items-center justify-between gap-3 text-xs"
                    >
                      <span className="font-mono text-slate-700 truncate">{h}</span>
                      <select
                        value={columnMap[h] ?? ''}
                        onChange={(e) =>
                          setColumnMap((prev) => ({ ...prev, [h]: e.target.value }))
                        }
                        className="px-2 py-1 text-xs border border-slate-300 rounded-md bg-white"
                      >
                        <option value="">-- Skip column --</option>
                        {parsedConfig.schema.map((f) => (
                          <option key={f.name} value={f.name}>
                            {f.label} ({f.name})
                          </option>
                        ))}
                        {parsedConfig.sub_schemas.map((s) => (
                          <option key={s.name} value={s.name}>
                            [Sub-table] {s.label} ({s.name})
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  disabled={importing}
                  onClick={() => void handleRunImport()}
                  className="w-full py-2.5 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs disabled:opacity-50"
                >
                  {importing
                    ? 'Migrating Rows...'
                    : `Import ${sheetRows.length} Rows into ${parsedConfig.database.branch}`}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: TALLY XML & CA EXPORT */}
      {hubTab === 'tally_export' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Landmark className="w-4 h-4 text-emerald-600" />
              <h3 className="text-sm font-semibold text-slate-800">
                Tally Prime XML &amp; CA Audit Export
              </h3>
            </div>
            <div className="flex items-center gap-3">
              <select
                value={selectedModuleId}
                onChange={(e) => setSelectedModuleId(e.target.value)}
                className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg"
              >
                {visibleModules.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title} ({m.filename})
                  </option>
                ))}
              </select>
              <span className="font-mono text-[11px] text-slate-500">
                {records.length} scoped records
              </span>
            </div>
          </div>

          <div className="p-5 space-y-4">
            <p className="text-xs text-slate-600 leading-relaxed">
              Generate Chartered Accountant-ready <strong>Tally XML</strong> vouchers
              (including Cost Centres per <code className="font-mono">outlet_id</code>,
              Party Ledgers, and Inventory Entries) or clean Excel/CSV ledgers.
            </p>

            {parsedConfig && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {tallyKind && (
                  <button
                    type="button"
                    onClick={() => exportModuleData(parsedConfig, records, 'tally_xml', companyName)}
                    className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors"
                  >
                    <Landmark className="w-4 h-4" />
                    Tally XML
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => exportModuleData(parsedConfig, records, 'xlsx')}
                  className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-xs font-semibold keep-dark bg-slate-900 hover:bg-slate-800 text-white shadow-xs transition-colors"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  Excel (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={() => exportModuleData(parsedConfig, records, 'csv')}
                  className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export CSV
                </button>
                <button
                  type="button"
                  onClick={() => exportModuleData(parsedConfig, records, 'json')}
                  className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export JSON
                </button>
              </div>
            )}

            {tallyKind ? (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setShowXmlPreview((p) => !p)}
                  className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
                >
                  {showXmlPreview ? 'Hide Tally XML Preview' : 'Preview Tally XML Output'}
                </button>
                {showXmlPreview && (
                  <pre className="mt-2 max-h-60 overflow-auto p-3 rounded-xl keep-dark bg-slate-900 text-emerald-300 font-mono text-[10px] leading-4">
                    {tallyPreview || 'No records to preview.'}
                  </pre>
                )}
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">
                Tally vouchers come from sales, purchase, return and expense registers; this module keeps none.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

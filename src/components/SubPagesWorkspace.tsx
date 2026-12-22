import React, { useCallback, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  CalendarDays,
  CheckCircle2,
  Contact,
  FileUp,
  MapPin,
  MessageSquareHeart,
  Plus,
  Sparkles,
  Users,
  Wallet,
  Zap,
} from 'lucide-react';
import { branchManager } from '../db/branchManager';
import { RecordData } from '../omd/evaluator';
import { parseOmd } from '../omd/parser';
import { FieldSchema, OmdConfig, OmdModuleRecord } from '../omd/types';
import { DemoUser } from '../types/auth';
import { parseQuickCaptureLine } from '../utils/quickCapture';

interface SubPagesWorkspaceProps {
  parentModule: OmdModuleRecord;
  parentConfig: OmdConfig;
  allModules: OmdModuleRecord[];
  currentUser: DemoUser;
  pages: RecordData[];
  onRefreshParent: () => Promise<void>;
  onModulesUpdated: () => Promise<void>;
}

export const SubPagesWorkspace: React.FC<SubPagesWorkspaceProps> = ({
  parentModule,
  parentConfig,
  allModules,
  currentUser,
  pages,
  onRefreshParent,
  onModulesUpdated,
}) => {
  const subCfg = parentConfig.sub_pages!;
  const pk = parentConfig.database.primary_key;
  const titleField = subCfg.page_title_field;

  const [selectedPageId, setSelectedPageId] = useState<string>(
    String(pages[0]?.[pk] ?? ''),
  );
  const [stageFilter, setStageFilter] = useState<string>('ALL');
  const [showNewPageForm, setShowNewPageForm] = useState(false);
  const [newPageTitle, setNewPageTitle] = useState('');
  const [newPageCode, setNewPageCode] = useState('');
  const [newPageVenue, setNewPageVenue] = useState('');
  const [newPageBudget, setNewPageBudget] = useState('300000');

  // Child datasets for the selected Event / Campaign Sub-Page
  const [expenses, setExpenses] = useState<RecordData[]>([]);
  const [roster, setRoster] = useState<RecordData[]>([]);
  const [reviews, setReviews] = useState<RecordData[]>([]);
  const [crmContacts, setCrmContacts] = useState<RecordData[]>([]);

  // Quick Spend shorthand input (Anti-burden capture)
  const [quickSpendText, setQuickSpendText] = useState('');
  const [quickRosterName, setQuickRosterName] = useState('');
  const [quickRosterCrmId, setQuickRosterCrmId] = useState('');
  const [quickRosterRole, setQuickRosterRole] = useState('Stall_Exhibitor');
  const [quickRosterStall, setQuickRosterStall] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // On-the-fly dynamic field creator
  const [showAddField, setShowAddField] = useState(false);
  const [dynFieldLabel, setDynFieldLabel] = useState('');
  const [dynFieldType, setDynFieldType] = useState<'string' | 'currency' | 'integer'>('string');

  useEffect(() => {
    if (pages.length > 0 && !pages.some((p) => String(p[pk]) === selectedPageId)) {
      setSelectedPageId(String(pages[0][pk]));
    }
  }, [pages, pk, selectedPageId]);

  const selectedPage = useMemo(
    () => pages.find((p) => String(p[pk]) === selectedPageId) ?? pages[0],
    [pages, pk, selectedPageId],
  );

  const expensesMod = allModules.find((m) => m.id === 'event_budget_ops');
  const rosterMod = allModules.find((m) => m.id === 'event_participation');
  const reviewsMod = allModules.find((m) => m.id === 'event_reviews');
  const crmMod = allModules.find((m) => m.id === 'event_crm');

  const expensesCfg = useMemo(() => {
    const p = expensesMod ? parseOmd(expensesMod.source) : null;
    return p && p.ok ? p.config : null;
  }, [expensesMod]);

  const rosterCfg = useMemo(() => {
    const p = rosterMod ? parseOmd(rosterMod.source) : null;
    return p && p.ok ? p.config : null;
  }, [rosterMod]);

  const reviewsCfg = useMemo(() => {
    const p = reviewsMod ? parseOmd(reviewsMod.source) : null;
    return p && p.ok ? p.config : null;
  }, [reviewsMod]);

  const crmCfg = useMemo(() => {
    const p = crmMod ? parseOmd(crmMod.source) : null;
    return p && p.ok ? p.config : null;
  }, [crmMod]);

  const loadChildData = useCallback(async () => {
    if (!selectedPageId) return;
    if (expensesCfg) {
      const allExp = await branchManager.readBranchSnapshot(expensesCfg, currentUser);
      setExpenses(
        allExp.filter((e) => String(e[subCfg.page_field] ?? '') === selectedPageId),
      );
    }
    if (rosterCfg) {
      const allRost = await branchManager.readBranchSnapshot(rosterCfg, currentUser);
      setRoster(
        allRost.filter((r) => String(r[subCfg.page_field] ?? '') === selectedPageId),
      );
    }
    if (reviewsCfg) {
      const allRev = await branchManager.readBranchSnapshot(reviewsCfg, currentUser);
      setReviews(
        allRev.filter((r) => String(r[subCfg.page_field] ?? '') === selectedPageId),
      );
    }
    if (crmCfg) {
      const allCrm = await branchManager.readBranchSnapshot(crmCfg, currentUser);
      setCrmContacts(allCrm);
    }
  }, [selectedPageId, expensesCfg, rosterCfg, reviewsCfg, crmCfg, currentUser, subCfg.page_field]);

  useEffect(() => {
    void loadChildData();
  }, [loadChildData]);

  const handleCreateSubPage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPageTitle.trim()) return;
    const draft: RecordData = {
      [titleField]: newPageTitle.trim(),
      event_code:
        newPageCode.trim().toUpperCase() ||
        newPageTitle.trim().slice(0, 5).toUpperCase(),
      event_date: new Date().toISOString().slice(0, 10),
      venue: newPageVenue.trim() || 'Pune Convention Center',
      planned_budget_inr: Number(newPageBudget) || 250000,
      actual_spent_inr: 0,
      stage: 'Pre_Event',
    };
    const res = await branchManager.createRecordWithAutomation(
      parentConfig,
      draft,
      allModules,
      currentUser,
    );
    await onRefreshParent();
    setSelectedPageId(String(res.savedRecord[pk]));
    setShowNewPageForm(false);
    setNewPageTitle('');
    setNewPageCode('');
    setNewPageVenue('');
    setStatusMsg(`Created new event sub-page "${newPageTitle.trim()}"`);
  };

  const handleQuickSpend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expensesCfg || !selectedPageId || !quickSpendText.trim()) return;
    const parsedLine = parseQuickCaptureLine(quickSpendText, expensesCfg);
    const draft: RecordData = {
      event_id: selectedPageId,
      stage: stageFilter === 'ALL' ? String(selectedPage?.stage ?? 'On_Event') : stageFilter,
      category: 'Catering_Petty',
      spent_by: currentUser.name,
      planned_inr: 0,
      actual_spent_inr: 0,
      payment_status: 'On_Go_Paid',
      ...(parsedLine?.draft ?? {}),
    };
    if (!draft.item_or_expense) {
      draft.item_or_expense = quickSpendText.trim();
    }
    await branchManager.createRecordWithAutomation(
      expensesCfg,
      draft,
      allModules,
      currentUser,
    );
    setQuickSpendText('');
    await loadChildData();
    await onRefreshParent();
    setStatusMsg(`Logged on-the-go spend for ${String(selectedPage?.[titleField] ?? '')}`);
  };

  const handleAddFromCrmOrManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rosterCfg || !selectedPageId) return;
    const crmMatch = crmContacts.find(
      (c) => String(c.contact_id) === quickRosterCrmId,
    );
    const personName = crmMatch
      ? String(crmMatch.full_name)
      : quickRosterName.trim();
    if (!personName) return;

    await branchManager.createRecordWithAutomation(
      rosterCfg,
      {
        event_id: selectedPageId,
        crm_contact_id: crmMatch ? String(crmMatch.contact_id) : '',
        person_name: personName,
        organization: crmMatch ? String(crmMatch.organization) : 'Walk-in / Direct',
        role_type: crmMatch ? String(crmMatch.contact_type) : quickRosterRole,
        stall_or_badge: quickRosterStall.trim() || 'PASS-NEW',
        checked_in: 'Confirmed',
      },
      allModules,
      currentUser,
    );
    setQuickRosterName('');
    setQuickRosterCrmId('');
    setQuickRosterStall('');
    await loadChildData();
    setStatusMsg(`Added ${personName} to event roster`);
  };

  const handleImportGoogleFormsReviews = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file || !reviewsCfg || !selectedPageId) return;
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      wb.Sheets[wb.SheetNames[0]],
      { defval: '' },
    );

    const mapped = rows.map((r) => ({
      event_id: selectedPageId,
      reviewer_name: String(
        r.reviewer_name ?? r.Name ?? r['Your Name'] ?? 'Anonymous Guest',
      ),
      attendee_type: String(r.attendee_type ?? r.Role ?? 'Participant'),
      rating: Number(r.rating ?? r.Rating ?? 5) || 5,
      source: 'Google_Forms',
      feedback_text: String(
        r.feedback_text ?? r.Feedback ?? r.Comments ?? 'Great event!',
      ),
    }));

    let res;
    try {
      res = await branchManager.bulkImportRecords(reviewsCfg, mapped, currentUser);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err));
      return;
    }
    await loadChildData();
    setStatusMsg(
      `Imported ${res.imported} Google Forms reviews into ${String(
        selectedPage?.[titleField] ?? '',
      )}`,
    );
  };

  const handleAddDynamicField = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dynFieldLabel.trim()) return;
    const key = dynFieldLabel
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_');
    const newField: FieldSchema = {
      name: key,
      label: dynFieldLabel.trim(),
      db_type: dynFieldType,
      ui_input:
        dynFieldType === 'currency'
          ? 'currency_box'
          : dynFieldType === 'integer'
            ? 'number_box'
            : 'text_box',
      suggest_from_history: dynFieldType === 'string',
      show_in_form: true,
      show_in_table: true,
    };
    await branchManager.addDynamicFieldToModule(parentModule, newField);
    await onModulesUpdated();
    setDynFieldLabel('');
    setShowAddField(false);
    setStatusMsg(`Added dynamic field "${newField.label}" to @schema`);
  };

  const handleUpdateEventDynamicField = async (fieldName: string, value: unknown) => {
    if (!selectedPage) return;
    await branchManager.updateRecordWithAutomation(
      parentConfig,
      { ...selectedPage, [fieldName]: value },
      currentUser,
    );
    await onRefreshParent();
  };

  const filteredExpenses = useMemo(() => {
    if (stageFilter === 'ALL') return expenses;
    return expenses.filter((e) => String(e.stage ?? '') === stageFilter);
  }, [expenses, stageFilter]);

  const plannedTotal = Number(selectedPage?.planned_budget_inr ?? 0);
  const actualTotal = expenses.reduce(
    (s, e) => s + (Number(e.actual_spent_inr) || 0),
    0,
  );
  const remainingBudget = plannedTotal - actualTotal;
  const avgRating =
    reviews.length > 0
      ? (
          reviews.reduce((s, r) => s + (Number(r.rating) || 0), 0) / reviews.length
        ).toFixed(1)
      : '--';

  const standardEventFields = new Set([
    'event_id',
    'event_code',
    'event_name',
    'event_date',
    'venue',
    'planned_budget_inr',
    'actual_spent_inr',
    'stage',
  ]);
  const dynamicCustomFields = parentConfig.schema.filter(
    (f) => !standardEventFields.has(f.name),
  );

  // Generic fallback for user-created @sub_pages modules without linked child modules
  if (!subCfg.child_modules || subCfg.child_modules.length === 0) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">
            Sub-Pages grouped by <code className="font-mono">{subCfg.page_field}</code>
          </h3>
          <span className="text-xs text-slate-500">{pages.length} total rows</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {Array.from(
            new Set(pages.map((p) => String(p[subCfg.page_field] ?? 'Default'))),
          ).map((group) => (
            <button
              key={group}
              type="button"
              onClick={() => setSelectedPageId(group)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                selectedPageId === group
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-slate-50 text-slate-700 border-slate-200'
              }`}
            >
              {group} (
              {
                pages.filter(
                  (p) => String(p[subCfg.page_field] ?? 'Default') === group,
                ).length
              }
              )
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Sub-Pages Switcher Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-indigo-600" />
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Event Sub-Pages (@sub_pages)
            </span>
          </div>
          {subCfg.allow_create_page && (
            <button
              type="button"
              onClick={() => setShowNewPageForm((p) => !p)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              <Plus className="w-3.5 h-3.5" />
              New Event Sub-Page
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {pages.map((page) => {
            const id = String(page[pk]);
            const active = id === String(selectedPage?.[pk]);
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSelectedPageId(id)}
                className={`text-left p-3.5 rounded-xl border transition-all ${
                  active
                    ? 'bg-indigo-50/80 border-indigo-400 ring-1 ring-indigo-400/40'
                    : 'bg-slate-50/70 border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded keep-dark bg-slate-900 text-white">
                    {String(page.event_code ?? id)}
                  </span>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700">
                    {String(page.stage ?? 'Pre_Event')}
                  </span>
                </div>
                <div className="mt-2 text-sm font-semibold text-slate-900 truncate">
                  {String(page[titleField] ?? id)}
                </div>
                <div className="mt-1 flex items-center gap-1 text-[11px] text-slate-500 truncate">
                  <MapPin className="w-3 h-3 shrink-0" />
                  {String(page.venue ?? '')}
                </div>
              </button>
            );
          })}
        </div>

        {showNewPageForm && (
          <form
            onSubmit={handleCreateSubPage}
            className="p-4 rounded-xl bg-indigo-50/60 border border-indigo-200 grid grid-cols-1 sm:grid-cols-5 gap-2.5"
          >
            <input
              type="text"
              value={newPageTitle}
              onChange={(e) => setNewPageTitle(e.target.value)}
              placeholder="Event Name (e.g., FinTech Expo)"
              required
              className="sm:col-span-2 px-3 py-1.5 text-xs bg-white border border-indigo-200 rounded-lg"
            />
            <input
              type="text"
              value={newPageCode}
              onChange={(e) => setNewPageCode(e.target.value)}
              placeholder="Short Code (FIN26)"
              className="px-3 py-1.5 text-xs bg-white border border-indigo-200 rounded-lg font-mono"
            />
            <input
              type="text"
              value={newPageVenue}
              onChange={(e) => setNewPageVenue(e.target.value)}
              placeholder="Venue"
              className="px-3 py-1.5 text-xs bg-white border border-indigo-200 rounded-lg"
            />
            <div className="flex gap-2">
              <input
                type="number"
                value={newPageBudget}
                onChange={(e) => setNewPageBudget(e.target.value)}
                placeholder="Budget ₹"
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-indigo-200 rounded-lg"
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 text-white shrink-0"
              >
                Create
              </button>
            </div>
          </form>
        )}
      </div>

      {statusMsg && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {selectedPage && (
        <>
          {/* Selected Event Sub-Page KPIs + Stage Controls */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-slate-900">
                    {String(selectedPage[titleField])}
                  </h3>
                  <span className="font-mono text-xs px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                    {String(selectedPage.stage)}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {String(selectedPage.event_date)} · {String(selectedPage.venue)}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {subCfg.allow_dynamic_fields && (
                  <button
                    type="button"
                    onClick={() => setShowAddField((p) => !p)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add On-The-Fly Field
                  </button>
                )}
              </div>
            </div>

            {showAddField && (
              <form
                onSubmit={handleAddDynamicField}
                className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center gap-2"
              >
                <input
                  type="text"
                  value={dynFieldLabel}
                  onChange={(e) => setDynFieldLabel(e.target.value)}
                  placeholder="New field label (e.g., Generator Backup Vendor)"
                  required
                  className="flex-1 min-w-[200px] px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                />
                <select
                  value={dynFieldType}
                  onChange={(e) =>
                    setDynFieldType(e.target.value as 'string' | 'currency' | 'integer')
                  }
                  className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                >
                  <option value="string">Text</option>
                  <option value="currency">Currency (₹)</option>
                  <option value="integer">Number</option>
                </select>
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 text-white"
                >
                  Add to Schema
                </button>
              </form>
            )}

            {/* Dynamic On-The-Fly Fields for this Event */}
            {dynamicCustomFields.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-xl bg-indigo-50/40 border border-indigo-100">
                {dynamicCustomFields.map((f) => (
                  <div key={f.name}>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      {f.label} (dynamic)
                    </label>
                    <input
                      type={f.db_type === 'string' ? 'text' : 'number'}
                      defaultValue={String(selectedPage[f.name] ?? '')}
                      onBlur={(e) =>
                        void handleUpdateEventDynamicField(f.name, e.target.value)
                      }
                      placeholder={`Enter ${f.label}...`}
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-[11px] text-slate-500">Planned Budget</div>
                <div className="text-lg font-bold text-slate-900 tabular-nums">
                  ₹{plannedTotal.toLocaleString('en-IN')}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-[11px] text-slate-500">Actual Spend</div>
                <div className="text-lg font-bold text-slate-900 tabular-nums">
                  ₹{actualTotal.toLocaleString('en-IN')}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-[11px] text-slate-500">Remaining Buffer</div>
                <div
                  className={`text-lg font-bold tabular-nums ${
                    remainingBudget < 0 ? 'text-rose-600' : 'text-emerald-700'
                  }`}
                >
                  ₹{remainingBudget.toLocaleString('en-IN')}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-[11px] text-slate-500">Roster &amp; Reviews</div>
                <div className="text-lg font-bold text-slate-900 tabular-nums">
                  {roster.length} people · {avgRating}★
                </div>
              </div>
            </div>

            {/* Pre / On / After-Event Filter Tabs */}
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              {['ALL', ...subCfg.stages].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStageFilter(st)}
                  className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                    stageFilter === st
                      ? 'keep-dark bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {st === 'ALL' ? 'All Phases' : st.replace('_', '-')}
                </button>
              ))}
            </div>
          </div>

          {/* Section 1: On-The-Go Budget & Petty Cash */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Wallet className="w-4 h-4 text-emerald-600" />
                <h4 className="text-sm font-semibold text-slate-800">
                  Budget, Things Needed &amp; On-The-Go Spends ({filteredExpenses.length})
                </h4>
              </div>
            </div>

            {/* Zero-Burden 1-Line Quick Spend Bar */}
            <form
              onSubmit={handleQuickSpend}
              className="px-5 py-3 bg-indigo-50/50 border-b border-indigo-100 flex flex-wrap items-center gap-2"
            >
              <Zap className="w-4 h-4 text-indigo-600 shrink-0" />
              <input
                type="text"
                value={quickSpendText}
                onChange={(e) => setQuickSpendText(e.target.value)}
                placeholder='1-Line Quick Spend: e.g. "2400 Stage Mic Backup by Rohan On_Event"'
                className="flex-1 min-w-[240px] px-3 py-1.5 text-xs bg-white border border-indigo-200 rounded-lg focus:outline-none focus:border-indigo-500"
              />
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white"
              >
                Log Spend
              </button>
            </form>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[10px]">
                  <tr>
                    <th className="px-4 py-2.5">Phase</th>
                    <th className="px-4 py-2.5">Item / Expense</th>
                    <th className="px-4 py-2.5">Who Spent</th>
                    <th className="px-4 py-2.5">Budgeted</th>
                    <th className="px-4 py-2.5">Actual</th>
                    <th className="px-4 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredExpenses.map((ex) => (
                    <tr key={String(ex.expense_id)}>
                      <td className="px-4 py-2.5 font-mono text-[11px]">
                        {String(ex.stage)}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-slate-800">
                        {String(ex.item_or_expense)}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {String(ex.spent_by)}
                      </td>
                      <td className="px-4 py-2.5 font-mono">
                        ₹{Number(ex.planned_inr ?? 0).toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">
                        ₹{Number(ex.actual_spent_inr ?? 0).toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 text-slate-700">
                          {String(ex.payment_status)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Section 2: Guests, Participants & Stalls (Linked to Event CRM) */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-sky-600" />
                <h4 className="text-sm font-semibold text-slate-800">
                  Guests, Participants &amp; Stalls ({roster.length})
                </h4>
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] text-indigo-600 font-medium">
                <Contact className="w-3.5 h-3.5" />
                Connected to Event CRM ({crmContacts.length} alumni)
              </span>
            </div>

            <form
              onSubmit={handleAddFromCrmOrManual}
              className="px-5 py-3 bg-sky-50/50 border-b border-sky-100 grid grid-cols-1 sm:grid-cols-5 gap-2"
            >
              <select
                value={quickRosterCrmId}
                onChange={(e) => setQuickRosterCrmId(e.target.value)}
                className="sm:col-span-2 px-2.5 py-1.5 text-xs bg-white border border-sky-200 rounded-lg"
              >
                <option value="">Pull from Event CRM (past attendees)...</option>
                {crmContacts.map((c) => (
                  <option key={String(c.contact_id)} value={String(c.contact_id)}>
                    {String(c.full_name)} — {String(c.organization)} ({String(c.contact_type)})
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={quickRosterName}
                onChange={(e) => setQuickRosterName(e.target.value)}
                disabled={Boolean(quickRosterCrmId)}
                placeholder="Or type new name..."
                className="px-2.5 py-1.5 text-xs bg-white border border-sky-200 rounded-lg disabled:bg-slate-100"
              />
              <div className="flex gap-1.5">
                <select
                  value={quickRosterRole}
                  onChange={(e) => setQuickRosterRole(e.target.value)}
                  disabled={Boolean(quickRosterCrmId)}
                  className="px-2 py-1.5 text-xs bg-white border border-sky-200 rounded-lg disabled:bg-slate-100"
                >
                  <option value="Stall_Exhibitor">Stall</option>
                  <option value="VIP_Guest">VIP Guest</option>
                  <option value="Participant">Participant</option>
                  <option value="Speaker">Speaker</option>
                </select>
                <input
                  type="text"
                  value={quickRosterStall}
                  onChange={(e) => setQuickRosterStall(e.target.value)}
                  placeholder="Stall/Pass"
                  className="w-24 px-2 py-1.5 text-xs bg-white border border-sky-200 rounded-lg font-mono"
                />
              </div>
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-600 hover:bg-sky-700 text-white"
              >
                + Onboard
              </button>
            </form>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[10px]">
                  <tr>
                    <th className="px-4 py-2.5">Name / Brand</th>
                    <th className="px-4 py-2.5">Organization</th>
                    <th className="px-4 py-2.5">Type</th>
                    <th className="px-4 py-2.5">Stall / Pass</th>
                    <th className="px-4 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {roster.map((r) => (
                    <tr key={String(r.entry_id)}>
                      <td className="px-4 py-2.5 font-medium text-slate-800">
                        {String(r.person_name)}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {String(r.organization)}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-indigo-50 text-indigo-700">
                          {String(r.role_type)}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-700">
                        {String(r.stall_or_badge)}
                      </td>
                      <td className="px-4 py-2.5">{String(r.checked_in)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Section 3: After-Event Google Forms Reviews */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MessageSquareHeart className="w-4 h-4 text-rose-500" />
                <h4 className="text-sm font-semibold text-slate-800">
                  After-Event Google Forms Reviews ({reviews.length})
                </h4>
              </div>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 cursor-pointer">
                <FileUp className="w-3.5 h-3.5 text-indigo-600" />
                Import Google Forms Excel/CSV
                <input
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  onChange={handleImportGoogleFormsReviews}
                  className="hidden"
                />
              </label>
            </div>

            <div className="divide-y divide-slate-100">
              {reviews.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  No reviews imported for this event yet. Upload a Google Forms .csv/.xlsx
                  export above!
                </div>
              ) : (
                reviews.map((rev) => (
                  <div
                    key={String(rev.review_id)}
                    className="px-5 py-3 flex items-start justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900">
                          {String(rev.reviewer_name)}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-500">{String(rev.attendee_type)}</span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 font-mono text-[10px]">
                          {String(rev.source)}
                        </span>
                      </div>
                      <p className="text-slate-700">{String(rev.feedback_text)}</p>
                    </div>
                    <span className="inline-flex items-center gap-1 font-mono font-bold text-amber-600 shrink-0">
                      <Sparkles className="w-3 h-3" />
                      {String(rev.rating)}/5
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};

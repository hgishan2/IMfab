import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  Database,
  Download,
  FolderPlus,
  Moon,
  SlidersHorizontal,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  CustomDuctTemplate,
  DuctItem,
  FabricationSettings,
  FittingType,
  FlangeType,
  GaugeType,
  InterfaceMode,
  ItemLibraryEntry,
  ManualNestLayout,
  NestedSheet,
  QuotationConfig,
  SavedJobRecord,
  WorkflowTab,
} from './types/duct';
import {
  DEFAULT_QUOTATION_CONFIG,
  getFittingCatalogEntry,
  getFlangeAllowanceMm,
  getLockProfile,
} from './lib/constants';
import {
  applyManualNestLayout,
  computePartsSignature,
  extractManualNestLayout,
  runSheetNesting,
} from './lib/nesting';
import { summarizeDuctItem } from './lib/unfolding';
import { triggerFileDownload } from './lib/exporters';
import {
  createWorkspaceBackup,
  deleteCustomTemplateFromIdb,
  deleteItemLibraryEntryFromIdb,
  deleteJobFromIdb,
  getInitialLocalSnapshot,
  LEGACY_STORAGE_KEYS,
  loadWorkspaceFromIdb,
  parseWorkspaceBackup,
  replaceAllCustomLibraryInIdb,
  replaceAllItemLibraryInIdb,
  replaceAllJobsInIdb,
  saveCustomTemplateToIdb,
  saveItemLibraryEntryToIdb,
  saveJobToIdb,
  saveWorkspaceMetaToIdb,
} from './lib/storage';
import {
  SEED_ITEM_LIBRARY,
  buildDuctItemFromLibraryEntry,
} from './lib/itemLibrary';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { TopNav } from './components/TopNav';
import { SettingsDrawer } from './components/SettingsDrawer';
import { DrawingTakeoffTab } from './components/DrawingTakeoffTab';
import { CuttingListTab } from './components/CuttingListTab';
import { SheetNestingTab } from './components/SheetNestingTab';
import { CncExportTab } from './components/CncExportTab';
import { MasterSettingsTab } from './components/MasterSettingsTab';
import { QuotationPanel } from './components/QuotationPanel';

export default function App() {
  const initialSnapshot = useMemo(() => getInitialLocalSnapshot(), []);
  const { isOnline, apiAvailable } = useOnlineStatus();
  const backupInputRef = useRef<HTMLInputElement>(null);

  const [interfaceMode, setInterfaceMode] = useState<InterfaceMode>(
    initialSnapshot.interfaceMode
  );
  const [activeTab, setActiveTab] = useState<WorkflowTab>('cutting-list');
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [isDark, setIsDark] = useState<boolean>(initialSnapshot.isDark);

  const [jobs, setJobs] = useState<SavedJobRecord[]>([initialSnapshot.job]);
  const [activeJobId, setActiveJobId] = useState<string>(initialSnapshot.job.id);
  const [settings, setSettings] = useState<FabricationSettings>(
    initialSnapshot.job.settings
  );
  const [items, setItems] = useState<DuctItem[]>(initialSnapshot.job.items);
  const [quote, setQuote] = useState<QuotationConfig>(initialSnapshot.job.quote);
  const [manualNestLayout, setManualNestLayout] = useState<ManualNestLayout | null>(
    initialSnapshot.job.manualNestLayout ?? null
  );
  const [customLibrary, setCustomLibrary] = useState<CustomDuctTemplate[]>([]);
  const [itemLibrary, setItemLibrary] = useState<ItemLibraryEntry[]>(SEED_ITEM_LIBRARY);
  const [idbReady, setIdbReady] = useState<boolean>(false);
  const [backupNotice, setBackupNotice] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  const [selectedItemId, setSelectedItemId] = useState<string | null>(
    initialSnapshot.job.items[0]?.id ?? null
  );

  // Hydrate workspace and all saved jobs from IndexedDB on boot
  useEffect(() => {
    let active = true;
    loadWorkspaceFromIdb()
      .then((hydrated) => {
        if (!active) return;
        setJobs(hydrated.jobs);
        setCustomLibrary(hydrated.customLibrary);
        setItemLibrary(hydrated.itemLibrary);
        setActiveJobId(hydrated.activeJobId);
        setInterfaceMode(hydrated.interfaceMode);
        setIsDark(hydrated.isDark);
        const current =
          hydrated.jobs.find((j) => j.id === hydrated.activeJobId) ??
          hydrated.jobs[0];
        if (current) {
          setSettings(current.settings);
          setItems(current.items);
          setQuote(current.quote);
          setManualNestLayout(current.manualNestLayout ?? null);
          setSelectedItemId(current.items[0]?.id ?? null);
        }
        setIdbReady(true);
      })
      .catch(() => {
        if (active) setIdbReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  // Keep <html> dark class + lightweight theme mirror synced
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem(
        LEGACY_STORAGE_KEYS.theme[0],
        isDark ? 'dark' : 'light'
      );
    } catch {
      // ignore storage quota errors
    }
  }, [isDark]);

  // Persist workspace metadata (activeJobId, interfaceMode, isDark) to IndexedDB
  useEffect(() => {
    if (!idbReady) return;
    const timer = window.setTimeout(() => {
      void saveWorkspaceMetaToIdb({
        activeJobId,
        interfaceMode,
        isDark,
      });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [idbReady, activeJobId, interfaceMode, isDark]);

  // Persist active job's guidelines, cutting list, nesting settings, manual nest layout, and quotation config to IndexedDB
  useEffect(() => {
    if (!idbReady) return;
    const nowIso = new Date().toISOString();
    const updatedJob: SavedJobRecord = {
      id: activeJobId,
      name: settings.projectName.trim() || 'Untitled Fabrication Job',
      updatedAt: nowIso,
      items,
      settings,
      quote,
      manualNestLayout,
    };

    setJobs((prev) => {
      const idx = prev.findIndex((j) => j.id === activeJobId);
      if (idx === -1) return [updatedJob, ...prev];
      const next = [...prev];
      next[idx] = updatedJob;
      return next;
    });

    const timer = window.setTimeout(() => {
      void saveJobToIdb(updatedJob);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [idbReady, activeJobId, items, settings, quote, manualNestLayout]);

  const handleSelectJob = (nextJobId: string) => {
    const target = jobs.find((j) => j.id === nextJobId);
    if (!target) return;
    setActiveJobId(target.id);
    setSettings(target.settings);
    setItems(target.items);
    setQuote(target.quote);
    setManualNestLayout(target.manualNestLayout ?? null);
    setSelectedItemId(target.items[0]?.id ?? null);
    setBackupNotice(null);
  };

  const handleCreateNewJob = () => {
    const nextIdx = jobs.length + 1;
    const newId = `job-${Date.now()}`;
    const newName = `HVAC Fabrication Job #${nextIdx}`;
    const newSettings: FabricationSettings = {
      ...settings,
      projectName: newName,
    };
    const newJob: SavedJobRecord = {
      id: newId,
      name: newName,
      updatedAt: new Date().toISOString(),
      items: [
        {
          id: `item-${Date.now()}`,
          itemNo: 1,
          tagSystem: 'SA-01 Supply',
          fittingType: 'Straight Duct',
          width1: 500,
          depth1: 300,
          width2: 500,
          depth2: 300,
          lengthOrRadius: settings.maxDuctLengthMm,
          angle: 0,
          flangeType: settings.defaultFlangeType,
          gauge: settings.defaultGauge,
          quantity: 1,
          foldLayoutMode: 'auto',
        },
      ],
      settings: newSettings,
      quote: {
        ...DEFAULT_QUOTATION_CONFIG,
        quoteNumber: `QT-${new Date().getFullYear()}-${String(nextIdx).padStart(4, '0')}`,
      },
      manualNestLayout: null,
    };

    setJobs((prev) => [newJob, ...prev]);
    setActiveJobId(newJob.id);
    setSettings(newJob.settings);
    setItems(newJob.items);
    setQuote(newJob.quote);
    setManualNestLayout(null);
    setSelectedItemId(newJob.items[0]?.id ?? null);
    void saveJobToIdb(newJob);
    setBackupNotice({ type: 'ok', text: `Created "${newName}" in IndexedDB.` });
  };

  const handleDeleteCurrentJob = () => {
    if (jobs.length <= 1) return;
    const removedId = activeJobId;
    const remaining = jobs.filter((j) => j.id !== removedId);
    const nextActive = remaining[0];
    setJobs(remaining);
    setActiveJobId(nextActive.id);
    setSettings(nextActive.settings);
    setItems(nextActive.items);
    setQuote(nextActive.quote);
    setManualNestLayout(nextActive.manualNestLayout ?? null);
    setSelectedItemId(nextActive.items[0]?.id ?? null);
    void deleteJobFromIdb(removedId);
    setBackupNotice({ type: 'ok', text: `Deleted job; switched to "${nextActive.name}".` });
  };

  const handleExportBackupJson = () => {
    const currentSnapshot: SavedJobRecord = {
      id: activeJobId,
      name: settings.projectName.trim() || 'Untitled Fabrication Job',
      updatedAt: new Date().toISOString(),
      items,
      settings,
      quote,
      manualNestLayout,
    };
    const mergedJobs = jobs.some((j) => j.id === activeJobId)
      ? jobs.map((j) => (j.id === activeJobId ? currentSnapshot : j))
      : [currentSnapshot, ...jobs];

    const payload = createWorkspaceBackup(
      mergedJobs,
      activeJobId,
      interfaceMode,
      isDark,
      customLibrary,
      itemLibrary
    );
    const stamp = new Date().toISOString().slice(0, 10);
    triggerFileDownload(
      `IMfab_Backup_${stamp}.json`,
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8'
    );
    setBackupNotice({
      type: 'ok',
      text: `Exported ${mergedJobs.length} job(s), ${itemLibrary.length} library items${customLibrary.length > 0 ? `, ${customLibrary.length} DXF templates` : ''} & nesting config.`,
    });
  };

  const handleImportBackupJson = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const rawText = await file.text();
      const restored = parseWorkspaceBackup(rawText);
      const nextActiveId =
        restored.activeJobId &&
        restored.jobs.some((j) => j.id === restored.activeJobId)
          ? restored.activeJobId
          : restored.jobs[0].id;
      const nextMode = restored.interfaceMode ?? interfaceMode;
      const nextDark =
        typeof restored.isDark === 'boolean' ? restored.isDark : isDark;

      await replaceAllJobsInIdb(restored.jobs, {
        activeJobId: nextActiveId,
        interfaceMode: nextMode,
        isDark: nextDark,
      });
      if (restored.customLibrary) {
        setCustomLibrary(restored.customLibrary);
        await replaceAllCustomLibraryInIdb(restored.customLibrary);
      }
      if (restored.itemLibrary) {
        setItemLibrary(restored.itemLibrary);
        await replaceAllItemLibraryInIdb(restored.itemLibrary);
      }

      const activeJob =
        restored.jobs.find((j) => j.id === nextActiveId) ?? restored.jobs[0];
      setJobs(restored.jobs);
      setActiveJobId(activeJob.id);
      setSettings(activeJob.settings);
      setItems(activeJob.items);
      setQuote(activeJob.quote);
      setManualNestLayout(activeJob.manualNestLayout ?? null);
      setSelectedItemId(activeJob.items[0]?.id ?? null);
      setInterfaceMode(nextMode);
      setIsDark(nextDark);
      setBackupNotice({
        type: 'ok',
        text: `Restored ${restored.jobs.length} job(s)${restored.itemLibrary ? `, ${restored.itemLibrary.length} library item(s)` : ''} into IndexedDB.`,
      });
    } catch (err) {
      setBackupNotice({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Invalid IMfab backup JSON file.',
      });
    }
  };

  const handleSwitchMode = (nextMode: InterfaceMode) => {
    setInterfaceMode(nextMode);
    if (nextMode === 'simple') {
      if (activeTab === 'takeoff' || activeTab === 'settings') {
        setActiveTab('cutting-list');
      } else if (activeTab === 'export') {
        setActiveTab('quotation');
      }
    } else {
      if (activeTab === 'quotation') {
        setActiveTab('export');
      }
    }
  };

  const projectTotals = useMemo(() => {
    let totalParts = 0;
    let totalArea = 0;
    let totalWeight = 0;
    let totalCorners = 0;
    for (const item of items) {
      const s = summarizeDuctItem(item, settings);
      totalParts += s.totalPartsCount;
      totalArea += s.grossAreaSqM;
      totalWeight += s.totalWeightKg;
      totalCorners += s.totalCorners;
    }
    return {
      itemCount: items.length,
      totalParts,
      totalArea,
      totalWeight,
      totalCorners,
    };
  }, [items, settings]);

  const autoNesting = useMemo(() => runSheetNesting(items, settings), [items, settings]);
  const partsSignature = useMemo(
    () => computePartsSignature(items, settings),
    [items, settings]
  );
  const { result: effectiveNesting, isManualActive, removedParts } = useMemo(
    () => applyManualNestLayout(autoNesting, manualNestLayout, partsSignature, settings),
    [autoNesting, manualNestLayout, partsSignature, settings]
  );

  const removedInstanceIds = useMemo(
    () => removedParts.map((p) => p.instanceId),
    [removedParts]
  );

  const handleCommitManualSheets = (
    nextSheets: NestedSheet[],
    nextRemovedIds: string[] = removedInstanceIds
  ) => {
    setManualNestLayout(
      extractManualNestLayout(nextSheets, partsSignature, nextRemovedIds)
    );
  };

  const handleResetAutoNest = () => {
    setManualNestLayout(null);
  };

  const handleSaveCustomTemplate = (
    tplInput: Omit<CustomDuctTemplate, 'id' | 'createdAt'>
  ): CustomDuctTemplate => {
    const saved: CustomDuctTemplate = {
      ...tplInput,
      id: `tpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
    };
    setCustomLibrary((prev) => [saved, ...prev]);
    void saveCustomTemplateToIdb(saved);
    return saved;
  };

  const handleDeleteCustomTemplate = (templateId: string) => {
    setCustomLibrary((prev) => prev.filter((t) => t.id !== templateId));
    void deleteCustomTemplateFromIdb(templateId);
  };

  const handleAddCustomTemplateItem = (tpl: CustomDuctTemplate, qty = 1) => {
    const maxNo = items.reduce((m, i) => Math.max(m, i.itemNo), 0);
    const w = Math.max(40, Math.round(tpl.bboxWidth));
    const h = Math.max(40, Math.round(tpl.bboxHeight));
    const nextItem: DuctItem = {
      id: `item-${Date.now()}`,
      itemNo: maxNo + 1,
      tagSystem: tpl.name.slice(0, 26) || 'Custom DXF',
      fittingType: 'Custom DXF',
      width1: w,
      depth1: h,
      width2: w,
      depth2: h,
      lengthOrRadius: Math.max(25, tpl.defaultDepthMm || 300),
      angle: 0,
      flangeType: tpl.defaultFlangeType || settings.defaultFlangeType,
      gauge: tpl.defaultGauge || settings.defaultGauge,
      quantity: Math.max(1, qty),
      notes: tpl.notes,
      customData: {
        templateId: tpl.id,
        name: tpl.name,
        outerContour: tpl.outerContour,
        bendLines: tpl.bendLines,
        bboxWidth: tpl.bboxWidth,
        bboxHeight: tpl.bboxHeight,
      },
    };
    setItems((prev) => [...prev, nextItem]);
    setSelectedItemId(nextItem.id);
  };

  const handleSaveItemLibraryEntry = (entry: ItemLibraryEntry) => {
    setItemLibrary((prev) => {
      const idx = prev.findIndex((e) => e.id === entry.id);
      if (idx === -1) return [entry, ...prev];
      const next = [...prev];
      next[idx] = entry;
      return next;
    });
    void saveItemLibraryEntryToIdb(entry);
  };

  const handleDeleteItemLibraryEntry = (entryId: string) => {
    setItemLibrary((prev) => prev.filter((e) => e.id !== entryId));
    void deleteItemLibraryEntryFromIdb(entryId);
  };

  const handleAddLibraryItemToJob = (entry: ItemLibraryEntry) => {
    const maxNo = items.reduce((m, i) => Math.max(m, i.itemNo), 0);
    const nextItem = buildDuctItemFromLibraryEntry(entry, settings, maxNo + 1);
    setItems((prev) => [...prev, nextItem]);
    setSelectedItemId(nextItem.id);
  };

  const handleAddBlankItem = (presetType?: FittingType) => {
    const targetType = presetType ?? 'Straight Duct';
    if (targetType === 'Custom DXF' && customLibrary.length > 0) {
      handleAddCustomTemplateItem(customLibrary[0], 1);
      return;
    }
    const catalog = getFittingCatalogEntry(targetType);
    const dp = catalog.defaultPatch;
    const maxNo = items.reduce((m, i) => Math.max(m, i.itemNo), 0);
    const nextItem: DuctItem = {
      id: `item-${Date.now()}`,
      itemNo: maxNo + 1,
      tagSystem: 'SA-01 Supply',
      fittingType: targetType,
      width1: dp.width1 ?? 500,
      depth1: dp.depth1 ?? 300,
      width2: dp.width2 ?? dp.width1 ?? 500,
      depth2: dp.depth2 ?? dp.depth1 ?? 300,
      lengthOrRadius:
        targetType === 'Straight Duct' || targetType === 'Round Straight'
          ? settings.maxDuctLengthMm
          : (dp.lengthOrRadius ?? 450),
      angle: dp.angle ?? 0,
      offsetMm:
        dp.offsetMm ??
        (targetType === 'Offset'
          ? (settings.fittingDefaults?.offsetDefaultMm ?? 250)
          : undefined),
      flangeType: settings.defaultFlangeType,
      gauge: settings.defaultGauge,
      quantity: 1,
      foldLayoutMode: targetType === 'Straight Duct' ? 'auto' : undefined,
      offsetDirection: dp.offsetDirection,
      goreCount: dp.goreCount,
    };
    setItems((prev) => [...prev, nextItem]);
    setSelectedItemId(nextItem.id);
  };

  const handleImportItems = (newItems: Omit<DuctItem, 'id' | 'itemNo'>[]) => {
    setItems((prev) => {
      let nextNo = prev.reduce((m, i) => Math.max(m, i.itemNo), 0);
      const appended = newItems.map((ni, idx) => {
        nextNo += 1;
        return {
          ...ni,
          id: `item-${Date.now()}-${idx}`,
          itemNo: nextNo,
        };
      });
      if (appended.length > 0) setSelectedItemId(appended[0].id);
      return [...prev, ...appended];
    });
  };

  const handleReplaceItems = (newItems: Omit<DuctItem, 'id' | 'itemNo'>[]) => {
    const replaced = newItems.map((ni, idx) => ({
      ...ni,
      id: `item-${Date.now()}-${idx}`,
      itemNo: idx + 1,
    }));
    setItems(replaced);
    setSelectedItemId(replaced[0]?.id ?? null);
  };

  const handleDuplicateItem = (id: string) => {
    const src = items.find((i) => i.id === id);
    if (!src) return;
    const maxNo = items.reduce((m, i) => Math.max(m, i.itemNo), 0);
    const copy: DuctItem = {
      ...src,
      id: `item-${Date.now()}`,
      itemNo: maxNo + 1,
    };
    setItems((prev) => [...prev, copy]);
    setSelectedItemId(copy.id);
  };

  const handleUpdateItem = (id: string, patch: Partial<DuctItem>) => {
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );
  };

  const handleDeleteItem = (id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
    if (selectedItemId === id) {
      setSelectedItemId(null);
    }
  };

  const handleApplyFlangeToAll = (flange: FlangeType) => {
    setItems((prev) => prev.map((i) => ({ ...i, flangeType: flange })));
  };

  const handleApplyGaugeToAll = (gauge: GaugeType) => {
    setItems((prev) => prev.map((i) => ({ ...i, gauge })));
  };

  const handleRenameFlangeInItems = (oldName: string, newName: string) => {
    setItems((prev) =>
      prev.map((i) => (i.flangeType === oldName ? { ...i, flangeType: newName } : i))
    );
  };

  const handleRenameGaugeInItems = (oldId: string, newId: string) => {
    setItems((prev) =>
      prev.map((i) => (i.gauge === oldId ? { ...i, gauge: newId } : i))
    );
  };

  const flangeAllowance = getFlangeAllowanceMm(settings.defaultFlangeType, settings);
  const seamAllowance = getLockProfile(settings.seamType, settings).femaleMm;
  const isSimple = interfaceMode === 'simple';

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <TopNav
        activeTab={activeTab}
        interfaceMode={interfaceMode}
        isOnline={isOnline}
        onSelectTab={setActiveTab}
        onPrimaryAction={() =>
          setActiveTab(isSimple ? 'quotation' : 'export')
        }
      />

      {/* Workspace Sub-Toolbar: Local IndexedDB Jobs, Backup JSON, Mode Toggle, Guidelines & Theme */}
      <div className="no-print border-b border-slate-200 dark:border-slate-800/90 bg-white/95 dark:bg-slate-900/85 backdrop-blur-sm">
        <div className="max-w-[1440px] mx-auto px-6 py-2 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            {/* Local IndexedDB Job Switcher */}
            <div className="inline-flex items-center gap-1.5">
              <span title="Stored locally in IndexedDB" className="inline-flex shrink-0">
                <Database className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              </span>
              <select
                aria-label="Active fabrication job"
                value={activeJobId}
                onChange={(e) => handleSelectJob(e.target.value)}
                className="max-w-52 px-1.5 py-1 text-xs font-semibold rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
              >
                {jobs.map((job) => (
                  <option key={job.id} value={job.id} className="bg-white dark:bg-slate-950">
                    {job.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleCreateNewJob}
                title="Create new local job in IndexedDB"
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <FolderPlus className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                New Job
              </button>
              {jobs.length > 1 && (
                <button
                  type="button"
                  onClick={handleDeleteCurrentJob}
                  title="Delete current local job"
                  aria-label="Delete current local job"
                  className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="hidden md:flex items-center gap-2 border-l border-slate-200 dark:border-slate-800 pl-3 font-mono tabular-nums text-[11px]">
              <span className="text-slate-600 dark:text-slate-400">
                {projectTotals.itemCount} Items
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
              <span className="text-slate-600 dark:text-slate-400">
                {projectTotals.totalArea.toFixed(2)} m²
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
              <span className="text-slate-800 dark:text-slate-200 font-medium">
                {projectTotals.totalWeight.toFixed(1)} kg
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
              <span className="text-blue-600 dark:text-blue-400 font-semibold">
                {projectTotals.totalCorners} Corners
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* JSON Backup Export & Import */}
            <input
              ref={backupInputRef}
              type="file"
              accept=".json,application/json"
              onChange={(e) => void handleImportBackupJson(e)}
              className="hidden"
            />
            <div className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700/90 bg-white dark:bg-slate-900 overflow-hidden">
              <button
                type="button"
                onClick={handleExportBackupJson}
                title="Export all jobs, guidelines, cutting lists & nesting settings to JSON"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Export JSON</span>
              </button>
              <button
                type="button"
                onClick={() => backupInputRef.current?.click()}
                title="Restore jobs, guidelines & settings from a JSON backup"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium border-l border-slate-200 dark:border-slate-700/90 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Import JSON</span>
              </button>
            </div>

            {/* Simple vs Advanced Interface Switch */}
            <div
              role="group"
              aria-label="Interface Mode"
              className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800/90 rounded-md border border-slate-200 dark:border-slate-700"
            >
              <button
                type="button"
                onClick={() => handleSwitchMode('simple')}
                className={`px-2.5 py-0.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  isSimple
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Simple Mode
              </button>
              <button
                type="button"
                onClick={() => handleSwitchMode('advanced')}
                className={`px-2.5 py-0.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  !isSimple
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Advanced Mode
              </button>
            </div>

            {!isSimple && (
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Guidelines</span>
                <span className="hidden xl:inline font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {settings.maxDuctLengthMm}mm · +{flangeAllowance} · +{seamAllowance} · {settings.defaultGauge}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              {isDark ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-slate-600" />}
              <span className="hidden sm:inline">{isDark ? 'Light' : 'Dark'}</span>
            </button>
          </div>
        </div>

        {backupNotice && (
          <div className="max-w-[1440px] mx-auto px-6 pb-2 flex items-center justify-between text-xs">
            <span
              className={
                backupNotice.type === 'ok'
                  ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                  : 'text-red-700 dark:text-red-400 font-medium'
              }
            >
              {backupNotice.text}
            </span>
            <button
              type="button"
              onClick={() => setBackupNotice(null)}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              Dismiss
            </button>
          </div>
        )}
      </div>

      {/* Main Active Step Viewport */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-6 py-5">
        {!isSimple && activeTab === 'takeoff' && (
          <DrawingTakeoffTab
            settings={settings}
            items={items}
            isOnline={isOnline}
            apiAvailable={apiAvailable}
            onImportItems={handleImportItems}
            onReplaceItems={handleReplaceItems}
            onGoToCuttingList={() => setActiveTab('cutting-list')}
          />
        )}

        {activeTab === 'cutting-list' && (
          <CuttingListTab
            items={items}
            settings={settings}
            selectedItemId={selectedItemId}
            simpleMode={isSimple}
            customLibrary={customLibrary}
            itemLibrary={itemLibrary}
            onSelectItem={setSelectedItemId}
            onAddItem={handleAddBlankItem}
            onDuplicateItem={handleDuplicateItem}
            onUpdateItem={handleUpdateItem}
            onDeleteItem={handleDeleteItem}
            onSaveCustomTemplate={handleSaveCustomTemplate}
            onDeleteCustomTemplate={handleDeleteCustomTemplate}
            onAddCustomTemplateItem={handleAddCustomTemplateItem}
            onSaveItemLibraryEntry={handleSaveItemLibraryEntry}
            onDeleteItemLibraryEntry={handleDeleteItemLibraryEntry}
            onAddLibraryItemToJob={handleAddLibraryItemToJob}
            onGoToNesting={() => setActiveTab('nesting')}
          />
        )}

        {activeTab === 'nesting' && (
          <SheetNestingTab
            items={items}
            settings={settings}
            nesting={effectiveNesting}
            removedParts={removedParts}
            isManualActive={isManualActive}
            simpleMode={isSimple}
            onUpdateSettings={setSettings}
            onCommitManualSheets={handleCommitManualSheets}
            onResetAutoNest={handleResetAutoNest}
            onSelectCuttingItem={(itemId) => {
              setSelectedItemId(itemId);
              setActiveTab('cutting-list');
            }}
            onGoToExport={() => setActiveTab('export')}
            onGoToQuote={() => setActiveTab('quotation')}
          />
        )}

        {isSimple && activeTab === 'quotation' && (
          <QuotationPanel
            items={items}
            settings={settings}
            quote={quote}
            nesting={effectiveNesting}
            onChangeQuote={setQuote}
          />
        )}

        {!isSimple && activeTab === 'export' && (
          <CncExportTab
            items={items}
            settings={settings}
            quote={quote}
            nesting={effectiveNesting}
            itemLibrary={itemLibrary}
            onChangeQuote={setQuote}
          />
        )}

        {!isSimple && activeTab === 'settings' && (
          <MasterSettingsTab
            settings={settings}
            itemCount={items.length}
            onUpdateSettings={setSettings}
            onApplyFlangeToAll={handleApplyFlangeToAll}
            onApplyGaugeToAll={handleApplyGaugeToAll}
            onRenameFlangeInItems={handleRenameFlangeInItems}
            onRenameGaugeInItems={handleRenameGaugeInItems}
          />
        )}
      </main>

      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onChange={setSettings}
        onApplyFlangeToAll={handleApplyFlangeToAll}
        onApplyGaugeToAll={handleApplyGaugeToAll}
        onOpenMasterSettings={() => {
          setInterfaceMode('advanced');
          setActiveTab('settings');
        }}
      />
    </div>
  );
}

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Columns2,
  Copy,
  FileCode2,
  Lock,
  PackageCheck,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Search,
  Sliders,
  Trash2,
  Unlock,
  X,
  XCircle,
} from 'lucide-react';
import {
  CustomDuctTemplate,
  DuctItem,
  FabricationSettings,
  FittingType,
  FlangeType,
  FoldLayoutMode,
  GaugeType,
  ItemLibraryEntry,
  ReducerAlignment,
  WorkspaceLayoutConfig,
} from '../types/duct';
import {
  CUSTOM_FITTING_TYPES,
  DEFAULT_WORKSPACE_LAYOUT,
  buildNextDuctItemDraft,
  computeAutoFitLayout,
  formatItemDuctSize,
  getFittingCatalogEntry,
  normalizeFittingType,
  RECTANGULAR_FITTING_TYPES,
  resolveOffsetDimensionMm,
  ROUND_FITTING_TYPES,
} from '../lib/constants';
import {
  buildDuctItemFromLibraryEntry,
  formatCategoryLabel,
  getReadinessLabel,
  isBoughtOutOrFreeIssue,
} from '../lib/itemLibrary';
import { computeCornerRequirements, summarizeDuctItem } from '../lib/unfolding';
import { FlatPatternPreview } from './FlatPatternPreview';
import { Duct3DPreview } from './Duct3DPreview';
import { CustomDuctLibraryModal } from './CustomDuctLibraryModal';
import { ItemLibraryModal } from './ItemLibraryModal';
import { DynamicSpecFields } from './DynamicSpecFields';
import { NumericInput } from './NumericInput';
import { FittingGlyph } from './FittingGlyph';

interface CuttingListTabProps {
  items: DuctItem[];
  settings: FabricationSettings;
  selectedItemId: string | null;
  simpleMode?: boolean;
  customLibrary: CustomDuctTemplate[];
  itemLibrary: ItemLibraryEntry[];
  onSelectItem: (id: string | null) => void;
  onAddItem: (presetType?: FittingType) => void;
  onCommitDraftItem?: (item: DuctItem) => void;
  onDuplicateItem: (id: string) => void;
  onUpdateItem: (id: string, patch: Partial<DuctItem>) => void;
  onDeleteItem: (id: string) => void;
  onSaveCustomTemplate: (
    tpl: Omit<CustomDuctTemplate, 'id' | 'createdAt'>
  ) => CustomDuctTemplate;
  onDeleteCustomTemplate: (templateId: string) => void;
  onAddCustomTemplateItem: (tpl: CustomDuctTemplate, qty?: number) => void;
  onSaveItemLibraryEntry: (entry: ItemLibraryEntry) => void;
  onDeleteItemLibraryEntry: (entryId: string) => void;
  onAddLibraryItemToJob: (entry: ItemLibraryEntry) => void;
  onUpdateSettings?: (next: FabricationSettings) => void;
  onGoToNesting: () => void;
}

type BrowserCategory = 'rect' | 'round' | 'lib' | 'dxf';
type ViewportMode = '3d' | 'split' | '2d' | 'table';
type DragHandle = 'browser' | 'inspector' | 'split' | null;

export const CuttingListTab: React.FC<CuttingListTabProps> = ({
  items,
  settings,
  selectedItemId,
  simpleMode = false,
  customLibrary,
  itemLibrary,
  onSelectItem,
  onAddItem,
  onCommitDraftItem,
  onDuplicateItem,
  onUpdateItem,
  onDeleteItem,
  onSaveCustomTemplate,
  onDeleteCustomTemplate,
  onAddCustomTemplateItem,
  onSaveItemLibraryEntry,
  onDeleteItemLibraryEntry,
  onAddLibraryItemToJob,
  onUpdateSettings,
  onGoToNesting,
}) => {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [fittingFilter, setFittingFilter] = useState<string>('ALL');
  const [browserSearch, setBrowserSearch] = useState<string>('');
  const [browserCategory, setBrowserCategory] = useState<BrowserCategory>('rect');
  const [viewportMode, setViewportMode] = useState<ViewportMode>('3d');
  const [libraryModalOpen, setLibraryModalOpen] = useState<boolean>(false);
  const [itemCatalogOpen, setItemCatalogOpen] = useState<boolean>(false);
  const [inspectorTab, setInspectorTab] = useState<'specs' | 'blanks'>('specs');
  const [activeDrag, setActiveDrag] = useState<DragHandle>(null);
  const [draftItem, setDraftItem] = useState<DuctItem | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const centerColRef = useRef<HTMLDivElement>(null);

  const layout: WorkspaceLayoutConfig = settings.workspaceLayout ?? DEFAULT_WORKSPACE_LAYOUT;
  const showBrowser = layout.showBrowser;
  const showInspector = layout.showInspector;
  const isLocked = layout.locked;

  const updateLayout = (patch: Partial<WorkspaceLayoutConfig>) => {
    if (!onUpdateSettings) return;
    onUpdateSettings({
      ...settings,
      workspaceLayout: {
        ...layout,
        ...patch,
      },
    });
  };

  // Drag-to-resize splitters (disabled when layout is locked)
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const onUpdateSettingsRef = useRef(onUpdateSettings);
  onUpdateSettingsRef.current = onUpdateSettings;

  useEffect(() => {
    if (!activeDrag) return;
    const prevSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;
    document.body.style.userSelect = 'none';
    document.body.style.cursor = activeDrag === 'split' ? 'row-resize' : 'col-resize';

    const onMove = (e: MouseEvent) => {
      const updater = onUpdateSettingsRef.current;
      if (!updater) return;
      const curSettings = settingsRef.current;
      const curLayout = curSettings.workspaceLayout ?? DEFAULT_WORKSPACE_LAYOUT;
      if (curLayout.locked) return;

      if (activeDrag === 'browser' && rootRef.current) {
        const rect = rootRef.current.getBoundingClientRect();
        const nextW = Math.round(Math.max(160, Math.min(420, e.clientX - rect.left)));
        if (nextW !== curLayout.browserWidthPx) {
          updater({
            ...curSettings,
            workspaceLayout: { ...curLayout, autoFitScreen: false, browserWidthPx: nextW },
          });
        }
      } else if (activeDrag === 'inspector' && rootRef.current) {
        const rect = rootRef.current.getBoundingClientRect();
        const nextW = Math.round(Math.max(240, Math.min(520, rect.right - e.clientX)));
        if (nextW !== curLayout.inspectorWidthPx) {
          updater({
            ...curSettings,
            workspaceLayout: { ...curLayout, autoFitScreen: false, inspectorWidthPx: nextW },
          });
        }
      } else if (activeDrag === 'split' && centerColRef.current) {
        const rect = centerColRef.current.getBoundingClientRect();
        const toolbarH = 44;
        const availH = Math.max(200, rect.height - toolbarH);
        const relY = e.clientY - (rect.top + toolbarH);
        const nextPct = Math.round(Math.max(25, Math.min(80, (relY / availH) * 100)));
        if (nextPct !== curLayout.viewportSplitPct) {
          updater({
            ...curSettings,
            workspaceLayout: { ...curLayout, autoFitScreen: false, viewportSplitPct: nextPct },
          });
        }
      }
    };

    const onUp = () => setActiveDrag(null);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      document.body.style.userSelect = prevSelect;
      document.body.style.cursor = prevCursor;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [activeDrag]);

  const rowHeightClass =
    layout.density === 'spacious'
      ? 'h-12'
      : layout.density === 'comfortable'
        ? 'h-10'
        : 'h-8';
  const cellPadYClass =
    layout.density === 'spacious'
      ? 'py-2'
      : layout.density === 'comfortable'
        ? 'py-1'
        : 'py-0.5';

  const itemLibraryMap = useMemo(() => {
    const map = new Map<string, ItemLibraryEntry>();
    for (const entry of itemLibrary) {
      map.set(entry.id, entry);
    }
    return map;
  }, [itemLibrary]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((it) => {
      const normalized = normalizeFittingType(it.fittingType);
      if (fittingFilter === 'LIBRARY_ITEMS') {
        if (!it.lib_id) return false;
      } else if (fittingFilter === 'BOUGHT_OUT') {
        const libEntry = it.lib_id ? itemLibraryMap.get(it.lib_id) : undefined;
        if (!isBoughtOutOrFreeIssue(it, libEntry)) return false;
      } else if (fittingFilter !== 'ALL' && normalized !== fittingFilter) {
        return false;
      }
      if (!q) return true;
      const libEntry = it.lib_id ? itemLibraryMap.get(it.lib_id) : undefined;
      return (
        it.tagSystem.toLowerCase().includes(q) ||
        normalized.toLowerCase().includes(q) ||
        String(it.itemNo).includes(q) ||
        (libEntry?.code.toLowerCase().includes(q) ?? false) ||
        (libEntry?.name.toLowerCase().includes(q) ?? false) ||
        (it.material ?? '').toLowerCase().includes(q) ||
        (it.customData?.name ?? '').toLowerCase().includes(q) ||
        (it.notes ?? '').toLowerCase().includes(q)
      );
    });
  }, [items, searchQuery, fittingFilter, itemLibraryMap]);

  const selectedRowItem = useMemo(
    () => items.find((i) => i.id === selectedItemId) ?? items[0] ?? null,
    [items, selectedItemId]
  );

  const isDraftPreview = draftItem !== null;
  const activeItem = draftItem ?? selectedRowItem;

  // ArrowUp / ArrowDown quick job-row stepping (ignores active form inputs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === 'INPUT' ||
          t.tagName === 'TEXTAREA' ||
          t.tagName === 'SELECT' ||
          t.isContentEditable)
      ) {
        return;
      }
      if (filteredItems.length === 0) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const idx = filteredItems.findIndex((it) => it.id === selectedRowItem?.id);
        const nextIdx =
          e.key === 'ArrowDown'
            ? (idx + 1) % filteredItems.length
            : (idx - 1 + filteredItems.length) % filteredItems.length;
        setDraftItem(null);
        onSelectItem(filteredItems[nextIdx].id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [filteredItems, selectedRowItem?.id, onSelectItem]);

  const selectedSpec = useMemo(
    () => (activeItem ? getFittingCatalogEntry(activeItem.fittingType) : null),
    [activeItem]
  );

  const selectedLibraryEntry = useMemo(
    () => (activeItem?.lib_id ? itemLibraryMap.get(activeItem.lib_id) ?? null : null),
    [activeItem, itemLibraryMap]
  );

  const itemSummaries = useMemo(() => {
    const map = new Map<string, ReturnType<typeof summarizeDuctItem>>();
    for (const it of items) {
      map.set(it.id, summarizeDuctItem(it, settings));
    }
    return map;
  }, [items, settings]);

  const draftSummary = useMemo(
    () => (draftItem ? summarizeDuctItem(draftItem, settings) : null),
    [draftItem, settings]
  );

  const activeSummary = isDraftPreview
    ? draftSummary
    : selectedRowItem
      ? itemSummaries.get(selectedRowItem.id) ?? null
      : null;

  const cornerSummary = useMemo(
    () => computeCornerRequirements(items, settings),
    [items, settings]
  );

  const scheduleTotals = useMemo(() => {
    let area = 0;
    let weight = 0;
    let parts = 0;
    for (const s of itemSummaries.values()) {
      area += s.grossAreaSqM;
      weight += s.totalWeightKg;
      parts += s.totalPartsCount;
    }
    return { area, weight, parts };
  }, [itemSummaries]);

  const filteredBrowserRect = useMemo(() => {
    const q = browserSearch.trim().toLowerCase();
    return q
      ? RECTANGULAR_FITTING_TYPES.filter((ft) => ft.toLowerCase().includes(q))
      : RECTANGULAR_FITTING_TYPES;
  }, [browserSearch]);

  const filteredBrowserRound = useMemo(() => {
    const q = browserSearch.trim().toLowerCase();
    return q
      ? ROUND_FITTING_TYPES.filter((ft) => ft.toLowerCase().includes(q))
      : ROUND_FITTING_TYPES;
  }, [browserSearch]);

  const filteredBrowserLib = useMemo(() => {
    const q = browserSearch.trim().toLowerCase();
    return q
      ? itemLibrary.filter(
          (entry) =>
            entry.name.toLowerCase().includes(q) ||
            entry.code.toLowerCase().includes(q) ||
            entry.category.toLowerCase().includes(q)
        )
      : itemLibrary;
  }, [itemLibrary, browserSearch]);

  const filteredBrowserDxf = useMemo(() => {
    const q = browserSearch.trim().toLowerCase();
    return q
      ? customLibrary.filter((tpl) => tpl.name.toLowerCase().includes(q))
      : customLibrary;
  }, [customLibrary, browserSearch]);

  const ensureInspectorOpen = () => {
    if (!showInspector && !isLocked && onUpdateSettings) {
      onUpdateSettings({
        ...settings,
        workspaceLayout: { ...layout, showInspector: true },
      });
    }
  };

  const handleUpdateActiveItem = (patch: Partial<DuctItem>) => {
    if (draftItem) {
      setDraftItem((prev) => (prev ? { ...prev, ...patch } : prev));
    } else if (selectedRowItem) {
      onUpdateItem(selectedRowItem.id, patch);
    }
  };

  const handlePreviewFitting = (targetType: FittingType) => {
    if (targetType === 'Custom DXF' && customLibrary.length > 0) {
      handlePreviewCustomTemplate(customLibrary[0]);
      return;
    }
    const next = buildNextDuctItemDraft(targetType, items, settings);
    next.id = `draft-${Date.now()}`;
    setDraftItem(next);
    setInspectorTab('specs');
    ensureInspectorOpen();
  };

  const handlePreviewLibraryItem = (entry: ItemLibraryEntry) => {
    const maxNo = items.reduce((m, i) => Math.max(m, i.itemNo), 0);
    const next = buildDuctItemFromLibraryEntry(entry, settings, maxNo + 1);
    next.id = `draft-lib-${Date.now()}`;
    setDraftItem(next);
    setInspectorTab('specs');
    ensureInspectorOpen();
  };

  const handlePreviewCustomTemplate = (tpl: CustomDuctTemplate) => {
    const maxNo = items.reduce((m, i) => Math.max(m, i.itemNo), 0);
    const w = Math.max(40, Math.round(tpl.bboxWidth));
    const h = Math.max(40, Math.round(tpl.bboxHeight));
    setDraftItem({
      id: `draft-dxf-${Date.now()}`,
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
      quantity: 1,
      notes: tpl.notes,
      customData: {
        templateId: tpl.id,
        name: tpl.name,
        outerContour: tpl.outerContour,
        bendLines: tpl.bendLines,
        bboxWidth: tpl.bboxWidth,
        bboxHeight: tpl.bboxHeight,
      },
    });
    setInspectorTab('specs');
    ensureInspectorOpen();
  };

  const handleCommitDraft = () => {
    if (!draftItem) return;
    if (onCommitDraftItem) {
      onCommitDraftItem(draftItem);
    } else {
      onAddItem(draftItem.fittingType);
    }
    setDraftItem(null);
  };

  const handleSelectRow = (id: string) => {
    setDraftItem(null);
    onSelectItem(id);
  };

  return (
    <div
      ref={rootRef}
      style={
        {
          '--browser-w': `${layout.browserWidthPx}px`,
          '--inspector-w': `${layout.inspectorWidthPx}px`,
          '--vp-split': `${layout.viewportSplitPct}%`,
        } as React.CSSProperties
      }
      className="flex flex-col lg:flex-row gap-2 lg:gap-0 w-full lg:h-full lg:min-h-0"
    >
      {/* ================================================================= */}
      {/* LEFT DOCKABLE PANE: CAMduct 1-Click Service & Fitting Browser     */}
      {/* ================================================================= */}
      {showBrowser && (
        <aside className="lg:w-[var(--browser-w)] shrink-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg flex flex-col overflow-hidden lg:h-full">
          <div className="px-2.5 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-between gap-2 shrink-0">
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
              Item Browser
            </span>
            <button
              type="button"
              disabled={isLocked}
              onClick={() => updateLayout({ showBrowser: false })}
              title={isLocked ? 'Layout locked — unlock to collapse' : 'Collapse Item Browser'}
              aria-label="Collapse Item Browser"
              className={`p-1 rounded ${
                isLocked
                  ? 'text-slate-300 dark:text-slate-700 cursor-not-allowed'
                  : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
              }`}
            >
              <PanelLeftClose className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* 4-Category Segmented Strip */}
          <div className="grid grid-cols-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 text-[11px] font-medium shrink-0">
            {(
              [
                { id: 'rect', label: 'Rect' },
                { id: 'round', label: 'Round' },
                { id: 'lib', label: `Lib` },
                { id: 'dxf', label: 'DXF' },
              ] as { id: BrowserCategory; label: string }[]
            ).map((cat) => {
              const active = browserCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setBrowserCategory(cat.id)}
                  className={`py-1.5 text-center transition-colors relative whitespace-nowrap ${
                    active
                      ? 'text-blue-600 dark:text-blue-400 font-semibold bg-white dark:bg-slate-900'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {cat.label}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-1 bottom-0 h-0.5 bg-blue-600 dark:bg-blue-400"
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Quick Filter inside Browser */}
          <div className="p-2 border-b border-slate-100 dark:border-slate-800/80 shrink-0">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={browserSearch}
                onChange={(e) => setBrowserSearch(e.target.value)}
                placeholder="Search fittings..."
                className="w-full pl-7 pr-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>

          {/* Preview-Then-Add Fitting Grid */}
          <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1">
            {browserCategory === 'rect' && (
              <div className="grid grid-cols-2 lg:grid-cols-2 gap-1.5">
                {filteredBrowserRect.map((ft) => {
                  const spec = getFittingCatalogEntry(ft);
                  const isPreviewing =
                    isDraftPreview && !draftItem?.lib_id && draftItem?.fittingType === ft;
                  return (
                    <button
                      key={ft}
                      type="button"
                      onClick={() => handlePreviewFitting(ft)}
                      title={`Preview: ${spec.shortLabel} — ${spec.description}`}
                      className={`group flex flex-col items-center justify-center gap-1 p-2 rounded border transition-colors text-center ${
                        isPreviewing
                          ? 'border-blue-600 ring-1 ring-blue-500/40 bg-blue-50 dark:bg-blue-950/50'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 hover:border-blue-500 hover:bg-blue-50/70 dark:hover:bg-blue-950/40'
                      }`}
                    >
                      <FittingGlyph
                        type={ft}
                        className="w-7 h-5 text-blue-600 dark:text-blue-400 group-hover:scale-105 transition-transform"
                      />
                      <span className="text-[10px] font-medium leading-tight text-slate-700 dark:text-slate-200 line-clamp-2">
                        {spec.shortLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {browserCategory === 'round' && (
              <div className="grid grid-cols-2 gap-1.5">
                {filteredBrowserRound.map((ft) => {
                  const spec = getFittingCatalogEntry(ft);
                  const isPreviewing =
                    isDraftPreview && !draftItem?.lib_id && draftItem?.fittingType === ft;
                  return (
                    <button
                      key={ft}
                      type="button"
                      onClick={() => handlePreviewFitting(ft)}
                      title={`Preview: ${spec.shortLabel} — ${spec.description}`}
                      className={`group flex flex-col items-center justify-center gap-1 p-2 rounded border transition-colors text-center ${
                        isPreviewing
                          ? 'border-cyan-600 ring-1 ring-cyan-500/40 bg-cyan-50 dark:bg-cyan-950/45'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 hover:border-cyan-500 hover:bg-cyan-50/60 dark:hover:bg-cyan-950/35'
                      }`}
                    >
                      <FittingGlyph
                        type={ft}
                        className="w-7 h-5 text-cyan-600 dark:text-cyan-400 group-hover:scale-105 transition-transform"
                      />
                      <span className="text-[10px] font-medium leading-tight text-slate-700 dark:text-slate-200 line-clamp-2">
                        {spec.shortLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {browserCategory === 'lib' && (
              <div className="space-y-1.5">
                {filteredBrowserLib.map((entry) => {
                  const isPreviewing = isDraftPreview && draftItem?.lib_id === entry.id;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => handlePreviewLibraryItem(entry)}
                      className={`w-full text-left px-2.5 py-2 rounded border transition-colors ${
                        isPreviewing
                          ? 'border-blue-600 ring-1 ring-blue-500/40 bg-blue-50 dark:bg-blue-950/45'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 hover:border-blue-500 hover:bg-blue-50/60 dark:hover:bg-blue-950/35'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono text-[10px] font-semibold text-blue-600 dark:text-blue-400">
                          {entry.code}
                        </span>
                        {entry.has_bought_out_parts && (
                          <PackageCheck
                            className="w-3 h-3 text-amber-500 shrink-0"
                            aria-label="Requires bought-out parts"
                          />
                        )}
                      </div>
                      <div className="text-[11px] font-medium text-slate-800 dark:text-slate-100 leading-tight mt-0.5 truncate">
                        {entry.name}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {entry.default_material}
                      </div>
                    </button>
                  );
                })}
                {filteredBrowserLib.length === 0 && (
                  <div className="text-[11px] text-slate-500 text-center py-4">
                    No matching catalog items.
                  </div>
                )}
              </div>
            )}

            {browserCategory === 'dxf' && (
              <div className="space-y-1.5">
                {filteredBrowserDxf.map((tpl) => {
                  const isPreviewing =
                    isDraftPreview && draftItem?.customData?.templateId === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => handlePreviewCustomTemplate(tpl)}
                      className={`w-full text-left px-2.5 py-2 rounded border transition-colors ${
                        isPreviewing
                          ? 'border-emerald-600 ring-1 ring-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/45'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 hover:border-emerald-500 hover:bg-emerald-50/60 dark:hover:bg-emerald-950/35'
                      }`}
                    >
                      <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                        {tpl.name}
                      </div>
                      <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                        {Math.round(tpl.bboxWidth)}×{Math.round(tpl.bboxHeight)} mm
                      </div>
                    </button>
                  );
                })}
                {filteredBrowserDxf.length === 0 && (
                  <div className="text-[11px] text-slate-500 text-center py-4 px-2">
                    No saved DXF templates yet. Upload one below.
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Browser Footer Actions */}
          <div className="p-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setItemCatalogOpen(true)}
              className="w-full inline-flex items-center justify-center gap-1.5 px-2 py-1.5 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <BookOpen className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              Manage Catalog ({itemLibrary.length})
            </button>
            <button
              type="button"
              onClick={() => setLibraryModalOpen(true)}
              className="w-full inline-flex items-center justify-center gap-1.5 px-2 py-1.5 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <FileCode2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              DXF Library ({customLibrary.length})
            </button>
          </div>
        </aside>
      )}

      {/* Left Drag Splitter (Desktop only) */}
      {showBrowser && (
        <div
          role={isLocked ? undefined : 'separator'}
          aria-orientation={isLocked ? undefined : 'vertical'}
          aria-label="Resize Item Browser"
          title={
            isLocked
              ? undefined
              : 'Drag to resize Item Browser · Double-click to auto-fit'
          }
          onMouseDown={isLocked ? undefined : () => setActiveDrag('browser')}
          onDoubleClick={
            isLocked
              ? undefined
              : () =>
                  updateLayout({
                    browserWidthPx: computeAutoFitLayout(
                      window.innerWidth,
                      window.innerHeight
                    ).browserWidthPx,
                  })
          }
          className={`hidden lg:flex w-2 shrink-0 items-center justify-center ${
            isLocked ? 'pointer-events-none' : 'cursor-col-resize group'
          }`}
        >
          {!isLocked && (
            <span
              className={`w-0.5 rounded-full transition-colors ${
                activeDrag === 'browser'
                  ? 'h-16 bg-blue-500'
                  : 'h-8 bg-slate-300 dark:bg-slate-700 group-hover:bg-blue-500 group-hover:h-12'
              }`}
            />
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* CENTER WORKSPACE: Viewport Mode Bar + CAD View + Job Contents     */}
      {/* ================================================================= */}
      <div
        ref={centerColRef}
        className="flex-1 min-w-0 flex flex-col gap-2 lg:gap-0 lg:h-full lg:min-h-0"
      >
        {/* Compact CAMduct Center Toolbar */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 lg:mb-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5">
            {!showBrowser && (
              <button
                type="button"
                disabled={isLocked}
                onClick={() => updateLayout({ showBrowser: true })}
                title={isLocked ? 'Layout locked — unlock to show' : 'Show Item Browser'}
                aria-label="Show Item Browser"
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 ${
                  isLocked
                    ? 'text-slate-400 cursor-not-allowed opacity-60'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <PanelLeftOpen className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                Browser
              </button>
            )}

            {/* Viewport Layout Switcher */}
            <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-700">
              {(
                [
                  { id: '3d', label: '3D / 4-View' },
                  ...(!simpleMode ? [{ id: 'split', label: 'Split 3D + 2D' }] : []),
                  ...(!simpleMode ? [{ id: '2d', label: '2D Flat' }] : []),
                  { id: 'table', label: 'Table Focus' },
                ] as { id: ViewportMode; label: string }[]
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setViewportMode(m.id)}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    viewportMode === m.id
                      ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {m.id === 'split' && <Columns2 className="w-3 h-3" />}
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onGoToNesting}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-colors whitespace-nowrap shrink-0"
            >
              Nesting
              <ArrowRight className="w-3 h-3" />
            </button>

            {onUpdateSettings && (
              <button
                type="button"
                onClick={() => updateLayout({ locked: !isLocked })}
                title={
                  isLocked
                    ? 'Layout locked — click to unlock drag resizing'
                    : 'Lock panel layout and sizes'
                }
                aria-label={isLocked ? 'Unlock panel layout' : 'Lock panel layout'}
                className={`p-1.5 rounded border transition-colors ${
                  isLocked
                    ? 'border-amber-400/70 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                    : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {isLocked ? (
                  <Lock className="w-3.5 h-3.5" />
                ) : (
                  <Unlock className="w-3.5 h-3.5" />
                )}
              </button>
            )}

            {!showInspector && (
              <button
                type="button"
                disabled={isLocked}
                onClick={() => updateLayout({ showInspector: true })}
                title={isLocked ? 'Layout locked — unlock to show' : 'Show Properties Inspector'}
                aria-label="Show Properties Inspector"
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 ${
                  isLocked
                    ? 'text-slate-400 cursor-not-allowed opacity-60'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <PanelRightOpen className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                Props
              </button>
            )}
          </div>
        </div>

        {/* Interactive CAD Viewport Area */}
        {viewportMode !== 'table' && activeItem && (
          <div className="lg:h-[var(--vp-split)] lg:shrink-0 lg:min-h-[180px] min-h-[300px] overflow-hidden flex flex-col">
            {viewportMode === '3d' && (
              <Duct3DPreview item={activeItem} settings={settings} fillHeight />
            )}
            {viewportMode === '2d' && (
              <FlatPatternPreview item={activeItem} settings={settings} fillHeight />
            )}
            {viewportMode === 'split' && (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-2 h-full min-h-0">
                <div className="min-h-[280px] lg:min-h-0 h-full overflow-hidden">
                  <Duct3DPreview item={activeItem} settings={settings} fillHeight compact />
                </div>
                <div className="min-h-[280px] lg:min-h-0 h-full overflow-hidden">
                  <FlatPatternPreview item={activeItem} settings={settings} fillHeight />
                </div>
              </div>
            )}
          </div>
        )}

        {/* Center Horizontal Drag Splitter (Desktop only) */}
        {viewportMode !== 'table' && activeItem && (
          <div
            role={isLocked ? undefined : 'separator'}
            aria-orientation={isLocked ? undefined : 'horizontal'}
            aria-label="Resize CAD Viewport Height"
            title={
              isLocked
                ? undefined
                : 'Drag to resize Viewport / Table split · Double-click to auto-fit'
            }
            onMouseDown={isLocked ? undefined : () => setActiveDrag('split')}
            onDoubleClick={
              isLocked
                ? undefined
                : () =>
                    updateLayout({
                      viewportSplitPct: computeAutoFitLayout(
                        window.innerWidth,
                        window.innerHeight
                      ).viewportSplitPct,
                    })
            }
            className={`hidden lg:flex h-2 shrink-0 items-center justify-center ${
              isLocked ? 'pointer-events-none' : 'cursor-row-resize group'
            }`}
          >
            {!isLocked && (
              <span
                className={`h-0.5 rounded-full transition-colors ${
                  activeDrag === 'split'
                    ? 'w-16 bg-blue-500'
                    : 'w-10 bg-slate-300 dark:bg-slate-700 group-hover:bg-blue-500 group-hover:w-14'
                }`}
              />
            )}
          </div>
        )}

        {/* High-Density CAMduct Job Contents Spreadsheet */}
        <div
          className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden flex flex-col ${
            viewportMode === 'table'
              ? 'flex-1 min-h-[420px]'
              : 'lg:flex-1 lg:min-h-[160px]'
          }`}
        >
          {/* Compact Table Filter Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 shrink-0">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
              <span>Job Contents ({filteredItems.length}/{items.length})</span>
              {isDraftPreview && (
                <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-100/80 dark:bg-amber-950/60 border border-amber-300/70 dark:border-amber-800 px-1.5 py-0.5 rounded">
                  Preview open
                </span>
              )}
              <span className="hidden xl:inline text-[11px] font-normal text-slate-400">
                Click row to edit · ↑↓ step
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <div className="relative">
                <Search className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Filter tag, #, notes..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-6 pr-2 py-1 text-[11px] w-40 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
                />
              </div>

              <select
                aria-label="Filter by fitting type"
                value={fittingFilter}
                onChange={(e) => setFittingFilter(e.target.value)}
                className="px-2 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
              >
                <option value="ALL">All Fittings ({items.length})</option>
                <optgroup label="Rectangular & Transitions">
                  {RECTANGULAR_FITTING_TYPES.map((ft) => (
                    <option key={ft} value={ft}>
                      {ft}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Round & Spiral">
                  {ROUND_FITTING_TYPES.map((ft) => (
                    <option key={ft} value={ft}>
                      {ft}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Custom DXF">
                  {CUSTOM_FITTING_TYPES.map((ft) => (
                    <option key={ft} value={ft}>
                      {ft}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Item Library">
                  <option value="LIBRARY_ITEMS">
                    Library Items ({items.filter((i) => Boolean(i.lib_id)).length})
                  </option>
                  <option value="BOUGHT_OUT">Bought-Out / Free-Issue</option>
                </optgroup>
              </select>
            </div>
          </div>

          {/* Scrollable Ultra-Compact Job Contents Table (Qty + Delete only) */}
          {items.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-8 px-6 text-center gap-2">
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Job is empty — select a fitting in the Item Browser to preview it, edit details on the right, then click <span className="font-semibold">Add Item</span>.
              </p>
              <button
                type="button"
                onClick={() => handlePreviewFitting('Straight Duct')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Preview Straight Duct
              </button>
            </div>
          ) : (
            <div className="flex-1 min-h-0 overflow-auto">
              <table className="w-full text-left border-collapse table-fixed">
                <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-950 shadow-[0_1px_0_0_rgba(148,163,184,0.2)]">
                  <tr className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-1 px-2 w-10 whitespace-nowrap">#</th>
                    <th className="py-1 px-2 w-[20%] whitespace-nowrap">Tag</th>
                    <th className="py-1 px-2 w-[23%] whitespace-nowrap">Item</th>
                    <th className="py-1 px-2 whitespace-nowrap">Size (mm)</th>
                    <th className="py-1 px-2 w-28 whitespace-nowrap hidden md:table-cell">Flange / Ga</th>
                    <th className="py-1 px-1.5 w-16 text-right whitespace-nowrap">Qty</th>
                    <th className="py-1 px-2 w-14 text-right whitespace-nowrap hidden sm:table-cell">kg</th>
                    <th className="py-1 px-2 w-10 text-right whitespace-nowrap">Del</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-[11px]">
                  {filteredItems.map((row) => {
                    const isSelected = !isDraftPreview && selectedRowItem?.id === row.id;
                    const summary = itemSummaries.get(row.id);
                    const entry = getFittingCatalogEntry(row.fittingType);
                    const libEntry = row.lib_id ? itemLibraryMap.get(row.lib_id) ?? null : null;
                    const readinessLabel = getReadinessLabel(row, libEntry);
                    const itemLabel = libEntry
                      ? `${libEntry.code} · ${libEntry.name}`
                      : row.fittingType === 'Custom DXF' && row.customData?.name
                        ? row.customData.name
                        : entry.shortLabel;
                    const sizeDisplay = formatItemDuctSize(row, 'sticker');

                    return (
                      <tr
                        key={row.id}
                        onClick={() => handleSelectRow(row.id)}
                        title={`Click to edit Item #${row.itemNo} in Properties Inspector`}
                        className={`${rowHeightClass} cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-blue-50 dark:bg-blue-950/45'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className={`px-2 ${cellPadYClass} font-mono tabular-nums font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap`}>
                          {row.itemNo}
                        </td>
                        <td className={`px-2 ${cellPadYClass} text-slate-800 dark:text-slate-200 truncate`}>
                          {row.tagSystem || '—'}
                        </td>
                        <td className={`px-2 ${cellPadYClass} truncate`}>
                          <div className="flex items-center gap-1 min-w-0">
                            <span className="font-medium text-slate-800 dark:text-slate-100 truncate">
                              {itemLabel}
                            </span>
                            {readinessLabel && (
                              <span
                                title={readinessLabel}
                                className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"
                              />
                            )}
                          </div>
                        </td>
                        <td className={`px-2 ${cellPadYClass} font-mono tabular-nums text-slate-700 dark:text-slate-300 truncate`}>
                          {sizeDisplay}
                        </td>
                        <td className={`px-2 ${cellPadYClass} text-slate-500 dark:text-slate-400 truncate hidden md:table-cell`}>
                          {row.flangeType} · <span className="font-mono">{row.gauge}</span>
                        </td>
                        <td className={`px-1.5 ${cellPadYClass} text-right`}>
                          <input
                            type="number"
                            min={1}
                            max={5000}
                            value={row.quantity}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              onUpdateItem(row.id, {
                                quantity: Math.max(1, Number(e.target.value) || 1),
                              })
                            }
                            aria-label={`Quantity for item ${row.itemNo}`}
                            className="w-12 px-1 py-0.5 text-right font-mono tabular-nums font-semibold text-[11px] rounded border border-slate-300/80 dark:border-slate-700 bg-white dark:bg-slate-950 focus:border-blue-600 focus:outline-none"
                          />
                        </td>
                        <td className={`px-2 ${cellPadYClass} text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap hidden sm:table-cell`}>
                          {summary ? summary.totalWeightKg.toFixed(1) : '0.0'}
                        </td>
                        <td className={`px-2 ${cellPadYClass} text-right`}>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteItem(row.id);
                            }}
                            title="Delete item"
                            aria-label={`Delete item ${row.itemNo}`}
                            className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Compact Schedule Totals Bar */}
          {items.length > 0 && (
            <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/70 px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums shrink-0">
              <div className="flex flex-wrap items-center gap-2 text-slate-600 dark:text-slate-400">
                <span>{scheduleTotals.area.toFixed(2)} m²</span>
                <span aria-hidden="true">·</span>
                <span>{scheduleTotals.weight.toFixed(1)} kg</span>
                <span aria-hidden="true">·</span>
                <span>{scheduleTotals.parts} blanks</span>
              </div>
              <div className="text-blue-700 dark:text-blue-400 font-semibold">
                Corners: {cornerSummary.totalCorners} pcs
                <span className="hidden xl:inline font-normal text-slate-500 dark:text-slate-400 ml-1.5">
                  ({cornerSummary.totalFlangedEnds} flanged ends)
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right Drag Splitter (Desktop only) */}
      {showInspector && activeItem && selectedSpec && (
        <div
          role={isLocked ? undefined : 'separator'}
          aria-orientation={isLocked ? undefined : 'vertical'}
          aria-label="Resize Properties Inspector"
          title={
            isLocked
              ? undefined
              : 'Drag to resize Properties Inspector · Double-click to auto-fit'
          }
          onMouseDown={isLocked ? undefined : () => setActiveDrag('inspector')}
          onDoubleClick={
            isLocked
              ? undefined
              : () =>
                  updateLayout({
                    inspectorWidthPx: computeAutoFitLayout(
                      window.innerWidth,
                      window.innerHeight
                    ).inspectorWidthPx,
                  })
          }
          className={`hidden lg:flex w-2 shrink-0 items-center justify-center ${
            isLocked ? 'pointer-events-none' : 'cursor-col-resize group'
          }`}
        >
          {!isLocked && (
            <span
              className={`w-0.5 rounded-full transition-colors ${
                activeDrag === 'inspector'
                  ? 'h-16 bg-blue-500'
                  : 'h-8 bg-slate-300 dark:bg-slate-700 group-hover:bg-blue-500 group-hover:h-12'
              }`}
            />
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* RIGHT DOCKABLE PANE: Always-On Properties & Fold Inspector        */}
      {/* ================================================================= */}
      {showInspector && activeItem && selectedSpec && (
        <aside className="lg:w-[var(--inspector-w)] shrink-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg flex flex-col overflow-hidden lg:h-full">
          {/* Inspector Header */}
          <div
            className={`px-3 py-2 border-b flex items-center justify-between gap-2 shrink-0 ${
              isDraftPreview
                ? 'border-amber-300/80 dark:border-amber-800 bg-amber-50/90 dark:bg-amber-950/40'
                : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60'
            }`}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <Sliders
                className={`w-3.5 h-3.5 shrink-0 ${
                  isDraftPreview
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-blue-600 dark:text-blue-400'
                }`}
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {isDraftPreview ? 'Preview' : `Item #${activeItem.itemNo}`} —{' '}
                    {selectedLibraryEntry
                      ? selectedLibraryEntry.code
                      : activeItem.fittingType === 'Custom DXF' &&
                          activeItem.customData?.name
                        ? activeItem.customData.name
                        : selectedSpec.shortLabel}
                  </span>
                </div>
                <div
                  className={`text-[10px] truncate ${
                    isDraftPreview
                      ? 'font-medium text-amber-700 dark:text-amber-300'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {isDraftPreview
                    ? 'Not added yet — adjust size & click Add Item below'
                    : selectedLibraryEntry
                      ? formatCategoryLabel(selectedLibraryEntry.category)
                      : selectedSpec.description}
                </div>
              </div>
            </div>
            {isDraftPreview ? (
              <button
                type="button"
                onClick={() => setDraftItem(null)}
                title="Discard preview"
                aria-label="Discard preview"
                className="p-1 rounded shrink-0 text-amber-700 dark:text-amber-300 hover:bg-amber-200/60 dark:hover:bg-amber-900/50"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                disabled={isLocked}
                onClick={() => updateLayout({ showInspector: false })}
                title={isLocked ? 'Layout locked — unlock to collapse' : 'Collapse Properties Inspector'}
                aria-label="Collapse Properties Inspector"
                className={`p-1 rounded shrink-0 ${
                  isLocked
                    ? 'text-slate-300 dark:text-slate-700 cursor-not-allowed'
                    : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                }`}
              >
                <PanelRightClose className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Scrollable Property Controls */}
          <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
            {/* Core Identity Row */}
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="col-span-2">
                <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-0.5">
                  Tag / System
                </label>
                <input
                  type="text"
                  value={activeItem.tagSystem}
                  onChange={(e) =>
                    handleUpdateActiveItem({ tagSystem: e.target.value })
                  }
                  className="w-full px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-0.5">
                  Qty
                </label>
                <NumericInput
                  min={1}
                  max={5000}
                  step={1}
                  value={activeItem.quantity}
                  onValueChange={(val) => handleUpdateActiveItem({ quantity: val })}
                  className="w-full px-2 py-1 font-mono tabular-nums font-semibold rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            {inspectorTab === 'specs' ? (
              <>
                {selectedLibraryEntry ? (
                  <DynamicSpecFields
                    item={activeItem}
                    libraryEntry={selectedLibraryEntry}
                    settings={settings}
                    onChangeSpecs={(nextSpecs, envPatch) =>
                      handleUpdateActiveItem({
                        custom_specs: nextSpecs,
                        ...envPatch,
                      })
                    }
                    onChangeMaterial={(nextMaterial, inferredGauge) =>
                      handleUpdateActiveItem({
                        material: nextMaterial,
                        gauge: inferredGauge,
                      })
                    }
                  />
                ) : (
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-0.5">
                        {selectedSpec.w1Label} (mm)
                      </label>
                      <NumericInput
                        min={25}
                        max={5000}
                        step={1}
                        value={activeItem.width1}
                        onValueChange={(val) =>
                          handleUpdateActiveItem(
                            selectedSpec.isRoundPrimary
                              ? { width1: val, depth1: val }
                              : { width1: val }
                          )
                        }
                        className="w-full px-2 py-1 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>

                    {!selectedSpec.isRoundPrimary && (
                      <div>
                        <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-0.5">
                          {selectedSpec.d1Label} (mm)
                        </label>
                        <NumericInput
                          min={25}
                          max={5000}
                          step={1}
                          value={activeItem.depth1}
                          onValueChange={(val) =>
                            handleUpdateActiveItem({ depth1: val })
                          }
                          className="w-full px-2 py-1 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>
                    )}

                    {selectedSpec.usesSecondDim && (
                      <div>
                        <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-0.5">
                          {selectedSpec.w2Label} (mm)
                        </label>
                        <NumericInput
                          min={25}
                          max={5000}
                          step={1}
                          value={activeItem.width2}
                          onValueChange={(val) =>
                            handleUpdateActiveItem(
                              selectedSpec.isRoundSecondary
                                ? { width2: val, depth2: val }
                                : { width2: val }
                            )
                          }
                          className="w-full px-2 py-1 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>
                    )}

                    {selectedSpec.usesSecondDim && !selectedSpec.isRoundSecondary && (
                      <div>
                        <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-0.5">
                          {selectedSpec.d2Label} (mm)
                        </label>
                        <NumericInput
                          min={25}
                          max={5000}
                          step={1}
                          value={activeItem.depth2}
                          onValueChange={(val) =>
                            handleUpdateActiveItem({ depth2: val })
                          }
                          className="w-full px-2 py-1 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>
                    )}

                    <div>
                      <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-0.5">
                        {selectedSpec.lenLabel} (mm)
                      </label>
                      <NumericInput
                        min={10}
                        max={5000}
                        step={1}
                        value={activeItem.lengthOrRadius}
                        onValueChange={(val) =>
                          handleUpdateActiveItem({ lengthOrRadius: val })
                        }
                        className="w-full px-2 py-1 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>

                    {selectedSpec.usesOffsetDim && (
                      <div>
                        <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-0.5">
                          {selectedSpec.angleLabel}
                        </label>
                        <NumericInput
                          min={0}
                          max={5000}
                          step={1}
                          value={resolveOffsetDimensionMm(
                            activeItem,
                            settings.fittingDefaults?.offsetDefaultMm ?? 250
                          )}
                          onValueChange={(val) =>
                            handleUpdateActiveItem({ offsetMm: val, angle: 0 })
                          }
                          className="w-full px-2 py-1 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>
                    )}

                    {selectedSpec.usesAngle && (
                      <div>
                        <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-0.5">
                          {selectedSpec.angleLabel}
                        </label>
                        <NumericInput
                          min={5}
                          max={180}
                          step={1}
                          value={activeItem.angle}
                          onValueChange={(val) =>
                            handleUpdateActiveItem({ angle: val })
                          }
                          className="w-full px-2 py-1 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>
                    )}

                    {selectedSpec.usesGoreCount && (
                      <div>
                        <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-0.5">
                          Elbow Gores
                        </label>
                        <select
                          value={
                            activeItem.goreCount ??
                            settings.fittingDefaults?.defaultGoreCount ??
                            5
                          }
                          onChange={(e) =>
                            handleUpdateActiveItem({
                              goreCount: Number(e.target.value),
                            })
                          }
                          className="w-full px-2 py-1 font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          {[3, 4, 5, 6, 7].map((g) => (
                            <option key={g} value={g}>
                              {g} Gores
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {selectedSpec.usesOffsetDir && (
                      <div className="col-span-2">
                        <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-0.5">
                          Offset Plane
                        </label>
                        <select
                          value={activeItem.offsetDirection ?? 'horizontal'}
                          onChange={(e) =>
                            handleUpdateActiveItem({
                              offsetDirection: e.target.value as 'horizontal' | 'vertical',
                            })
                          }
                          className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          <option value="horizontal">Horizontal (W-plane)</option>
                          <option value="vertical">Vertical (D-plane)</option>
                        </select>
                      </div>
                    )}

                    {selectedSpec.usesAlignment && (
                      <div className="col-span-2">
                        <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-0.5">
                          Alignment / Flat Side
                        </label>
                        {selectedSpec.type === 'Round Reducer' ? (
                          <select
                            value={
                              activeItem.eccentricAlign &&
                              activeItem.eccentricAlign !== 'centered'
                                ? 'bottom-flat'
                                : 'centered'
                            }
                            onChange={(e) =>
                              handleUpdateActiveItem({
                                eccentricAlign: e.target.value as ReducerAlignment,
                              })
                            }
                            className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          >
                            <option value="centered">Centered (Concentric)</option>
                            <option value="bottom-flat">Side Flat (Eccentric)</option>
                          </select>
                        ) : (
                          <select
                            value={
                              activeItem.eccentricAlign ??
                              (selectedSpec.type === 'Eccentric Reducer'
                                ? 'bottom-left-flat'
                                : 'centered')
                            }
                            onChange={(e) => {
                              const nextAlign = e.target.value as ReducerAlignment;
                              handleUpdateActiveItem({
                                eccentricAlign: nextAlign,
                                fittingType:
                                  nextAlign === 'centered'
                                    ? 'Concentric Reducer'
                                    : 'Eccentric Reducer',
                              });
                            }}
                            className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          >
                            <option value="centered">Centered (Concentric)</option>
                            <option value="left-flat">Side Flat — Left</option>
                            <option value="right-flat">Side Flat — Right</option>
                            <option value="bottom-flat">Side Flat — Bottom</option>
                            <option value="top-flat">Side Flat — Top</option>
                            <option value="bottom-left-flat">Side Flat — Bottom &amp; Left</option>
                            <option value="bottom-right-flat">Side Flat — Bottom &amp; Right</option>
                          </select>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Flange & Material Row */}
                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                  <div>
                    <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-0.5">
                      Flange / Connector
                    </label>
                    <select
                      value={activeItem.flangeType}
                      onChange={(e) =>
                        handleUpdateActiveItem({
                          flangeType: e.target.value as FlangeType,
                        })
                      }
                      className="w-full px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {settings.flangeProfiles.map((fp) => (
                        <option key={fp.id} value={fp.name}>
                          {fp.name} (+{fp.allowanceMm})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-0.5">
                      Gauge
                    </label>
                    <select
                      value={activeItem.gauge}
                      onChange={(e) =>
                        handleUpdateActiveItem({
                          gauge: e.target.value as GaugeType,
                        })
                      }
                      className="w-full px-2 py-1 font-mono text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {settings.gaugeProfiles.map((gp) => (
                        <option key={gp.id} value={gp.id}>
                          {gp.id} ({gp.thicknessMm}mm)
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Fold Blank Split Quick Selector */}
                {activeSummary?.foldOptions && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                    <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                      Fold Blank Split
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { mode: 'auto', short: 'Auto (2-Pt)' },
                          { mode: 'l-wrapper', short: '2×L' },
                          { mode: 'u-fold', short: 'U+1' },
                          { mode: 'three-piece', short: '3-Pt' },
                          { mode: 'four-piece', short: '4-Pt' },
                          { mode: 'full-wrap', short: '1-Pt Wrap' },
                        ] as { mode: FoldLayoutMode; short: string }[]
                      ).map((btn) => {
                        const explicitMode = activeItem.foldLayoutMode ?? 'auto';
                        const isBtnSelected =
                          btn.mode === 'auto'
                            ? explicitMode === 'auto'
                            : explicitMode === btn.mode ||
                              (explicitMode === 'auto' &&
                                activeSummary.activeFoldMode === btn.mode);
                        return (
                          <button
                            key={btn.mode}
                            type="button"
                            onClick={() =>
                              handleUpdateActiveItem({ foldLayoutMode: btn.mode })
                            }
                            className={`px-1.5 py-1 text-[11px] font-medium rounded border text-center transition-colors whitespace-nowrap ${
                              isBtnSelected
                                ? 'border-blue-600 bg-blue-600 text-white font-semibold'
                                : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:border-slate-400'
                            }`}
                          >
                            {btn.short}
                          </button>
                        );
                      })}
                    </div>
                    <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {activeSummary.foldSummaryLabel}
                    </div>
                  </div>
                )}

                {/* Shop Notes */}
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                  <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-0.5">
                    Fabrication Notes
                  </label>
                  <input
                    type="text"
                    value={activeItem.notes ?? ''}
                    placeholder="e.g. Acoustic line, turning vanes..."
                    onChange={(e) =>
                      handleUpdateActiveItem({ notes: e.target.value })
                    }
                    className="w-full px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </>
            ) : (
              <div className="space-y-3">
                {activeSummary?.foldOptions && (
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                      Fold Feasibility vs Stock Sheet
                    </div>
                    {activeSummary.foldOptions.map((opt) => {
                      const isActive = activeSummary.activeFoldMode === opt.mode;
                      return (
                        <button
                          key={opt.mode}
                          type="button"
                          onClick={() =>
                            handleUpdateActiveItem({ foldLayoutMode: opt.mode })
                          }
                          className={`w-full text-left px-2 py-1.5 rounded border text-[11px] flex items-center justify-between gap-2 transition-colors ${
                            isActive
                              ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/40 text-slate-900 dark:text-slate-100'
                              : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="font-semibold truncate">{opt.label}</div>
                            <div className="font-mono tabular-nums text-[10px] opacity-85 truncate">
                              {Math.round(opt.blankWidthMm)}×{Math.round(opt.blankHeightMm)} mm
                            </div>
                          </div>
                          <span
                            className={`inline-flex items-center gap-0.5 font-mono shrink-0 text-[10px] ${
                              opt.fitsSheet
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {opt.fitsSheet ? (
                              <CheckCircle2 className="w-3 h-3" />
                            ) : (
                              <XCircle className="w-3 h-3" />
                            )}
                            {opt.fitsSheet ? 'Fits' : 'Over'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {activeSummary && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                      Developed Cut Blanks ({activeSummary.parts.length})
                    </div>
                    <div className="space-y-1">
                      {activeSummary.parts.map((p) => (
                        <div
                          key={p.partId}
                          className="flex flex-col px-2 py-1.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px]"
                        >
                          <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                            {p.partName}
                          </span>
                          <span className="font-mono tabular-nums text-[10px] text-slate-500 dark:text-slate-400">
                            {Math.round(p.bboxWidth)}×{Math.round(p.bboxHeight)} mm · ×
                            {p.quantityPerFitting * activeItem.quantity}
                            {(p.cutSegments?.length ?? 0) > 0
                              ? ` · ${p.cutSegments!.length} slits`
                              : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Inspector Bottom Tabs + Item Readout + Add Item / Actions */}
          <div className="px-3 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded">
                <button
                  type="button"
                  onClick={() => setInspectorTab('specs')}
                  className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors ${
                    inspectorTab === 'specs'
                      ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Dims &amp; Fold
                </button>
                <button
                  type="button"
                  onClick={() => setInspectorTab('blanks')}
                  className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors ${
                    inspectorTab === 'blanks'
                      ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Blanks ({activeSummary?.parts.length ?? 0})
                </button>
              </div>

              {!isDraftPreview && selectedRowItem && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onDuplicateItem(selectedRowItem.id)}
                    title="Duplicate selected item"
                    aria-label="Duplicate selected item"
                    className="p-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-blue-600"
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteItem(selectedRowItem.id)}
                    title="Delete selected item"
                    aria-label="Delete selected item"
                    className="p-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-red-600"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              <span>{activeSummary ? activeSummary.grossAreaSqM.toFixed(2) : '0.00'} m²</span>
              <span>{activeSummary ? activeSummary.totalWeightKg.toFixed(1) : '0.0'} kg</span>
              <span>{activeSummary?.totalCorners ?? 0} crn</span>
            </div>

            {isDraftPreview && (
              <div className="flex items-center gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={handleCommitDraft}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  Add Item
                </button>
                <button
                  type="button"
                  onClick={() => setDraftItem(null)}
                  className="px-2.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-colors whitespace-nowrap shrink-0"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </aside>
      )}

      {/* Offline Custom DXF Duct Library Modal */}
      <CustomDuctLibraryModal
        open={libraryModalOpen}
        onClose={() => setLibraryModalOpen(false)}
        templates={customLibrary}
        settings={settings}
        onSaveTemplate={onSaveCustomTemplate}
        onDeleteTemplate={onDeleteCustomTemplate}
        onAddTemplateToList={onAddCustomTemplateItem}
      />

      {/* Master HVAC Item Library Modal */}
      <ItemLibraryModal
        open={itemCatalogOpen}
        onClose={() => setItemCatalogOpen(false)}
        library={itemLibrary}
        settings={settings}
        onSaveEntry={onSaveItemLibraryEntry}
        onDeleteEntry={onDeleteItemLibraryEntry}
        onAddEntryToJob={onAddLibraryItemToJob}
      />
    </div>
  );
};

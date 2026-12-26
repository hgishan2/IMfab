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
  computeAutoFitLayout,
  getFittingCatalogEntry,
  normalizeFittingType,
  RECTANGULAR_FITTING_TYPES,
  resolveOffsetDimensionMm,
  ROUND_FITTING_TYPES,
} from '../lib/constants';
import {
  formatCategoryLabel,
  formatCustomSpecsSummary,
  getReadinessLabel,
  inferGaugeFromMaterial,
  isBoughtOutOrFreeIssue,
  syncDuctItemEnvelopeFromSpecs,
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

  const selectedItem = useMemo(
    () => items.find((i) => i.id === selectedItemId) ?? items[0] ?? null,
    [items, selectedItemId]
  );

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
        const idx = filteredItems.findIndex((it) => it.id === selectedItem?.id);
        const nextIdx =
          e.key === 'ArrowDown'
            ? (idx + 1) % filteredItems.length
            : (idx - 1 + filteredItems.length) % filteredItems.length;
        onSelectItem(filteredItems[nextIdx].id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [filteredItems, selectedItem?.id, onSelectItem]);

  const selectedSpec = useMemo(
    () => (selectedItem ? getFittingCatalogEntry(selectedItem.fittingType) : null),
    [selectedItem]
  );

  const selectedLibraryEntry = useMemo(
    () => (selectedItem?.lib_id ? itemLibraryMap.get(selectedItem.lib_id) ?? null : null),
    [selectedItem, itemLibraryMap]
  );

  const itemSummaries = useMemo(() => {
    const map = new Map<string, ReturnType<typeof summarizeDuctItem>>();
    for (const it of items) {
      map.set(it.id, summarizeDuctItem(it, settings));
    }
    return map;
  }, [items, settings]);

  const selectedSummary = selectedItem ? itemSummaries.get(selectedItem.id) ?? null : null;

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

  const handleFittingTypeChange = (row: DuctItem, nextTypeRaw: FittingType) => {
    const nextType = normalizeFittingType(nextTypeRaw);
    const entry = getFittingCatalogEntry(nextType);
    const patch: Partial<DuctItem> = {
      fittingType: nextType,
    };

    if (entry.isRoundPrimary) {
      patch.depth1 = row.width1;
    }
    if (entry.isRoundSecondary) {
      patch.depth2 = entry.usesSecondDim
        ? Math.min(row.width1, row.width2 || Math.round(row.width1 * 0.7))
        : row.width1;
      patch.width2 = patch.depth2;
    }
    if (!entry.usesSecondDim && !entry.isRoundPrimary) {
      patch.width2 = row.width1;
      patch.depth2 = row.depth1;
    }
    if (entry.defaultPatch.angle !== undefined) {
      patch.angle = entry.defaultPatch.angle;
    } else if (!entry.usesAngle) {
      patch.angle = 0;
    }
    if (nextType === 'Radius Elbow' || nextType === 'Round Elbow') {
      patch.lengthOrRadius = Math.max(150, entry.defaultPatch.lengthOrRadius ?? 300);
    } else if (nextType === 'End Cap' || nextType === 'Round End Cap') {
      patch.lengthOrRadius = entry.defaultPatch.lengthOrRadius ?? 35;
    } else if (
      nextType === 'Square-to-Round' ||
      nextType === 'Round Reducer' ||
      nextType === 'Branch / Shoe' ||
      nextType === 'Round Saddle Tap' ||
      nextType === 'Round Tee / Lateral'
    ) {
      patch.lengthOrRadius = entry.defaultPatch.lengthOrRadius ?? 400;
    } else if (nextType === 'Straight Duct' || nextType === 'Round Straight') {
      if (row.lengthOrRadius < 250) {
        patch.lengthOrRadius = settings.maxDuctLengthMm;
      }
    }
    if (entry.usesGoreCount && !row.goreCount) {
      patch.goreCount = settings.fittingDefaults?.defaultGoreCount ?? 5;
    }
    if (entry.usesOffsetDir && !row.offsetDirection) {
      patch.offsetDirection = 'horizontal';
    }
    if (entry.usesOffsetDim) {
      patch.offsetMm =
        typeof row.offsetMm === 'number' && Number.isFinite(row.offsetMm)
          ? row.offsetMm
          : settings.fittingDefaults?.offsetDefaultMm ?? 250;
      patch.angle = 0;
    }
    if (entry.category === 'round' && row.flangeType === 'TDC/TDF') {
      patch.flangeType = 'Raw Edge';
    }
    if (nextType === 'Concentric Reducer') {
      patch.eccentricAlign = 'centered';
    } else if (nextType === 'Eccentric Reducer') {
      patch.eccentricAlign =
        row.eccentricAlign && row.eccentricAlign !== 'centered'
          ? row.eccentricAlign
          : 'bottom-left-flat';
    } else if (nextType === 'Round Reducer') {
      patch.eccentricAlign =
        row.eccentricAlign && row.eccentricAlign !== 'centered'
          ? 'bottom-flat'
          : 'centered';
    }
    onUpdateItem(row.id, patch);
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

          {/* 1-Click Fitting Grid */}
          <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1">
            {browserCategory === 'rect' && (
              <div className="grid grid-cols-2 lg:grid-cols-2 gap-1.5">
                {filteredBrowserRect.map((ft) => {
                  const spec = getFittingCatalogEntry(ft);
                  return (
                    <button
                      key={ft}
                      type="button"
                      onClick={() => onAddItem(ft)}
                      title={`1-click add: ${spec.shortLabel} — ${spec.description}`}
                      className="group flex flex-col items-center justify-center gap-1 p-2 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 hover:border-blue-500 hover:bg-blue-50/70 dark:hover:bg-blue-950/40 transition-colors text-center"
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
                  return (
                    <button
                      key={ft}
                      type="button"
                      onClick={() => onAddItem(ft)}
                      title={`1-click add: ${spec.shortLabel} — ${spec.description}`}
                      className="group flex flex-col items-center justify-center gap-1 p-2 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 hover:border-cyan-500 hover:bg-cyan-50/60 dark:hover:bg-cyan-950/35 transition-colors text-center"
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
                {filteredBrowserLib.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => onAddLibraryItemToJob(entry)}
                    className="w-full text-left px-2.5 py-2 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 hover:border-blue-500 hover:bg-blue-50/60 dark:hover:bg-blue-950/35 transition-colors"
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
                ))}
                {filteredBrowserLib.length === 0 && (
                  <div className="text-[11px] text-slate-500 text-center py-4">
                    No matching catalog items.
                  </div>
                )}
              </div>
            )}

            {browserCategory === 'dxf' && (
              <div className="space-y-1.5">
                {filteredBrowserDxf.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => onAddCustomTemplateItem(tpl, 1)}
                    className="w-full text-left px-2.5 py-2 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 hover:border-emerald-500 hover:bg-emerald-50/60 dark:hover:bg-emerald-950/35 transition-colors"
                  >
                    <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {tpl.name}
                    </div>
                    <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                      {Math.round(tpl.bboxWidth)}×{Math.round(tpl.bboxHeight)} mm
                    </div>
                  </button>
                ))}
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
              onClick={() => onAddItem('Straight Duct')}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Duct
            </button>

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
        {viewportMode !== 'table' && selectedItem && (
          <div className="lg:h-[var(--vp-split)] lg:shrink-0 lg:min-h-[180px] min-h-[300px] overflow-hidden flex flex-col">
            {viewportMode === '3d' && (
              <Duct3DPreview item={selectedItem} settings={settings} fillHeight />
            )}
            {viewportMode === '2d' && (
              <FlatPatternPreview item={selectedItem} settings={settings} fillHeight />
            )}
            {viewportMode === 'split' && (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-2 h-full min-h-0">
                <div className="min-h-[280px] lg:min-h-0 h-full overflow-hidden">
                  <Duct3DPreview item={selectedItem} settings={settings} fillHeight compact />
                </div>
                <div className="min-h-[280px] lg:min-h-0 h-full overflow-hidden">
                  <FlatPatternPreview item={selectedItem} settings={settings} fillHeight />
                </div>
              </div>
            )}
          </div>
        )}

        {/* Center Horizontal Drag Splitter (Desktop only) */}
        {viewportMode !== 'table' && selectedItem && (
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
            <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
              Job Contents ({filteredItems.length}/{items.length})
              <span className="hidden xl:inline ml-2 text-[11px] font-normal text-slate-400">
                Use ↑↓ arrows to step items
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

          {/* Scrollable Spreadsheet Body */}
          {items.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-10 px-6 text-center gap-2">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Job is empty — click any fitting in the Item Browser on the left to add instantly.
              </p>
              <button
                type="button"
                onClick={() => onAddItem('Straight Duct')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded"
              >
                <Plus className="w-3.5 h-3.5" />
                Add First Straight Duct
              </button>
            </div>
          ) : (
            <div className="flex-1 min-h-0 overflow-auto">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-950 shadow-[0_1px_0_0_rgba(148,163,184,0.2)]">
                  <tr className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-1.5 px-2 whitespace-nowrap">#</th>
                    <th className="py-1.5 px-2 whitespace-nowrap">Tag / System</th>
                    <th className="py-1.5 px-2 whitespace-nowrap">Fitting / Item</th>
                    <th className="py-1.5 px-1.5 text-right whitespace-nowrap">W1/Ø1</th>
                    <th className="py-1.5 px-1.5 text-right whitespace-nowrap">D1</th>
                    <th className="py-1.5 px-1.5 text-right whitespace-nowrap">W2/Ø2</th>
                    <th className="py-1.5 px-1.5 text-right whitespace-nowrap">D2</th>
                    <th className="py-1.5 px-1.5 text-right whitespace-nowrap">Len/R</th>
                    {!simpleMode && (
                      <th className="py-1.5 px-1.5 text-right whitespace-nowrap">Ang/Off</th>
                    )}
                    <th className="py-1.5 px-1.5 whitespace-nowrap">Flange</th>
                    <th className="py-1.5 px-1.5 whitespace-nowrap">Ga</th>
                    <th className="py-1.5 px-1.5 text-right whitespace-nowrap">Qty</th>
                    <th className="py-1.5 px-1.5 whitespace-nowrap">Blank &amp; Fold</th>
                    {!simpleMode && (
                      <th className="py-1.5 px-1.5 text-right whitespace-nowrap">Pcs</th>
                    )}
                    <th className="py-1.5 px-1.5 text-right whitespace-nowrap">kg</th>
                    <th className="py-1.5 px-2 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                  {filteredItems.map((row) => {
                    const isSelected = selectedItem?.id === row.id;
                    const summary = itemSummaries.get(row.id);
                    const entry = getFittingCatalogEntry(row.fittingType);
                    const libEntry = row.lib_id ? itemLibraryMap.get(row.lib_id) ?? null : null;
                    const specSummary = libEntry ? formatCustomSpecsSummary(row, libEntry) : '';
                    const readinessLabel = getReadinessLabel(row, libEntry);

                    return (
                      <tr
                        key={row.id}
                        onClick={() => onSelectItem(row.id)}
                        className={`${rowHeightClass} cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-blue-50 dark:bg-blue-950/45'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className={`px-2 ${cellPadYClass} font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-200`}>
                          <input
                            type="number"
                            min={1}
                            value={row.itemNo}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              onUpdateItem(row.id, {
                                itemNo: Math.max(1, Number(e.target.value) || 1),
                              })
                            }
                            aria-label={`Item number for ${row.tagSystem}`}
                            className="w-9 px-1 py-0.5 font-mono tabular-nums text-xs rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent focus:outline-none"
                          />
                        </td>

                        <td className="px-2 py-0.5">
                          <input
                            type="text"
                            value={row.tagSystem}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => onUpdateItem(row.id, { tagSystem: e.target.value })}
                            aria-label={`Tag system for item ${row.itemNo}`}
                            className="w-24 px-1 py-0.5 text-xs font-medium rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none"
                          />
                        </td>

                        <td className="px-2 py-0.5">
                          <select
                            value={libEntry ? `lib:${libEntry.id}` : entry.type}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val.startsWith('lib:')) {
                                const nextLib = itemLibraryMap.get(val.slice(4));
                                if (nextLib) {
                                  const nextSpecs = { ...nextLib.default_specs };
                                  const env = syncDuctItemEnvelopeFromSpecs(
                                    nextLib,
                                    nextSpecs,
                                    settings
                                  );
                                  onUpdateItem(row.id, {
                                    lib_id: nextLib.id,
                                    material: nextLib.default_material,
                                    gauge: inferGaugeFromMaterial(
                                      nextLib.default_material,
                                      settings
                                    ),
                                    custom_specs: nextSpecs,
                                    ...env,
                                  });
                                }
                                return;
                              }
                              if (row.lib_id) {
                                onUpdateItem(row.id, {
                                  lib_id: undefined,
                                  custom_specs: undefined,
                                });
                              }
                              handleFittingTypeChange(row, val as FittingType);
                            }}
                            aria-label={`Fitting type for item ${row.itemNo}`}
                            className="w-36 px-1 py-0.5 text-xs rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent text-slate-800 dark:text-slate-100 focus:outline-none"
                          >
                            <optgroup label="Rectangular & Transitions">
                              {RECTANGULAR_FITTING_TYPES.map((ft) => (
                                <option key={ft} value={ft} className="bg-white dark:bg-slate-950">
                                  {ft}
                                </option>
                              ))}
                            </optgroup>
                            <optgroup label="Round & Spiral">
                              {ROUND_FITTING_TYPES.map((ft) => (
                                <option key={ft} value={ft} className="bg-white dark:bg-slate-950">
                                  {ft}
                                </option>
                              ))}
                            </optgroup>
                            <optgroup label="Specialized Item Library">
                              {itemLibrary.map((lib) => (
                                <option
                                  key={lib.id}
                                  value={`lib:${lib.id}`}
                                  className="bg-white dark:bg-slate-950"
                                >
                                  {lib.code} — {lib.name}
                                </option>
                              ))}
                            </optgroup>
                            {row.fittingType === 'Custom DXF' && !libEntry && (
                              <optgroup label="Custom DXF">
                                <option value="Custom DXF" className="bg-white dark:bg-slate-950">
                                  {row.customData?.name
                                    ? `DXF: ${row.customData.name}`
                                    : 'Custom DXF'}
                                </option>
                              </optgroup>
                            )}
                          </select>
                          {libEntry && (specSummary || readinessLabel) && (
                            <div className="pl-1 max-w-44 truncate text-[10px] font-mono text-slate-500 dark:text-slate-400">
                              {readinessLabel && (
                                <span className="text-amber-600 dark:text-amber-400 font-sans font-medium mr-1">
                                  [{readinessLabel}]
                                </span>
                              )}
                              {specSummary}
                            </div>
                          )}
                        </td>

                        <td className="px-1.5 py-0.5 text-right">
                          <NumericInput
                            min={25}
                            max={5000}
                            step={1}
                            value={row.width1}
                            onClick={(e) => e.stopPropagation()}
                            onValueChange={(val) =>
                              onUpdateItem(
                                row.id,
                                entry.isRoundPrimary
                                  ? { width1: val, depth1: val }
                                  : { width1: val }
                              )
                            }
                            aria-label={`${entry.w1Label} for item ${row.itemNo}`}
                            className="w-14 px-1 py-0.5 text-right font-mono tabular-nums text-xs rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent focus:outline-none"
                          />
                        </td>

                        <td className="px-1.5 py-0.5 text-right">
                          {entry.isRoundPrimary ? (
                            <span className="inline-block w-12 text-right font-mono text-[11px] text-slate-400 dark:text-slate-500">
                              Ø{row.width1}
                            </span>
                          ) : (
                            <NumericInput
                              min={25}
                              max={5000}
                              step={1}
                              value={row.depth1}
                              onClick={(e) => e.stopPropagation()}
                              onValueChange={(val) => onUpdateItem(row.id, { depth1: val })}
                              aria-label={`${entry.d1Label} for item ${row.itemNo}`}
                              className="w-14 px-1 py-0.5 text-right font-mono tabular-nums text-xs rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent focus:outline-none"
                            />
                          )}
                        </td>

                        <td className="px-1.5 py-0.5 text-right">
                          <NumericInput
                            min={25}
                            max={5000}
                            step={1}
                            disabled={!entry.usesSecondDim}
                            value={row.width2}
                            onClick={(e) => e.stopPropagation()}
                            onValueChange={(val) =>
                              onUpdateItem(
                                row.id,
                                entry.isRoundSecondary
                                  ? { width2: val, depth2: val }
                                  : { width2: val }
                              )
                            }
                            aria-label={`${entry.w2Label} for item ${row.itemNo}`}
                            className={`w-14 px-1 py-0.5 text-right font-mono tabular-nums text-xs rounded border border-transparent focus:outline-none ${
                              entry.usesSecondDim
                                ? 'hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent'
                                : 'text-slate-400 dark:text-slate-600 bg-transparent cursor-not-allowed'
                            }`}
                          />
                        </td>

                        <td className="px-1.5 py-0.5 text-right">
                          {entry.isRoundSecondary || !entry.usesSecondDim ? (
                            <span className="inline-block w-12 text-right font-mono text-[11px] text-slate-400 dark:text-slate-600">
                              {entry.usesSecondDim && entry.isRoundSecondary
                                ? `Ø${row.width2}`
                                : '—'}
                            </span>
                          ) : (
                            <NumericInput
                              min={25}
                              max={5000}
                              step={1}
                              value={row.depth2}
                              onClick={(e) => e.stopPropagation()}
                              onValueChange={(val) => onUpdateItem(row.id, { depth2: val })}
                              aria-label={`${entry.d2Label} for item ${row.itemNo}`}
                              className="w-14 px-1 py-0.5 text-right font-mono tabular-nums text-xs rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent focus:outline-none"
                            />
                          )}
                        </td>

                        <td className="px-1.5 py-0.5 text-right">
                          <NumericInput
                            min={10}
                            max={5000}
                            step={1}
                            value={row.lengthOrRadius}
                            onClick={(e) => e.stopPropagation()}
                            onValueChange={(val) => onUpdateItem(row.id, { lengthOrRadius: val })}
                            aria-label={`${entry.lenLabel} for item ${row.itemNo}`}
                            className="w-14 px-1 py-0.5 text-right font-mono tabular-nums text-xs rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent focus:outline-none"
                          />
                        </td>

                        {!simpleMode && (
                          <td className="px-1.5 py-0.5 text-right">
                            {entry.usesOffsetDim ? (
                              <NumericInput
                                min={0}
                                max={5000}
                                step={1}
                                value={resolveOffsetDimensionMm(
                                  row,
                                  settings.fittingDefaults?.offsetDefaultMm ?? 250
                                )}
                                onClick={(e) => e.stopPropagation()}
                                onValueChange={(val) =>
                                  onUpdateItem(row.id, { offsetMm: val, angle: 0 })
                                }
                                aria-label={`Offset mm for item ${row.itemNo}`}
                                className="w-12 px-1 py-0.5 text-right font-mono tabular-nums text-xs rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent focus:outline-none"
                              />
                            ) : (
                              <NumericInput
                                min={0}
                                max={180}
                                step={1}
                                disabled={!entry.usesAngle}
                                value={row.angle}
                                onClick={(e) => e.stopPropagation()}
                                onValueChange={(val) => onUpdateItem(row.id, { angle: val })}
                                aria-label={`Angle for item ${row.itemNo}`}
                                className={`w-11 px-1 py-0.5 text-right font-mono tabular-nums text-xs rounded border border-transparent focus:outline-none ${
                                  entry.usesAngle
                                    ? 'hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent'
                                    : 'text-slate-400 dark:text-slate-600 bg-transparent cursor-not-allowed'
                                }`}
                              />
                            )}
                          </td>
                        )}

                        <td className="px-1.5 py-0.5">
                          <select
                            value={row.flangeType}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              onUpdateItem(row.id, { flangeType: e.target.value as FlangeType })
                            }
                            aria-label={`Flange type for item ${row.itemNo}`}
                            className="w-22 px-1 py-0.5 text-[11px] rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent text-slate-800 dark:text-slate-100 focus:outline-none"
                          >
                            {settings.flangeProfiles.map((fp) => (
                              <option
                                key={fp.id}
                                value={fp.name}
                                className="bg-white dark:bg-slate-950"
                              >
                                {fp.name}
                              </option>
                            ))}
                            {!settings.flangeProfiles.some((fp) => fp.name === row.flangeType) && (
                              <option
                                value={row.flangeType}
                                className="bg-white dark:bg-slate-950"
                              >
                                {row.flangeType}
                              </option>
                            )}
                          </select>
                        </td>

                        <td className="px-1.5 py-0.5">
                          <select
                            value={row.gauge}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              onUpdateItem(row.id, { gauge: e.target.value as GaugeType })
                            }
                            aria-label={`Gauge for item ${row.itemNo}`}
                            className="w-15 px-1 py-0.5 font-mono text-[11px] rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent text-slate-800 dark:text-slate-100 focus:outline-none"
                          >
                            {settings.gaugeProfiles.map((gp) => (
                              <option
                                key={gp.id}
                                value={gp.id}
                                className="bg-white dark:bg-slate-950"
                              >
                                {gp.id}
                              </option>
                            ))}
                            {!settings.gaugeProfiles.some((gp) => gp.id === row.gauge) && (
                              <option value={row.gauge} className="bg-white dark:bg-slate-950">
                                {row.gauge}
                              </option>
                            )}
                          </select>
                        </td>

                        <td className="px-1.5 py-0.5 text-right">
                          <input
                            type="number"
                            min={1}
                            value={row.quantity}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              onUpdateItem(row.id, {
                                quantity: Math.max(1, Number(e.target.value) || 1),
                              })
                            }
                            aria-label={`Quantity for item ${row.itemNo}`}
                            className="w-11 px-1 py-0.5 text-right font-mono tabular-nums font-semibold text-xs rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent focus:outline-none"
                          />
                        </td>

                        <td className="px-1.5 py-0.5 font-mono tabular-nums text-[10px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {summary?.foldSummaryLabel ?? '—'}
                        </td>

                        {!simpleMode && (
                          <td className="px-1.5 py-0.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {summary?.totalPartsCount ?? 0}
                          </td>
                        )}

                        <td className="px-1.5 py-0.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">
                          {summary ? summary.totalWeightKg.toFixed(1) : '0.0'}
                        </td>

                        <td className="px-2 py-0.5 text-right">
                          <div className="inline-flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDuplicateItem(row.id);
                              }}
                              title="Duplicate item"
                              aria-label={`Duplicate item ${row.itemNo}`}
                              className="p-1 rounded text-slate-400 hover:text-blue-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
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
                          </div>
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
      {showInspector && selectedItem && selectedSpec && (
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
      {showInspector && selectedItem && selectedSpec && (
        <aside className="lg:w-[var(--inspector-w)] shrink-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg flex flex-col overflow-hidden lg:h-full">
          {/* Inspector Header */}
          <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <Sliders className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                  Item #{selectedItem.itemNo} —{' '}
                  {selectedLibraryEntry
                    ? selectedLibraryEntry.code
                    : selectedItem.fittingType === 'Custom DXF' &&
                        selectedItem.customData?.name
                      ? selectedItem.customData.name
                      : selectedSpec.shortLabel}
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                  {selectedLibraryEntry
                    ? formatCategoryLabel(selectedLibraryEntry.category)
                    : selectedSpec.description}
                </div>
              </div>
            </div>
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
                  value={selectedItem.tagSystem}
                  onChange={(e) =>
                    onUpdateItem(selectedItem.id, { tagSystem: e.target.value })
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
                  value={selectedItem.quantity}
                  onValueChange={(val) => onUpdateItem(selectedItem.id, { quantity: val })}
                  className="w-full px-2 py-1 font-mono tabular-nums font-semibold rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            {inspectorTab === 'specs' ? (
              <>
                {selectedLibraryEntry ? (
                  <DynamicSpecFields
                    item={selectedItem}
                    libraryEntry={selectedLibraryEntry}
                    settings={settings}
                    onChangeSpecs={(nextSpecs, envPatch) =>
                      onUpdateItem(selectedItem.id, {
                        custom_specs: nextSpecs,
                        ...envPatch,
                      })
                    }
                    onChangeMaterial={(nextMaterial, inferredGauge) =>
                      onUpdateItem(selectedItem.id, {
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
                        value={selectedItem.width1}
                        onValueChange={(val) =>
                          onUpdateItem(
                            selectedItem.id,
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
                          value={selectedItem.depth1}
                          onValueChange={(val) =>
                            onUpdateItem(selectedItem.id, { depth1: val })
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
                          value={selectedItem.width2}
                          onValueChange={(val) =>
                            onUpdateItem(
                              selectedItem.id,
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
                          value={selectedItem.depth2}
                          onValueChange={(val) =>
                            onUpdateItem(selectedItem.id, { depth2: val })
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
                        value={selectedItem.lengthOrRadius}
                        onValueChange={(val) =>
                          onUpdateItem(selectedItem.id, { lengthOrRadius: val })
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
                            selectedItem,
                            settings.fittingDefaults?.offsetDefaultMm ?? 250
                          )}
                          onValueChange={(val) =>
                            onUpdateItem(selectedItem.id, { offsetMm: val, angle: 0 })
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
                          value={selectedItem.angle}
                          onValueChange={(val) =>
                            onUpdateItem(selectedItem.id, { angle: val })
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
                            selectedItem.goreCount ??
                            settings.fittingDefaults?.defaultGoreCount ??
                            5
                          }
                          onChange={(e) =>
                            onUpdateItem(selectedItem.id, {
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
                          value={selectedItem.offsetDirection ?? 'horizontal'}
                          onChange={(e) =>
                            onUpdateItem(selectedItem.id, {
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
                              selectedItem.eccentricAlign &&
                              selectedItem.eccentricAlign !== 'centered'
                                ? 'bottom-flat'
                                : 'centered'
                            }
                            onChange={(e) =>
                              onUpdateItem(selectedItem.id, {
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
                              selectedItem.eccentricAlign ??
                              (selectedSpec.type === 'Eccentric Reducer'
                                ? 'bottom-left-flat'
                                : 'centered')
                            }
                            onChange={(e) => {
                              const nextAlign = e.target.value as ReducerAlignment;
                              onUpdateItem(selectedItem.id, {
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
                      value={selectedItem.flangeType}
                      onChange={(e) =>
                        onUpdateItem(selectedItem.id, {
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
                      value={selectedItem.gauge}
                      onChange={(e) =>
                        onUpdateItem(selectedItem.id, {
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
                {selectedSummary?.foldOptions && (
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
                        const explicitMode = selectedItem.foldLayoutMode ?? 'auto';
                        const isBtnSelected =
                          btn.mode === 'auto'
                            ? explicitMode === 'auto'
                            : explicitMode === btn.mode ||
                              (explicitMode === 'auto' &&
                                selectedSummary.activeFoldMode === btn.mode);
                        return (
                          <button
                            key={btn.mode}
                            type="button"
                            onClick={() =>
                              onUpdateItem(selectedItem.id, { foldLayoutMode: btn.mode })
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
                      {selectedSummary.foldSummaryLabel}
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
                    value={selectedItem.notes ?? ''}
                    placeholder="e.g. Acoustic line, turning vanes..."
                    onChange={(e) =>
                      onUpdateItem(selectedItem.id, { notes: e.target.value })
                    }
                    className="w-full px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </>
            ) : (
              <div className="space-y-3">
                {selectedSummary?.foldOptions && (
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                      Fold Feasibility vs Stock Sheet
                    </div>
                    {selectedSummary.foldOptions.map((opt) => {
                      const isActive = selectedSummary.activeFoldMode === opt.mode;
                      return (
                        <button
                          key={opt.mode}
                          type="button"
                          onClick={() =>
                            onUpdateItem(selectedItem.id, { foldLayoutMode: opt.mode })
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

                {selectedSummary && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                      Developed Cut Blanks ({selectedSummary.parts.length})
                    </div>
                    <div className="space-y-1">
                      {selectedSummary.parts.map((p) => (
                        <div
                          key={p.partId}
                          className="flex flex-col px-2 py-1.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px]"
                        >
                          <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                            {p.partName}
                          </span>
                          <span className="font-mono tabular-nums text-[10px] text-slate-500 dark:text-slate-400">
                            {Math.round(p.bboxWidth)}×{Math.round(p.bboxHeight)} mm · ×
                            {p.quantityPerFitting * selectedItem.quantity}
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

          {/* Inspector Bottom Tabs + Item Readout + Quick Actions */}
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
                  Blanks ({selectedSummary?.parts.length ?? 0})
                </button>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onDuplicateItem(selectedItem.id)}
                  title="Duplicate selected item"
                  aria-label="Duplicate selected item"
                  className="p-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-blue-600"
                >
                  <Copy className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteItem(selectedItem.id)}
                  title="Delete selected item"
                  aria-label="Delete selected item"
                  className="p-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-red-600"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              <span>{selectedSummary ? selectedSummary.grossAreaSqM.toFixed(2) : '0.00'} m²</span>
              <span>{selectedSummary ? selectedSummary.totalWeightKg.toFixed(1) : '0.0'} kg</span>
              <span>{selectedSummary?.totalCorners ?? 0} crn</span>
            </div>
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

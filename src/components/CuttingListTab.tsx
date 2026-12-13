import React, { useMemo, useState } from 'react';
import {
  Plus,
  Trash2,
  Copy,
  Search,
  ArrowRight,
  Sliders,
  CheckCircle2,
  XCircle,
  FileCode2,
  BookOpen,
  PackageCheck,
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
} from '../types/duct';
import {
  CUSTOM_FITTING_TYPES,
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
  onGoToNesting: () => void;
}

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
  onGoToNesting,
}) => {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [fittingFilter, setFittingFilter] = useState<string>('ALL');
  const [addPresetValue, setAddPresetValue] = useState<string>('Straight Duct');
  const [libraryModalOpen, setLibraryModalOpen] = useState<boolean>(false);
  const [itemCatalogOpen, setItemCatalogOpen] = useState<boolean>(false);
  const [inspectorTab, setInspectorTab] = useState<'specs' | 'blanks'>('specs');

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
    } else if (nextType === 'Square-to-Round' || nextType === 'Round Reducer' || nextType === 'Branch / Shoe' || nextType === 'Round Saddle Tap' || nextType === 'Round Tee / Lateral') {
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
    <div className="space-y-4">
      {/* 1. TOP OPERATIONAL BAR: Quick-Add Fittings, Item Library & Nesting Trigger */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* CAMduct Quick-Add Fitting Type Selector */}
          <div className="inline-flex items-center rounded-md overflow-hidden border border-blue-600">
            <select
              aria-label="Select duct or fitting type to add"
              value={addPresetValue}
              onChange={(e) => {
                const val = e.target.value;
                if (val === '__open_dxf_library__') {
                  setLibraryModalOpen(true);
                  return;
                }
                if (val === '__open_item_library__') {
                  setItemCatalogOpen(true);
                  return;
                }
                setAddPresetValue(val);
              }}
              className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 border-r border-slate-200 dark:border-slate-700 focus:outline-none max-w-56"
            >
              <optgroup label="Rectangular & Transitions">
                {RECTANGULAR_FITTING_TYPES.map((ft) => (
                  <option key={ft} value={ft}>
                    {ft}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Round & Spiral Ductwork">
                {ROUND_FITTING_TYPES.map((ft) => (
                  <option key={ft} value={ft}>
                    {ft}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Specialized Item Library">
                {itemLibrary.map((libItem) => (
                  <option key={libItem.id} value={`lib:${libItem.id}`}>
                    {libItem.code} — {libItem.name}
                  </option>
                ))}
                <option value="__open_item_library__">
                  + Manage / Add Library Items...
                </option>
              </optgroup>
              <optgroup label="Custom DXF Library">
                {customLibrary.map((tpl) => (
                  <option key={tpl.id} value={`custom:${tpl.id}`}>
                    DXF: {tpl.name} ({Math.round(tpl.bboxWidth)}×{Math.round(tpl.bboxHeight)})
                  </option>
                ))}
                <option value="__open_dxf_library__">
                  + Upload / Manage DXF Library...
                </option>
              </optgroup>
            </select>
            <button
              type="button"
              onClick={() => {
                if (addPresetValue.startsWith('lib:')) {
                  const libId = addPresetValue.slice(4);
                  const foundLib = itemLibrary.find((l) => l.id === libId);
                  if (foundLib) {
                    onAddLibraryItemToJob(foundLib);
                  } else {
                    setItemCatalogOpen(true);
                  }
                  return;
                }
                if (addPresetValue.startsWith('custom:')) {
                  const tplId = addPresetValue.slice(7);
                  const found = customLibrary.find((t) => t.id === tplId);
                  if (found) {
                    onAddCustomTemplateItem(found, 1);
                  } else {
                    setLibraryModalOpen(true);
                  }
                  return;
                }
                onAddItem(addPresetValue as FittingType);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Item
            </button>
          </div>

          <button
            type="button"
            onClick={() => setItemCatalogOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <BookOpen className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            <span>Item Library ({itemLibrary.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setLibraryModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <FileCode2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            <span>DXF Library ({customLibrary.length})</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onGoToNesting}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          Run Sheet Nesting
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* 2. TOP WORKBENCH: 3D Geometry Preview + Active Parameter & Fold Editor */}
      {selectedItem && selectedSpec && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7">
            <Duct3DPreview item={selectedItem} settings={settings} />
          </div>

          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs p-4 flex flex-col justify-between space-y-4">
            <div className="space-y-3.5">
              {/* Item Title Header */}
              <div className="border-b border-slate-200 dark:border-slate-800 pb-2.5 min-w-0">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <Sliders className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span className="truncate">
                    Item #{selectedItem.itemNo} —{' '}
                    {selectedLibraryEntry
                      ? `${selectedLibraryEntry.code}: ${selectedLibraryEntry.name}`
                      : selectedItem.fittingType === 'Custom DXF' && selectedItem.customData?.name
                        ? selectedItem.customData.name
                        : selectedSpec.shortLabel}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  {selectedLibraryEntry
                    ? formatCategoryLabel(selectedLibraryEntry.category)
                    : selectedSpec.description}
                </p>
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
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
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
                              selectedSpec.isRoundPrimary ? { width1: val, depth1: val } : { width1: val }
                            )
                          }
                          className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>

                      {!selectedSpec.isRoundPrimary && (
                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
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
                            className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </div>
                      )}

                      {selectedSpec.usesSecondDim && (
                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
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
                            className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </div>
                      )}

                      {selectedSpec.usesSecondDim && !selectedSpec.isRoundSecondary && (
                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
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
                            className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </div>
                      )}

                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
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
                          className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>

                      {selectedSpec.usesOffsetDim && (
                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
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
                            className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </div>
                      )}

                      {selectedSpec.usesAngle && (
                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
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
                            className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </div>
                      )}

                      {selectedSpec.usesGoreCount && (
                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                            Elbow Gores
                          </label>
                          <select
                            value={
                              selectedItem.goreCount ??
                              settings.fittingDefaults?.defaultGoreCount ??
                              5
                            }
                            onChange={(e) =>
                              onUpdateItem(selectedItem.id, { goreCount: Number(e.target.value) })
                            }
                            className="w-full px-2.5 py-1.5 font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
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
                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                            Offset Plane
                          </label>
                          <select
                            value={selectedItem.offsetDirection ?? 'horizontal'}
                            onChange={(e) =>
                              onUpdateItem(selectedItem.id, {
                                offsetDirection: e.target.value as 'horizontal' | 'vertical',
                              })
                            }
                            className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          >
                            <option value="horizontal">Horizontal (W-plane)</option>
                            <option value="vertical">Vertical (D-plane)</option>
                          </select>
                        </div>
                      )}

                      {selectedSpec.usesAlignment && (
                        <div className="col-span-2 sm:col-span-2">
                          <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                            Alignment / Flat Side
                          </label>
                          {selectedSpec.type === 'Round Reducer' ? (
                            <select
                              value={
                                selectedItem.eccentricAlign && selectedItem.eccentricAlign !== 'centered'
                                  ? 'bottom-flat'
                                  : 'centered'
                              }
                              onChange={(e) =>
                                onUpdateItem(selectedItem.id, {
                                  eccentricAlign: e.target.value as ReducerAlignment,
                                })
                              }
                              className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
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
                              className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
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

                  {/* Quick Fold-Connected Blank Part Selector */}
                  {selectedSummary?.foldOptions && (
                    <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                          Fold Blank Split (Connected Walls Cut as 1 Piece)
                        </span>
                        <select
                          aria-label="Fold layout mode"
                          value={selectedItem.foldLayoutMode ?? 'auto'}
                          onChange={(e) =>
                            onUpdateItem(selectedItem.id, {
                              foldLayoutMode: e.target.value as FoldLayoutMode,
                            })
                          }
                          className="px-2 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          <option value="auto">Auto (Default: 2-Part)</option>
                          <option value="l-wrapper">2-Part — 2× L-Wrapper (1+1)</option>
                          <option value="u-fold">2-Part — U-Fold + Cover (U+1)</option>
                          <option value="three-piece">3-Part — L-Wrap + 2 Plates</option>
                          <option value="four-piece">4-Part — 4 Flat Sides (0 folds)</option>
                          <option value="full-wrap">1-Part — Full 4-Wall Wrap (3 folds)</option>
                        </select>
                      </div>

                      <div className="grid grid-cols-3 sm:grid-cols-6 gap-1">
                        {(
                          [
                            { mode: 'auto', short: 'Auto (2-Pt)' },
                            { mode: 'l-wrapper', short: '2-Pt 2×L' },
                            { mode: 'u-fold', short: '2-Pt U+1' },
                            { mode: 'three-piece', short: '3-Pt L+2' },
                            { mode: 'four-piece', short: '4-Part' },
                            { mode: 'full-wrap', short: '1-Part Wrap' },
                          ] as { mode: FoldLayoutMode; short: string }[]
                        ).map((btn) => {
                          const explicitMode = selectedItem.foldLayoutMode ?? 'auto';
                          const isBtnSelected =
                            btn.mode === 'auto'
                              ? explicitMode === 'auto'
                              : explicitMode === btn.mode ||
                                (explicitMode === 'auto' && selectedSummary.activeFoldMode === btn.mode);
                          return (
                            <button
                              key={btn.mode}
                              type="button"
                              onClick={() =>
                                onUpdateItem(selectedItem.id, { foldLayoutMode: btn.mode })
                              }
                              className={`px-1.5 py-1.5 text-[11px] font-medium rounded border text-center transition-colors whitespace-nowrap ${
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
                      <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        Active: {selectedSummary.foldSummaryLabel}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="space-y-3">
                  {selectedSummary?.foldOptions && (
                    <div className="space-y-1">
                      <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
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
                            className={`w-full text-left px-2.5 py-1.5 rounded border text-[11px] flex items-center justify-between gap-2 transition-colors ${
                              isActive
                                ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/40 text-slate-900 dark:text-slate-100'
                                : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="font-semibold truncate">{opt.label}</div>
                              <div className="font-mono tabular-nums text-[10px] opacity-85 truncate">
                                {Math.round(opt.blankWidthMm)}×{Math.round(opt.blankHeightMm)} mm · {opt.reason}
                              </div>
                            </div>
                            <span
                              className={`inline-flex items-center gap-1 font-mono shrink-0 ${
                                opt.fitsSheet
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {opt.fitsSheet ? (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              ) : (
                                <XCircle className="w-3.5 h-3.5" />
                              )}
                              {opt.fitsSheet ? 'Fits' : 'Exceeds'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {selectedSummary && (
                    <div className="space-y-1.5">
                      <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        Developed Cut Blanks ({selectedSummary.parts.length} part type
                        {selectedSummary.parts.length > 1 ? 's' : ''})
                      </div>
                      <div className="space-y-1 max-h-52 overflow-y-auto pr-1">
                        {selectedSummary.parts.map((p) => (
                          <div
                            key={p.partId}
                            className="flex items-center justify-between px-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-mono tabular-nums"
                          >
                            <span className="font-sans font-medium text-slate-700 dark:text-slate-200 truncate">
                              {p.partName}
                            </span>
                            <span className="text-slate-500 dark:text-slate-400 shrink-0 ml-2">
                              {Math.round(p.bboxWidth)}×{Math.round(p.bboxHeight)} mm (×
                              {p.quantityPerFitting * selectedItem.quantity})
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

            {/* Bottom Inspector Tabs & Metrics */}
            <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md shrink-0">
                  <button
                    type="button"
                    onClick={() => setInspectorTab('specs')}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors ${
                      inspectorTab === 'specs'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Dims & Fold
                  </button>
                  <button
                    type="button"
                    onClick={() => setInspectorTab('blanks')}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors ${
                      inspectorTab === 'blanks'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Blanks ({selectedSummary?.parts.length ?? 0})
                  </button>
                </div>

                <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  <span>{selectedSummary ? selectedSummary.grossAreaSqM.toFixed(2) : '0.00'} m²</span>
                  <span>{selectedSummary ? selectedSummary.totalWeightKg.toFixed(1) : '0.0'} kg</span>
                  <span>{selectedSummary?.totalCorners ?? 0} crn</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3. BOTTOM SCHEDULE: Filterable Cutting List Table & Takeoff Summary */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden">
        {/* Table Filter Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60">
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            Cutting List Schedule ({filteredItems.length} of {items.length})
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Filter by tag, item #, notes..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-8 pr-3 py-1 text-xs w-52 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <select
              aria-label="Filter by fitting type"
              value={fittingFilter}
              onChange={(e) => setFittingFilter(e.target.value)}
              className="px-2.5 py-1 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
            >
              <option value="ALL">All Fittings ({items.length})</option>
              <optgroup label="Rectangular & Transitions">
                {RECTANGULAR_FITTING_TYPES.map((ft) => (
                  <option key={ft} value={ft}>
                    {ft}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Round & Spiral Ductwork">
                {ROUND_FITTING_TYPES.map((ft) => (
                  <option key={ft} value={ft}>
                    {ft}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Custom DXF Library">
                {CUSTOM_FITTING_TYPES.map((ft) => (
                  <option key={ft} value={ft}>
                    {ft}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Specialized Item Library">
                <option value="LIBRARY_ITEMS">
                  All Library Items ({items.filter((i) => Boolean(i.lib_id)).length})
                </option>
                <option value="BOUGHT_OUT">
                  Requires Bought-Out / Free-Issue
                </option>
              </optgroup>
            </select>
          </div>
        </div>

        {/* High-Density Editable Schedule Grid */}
        {items.length === 0 ? (
          <div className="py-12 px-6 text-center space-y-3">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              No ductwork items in the cutting list yet.
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Add your first straight duct, transition, round spiral fitting, or upload a Custom DXF part.
            </p>
            <button
              type="button"
              onClick={() => onAddItem('Straight Duct')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md"
            >
              <Plus className="w-3.5 h-3.5" />
              Add First Duct Item
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-2.5 whitespace-nowrap">Item #</th>
                  <th className="py-2.5 px-2.5 whitespace-nowrap">Tag / System</th>
                  <th className="py-2.5 px-2.5 whitespace-nowrap">Fitting Type</th>
                  <th className="py-2.5 px-2 text-right whitespace-nowrap">W1 / Ø1</th>
                  <th className="py-2.5 px-2 text-right whitespace-nowrap">D1</th>
                  <th className="py-2.5 px-2 text-right whitespace-nowrap">W2 / Ø2</th>
                  <th className="py-2.5 px-2 text-right whitespace-nowrap">D2</th>
                  <th className="py-2.5 px-2 text-right whitespace-nowrap">Len / R</th>
                  {!simpleMode && (
                    <th className="py-2.5 px-2 text-right whitespace-nowrap">Angle / Offset</th>
                  )}
                  <th className="py-2.5 px-2 whitespace-nowrap">Flange</th>
                  <th className="py-2.5 px-2 whitespace-nowrap">Gauge</th>
                  <th className="py-2.5 px-2 text-right whitespace-nowrap">Qty</th>
                  <th className="py-2.5 px-2 whitespace-nowrap">Blank & Fold</th>
                  {!simpleMode && (
                    <th className="py-2.5 px-2 text-right whitespace-nowrap">Parts</th>
                  )}
                  <th className="py-2.5 px-2 text-right whitespace-nowrap">Wt (kg)</th>
                  <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Actions</th>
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
                      className={`h-10 cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-blue-50/80 dark:bg-blue-950/35'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="px-2.5 py-1 font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-200">
                        <input
                          type="number"
                          min={1}
                          value={row.itemNo}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            onUpdateItem(row.id, { itemNo: Math.max(1, Number(e.target.value) || 1) })
                          }
                          aria-label={`Item number for ${row.tagSystem}`}
                          className="w-10 px-1 py-1 font-mono tabular-nums text-xs rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent focus:outline-none"
                        />
                      </td>

                      <td className="px-2.5 py-1">
                        <input
                          type="text"
                          value={row.tagSystem}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => onUpdateItem(row.id, { tagSystem: e.target.value })}
                          aria-label={`Tag system for item ${row.itemNo}`}
                          className="w-28 px-1.5 py-1 text-xs font-medium rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none"
                        />
                      </td>

                      <td className="px-2.5 py-1.5">
                        <select
                          value={libEntry ? `lib:${libEntry.id}` : entry.type}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val.startsWith('lib:')) {
                              const nextLib = itemLibraryMap.get(val.slice(4));
                              if (nextLib) {
                                const nextSpecs = { ...nextLib.default_specs };
                                const env = syncDuctItemEnvelopeFromSpecs(nextLib, nextSpecs, settings);
                                onUpdateItem(row.id, {
                                  lib_id: nextLib.id,
                                  material: nextLib.default_material,
                                  gauge: inferGaugeFromMaterial(nextLib.default_material, settings),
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
                          className="w-44 px-1.5 py-1 text-xs rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent text-slate-800 dark:text-slate-100 focus:outline-none"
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
                              <option key={lib.id} value={`lib:${lib.id}`} className="bg-white dark:bg-slate-950">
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
                        {libEntry && (
                          <div className="mt-0.5 space-y-0.5 max-w-xs pl-1.5">
                            {specSummary && (
                              <div
                                title={specSummary}
                                className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate"
                              >
                                {row.material ? `${row.material} · ` : ''}
                                {specSummary}
                              </div>
                            )}
                            {readinessLabel && (
                              <div className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 text-[10px] font-medium">
                                <PackageCheck className="w-3 h-3 shrink-0" />
                                <span>{readinessLabel}</span>
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="px-2 py-1 text-right">
                        <NumericInput
                          min={25}
                          max={5000}
                          step={1}
                          value={row.width1}
                          onClick={(e) => e.stopPropagation()}
                          onValueChange={(val) =>
                            onUpdateItem(
                              row.id,
                              entry.isRoundPrimary ? { width1: val, depth1: val } : { width1: val }
                            )
                          }
                          aria-label={`${entry.w1Label} for item ${row.itemNo}`}
                          className="w-16 px-1.5 py-1 text-right font-mono tabular-nums text-xs rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent focus:outline-none"
                        />
                      </td>

                      <td className="px-2 py-1 text-right">
                        {entry.isRoundPrimary ? (
                          <span className="inline-block w-14 text-right font-mono text-[11px] text-slate-400 dark:text-slate-500">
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
                            className="w-16 px-1.5 py-1 text-right font-mono tabular-nums text-xs rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent focus:outline-none"
                          />
                        )}
                      </td>

                      <td className="px-2 py-1 text-right">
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
                              entry.isRoundSecondary ? { width2: val, depth2: val } : { width2: val }
                            )
                          }
                          aria-label={`${entry.w2Label} for item ${row.itemNo}`}
                          className={`w-16 px-1.5 py-1 text-right font-mono tabular-nums text-xs rounded border border-transparent focus:outline-none ${
                            entry.usesSecondDim
                              ? 'hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent'
                              : 'text-slate-400 dark:text-slate-600 bg-transparent cursor-not-allowed'
                          }`}
                        />
                      </td>

                      <td className="px-2 py-1 text-right">
                        {entry.isRoundSecondary || !entry.usesSecondDim ? (
                          <span className="inline-block w-14 text-right font-mono text-[11px] text-slate-400 dark:text-slate-600">
                            {entry.usesSecondDim && entry.isRoundSecondary ? `Ø${row.width2}` : '—'}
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
                            className="w-16 px-1.5 py-1 text-right font-mono tabular-nums text-xs rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent focus:outline-none"
                          />
                        )}
                      </td>

                      <td className="px-2 py-1 text-right">
                        <NumericInput
                          min={10}
                          max={5000}
                          step={1}
                          value={row.lengthOrRadius}
                          onClick={(e) => e.stopPropagation()}
                          onValueChange={(val) => onUpdateItem(row.id, { lengthOrRadius: val })}
                          aria-label={`${entry.lenLabel} for item ${row.itemNo}`}
                          className="w-16 px-1.5 py-1 text-right font-mono tabular-nums text-xs rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent focus:outline-none"
                        />
                      </td>

                      {!simpleMode && (
                        <td className="px-2 py-1 text-right">
                          {entry.usesOffsetDim ? (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center justify-end gap-0.5"
                            >
                              <NumericInput
                                min={0}
                                max={5000}
                                step={1}
                                value={resolveOffsetDimensionMm(
                                  row,
                                  settings.fittingDefaults?.offsetDefaultMm ?? 250
                                )}
                                onValueChange={(val) =>
                                  onUpdateItem(row.id, { offsetMm: val, angle: 0 })
                                }
                                aria-label={`Offset dimension in mm for item ${row.itemNo}`}
                                className="w-14 px-1 py-1 text-right font-mono tabular-nums text-xs rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent focus:outline-none"
                              />
                              <span className="text-[10px] font-mono text-slate-400">mm</span>
                            </div>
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
                              className={`w-13 px-1.5 py-1 text-right font-mono tabular-nums text-xs rounded border border-transparent focus:outline-none ${
                                entry.usesAngle
                                  ? 'hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent'
                                  : 'text-slate-400 dark:text-slate-600 bg-transparent cursor-not-allowed'
                              }`}
                            />
                          )}
                        </td>
                      )}

                      <td className="px-2 py-1">
                        <select
                          value={row.flangeType}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            onUpdateItem(row.id, { flangeType: e.target.value as FlangeType })
                          }
                          aria-label={`Flange type for item ${row.itemNo}`}
                          className="w-26 px-1.5 py-1 text-xs rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent text-slate-800 dark:text-slate-100 focus:outline-none"
                        >
                          {settings.flangeProfiles.map((fp) => (
                            <option key={fp.id} value={fp.name} className="bg-white dark:bg-slate-950">
                              {fp.name} (+{fp.allowanceMm})
                            </option>
                          ))}
                          {!settings.flangeProfiles.some((fp) => fp.name === row.flangeType) && (
                            <option value={row.flangeType} className="bg-white dark:bg-slate-950">{row.flangeType}</option>
                          )}
                        </select>
                      </td>

                      <td className="px-2 py-1">
                        <select
                          value={row.gauge}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            onUpdateItem(row.id, { gauge: e.target.value as GaugeType })
                          }
                          aria-label={`Gauge for item ${row.itemNo}`}
                          className="w-20 px-1.5 py-1 font-mono text-xs rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent text-slate-800 dark:text-slate-100 focus:outline-none"
                        >
                          {settings.gaugeProfiles.map((gp) => (
                            <option key={gp.id} value={gp.id} className="bg-white dark:bg-slate-950">
                              {gp.id}
                            </option>
                          ))}
                          {!settings.gaugeProfiles.some((gp) => gp.id === row.gauge) && (
                            <option value={row.gauge} className="bg-white dark:bg-slate-950">{row.gauge}</option>
                          )}
                        </select>
                      </td>

                      <td className="px-2 py-1 text-right">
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
                          className="w-13 px-1.5 py-1 text-right font-mono tabular-nums font-semibold text-xs rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent focus:outline-none"
                        />
                      </td>

                      <td className="px-2 py-1 font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {summary?.foldSummaryLabel ?? '—'}
                      </td>

                      {!simpleMode && (
                        <td className="px-2 py-1 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {summary?.totalPartsCount ?? 0}
                        </td>
                      )}

                      <td className="px-2 py-1 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">
                        {summary ? summary.totalWeightKg.toFixed(1) : '0.0'}
                      </td>

                      <td className="px-2.5 py-1 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDuplicateItem(row.id);
                            }}
                            title="Duplicate item"
                            aria-label={`Duplicate item ${row.itemNo}`}
                            className="p-1.5 rounded text-slate-400 hover:text-blue-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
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
                            className="p-1.5 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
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

        {/* Finalized Cutting List & Required Corner Hardware Summary Strip */}
        {items.length > 0 && (
          <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 px-4 py-3 flex flex-wrap items-center justify-between gap-4 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                Finalized Schedule Takeoff
              </span>
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                {scheduleTotals.area.toFixed(2)} m² fabricated area
              </span>
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                {scheduleTotals.weight.toFixed(1)} kg sheet metal
              </span>
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                {scheduleTotals.parts} cut blanks
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
              <span className="font-semibold text-blue-700 dark:text-blue-400">
                Required Flange Corners: {cornerSummary.totalCorners} pcs
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                ({cornerSummary.totalFlangedEnds} cornered ends ·{' '}
                {cornerSummary.byFlangeType
                  .filter((f) => f.totalCorners > 0)
                  .map((f) => `${f.flangeType}: ${f.totalCorners}`)
                  .join(', ') || 'No cornered flanges'}
                )
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Live 2D Flat Pattern SVG Preview for Selected Item */}
      {!simpleMode && <FlatPatternPreview item={selectedItem} settings={settings} />}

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

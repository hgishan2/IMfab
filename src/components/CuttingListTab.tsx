import React, { useMemo, useState } from 'react';
import { Plus, Trash2, Copy, Search, ArrowRight } from 'lucide-react';
import {
  DuctItem,
  FabricationSettings,
  FittingType,
  FlangeType,
  GaugeType,
} from '../types/duct';
import { FITTING_TYPES } from '../lib/constants';
import { computeCornerRequirements, summarizeDuctItem } from '../lib/unfolding';
import { FlatPatternPreview } from './FlatPatternPreview';

interface CuttingListTabProps {
  items: DuctItem[];
  settings: FabricationSettings;
  selectedItemId: string | null;
  simpleMode?: boolean;
  onSelectItem: (id: string | null) => void;
  onAddItem: () => void;
  onDuplicateItem: (id: string) => void;
  onUpdateItem: (id: string, patch: Partial<DuctItem>) => void;
  onDeleteItem: (id: string) => void;
  onGoToNesting: () => void;
}

export const CuttingListTab: React.FC<CuttingListTabProps> = ({
  items,
  settings,
  selectedItemId,
  simpleMode = false,
  onSelectItem,
  onAddItem,
  onDuplicateItem,
  onUpdateItem,
  onDeleteItem,
  onGoToNesting,
}) => {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [fittingFilter, setFittingFilter] = useState<string>('ALL');

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((it) => {
      if (fittingFilter !== 'ALL' && it.fittingType !== fittingFilter) return false;
      if (!q) return true;
      return (
        it.tagSystem.toLowerCase().includes(q) ||
        it.fittingType.toLowerCase().includes(q) ||
        String(it.itemNo).includes(q) ||
        (it.notes ?? '').toLowerCase().includes(q)
      );
    });
  }, [items, searchQuery, fittingFilter]);

  const selectedItem = useMemo(
    () => items.find((i) => i.id === selectedItemId) ?? items[0] ?? null,
    [items, selectedItemId]
  );

  const itemSummaries = useMemo(() => {
    const map = new Map<string, ReturnType<typeof summarizeDuctItem>>();
    for (const it of items) {
      map.set(it.id, summarizeDuctItem(it, settings));
    }
    return map;
  }, [items, settings]);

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

  return (
    <div className="space-y-5">
      {/* Editable Cutting List Table Container */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        {/* Table Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Filter by tag, item #, notes..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-8 pr-3 py-1.5 text-xs w-56 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <select
              aria-label="Filter by fitting type"
              value={fittingFilter}
              onChange={(e) => setFittingFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
            >
              <option value="ALL">All Fittings ({items.length})</option>
              {FITTING_TYPES.map((ft) => (
                <option key={ft} value={ft}>
                  {ft}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onAddItem}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Duct Item
            </button>

            <button
              type="button"
              onClick={onGoToNesting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              Run Sheet Nesting
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* High-Density Editable Schedule Grid */}
        {items.length === 0 ? (
          <div className="py-12 px-6 text-center space-y-3">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              No ductwork items in the cutting list yet.
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Add your first straight duct or fitting to generate 2D flat patterns and sheet nesting.
            </p>
            <button
              type="button"
              onClick={onAddItem}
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
                  <th className="py-2.5 px-2 text-right whitespace-nowrap">W1 (mm)</th>
                  <th className="py-2.5 px-2 text-right whitespace-nowrap">D1 (mm)</th>
                  <th className="py-2.5 px-2 text-right whitespace-nowrap">W2 (mm)</th>
                  <th className="py-2.5 px-2 text-right whitespace-nowrap">D2 (mm)</th>
                  <th className="py-2.5 px-2 text-right whitespace-nowrap">Len / R (mm)</th>
                  {!simpleMode && (
                    <th className="py-2.5 px-2 text-right whitespace-nowrap">Angle (°)</th>
                  )}
                  <th className="py-2.5 px-2 whitespace-nowrap">Flange Type</th>
                  <th className="py-2.5 px-2 whitespace-nowrap">Gauge</th>
                  <th className="py-2.5 px-2 text-right whitespace-nowrap">Qty</th>
                  {!simpleMode && (
                    <th className="py-2.5 px-2 text-right whitespace-nowrap">Parts</th>
                  )}
                  <th className="py-2.5 px-2 text-right whitespace-nowrap">Corners</th>
                  <th className="py-2.5 px-2 text-right whitespace-nowrap">Wt (kg)</th>
                  <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {filteredItems.map((row) => {
                  const isSelected = selectedItem?.id === row.id;
                  const summary = itemSummaries.get(row.id);
                  const usesSecondDim =
                    row.fittingType === 'Concentric Reducer' ||
                    row.fittingType === 'Eccentric Reducer' ||
                    row.fittingType === 'Square Elbow' ||
                    row.fittingType === 'Radius Elbow 90°' ||
                    row.fittingType === 'Offset';
                  const usesAngle =
                    row.fittingType === 'Radius Elbow 90°' ||
                    row.fittingType === 'Square Elbow' ||
                    row.fittingType === 'Offset';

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
                          className="w-11 px-1 py-1 font-mono tabular-nums text-xs rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent focus:outline-none"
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

                      <td className="px-2.5 py-1">
                        <select
                          value={row.fittingType}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            onUpdateItem(row.id, { fittingType: e.target.value as FittingType })
                          }
                          aria-label={`Fitting type for item ${row.itemNo}`}
                          className="w-40 px-1.5 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-600"
                        >
                          {FITTING_TYPES.map((ft) => (
                            <option key={ft} value={ft}>
                              {ft}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="px-2 py-1 text-right">
                        <input
                          type="number"
                          min={50}
                          step={25}
                          value={row.width1}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            onUpdateItem(row.id, { width1: Math.max(50, Number(e.target.value) || 50) })
                          }
                          aria-label={`Width 1 for item ${row.itemNo}`}
                          className="w-16 px-1.5 py-1 text-right font-mono tabular-nums text-xs rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent focus:outline-none"
                        />
                      </td>

                      <td className="px-2 py-1 text-right">
                        <input
                          type="number"
                          min={50}
                          step={25}
                          value={row.depth1}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            onUpdateItem(row.id, { depth1: Math.max(50, Number(e.target.value) || 50) })
                          }
                          aria-label={`Depth 1 for item ${row.itemNo}`}
                          className="w-16 px-1.5 py-1 text-right font-mono tabular-nums text-xs rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent focus:outline-none"
                        />
                      </td>

                      <td className="px-2 py-1 text-right">
                        <input
                          type="number"
                          min={50}
                          step={25}
                          disabled={!usesSecondDim}
                          value={row.width2}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            onUpdateItem(row.id, { width2: Math.max(50, Number(e.target.value) || 50) })
                          }
                          aria-label={`Width 2 for item ${row.itemNo}`}
                          className={`w-16 px-1.5 py-1 text-right font-mono tabular-nums text-xs rounded border border-transparent focus:outline-none ${
                            usesSecondDim
                              ? 'hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent'
                              : 'text-slate-400 dark:text-slate-600 bg-transparent cursor-not-allowed'
                          }`}
                        />
                      </td>

                      <td className="px-2 py-1 text-right">
                        <input
                          type="number"
                          min={50}
                          step={25}
                          disabled={!usesSecondDim}
                          value={row.depth2}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            onUpdateItem(row.id, { depth2: Math.max(50, Number(e.target.value) || 50) })
                          }
                          aria-label={`Depth 2 for item ${row.itemNo}`}
                          className={`w-16 px-1.5 py-1 text-right font-mono tabular-nums text-xs rounded border border-transparent focus:outline-none ${
                            usesSecondDim
                              ? 'hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent'
                              : 'text-slate-400 dark:text-slate-600 bg-transparent cursor-not-allowed'
                          }`}
                        />
                      </td>

                      <td className="px-2 py-1 text-right">
                        <input
                          type="number"
                          min={25}
                          step={25}
                          value={row.lengthOrRadius}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            onUpdateItem(row.id, {
                              lengthOrRadius: Math.max(25, Number(e.target.value) || 100),
                            })
                          }
                          aria-label={`Length or radius for item ${row.itemNo}`}
                          className="w-18 px-1.5 py-1 text-right font-mono tabular-nums text-xs rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent focus:outline-none"
                        />
                      </td>

                      {!simpleMode && (
                        <td className="px-2 py-1 text-right">
                          <input
                            type="number"
                            min={0}
                            max={135}
                            disabled={!usesAngle}
                            value={row.angle}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              onUpdateItem(row.id, { angle: Number(e.target.value) || 0 })
                            }
                            aria-label={`Angle for item ${row.itemNo}`}
                            className={`w-14 px-1.5 py-1 text-right font-mono tabular-nums text-xs rounded border border-transparent focus:outline-none ${
                              usesAngle
                                ? 'hover:border-slate-300 dark:hover:border-slate-700 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 bg-transparent'
                                : 'text-slate-400 dark:text-slate-600 bg-transparent cursor-not-allowed'
                            }`}
                          />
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
                          className="w-28 px-1.5 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100"
                        >
                          {settings.flangeProfiles.map((fp) => (
                            <option key={fp.id} value={fp.name}>
                              {fp.name} (+{fp.allowanceMm})
                            </option>
                          ))}
                          {!settings.flangeProfiles.some((fp) => fp.name === row.flangeType) && (
                            <option value={row.flangeType}>{row.flangeType}</option>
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
                          className="w-22 px-1.5 py-1 font-mono text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100"
                        >
                          {settings.gaugeProfiles.map((gp) => (
                            <option key={gp.id} value={gp.id}>
                              {gp.id}
                            </option>
                          ))}
                          {!settings.gaugeProfiles.some((gp) => gp.id === row.gauge) && (
                            <option value={row.gauge}>{row.gauge}</option>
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
                          className="w-14 px-1.5 py-1 text-right font-mono tabular-nums font-semibold text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </td>

                      {!simpleMode && (
                        <td className="px-2 py-1 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {summary?.totalPartsCount ?? 0}
                        </td>
                      )}

                      <td className="px-2 py-1 text-right font-mono tabular-nums text-blue-700 dark:text-blue-400 font-medium">
                        {summary?.totalCorners ?? 0}
                      </td>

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

      {/* Live 2D Flat Pattern SVG Preview for Selected Item (shown in Advanced Mode, or compact view in Simple Mode) */}
      {!simpleMode && <FlatPatternPreview item={selectedItem} settings={settings} />}
    </div>
  );
};

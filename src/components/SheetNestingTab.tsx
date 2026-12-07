import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Layers,
  Maximize2,
  ZoomIn,
  ZoomOut,
  LayoutGrid,
  Square,
  TrendingDown,
} from 'lucide-react';
import {
  DuctItem,
  FabricationSettings,
  GaugeType,
  NestedPartInstance,
  NestedSheet,
  RotationMode,
} from '../types/duct';
import {
  getGaugeSpec,
  KERF_PRESETS,
} from '../lib/constants';
import { runSheetNesting } from '../lib/nesting';
import { computeCornerRequirements } from '../lib/unfolding';

interface SheetNestingTabProps {
  items: DuctItem[];
  settings: FabricationSettings;
  simpleMode?: boolean;
  onUpdateSettings: (next: FabricationSettings) => void;
  onSelectCuttingItem: (itemId: string) => void;
  onGoToExport: () => void;
  onGoToQuote?: () => void;
}

const SYSTEM_PALETTE = [
  'rgba(59, 130, 246, 0.24)',
  'rgba(14, 165, 233, 0.24)',
  'rgba(16, 185, 129, 0.22)',
  'rgba(245, 158, 11, 0.22)',
  'rgba(139, 92, 246, 0.23)',
];

export const SheetNestingTab: React.FC<SheetNestingTabProps> = ({
  items,
  settings,
  simpleMode = false,
  onUpdateSettings,
  onSelectCuttingItem,
  onGoToExport,
  onGoToQuote,
}) => {
  const nesting = useMemo(() => runSheetNesting(items, settings), [items, settings]);
  const cornerSummary = useMemo(
    () => computeCornerRequirements(items, settings),
    [items, settings]
  );
  const [gaugeFilter, setGaugeFilter] = useState<'ALL' | GaugeType | 'MIXED'>('ALL');
  const [selectedSheetId, setSelectedSheetId] = useState<string | null>(null);
  const [hoveredPart, setHoveredPart] = useState<NestedPartInstance | null>(null);
  const [viewMode, setViewMode] = useState<'single' | 'grid'>('single');

  // Interactive Zoom & Pan for single sheet viewer
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState<boolean>(false);
  const [dragOrigin, setDragOrigin] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const visibleSheets = useMemo(() => {
    if (gaugeFilter === 'ALL') return nesting.sheets;
    return nesting.sheets.filter((s) => s.gauge === gaugeFilter);
  }, [nesting.sheets, gaugeFilter]);

  const activeSheet = useMemo(() => {
    return (
      visibleSheets.find((s) => s.sheetId === selectedSheetId) ??
      visibleSheets[0] ??
      null
    );
  }, [visibleSheets, selectedSheetId]);

  const matchedPreset = settings.sheetPresets.find(
    (p) => p.widthMm === settings.sheetWidthMm && p.lengthMm === settings.sheetLengthMm
  );

  const handlePresetChange = (val: string) => {
    if (val === 'custom') return;
    const [w, l] = val.split('x').map(Number);
    if (w && l) {
      onUpdateSettings({ ...settings, sheetWidthMm: w, sheetLengthMm: l });
      setZoom(1);
      setPan({ x: 0, y: 0 });
    }
  };

  const polyPoints = (pts: { x: number; y: number }[]) =>
    pts.map((p) => `${p.x},${p.y}`).join(' ');

  const renderSheetSvg = (sheet: NestedSheet, interactive: boolean) => {
    const pad = 55;
    const baseW = sheet.sheetLengthMm + pad * 2;
    const baseH = sheet.sheetWidthMm + pad * 2;
    const curZoom = interactive ? zoom : 1;
    const curPan = interactive ? pan : { x: 0, y: 0 };
    const viewW = baseW / curZoom;
    const viewH = baseH / curZoom;
    const viewX = -pad + (baseW - viewW) / 2 - curPan.x;
    const viewY = -pad + (baseH - viewH) / 2 - curPan.y;

    const gaugeLabel =
      sheet.gauge === 'MIXED' ? 'Mixed Gauges' : getGaugeSpec(sheet.gauge, settings).label;

    return (
      <svg
        viewBox={`${viewX} ${viewY} ${viewW} ${viewH}`}
        onMouseDown={
          interactive
            ? (e) => {
                setDragging(true);
                setDragOrigin({ x: e.clientX, y: e.clientY });
              }
            : undefined
        }
        onMouseMove={
          interactive
            ? (e) => {
                if (!dragging) return;
                const dx = ((e.clientX - dragOrigin.x) / 700) * viewW;
                const dy = ((e.clientY - dragOrigin.y) / 420) * viewH;
                setPan((p) => ({ x: p.x + dx, y: p.y + dy }));
                setDragOrigin({ x: e.clientX, y: e.clientY });
              }
            : undefined
        }
        onMouseUp={interactive ? () => setDragging(false) : undefined}
        onMouseLeave={interactive ? () => setDragging(false) : undefined}
        className={`w-full block select-none ${
          interactive ? 'h-[450px] cursor-grab active:cursor-grabbing' : 'h-56'
        }`}
      >
        <defs>
          <pattern id={`nest-grid-${sheet.sheetId}`} width="100" height="100" patternUnits="userSpaceOnUse">
            <path
              d="M 100 0 L 0 0 0 100"
              fill="none"
              stroke="rgba(148,163,184,0.12)"
              strokeWidth="1.5"
            />
          </pattern>
        </defs>

        <rect x={viewX} y={viewY} width={viewW} height={viewH} fill="#09101d" />

        {/* Sheet Outer Boundary */}
        <rect
          x={0}
          y={0}
          width={sheet.sheetLengthMm}
          height={sheet.sheetWidthMm}
          fill="#0f172a"
          stroke="#64748b"
          strokeWidth={3.5}
        />
        <rect
          x={0}
          y={0}
          width={sheet.sheetLengthMm}
          height={sheet.sheetWidthMm}
          fill={`url(#nest-grid-${sheet.sheetId})`}
        />

        {/* Edge Trim Margin Zone */}
        {settings.sheetMarginMm > 0 && (
          <rect
            x={settings.sheetMarginMm}
            y={settings.sheetMarginMm}
            width={Math.max(0, sheet.sheetLengthMm - settings.sheetMarginMm * 2)}
            height={Math.max(0, sheet.sheetWidthMm - settings.sheetMarginMm * 2)}
            fill="none"
            stroke="rgba(248, 113, 113, 0.45)"
            strokeWidth={1.8}
            strokeDasharray="12 8"
          />
        )}

        {/* Top Sheet Title & Dimension Annotation */}
        <text
          x={0}
          y={-18}
          fill="#cbd5e1"
          fontSize={24}
          fontFamily="JetBrains Mono"
          fontWeight="600"
        >
          {sheet.sheetId} · {sheet.sheetLengthMm} × {sheet.sheetWidthMm} mm · {gaugeLabel}
        </text>
        <text
          x={sheet.sheetLengthMm}
          y={-18}
          textAnchor="end"
          fill="#38bdf8"
          fontSize={24}
          fontFamily="JetBrains Mono"
          fontWeight="600"
        >
          UTIL {sheet.utilizationPct}%
        </text>

        {/* Nested Parts */}
        {sheet.parts.map((inst) => {
          const isHovered = hoveredPart?.instanceId === inst.instanceId;
          const fill = SYSTEM_PALETTE[inst.part.sourceItemNo % SYSTEM_PALETTE.length];
          const cx = inst.x + inst.placedWidth / 2;
          const cy = inst.y + inst.placedHeight / 2;
          const labelFit = Math.min(inst.placedWidth, inst.placedHeight);
          const fontSize = Math.min(24, Math.max(13, labelFit * 0.11));

          return (
            <g
              key={inst.instanceId}
              onMouseEnter={() => setHoveredPart(inst)}
              onMouseLeave={() => setHoveredPart(null)}
              onClick={
                interactive ? () => onSelectCuttingItem(inst.part.sourceItemId) : undefined
              }
              className="cursor-pointer"
            >
              {/* Cut Outer Contour */}
              <polygon
                points={polyPoints(inst.transformedContour)}
                fill={isHovered ? 'rgba(56, 189, 248, 0.38)' : fill}
                stroke={isHovered ? '#ffffff' : '#38bdf8'}
                strokeWidth={isHovered ? 3.2 : 2}
              />

              {/* Internal Bend / Flange / Seam Etch Lines in Distinct Colors */}
              {inst.transformedBendLines.map((bl) => {
                const color =
                  bl.kind === 'bend'
                    ? '#f59e0b'
                    : bl.kind === 'flange'
                      ? '#10b981'
                      : bl.kind === 'center'
                        ? '#c084fc'
                        : '#94a3b8';
                return (
                  <line
                    key={bl.id}
                    x1={bl.p1.x}
                    y1={bl.p1.y}
                    x2={bl.p2.x}
                    y2={bl.p2.y}
                    stroke={color}
                    strokeWidth={1.8}
                    strokeDasharray={bl.kind === 'bend' ? '10 6' : '6 5'}
                  />
                );
              })}

              {/* Part Label & Rotation */}
              {labelFit > 65 && (
                <text
                  x={cx}
                  y={cy - (labelFit > 140 ? fontSize * 0.5 : 0)}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill="#f8fafc"
                  fontSize={fontSize}
                  fontFamily="JetBrains Mono"
                  fontWeight="600"
                >
                  #{inst.part.sourceItemNo} {inst.part.tagSystem.split(' ')[0]}
                  {inst.rotationDeg !== 0 ? ` (${inst.rotationDeg}°)` : ''}
                </text>
              )}
              {labelFit > 140 && (
                <text
                  x={cx}
                  y={cy + fontSize * 0.8}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill="#94a3b8"
                  fontSize={fontSize * 0.78}
                  fontFamily="JetBrains Mono"
                >
                  {Math.round(inst.placedWidth)}×{Math.round(inst.placedHeight)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    );
  };

  return (
    <div className="space-y-5">
      {/* Nesting Configuration Panel */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {simpleMode ? 'Sheet Stock & Optimized Nesting Summary' : '2D Sheet Nesting Parameters'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {simpleMode
                ? 'Multi-strategy nesting maximizes sheet efficiency automatically. Select stock sheet size and proceed to quotation.'
                : 'Configure sheet stock, cutting kerf, edge margin, rotation constraints, and gauge grouping.'}
            </p>
          </div>
          <button
            type="button"
            onClick={simpleMode && onGoToQuote ? onGoToQuote : onGoToExport}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            {simpleMode ? 'Build Quotation' : 'Export DXF & G-Code'}
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {simpleMode ? (
          <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Stock Sheet:
              </span>
              <select
                aria-label="Standard sheet size preset"
                value={
                  matchedPreset
                    ? `${matchedPreset.widthMm}x${matchedPreset.lengthMm}`
                    : 'custom'
                }
                onChange={(e) => handlePresetChange(e.target.value)}
                className="min-w-52 px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {settings.sheetPresets.map((p) => (
                  <option key={p.id} value={`${p.widthMm}x${p.lengthMm}`}>
                    {p.label}
                  </option>
                ))}
                <option value="custom">
                  Custom ({settings.sheetWidthMm} × {settings.sheetLengthMm} mm)
                </option>
              </select>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.groupByGauge}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, groupByGauge: e.target.checked })
                }
                className="accent-blue-600 w-3.5 h-3.5 rounded"
              />
              <span>Separate sheets by Gauge</span>
            </label>
          </div>
        ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-4 pt-1">
          {/* 1. Standard Sheet Sizes + Custom W x H */}
          <div className="space-y-1.5 xl:col-span-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Sheet Stock Size (W × L mm)
            </label>
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
              <select
                aria-label="Standard sheet size preset"
                value={
                  matchedPreset
                    ? `${matchedPreset.widthMm}x${matchedPreset.lengthMm}`
                    : 'custom'
                }
                onChange={(e) => handlePresetChange(e.target.value)}
                className="flex-1 min-w-44 px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {settings.sheetPresets.map((p) => (
                  <option key={p.id} value={`${p.widthMm}x${p.lengthMm}`}>
                    {p.label}
                  </option>
                ))}
                <option value="custom">Custom Dimensions (W × L)</option>
              </select>

              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min={500}
                  max={3000}
                  step={10}
                  aria-label="Custom sheet width mm"
                  value={settings.sheetWidthMm}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      sheetWidthMm: Math.max(500, Number(e.target.value) || 1220),
                    })
                  }
                  className="w-20 px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <span className="text-xs text-slate-400">×</span>
                <input
                  type="number"
                  min={800}
                  max={6000}
                  step={10}
                  aria-label="Custom sheet length mm"
                  value={settings.sheetLengthMm}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      sheetLengthMm: Math.max(800, Number(e.target.value) || 2440),
                    })
                  }
                  className="w-20 px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          </div>

          {/* 2. Kerf / Cutting Gap */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Kerf / Cutting Gap (mm)
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={0}
                max={25}
                step={0.5}
                aria-label="Kerf cutting gap in mm"
                value={settings.partKerfMm}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    partKerfMm: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="w-20 px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
              <div className="flex items-center gap-1">
                {KERF_PRESETS.map((kp) => (
                  <button
                    key={kp.kerfMm}
                    type="button"
                    title={kp.label}
                    onClick={() =>
                      onUpdateSettings({ ...settings, partKerfMm: kp.kerfMm })
                    }
                    className={`px-2 py-1.5 text-[11px] font-mono tabular-nums rounded border transition-colors ${
                      settings.partKerfMm === kp.kerfMm
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                    }`}
                  >
                    {kp.kerfMm}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 3. Sheet Edge Margin */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Sheet Edge Margin (mm)
            </label>
            <input
              type="number"
              min={0}
              max={100}
              step={1}
              aria-label="Sheet edge margin in mm"
              value={settings.sheetMarginMm}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  sheetMarginMm: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>

          {/* 4. Allowed Rotation & Group by Gauge */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Allowed Rotation & Grouping
            </label>
            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-2 gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md">
                {(
                  [
                    { id: '0_180', label: '0° / 180°' },
                    { id: '0_90_180_270', label: '0/90/180/270°' },
                  ] as { id: RotationMode; label: string }[]
                ).map((rm) => (
                  <button
                    key={rm.id}
                    type="button"
                    onClick={() =>
                      onUpdateSettings({ ...settings, rotationMode: rm.id })
                    }
                    className={`px-2 py-1 text-[11px] font-mono rounded transition-colors whitespace-nowrap ${
                      settings.rotationMode === rm.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-semibold shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {rm.label}
                  </button>
                ))}
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.groupByGauge}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, groupByGauge: e.target.checked })
                  }
                  className="accent-blue-600 w-3.5 h-3.5 rounded"
                />
                <span>Group sheets by Gauge</span>
              </label>
            </div>
          </div>
        </div>
        )}
      </div>

      {/* KPI Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Sheets Required</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {nesting.totalSheets}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
            {settings.groupByGauge ? 'Separated by gauge' : 'Mixed-gauge packing'}
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Overall Utilization</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400 mt-1">
            {nesting.overallUtilizationPct.toFixed(1)}%
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
            Scrap {nesting.scrapPct.toFixed(1)}% · {nesting.totalPartsPlaced} parts
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Used / Gross Sheet Area</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {nesting.totalUsedAreaSqM.toFixed(2)} m²
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
            of {nesting.totalSheetAreaSqM.toFixed(2)} m² gross stock
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Net Weight & Required Corners</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {nesting.totalPartsWeightKg.toFixed(1)} kg
          </div>
          <div className="text-xs text-blue-700 dark:text-blue-400 mt-0.5 font-mono tabular-nums font-medium">
            {cornerSummary.totalCorners} corners · Gross {nesting.totalGrossSheetWeightKg.toFixed(1)} kg
          </div>
        </div>
      </div>

      {/* Real-Time Best-Fit Decreasing Scrap Reduction Indicator */}
      {nesting.totalSheets > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-8 h-8 rounded-md bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center shrink-0">
              <TrendingDown className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  Real-Time Scrap Reduction
                </span>
                <span aria-hidden="true" className="text-slate-400">·</span>
                <span className="font-mono text-[11px] text-blue-700 dark:text-blue-400 font-medium">
                  {nesting.winningAlgorithm}
                </span>
              </div>
              <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400 mt-0.5">
                Baseline shelf: {nesting.baselineSheets} sheets ({nesting.baselineScrapPct.toFixed(1)}% scrap) → Optimized: {nesting.totalSheets} sheets ({nesting.scrapPct.toFixed(1)}% scrap)
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5 lg:gap-6">
            <div className="min-w-44 flex-1 sm:flex-none">
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mb-1">
                <span>Yield vs Baseline</span>
                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                  {nesting.scrapReductionPctPts > 0
                    ? `-${nesting.scrapReductionPctPts.toFixed(1)}% scrap`
                    : 'Minimum sheets reached'}
                </span>
              </div>
              <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
                <div
                  className="h-full bg-blue-600 dark:bg-blue-500 transition-all duration-300"
                  style={{
                    width: `${Math.min(100, nesting.baselineUtilizationPct)}%`,
                  }}
                  title={`Baseline Shelf Utilization: ${nesting.baselineUtilizationPct.toFixed(1)}%`}
                />
                {nesting.scrapReductionPctPts > 0 && (
                  <div
                    className="h-full bg-emerald-500 dark:bg-emerald-400 transition-all duration-300"
                    style={{
                      width: `${Math.min(
                        100 - nesting.baselineUtilizationPct,
                        nesting.scrapReductionPctPts
                      )}%`,
                    }}
                    title={`BFD Yield Gain / Scrap Reduction: +${nesting.scrapReductionPctPts.toFixed(1)}%`}
                  />
                )}
              </div>
            </div>

            <div className="flex items-center gap-4 text-xs font-mono tabular-nums border-l border-slate-200 dark:border-slate-800 pl-4">
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Sheets Saved</div>
                <div className="font-bold text-emerald-700 dark:text-emerald-400">
                  {nesting.sheetsSaved} {nesting.sheetsSaved === 1 ? 'sheet' : 'sheets'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Scrap Eliminated</div>
                <div className="font-bold text-slate-900 dark:text-slate-100">
                  {nesting.scrapAreaSavedSqM.toFixed(2)} m² · {nesting.materialWeightSavedKg.toFixed(1)} kg
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Interactive Nesting Sheet Viewer */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-md">
            {(
              [
                'ALL',
                ...Array.from(
                  new Set([
                    ...settings.gaugeProfiles.map((gp) => gp.id),
                    ...nesting.sheets.map((s) => s.gauge).filter((g) => g !== 'MIXED'),
                  ])
                ),
              ] as string[]
            ).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => {
                  setGaugeFilter(g);
                  setSelectedSheetId(null);
                }}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                  gaugeFilter === g
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {g === 'ALL' ? 'All Gauges' : g}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            {/* Single vs All Sheets Grid Toggle */}
            <div className="flex items-center p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-md">
              <button
                type="button"
                onClick={() => setViewMode('single')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                  viewMode === 'single'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Square className="w-3.5 h-3.5" />
                Single Sheet
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                  viewMode === 'grid'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                All Sheets ({visibleSheets.length})
              </button>
            </div>

            {viewMode === 'single' && (
              <div className="flex items-center border border-slate-200 dark:border-slate-700 rounded-md overflow-hidden bg-white dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                  aria-label="Zoom out sheet"
                  className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="px-2 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))))}
                  aria-label="Zoom in sheet"
                  className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setZoom(1);
                    setPan({ x: 0, y: 0 });
                  }}
                  aria-label="Reset zoom"
                  className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 border-l border-slate-200 dark:border-slate-700"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>

        {visibleSheets.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
            No nested sheets available for the selected gauge filter.
          </div>
        ) : viewMode === 'grid' ? (
          <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-4 bg-slate-50 dark:bg-slate-950">
            {visibleSheets.map((sh) => (
              <div
                key={sh.sheetId}
                onClick={() => {
                  setSelectedSheetId(sh.sheetId);
                  setViewMode('single');
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                }}
                className="cursor-pointer rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-950 hover:border-blue-500 transition-colors"
              >
                {renderSheetSvg(sh, false)}
                <div className="flex items-center justify-between px-3 py-2 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 text-xs font-mono tabular-nums">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {sh.sheetId}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    {sh.parts.length} parts · {sh.totalWeightKg} kg
                  </span>
                  <span className="font-semibold text-blue-600 dark:text-blue-400">
                    {sh.utilizationPct}% Util
                  </span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <>
            {/* Sheet Selector Strip */}
            <div className="flex items-center gap-2 px-4 py-2.5 overflow-x-auto border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <Layers className="w-4 h-4 text-slate-400 shrink-0" />
              {visibleSheets.map((sh) => {
                const isSelected = activeSheet?.sheetId === sh.sheetId;
                return (
                  <button
                    key={sh.sheetId}
                    type="button"
                    onClick={() => {
                      setSelectedSheetId(sh.sheetId);
                      setZoom(1);
                      setPan({ x: 0, y: 0 });
                    }}
                    className={`px-3 py-1.5 text-xs font-mono tabular-nums rounded-md border whitespace-nowrap shrink-0 transition-colors ${
                      isSelected
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-400'
                    }`}
                  >
                    {sh.sheetId} · {sh.parts.length} parts · {sh.utilizationPct}%
                  </button>
                );
              })}
            </div>

            {activeSheet && activeSheet.oversizedParts.length > 0 && (
              <div className="flex items-start gap-2.5 px-4 py-2.5 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">
                    {activeSheet.oversizedParts.length} part(s) exceed usable sheet dimensions ({activeSheet.sheetLengthMm - settings.sheetMarginMm * 2} × {activeSheet.sheetWidthMm - settings.sheetMarginMm * 2} mm):
                  </span>{' '}
                  {activeSheet.oversizedParts
                    .map(
                      (p) =>
                        `#${p.sourceItemNo} ${p.partName} (${Math.round(p.bboxWidth)}×${Math.round(p.bboxHeight)} mm)`
                    )
                    .join(', ')}
                  .
                </div>
              </div>
            )}

            {activeSheet && (
              <div className="grid grid-cols-1 xl:grid-cols-12">
                <div className="xl:col-span-9 bg-slate-950 flex flex-col">
                  {renderSheetSvg(activeSheet, true)}

                  {/* Color Legend */}
                  <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-2 bg-slate-900 border-t border-slate-800 text-xs text-slate-300 font-mono">
                    <div className="flex flex-wrap items-center gap-4">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3 h-0.5 bg-sky-400 inline-block" />
                        Part Outline
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3 h-0.5 bg-amber-400 inline-block" />
                        Bend Etch
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3 h-0.5 bg-emerald-400 inline-block" />
                        Flange Fold
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3 h-0.5 bg-slate-400 inline-block" />
                        Seam Etch
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3 h-0.5 bg-red-400 inline-block" />
                        Margin ({settings.sheetMarginMm} mm)
                      </span>
                    </div>
                    <span className="text-slate-400">Drag to pan · Click part to inspect</span>
                  </div>
                </div>

                {/* Right Part Placement List */}
                <div className="xl:col-span-3 border-t xl:border-t-0 xl:border-l border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div>
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {activeSheet.sheetId} Summary
                      </div>
                      <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-1 space-y-0.5">
                        <div>
                          Gauge:{' '}
                          {activeSheet.gauge === 'MIXED'
                            ? 'Mixed Gauges'
                            : getGaugeSpec(activeSheet.gauge, settings).label}
                        </div>
                        <div>
                          Utilization: {activeSheet.utilizationPct}% · Scrap:{' '}
                          {activeSheet.scrapPct}%
                        </div>
                        <div>Parts Weight: {activeSheet.totalWeightKg} kg</div>
                      </div>
                    </div>

                    <hr className="border-slate-200 dark:border-slate-800" />

                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Placed Parts ({activeSheet.parts.length})
                    </div>
                    <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
                      {activeSheet.parts.map((inst) => (
                        <button
                          key={inst.instanceId}
                          type="button"
                          onMouseEnter={() => setHoveredPart(inst)}
                          onMouseLeave={() => setHoveredPart(null)}
                          onClick={() => onSelectCuttingItem(inst.part.sourceItemId)}
                          className={`w-full text-left px-2.5 py-1.5 rounded border text-xs transition-colors ${
                            hoveredPart?.instanceId === inst.instanceId
                              ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/40'
                              : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <div className="flex items-center justify-between font-medium text-slate-900 dark:text-slate-100">
                            <span className="truncate">
                              #{inst.part.sourceItemNo} {inst.part.partName}
                            </span>
                            {inst.rotationDeg !== 0 && (
                              <span className="font-mono text-[10px] text-amber-600 dark:text-amber-400 ml-1 shrink-0">
                                {inst.rotationDeg}°
                              </span>
                            )}
                          </div>
                          <div className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                            X:{Math.round(inst.x)} Y:{Math.round(inst.y)} ·{' '}
                            {Math.round(inst.placedWidth)}×{Math.round(inst.placedHeight)} mm
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {hoveredPart && (
                    <div className="p-3 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        #{hoveredPart.part.sourceItemNo} · {hoveredPart.part.tagSystem} ({hoveredPart.part.gauge})
                      </div>
                      <div className="text-slate-600 dark:text-slate-400">
                        {hoveredPart.part.partName}
                      </div>
                      <div className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        Rot: {hoveredPart.rotationDeg}° · Cut:{' '}
                        {Math.round(hoveredPart.part.cutLengthMm)} mm · Wt:{' '}
                        {hoveredPart.part.weightKg.toFixed(2)} kg
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

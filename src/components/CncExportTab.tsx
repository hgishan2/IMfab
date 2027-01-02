import React, { useMemo, useState } from 'react';
import {
  Archive,
  Calculator,
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Play,
  Printer,
  QrCode,
} from 'lucide-react';
import { DuctItem, FabricationSettings, ItemLibraryEntry, QuotationConfig } from '../types/duct';
import { getGaugeSpec, isRoundFittingType } from '../lib/constants';
import {
  SEED_ITEM_LIBRARY,
  formatCustomSpecsSummary,
  getReadinessLabel,
} from '../lib/itemLibrary';
import { NestingResult, runSheetNesting } from '../lib/nesting';
import {
  generateAllSheetsDxfZip,
  generateAllSheetsGCodeZip,
  generateBomCSV,
  generateSheetDXF,
  generateSheetGCode,
  triggerBlobDownload,
  triggerFileDownload,
} from '../lib/exporters';
import { computeCornerRequirements, summarizeDuctItem } from '../lib/unfolding';
import { QrStickerSheet } from './QrStickerSheet';
import { QuotationPanel } from './QuotationPanel';

interface CncExportTabProps {
  items: DuctItem[];
  settings: FabricationSettings;
  quote: QuotationConfig;
  nesting?: NestingResult;
  itemLibrary?: ItemLibraryEntry[];
  onChangeQuote: (next: QuotationConfig) => void;
}

export const CncExportTab: React.FC<CncExportTabProps> = ({
  items,
  settings,
  quote,
  nesting: externalNesting,
  itemLibrary = SEED_ITEM_LIBRARY,
  onChangeQuote,
}) => {
  const fallbackNesting = useMemo(
    () => (externalNesting ? null : runSheetNesting(items, settings)),
    [externalNesting, items, settings]
  );
  const nesting = externalNesting ?? fallbackNesting!;
  const cornerSummary = useMemo(
    () => computeCornerRequirements(items, settings),
    [items, settings]
  );
  const [selectedSheetId, setSelectedSheetId] = useState<string | null>(null);

  // Configurable G-Code parameters (initialized from Master Settings)
  const [feedRate, setFeedRate] = useState<number>(
    settings.fittingDefaults.cncFeedRateMmMin
  );
  const [pierceDelay, setPierceDelay] = useState<number>(
    settings.fittingDefaults.cncPierceDelaySec
  );
  const [pierceHeight, setPierceHeight] = useState<number>(
    settings.fittingDefaults.cncPierceHeightMm
  );
  const [cutHeight, setCutHeight] = useState<number>(
    settings.fittingDefaults.cncCutHeightMm
  );
  const [includeLaserEngrave, setIncludeLaserEngrave] = useState<boolean>(
    settings.fittingDefaults.cncIncludeLaserEngrave ?? true
  );
  const [includeFoldMarks, setIncludeFoldMarks] = useState<boolean>(
    settings.fittingDefaults.dxfIncludeMarkLines ?? false
  );
  const [engravePowerPct, setEngravePowerPct] = useState<number>(
    settings.fittingDefaults.cncEngravePowerPct ?? 20
  );
  const [gcodeExt, setGcodeExt] = useState<'nc' | 'tap'>(
    settings.fittingDefaults.cncGcodeExtension ?? 'nc'
  );
  const [codeView, setCodeView] = useState<'gcode' | 'dxf'>('dxf');

  // Report vs Quotation vs QR Sticker Sheet view & print target
  const [reportTab, setReportTab] = useState<'report' | 'quotation' | 'labels'>('report');
  const [isBundlingZip, setIsBundlingZip] = useState<boolean>(false);

  const activeSheet = useMemo(() => {
    return (
      nesting.sheets.find((s) => s.sheetId === selectedSheetId) ??
      nesting.sheets[0] ??
      null
    );
  }, [nesting.sheets, selectedSheetId]);

  const gcodeOptions = useMemo(
    () => ({
      feedRate,
      rapidSpeed: settings.fittingDefaults.cncRapidSpeedMmMin ?? 12000,
      pierceDelaySec: pierceDelay,
      pierceHeightMm: pierceHeight,
      cutHeightMm: cutHeight,
      safeZMm: settings.fittingDefaults.cncSafeZMm ?? 25,
      includeMarkEtch: includeFoldMarks || (settings.fittingDefaults.cncIncludeMarkEtch ?? false),
      includeLaserEngrave,
      engravePowerPct,
      engraveFeedRateMmMin: settings.fittingDefaults.cncEngraveFeedRateMmMin ?? 6000,
      engraveTextHeightMm: settings.fittingDefaults.cncEngraveTextHeightMm ?? 16,
      settings: {
        ...settings,
        fittingDefaults: {
          ...settings.fittingDefaults,
          cncIncludeLaserEngrave: includeLaserEngrave,
          cncEngravePowerPct: engravePowerPct,
          dxfIncludeMarkLines: includeFoldMarks,
        },
      },
    }),
    [feedRate, pierceDelay, pierceHeight, cutHeight, includeLaserEngrave, includeFoldMarks, engravePowerPct, settings]
  );

  const cncProgram = useMemo(() => {
    if (!activeSheet) return null;
    return generateSheetGCode(activeSheet, gcodeOptions);
  }, [activeSheet, gcodeOptions]);

  const dxfPreview = useMemo(() => {
    if (!activeSheet) return '';
    return generateSheetDXF(activeSheet, gcodeOptions.settings);
  }, [activeSheet, gcodeOptions.settings]);

  const activeSlitCount = useMemo(() => {
    if (!activeSheet) return 0;
    return activeSheet.parts.reduce(
      (sum, inst) => sum + (inst.transformedCutSegments?.length ?? 0),
      0
    );
  }, [activeSheet]);

  const handleDownloadSheetDXF = () => {
    if (!activeSheet) return;
    triggerFileDownload(`${activeSheet.sheetId}.dxf`, dxfPreview);
  };

  const handleDownloadDxfZip = async () => {
    if (nesting.sheets.length === 0) return;
    setIsBundlingZip(true);
    try {
      const zipBlob = await generateAllSheetsDxfZip(
        nesting.sheets,
        settings.projectName,
        gcodeOptions.settings
      );
      const safeName = settings.projectName.replace(/[^a-zA-Z0-9_-]/g, '_');
      triggerBlobDownload(`${safeName}_CNC_DXF_Sheets.zip`, zipBlob);
    } finally {
      setIsBundlingZip(false);
    }
  };

  const handleDownloadGCode = () => {
    if (!activeSheet || !cncProgram) return;
    triggerFileDownload(`${activeSheet.sheetId}.${gcodeExt}`, cncProgram.gcode);
  };

  const handleDownloadGCodeZip = async () => {
    if (nesting.sheets.length === 0) return;
    setIsBundlingZip(true);
    try {
      const zipBlob = await generateAllSheetsGCodeZip(
        nesting.sheets,
        settings.projectName,
        gcodeExt,
        gcodeOptions
      );
      const safeName = settings.projectName.replace(/[^a-zA-Z0-9_-]/g, '_');
      triggerBlobDownload(`${safeName}_CNC_GCode_${gcodeExt.toUpperCase()}.zip`, zipBlob);
    } finally {
      setIsBundlingZip(false);
    }
  };

  const handleDownloadCSV = () => {
    const csv = generateBomCSV(items, settings, itemLibrary);
    const safeName = settings.projectName.replace(/[^a-zA-Z0-9_-]/g, '_');
    triggerFileDownload(`${safeName}_BOM_Schedule.csv`, csv, 'text/csv;charset=utf-8');
  };

  const handlePrintSection = (target: 'report' | 'quotation' | 'labels') => {
    setReportTab(target);
    requestAnimationFrame(() => {
      setTimeout(() => {
        window.print();
      }, 120);
    });
  };

  const gaugeBreakdown = useMemo(() => {
    const map = new Map<
      string,
      {
        sheets: number;
        parts: number;
        totalSheetAreaSqM: number;
        netPartAreaSqM: number;
        scrapPct: number;
        netWeight: number;
        grossWeight: number;
      }
    >();
    for (const sh of nesting.sheets) {
      const prev = map.get(sh.gauge) ?? {
        sheets: 0,
        parts: 0,
        totalSheetAreaSqM: 0,
        netPartAreaSqM: 0,
        scrapPct: 0,
        netWeight: 0,
        grossWeight: 0,
      };
      const spec =
        sh.gauge === 'MIXED'
          ? getGaugeSpec(settings.defaultGauge, settings)
          : getGaugeSpec(sh.gauge, settings);
      const sheetSqM = sh.grossSheetAreaMm2 / 1_000_000;
      const usedSqM = sh.usedAreaMm2 / 1_000_000;
      const totalSheetAreaSqM = prev.totalSheetAreaSqM + sheetSqM;
      const netPartAreaSqM = prev.netPartAreaSqM + usedSqM;
      const scrapPct =
        totalSheetAreaSqM > 0
          ? Math.max(0, ((totalSheetAreaSqM - netPartAreaSqM) / totalSheetAreaSqM) * 100)
          : 0;

      map.set(sh.gauge, {
        sheets: prev.sheets + 1,
        parts: prev.parts + sh.parts.length,
        totalSheetAreaSqM,
        netPartAreaSqM,
        scrapPct,
        netWeight: prev.netWeight + sh.totalWeightKg,
        grossWeight: prev.grossWeight + sheetSqM * spec.kgPerSqM,
      });
    }
    return Array.from(map.entries());
  }, [nesting.sheets, settings]);

  return (
    <div className="space-y-3">
      {/* Top Section: CNC DXF & G-Code Post-Processor */}
      <div className="no-print grid grid-cols-1 xl:grid-cols-12 gap-3">
        {/* Left: Toolpath Simulation + Code Preview */}
        <div className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
            <div className="flex items-center gap-2">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Target Sheet:
              </label>
              <select
                value={activeSheet?.sheetId ?? ''}
                onChange={(e) => setSelectedSheetId(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              >
                {nesting.sheets.map((sh) => (
                  <option key={sh.sheetId} value={sh.sheetId}>
                    {sh.sheetId} ({sh.parts.length} parts · {sh.utilizationPct}%)
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              <div className="flex items-center gap-1">
                <span className="text-slate-500 dark:text-slate-400">Feed:</span>
                <input
                  type="number"
                  min={500}
                  max={15000}
                  step={200}
                  aria-label="Feed rate mm/min"
                  value={feedRate}
                  onChange={(e) => setFeedRate(Math.max(500, Number(e.target.value) || 3600))}
                  className="w-18 px-2 py-1 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="flex items-center gap-1">
                <span className="text-slate-500 dark:text-slate-400">Pierce (s):</span>
                <input
                  type="number"
                  min={0}
                  max={5}
                  step={0.1}
                  aria-label="Pierce delay seconds"
                  value={pierceDelay}
                  onChange={(e) => setPierceDelay(Math.max(0, Number(e.target.value) || 0))}
                  className="w-14 px-2 py-1 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="flex items-center gap-1">
                <span className="text-slate-500 dark:text-slate-400">Z-Cut:</span>
                <input
                  type="number"
                  min={0.5}
                  max={15}
                  step={0.5}
                  aria-label="Cut height mm"
                  value={cutHeight}
                  onChange={(e) => setCutHeight(Math.max(0.5, Number(e.target.value) || 1.5))}
                  className="w-14 px-2 py-1 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="flex items-center gap-1">
                <span className="text-slate-500 dark:text-slate-400">Z-Pierce:</span>
                <input
                  type="number"
                  min={1}
                  max={20}
                  step={0.5}
                  aria-label="Pierce height mm"
                  value={pierceHeight}
                  onChange={(e) => setPierceHeight(Math.max(1, Number(e.target.value) || 3.5))}
                  className="w-14 px-2 py-1 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <label
                className="inline-flex items-center gap-1.5 cursor-pointer pl-2 border-l border-slate-300 dark:border-slate-700"
                title="Mark TAG / fitting type / size with low-power laser engraving (not a deep cut)"
              >
                <input
                  type="checkbox"
                  checked={includeLaserEngrave}
                  onChange={(e) => setIncludeLaserEngrave(e.target.checked)}
                  className="w-3.5 h-3.5 accent-fuchsia-600 rounded"
                />
                <span className="font-medium text-fuchsia-700 dark:text-fuchsia-400">
                  Engrave
                </span>
                <input
                  type="number"
                  min={1}
                  max={60}
                  step={1}
                  disabled={!includeLaserEngrave}
                  aria-label="Laser engraving power percent"
                  value={engravePowerPct}
                  onChange={(e) =>
                    setEngravePowerPct(
                      Math.max(1, Math.min(60, Number(e.target.value) || 20))
                    )
                  }
                  className="w-12 px-1.5 py-0.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-45"
                />
                <span className="text-slate-500 dark:text-slate-400">%</span>
              </label>
              <label
                className="inline-flex items-center gap-1.5 cursor-pointer pl-2 border-l border-slate-300 dark:border-slate-700"
                title="Include fold/bend lines on DXF MARK layer and low-power G-Code mark pass (off by default for cut-only output)"
              >
                <input
                  type="checkbox"
                  checked={includeFoldMarks}
                  onChange={(e) => setIncludeFoldMarks(e.target.checked)}
                  className="w-3.5 h-3.5 accent-amber-500 rounded"
                />
                <span className="font-medium text-amber-700 dark:text-amber-400">
                  Fold Marks
                </span>
              </label>
            </div>
          </div>

          {activeSheet && cncProgram ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
              {/* Toolpath Vector Simulation */}
              <div className="p-4 bg-slate-950 flex flex-col justify-between">
                <div className="flex items-center justify-between mb-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                    <Play className="w-3.5 h-3.5 text-emerald-400" />
                    CAM Layer & Toolpath Preview
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400">
                    {cncProgram.stats.pierceCount} pierces · ~{cncProgram.stats.estimatedMinutes} min
                  </span>
                </div>

                <svg
                  viewBox={`-30 -30 ${activeSheet.sheetLengthMm + 60} ${activeSheet.sheetWidthMm + 60}`}
                  className="w-full h-52 block"
                >
                  <rect
                    x={0}
                    y={0}
                    width={activeSheet.sheetLengthMm}
                    height={activeSheet.sheetWidthMm}
                    fill="#09101d"
                    stroke="#475569"
                    strokeWidth={3}
                  />
                  {/* Rapid & Cut Moves */}
                  {cncProgram.toolpathSegments.map((seg, i) => (
                    <line
                      key={i}
                      x1={seg.p1.x}
                      y1={seg.p1.y}
                      x2={seg.p2.x}
                      y2={seg.p2.y}
                      stroke={seg.type === 'cut' ? '#22c55e' : '#ef4444'}
                      strokeWidth={seg.type === 'cut' ? 3 : 1.4}
                      strokeDasharray={seg.type === 'rapid' ? '12 8' : undefined}
                      strokeOpacity={seg.type === 'rapid' ? 0.55 : 1}
                    />
                  ))}
                  {/* Optional MARK lines in Yellow (only when Fold Marks enabled) */}
                  {(includeFoldMarks || (settings.fittingDefaults.cncIncludeMarkEtch ?? false)) &&
                    activeSheet.parts.flatMap((inst) =>
                      inst.transformedBendLines
                        .filter((bl) => includeFoldMarks || bl.kind === 'bend' || bl.kind === 'flange')
                        .map((bl) => (
                          <line
                            key={`${inst.instanceId}-${bl.id}`}
                            x1={bl.p1.x}
                            y1={bl.p1.y}
                            x2={bl.p2.x}
                            y2={bl.p2.y}
                            stroke="#eab308"
                            strokeWidth={2}
                            strokeDasharray="8 6"
                          />
                        ))
                    )}
                  {/* Flange / Collar Slit Cuts in Cyan */}
                  {activeSheet.parts.flatMap((inst) =>
                    (inst.transformedCutSegments ?? []).map((seg) => (
                      <line
                        key={`${inst.instanceId}-${seg.id}`}
                        x1={seg.p1.x}
                        y1={seg.p1.y}
                        x2={seg.p2.x}
                        y2={seg.p2.y}
                        stroke="#22d3ee"
                        strokeWidth={3}
                        strokeLinecap="round"
                      />
                    ))
                  )}
                  {/* Laser Engraving Vector Text (TAG / Type / Size) in Magenta */}
                  {cncProgram.engraveSegments.map((seg, i) => (
                    <line
                      key={`eng-${i}`}
                      x1={seg.p1.x}
                      y1={seg.p1.y}
                      x2={seg.p2.x}
                      y2={seg.p2.y}
                      stroke="#e879f9"
                      strokeWidth={2.2}
                      strokeLinecap="round"
                    />
                  ))}
                  <circle cx={0} cy={0} r={16} fill="#06b6d4" />
                </svg>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-300 pt-2">
                  <span className="inline-flex flex-wrap items-center gap-3">
                    <span className="inline-flex items-center gap-1">
                      <span className="w-3 h-0.5 bg-green-500 inline-block" /> CUT
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-3 h-0.5 bg-fuchsia-400 inline-block" /> ENGRAVE ({engravePowerPct}%)
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-3 h-0.5 bg-cyan-400 inline-block" /> SLIT ({activeSlitCount})
                    </span>
                    {(includeFoldMarks || (settings.fittingDefaults.cncIncludeMarkEtch ?? false)) && (
                      <span className="inline-flex items-center gap-1">
                        <span className="w-3 h-0.5 bg-yellow-500 inline-block" /> MARK (Low-Power)
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1">
                      <span className="w-3 h-0.5 bg-red-500 inline-block" /> Rapid
                    </span>
                  </span>
                  <span>Cut: {(cncProgram.stats.cutDistanceMm / 1000).toFixed(1)} m</span>
                </div>
              </div>

              {/* Raw DXF / G-Code Inspector */}
              <div className="flex flex-col">
                <div className="flex items-center justify-between px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setCodeView('dxf')}
                      className={`px-2.5 py-1 text-xs font-medium rounded ${
                        codeView === 'dxf'
                          ? 'bg-slate-900 text-white dark:bg-blue-600'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Multi-Layer DXF
                    </button>
                    <button
                      type="button"
                      onClick={() => setCodeView('gcode')}
                      className={`px-2.5 py-1 text-xs font-medium rounded ${
                        codeView === 'gcode'
                          ? 'bg-slate-900 text-white dark:bg-blue-600'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      G-Code (.{gcodeExt})
                    </button>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500">
                    {codeView === 'gcode'
                      ? `${cncProgram.stats.lineCount} lines`
                      : `${dxfPreview.split('\n').length} lines`}
                  </span>
                </div>

                <pre className="p-3 text-[11px] font-mono leading-relaxed text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 h-56 overflow-auto">
                  {codeView === 'gcode'
                    ? cncProgram.gcode.split('\n').slice(0, 140).join('\n')
                    : dxfPreview.split('\n').slice(0, 140).join('\n')}
                </pre>
              </div>
            </div>
          ) : (
            <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              Add items to the Cutting List to generate CNC programs.
            </div>
          )}
        </div>

        {/* Right: One-Click Downloads */}
        <div className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 flex flex-col justify-between space-y-3">
          <div className="space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                One-Click CNC & Report Downloads
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                DXF layers: <span className="font-mono text-emerald-600 dark:text-emerald-400">CUT</span> (Green),{' '}
                <span className="font-mono text-amber-600 dark:text-amber-400">MARK</span> (Yellow),{' '}
                <span className="font-mono text-cyan-600 dark:text-cyan-400">TEXT</span> (Cyan).
              </p>
            </div>

            {/* DXF Exports */}
            <div className="space-y-2 pt-1">
              <button
                type="button"
                disabled={!activeSheet}
                onClick={handleDownloadSheetDXF}
                className="w-full flex items-center justify-between px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-md transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <Download className="w-4 h-4" />
                  Download Active Sheet DXF
                </span>
                <span className="font-mono opacity-85">{activeSheet?.sheetId}.dxf</span>
              </button>

              <button
                type="button"
                disabled={nesting.sheets.length === 0 || isBundlingZip}
                onClick={() => void handleDownloadDxfZip()}
                className="w-full flex items-center justify-between px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 rounded-md transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <Archive className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  {isBundlingZip ? 'Bundling ZIP...' : 'Download All Sheets DXF (.zip)'}
                </span>
                <span className="font-mono text-slate-500 dark:text-slate-400">
                  {nesting.sheets.length} DXF
                </span>
              </button>
            </div>

            <hr className="border-slate-200 dark:border-slate-800" />

            {/* G-Code Exports (.nc / .tap) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  G-Code File Format (M03/M05)
                </span>
                <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded">
                  {(['nc', 'tap'] as const).map((ext) => (
                    <button
                      key={ext}
                      type="button"
                      onClick={() => setGcodeExt(ext)}
                      className={`px-2 py-0.5 font-mono text-[11px] rounded ${
                        gcodeExt === ext
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-semibold shadow-xs'
                          : 'text-slate-500'
                      }`}
                    >
                      .{ext}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                disabled={!activeSheet}
                onClick={handleDownloadGCode}
                className="w-full flex items-center justify-between px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 rounded-md transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <FileCode2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  Download Active Sheet G-Code
                </span>
                <span className="font-mono text-slate-500 dark:text-slate-400">
                  .{gcodeExt}
                </span>
              </button>

              {nesting.sheets.length > 1 && (
                <button
                  type="button"
                  disabled={isBundlingZip}
                  onClick={() => void handleDownloadGCodeZip()}
                  className="w-full flex items-center justify-between px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 rounded-md transition-colors"
                >
                  <span className="inline-flex items-center gap-2">
                    <Archive className="w-4 h-4 text-slate-500" />
                    Download All G-Code (.zip)
                  </span>
                  <span className="font-mono text-slate-500 dark:text-slate-400">
                    {nesting.sheets.length} .{gcodeExt}
                  </span>
                </button>
              )}

              <button
                type="button"
                disabled={items.length === 0}
                onClick={handleDownloadCSV}
                className="w-full flex items-center justify-between px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 rounded-md transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  Export Cutting List BOM (.csv)
                </span>
                <span className="font-mono text-slate-500 dark:text-slate-400">.csv</span>
              </button>
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => handlePrintSection('report')}
              className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors"
            >
              <Printer className="w-4 h-4" />
              Print Material & Cutting List PDF
            </button>
            <button
              type="button"
              onClick={() => handlePrintSection('labels')}
              className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md transition-colors"
            >
              <QrCode className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Print 100×50mm QR Sticker Sheet
            </button>
          </div>
        </div>
      </div>

      {/* Printable Report Section */}
      <div className={reportTab === 'report' ? 'block' : 'hidden'}>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 print:border-0 rounded-lg p-6 print:p-0 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div className="flex items-start gap-3">
              {settings.manufacturer?.logoDataUrl && (
                <img
                  src={settings.manufacturer.logoDataUrl}
                  alt={settings.manufacturer?.name || 'Manufacturer Logo'}
                  className="h-10 max-w-28 object-contain shrink-0 rounded bg-white p-1 border border-slate-200 dark:border-slate-700"
                />
              )}
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {settings.manufacturer?.name || 'IMfab'} — Material Usage, Scrap & Corner Takeoff Report
                </h2>
                <div className="text-xs text-slate-700 dark:text-slate-200 mt-0.5 font-semibold">
                  {settings.projectName}
                  {settings.clientName ? ` · Client: ${settings.clientName}` : ''}
                </div>
                {settings.projectDescription && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {settings.projectDescription}
                  </p>
                )}
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                  Max Duct Length: {settings.maxDuctLengthMm} mm · Seam: {settings.seamType} · Stock: {settings.sheetLengthMm} × {settings.sheetWidthMm} mm
                </p>
              </div>
            </div>
            <div className="text-right font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300 space-y-0.5">
              <div>Total Sheets: {nesting.totalSheets} · Required Corners: {cornerSummary.totalCorners} pcs</div>
              <div>
                Net Area: {nesting.totalUsedAreaSqM.toFixed(2)} m² / {nesting.totalSheetAreaSqM.toFixed(2)} m²
              </div>
              <div>
                Scrap: {(100 - nesting.overallUtilizationPct).toFixed(1)}% · Net Wt: {nesting.totalPartsWeightKg.toFixed(1)} kg
              </div>
            </div>
          </div>

          {/* Material Usage & Scrap Summary by Gauge */}
          <div>
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
              Material Usage & Scrap Summary by Gauge
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-3">Material & Gauge</th>
                    <th className="py-2 px-3 text-right">Sheets</th>
                    <th className="py-2 px-3 text-right">Parts</th>
                    <th className="py-2 px-3 text-right">Sheet Area (m²)</th>
                    <th className="py-2 px-3 text-right">Net Part Area (m²)</th>
                    <th className="py-2 px-3 text-right">Scrap %</th>
                    <th className="py-2 px-3 text-right">Net Wt (kg)</th>
                    <th className="py-2 pl-3 text-right">Gross Stock Wt (kg)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                  {gaugeBreakdown.map(([gauge, stats]) => (
                    <tr key={gauge}>
                      <td className="py-2 pr-3 font-sans font-medium text-slate-900 dark:text-slate-100">
                        {gauge === 'MIXED'
                          ? 'Mixed Gauges (Nested)'
                          : getGaugeSpec(gauge, settings).label}
                      </td>
                      <td className="py-2 px-3 text-right">{stats.sheets}</td>
                      <td className="py-2 px-3 text-right">{stats.parts}</td>
                      <td className="py-2 px-3 text-right">{stats.totalSheetAreaSqM.toFixed(2)}</td>
                      <td className="py-2 px-3 text-right">{stats.netPartAreaSqM.toFixed(2)}</td>
                      <td className="py-2 px-3 text-right text-amber-700 dark:text-amber-400">
                        {stats.scrapPct.toFixed(1)}%
                      </td>
                      <td className="py-2 px-3 text-right">{stats.netWeight.toFixed(2)}</td>
                      <td className="py-2 pl-3 text-right">{stats.grossWeight.toFixed(2)}</td>
                    </tr>
                  ))}
                  <tr className="border-t-2 border-slate-300 dark:border-slate-700 font-semibold">
                    <td className="py-2 pr-3 font-sans">Project Totals</td>
                    <td className="py-2 px-3 text-right">{nesting.totalSheets}</td>
                    <td className="py-2 px-3 text-right">{nesting.totalPartsPlaced}</td>
                    <td className="py-2 px-3 text-right">{nesting.totalSheetAreaSqM.toFixed(2)}</td>
                    <td className="py-2 px-3 text-right">{nesting.totalUsedAreaSqM.toFixed(2)}</td>
                    <td className="py-2 px-3 text-right">
                      {(100 - nesting.overallUtilizationPct).toFixed(1)}%
                    </td>
                    <td className="py-2 px-3 text-right">{nesting.totalPartsWeightKg.toFixed(2)}</td>
                    <td className="py-2 pl-3 text-right">
                      {nesting.totalGrossSheetWeightKg.toFixed(2)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Printable Cutting List Table */}
          <div>
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
              Shop Cutting List Schedule
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-3">#</th>
                    <th className="py-2 px-3">Tag / System</th>
                    <th className="py-2 px-3">Fitting</th>
                    <th className="py-2 px-3">Dimensions (mm)</th>
                    <th className="py-2 px-3">Flange / Gauge</th>
                    <th className="py-2 px-3 text-right">Qty</th>
                    <th className="py-2 px-3 text-right">Blanks</th>
                    <th className="py-2 pl-3 text-right">Weight (kg)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {items.map((item) => {
                    const summary = summarizeDuctItem(item, settings);
                    const libEntry = item.lib_id
                      ? itemLibrary.find((l) => l.id === item.lib_id) ?? null
                      : null;
                    const specSummary = libEntry ? formatCustomSpecsSummary(item, libEntry) : '';
                    const readiness = getReadinessLabel(item, libEntry);
                    return (
                      <tr key={item.id}>
                        <td className="py-2 pr-3 font-mono tabular-nums">{item.itemNo}</td>
                        <td className="py-2 px-3 font-medium">{item.tagSystem}</td>
                        <td className="py-2 px-3">
                          <div>
                            {libEntry
                              ? `${libEntry.code} — ${libEntry.name}`
                              : item.fittingType === 'Custom DXF' && item.customData?.name
                                ? `Custom DXF: ${item.customData.name}`
                                : item.fittingType}
                          </div>
                          {readiness && (
                            <div className="text-[10px] font-medium text-amber-700 dark:text-amber-400">
                              {readiness}
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {libEntry && specSummary ? (
                            <span>{specSummary}</span>
                          ) : isRoundFittingType(item.fittingType) ? (
                            `Ø${item.width1}${item.width2 !== item.width1 ? ` → Ø${item.width2}` : ''} · L/R:${item.lengthOrRadius}`
                          ) : item.fittingType === 'Square-to-Round' ? (
                            `${item.width1}×${item.depth1} → Ø${item.width2} · L/R:${item.lengthOrRadius}`
                          ) : item.fittingType === 'Custom DXF' ? (
                            `${item.width1}×${item.depth1} mm (Depth ${item.lengthOrRadius})`
                          ) : (
                            `${item.width1}×${item.depth1}${
                              item.width2 !== item.width1 || item.depth2 !== item.depth1
                                ? ` → ${item.width2}×${item.depth2}`
                                : ''
                            } · L/R:${item.lengthOrRadius}`
                          )}
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-600 dark:text-slate-400">
                          {item.flangeType} · {item.material ?? item.gauge}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">
                          {item.quantity}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">
                          {summary.totalPartsCount}
                        </td>
                        <td className="py-2 pl-3 text-right font-mono tabular-nums">
                          {summary.totalWeightKg.toFixed(2)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* Quotation Builder Section */}
      {reportTab === 'quotation' && (
        <QuotationPanel
          items={items}
          settings={settings}
          quote={quote}
          nesting={nesting}
          onChangeQuote={onChangeQuote}
        />
      )}

      {/* Printable 100x50mm QR Sticker Sheet Section */}
      <div className={reportTab === 'labels' ? 'block' : 'hidden'}>
        <QrStickerSheet items={items} settings={settings} itemLibrary={itemLibrary} />
      </div>

      {/* Bottom Report / Quotation / QR Sticker Switcher Bar */}
      <div className="no-print bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setReportTab('report')}
          className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold border-t-2 transition-colors ${
            reportTab === 'report'
              ? 'border-blue-600 text-blue-600 dark:text-blue-400'
              : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          <FileText className="w-3.5 h-3.5" />
          Material Usage, Scrap & Corners Report
        </button>
        <button
          type="button"
          onClick={() => setReportTab('quotation')}
          className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold border-t-2 transition-colors ${
            reportTab === 'quotation'
              ? 'border-blue-600 text-blue-600 dark:text-blue-400'
              : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          <Calculator className="w-3.5 h-3.5" />
          Quotation Builder (Sqm / Sheets)
        </button>
        <button
          type="button"
          onClick={() => setReportTab('labels')}
          className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold border-t-2 transition-colors ${
            reportTab === 'labels'
              ? 'border-blue-600 text-blue-600 dark:text-blue-400'
              : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          <QrCode className="w-3.5 h-3.5" />
          100×50mm QR Sticker Labels
        </button>
      </div>
    </div>
  );
};

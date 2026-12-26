import React, { useMemo, useState } from 'react';
import { ZoomIn, ZoomOut, Maximize2, Download } from 'lucide-react';
import { DuctItem, FabricationSettings, FlatPatternPart } from '../types/duct';
import { unfoldDuctItem } from '../lib/unfolding';
import { generatePartDXF, triggerFileDownload } from '../lib/exporters';

interface FlatPatternPreviewProps {
  item: DuctItem | null;
  settings: FabricationSettings;
  fillHeight?: boolean;
}

export const FlatPatternPreview: React.FC<FlatPatternPreviewProps> = ({
  item,
  settings,
  fillHeight = false,
}) => {
  const parts = useMemo(() => {
    if (!item) return [];
    return unfoldDuctItem(item, settings);
  }, [item, settings]);

  const [selectedPartIdx, setSelectedPartIdx] = useState<number>(0);
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState<boolean>(false);
  const [dragOrigin, setDragOrigin] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const [showDimensions, setShowDimensions] = useState<boolean>(true);
  const [showBendLines, setShowBendLines] = useState<boolean>(true);
  const [showSlitCuts, setShowSlitCuts] = useState<boolean>(true);
  const [showNetOutline, setShowNetOutline] = useState<boolean>(true);

  const safeIdx = selectedPartIdx < parts.length ? selectedPartIdx : 0;
  const activePart: FlatPatternPart | undefined = parts[safeIdx];

  if (!item || !activePart) {
    return (
      <div
        className={`flex items-center justify-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-sm text-slate-500 dark:text-slate-400 ${
          fillHeight ? 'h-full min-h-[220px]' : 'h-96'
        }`}
      >
        Select a duct item from the Cutting List to inspect its unfolded 2D flat pattern.
      </div>
    );
  }

  // Compute SVG viewBox with generous margin for dimension callouts
  const pad = Math.max(90, Math.max(activePart.bboxWidth, activePart.bboxHeight) * 0.16);
  const baseW = activePart.bboxWidth + pad * 2;
  const baseH = activePart.bboxHeight + pad * 2;
  const viewW = baseW / zoom;
  const viewH = baseH / zoom;
  const viewX = -pad + (baseW - viewW) / 2 - pan.x;
  const viewY = -pad + (baseH - viewH) / 2 - pan.y;

  const polyPoints = (pts: { x: number; y: number }[]) =>
    pts.map((p) => `${p.x},${p.y}`).join(' ');

  const handleDownloadDXF = () => {
    const dxf = generatePartDXF(activePart, settings);
    const safeTag = activePart.tagSystem.replace(/[^a-zA-Z0-9_-]/g, '_');
    triggerFileDownload(`${safeTag}_Item${activePart.sourceItemNo}_${activePart.partId}.dxf`, dxf);
  };

  return (
    <div
      className={`flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden ${
        fillHeight ? 'h-full min-h-[240px]' : ''
      }`}
    >
      {/* Header & Part Selector Tabs */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 shrink-0 ${
          fillHeight ? 'px-3 py-1.5' : 'px-4 py-3'
        }`}
      >
        <div className="min-w-0">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
            2D Flat Pattern — #{item.itemNo} {item.tagSystem} ({item.fittingType})
          </h3>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
            <span>Blank: {activePart.bboxWidth} × {activePart.bboxHeight} mm</span>
            {activePart.foldTypeLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-700 dark:text-amber-400 font-semibold">
                  {activePart.foldTypeLabel}
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>Area: {(activePart.grossAreaMm2 / 1_000_000).toFixed(3)} m²</span>
            <span aria-hidden="true">·</span>
            <span>Cut Path: {Math.round(activePart.cutLengthMm)} mm</span>
            {(activePart.innerHoles?.length ?? 0) > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-rose-600 dark:text-rose-400 font-semibold">
                  Cutouts / Holes: {activePart.innerHoles!.length}
                </span>
              </>
            )}
            {(activePart.cutSegments?.length ?? 0) > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-cyan-700 dark:text-cyan-400 font-semibold">
                  Slit Cuts: {activePart.cutSegments!.length}
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>Part Wt: {activePart.weightKg.toFixed(2)} kg</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadDXF}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Download Part DXF
          </button>
        </div>
      </div>

      {/* Part Tabs + Layer & Zoom Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="flex items-center gap-1 overflow-x-auto">
          {parts.map((p, idx) => {
            const active = idx === safeIdx;
            return (
              <button
                key={p.partId}
                type="button"
                onClick={() => {
                  setSelectedPartIdx(idx);
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-slate-900 text-white dark:bg-blue-600'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {p.partName} (×{p.quantityPerFitting * item.quantity})
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3 text-xs">
          <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={showDimensions}
              onChange={(e) => setShowDimensions(e.target.checked)}
              className="accent-blue-600"
            />
            Dimensions
          </label>
          <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={showBendLines}
              onChange={(e) => setShowBendLines(e.target.checked)}
              className="accent-blue-600"
            />
            Bend & Fold Lines
          </label>
          <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={showSlitCuts}
              onChange={(e) => setShowSlitCuts(e.target.checked)}
              className="accent-blue-600"
            />
            Slit Cuts
          </label>
          <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={showNetOutline}
              onChange={(e) => setShowNetOutline(e.target.checked)}
              className="accent-blue-600"
            />
            Net Outline
          </label>

          <div className="flex items-center border border-slate-200 dark:border-slate-700 rounded-md overflow-hidden">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
              aria-label="Zoom out"
              className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 font-mono tabular-nums text-slate-600 dark:text-slate-300">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))))}
              aria-label="Zoom in"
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
              aria-label="Fit view"
              className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 border-l border-slate-200 dark:border-slate-700"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Interactive 2D SVG CAD Viewport */}
      <div
        className={`relative bg-slate-950 select-none ${
          fillHeight ? 'flex-1 min-h-0 flex flex-col' : ''
        }`}
      >
        <svg
          viewBox={`${viewX} ${viewY} ${viewW} ${viewH}`}
          onMouseDown={(e) => {
            setDragging(true);
            setDragOrigin({ x: e.clientX, y: e.clientY });
          }}
          onMouseMove={(e) => {
            if (!dragging) return;
            const dx = ((e.clientX - dragOrigin.x) / 600) * viewW;
            const dy = ((e.clientY - dragOrigin.y) / 400) * viewH;
            setPan((p) => ({ x: p.x + dx, y: p.y + dy }));
            setDragOrigin({ x: e.clientX, y: e.clientY });
          }}
          onMouseUp={() => setDragging(false)}
          onMouseLeave={() => setDragging(false)}
          className={`w-full cursor-grab active:cursor-grabbing block ${
            fillHeight ? 'flex-1 min-h-0' : 'h-[380px]'
          }`}
        >
          <defs>
            <pattern id="fp-grid" width="50" height="50" patternUnits="userSpaceOnUse">
              <path
                d="M 50 0 L 0 0 0 50"
                fill="none"
                stroke="rgba(148, 163, 184, 0.1)"
                strokeWidth="1"
              />
            </pattern>
            <marker
              id="dim-arrow"
              viewBox="0 0 10 10"
              refX="5"
              refY="5"
              markerWidth="5"
              markerHeight="5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#94a3b8" />
            </marker>
          </defs>

          <rect x={viewX} y={viewY} width={viewW} height={viewH} fill="#09101d" />
          <rect x={viewX} y={viewY} width={viewW} height={viewH} fill="url(#fp-grid)" />

          {/* Outer Cut Blank Contour */}
          <polygon
            points={polyPoints(activePart.outerContour)}
            fill="rgba(37, 99, 235, 0.16)"
            stroke="#38bdf8"
            strokeWidth={Math.max(1.5, viewW * 0.0025)}
            strokeLinejoin="miter"
          />

          {/* Internal Holes & Cutouts (Cut Prior to Outer Perimeter) */}
          {activePart.innerHoles?.map((hole, hi) => (
            <polygon
              key={`hole-${hi}`}
              points={polyPoints(hole)}
              fill="#09101d"
              stroke="#fb7185"
              strokeWidth={Math.max(1.3, viewW * 0.0021)}
              strokeLinejoin="round"
            />
          ))}

          {/* Net Geometry Inside Seam/Flange Allowances */}
          {showNetOutline && activePart.netContour && (
            <polygon
              points={polyPoints(activePart.netContour)}
              fill="rgba(59, 130, 246, 0.08)"
              stroke="rgba(148, 163, 184, 0.45)"
              strokeWidth={Math.max(1, viewW * 0.0014)}
              strokeDasharray={`${Math.max(4, viewW * 0.006)} ${Math.max(3, viewW * 0.004)}`}
            />
          )}

          {/* Internal Bend, Flange, Seam & Center Lines */}
          {showBendLines &&
            activePart.bendLines.map((bl) => {
              const strokeColor =
                bl.kind === 'bend'
                  ? '#f59e0b'
                  : bl.kind === 'flange'
                    ? '#34d399'
                    : bl.kind === 'center'
                      ? '#a78bfa'
                      : '#94a3b8';
              const sw = Math.max(1.2, viewW * 0.002);
              const dash =
                bl.kind === 'bend'
                  ? `${sw * 5} ${sw * 3}`
                  : bl.kind === 'center'
                    ? `${sw * 6} ${sw * 2} ${sw * 1.5} ${sw * 2}`
                    : `${sw * 3} ${sw * 2.5}`;
              const mx = (bl.p1.x + bl.p2.x) / 2;
              const my = (bl.p1.y + bl.p2.y) / 2;
              const fontSize = Math.max(10, viewW * 0.015);

              return (
                <g key={bl.id}>
                  <line
                    x1={bl.p1.x}
                    y1={bl.p1.y}
                    x2={bl.p2.x}
                    y2={bl.p2.y}
                    stroke={strokeColor}
                    strokeWidth={sw}
                    strokeDasharray={dash}
                  />
                  {bl.label && (
                    <text
                      x={mx}
                      y={my - fontSize * 0.35}
                      textAnchor="middle"
                      fill={strokeColor}
                      fontSize={fontSize}
                      fontFamily="JetBrains Mono"
                      fontWeight="500"
                    >
                      {bl.label}
                    </text>
                  )}
                </g>
              );
            })}

          {/* Flange / Collar Slit Cuts (CNC Cut Passes Across Bend Lines) */}
          {showSlitCuts &&
            activePart.cutSegments?.map((seg) => {
              const sw = Math.max(2, viewW * 0.003);
              const mx = (seg.p1.x + seg.p2.x) / 2;
              const my = (seg.p1.y + seg.p2.y) / 2;
              const fontSize = Math.max(9, viewW * 0.013);
              return (
                <g key={seg.id}>
                  <line
                    x1={seg.p1.x}
                    y1={seg.p1.y}
                    x2={seg.p2.x}
                    y2={seg.p2.y}
                    stroke="#22d3ee"
                    strokeWidth={sw}
                    strokeLinecap="round"
                  />
                  <circle cx={seg.p1.x} cy={seg.p1.y} r={sw * 0.9} fill="#22d3ee" />
                  {seg.label && (
                    <text
                      x={mx}
                      y={my - fontSize * 0.35}
                      textAnchor="middle"
                      fill="#67e8f9"
                      fontSize={fontSize}
                      fontFamily="JetBrains Mono"
                      fontWeight="600"
                    >
                      {seg.label}
                    </text>
                  )}
                </g>
              );
            })}

          {/* Engineering Dimension Callouts */}
          {showDimensions &&
            activePart.dimensions.map((dim) => {
              const dx = dim.p2.x - dim.p1.x;
              const dy = dim.p2.y - dim.p1.y;
              const len = Math.hypot(dx, dy);
              if (len < 1) return null;
              const nx = -dy / len;
              const ny = dx / len;
              const off = dim.offset;
              const a1 = { x: dim.p1.x + nx * off, y: dim.p1.y + ny * off };
              const a2 = { x: dim.p2.x + nx * off, y: dim.p2.y + ny * off };
              const mx = (a1.x + a2.x) / 2;
              const my = (a1.y + a2.y) / 2;
              const fontSize = Math.max(11, viewW * 0.017);
              const sw = Math.max(1, viewW * 0.0014);

              return (
                <g key={dim.id}>
                  {/* Extension lines */}
                  <line
                    x1={dim.p1.x}
                    y1={dim.p1.y}
                    x2={a1.x}
                    y2={a1.y}
                    stroke="rgba(148,163,184,0.45)"
                    strokeWidth={sw}
                  />
                  <line
                    x1={dim.p2.x}
                    y1={dim.p2.y}
                    x2={a2.x}
                    y2={a2.y}
                    stroke="rgba(148,163,184,0.45)"
                    strokeWidth={sw}
                  />
                  {/* Dimension line */}
                  <line
                    x1={a1.x}
                    y1={a1.y}
                    x2={a2.x}
                    y2={a2.y}
                    stroke="#cbd5e1"
                    strokeWidth={sw}
                    markerStart="url(#dim-arrow)"
                    markerEnd="url(#dim-arrow)"
                  />
                  <text
                    x={mx}
                    y={my - fontSize * 0.4}
                    textAnchor="middle"
                    fill="#f8fafc"
                    fontSize={fontSize}
                    fontFamily="JetBrains Mono"
                    fontWeight="600"
                  >
                    {dim.label}
                  </text>
                </g>
              );
            })}
        </svg>

        {/* Legend Strip */}
        <div
          className={`flex flex-wrap items-center justify-between gap-3 bg-slate-900 border-t border-slate-800 text-[11px] text-slate-300 font-mono shrink-0 ${
            fillHeight ? 'px-3 py-1' : 'px-4 py-2 text-xs gap-4'
          }`}
        >
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-sky-400 inline-block" />
              Cut Contour
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-rose-400 inline-block" />
              Inner Cutouts / Holes
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-amber-400 inline-block" />
              Bend Line
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-emerald-400 inline-block" />
              Flange Fold ({item.flangeType})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-cyan-400 inline-block" />
              Flange / Collar Slit Cut
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-slate-400 inline-block" />
              Seam Fold ({settings.seamType})
            </span>
          </div>
          <span className="text-slate-400">Drag canvas to pan · Click tabs above to switch unfolded parts</span>
        </div>
      </div>
    </div>
  );
};

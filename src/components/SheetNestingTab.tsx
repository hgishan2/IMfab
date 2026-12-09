import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Layers,
  LayoutGrid,
  Maximize2,
  Move,
  RotateCcw,
  RotateCw,
  Square,
  TrendingDown,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  DuctItem,
  FabricationSettings,
  GaugeType,
  NestedPartInstance,
  NestedSheet,
  RotationMode,
} from '../types/duct';
import { getGaugeSpec, KERF_PRESETS } from '../lib/constants';
import {
  NestingResult,
  runSheetNesting,
  transformPlacedInstance,
  validateSheetPartPlacements,
} from '../lib/nesting';
import { computeCornerRequirements } from '../lib/unfolding';

interface SheetNestingTabProps {
  items: DuctItem[];
  settings: FabricationSettings;
  nesting?: NestingResult;
  isManualActive?: boolean;
  simpleMode?: boolean;
  onUpdateSettings: (next: FabricationSettings) => void;
  onCommitManualSheets?: (sheets: NestedSheet[]) => void;
  onResetAutoNest?: () => void;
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

interface DragPartState {
  mode: 'move' | 'rotate';
  sheetId: string;
  instanceId: string;
  startMouseMm: { x: number; y: number };
  startPartX: number;
  startPartY: number;
  startRotDeg: number;
  centerMm: { x: number; y: number };
  startPointerAngleRad: number;
  currentX: number;
  currentY: number;
  currentRotDeg: number;
  moved: boolean;
}

export const SheetNestingTab: React.FC<SheetNestingTabProps> = ({
  items,
  settings,
  nesting: externalNesting,
  isManualActive = false,
  simpleMode = false,
  onUpdateSettings,
  onCommitManualSheets,
  onResetAutoNest,
  onSelectCuttingItem,
  onGoToExport,
  onGoToQuote,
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

  const [gaugeFilter, setGaugeFilter] = useState<'ALL' | GaugeType | 'MIXED'>('ALL');
  const [selectedSheetId, setSelectedSheetId] = useState<string | null>(null);
  const [selectedInstanceId, setSelectedInstanceId] = useState<string | null>(null);
  const [hoveredPart, setHoveredPart] = useState<NestedPartInstance | null>(null);
  const [viewMode, setViewMode] = useState<'single' | 'grid'>('single');

  // Interactive Zoom & Pan for single sheet viewer
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [panning, setPanning] = useState<boolean>(false);
  const [panOrigin, setPanOrigin] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  // Interactive Drag-and-Drop state for parts on active sheet
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragPart, setDragPart] = useState<DragPartState | null>(null);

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

  // Apply transient drag/rotate transform to activeSheet so contours/collisions render at 60fps before committing
  const previewActiveSheet = useMemo(() => {
    if (!activeSheet) return null;
    if (!dragPart || dragPart.sheetId !== activeSheet.sheetId) return activeSheet;
    return {
      ...activeSheet,
      parts: activeSheet.parts.map((inst) =>
        inst.instanceId === dragPart.instanceId
          ? transformPlacedInstance(
              inst.part,
              inst.instanceId,
              dragPart.currentX,
              dragPart.currentY,
              dragPart.mode === 'rotate' ? dragPart.currentRotDeg : inst.rotationDeg
            )
          : inst
      ),
    };
  }, [activeSheet, dragPart]);

  // Real-time collision & margin validation on active sheet
  const activeConflicts = useMemo(() => {
    if (!previewActiveSheet) return {};
    return validateSheetPartPlacements(
      previewActiveSheet,
      settings.sheetMarginMm,
      settings.partKerfMm
    );
  }, [previewActiveSheet, settings.sheetMarginMm, settings.partKerfMm]);

  const activeConflictCount = useMemo(() => {
    let count = 0;
    for (const c of Object.values(activeConflicts)) {
      if (c.outOfBounds || c.overlappingIds.length > 0) count += 1;
    }
    return count;
  }, [activeConflicts]);

  const selectedPart = useMemo(() => {
    if (!previewActiveSheet || !selectedInstanceId) return null;
    return (
      previewActiveSheet.parts.find((p) => p.instanceId === selectedInstanceId) ?? null
    );
  }, [previewActiveSheet, selectedInstanceId]);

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

  const clientToSvgMm = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const mapped = pt.matrixTransform(ctm.inverse());
    return { x: mapped.x, y: mapped.y };
  };

  const snapDragCoordinates = (
    rawX: number,
    rawY: number,
    inst: NestedPartInstance,
    sheet: NestedSheet
  ): { x: number; y: number } => {
    const margin = settings.sheetMarginMm;
    const kerf = settings.partKerfMm;
    const tol = 6;
    let x = rawX;
    let y = rawY;

    const xTargets: number[] = [margin, sheet.sheetLengthMm - margin - inst.placedWidth];
    const yTargets: number[] = [margin, sheet.sheetWidthMm - margin - inst.placedHeight];

    for (const other of sheet.parts) {
      if (other.instanceId === inst.instanceId) continue;
      xTargets.push(other.x);
      xTargets.push(other.x + other.placedWidth + kerf);
      xTargets.push(other.x - kerf - inst.placedWidth);
      yTargets.push(other.y);
      yTargets.push(other.y + other.placedHeight + kerf);
      yTargets.push(other.y - kerf - inst.placedHeight);
    }

    let bestDx = tol + 1;
    let snappedX = x;
    for (const tx of xTargets) {
      const d = Math.abs(x - tx);
      if (d < bestDx) {
        bestDx = d;
        snappedX = tx;
      }
    }
    if (bestDx <= tol) x = snappedX;

    let bestDy = tol + 1;
    let snappedY = y;
    for (const ty of yTargets) {
      const d = Math.abs(y - ty);
      if (d < bestDy) {
        bestDy = d;
        snappedY = ty;
      }
    }
    if (bestDy <= tol) y = snappedY;

    // Keep comfortably near the sheet viewport so part cannot get lost off-canvas
    x = Math.max(-sheet.sheetLengthMm * 0.25, Math.min(sheet.sheetLengthMm * 1.1, x));
    y = Math.max(-sheet.sheetWidthMm * 0.25, Math.min(sheet.sheetWidthMm * 1.1, y));

    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
  };

  const commitUpdatedInstance = (
    sheetId: string,
    instanceId: string,
    nextX: number,
    nextY: number,
    nextRot: number
  ) => {
    if (!onCommitManualSheets) return;
    const normalizedRot = Number((((nextRot % 360) + 360) % 360).toFixed(1));
    const nextSheets = nesting.sheets.map((sh) => {
      if (sh.sheetId !== sheetId) return sh;
      return {
        ...sh,
        parts: sh.parts.map((inst) =>
          inst.instanceId === instanceId
            ? transformPlacedInstance(inst.part, inst.instanceId, nextX, nextY, normalizedRot)
            : inst
        ),
      };
    });
    onCommitManualSheets(nextSheets);
  };

  const applyAngleAroundCenter = (targetDeg: number) => {
    if (!activeSheet || !selectedPart) return;
    const nextRot = Number((((targetDeg % 360) + 360) % 360).toFixed(1));
    const oldCx = selectedPart.x + selectedPart.placedWidth / 2;
    const oldCy = selectedPart.y + selectedPart.placedHeight / 2;
    const rotated = transformPlacedInstance(
      selectedPart.part,
      selectedPart.instanceId,
      selectedPart.x,
      selectedPart.y,
      nextRot
    );
    const margin = settings.sheetMarginMm;
    const clampedX = Math.max(
      margin,
      Math.min(
        activeSheet.sheetLengthMm - margin - rotated.placedWidth,
        oldCx - rotated.placedWidth / 2
      )
    );
    const clampedY = Math.max(
      margin,
      Math.min(
        activeSheet.sheetWidthMm - margin - rotated.placedHeight,
        oldCy - rotated.placedHeight / 2
      )
    );
    commitUpdatedInstance(
      activeSheet.sheetId,
      selectedPart.instanceId,
      clampedX,
      clampedY,
      nextRot
    );
  };

  const handleRotateSelected = (deltaDeg: number) => {
    if (!selectedPart) return;
    applyAngleAroundCenter(selectedPart.rotationDeg + deltaDeg);
  };

  const handleMoveSelectedToSheet = (targetValue: string) => {
    if (!activeSheet || !selectedPart || !onCommitManualSheets) return;
    if (targetValue === activeSheet.sheetId) return;

    const movingInst = transformPlacedInstance(
      selectedPart.part,
      selectedPart.instanceId,
      settings.sheetMarginMm,
      settings.sheetMarginMm,
      selectedPart.rotationDeg
    );

    if (targetValue === '__NEW__') {
      const nextIdx = nesting.sheets.length + 1;
      const newSheetId = `SH-${String(nextIdx).padStart(2, '0')}-${selectedPart.part.gauge}`;
      const withoutPart = nesting.sheets
        .map((sh) =>
          sh.sheetId === activeSheet.sheetId
            ? { ...sh, parts: sh.parts.filter((p) => p.instanceId !== selectedPart.instanceId) }
            : sh
        )
        .filter((sh) => sh.parts.length > 0 || sh.oversizedParts.length > 0);

      const newSheet: NestedSheet = {
        sheetIndex: withoutPart.length + 1,
        sheetId: newSheetId,
        gauge: selectedPart.part.gauge,
        sheetWidthMm: activeSheet.sheetWidthMm,
        sheetLengthMm: activeSheet.sheetLengthMm,
        parts: [movingInst],
        usedAreaMm2: movingInst.part.grossAreaMm2,
        grossSheetAreaMm2: activeSheet.grossSheetAreaMm2,
        utilizationPct: 0,
        scrapPct: 100,
        totalWeightKg: movingInst.part.weightKg,
        oversizedParts: [],
      };
      const updated = [...withoutPart, newSheet];
      onCommitManualSheets(updated);
      setSelectedSheetId(`SH-${String(updated.length).padStart(2, '0')}-${selectedPart.part.gauge}`);
      return;
    }

    const updated = nesting.sheets
      .map((sh) => {
        if (sh.sheetId === activeSheet.sheetId) {
          return {
            ...sh,
            parts: sh.parts.filter((p) => p.instanceId !== selectedPart.instanceId),
          };
        }
        if (sh.sheetId === targetValue) {
          // Try placing cleanly right after lowest existing part if space exists, else margin
          const maxY = sh.parts.reduce((m, p) => Math.max(m, p.y + p.placedHeight), settings.sheetMarginMm);
          const candidateY =
            maxY + settings.partKerfMm + movingInst.placedHeight <=
            sh.sheetWidthMm - settings.sheetMarginMm
              ? maxY + settings.partKerfMm
              : settings.sheetMarginMm;
          const placedOnTarget = transformPlacedInstance(
            movingInst.part,
            movingInst.instanceId,
            settings.sheetMarginMm,
            candidateY,
            movingInst.rotationDeg
          );
          return {
            ...sh,
            parts: [...sh.parts, placedOnTarget],
          };
        }
        return sh;
      })
      .filter((sh) => sh.parts.length > 0 || sh.oversizedParts.length > 0);

    onCommitManualSheets(updated);
    setSelectedSheetId(targetValue);
  };

  // Keyboard shortcuts when editing nested part on Single Sheet view
  useEffect(() => {
    if (viewMode !== 'single' || !selectedPart || !activeSheet || !onCommitManualSheets) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }

      if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        handleRotateSelected(e.shiftKey ? -90 : 90);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const step = e.shiftKey ? 1 : 10;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        commitUpdatedInstance(
          activeSheet.sheetId,
          selectedPart.instanceId,
          selectedPart.x + dx,
          selectedPart.y + dy,
          selectedPart.rotationDeg
        );
      } else if (e.key === 'Escape') {
        setSelectedInstanceId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const polyPoints = (pts: { x: number; y: number }[]) =>
    pts.map((p) => `${p.x},${p.y}`).join(' ');

  const renderSheetSvg = (sheet: NestedSheet, interactive: boolean) => {
    const pad = interactive ? 78 : 55;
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

    const finishDrag = () => {
      if (dragPart) {
        if (dragPart.moved && activeSheet && onCommitManualSheets) {
          const orig = activeSheet.parts.find((p) => p.instanceId === dragPart.instanceId);
          if (orig) {
            commitUpdatedInstance(
              activeSheet.sheetId,
              dragPart.instanceId,
              dragPart.currentX,
              dragPart.currentY,
              dragPart.mode === 'rotate' ? dragPart.currentRotDeg : orig.rotationDeg
            );
          }
        }
        setDragPart(null);
      }
      setPanning(false);
    };

    return (
      <svg
        ref={interactive ? svgRef : undefined}
        viewBox={`${viewX} ${viewY} ${viewW} ${viewH}`}
        onMouseDown={
          interactive
            ? (e) => {
                // Only pan when clicking canvas background (part handles stopPropagation)
                setSelectedInstanceId(null);
                setPanning(true);
                setPanOrigin({ x: e.clientX, y: e.clientY });
              }
            : undefined
        }
        onMouseMove={
          interactive
            ? (e) => {
                if (dragPart && activeSheet) {
                  const mmPt = clientToSvgMm(e.clientX, e.clientY);
                  if (!mmPt) return;
                  const orig = activeSheet.parts.find((p) => p.instanceId === dragPart.instanceId);
                  if (!orig) return;

                  if (dragPart.mode === 'rotate') {
                    const pointerAngleNow = Math.atan2(
                      mmPt.y - dragPart.centerMm.y,
                      mmPt.x - dragPart.centerMm.x
                    );
                    let deltaRad = pointerAngleNow - dragPart.startPointerAngleRad;
                    while (deltaRad > Math.PI) deltaRad -= Math.PI * 2;
                    while (deltaRad < -Math.PI) deltaRad += Math.PI * 2;
                    const deltaMouseDeg = (deltaRad * 180) / Math.PI;
                    // Moving clockwise in Y-down screen space decreases CCW CAD angle so part visually tracks pointer 1:1
                    const rawDeg = dragPart.startRotDeg - deltaMouseDeg;
                    const snappedDeg = e.shiftKey
                      ? Math.round(rawDeg / 15) * 15
                      : Math.round(rawDeg * 2) / 2;
                    const nextRotDeg = Number((((snappedDeg % 360) + 360) % 360).toFixed(1));
                    const rotatedPreview = transformPlacedInstance(
                      orig.part,
                      orig.instanceId,
                      orig.x,
                      orig.y,
                      nextRotDeg
                    );
                    const nextX = Number(
                      (dragPart.centerMm.x - rotatedPreview.placedWidth / 2).toFixed(1)
                    );
                    const nextY = Number(
                      (dragPart.centerMm.y - rotatedPreview.placedHeight / 2).toFixed(1)
                    );
                    const moved =
                      dragPart.moved || Math.abs(nextRotDeg - dragPart.startRotDeg) >= 0.5;
                    setDragPart((prev) =>
                      prev
                        ? {
                            ...prev,
                            currentX: nextX,
                            currentY: nextY,
                            currentRotDeg: nextRotDeg,
                            moved,
                          }
                        : null
                    );
                    return;
                  }

                  const rawX = dragPart.startPartX + (mmPt.x - dragPart.startMouseMm.x);
                  const rawY = dragPart.startPartY + (mmPt.y - dragPart.startMouseMm.y);
                  const snapped = e.shiftKey
                    ? { x: Number(rawX.toFixed(1)), y: Number(rawY.toFixed(1)) }
                    : snapDragCoordinates(rawX, rawY, orig, activeSheet);
                  const moved =
                    dragPart.moved ||
                    Math.hypot(snapped.x - dragPart.startPartX, snapped.y - dragPart.startPartY) > 1;
                  setDragPart((prev) =>
                    prev
                      ? {
                          ...prev,
                          currentX: snapped.x,
                          currentY: snapped.y,
                          moved,
                        }
                      : null
                  );
                  return;
                }
                if (!panning) return;
                const dx = ((e.clientX - panOrigin.x) / 700) * viewW;
                const dy = ((e.clientY - panOrigin.y) / 420) * viewH;
                setPan((p) => ({ x: p.x + dx, y: p.y + dy }));
                setPanOrigin({ x: e.clientX, y: e.clientY });
              }
            : undefined
        }
        onMouseUp={interactive ? finishDrag : undefined}
        onMouseLeave={interactive ? finishDrag : undefined}
        className={`w-full block select-none ${
          interactive
            ? dragPart
              ? 'h-[470px] cursor-grabbing'
              : panning
                ? 'h-[470px] cursor-grabbing'
                : 'h-[470px] cursor-grab'
            : 'h-56'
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
          const isSelected = interactive && selectedInstanceId === inst.instanceId;
          const isHovered = hoveredPart?.instanceId === inst.instanceId;
          const isDragged = dragPart?.instanceId === inst.instanceId;
          const conflict = interactive ? activeConflicts[inst.instanceId] : undefined;
          const hasConflict = Boolean(
            conflict && (conflict.outOfBounds || conflict.overlappingIds.length > 0)
          );

          const baseFill = SYSTEM_PALETTE[inst.part.sourceItemNo % SYSTEM_PALETTE.length];
          const fillColor = hasConflict
            ? 'rgba(239, 68, 68, 0.34)'
            : isDragged || isSelected
              ? 'rgba(56, 189, 248, 0.42)'
              : isHovered
                ? 'rgba(56, 189, 248, 0.32)'
                : baseFill;
          const strokeColor = hasConflict
            ? '#ef4444'
            : isSelected || isDragged
              ? '#ffffff'
              : isHovered
                ? '#7dd3fc'
                : '#38bdf8';

          const cx = inst.x + inst.placedWidth / 2;
          const cy = inst.y + inst.placedHeight / 2;
          const labelFit = Math.min(inst.placedWidth, inst.placedHeight);
          const fontSize = Math.min(24, Math.max(13, labelFit * 0.11));

          return (
            <g
              key={inst.instanceId}
              onMouseEnter={() => setHoveredPart(inst)}
              onMouseLeave={() => setHoveredPart(null)}
              onMouseDown={
                interactive
                  ? (e) => {
                      e.stopPropagation();
                      setSelectedInstanceId(inst.instanceId);
                      if (onCommitManualSheets) {
                        const mmPt = clientToSvgMm(e.clientX, e.clientY);
                        if (mmPt) {
                          setDragPart({
                            mode: 'move',
                            sheetId: sheet.sheetId,
                            instanceId: inst.instanceId,
                            startMouseMm: mmPt,
                            startPartX: inst.x,
                            startPartY: inst.y,
                            startRotDeg: inst.rotationDeg,
                            centerMm: { x: cx, y: cy },
                            startPointerAngleRad: 0,
                            currentX: inst.x,
                            currentY: inst.y,
                            currentRotDeg: inst.rotationDeg,
                            moved: false,
                          });
                        }
                      }
                    }
                  : undefined
              }
              className={interactive ? 'cursor-move' : 'cursor-pointer'}
            >
              {/* Selection halo */}
              {isSelected && (
                <rect
                  x={inst.x - 4}
                  y={inst.y - 4}
                  width={inst.placedWidth + 8}
                  height={inst.placedHeight + 8}
                  fill="none"
                  stroke={hasConflict ? '#fca5a5' : '#facc15'}
                  strokeWidth={2}
                  strokeDasharray="8 5"
                />
              )}

              {/* Cut Outer Contour */}
              <polygon
                points={polyPoints(inst.transformedContour)}
                fill={fillColor}
                stroke={strokeColor}
                strokeWidth={isSelected || hasConflict ? 3.4 : isHovered ? 2.8 : 2}
              />

              {/* Internal Cutouts / Holes */}
              {(inst.transformedHoles ?? []).map((hole, hi) => (
                <polygon
                  key={`${inst.instanceId}-hole-${hi}`}
                  points={polyPoints(hole)}
                  fill="#0f172a"
                  stroke={hasConflict ? '#fca5a5' : '#fb7185'}
                  strokeWidth={1.6}
                />
              ))}

              {/* Internal Bend / Flange / Seam Etch Lines */}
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
                  fill={hasConflict ? '#fecaca' : '#94a3b8'}
                  fontSize={fontSize * 0.78}
                  fontFamily="JetBrains Mono"
                >
                  {Math.round(inst.placedWidth)}×{Math.round(inst.placedHeight)}
                </text>
              )}
            </g>
          );
        })}

        {/* Free Mouse Rotation Knob Overlay for Selected Part (Single-Sheet Interactive Mode) */}
        {interactive &&
          onCommitManualSheets &&
          (() => {
            const sel = sheet.parts.find((p) => p.instanceId === selectedInstanceId);
            if (!sel) return null;
            const cx = sel.x + sel.placedWidth / 2;
            const cy = sel.y + sel.placedHeight / 2;
            const stemLen = Math.max(44, Math.min(80, sheet.sheetWidthMm * 0.048));
            const placeBelow = sel.y < stemLen + 12;
            const edgeAnchorY = placeBelow ? sel.y + sel.placedHeight + 4 : sel.y - 4;
            const knobX = cx;
            const knobY = placeBelow ? edgeAnchorY + stemLen : edgeAnchorY - stemLen;
            const knobR = Math.max(13, Math.min(18, sheet.sheetWidthMm * 0.012));
            const isRotatingThis =
              dragPart?.mode === 'rotate' && dragPart.instanceId === sel.instanceId;

            return (
              <g>
                {/* Radial pivot reference while rotating */}
                {isRotatingThis && (
                  <g className="pointer-events-none">
                    <circle cx={cx} cy={cy} r={6} fill="#facc15" opacity={0.9} />
                    <circle
                      cx={cx}
                      cy={cy}
                      r={Math.hypot(knobX - cx, knobY - cy)}
                      fill="none"
                      stroke="#facc15"
                      strokeOpacity={0.35}
                      strokeWidth={1.6}
                      strokeDasharray="6 6"
                    />
                    <line
                      x1={cx}
                      y1={cy}
                      x2={knobX}
                      y2={knobY}
                      stroke="#facc15"
                      strokeOpacity={0.55}
                      strokeWidth={1.5}
                      strokeDasharray="5 5"
                    />
                  </g>
                )}

                <line
                  x1={cx}
                  y1={edgeAnchorY}
                  x2={knobX}
                  y2={knobY}
                  stroke="#facc15"
                  strokeWidth={2.2}
                  strokeDasharray="4 4"
                  className="pointer-events-none"
                />

                {/* Grab Knob */}
                <g
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    const mmPt = clientToSvgMm(e.clientX, e.clientY);
                    if (!mmPt) return;
                    const startPtrRad = Math.atan2(mmPt.y - cy, mmPt.x - cx);
                    setDragPart({
                      mode: 'rotate',
                      sheetId: sheet.sheetId,
                      instanceId: sel.instanceId,
                      startMouseMm: mmPt,
                      startPartX: sel.x,
                      startPartY: sel.y,
                      startRotDeg: sel.rotationDeg,
                      centerMm: { x: cx, y: cy },
                      startPointerAngleRad: startPtrRad,
                      currentX: sel.x,
                      currentY: sel.y,
                      currentRotDeg: sel.rotationDeg,
                      moved: false,
                    });
                  }}
                  className={isRotatingThis ? 'cursor-grabbing' : 'cursor-grab'}
                >
                  <circle cx={knobX} cy={knobY} r={knobR + 8} fill="transparent" />
                  <circle
                    cx={knobX}
                    cy={knobY}
                    r={knobR}
                    fill={isRotatingThis ? '#fef08a' : '#facc15'}
                    stroke="#0f172a"
                    strokeWidth={2.5}
                  />
                  {/* Curved rotation arrow icon inside knob */}
                  <path
                    d={`M ${knobX - knobR * 0.42} ${knobY} A ${knobR * 0.44} ${knobR * 0.44} 0 1 1 ${knobX + knobR * 0.25} ${knobY + knobR * 0.36}`}
                    fill="none"
                    stroke="#0f172a"
                    strokeWidth={2.2}
                    strokeLinecap="round"
                  />
                </g>

                {isRotatingThis && (
                  <g className="pointer-events-none">
                    <rect
                      x={knobX + knobR + 8}
                      y={knobY - 14}
                      width={136}
                      height={26}
                      rx={4}
                      fill="#0f172a"
                      stroke="#facc15"
                      strokeWidth={1.6}
                    />
                    <text
                      x={knobX + knobR + 76}
                      y={knobY + 1}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fill="#fef08a"
                      fontSize={16}
                      fontFamily="JetBrains Mono"
                      fontWeight="700"
                    >
                      {sel.rotationDeg}° (Shift 15°)
                    </text>
                  </g>
                )}
              </g>
            );
          })()}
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
                ? 'Multi-strategy nesting maximizes sheet efficiency automatically. Select stock sheet size or drag parts to fine-tune.'
                : 'Configure sheet stock, cutting kerf, edge margin, rotation constraints, or drag-and-drop parts directly on sheets.'}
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
            {isManualActive
              ? 'Manual Interactive Layout'
              : settings.groupByGauge
                ? 'Separated by gauge'
                : 'Mixed-gauge packing'}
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
                Baseline shelf: {nesting.baselineSheets} sheets ({nesting.baselineScrapPct.toFixed(1)}% scrap) → Current: {nesting.totalSheets} sheets ({nesting.scrapPct.toFixed(1)}% scrap)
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
                    title={`Yield Gain / Scrap Reduction: +${nesting.scrapReductionPctPts.toFixed(1)}%`}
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
                  setSelectedInstanceId(null);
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

          <div className="flex flex-wrap items-center gap-2">
            {isManualActive && onResetAutoNest && (
              <button
                type="button"
                onClick={() => {
                  onResetAutoNest();
                  setSelectedInstanceId(null);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Auto-Nest
              </button>
            )}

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
                  setSelectedInstanceId(null);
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
            {/* Sheet Selector Strip + Placement Conflict Status */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="flex items-center gap-2 overflow-x-auto">
                <Layers className="w-4 h-4 text-slate-400 shrink-0" />
                {visibleSheets.map((sh) => {
                  const isSelected = activeSheet?.sheetId === sh.sheetId;
                  return (
                    <button
                      key={sh.sheetId}
                      type="button"
                      onClick={() => {
                        setSelectedSheetId(sh.sheetId);
                        setSelectedInstanceId(null);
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

              {activeSheet && (
                <div className="text-xs font-mono">
                  {activeConflictCount > 0 ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 font-semibold">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      {activeConflictCount} conflict(s): overlap or outside {settings.sheetMarginMm}mm margin
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      All placements valid ({settings.partKerfMm}mm kerf clear)
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Selected Part Interactive Controls Bar */}
            {activeSheet && selectedPart && onCommitManualSheets && (
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-blue-50/70 dark:bg-blue-950/30 border-b border-blue-200 dark:border-blue-900 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Move className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                    #{selectedPart.part.sourceItemNo} {selectedPart.part.partName}
                  </span>
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                    ({Math.round(selectedPart.placedWidth)}×{Math.round(selectedPart.placedHeight)} mm · {selectedPart.rotationDeg}°)
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Rotation Buttons + Free Angle Readout */}
                  <div className="inline-flex items-center rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => handleRotateSelected(-90)}
                      title="Rotate -90° (Shift+R)"
                      className="inline-flex items-center gap-1 px-2 py-1 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                    >
                      <RotateCcw className="w-3 h-3" />
                      -90°
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRotateSelected(90)}
                      title="Rotate +90° (R)"
                      className="inline-flex items-center gap-1 px-2 py-1 border-l border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                    >
                      <RotateCw className="w-3 h-3" />
                      +90°
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRotateSelected(180)}
                      className="px-2 py-1 border-l border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-mono"
                    >
                      180°
                    </button>
                    <div className="inline-flex items-center border-l border-slate-200 dark:border-slate-700 px-1.5 bg-slate-50 dark:bg-slate-950 font-mono tabular-nums">
                      <input
                        type="number"
                        step={0.5}
                        aria-label="Selected part rotation degrees"
                        value={selectedPart.rotationDeg}
                        onChange={(e) => applyAngleAroundCenter(Number(e.target.value) || 0)}
                        className="w-12 py-1 text-right bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none"
                      />
                      <span className="text-slate-400 pl-0.5">°</span>
                    </div>
                  </div>

                  {/* Direct X / Y coordinate inputs */}
                  <div className="flex items-center gap-1.5 font-mono tabular-nums">
                    <label className="text-slate-500 dark:text-slate-400">X:</label>
                    <input
                      type="number"
                      step={5}
                      value={Math.round(selectedPart.x)}
                      onChange={(e) =>
                        commitUpdatedInstance(
                          activeSheet.sheetId,
                          selectedPart.instanceId,
                          Number(e.target.value) || 0,
                          selectedPart.y,
                          selectedPart.rotationDeg
                        )
                      }
                      aria-label="Selected part X mm"
                      className="w-16 px-1.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                    <label className="text-slate-500 dark:text-slate-400">Y:</label>
                    <input
                      type="number"
                      step={5}
                      value={Math.round(selectedPart.y)}
                      onChange={(e) =>
                        commitUpdatedInstance(
                          activeSheet.sheetId,
                          selectedPart.instanceId,
                          selectedPart.x,
                          Number(e.target.value) || 0,
                          selectedPart.rotationDeg
                        )
                      }
                      aria-label="Selected part Y mm"
                      className="w-16 px-1.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  {/* Move to Sheet selector */}
                  <select
                    aria-label="Move part to sheet"
                    value={activeSheet.sheetId}
                    onChange={(e) => handleMoveSelectedToSheet(e.target.value)}
                    className="px-2 py-1 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    {nesting.sheets.map((sh) => (
                      <option key={sh.sheetId} value={sh.sheetId}>
                        Sheet: {sh.sheetId}
                      </option>
                    ))}
                    <option value="__NEW__">+ Move to New Sheet</option>
                  </select>

                  <button
                    type="button"
                    onClick={() => onSelectCuttingItem(selectedPart.part.sourceItemId)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <ExternalLink className="w-3 h-3" />
                    Cutting List
                  </button>
                </div>
              </div>
            )}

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

            {previewActiveSheet && (
              <div className="grid grid-cols-1 xl:grid-cols-12">
                <div className="xl:col-span-9 bg-slate-950 flex flex-col">
                  {renderSheetSvg(previewActiveSheet, true)}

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
                        <span className="w-3 h-0.5 bg-red-500 inline-block" />
                        Overlap / Margin Error
                      </span>
                    </div>
                    <span className="text-slate-400">
                      Drag part to move (Shift = free) · Drag yellow knob to freely rotate (Shift = 15°) · R = 90° · Arrows = nudge
                    </span>
                  </div>
                </div>

                {/* Right Part Placement List */}
                <div className="xl:col-span-3 border-t xl:border-t-0 xl:border-l border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div>
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {previewActiveSheet.sheetId} Summary
                      </div>
                      <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-1 space-y-0.5">
                        <div>
                          Gauge:{' '}
                          {previewActiveSheet.gauge === 'MIXED'
                            ? 'Mixed Gauges'
                            : getGaugeSpec(previewActiveSheet.gauge, settings).label}
                        </div>
                        <div>
                          Utilization: {previewActiveSheet.utilizationPct}% · Scrap:{' '}
                          {previewActiveSheet.scrapPct}%
                        </div>
                        <div>Parts Weight: {previewActiveSheet.totalWeightKg} kg</div>
                      </div>
                    </div>

                    <hr className="border-slate-200 dark:border-slate-800" />

                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Placed Parts ({previewActiveSheet.parts.length})
                    </div>
                    <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
                      {previewActiveSheet.parts.map((inst) => {
                        const isSelected = selectedInstanceId === inst.instanceId;
                        const conflict = activeConflicts[inst.instanceId];
                        const hasConflict = Boolean(
                          conflict && (conflict.outOfBounds || conflict.overlappingIds.length > 0)
                        );
                        return (
                          <button
                            key={inst.instanceId}
                            type="button"
                            onMouseEnter={() => setHoveredPart(inst)}
                            onMouseLeave={() => setHoveredPart(null)}
                            onClick={() => setSelectedInstanceId(inst.instanceId)}
                            className={`w-full text-left px-2.5 py-1.5 rounded border text-xs transition-colors ${
                              hasConflict
                                ? 'border-red-400 bg-red-50/70 dark:bg-red-950/30'
                                : isSelected
                                  ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/50'
                                  : hoveredPart?.instanceId === inst.instanceId
                                    ? 'border-blue-400 bg-blue-50/40 dark:bg-blue-950/25'
                                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                            }`}
                          >
                            <div className="flex items-center justify-between font-medium text-slate-900 dark:text-slate-100">
                              <span className="truncate">
                                #{inst.part.sourceItemNo} {inst.part.partName}
                              </span>
                              <span className="font-mono text-[10px] ml-1 shrink-0 text-amber-600 dark:text-amber-400">
                                {inst.rotationDeg !== 0 ? `${inst.rotationDeg}°` : ''}
                              </span>
                            </div>
                            <div className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                              X:{Math.round(inst.x)} Y:{Math.round(inst.y)} ·{' '}
                              {Math.round(inst.placedWidth)}×{Math.round(inst.placedHeight)} mm
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {(selectedPart || hoveredPart) && (
                    <div className="p-3 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                      {(() => {
                        const target = hoveredPart ?? selectedPart!;
                        return (
                          <>
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              #{target.part.sourceItemNo} · {target.part.tagSystem} ({target.part.gauge})
                            </div>
                            <div className="text-slate-600 dark:text-slate-400">
                              {target.part.partName}
                            </div>
                            <div className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              Rot: {target.rotationDeg}° · Cut:{' '}
                              {Math.round(target.part.cutLengthMm)} mm · Wt:{' '}
                              {target.part.weightKg.toFixed(2)} kg
                            </div>
                          </>
                        );
                      })()}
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

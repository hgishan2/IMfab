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
  SlidersHorizontal,
  Square,
  Trash2,
  TrendingDown,
  Undo2,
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
import { buildPartMarkLines } from '../lib/strokeFont';
import {
  findFirstValidSpotOnSheet,
  isInstancePlacementValid,
  NestingResult,
  runSheetNesting,
  transformPlacedInstance,
  validateSheetPartPlacements,
} from '../lib/nesting';
import { computeCornerRequirements } from '../lib/unfolding';
import { NumericInput } from './NumericInput';
import { PartShapeTile } from './PartShapeTile';

interface SheetNestingTabProps {
  items: DuctItem[];
  settings: FabricationSettings;
  nesting?: NestingResult;
  removedParts?: NestedPartInstance[];
  isManualActive?: boolean;
  simpleMode?: boolean;
  onUpdateSettings: (next: FabricationSettings) => void;
  onCommitManualSheets?: (
    sheets: NestedSheet[],
    removedInstanceIds?: string[]
  ) => void;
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
  removedParts = [],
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

  const currentRemovedIds = useMemo(
    () => removedParts.map((p) => p.instanceId),
    [removedParts]
  );

  const cornerSummary = useMemo(
    () => computeCornerRequirements(items, settings),
    [items, settings]
  );

  const [gaugeFilter, setGaugeFilter] = useState<'ALL' | GaugeType | 'MIXED'>('ALL');
  const [selectedSheetId, setSelectedSheetId] = useState<string | null>(null);
  const [selectedInstanceId, setSelectedInstanceId] = useState<string | null>(null);
  const [hoveredPart, setHoveredPart] = useState<NestedPartInstance | null>(null);
  const [viewMode, setViewMode] = useState<'single' | 'grid'>(() =>
    settings.fittingDefaults?.defaultNestViewMode === 'single' ? 'single' : 'grid'
  );
  const [actionNotice, setActionNotice] = useState<{
    type: 'warn' | 'info';
    text: string;
  } | null>(null);
  const [showParams, setShowParams] = useState<boolean>(false);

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
    const tol = Math.max(0, settings.fittingDefaults?.manualSnapToleranceMm ?? 6);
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

    const minX = margin;
    const minY = margin;
    const maxX = Math.max(margin, sheet.sheetLengthMm - margin - inst.placedWidth);
    const maxY = Math.max(margin, sheet.sheetWidthMm - margin - inst.placedHeight);
    x = Math.max(minX, Math.min(maxX, x));
    y = Math.max(minY, Math.min(maxY, y));

    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
  };

  /**
   * Resolves the closest valid non-overlapping, gap-respecting position along a drag/move step.
   */
  const resolveNonOverlappingMove = (
    sheet: NestedSheet,
    orig: NestedPartInstance,
    curX: number,
    curY: number,
    candX: number,
    candY: number
  ): { x: number; y: number; blocked: boolean } => {
    const margin = settings.sheetMarginMm;
    const kerf = settings.partKerfMm;
    const maxX = Math.max(margin, sheet.sheetLengthMm - margin - orig.placedWidth);
    const maxY = Math.max(margin, sheet.sheetWidthMm - margin - orig.placedHeight);
    const tx = Number(Math.max(margin, Math.min(maxX, candX)).toFixed(1));
    const ty = Number(Math.max(margin, Math.min(maxY, candY)).toFixed(1));

    const direct = isInstancePlacementValid(
      sheet,
      orig.part,
      orig.instanceId,
      tx,
      ty,
      orig.rotationDeg,
      margin,
      kerf
    );
    if (direct.valid) {
      return { x: tx, y: ty, blocked: false };
    }

    // Try axis-sliding so dragged part glides cleanly along neighbor edges
    const slideX = isInstancePlacementValid(
      sheet,
      orig.part,
      orig.instanceId,
      tx,
      curY,
      orig.rotationDeg,
      margin,
      kerf
    );
    if (slideX.valid) {
      return { x: tx, y: curY, blocked: true };
    }

    const slideY = isInstancePlacementValid(
      sheet,
      orig.part,
      orig.instanceId,
      curX,
      ty,
      orig.rotationDeg,
      margin,
      kerf
    );
    if (slideY.valid) {
      return { x: curX, y: ty, blocked: true };
    }

    // Binary interpolation up to the exact kerf cushion from cur -> target
    const curValid = isInstancePlacementValid(
      sheet,
      orig.part,
      orig.instanceId,
      curX,
      curY,
      orig.rotationDeg,
      margin,
      kerf
    ).valid;

    if (curValid) {
      let lo = 0;
      let hi = 1;
      let bestX = curX;
      let bestY = curY;
      for (let iter = 0; iter < 5; iter++) {
        const mid = (lo + hi) * 0.5;
        const mx = Number((curX + (tx - curX) * mid).toFixed(1));
        const my = Number((curY + (ty - curY) * mid).toFixed(1));
        if (
          isInstancePlacementValid(
            sheet,
            orig.part,
            orig.instanceId,
            mx,
            my,
            orig.rotationDeg,
            margin,
            kerf
          ).valid
        ) {
          lo = mid;
          bestX = mx;
          bestY = my;
        } else {
          hi = mid;
        }
      }
      return { x: bestX, y: bestY, blocked: true };
    }

    return { x: curX, y: curY, blocked: true };
  };

  /**
   * Validates and resolves rotation around center (or nearest collision-free clearance pocket nearby).
   */
  const resolveNonOverlappingRotation = (
    sheet: NestedSheet,
    orig: NestedPartInstance,
    centerMm: { x: number; y: number },
    targetRotDeg: number
  ): { valid: boolean; x: number; y: number; rotDeg: number; reason?: 'bounds' | 'overlap' } => {
    const margin = settings.sheetMarginMm;
    const kerf = settings.partKerfMm;
    const nextRot = Number((((targetRotDeg % 360) + 360) % 360).toFixed(1));
    const rotated = transformPlacedInstance(
      orig.part,
      orig.instanceId,
      orig.x,
      orig.y,
      nextRot
    );

    const usableW = sheet.sheetLengthMm - margin * 2;
    const usableH = sheet.sheetWidthMm - margin * 2;
    if (rotated.placedWidth > usableW + 0.01 || rotated.placedHeight > usableH + 0.01) {
      return { valid: false, x: orig.x, y: orig.y, rotDeg: orig.rotationDeg, reason: 'bounds' };
    }

    const candX = Number(
      Math.max(
        margin,
        Math.min(sheet.sheetLengthMm - margin - rotated.placedWidth, centerMm.x - rotated.placedWidth / 2)
      ).toFixed(1)
    );
    const candY = Number(
      Math.max(
        margin,
        Math.min(sheet.sheetWidthMm - margin - rotated.placedHeight, centerMm.y - rotated.placedHeight / 2)
      ).toFixed(1)
    );

    const direct = isInstancePlacementValid(
      sheet,
      orig.part,
      orig.instanceId,
      candX,
      candY,
      nextRot,
      margin,
      kerf
    );
    if (direct.valid) {
      return { valid: true, x: candX, y: candY, rotDeg: nextRot };
    }

    const nearby = findFirstValidSpotOnSheet(
      sheet,
      orig.part,
      orig.instanceId,
      nextRot,
      margin,
      kerf,
      {
        preferredAnchor: { x: candX, y: candY },
        allowFallbackRotations: false,
        maxOffsetFromAnchor: Math.max(95, kerf + 60),
      }
    );
    if (nearby) {
      return { valid: true, x: nearby.x, y: nearby.y, rotDeg: nearby.rotationDeg };
    }

    return { valid: false, x: orig.x, y: orig.y, rotDeg: orig.rotationDeg, reason: 'overlap' };
  };

  const commitUpdatedInstance = (
    sheetId: string,
    instanceId: string,
    nextX: number,
    nextY: number,
    nextRot: number
  ): boolean => {
    if (!onCommitManualSheets) return false;
    const targetSheet = nesting.sheets.find((sh) => sh.sheetId === sheetId);
    const orig = targetSheet?.parts.find((p) => p.instanceId === instanceId);
    if (!targetSheet || !orig) return false;

    const normalizedRot = Number((((nextRot % 360) + 360) % 360).toFixed(1));
    const margin = settings.sheetMarginMm;
    const kerf = settings.partKerfMm;

    const rotated = transformPlacedInstance(
      orig.part,
      orig.instanceId,
      nextX,
      nextY,
      normalizedRot
    );
    const clampedX = Number(
      Math.max(
        margin,
        Math.min(Math.max(margin, targetSheet.sheetLengthMm - margin - rotated.placedWidth), nextX)
      ).toFixed(1)
    );
    const clampedY = Number(
      Math.max(
        margin,
        Math.min(Math.max(margin, targetSheet.sheetWidthMm - margin - rotated.placedHeight), nextY)
      ).toFixed(1)
    );

    const check = isInstancePlacementValid(
      targetSheet,
      orig.part,
      instanceId,
      clampedX,
      clampedY,
      normalizedRot,
      margin,
      kerf
    );
    if (!check.valid) {
      setActionNotice({
        type: 'warn',
        text:
          check.reason === 'bounds'
            ? `Blocked: exceeds usable sheet bounds (${margin} mm edge margin).`
            : `Blocked: cannot overlap another part or violate ${kerf} mm gap.`,
      });
      return false;
    }

    setActionNotice(null);
    const nextSheets = nesting.sheets.map((sh) => {
      if (sh.sheetId !== sheetId) return sh;
      return {
        ...sh,
        parts: sh.parts.map((inst) =>
          inst.instanceId === instanceId
            ? transformPlacedInstance(inst.part, inst.instanceId, clampedX, clampedY, normalizedRot)
            : inst
        ),
      };
    });
    onCommitManualSheets(nextSheets, currentRemovedIds);
    return true;
  };

  const applyAngleAroundCenter = (targetDeg: number) => {
    if (!activeSheet || !selectedPart) return;
    const res = resolveNonOverlappingRotation(
      activeSheet,
      selectedPart,
      {
        x: selectedPart.x + selectedPart.placedWidth / 2,
        y: selectedPart.y + selectedPart.placedHeight / 2,
      },
      targetDeg
    );
    if (!res.valid) {
      setActionNotice({
        type: 'warn',
        text:
          res.reason === 'bounds'
            ? `Cannot rotate to ${Math.round(targetDeg)}°: part would exceed sheet bounds.`
            : `Rotation blocked: no collision-free clearance (${settings.partKerfMm} mm gap) nearby.`,
      });
      return;
    }
    commitUpdatedInstance(
      activeSheet.sheetId,
      selectedPart.instanceId,
      res.x,
      res.y,
      res.rotDeg
    );
  };

  const handleRotateSelected = (deltaDeg: number) => {
    if (!selectedPart) return;
    applyAngleAroundCenter(selectedPart.rotationDeg + deltaDeg);
  };

  const handleRemovePartInstance = (sheetId: string, instanceId: string) => {
    if (!onCommitManualSheets) return;
    const srcSheet = nesting.sheets.find((sh) => sh.sheetId === sheetId);
    const removedInst = srcSheet?.parts.find((p) => p.instanceId === instanceId);
    if (!srcSheet || !removedInst) return;

    const remainingPartsOnSheet = srcSheet.parts.filter(
      (p) => p.instanceId !== instanceId
    );
    const nextSheets = nesting.sheets
      .map((sh) =>
        sh.sheetId === sheetId
          ? { ...sh, parts: remainingPartsOnSheet }
          : sh
      )
      .filter((sh) => sh.parts.length > 0 || sh.oversizedParts.length > 0);

    const nextRemovedIds = Array.from(new Set([...currentRemovedIds, instanceId]));
    onCommitManualSheets(nextSheets, nextRemovedIds);

    if (selectedInstanceId === instanceId) {
      setSelectedInstanceId(remainingPartsOnSheet[0]?.instanceId ?? null);
    }
    if (hoveredPart?.instanceId === instanceId) {
      setHoveredPart(null);
    }
    setActionNotice({
      type: 'info',
      text: `Removed #${removedInst.part.sourceItemNo} ${removedInst.part.partName} from ${sheetId}. Utilization recalculated.`,
    });
  };

  const handleRestoreRemovedPart = (instanceId: string, forceNewSheet = false) => {
    if (!onCommitManualSheets) return;
    const inst = removedParts.find((r) => r.instanceId === instanceId);
    if (!inst) return;

    const margin = settings.sheetMarginMm;
    const kerf = settings.partKerfMm;
    const nextRemovedIds = currentRemovedIds.filter((id) => id !== instanceId);

    const buildBlankSheet = (idx: number): NestedSheet => ({
      sheetIndex: idx,
      sheetId: `SH-${String(idx).padStart(2, '0')}-${inst.part.gauge}`,
      gauge: inst.part.gauge,
      sheetWidthMm: settings.sheetWidthMm,
      sheetLengthMm: settings.sheetLengthMm,
      parts: [],
      usedAreaMm2: 0,
      grossSheetAreaMm2: settings.sheetWidthMm * settings.sheetLengthMm,
      utilizationPct: 0,
      scrapPct: 100,
      totalWeightKg: 0,
      oversizedParts: [],
    });

    if (!forceNewSheet && nesting.sheets.length > 0) {
      if (viewMode === 'single' && activeSheet) {
        if (
          settings.groupByGauge &&
          activeSheet.gauge !== 'MIXED' &&
          activeSheet.gauge !== inst.part.gauge
        ) {
          setActionNotice({
            type: 'warn',
            text: `Cannot place #${inst.part.sourceItemNo} (${inst.part.gauge}) onto ${activeSheet.sheetId} (${activeSheet.gauge}) while "Group sheets by Gauge" is active. Uncheck gauge grouping, switch sheets, or use "+New".`,
          });
          return;
        }
        const spot = findFirstValidSpotOnSheet(
          activeSheet,
          inst.part,
          inst.instanceId,
          inst.rotationDeg,
          margin,
          kerf,
          { allowFallbackRotations: true }
        );
        if (!spot) {
          setActionNotice({
            type: 'warn',
            text: `No collision-free space on ${activeSheet.sheetId} with ${kerf} mm gap. Move parts to clear space, switch sheets, or click "+New".`,
          });
          return;
        }
        const placed = transformPlacedInstance(
          inst.part,
          inst.instanceId,
          spot.x,
          spot.y,
          spot.rotationDeg
        );
        const nextSheets = nesting.sheets.map((sh) =>
          sh.sheetId === activeSheet.sheetId
            ? { ...sh, parts: [...sh.parts, placed] }
            : sh
        );
        onCommitManualSheets(nextSheets, nextRemovedIds);
        setSelectedSheetId(activeSheet.sheetId);
        setSelectedInstanceId(inst.instanceId);
        setActionNotice({
          type: 'info',
          text: `Placed #${inst.part.sourceItemNo} ${inst.part.partName} onto ${activeSheet.sheetId} (X:${Math.round(spot.x)}, Y:${Math.round(spot.y)}).`,
        });
        return;
      }

      const candidateSheets: NestedSheet[] = [];
      if (activeSheet) candidateSheets.push(activeSheet);
      for (const sh of nesting.sheets) {
        if (sh.sheetId !== activeSheet?.sheetId) candidateSheets.push(sh);
      }

      for (const targetSheet of candidateSheets) {
        if (
          settings.groupByGauge &&
          targetSheet.gauge !== 'MIXED' &&
          targetSheet.gauge !== inst.part.gauge
        ) {
          continue;
        }
        const spot = findFirstValidSpotOnSheet(
          targetSheet,
          inst.part,
          inst.instanceId,
          inst.rotationDeg,
          margin,
          kerf,
          { allowFallbackRotations: true }
        );
        if (spot) {
          const placed = transformPlacedInstance(
            inst.part,
            inst.instanceId,
            spot.x,
            spot.y,
            spot.rotationDeg
          );
          const nextSheets = nesting.sheets.map((sh) =>
            sh.sheetId === targetSheet.sheetId
              ? { ...sh, parts: [...sh.parts, placed] }
              : sh
          );
          onCommitManualSheets(nextSheets, nextRemovedIds);
          setSelectedSheetId(targetSheet.sheetId);
          setSelectedInstanceId(inst.instanceId);
          setActionNotice({
            type: 'info',
            text: `Placed #${inst.part.sourceItemNo} ${inst.part.partName} onto ${targetSheet.sheetId}.`,
          });
          return;
        }
      }
    }

    // Place onto a brand-new sheet
    const blankSheet = buildBlankSheet(nesting.sheets.length + 1);
    const blankSpot = findFirstValidSpotOnSheet(
      blankSheet,
      inst.part,
      inst.instanceId,
      inst.rotationDeg,
      margin,
      kerf,
      { allowFallbackRotations: true }
    );
    if (!blankSpot) {
      setActionNotice({
        type: 'warn',
        text: `Cannot restore #${inst.part.sourceItemNo}: blank exceeds current stock sheet usable bed.`,
      });
      return;
    }

    const placed = transformPlacedInstance(
      inst.part,
      inst.instanceId,
      blankSpot.x,
      blankSpot.y,
      blankSpot.rotationDeg
    );
    blankSheet.parts = [placed];
    const nextSheets = [...nesting.sheets, blankSheet];
    onCommitManualSheets(nextSheets, nextRemovedIds);
    setSelectedSheetId(blankSheet.sheetId);
    setSelectedInstanceId(inst.instanceId);
    setActionNotice({
      type: 'info',
      text: `Restored #${inst.part.sourceItemNo} ${inst.part.partName} onto new sheet ${blankSheet.sheetId}.`,
    });
  };

  const handleRestoreAllRemovedParts = () => {
    if (!onCommitManualSheets || removedParts.length === 0) return;
    const margin = settings.sheetMarginMm;
    const kerf = settings.partKerfMm;
    const workingSheets: NestedSheet[] = nesting.sheets.map((sh) => ({
      ...sh,
      parts: [...sh.parts],
    }));

    const sortedRemoved = [...removedParts].sort(
      (a, b) => b.part.grossAreaMm2 - a.part.grossAreaMm2
    );
    const stillRemoved: string[] = [];

    for (const inst of sortedRemoved) {
      let placedOk = false;
      for (const sh of workingSheets) {
        if (
          settings.groupByGauge &&
          sh.gauge !== 'MIXED' &&
          sh.gauge !== inst.part.gauge
        ) {
          continue;
        }
        const spot = findFirstValidSpotOnSheet(
          sh,
          inst.part,
          inst.instanceId,
          inst.rotationDeg,
          margin,
          kerf,
          { allowFallbackRotations: true }
        );
        if (spot) {
          sh.parts.push(
            transformPlacedInstance(
              inst.part,
              inst.instanceId,
              spot.x,
              spot.y,
              spot.rotationDeg
            )
          );
          placedOk = true;
          break;
        }
      }

      if (!placedOk) {
        const blank: NestedSheet = {
          sheetIndex: workingSheets.length + 1,
          sheetId: `SH-${String(workingSheets.length + 1).padStart(2, '0')}-${inst.part.gauge}`,
          gauge: inst.part.gauge,
          sheetWidthMm: settings.sheetWidthMm,
          sheetLengthMm: settings.sheetLengthMm,
          parts: [],
          usedAreaMm2: 0,
          grossSheetAreaMm2: settings.sheetWidthMm * settings.sheetLengthMm,
          utilizationPct: 0,
          scrapPct: 100,
          totalWeightKg: 0,
          oversizedParts: [],
        };
        const spot = findFirstValidSpotOnSheet(
          blank,
          inst.part,
          inst.instanceId,
          inst.rotationDeg,
          margin,
          kerf,
          { allowFallbackRotations: true }
        );
        if (spot) {
          blank.parts.push(
            transformPlacedInstance(
              inst.part,
              inst.instanceId,
              spot.x,
              spot.y,
              spot.rotationDeg
            )
          );
          workingSheets.push(blank);
          placedOk = true;
        }
      }

      if (!placedOk) {
        stillRemoved.push(inst.instanceId);
      }
    }

    onCommitManualSheets(workingSheets, stillRemoved);
    setActionNotice({
      type: stillRemoved.length > 0 ? 'warn' : 'info',
      text:
        stillRemoved.length > 0
          ? `Restored ${sortedRemoved.length - stillRemoved.length} part(s); ${stillRemoved.length} oversized part(s) exceed stock dimensions.`
          : `Restored all ${sortedRemoved.length} removed part(s) without overlaps.`,
    });
  };

  const handleMovePartToSheet = (
    fromSheetId: string,
    instanceId: string,
    targetValue: string
  ) => {
    if (!onCommitManualSheets) return;
    if (targetValue === fromSheetId) return;

    const srcSheet = nesting.sheets.find((sh) => sh.sheetId === fromSheetId);
    const inst = srcSheet?.parts.find((p) => p.instanceId === instanceId);
    if (!srcSheet || !inst) return;

    const margin = settings.sheetMarginMm;
    const kerf = settings.partKerfMm;

    if (targetValue === '__NEW__') {
      const withoutPart = nesting.sheets
        .map((sh) =>
          sh.sheetId === fromSheetId
            ? { ...sh, parts: sh.parts.filter((p) => p.instanceId !== instanceId) }
            : sh
        )
        .filter((sh) => sh.parts.length > 0 || sh.oversizedParts.length > 0);

      const newSheet: NestedSheet = {
        sheetIndex: withoutPart.length + 1,
        sheetId: `SH-${String(withoutPart.length + 1).padStart(2, '0')}-${inst.part.gauge}`,
        gauge: inst.part.gauge,
        sheetWidthMm: srcSheet.sheetWidthMm,
        sheetLengthMm: srcSheet.sheetLengthMm,
        parts: [],
        usedAreaMm2: 0,
        grossSheetAreaMm2: srcSheet.grossSheetAreaMm2,
        utilizationPct: 0,
        scrapPct: 100,
        totalWeightKg: 0,
        oversizedParts: [],
      };
      const spot = findFirstValidSpotOnSheet(
        newSheet,
        inst.part,
        inst.instanceId,
        inst.rotationDeg,
        margin,
        kerf,
        { allowFallbackRotations: true }
      );
      if (!spot) {
        setActionNotice({
          type: 'warn',
          text: `Cannot place #${inst.part.sourceItemNo} on a new sheet: exceeds usable sheet bed.`,
        });
        return;
      }
      newSheet.parts = [
        transformPlacedInstance(
          inst.part,
          inst.instanceId,
          spot.x,
          spot.y,
          spot.rotationDeg
        ),
      ];
      const updated = [...withoutPart, newSheet];
      onCommitManualSheets(updated, currentRemovedIds);
      setSelectedSheetId(newSheet.sheetId);
      setSelectedInstanceId(inst.instanceId);
      setActionNotice({
        type: 'info',
        text: `Moved #${inst.part.sourceItemNo} ${inst.part.partName} to new sheet.`,
      });
      return;
    }

    const targetSheet = nesting.sheets.find((sh) => sh.sheetId === targetValue);
    if (!targetSheet) return;

    const spot = findFirstValidSpotOnSheet(
      targetSheet,
      inst.part,
      inst.instanceId,
      inst.rotationDeg,
      margin,
      kerf,
      { allowFallbackRotations: true }
    );
    if (!spot) {
      setActionNotice({
        type: 'warn',
        text: `Cannot move to ${targetSheet.sheetId}: no collision-free space with ${kerf} mm gap. Try "+ New Sheet".`,
      });
      return;
    }

    const placedOnTarget = transformPlacedInstance(
      inst.part,
      inst.instanceId,
      spot.x,
      spot.y,
      spot.rotationDeg
    );

    const updated = nesting.sheets
      .map((sh) => {
        if (sh.sheetId === fromSheetId) {
          return {
            ...sh,
            parts: sh.parts.filter((p) => p.instanceId !== instanceId),
          };
        }
        if (sh.sheetId === targetValue) {
          return {
            ...sh,
            parts: [...sh.parts, placedOnTarget],
          };
        }
        return sh;
      })
      .filter((sh) => sh.parts.length > 0 || sh.oversizedParts.length > 0);

    onCommitManualSheets(updated, currentRemovedIds);
    setSelectedSheetId(targetValue);
    setSelectedInstanceId(inst.instanceId);
    setActionNotice({
      type: 'info',
      text: `Moved #${inst.part.sourceItemNo} ${inst.part.partName} → ${targetSheet.sheetId} (X:${Math.round(spot.x)}, Y:${Math.round(spot.y)}).`,
    });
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
      } else if (
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown'
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 1 : 10;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        const moved = resolveNonOverlappingMove(
          activeSheet,
          selectedPart,
          selectedPart.x,
          selectedPart.y,
          selectedPart.x + dx,
          selectedPart.y + dy
        );
        if (moved.x === selectedPart.x && moved.y === selectedPart.y && moved.blocked) {
          setActionNotice({
            type: 'warn',
            text: `Nudge blocked: parts cannot overlap or breach ${settings.partKerfMm} mm gap.`,
          });
          return;
        }
        commitUpdatedInstance(
          activeSheet.sheetId,
          selectedPart.instanceId,
          moved.x,
          moved.y,
          selectedPart.rotationDeg
        );
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        handleRemovePartInstance(activeSheet.sheetId, selectedPart.instanceId);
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
                    const rawDeg = dragPart.startRotDeg - deltaMouseDeg;
                    const snappedDeg = e.shiftKey
                      ? Math.round(rawDeg / 15) * 15
                      : Math.round(rawDeg * 2) / 2;

                    const res = resolveNonOverlappingRotation(
                      activeSheet,
                      orig,
                      dragPart.centerMm,
                      snappedDeg
                    );
                    if (!res.valid) {
                      setActionNotice({
                        type: 'warn',
                        text:
                          res.reason === 'bounds'
                            ? `Rotation blocked: exceeds usable sheet margin.`
                            : `Rotation blocked: cannot overlap adjacent part (${settings.partKerfMm} mm gap).`,
                      });
                      return;
                    }
                    setActionNotice(null);
                    const moved =
                      dragPart.moved || Math.abs(res.rotDeg - dragPart.startRotDeg) >= 0.5;
                    setDragPart((prev) =>
                      prev
                        ? {
                            ...prev,
                            currentX: res.x,
                            currentY: res.y,
                            currentRotDeg: res.rotDeg,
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

                  const resolved = resolveNonOverlappingMove(
                    activeSheet,
                    orig,
                    dragPart.currentX,
                    dragPart.currentY,
                    snapped.x,
                    snapped.y
                  );
                  if (resolved.blocked) {
                    setActionNotice({
                      type: 'warn',
                      text: `Blocked: parts cannot overlap or go closer than ${settings.partKerfMm} mm gap.`,
                    });
                  } else {
                    setActionNotice(null);
                  }
                  const moved =
                    dragPart.moved ||
                    Math.hypot(resolved.x - dragPart.startPartX, resolved.y - dragPart.startPartY) > 0.5;
                  setDragPart((prev) =>
                    prev
                      ? {
                          ...prev,
                          currentX: resolved.x,
                          currentY: resolved.y,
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
        style={
          interactive
            ? {
                minHeight: '300px',
              }
            : undefined
        }
        className={`w-full block select-none ${
          interactive
            ? `lg:flex-1 lg:min-h-[260px] lg:h-full ${
                dragPart || panning ? 'cursor-grabbing' : 'cursor-grab'
              }`
            : 'h-48'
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

              {/* Flange / Collar Slit Cuts */}
              {(inst.transformedCutSegments ?? []).map((seg) => (
                <line
                  key={`${inst.instanceId}-${seg.id}`}
                  x1={seg.p1.x}
                  y1={seg.p1.y}
                  x2={seg.p2.x}
                  y2={seg.p2.y}
                  stroke="#22d3ee"
                  strokeWidth={2.5}
                  strokeLinecap="round"
                />
              ))}

              {/* Part Label: TAG / Fitting Type / Size (matches laser engraving) */}
              {(() => {
                const mark = buildPartMarkLines(
                  inst.part,
                  inst.placedWidth,
                  inst.placedHeight
                );
                const mfg = settings.manufacturer;
                const engraveOn = settings.fittingDefaults?.cncIncludeLaserEngrave ?? true;
                const mfgNameText =
                  engraveOn && (mfg?.includeNameInEngraving ?? true)
                    ? (mfg?.name || 'IMfab').trim().toUpperCase()
                    : '';
                const mfgLogoOn = engraveOn && (mfg?.includeLogoMarkInEngraving ?? true);
                const showMfgLine = labelFit > 205 && (mfgLogoOn || Boolean(mfgNameText));
                const showThreeLines = labelFit > 175;
                const showTwoLines = labelFit > 125;
                return (
                  <>
                    {showMfgLine && (
                      <text
                        x={cx}
                        y={cy - fontSize * 1.9}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fill="#f0abfc"
                        fontSize={fontSize * 0.64}
                        fontFamily="JetBrains Mono"
                        fontWeight="700"
                      >
                        {mfgLogoOn ? '◆ ' : ''}
                        {mfgNameText}
                      </text>
                    )}
                    {labelFit > 65 && (
                      <text
                        x={cx}
                        y={
                          cy -
                          (showThreeLines
                            ? fontSize * 0.95
                            : showTwoLines
                              ? fontSize * 0.5
                              : 0)
                        }
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fill="#f8fafc"
                        fontSize={fontSize}
                        fontFamily="JetBrains Mono"
                        fontWeight="600"
                      >
                        {mark.tagLine}
                        {inst.rotationDeg !== 0 ? ` (${inst.rotationDeg}°)` : ''}
                      </text>
                    )}
                    {showThreeLines && (
                      <text
                        x={cx}
                        y={cy + fontSize * 0.05}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fill="#e879f9"
                        fontSize={fontSize * 0.72}
                        fontFamily="JetBrains Mono"
                        fontWeight="600"
                      >
                        {mark.typeLine}
                      </text>
                    )}
                    {showTwoLines && (
                      <text
                        x={cx}
                        y={cy + (showThreeLines ? fontSize * 1.0 : fontSize * 0.78)}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fill={hasConflict ? '#fecaca' : '#94a3b8'}
                        fontSize={fontSize * 0.76}
                        fontFamily="JetBrains Mono"
                      >
                        {showThreeLines
                          ? mark.sizeLine
                          : `${mark.typeLine} · ${mark.sizeLine}`}
                      </text>
                    )}
                  </>
                );
              })()}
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
    <div className="space-y-2.5 lg:space-y-0 lg:h-full lg:flex lg:flex-col lg:gap-2 lg:min-h-0">
      {/* 1. TOP VIEWPORT: Interactive Nesting Sheet Viewer (Default: All Sheets) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden lg:flex-1 lg:min-h-0 lg:flex lg:flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 shrink-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex flex-wrap items-center gap-1 p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-md">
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
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                    gaugeFilter === g
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {g === 'ALL' ? 'All Gauges' : g}
                </button>
              ))}
            </div>

            <span className="hidden lg:inline text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {nesting.totalSheets} sheet{nesting.totalSheets === 1 ? '' : 's'} ·{' '}
              <span className="text-blue-600 dark:text-blue-400 font-semibold">
                {nesting.overallUtilizationPct.toFixed(1)}% Util
              </span>{' '}
              · {nesting.scrapPct.toFixed(1)}% Scrap
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isManualActive && onResetAutoNest && (
              <button
                type="button"
                onClick={() => {
                  onResetAutoNest();
                  setSelectedInstanceId(null);
                  setActionNotice(null);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Auto-Nest
              </button>
            )}

            {/* All Sheets vs Single Sheet Toggle (All Sheets first) */}
            <div className="flex items-center p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-md">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  viewMode === 'grid'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                All Sheets ({visibleSheets.length})
              </button>
              <button
                type="button"
                onClick={() => setViewMode('single')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  viewMode === 'single'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Square className="w-3.5 h-3.5" />
                Single Sheet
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

            <button
              type="button"
              onClick={() => setShowParams((s) => !s)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                showParams
                  ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Stock &amp; Gap
            </button>

            <button
              type="button"
              onClick={simpleMode && onGoToQuote ? onGoToQuote : onGoToExport}
              className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              {simpleMode ? 'Build Quotation' : 'Export DXF & G-Code'}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Removed Parts Queue Bar when in All Sheets grid view */}
        {viewMode === 'grid' && removedParts.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-amber-200 dark:border-amber-800/80 bg-amber-50/75 dark:bg-amber-950/35 text-xs">
            <div className="flex flex-col gap-1.5 min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-semibold text-amber-800 dark:text-amber-300 whitespace-nowrap">
                  Removed Parts ({removedParts.length})
                </span>
                <span className="text-[11px] text-slate-600 dark:text-slate-300">
                  Open any target sheet below, then click a tile to place it onto that sheet.
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {removedParts.slice(0, 12).map((rp) => {
                  const shortName = rp.part.partName.split('(')[0].trim();
                  return (
                    <div
                      key={rp.instanceId}
                      title={`#${rp.part.sourceItemNo} ${rp.part.partName} — ${Math.round(rp.part.bboxWidth)}×${Math.round(rp.part.bboxHeight)} mm (${rp.part.gauge})`}
                      className="flex items-center gap-1.5 pr-2 pl-1 py-1 rounded-md bg-white/85 dark:bg-slate-900 border border-amber-300/80 dark:border-amber-800/90 shadow-xs"
                    >
                      <PartShapeTile
                        contour={rp.part.outerContour}
                        holes={rp.part.innerHoles}
                        bendLines={rp.part.bendLines}
                        cutSegments={rp.part.cutSegments}
                        variant="removed"
                        className="w-10 h-8"
                      />
                      <div className="min-w-0 max-w-28 leading-tight">
                        <div className="font-mono text-[10px] font-semibold text-amber-700 dark:text-amber-300 tabular-nums">
                          #{rp.part.sourceItemNo}
                        </div>
                        <div className="text-[10px] text-slate-700 dark:text-slate-200 truncate">
                          {shortName}
                        </div>
                        <div className="font-mono text-[9px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {Math.round(rp.part.bboxWidth)}×{Math.round(rp.part.bboxHeight)}
                        </div>
                      </div>
                    </div>
                  );
                })}
                {removedParts.length > 12 && (
                  <span className="px-2 py-1 rounded-md border border-dashed border-amber-400/80 dark:border-amber-700 text-[11px] font-mono text-amber-700 dark:text-amber-300">
                    +{removedParts.length - 12} more
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={handleRestoreAllRemovedParts}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold whitespace-nowrap shrink-0 self-start sm:self-center"
            >
              <Undo2 className="w-3 h-3" />
              Auto-Place All
            </button>
          </div>
        )}

        {visibleSheets.length === 0 ? (
          <div className="py-12 px-6 text-center space-y-3">
            <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
              {removedParts.length > 0
                ? 'All parts have been removed from the active nesting sheets.'
                : 'No nested sheets available for the selected gauge filter.'}
            </p>
            {removedParts.length > 0 && (
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={handleRestoreAllRemovedParts}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  Restore All Removed ({removedParts.length})
                </button>
                {onResetAutoNest && (
                  <button
                    type="button"
                    onClick={onResetAutoNest}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset Auto-Nest
                  </button>
                )}
              </div>
            )}
          </div>
        ) : viewMode === 'grid' ? (
          <div className="p-3 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 bg-slate-50 dark:bg-slate-950 lg:flex-1 lg:min-h-0 lg:overflow-y-auto content-start">
            {visibleSheets.map((sh) => (
              <div
                key={sh.sheetId}
                onClick={() => {
                  setSelectedSheetId(sh.sheetId);
                  setSelectedInstanceId(null);
                  setViewMode('single');
                  setActionNotice(null);
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                }}
                className="cursor-pointer rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-950 hover:border-blue-500 transition-colors group"
              >
                {renderSheetSvg(sh, false)}
                <div className="flex items-center justify-between px-3 py-2 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 text-xs font-mono tabular-nums">
                  <span className="font-semibold text-slate-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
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
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="flex items-center gap-1.5 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <LayoutGrid className="w-3 h-3" />
                  All Sheets
                </button>
                <Layers className="w-3.5 h-3.5 text-slate-400 shrink-0 ml-1" />
                {visibleSheets.map((sh) => {
                  const isSelected = activeSheet?.sheetId === sh.sheetId;
                  return (
                    <button
                      key={sh.sheetId}
                      type="button"
                      onClick={() => {
                        setSelectedSheetId(sh.sheetId);
                        setSelectedInstanceId(null);
                        setActionNotice(null);
                        setZoom(1);
                        setPan({ x: 0, y: 0 });
                      }}
                      className={`px-2.5 py-1 text-xs font-mono tabular-nums rounded-md border whitespace-nowrap shrink-0 transition-colors ${
                        isSelected
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-400'
                      }`}
                    >
                      {sh.sheetId} · {sh.parts.length}p · {sh.utilizationPct}%
                    </button>
                  );
                })}
              </div>

              {activeSheet && (
                <div className="text-xs font-mono flex items-center gap-2">
                  {activeConflictCount > 0 ? (
                    <>
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 font-semibold">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        {activeConflictCount} gap/margin violation(s)
                      </span>
                      {isManualActive && onResetAutoNest && (
                        <button
                          type="button"
                          onClick={() => {
                            onResetAutoNest();
                            setActionNotice(null);
                          }}
                          className="px-2 py-1 rounded border border-amber-400 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 hover:bg-amber-100"
                        >
                          Re-Nest Cleanly
                        </button>
                      )}
                    </>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      No overlap · {settings.partKerfMm}mm gap
                    </span>
                  )}
                </div>
              )}
            </div>

            {actionNotice && (
              <div
                className={`flex items-center justify-between gap-3 px-4 py-2 border-b text-xs ${
                  actionNotice.type === 'warn'
                    ? 'bg-amber-50/90 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/80 text-amber-900 dark:text-amber-200'
                    : 'bg-blue-50/80 dark:bg-blue-950/40 border-blue-200 dark:border-blue-900 text-blue-900 dark:text-blue-200'
                }`}
              >
                <span className="font-medium">{actionNotice.text}</span>
                <button
                  type="button"
                  onClick={() => setActionNotice(null)}
                  className="text-[11px] opacity-75 hover:opacity-100 shrink-0"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Selected Part Interactive Controls Bar */}
            {activeSheet && selectedPart && onCommitManualSheets && (
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2 bg-blue-50/70 dark:bg-blue-950/30 border-b border-blue-200 dark:border-blue-900 text-xs">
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
                      <NumericInput
                        min={0}
                        max={359.9}
                        step={1}
                        allowDecimal
                        aria-label="Selected part rotation degrees"
                        value={selectedPart.rotationDeg}
                        onValueChange={(val) => applyAngleAroundCenter(val)}
                        className="w-12 py-1 text-right bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none"
                      />
                      <span className="text-slate-400 pl-0.5">°</span>
                    </div>
                  </div>

                  {/* Direct X / Y coordinate inputs */}
                  <div className="flex items-center gap-1.5 font-mono tabular-nums">
                    <label className="text-slate-500 dark:text-slate-400">X:</label>
                    <NumericInput
                      min={0}
                      max={5000}
                      step={1}
                      value={Math.round(selectedPart.x)}
                      onValueChange={(val) =>
                        commitUpdatedInstance(
                          activeSheet.sheetId,
                          selectedPart.instanceId,
                          val,
                          selectedPart.y,
                          selectedPart.rotationDeg
                        )
                      }
                      aria-label="Selected part X mm"
                      className="w-16 px-1.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                    <label className="text-slate-500 dark:text-slate-400">Y:</label>
                    <NumericInput
                      min={0}
                      max={5000}
                      step={1}
                      value={Math.round(selectedPart.y)}
                      onValueChange={(val) =>
                        commitUpdatedInstance(
                          activeSheet.sheetId,
                          selectedPart.instanceId,
                          selectedPart.x,
                          val,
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
                    onChange={(e) =>
                      handleMovePartToSheet(
                        activeSheet.sheetId,
                        selectedPart.instanceId,
                        e.target.value
                      )
                    }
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
                    onClick={() =>
                      handleRemovePartInstance(
                        activeSheet.sheetId,
                        selectedPart.instanceId
                      )
                    }
                    title="Remove this part from sheet (Delete)"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-red-300 dark:border-red-800/80 bg-white dark:bg-slate-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 whitespace-nowrap"
                  >
                    <Trash2 className="w-3 h-3" />
                    Remove
                  </button>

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
              <div className="grid grid-cols-1 xl:grid-cols-12 lg:flex-1 lg:min-h-0 overflow-hidden">
                <div className="xl:col-span-9 bg-slate-950 flex flex-col lg:min-h-0 overflow-hidden">
                  {renderSheetSvg(previewActiveSheet, true)}

                  {/* Color Legend */}
                  <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-1.5 bg-slate-900 border-t border-slate-800 text-[11px] text-slate-300 font-mono shrink-0">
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
                        <span className="w-3 h-0.5 bg-cyan-400 inline-block" />
                        Slit Cut
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3 h-0.5 bg-red-500 inline-block" />
                        Margin / Gap Limit
                      </span>
                    </div>
                    <span className="text-slate-400">
                      Drag to move · Yellow knob to rotate · Del to remove · {settings.partKerfMm}mm gap enforced
                    </span>
                  </div>
                </div>

                {/* Right Part Placement & Click-to-Place Removed Parts Sidebar */}
                <div className="xl:col-span-3 border-t xl:border-t-0 xl:border-l border-slate-200 dark:border-slate-800 p-3 flex flex-col gap-3 lg:min-h-0 lg:overflow-y-auto">
                  <div className="space-y-2.5">
                    <div className="flex items-baseline justify-between">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {previewActiveSheet.sheetId}
                      </div>
                      <div className="text-xs font-mono tabular-nums text-blue-600 dark:text-blue-400 font-semibold">
                        {previewActiveSheet.utilizationPct}% Util · {previewActiveSheet.totalWeightKg} kg
                      </div>
                    </div>

                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Placed Parts ({previewActiveSheet.parts.length})
                    </div>
                    <div className="grid grid-cols-2 gap-2 max-h-80 overflow-y-auto pr-1">
                      {previewActiveSheet.parts.map((inst) => {
                        const isSelected = selectedInstanceId === inst.instanceId;
                        const conflict = activeConflicts[inst.instanceId];
                        const hasConflict = Boolean(
                          conflict && (conflict.outOfBounds || conflict.overlappingIds.length > 0)
                        );
                        const shortName = inst.part.partName.split('(')[0].trim();
                        return (
                          <div
                            key={inst.instanceId}
                            onMouseEnter={() => setHoveredPart(inst)}
                            onMouseLeave={() => setHoveredPart(null)}
                            onClick={() => setSelectedInstanceId(inst.instanceId)}
                            title={`#${inst.part.sourceItemNo} ${inst.part.partName}\nX:${Math.round(inst.x)} Y:${Math.round(inst.y)} · ${Math.round(inst.placedWidth)}×${Math.round(inst.placedHeight)} mm`}
                            className={`cursor-pointer p-1.5 rounded-md border text-xs transition-colors flex flex-col gap-1 ${
                              hasConflict
                                ? 'border-red-400 bg-red-50/75 dark:bg-red-950/30'
                                : isSelected
                                  ? 'border-blue-600 bg-blue-50/85 dark:bg-blue-950/50 ring-1 ring-blue-500/40'
                                  : hoveredPart?.instanceId === inst.instanceId
                                    ? 'border-blue-400 bg-blue-50/45 dark:bg-blue-950/25'
                                    : 'border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/50 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                            }`}
                          >
                            <div className="relative">
                              <PartShapeTile
                                contour={inst.transformedContour}
                                holes={inst.transformedHoles}
                                bendLines={inst.transformedBendLines}
                                cutSegments={inst.transformedCutSegments}
                                variant={hasConflict ? 'conflict' : isSelected ? 'selected' : 'placed'}
                                className="w-full h-14"
                              />
                              <span className="absolute top-1 left-1 px-1 py-0 rounded bg-slate-950/80 text-white font-mono text-[9px] font-semibold tabular-nums leading-tight">
                                #{inst.part.sourceItemNo}
                              </span>
                              {inst.rotationDeg !== 0 && (
                                <span className="absolute top-1 right-1 px-1 py-0 rounded bg-amber-500/90 text-slate-950 font-mono text-[9px] font-bold tabular-nums leading-tight">
                                  {inst.rotationDeg}°
                                </span>
                              )}
                            </div>
                            <div className="min-w-0 leading-tight">
                              <div className="text-[10px] font-medium text-slate-900 dark:text-slate-100 truncate">
                                {shortName}
                              </div>
                              <div className="font-mono tabular-nums text-[9px] text-slate-500 dark:text-slate-400 truncate">
                                {Math.round(inst.placedWidth)}×{Math.round(inst.placedHeight)} mm
                              </div>
                            </div>
                            {onCommitManualSheets && (
                              <div
                                className="flex items-center justify-between gap-1 pt-0.5 border-t border-slate-200/70 dark:border-slate-800/80"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <select
                                  aria-label={`Move ${inst.part.partName} to sheet`}
                                  value={previewActiveSheet.sheetId}
                                  onChange={(e) =>
                                    handleMovePartToSheet(
                                      previewActiveSheet.sheetId,
                                      inst.instanceId,
                                      e.target.value
                                    )
                                  }
                                  className="min-w-0 flex-1 px-1 py-0.5 text-[9px] font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
                                >
                                  {nesting.sheets.map((sh) => (
                                    <option key={sh.sheetId} value={sh.sheetId}>
                                      {sh.sheetId.split('-').slice(0, 2).join('-')}
                                    </option>
                                  ))}
                                  <option value="__NEW__">+ New</option>
                                </select>
                                <button
                                  type="button"
                                  title="Remove part from sheet"
                                  aria-label={`Remove ${inst.part.partName} from sheet`}
                                  onClick={() =>
                                    handleRemovePartInstance(
                                      previewActiveSheet.sheetId,
                                      inst.instanceId
                                    )
                                  }
                                  className="p-0.5 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 shrink-0"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {removedParts.length > 0 && (
                      <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                              Removed Parts ({removedParts.length})
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">
                              Click a tile to place onto {previewActiveSheet.sheetId}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={handleRestoreAllRemovedParts}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
                          >
                            <Undo2 className="w-3 h-3" />
                            Place All
                          </button>
                        </div>
                        <div className="grid grid-cols-2 gap-2 max-h-60 overflow-y-auto pr-1">
                          {removedParts.map((rp) => {
                            const shortName = rp.part.partName.split('(')[0].trim();
                            return (
                              <div
                                key={rp.instanceId}
                                role="button"
                                tabIndex={0}
                                onClick={() => handleRestoreRemovedPart(rp.instanceId, false)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    handleRestoreRemovedPart(rp.instanceId, false);
                                  }
                                }}
                                title={`Click to place #${rp.part.sourceItemNo} ${rp.part.partName} onto ${previewActiveSheet.sheetId}`}
                                className="cursor-pointer p-1.5 rounded-md border border-amber-300/80 dark:border-amber-800/80 bg-amber-50/60 dark:bg-amber-950/25 hover:border-blue-500 hover:bg-blue-50/70 dark:hover:bg-blue-950/35 text-[11px] transition-colors flex flex-col gap-1 group"
                              >
                                <div className="relative">
                                  <PartShapeTile
                                    contour={rp.part.outerContour}
                                    holes={rp.part.innerHoles}
                                    bendLines={rp.part.bendLines}
                                    cutSegments={rp.part.cutSegments}
                                    variant="removed"
                                    className="w-full h-12"
                                  />
                                  <span className="absolute top-1 left-1 px-1 py-0 rounded bg-amber-500/90 text-slate-950 font-mono text-[9px] font-bold tabular-nums leading-tight">
                                    #{rp.part.sourceItemNo}
                                  </span>
                                </div>
                                <div className="min-w-0 leading-tight">
                                  <div className="text-[10px] font-medium text-slate-800 dark:text-slate-100 group-hover:text-blue-700 dark:group-hover:text-blue-300 truncate">
                                    {shortName}
                                  </div>
                                  <div className="flex items-center justify-between gap-1 mt-0.5">
                                    <span className="font-mono tabular-nums text-[9px] text-slate-500 dark:text-slate-400 truncate">
                                      {Math.round(rp.part.bboxWidth)}×{Math.round(rp.part.bboxHeight)} · {rp.part.gauge}
                                    </span>
                                    <button
                                      type="button"
                                      title="Place onto a brand-new sheet instead"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleRestoreRemovedPart(rp.instanceId, true);
                                      }}
                                      className="px-1 py-0 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-mono text-[9px] whitespace-nowrap shrink-0"
                                    >
                                      +New
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {(selectedPart || hoveredPart) && (
                    <div className="p-2.5 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs space-y-0.5">
                      {(() => {
                        const target = hoveredPart ?? selectedPart!;
                        return (
                          <>
                            <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                              #{target.part.sourceItemNo} · {target.part.tagSystem} ({target.part.gauge})
                            </div>
                            <div className="text-slate-600 dark:text-slate-400 truncate">
                              {target.part.partName}
                            </div>
                            <div className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              Rot: {target.rotationDeg}° · Cut: {Math.round(target.part.cutLengthMm)} mm · Wt: {target.part.weightKg.toFixed(2)} kg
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

      {/* 2. COLLAPSIBLE NESTING PARAMETERS & UTILIZATION DRAWER (All Settings Preserved, Zero Scroll When Collapsed) */}
      {showParams && (
        <div className="shrink-0 max-h-72 overflow-y-auto space-y-2 pr-0.5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {simpleMode ? 'Sheet Stock & Clearance Settings' : '2D Sheet Nesting Parameters'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {simpleMode
                ? 'Select stock sheet size, cutting gap between parts, and gauge grouping.'
                : 'Stock sheet dimensions, gap between parts, edge trim margin, and rotation/gauge rules.'}
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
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

        {simpleMode ? (
          <div className="flex flex-wrap items-center gap-4 pt-1">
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
                className="min-w-48 px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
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
              <div className="inline-flex items-center gap-1">
                <NumericInput
                  min={300}
                  max={5000}
                  step={1}
                  aria-label="Sheet width mm"
                  value={settings.sheetWidthMm}
                  onValueChange={(val) =>
                    onUpdateSettings({ ...settings, sheetWidthMm: val })
                  }
                  className="w-18 px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <span className="text-xs text-slate-400">×</span>
                <NumericInput
                  min={300}
                  max={5000}
                  step={1}
                  aria-label="Sheet length mm"
                  value={settings.sheetLengthMm}
                  onValueChange={(val) =>
                    onUpdateSettings({ ...settings, sheetLengthMm: val })
                  }
                  className="w-18 px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Gap Between Parts (mm):
              </span>
              <NumericInput
                min={0}
                max={200}
                step={0.5}
                allowDecimal
                aria-label="Gap between nested parts in mm"
                value={settings.partKerfMm}
                onValueChange={(val) =>
                  onUpdateSettings({ ...settings, partKerfMm: val })
                }
                className="w-18 px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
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
                    className={`px-2 py-1 text-[11px] font-mono tabular-nums rounded border transition-colors ${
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
                  <NumericInput
                    min={300}
                    max={5000}
                    step={1}
                    aria-label="Custom sheet width mm"
                    value={settings.sheetWidthMm}
                    onValueChange={(val) =>
                      onUpdateSettings({
                        ...settings,
                        sheetWidthMm: val,
                      })
                    }
                    className="w-20 px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <span className="text-xs text-slate-400">×</span>
                  <NumericInput
                    min={300}
                    max={5000}
                    step={1}
                    aria-label="Custom sheet length mm"
                    value={settings.sheetLengthMm}
                    onValueChange={(val) =>
                      onUpdateSettings({
                        ...settings,
                        sheetLengthMm: val,
                      })
                    }
                    className="w-20 px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>

            {/* 2. Gap Between Parts / Kerf */}
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Gap Between Parts / Kerf (mm)
              </label>
              <div className="flex items-center gap-1.5">
                <NumericInput
                  min={0}
                  max={200}
                  step={0.5}
                  allowDecimal
                  aria-label="Gap between nested parts in mm"
                  value={settings.partKerfMm}
                  onValueChange={(val) =>
                    onUpdateSettings({
                      ...settings,
                      partKerfMm: val,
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
              <NumericInput
                min={0}
                max={500}
                step={1}
                aria-label="Sheet edge margin in mm"
                value={settings.sheetMarginMm}
                onValueChange={(val) =>
                  onUpdateSettings({
                    ...settings,
                    sheetMarginMm: val,
                  })
                }
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            {/* 4. Allowed Rotation */}
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Allowed Auto Rotation
              </label>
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
                    className={`px-2 py-1.5 text-[11px] font-mono rounded transition-colors whitespace-nowrap ${
                      settings.rotationMode === rm.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-semibold shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {rm.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 3. UNIFIED UTILIZATION & REAL-TIME SCRAP REDUCTION STRIP */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden">
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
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
            <div className="text-xs text-slate-500 dark:text-slate-400">Net Weight & Corners</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
              {nesting.totalPartsWeightKg.toFixed(1)} kg
            </div>
            <div className="text-xs text-blue-700 dark:text-blue-400 mt-0.5 font-mono tabular-nums font-medium">
              {cornerSummary.totalCorners} corners · Gross {nesting.totalGrossSheetWeightKg.toFixed(1)} kg
            </div>
          </div>
        </div>

        {nesting.totalSheets > 0 && (
          <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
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
                <div className="h-2 w-full bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden flex">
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
      </div>
      </div>
      )}
    </div>
  );
};

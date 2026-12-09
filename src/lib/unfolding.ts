import {
  BendLine,
  CornerItemBreakdown,
  DimensionCallout,
  DuctItem,
  FabricationSettings,
  FlatPatternPart,
  FoldBreakdownOption,
  FoldLayoutMode,
  Point2D,
} from '../types/duct';
import {
  getFlangeAllowanceMm,
  getFlangeCornersPerEnd,
  getGaugeSpec,
  getLockProfile,
  isRoundFittingType,
  normalizeFittingType,
} from './constants';
import { scaleCustomPartGeometry } from './customLibrary';

/**
 * Shoelace formula for exact 2D polygon area in mm^2
 */
export function computePolygonArea(pts: Point2D[]): number {
  if (pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) * 0.5;
}

/**
 * Closed polygon perimeter length in mm (CNC cut path length)
 */
export function computePolygonPerimeter(pts: Point2D[]): number {
  if (pts.length < 2) return 0;
  let total = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return total;
}

function makeCircleHole(
  cx: number,
  cy: number,
  diameterMm: number,
  steps = 20
): Point2D[] {
  const r = Math.max(1.5, diameterMm * 0.5);
  const pts: Point2D[] = [];
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    pts.push({
      x: Number((cx + r * Math.cos(a)).toFixed(2)),
      y: Number((cy + r * Math.sin(a)).toFixed(2)),
    });
  }
  return pts;
}

function makeRectHole(x: number, y: number, w: number, h: number): Point2D[] {
  return [
    { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) },
    { x: Number((x + w).toFixed(2)), y: Number(y.toFixed(2)) },
    { x: Number((x + w).toFixed(2)), y: Number((y + h).toFixed(2)) },
    { x: Number(x.toFixed(2)), y: Number((y + h).toFixed(2)) },
  ];
}

function normalizePartGeometry(
  outerContour: Point2D[],
  netContour: Point2D[] | undefined,
  innerHoles: Point2D[][] | undefined,
  bendLines: BendLine[],
  dimensions: DimensionCallout[]
): {
  outerContour: Point2D[];
  netContour?: Point2D[];
  innerHoles?: Point2D[][];
  bendLines: BendLine[];
  dimensions: DimensionCallout[];
  bboxWidth: number;
  bboxHeight: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const p of outerContour) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }

  const shift = (p: Point2D): Point2D => ({
    x: Number((p.x - minX).toFixed(2)),
    y: Number((p.y - minY).toFixed(2)),
  });

  const shiftedHoles =
    innerHoles && innerHoles.length > 0
      ? innerHoles
          .filter((h) => h.length >= 3)
          .map((h) => h.map(shift))
      : undefined;

  return {
    outerContour: outerContour.map(shift),
    netContour: netContour?.map(shift),
    innerHoles: shiftedHoles && shiftedHoles.length > 0 ? shiftedHoles : undefined,
    bendLines: bendLines.map((b) => ({
      ...b,
      p1: shift(b.p1),
      p2: shift(b.p2),
    })),
    dimensions: dimensions.map((d) => ({
      ...d,
      p1: shift(d.p1),
      p2: shift(d.p2),
    })),
    bboxWidth: Number((maxX - minX).toFixed(2)),
    bboxHeight: Number((maxY - minY).toFixed(2)),
  };
}

function buildPart(
  item: DuctItem,
  settings: FabricationSettings,
  config: {
    partSuffix: string;
    partName: string;
    jointLabel?: string;
    foldCount?: number;
    foldTypeLabel?: string;
    outerContour: Point2D[];
    netContour?: Point2D[];
    innerHoles?: Point2D[][];
    bendLines: BendLine[];
    dimensions: DimensionCallout[];
    quantityPerFitting: number;
  }
): FlatPatternPart {
  const norm = normalizePartGeometry(
    config.outerContour,
    config.netContour,
    config.innerHoles,
    config.bendLines,
    config.dimensions
  );

  const grossAreaMm2 = computePolygonArea(norm.outerContour);
  const holesAreaMm2 = (norm.innerHoles ?? []).reduce(
    (sum, h) => sum + computePolygonArea(h),
    0
  );
  const holesPerimMm = (norm.innerHoles ?? []).reduce(
    (sum, h) => sum + computePolygonPerimeter(h),
    0
  );
  const baseNet = norm.netContour ? computePolygonArea(norm.netContour) : grossAreaMm2;
  const netAreaMm2 = Math.max(0, baseNet - holesAreaMm2);
  const cutLengthMm = computePolygonPerimeter(norm.outerContour) + holesPerimMm;
  const gaugeSpec = getGaugeSpec(item.gauge, settings);
  const weightKg = (Math.max(0, grossAreaMm2 - holesAreaMm2 * 0.5) / 1_000_000) * gaugeSpec.kgPerSqM;

  return {
    partId: `${item.id}-${config.partSuffix}`,
    sourceItemId: item.id,
    sourceItemNo: item.itemNo,
    tagSystem: item.tagSystem,
    fittingType: normalizeFittingType(item.fittingType),
    partName: config.partName,
    jointLabel: config.jointLabel,
    foldCount: config.foldCount,
    foldTypeLabel: config.foldTypeLabel,
    gauge: item.gauge,
    flangeType: item.flangeType,
    seamType: settings.seamType,
    outerContour: norm.outerContour,
    netContour: norm.netContour,
    innerHoles: norm.innerHoles,
    bendLines: norm.bendLines,
    dimensions: norm.dimensions,
    bboxWidth: norm.bboxWidth,
    bboxHeight: norm.bboxHeight,
    grossAreaMm2,
    netAreaMm2,
    cutLengthMm,
    weightKg,
    quantityPerFitting: config.quantityPerFitting,
  };
}

function makeNotchedRectContour(
  netW: number,
  netH: number,
  seamLeft: number,
  seamRight: number,
  flangeBottom: number,
  flangeTop: number
): { outer: Point2D[]; net: Point2D[] } {
  const totalW = seamLeft + netW + seamRight;
  const totalH = flangeBottom + netH + flangeTop;
  const pts: Point2D[] = [];

  if (flangeBottom > 0 && seamLeft > 0) {
    pts.push({ x: seamLeft, y: 0 });
    pts.push({ x: seamLeft + netW, y: 0 });
    pts.push({ x: seamLeft + netW, y: flangeBottom });
    pts.push({ x: totalW, y: flangeBottom });
  } else {
    pts.push({ x: 0, y: 0 });
    pts.push({ x: totalW, y: 0 });
  }

  if (flangeTop > 0 && seamRight > 0) {
    pts.push({ x: totalW, y: flangeBottom + netH });
    pts.push({ x: seamLeft + netW, y: flangeBottom + netH });
    pts.push({ x: seamLeft + netW, y: totalH });
    pts.push({ x: seamLeft, y: totalH });
    pts.push({ x: seamLeft, y: flangeBottom + netH });
  } else {
    pts.push({ x: totalW, y: totalH });
    pts.push({ x: 0, y: totalH });
  }

  if (flangeBottom > 0 && seamLeft > 0) {
    pts.push({ x: 0, y: flangeBottom + netH });
    pts.push({ x: 0, y: flangeBottom });
    pts.push({ x: seamLeft, y: flangeBottom });
  }

  const cleaned = pts.filter((p, idx) => {
    const prev = pts[(idx - 1 + pts.length) % pts.length];
    return Math.hypot(p.x - prev.x, p.y - prev.y) > 0.01;
  });

  const net: Point2D[] = [
    { x: seamLeft, y: flangeBottom },
    { x: seamLeft + netW, y: flangeBottom },
    { x: seamLeft + netW, y: flangeBottom + netH },
    { x: seamLeft, y: flangeBottom + netH },
  ];

  return { outer: cleaned, net };
}

function fitsSheetDimensions(
  blankW: number,
  blankH: number,
  settings: FabricationSettings
): boolean {
  const margin = Math.max(0, settings.sheetMarginMm);
  const bedX = Math.max(settings.sheetLengthMm, settings.sheetWidthMm) - margin * 2;
  const bedY = Math.min(settings.sheetLengthMm, settings.sheetWidthMm) - margin * 2;
  const fitsNormal = blankW <= bedX + 0.5 && blankH <= bedY + 0.5;
  const fitsRotated =
    settings.rotationMode === '0_90_180_270' &&
    blankH <= bedX + 0.5 &&
    blankW <= bedY + 0.5;
  // Also allow natural alignment along either sheet axis if standard 90 deg is enabled
  return fitsNormal || fitsRotated || (blankW <= bedY + 0.5 && blankH <= bedX + 0.5);
}

/**
 * Computes all feasible Fold / Wrap options for a Straight Duct given sheet & coil constraints
 */
export function getStraightDuctFoldAnalysis(
  item: DuctItem,
  settings: FabricationSettings
): {
  selectedMode: Exclude<FoldLayoutMode, 'auto'>;
  options: FoldBreakdownOption[];
  summaryLabel: string;
} {
  const W = Math.max(50, item.width1);
  const D = Math.max(50, item.depth1);
  const totalLen = Math.max(50, item.lengthOrRadius);
  const maxLen = Math.max(300, settings.maxDuctLengthMm);
  const segLen = Math.min(totalLen, maxLen);
  const F = getFlangeAllowanceMm(item.flangeType, settings);
  const S = getLockProfile(settings.seamType, settings);
  const H = F + segLen + F;

  const fullW = S.maleMm + 2 * W + 2 * D + S.femaleMm;
  const uMainNet = Math.min(W + 2 * D, 2 * W + D);
  const uBlankW = S.femaleMm * 2 + uMainNet;
  const lBlankW = S.maleMm + W + D + S.femaleMm;
  const plateW = S.maleMm * 2 + Math.max(W, D);

  const options: FoldBreakdownOption[] = [
    {
      mode: 'full-wrap',
      label: 'Full Wrap (1 pc · 3 folds)',
      fitsSheet: fitsSheetDimensions(fullW, H, settings),
      piecesPerJoint: 1,
      bendsPerPiece: 3,
      totalBendsPerJoint: 3,
      blankWidthMm: fullW,
      blankHeightMm: H,
      reason: `Perimeter ${2 * W + 2 * D} + seam ${S.maleMm + S.femaleMm} = ${fullW} mm`,
    },
    {
      mode: 'u-fold',
      label: 'U-Fold + Cover (2 pcs · 2 folds)',
      fitsSheet: fitsSheetDimensions(uBlankW, H, settings),
      piecesPerJoint: 2,
      bendsPerPiece: 2,
      totalBendsPerJoint: 2,
      blankWidthMm: uBlankW,
      blankHeightMm: H,
      reason: `U-wrap ${uBlankW} mm (2 bends) + flat lid`,
    },
    {
      mode: 'l-wrapper',
      label: '2× L-Wrapper (2 pcs · 1 fold ea)',
      fitsSheet: fitsSheetDimensions(lBlankW, H, settings),
      piecesPerJoint: 2,
      bendsPerPiece: 1,
      totalBendsPerJoint: 2,
      blankWidthMm: lBlankW,
      blankHeightMm: H,
      reason: `L-half W${W}+D${D}+seam = ${lBlankW} mm`,
    },
    {
      mode: 'four-piece',
      label: '4-Piece Split (4 flat plates · 0 body folds)',
      fitsSheet: fitsSheetDimensions(plateW, H, settings),
      piecesPerJoint: 4,
      bendsPerPiece: 0,
      totalBendsPerJoint: 0,
      blankWidthMm: plateW,
      blankHeightMm: H,
      reason: `Max plate ${plateW} mm (4 flat sides)`,
    },
  ];

  const requested = item.foldLayoutMode ?? 'auto';
  let selectedMode: Exclude<FoldLayoutMode, 'auto'>;

  if (requested !== 'auto') {
    selectedMode = requested;
  } else {
    const firstFit = options.find((o) => o.fitsSheet);
    selectedMode = firstFit ? firstFit.mode : 'four-piece';
  }

  const chosen = options.find((o) => o.mode === selectedMode) ?? options[2];
  const summaryLabel = `${Math.round(chosen.blankWidthMm)}×${Math.round(chosen.blankHeightMm)} · ${
    selectedMode === 'full-wrap'
      ? 'Full Wrap (3 folds)'
      : selectedMode === 'u-fold'
        ? 'U-Fold (2 folds)'
        : selectedMode === 'l-wrapper'
          ? 'L-Wrap (1+1 folds)'
          : '4-Piece (0 folds)'
  }`;

  return { selectedMode, options, summaryLabel };
}

/**
 * 1. Straight Duct -> Splits by Max Duct Length & applies Fold-Optimized Wrap Breakdown
 */
function unfoldStraightDuct(item: DuctItem, settings: FabricationSettings): FlatPatternPart[] {
  const W = Math.max(50, item.width1);
  const D = Math.max(50, item.depth1);
  const totalLen = Math.max(50, item.lengthOrRadius);
  const maxLen = Math.max(300, settings.maxDuctLengthMm);
  const F = getFlangeAllowanceMm(item.flangeType, settings);
  const S = getLockProfile(settings.seamType, settings);
  const foldInfo = getStraightDuctFoldAnalysis(item, settings);

  const jointLengths: number[] = [];
  let remaining = totalLen;
  while (remaining > 0.5) {
    const seg = Math.min(remaining, maxLen);
    jointLengths.push(Number(seg.toFixed(1)));
    remaining -= seg;
  }

  const grouped = new Map<number, number>();
  for (const jl of jointLengths) {
    grouped.set(jl, (grouped.get(jl) ?? 0) + 1);
  }

  const parts: FlatPatternPart[] = [];
  let jIdx = 0;

  const makePanel = (
    segLen: number,
    count: number,
    suffix: string,
    partName: string,
    panels: number[],
    seamL: number,
    seamR: number,
    qtyMult: number,
    foldTypeLabel: string
  ) => {
    const netW = panels.reduce((a, b) => a + b, 0);
    const { outer, net } = makeNotchedRectContour(netW, segLen, seamL, seamR, F, F);
    const totalW = seamL + netW + seamR;
    const totalH = F + segLen + F;

    const bendLines: BendLine[] = [];
    let cursorX = seamL;
    for (let i = 0; i < panels.length - 1; i++) {
      cursorX += panels[i];
      bendLines.push({
        id: `bend-90-${i}`,
        p1: { x: cursorX, y: 0 },
        p2: { x: cursorX, y: totalH },
        kind: 'bend',
        label: '90° BEND',
        angleDeg: 90,
      });
    }

    if (seamL > 0) {
      bendLines.push({
        id: 'seam-l',
        p1: { x: seamL, y: F },
        p2: { x: seamL, y: F + segLen },
        kind: 'seam',
        label: `SEAM +${seamL}`,
      });
    }
    if (seamR > 0) {
      bendLines.push({
        id: 'seam-r',
        p1: { x: seamL + netW, y: F },
        p2: { x: seamL + netW, y: F + segLen },
        kind: 'seam',
        label: `SEAM +${seamR}`,
      });
    }
    if (F > 0) {
      bendLines.push(
        {
          id: 'flange-b',
          p1: { x: seamL, y: F },
          p2: { x: seamL + netW, y: F },
          kind: 'flange',
          label: `${item.flangeType} +${F}`,
        },
        {
          id: 'flange-t',
          p1: { x: seamL, y: F + segLen },
          p2: { x: seamL + netW, y: F + segLen },
          kind: 'flange',
          label: `${item.flangeType} +${F}`,
        }
      );
    }

    const dimensions: DimensionCallout[] = [];
    let dimX = seamL;
    panels.forEach((pVal, idx) => {
      dimensions.push({
        id: `dim-p-${idx}`,
        p1: { x: dimX, y: F + segLen / 2 },
        p2: { x: dimX + pVal, y: F + segLen / 2 },
        label: `${pVal}`,
        offset: -24,
      });
      dimX += pVal;
    });
    dimensions.push(
      {
        id: 'dim-tot-w',
        p1: { x: 0, y: totalH },
        p2: { x: totalW, y: totalH },
        label: `BLANK ${totalW} mm`,
        offset: 42,
      },
      {
        id: 'dim-tot-h',
        p1: { x: totalW, y: 0 },
        p2: { x: totalW, y: totalH },
        label: `LEN ${segLen} (+${F * 2}) = ${totalH} mm`,
        offset: 48,
      }
    );

    parts.push(
      buildPart(item, settings, {
        partSuffix: suffix,
        partName,
        jointLabel: jointLengths.length > 1 ? `Joint ${segLen} mm ×${count * qtyMult}` : undefined,
        foldCount: Math.max(0, panels.length - 1),
        foldTypeLabel,
        outerContour: outer,
        netContour: net,
        bendLines,
        dimensions,
        quantityPerFitting: qtyMult * count,
      })
    );
  };

  for (const [segLen, count] of grouped.entries()) {
    jIdx += 1;
    if (foldInfo.selectedMode === 'full-wrap') {
      makePanel(
        segLen,
        count,
        `fullwrap-j${jIdx}`,
        `Full Wrap (${W}×${D} · 3 Bends)`,
        [W, D, W, D],
        S.maleMm,
        S.femaleMm,
        1,
        'Full Wrap (3 folds)'
      );
    } else if (foldInfo.selectedMode === 'u-fold') {
      const useWidthBase = W + 2 * D <= 2 * W + D;
      if (useWidthBase) {
        makePanel(
          segLen,
          count,
          `ufold-body-j${jIdx}`,
          `U-Fold Body (D${D}+W${W}+D${D})`,
          [D, W, D],
          S.femaleMm,
          S.femaleMm,
          1,
          'U-Fold (2 folds)'
        );
        makePanel(
          segLen,
          count,
          `ufold-lid-j${jIdx}`,
          `U-Fold Cover Lid (W${W})`,
          [W],
          S.maleMm,
          S.maleMm,
          1,
          'Flat Cover (0 folds)'
        );
      } else {
        makePanel(
          segLen,
          count,
          `ufold-body-j${jIdx}`,
          `U-Fold Body (W${W}+D${D}+W${W})`,
          [W, D, W],
          S.femaleMm,
          S.femaleMm,
          1,
          'U-Fold (2 folds)'
        );
        makePanel(
          segLen,
          count,
          `ufold-lid-j${jIdx}`,
          `U-Fold Cover Lid (D${D})`,
          [D],
          S.maleMm,
          S.maleMm,
          1,
          'Flat Cover (0 folds)'
        );
      }
    } else if (foldInfo.selectedMode === 'four-piece') {
      makePanel(
        segLen,
        count,
        `plate-w-j${jIdx}`,
        `Top/Bottom Plate (W${W})`,
        [W],
        S.maleMm,
        S.maleMm,
        2,
        'Flat Plate (0 folds)'
      );
      makePanel(
        segLen,
        count,
        `plate-d-j${jIdx}`,
        `Side Plate (D${D})`,
        [D],
        S.femaleMm,
        S.femaleMm,
        2,
        'Flat Plate (0 folds)'
      );
    } else {
      makePanel(
        segLen,
        count,
        `lwrap-j${jIdx}`,
        `L-Wrapper (W${W} + D${D})`,
        [W, D],
        S.maleMm,
        S.femaleMm,
        2,
        'L-Wrapper (1 fold)'
      );
    }
  }

  return parts;
}

/**
 * 2. Radius Elbow -> 2 Cheek Plates + Throat Wrapper + Heel Wrapper
 */
function unfoldRadiusElbow(item: DuctItem, settings: FabricationSettings): FlatPatternPart[] {
  const W1 = Math.max(50, item.width1);
  const W2 = Math.max(50, item.width2 || W1);
  const D = Math.max(50, item.depth1);
  const R = Math.max(50, item.lengthOrRadius || settings.fittingDefaults?.elbowThroatRadiusMm || 150);
  const deg = Math.min(135, Math.max(15, item.angle || 90));
  const theta = (deg * Math.PI) / 180;
  const F = getFlangeAllowanceMm(item.flangeType, settings);
  const S = getLockProfile(settings.seamType, settings);
  const collar = Math.max(F, 25);

  const steps = 28;
  const cheekOuter: Point2D[] = [];
  const cheekNet: Point2D[] = [];

  cheekNet.push({ x: R, y: -collar });
  cheekNet.push({ x: R + W1, y: -collar });
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = t * theta;
    const w = W1 + (W2 - W1) * t;
    cheekNet.push({ x: (R + w) * Math.cos(a), y: (R + w) * Math.sin(a) });
  }
  const outCos = Math.cos(theta);
  const outSin = Math.sin(theta);
  const tanX = -outSin;
  const tanY = outCos;
  cheekNet.push({
    x: (R + W2) * outCos + collar * tanX,
    y: (R + W2) * outSin + collar * tanY,
  });
  cheekNet.push({
    x: R * outCos + collar * tanX,
    y: R * outSin + collar * tanY,
  });
  for (let i = steps; i >= 0; i--) {
    const t = i / steps;
    const a = t * theta;
    cheekNet.push({ x: R * Math.cos(a), y: R * Math.sin(a) });
  }

  const tab = S.maleMm;
  cheekOuter.push({ x: R, y: -collar });
  cheekOuter.push({ x: R + W1, y: -collar });
  if (tab > 0) {
    cheekOuter.push({ x: R + W1, y: 0 });
    cheekOuter.push({ x: R + W1 + tab, y: 0 });
  }
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = t * theta;
    const w = W1 + (W2 - W1) * t;
    cheekOuter.push({ x: (R + w + tab) * Math.cos(a), y: (R + w + tab) * Math.sin(a) });
  }
  if (tab > 0) {
    cheekOuter.push({ x: (R + W2) * outCos, y: (R + W2) * outSin });
  }
  cheekOuter.push({
    x: (R + W2) * outCos + collar * tanX,
    y: (R + W2) * outSin + collar * tanY,
  });
  cheekOuter.push({
    x: R * outCos + collar * tanX,
    y: R * outSin + collar * tanY,
  });
  if (tab > 0) {
    cheekOuter.push({ x: R * outCos, y: R * outSin });
  }
  const innerR = Math.max(12, R - tab);
  for (let i = steps; i >= 0; i--) {
    const t = i / steps;
    const a = t * theta;
    cheekOuter.push({ x: innerR * Math.cos(a), y: innerR * Math.sin(a) });
  }
  if (tab > 0) {
    cheekOuter.push({ x: R, y: 0 });
  }

  const cheekBendLines: BendLine[] = [
    {
      id: 'inlet-collar',
      p1: { x: R, y: 0 },
      p2: { x: R + W1, y: 0 },
      kind: 'flange',
      label: `COLLAR +${collar}`,
    },
    {
      id: 'outlet-collar',
      p1: { x: R * outCos, y: R * outSin },
      p2: { x: (R + W2) * outCos, y: (R + W2) * outSin },
      kind: 'flange',
      label: `COLLAR +${collar}`,
    },
  ];

  if (tab > 0) {
    for (let i = 0; i < steps; i += 4) {
      const t1 = i / steps;
      const t2 = Math.min(steps, i + 4) / steps;
      const a1 = t1 * theta;
      const a2 = t2 * theta;
      const w1s = W1 + (W2 - W1) * t1;
      const w2s = W1 + (W2 - W1) * t2;
      cheekBendLines.push({
        id: `seam-out-${i}`,
        p1: { x: (R + w1s) * Math.cos(a1), y: (R + w1s) * Math.sin(a1) },
        p2: { x: (R + w2s) * Math.cos(a2), y: (R + w2s) * Math.sin(a2) },
        kind: 'seam',
      });
      cheekBendLines.push({
        id: `seam-in-${i}`,
        p1: { x: R * Math.cos(a1), y: R * Math.sin(a1) },
        p2: { x: R * Math.cos(a2), y: R * Math.sin(a2) },
        kind: 'seam',
      });
    }
  }

  const cheekPart = buildPart(item, settings, {
    partSuffix: 'cheek',
    partName: `Cheek Plate (${deg}° Elbow)`,
    foldCount: 0,
    foldTypeLabel: 'Flat Cheek + Seam Tabs',
    outerContour: cheekOuter,
    netContour: cheekNet,
    bendLines: cheekBendLines,
    dimensions: [
      { id: 'dim-inlet', p1: { x: R, y: -collar }, p2: { x: R + W1, y: -collar }, label: `W1 ${W1}`, offset: -28 },
      { id: 'dim-r', p1: { x: 0, y: 0 }, p2: { x: R, y: 0 }, label: `R ${R} · ${deg}°`, offset: -22 },
    ],
    quantityPerFitting: 2,
  });

  const throatArc = Number((R * theta).toFixed(1));
  const throatTotalLen = throatArc + collar * 2;
  const { outer: tOuter, net: tNet } = makeNotchedRectContour(D, throatArc, S.femaleMm, S.femaleMm, collar, collar);
  const throatPart = buildPart(item, settings, {
    partSuffix: 'throat',
    partName: `Throat Wrapper (R${R})`,
    foldCount: 0,
    foldTypeLabel: `Rolled Arc ${deg}°`,
    outerContour: tOuter,
    netContour: tNet,
    bendLines: [
      { id: 't-seam-l', p1: { x: S.femaleMm, y: collar }, p2: { x: S.femaleMm, y: collar + throatArc }, kind: 'seam', label: `SEAM +${S.femaleMm}` },
      { id: 't-seam-r', p1: { x: S.femaleMm + D, y: collar }, p2: { x: S.femaleMm + D, y: collar + throatArc }, kind: 'seam', label: `SEAM +${S.femaleMm}` },
      { id: 't-col-b', p1: { x: S.femaleMm, y: collar }, p2: { x: S.femaleMm + D, y: collar }, kind: 'flange', label: `COLLAR +${collar}` },
      { id: 't-col-t', p1: { x: S.femaleMm, y: collar + throatArc }, p2: { x: S.femaleMm + D, y: collar + throatArc }, kind: 'flange', label: `COLLAR +${collar}` },
    ],
    dimensions: [
      { id: 't-dim-w', p1: { x: S.femaleMm, y: collar + throatArc }, p2: { x: S.femaleMm + D, y: collar + throatArc }, label: `D ${D} (+${S.femaleMm * 2})`, offset: 36 },
      { id: 't-dim-l', p1: { x: S.femaleMm * 2 + D, y: 0 }, p2: { x: S.femaleMm * 2 + D, y: throatTotalLen }, label: `ARC ${throatArc} (+${collar * 2}) = ${throatTotalLen}`, offset: 40 },
    ],
    quantityPerFitting: 1,
  });

  const heelR = R + (W1 + W2) * 0.5;
  const heelArc = Number((heelR * theta).toFixed(1));
  const heelTotalLen = heelArc + collar * 2;
  const { outer: hOuter, net: hNet } = makeNotchedRectContour(D, heelArc, S.femaleMm, S.femaleMm, collar, collar);
  const heelPart = buildPart(item, settings, {
    partSuffix: 'heel',
    partName: `Heel Wrapper (R${Math.round(heelR)})`,
    foldCount: 0,
    foldTypeLabel: `Rolled Arc ${deg}°`,
    outerContour: hOuter,
    netContour: hNet,
    bendLines: [
      { id: 'h-seam-l', p1: { x: S.femaleMm, y: collar }, p2: { x: S.femaleMm, y: collar + heelArc }, kind: 'seam', label: `SEAM +${S.femaleMm}` },
      { id: 'h-seam-r', p1: { x: S.femaleMm + D, y: collar }, p2: { x: S.femaleMm + D, y: collar + heelArc }, kind: 'seam', label: `SEAM +${S.femaleMm}` },
      { id: 'h-col-b', p1: { x: S.femaleMm, y: collar }, p2: { x: S.femaleMm + D, y: collar }, kind: 'flange', label: `COLLAR +${collar}` },
      { id: 'h-col-t', p1: { x: S.femaleMm, y: collar + heelArc }, p2: { x: S.femaleMm + D, y: collar + heelArc }, kind: 'flange', label: `COLLAR +${collar}` },
    ],
    dimensions: [
      { id: 'h-dim-w', p1: { x: S.femaleMm, y: collar + heelArc }, p2: { x: S.femaleMm + D, y: collar + heelArc }, label: `D ${D} (+${S.femaleMm * 2})`, offset: 36 },
      { id: 'h-dim-l', p1: { x: S.femaleMm * 2 + D, y: 0 }, p2: { x: S.femaleMm * 2 + D, y: heelTotalLen }, label: `ARC ${heelArc} (+${collar * 2}) = ${heelTotalLen}`, offset: 40 },
    ],
    quantityPerFitting: 1,
  });

  return [cheekPart, throatPart, heelPart];
}

/**
 * 3. Square Elbow -> 2 L-Cheeks + Heel Wrapper + Throat Wrapper
 */
function unfoldSquareElbow(item: DuctItem, settings: FabricationSettings): FlatPatternPart[] {
  const W1 = Math.max(50, item.width1);
  const W2 = Math.max(50, item.width2 || W1);
  const D = Math.max(50, item.depth1);
  const C = Math.max(40, item.lengthOrRadius || 100);
  const F = getFlangeAllowanceMm(item.flangeType, settings);
  const S = getLockProfile(settings.seamType, settings);
  const tab = S.maleMm;

  const netCheek: Point2D[] = [
    { x: 0, y: 0 },
    { x: C + W2, y: 0 },
    { x: C + W2, y: W1 + C },
    { x: C, y: W1 + C },
    { x: C, y: W1 },
    { x: 0, y: W1 },
  ];

  const outerCheek: Point2D[] = [
    { x: -F, y: 0 },
    { x: 0, y: 0 },
    { x: 0, y: -tab },
    { x: C + W2 + tab, y: -tab },
    { x: C + W2 + tab, y: W1 + C },
    { x: C + W2, y: W1 + C },
    { x: C + W2, y: W1 + C + F },
    { x: C, y: W1 + C + F },
    { x: C, y: W1 + C },
    { x: C - tab, y: W1 + C },
    { x: C - tab, y: W1 + tab },
    { x: 0, y: W1 + tab },
    { x: 0, y: W1 },
    { x: -F, y: W1 },
  ];

  const cheekPart = buildPart(item, settings, {
    partSuffix: 'sq-cheek',
    partName: `Square Elbow Cheek (${W1}→${W2})`,
    foldCount: 0,
    foldTypeLabel: 'Mitered Cheek + Vane Track',
    outerContour: outerCheek,
    netContour: netCheek,
    bendLines: [
      { id: 'vane-diag', p1: { x: C, y: W1 }, p2: { x: C + W2, y: 0 }, kind: 'center', label: 'VANE TRACK' },
      { id: 'flange-in', p1: { x: 0, y: 0 }, p2: { x: 0, y: W1 }, kind: 'flange', label: F > 0 ? `+${F}` : undefined },
      { id: 'flange-out', p1: { x: C, y: W1 + C }, p2: { x: C + W2, y: W1 + C }, kind: 'flange', label: F > 0 ? `+${F}` : undefined },
      { id: 'heel-b', p1: { x: 0, y: 0 }, p2: { x: C + W2, y: 0 }, kind: 'seam' },
      { id: 'heel-r', p1: { x: C + W2, y: 0 }, p2: { x: C + W2, y: W1 + C }, kind: 'seam' },
    ],
    dimensions: [
      { id: 'sq-w1', p1: { x: -F, y: 0 }, p2: { x: -F, y: W1 }, label: `W1 ${W1}`, offset: -32 },
      { id: 'sq-w2', p1: { x: C, y: W1 + C + F }, p2: { x: C + W2, y: W1 + C + F }, label: `W2 ${W2}`, offset: 32 },
      { id: 'sq-tot-x', p1: { x: -F, y: -tab }, p2: { x: C + W2 + tab, y: -tab }, label: `${C + W2 + F + tab} mm`, offset: -36 },
    ],
    quantityPerFitting: 2,
  });

  const heelSeg1 = C + W2;
  const heelSeg2 = W1 + C;
  const heelNetLen = heelSeg1 + heelSeg2;
  const { outer: hOut, net: hNet } = makeNotchedRectContour(D, heelNetLen, S.femaleMm, S.femaleMm, F, F);
  const heelPart = buildPart(item, settings, {
    partSuffix: 'sq-heel',
    partName: `Heel Wrapper (90° Fold)`,
    foldCount: 1,
    foldTypeLabel: '90° Brake Fold',
    outerContour: hOut,
    netContour: hNet,
    bendLines: [
      { id: 'bend-90-heel', p1: { x: S.femaleMm, y: F + heelSeg1 }, p2: { x: S.femaleMm + D, y: F + heelSeg1 }, kind: 'bend', label: '90° BEND', angleDeg: 90 },
      { id: 'h-s-l', p1: { x: S.femaleMm, y: F }, p2: { x: S.femaleMm, y: F + heelNetLen }, kind: 'seam', label: `SEAM +${S.femaleMm}` },
      { id: 'h-s-r', p1: { x: S.femaleMm + D, y: F }, p2: { x: S.femaleMm + D, y: F + heelNetLen }, kind: 'seam', label: `SEAM +${S.femaleMm}` },
    ],
    dimensions: [
      { id: 'sqh-w', p1: { x: S.femaleMm, y: F + heelNetLen }, p2: { x: S.femaleMm + D, y: F + heelNetLen }, label: `D ${D} (+${S.femaleMm * 2})`, offset: 36 },
      { id: 'sqh-l', p1: { x: S.femaleMm * 2 + D, y: 0 }, p2: { x: S.femaleMm * 2 + D, y: F * 2 + heelNetLen }, label: `${heelSeg1}+${heelSeg2} (+${F * 2})`, offset: 40 },
    ],
    quantityPerFitting: 1,
  });

  const throatNetLen = C + C;
  const { outer: tOut, net: tNet } = makeNotchedRectContour(D, throatNetLen, S.femaleMm, S.femaleMm, F, F);
  const throatPart = buildPart(item, settings, {
    partSuffix: 'sq-throat',
    partName: `Throat Wrapper (90° Fold)`,
    foldCount: 1,
    foldTypeLabel: '90° Brake Fold',
    outerContour: tOut,
    netContour: tNet,
    bendLines: [
      { id: 'bend-90-throat', p1: { x: S.femaleMm, y: F + C }, p2: { x: S.femaleMm + D, y: F + C }, kind: 'bend', label: '90° BEND', angleDeg: 90 },
      { id: 't-s-l', p1: { x: S.femaleMm, y: F }, p2: { x: S.femaleMm, y: F + throatNetLen }, kind: 'seam' },
      { id: 't-s-r', p1: { x: S.femaleMm + D, y: F }, p2: { x: S.femaleMm + D, y: F + throatNetLen }, kind: 'seam' },
    ],
    dimensions: [
      { id: 'sqt-w', p1: { x: S.femaleMm, y: F + throatNetLen }, p2: { x: S.femaleMm + D, y: F + throatNetLen }, label: `D ${D}`, offset: 32 },
      { id: 'sqt-l', p1: { x: S.femaleMm * 2 + D, y: 0 }, p2: { x: S.femaleMm * 2 + D, y: F * 2 + throatNetLen }, label: `${C}+${C} (+${F * 2})`, offset: 38 },
    ],
    quantityPerFitting: 1,
  });

  return [cheekPart, heelPart, throatPart];
}

/**
 * Helper: Builds a trapezoidal reducer panel with end flange collars & perpendicular seam allowances
 */
function buildTrapezoidPanel(
  b1LeftX: number,
  b1RightX: number,
  b2LeftX: number,
  b2RightX: number,
  slantLen: number,
  flange: number,
  seamLeft: number,
  seamRight: number
): { outer: Point2D[]; net: Point2D[]; bendLines: BendLine[] } {
  const net: Point2D[] = [
    { x: b1LeftX, y: flange },
    { x: b1RightX, y: flange },
    { x: b2RightX, y: flange + slantLen },
    { x: b2LeftX, y: flange + slantLen },
  ];

  const dxL = b2LeftX - b1LeftX;
  const dyL = slantLen;
  const lenL = Math.hypot(dxL, dyL);
  const nxL = -dyL / lenL;
  const nyL = dxL / lenL;

  const dxR = b2RightX - b1RightX;
  const dyR = slantLen;
  const lenR = Math.hypot(dxR, dyR);
  const nxR = dyR / lenR;
  const nyR = -dxR / lenR;

  const outer: Point2D[] = [];
  if (flange > 0) {
    outer.push({ x: b1LeftX, y: 0 });
    outer.push({ x: b1RightX, y: 0 });
    outer.push({ x: b1RightX, y: flange });
  } else {
    outer.push({ x: b1LeftX, y: flange });
    outer.push({ x: b1RightX, y: flange });
  }

  if (seamRight > 0) {
    outer.push({ x: b1RightX + nxR * seamRight, y: flange + nyR * seamRight });
    outer.push({ x: b2RightX + nxR * seamRight, y: flange + slantLen + nyR * seamRight });
    outer.push({ x: b2RightX, y: flange + slantLen });
  } else {
    outer.push({ x: b2RightX, y: flange + slantLen });
  }

  if (flange > 0) {
    outer.push({ x: b2RightX, y: flange + slantLen + flange });
    outer.push({ x: b2LeftX, y: flange + slantLen + flange });
    outer.push({ x: b2LeftX, y: flange + slantLen });
  } else {
    outer.push({ x: b2LeftX, y: flange + slantLen });
  }

  if (seamLeft > 0) {
    outer.push({ x: b2LeftX + nxL * seamLeft, y: flange + slantLen + nyL * seamLeft });
    outer.push({ x: b1LeftX + nxL * seamLeft, y: flange + nyL * seamLeft });
    outer.push({ x: b1LeftX, y: flange });
  }

  const bendLines: BendLine[] = [
    { id: 'seam-l', p1: { x: b1LeftX, y: flange }, p2: { x: b2LeftX, y: flange + slantLen }, kind: 'seam', label: `SEAM +${seamLeft}` },
    { id: 'seam-r', p1: { x: b1RightX, y: flange }, p2: { x: b2RightX, y: flange + slantLen }, kind: 'seam', label: `SEAM +${seamRight}` },
  ];

  if (flange > 0) {
    bendLines.push(
      { id: 'flange-b', p1: { x: b1LeftX, y: flange }, p2: { x: b1RightX, y: flange }, kind: 'flange', label: `FLANGE +${flange}` },
      { id: 'flange-t', p1: { x: b2LeftX, y: flange + slantLen }, p2: { x: b2RightX, y: flange + slantLen }, kind: 'flange', label: `FLANGE +${flange}` }
    );
  }

  return { outer, net, bendLines };
}

/**
 * 4. Square-to-Round Transition -> Triangulated 2 Symmetrical Half-Wrappers
 */
function unfoldSquareToRound(item: DuctItem, settings: FabricationSettings): FlatPatternPart[] {
  const W = Math.max(60, item.width1);
  const D = Math.max(60, item.depth1);
  const Dia = Math.max(60, item.width2 || Math.min(W, D));
  const R = Dia * 0.5;
  const H = Math.max(80, item.lengthOrRadius || 400);
  const F = getFlangeAllowanceMm(item.flangeType, settings);
  const collar = 35; // round neck collar
  const S = getLockProfile(settings.seamType, settings);
  const seamTab = S.maleMm;

  // 3D coordinates: Base centered at (0,0,0), top circle centered at (0,0,H)
  // Half wrapper covers from M0=(0, -D/2, 0) -> corner A=(W/2, -D/2, 0) -> corner B=(W/2, D/2, 0) -> M2=(0, D/2, 0)
  // Circle quadrant points in plane z=H from -pi/2 to +pi/2
  const segPerQuad = 6;
  const totalArcSteps = segPerQuad * 2;
  const arcPts3D: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i <= totalArcSteps; i++) {
    const phi = -Math.PI / 2 + (i / totalArcSteps) * Math.PI;
    arcPts3D.push({ x: R * Math.cos(phi), y: R * Math.sin(phi), z: H });
  }

  const dist3 = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) =>
    Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

  const M0 = { x: 0, y: -D / 2, z: 0 };
  const A = { x: W / 2, y: -D / 2, z: 0 };
  const B = { x: W / 2, y: D / 2, z: 0 };
  const M2 = { x: 0, y: D / 2, z: 0 };

  // Place M0 at (0,0), A at (W/2, 0) in 2D local coords
  const pM0: Point2D = { x: 0, y: 0 };
  const pA: Point2D = { x: W / 2, y: 0 };

  // Triangulate point C from two anchors P1, P2 with distances d1, d2 choosing the side with larger cross / outward orientation
  const placeTrianglePoint = (
    p1: Point2D,
    p2: Point2D,
    d1: number,
    d2: number,
    preferRightOfP1P2: boolean
  ): Point2D => {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const base = Math.max(0.001, Math.hypot(dx, dy));
    const clampedCos = Math.max(-1, Math.min(1, (d1 * d1 + base * base - d2 * d2) / (2 * d1 * base)));
    const a = (d1 * d1 - d2 * d2 + base * base) / (2 * base);
    const h = Math.sqrt(Math.max(0, d1 * d1 - a * a));
    void clampedCos;
    const ux = dx / base;
    const uy = dy / base;
    // Left normal (-uy, ux), Right normal (uy, -ux)
    const sign = preferRightOfP1P2 ? -1 : 1;
    return {
      x: p1.x + a * ux - sign * h * uy,
      y: p1.y + a * uy + sign * h * ux,
    };
  };

  // Start point C0 on circle (phi = -pi/2) anchored from M0 and A (above base, y > 0 -> left of M0->A)
  const arcPts2D: Point2D[] = [];
  const c0 = placeTrianglePoint(pM0, pA, dist3(M0, arcPts3D[0]), dist3(A, arcPts3D[0]), false);
  arcPts2D.push(c0);

  // Sweep quadrant 1 (A as apex, steps 1..segPerQuad)
  const chordStep = dist3(arcPts3D[0], arcPts3D[1]);
  for (let i = 1; i <= segPerQuad; i++) {
    const prevC = arcPts2D[i - 1];
    const nextC = placeTrianglePoint(
      pA,
      prevC,
      dist3(A, arcPts3D[i]),
      chordStep,
      true
    );
    arcPts2D.push(nextC);
  }

  // Place corner B from A and mid-circle point C_mid (C_mid is above A, B extends to the right of A->C_mid)
  const pCmid = arcPts2D[segPerQuad];
  const pB = placeTrianglePoint(pA, pCmid, D, dist3(B, arcPts3D[segPerQuad]), true);

  // Sweep quadrant 2 (B as apex, steps segPerQuad+1..totalArcSteps)
  for (let i = segPerQuad + 1; i <= totalArcSteps; i++) {
    const prevC = arcPts2D[i - 1];
    const nextC = placeTrianglePoint(
      pB,
      prevC,
      dist3(B, arcPts3D[i]),
      chordStep,
      true
    );
    arcPts2D.push(nextC);
  }

  // Place M2 from B and last circle point C_last (to the right of B->C_last)
  const pClast = arcPts2D[totalArcSteps];
  const pM2 = placeTrianglePoint(pB, pClast, W / 2, dist3(M2, arcPts3D[totalArcSteps]), true);

  // Build base edge outward normals for bottom flange / side seam allowances
  const offsetOut = (a: Point2D, b: Point2D, dist: number): [Point2D, Point2D] => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = Math.max(0.001, Math.hypot(dx, dy));
    // outward normal to the right of a->b
    const nx = dy / l;
    const ny = -dx / l;
    return [
      { x: a.x + nx * dist, y: a.y + ny * dist },
      { x: b.x + nx * dist, y: b.y + ny * dist },
    ];
  };

  const netContour: Point2D[] = [pM0, pA, pB, pM2, ...[...arcPts2D].reverse()];

  // Outer contour adds Flange F along base segments (M0-A, A-B, B-M2), Collar along arc, SeamTab on M2->Clast and C0->M0
  const [fM0, fA1] = offsetOut(pM0, pA, F);
  const [fA2, fB1] = offsetOut(pA, pB, F);
  const [fB2, fM2] = offsetOut(pB, pM2, F);
  const [sM2, sClast] = offsetOut(pM2, pClast, seamTab);
  const [sC0, sM0] = offsetOut(c0, pM0, seamTab);

  // Round neck collar extruded along radial direction at each arc point
  const arcCollarPts: Point2D[] = [];
  for (let i = totalArcSteps; i >= 0; i--) {
    const cur = arcPts2D[i];
    const prev = arcPts2D[Math.max(0, i - 1)];
    const next = arcPts2D[Math.min(totalArcSteps, i + 1)];
    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const tl = Math.max(0.001, Math.hypot(tx, ty));
    // outward normal from arc going left-to-right (so -ty, tx points outward above arc)
    arcCollarPts.push({
      x: cur.x - (ty / tl) * collar,
      y: cur.y + (tx / tl) * collar,
    });
  }

  const outerContour: Point2D[] = [
    fM0,
    fA1,
    pA,
    fA2,
    fB1,
    pB,
    fB2,
    fM2,
    pM2,
    sM2,
    sClast,
    ...arcCollarPts,
    sC0,
    sM0,
  ];

  const bendLines: BendLine[] = [
    { id: 'sq2r-fl-1', p1: pM0, p2: pA, kind: 'flange', label: F > 0 ? `+${F}` : undefined },
    { id: 'sq2r-fl-2', p1: pA, p2: pB, kind: 'flange', label: F > 0 ? `+${F}` : undefined },
    { id: 'sq2r-fl-3', p1: pB, p2: pM2, kind: 'flange', label: F > 0 ? `+${F}` : undefined },
    { id: 'sq2r-sm-1', p1: pM2, p2: pClast, kind: 'seam', label: `SEAM +${seamTab}` },
    { id: 'sq2r-sm-2', p1: c0, p2: pM0, kind: 'seam', label: `SEAM +${seamTab}` },
    // Crease bend lines from square corners A & B to circle segments
    { id: 'sq2r-cr-a', p1: pA, p2: arcPts2D[Math.floor(segPerQuad / 2)], kind: 'bend', label: 'BREAK' },
    { id: 'sq2r-cr-m', p1: pA, p2: pCmid, kind: 'center' },
    { id: 'sq2r-cr-b', p1: pB, p2: arcPts2D[segPerQuad + Math.floor(segPerQuad / 2)], kind: 'bend', label: 'BREAK' },
  ];

  for (let i = 0; i < totalArcSteps; i += 2) {
    bendLines.push({
      id: `sq2r-neck-${i}`,
      p1: arcPts2D[i],
      p2: arcPts2D[Math.min(totalArcSteps, i + 2)],
      kind: 'flange',
    });
  }

  const part = buildPart(item, settings, {
    partSuffix: 'sq2rnd-half',
    partName: `Sq-to-Rnd Half Wrap (${W}×${D} → Ø${Dia})`,
    foldCount: 6,
    foldTypeLabel: 'Triangulated Brake-Press Wrap',
    outerContour,
    netContour,
    bendLines,
    dimensions: [
      { id: 'sr-base', p1: pM0, p2: pA, label: `W/2 ${W / 2}`, offset: -36 },
      { id: 'sr-side', p1: pA, p2: pB, label: `D ${D}`, offset: -36 },
      { id: 'sr-arc', p1: c0, p2: pClast, label: `Ø${Dia} HALF (πD/2=${Math.round((Math.PI * Dia) / 2)})`, offset: 48 },
    ],
    quantityPerFitting: 2,
  });

  return [part];
}

export function resolveReducerPositions(
  item: DuctItem,
  defaultEccentric = false
): {
  b1L: number;
  b2L: number;
  b1B: number;
  b2B: number;
  maxW: number;
  maxD: number;
  alignLabel: string;
} {
  const W1 = Math.max(50, item.width1);
  const D1 = Math.max(50, item.depth1);
  const W2 = Math.max(50, item.width2 || W1);
  const D2 = Math.max(50, item.depth2 || D1);
  const maxW = Math.max(W1, W2);
  const maxD = Math.max(D1, D2);

  const align = item.eccentricAlign ?? (defaultEccentric ? 'bottom-left-flat' : 'centered');

  let b1L = (maxW - W1) / 2;
  let b2L = (maxW - W2) / 2;
  if (align === 'left-flat' || align === 'bottom-left-flat') {
    b1L = 0;
    b2L = 0;
  } else if (align === 'right-flat' || align === 'bottom-right-flat') {
    b1L = maxW - W1;
    b2L = maxW - W2;
  }

  let b1B = (maxD - D1) / 2;
  let b2B = (maxD - D2) / 2;
  if (align === 'bottom-flat' || align === 'bottom-left-flat' || align === 'bottom-right-flat') {
    b1B = 0;
    b2B = 0;
  } else if (align === 'top-flat') {
    b1B = maxD - D1;
    b2B = maxD - D2;
  }

  const labelMap: Record<string, string> = {
    centered: 'Centered',
    'left-flat': 'Left Flat',
    'right-flat': 'Right Flat',
    'bottom-flat': 'Bottom Flat',
    'top-flat': 'Top Flat',
    'bottom-left-flat': 'Bottom-Left Flat',
    'bottom-right-flat': 'Bottom-Right Flat',
  };

  return {
    b1L,
    b2L,
    b1B,
    b2B,
    maxW,
    maxD,
    alignLabel: labelMap[align] ?? 'Centered',
  };
}

function unfoldAlignedRectReducer(
  item: DuctItem,
  settings: FabricationSettings,
  defaultEccentric: boolean
): FlatPatternPart[] {
  const W1 = Math.max(50, item.width1);
  const D1 = Math.max(50, item.depth1);
  const W2 = Math.max(50, item.width2 || W1);
  const D2 = Math.max(50, item.depth2 || D1);
  const L = Math.max(80, item.lengthOrRadius || 400);
  const F = getFlangeAllowanceMm(item.flangeType, settings);
  const S = getLockProfile(settings.seamType, settings);

  const { b1L, b2L, b1B, b2B, alignLabel } = resolveReducerPositions(item, defaultEccentric);
  const b1R = b1L + W1;
  const b2R = b2L + W2;
  const b1T = b1B + D1;
  const b2T = b2B + D2;

  const slantBot = Number(Math.hypot(L, b2B - b1B).toFixed(1));
  const slantTop = Number(Math.hypot(L, b2T - b1T).toFixed(1));
  const slantLeft = Number(Math.hypot(L, b2L - b1L).toFixed(1));
  const slantRight = Number(Math.hypot(L, b2R - b1R).toFixed(1));

  const tbSame = Math.abs(slantBot - slantTop) < 0.2;
  const lrSame = Math.abs(slantLeft - slantRight) < 0.2;
  const parts: FlatPatternPart[] = [];

  if (tbSame) {
    const tb = buildTrapezoidPanel(b1L, b1R, b2L, b2R, slantBot, F, S.maleMm, S.maleMm);
    parts.push(
      buildPart(item, settings, {
        partSuffix: 'red-tb',
        partName: `Top / Bottom Panel (${W1}→${W2})`,
        foldCount: 0,
        foldTypeLabel: `${alignLabel} Tapered Panel`,
        outerContour: tb.outer,
        netContour: tb.net,
        bendLines: tb.bendLines,
        dimensions: [
          { id: 'tb-w1', p1: { x: b1L, y: 0 }, p2: { x: b1R, y: 0 }, label: `W1 ${W1}`, offset: -26 },
          { id: 'tb-w2', p1: { x: b2L, y: F * 2 + slantBot }, p2: { x: b2R, y: F * 2 + slantBot }, label: `W2 ${W2}`, offset: 26 },
          { id: 'tb-sl', p1: { x: Math.max(b1R, b2R) + S.maleMm, y: F }, p2: { x: Math.max(b1R, b2R) + S.maleMm, y: F + slantBot }, label: `SLANT ${slantBot} mm`, offset: 38 },
        ],
        quantityPerFitting: 2,
      })
    );
  } else {
    const bot = buildTrapezoidPanel(b1L, b1R, b2L, b2R, slantBot, F, S.maleMm, S.maleMm);
    parts.push(
      buildPart(item, settings, {
        partSuffix: 'red-bot',
        partName: slantBot <= L + 0.2 ? `Bottom Flat Panel (${W1}→${W2})` : `Bottom Panel (${W1}→${W2})`,
        foldCount: 0,
        foldTypeLabel: slantBot <= L + 0.2 ? 'Flush Flat Panel' : 'Sloped Panel',
        outerContour: bot.outer,
        netContour: bot.net,
        bendLines: bot.bendLines,
        dimensions: [
          { id: 'rb-w1', p1: { x: b1L, y: 0 }, p2: { x: b1R, y: 0 }, label: `W1 ${W1}`, offset: -26 },
          { id: 'rb-w2', p1: { x: b2L, y: F * 2 + slantBot }, p2: { x: b2R, y: F * 2 + slantBot }, label: `W2 ${W2}`, offset: 26 },
          { id: 'rb-sl', p1: { x: Math.max(b1R, b2R) + S.maleMm, y: F }, p2: { x: Math.max(b1R, b2R) + S.maleMm, y: F + slantBot }, label: `LEN ${slantBot} mm`, offset: 38 },
        ],
        quantityPerFitting: 1,
      })
    );

    const top = buildTrapezoidPanel(b1L, b1R, b2L, b2R, slantTop, F, S.maleMm, S.maleMm);
    parts.push(
      buildPart(item, settings, {
        partSuffix: 'red-top',
        partName: slantTop <= L + 0.2 ? `Top Flat Panel (${W1}→${W2})` : `Top Sloped Panel (${W1}→${W2})`,
        foldCount: 0,
        foldTypeLabel: slantTop <= L + 0.2 ? 'Flush Flat Panel' : 'Sloped Panel',
        outerContour: top.outer,
        netContour: top.net,
        bendLines: top.bendLines,
        dimensions: [
          { id: 'rt-w1', p1: { x: b1L, y: 0 }, p2: { x: b1R, y: 0 }, label: `W1 ${W1}`, offset: -26 },
          { id: 'rt-sl', p1: { x: Math.max(b1R, b2R) + S.maleMm, y: F }, p2: { x: Math.max(b1R, b2R) + S.maleMm, y: F + slantTop }, label: `SLANT ${slantTop} mm`, offset: 38 },
        ],
        quantityPerFitting: 1,
      })
    );
  }

  if (lrSame) {
    const lr = buildTrapezoidPanel(b1B, b1T, b2B, b2T, slantLeft, F, S.femaleMm, S.femaleMm);
    parts.push(
      buildPart(item, settings, {
        partSuffix: 'red-lr',
        partName: `Left / Right Side (${D1}→${D2})`,
        foldCount: 0,
        foldTypeLabel: `${alignLabel} Tapered Side`,
        outerContour: lr.outer,
        netContour: lr.net,
        bendLines: lr.bendLines,
        dimensions: [
          { id: 'lr-d1', p1: { x: b1B, y: 0 }, p2: { x: b1T, y: 0 }, label: `D1 ${D1}`, offset: -26 },
          { id: 'lr-d2', p1: { x: b2B, y: F * 2 + slantLeft }, p2: { x: b2T, y: F * 2 + slantLeft }, label: `D2 ${D2}`, offset: 26 },
          { id: 'lr-sl', p1: { x: Math.max(b1T, b2T) + S.femaleMm, y: F }, p2: { x: Math.max(b1T, b2T) + S.femaleMm, y: F + slantLeft }, label: `SLANT ${slantLeft} mm`, offset: 38 },
        ],
        quantityPerFitting: 2,
      })
    );
  } else {
    const left = buildTrapezoidPanel(b1B, b1T, b2B, b2T, slantLeft, F, S.femaleMm, S.femaleMm);
    parts.push(
      buildPart(item, settings, {
        partSuffix: 'red-left',
        partName: slantLeft <= L + 0.2 ? `Left Flat Side (${D1}→${D2})` : `Left Sloped Side (${D1}→${D2})`,
        foldCount: 0,
        foldTypeLabel: slantLeft <= L + 0.2 ? 'Flush Flat Side' : 'Sloped Side',
        outerContour: left.outer,
        netContour: left.net,
        bendLines: left.bendLines,
        dimensions: [
          { id: 'rl-d1', p1: { x: b1B, y: 0 }, p2: { x: b1T, y: 0 }, label: `D1 ${D1}`, offset: -26 },
          { id: 'rl-sl', p1: { x: Math.max(b1T, b2T) + S.femaleMm, y: F }, p2: { x: Math.max(b1T, b2T) + S.femaleMm, y: F + slantLeft }, label: `LEN ${slantLeft} mm`, offset: 38 },
        ],
        quantityPerFitting: 1,
      })
    );

    const right = buildTrapezoidPanel(b1B, b1T, b2B, b2T, slantRight, F, S.femaleMm, S.femaleMm);
    parts.push(
      buildPart(item, settings, {
        partSuffix: 'red-right',
        partName: slantRight <= L + 0.2 ? `Right Flat Side (${D1}→${D2})` : `Right Sloped Side (${D1}→${D2})`,
        foldCount: 0,
        foldTypeLabel: slantRight <= L + 0.2 ? 'Flush Flat Side' : 'Sloped Side',
        outerContour: right.outer,
        netContour: right.net,
        bendLines: right.bendLines,
        dimensions: [
          { id: 'rr-d1', p1: { x: b1B, y: 0 }, p2: { x: b1T, y: 0 }, label: `D1 ${D1}`, offset: -26 },
          { id: 'rr-sl', p1: { x: Math.max(b1T, b2T) + S.femaleMm, y: F }, p2: { x: Math.max(b1T, b2T) + S.femaleMm, y: F + slantRight }, label: `SLANT ${slantRight} mm`, offset: 38 },
        ],
        quantityPerFitting: 1,
      })
    );
  }

  return parts;
}

/**
 * 5. Concentric Reducer (supports Centered or Side-Flat alignment)
 */
function unfoldConcentricReducer(item: DuctItem, settings: FabricationSettings): FlatPatternPart[] {
  return unfoldAlignedRectReducer(item, settings, false);
}

/**
 * 6. Eccentric Reducer (supports Side-Flat / Flush Bottom / Centered alignment)
 */
function unfoldEccentricReducer(item: DuctItem, settings: FabricationSettings): FlatPatternPart[] {
  return unfoldAlignedRectReducer(item, settings, true);
}

/**
 * 7. Offset (Horizontal or Vertical S-Bend)
 */
function unfoldOffset(item: DuctItem, settings: FabricationSettings): FlatPatternPart[] {
  const isVert = item.offsetDirection === 'vertical';
  const cheekSpan1 = Math.max(50, isVert ? item.depth1 : item.width1);
  const cheekSpan2 = Math.max(50, isVert ? (item.depth2 || item.depth1) : (item.width2 || item.width1));
  const wrapWidth = Math.max(50, isVert ? item.width1 : item.depth1);
  const L = Math.max(100, item.lengthOrRadius || 500);
  const alphaDeg = Math.min(60, Math.max(5, item.angle || settings.fittingDefaults?.offsetAngleDeg || 28));
  const alphaRad = (alphaDeg * Math.PI) / 180;
  const shiftY = Number((L * Math.tan(alphaRad)).toFixed(1));
  const slantLen = Number(Math.hypot(L, shiftY).toFixed(1));

  const F = getFlangeAllowanceMm(item.flangeType, settings);
  const S = getLockProfile(settings.seamType, settings);
  const baseCollar = settings.fittingDefaults?.straightCollarMm ?? 50;
  const collar = baseCollar + F;
  const tab = S.maleMm;

  const netCheek: Point2D[] = [
    { x: 0, y: 0 },
    { x: baseCollar, y: 0 },
    { x: baseCollar + L, y: shiftY },
    { x: baseCollar + L + baseCollar, y: shiftY },
    { x: baseCollar + L + baseCollar, y: shiftY + cheekSpan2 },
    { x: baseCollar + L, y: shiftY + cheekSpan2 },
    { x: baseCollar, y: cheekSpan1 },
    { x: 0, y: cheekSpan1 },
  ];

  const outerCheek: Point2D[] = [
    { x: -F, y: 0 },
    { x: baseCollar, y: 0 },
    { x: baseCollar, y: -tab },
    { x: baseCollar + L, y: shiftY - tab },
    { x: baseCollar + L, y: shiftY },
    { x: baseCollar + L + baseCollar + F, y: shiftY },
    { x: baseCollar + L + baseCollar + F, y: shiftY + cheekSpan2 },
    { x: baseCollar + L, y: shiftY + cheekSpan2 },
    { x: baseCollar + L, y: shiftY + cheekSpan2 + tab },
    { x: baseCollar, y: cheekSpan1 + tab },
    { x: baseCollar, y: cheekSpan1 },
    { x: -F, y: cheekSpan1 },
  ];

  const cheekPart = buildPart(item, settings, {
    partSuffix: 'off-cheek',
    partName: `${isVert ? 'V-Offset' : 'H-Offset'} Cheek (Shift ${Math.round(shiftY)} mm)`,
    foldCount: 0,
    foldTypeLabel: `${isVert ? 'Vertical' : 'Horizontal'} Offset Cheek`,
    outerContour: outerCheek,
    netContour: netCheek,
    bendLines: [
      { id: 'off-fl-in', p1: { x: 0, y: 0 }, p2: { x: 0, y: cheekSpan1 }, kind: 'flange', label: `+${F}` },
      { id: 'off-fl-out', p1: { x: baseCollar + L + baseCollar, y: shiftY }, p2: { x: baseCollar + L + baseCollar, y: shiftY + cheekSpan2 }, kind: 'flange', label: `+${F}` },
      { id: 'off-s-bot', p1: { x: baseCollar, y: 0 }, p2: { x: baseCollar + L, y: shiftY }, kind: 'seam' },
      { id: 'off-s-top', p1: { x: baseCollar, y: cheekSpan1 }, p2: { x: baseCollar + L, y: shiftY + cheekSpan2 }, kind: 'seam' },
    ],
    dimensions: [
      { id: 'off-len', p1: { x: baseCollar, y: -tab }, p2: { x: baseCollar + L, y: -tab }, label: `L ${L} · ${alphaDeg}° (Shift ${shiftY})`, offset: -28 },
      { id: 'off-w1', p1: { x: -F, y: 0 }, p2: { x: -F, y: cheekSpan1 }, label: `${isVert ? 'D1' : 'W1'} ${cheekSpan1}`, offset: -30 },
    ],
    quantityPerFitting: 2,
  });

  const netWrapLen = baseCollar + slantLen + baseCollar;
  const { outer: wOut, net: wNet } = makeNotchedRectContour(wrapWidth, netWrapLen, S.femaleMm, S.femaleMm, F, F);
  const wrapPart = buildPart(item, settings, {
    partSuffix: 'off-wrap',
    partName: `Offset Wrapper (±${alphaDeg}° Bends)`,
    foldCount: 2,
    foldTypeLabel: `2 Brake Bends (±${alphaDeg}°)`,
    outerContour: wOut,
    netContour: wNet,
    bendLines: [
      { id: 'off-b1', p1: { x: S.femaleMm, y: collar }, p2: { x: S.femaleMm + wrapWidth, y: collar }, kind: 'bend', label: `+${alphaDeg}° BEND`, angleDeg: alphaDeg },
      { id: 'off-b2', p1: { x: S.femaleMm, y: collar + slantLen }, p2: { x: S.femaleMm + wrapWidth, y: collar + slantLen }, kind: 'bend', label: `-${alphaDeg}° BEND`, angleDeg: -alphaDeg },
      { id: 'off-s1', p1: { x: S.femaleMm, y: F }, p2: { x: S.femaleMm, y: F + netWrapLen }, kind: 'seam' },
      { id: 'off-s2', p1: { x: S.femaleMm + wrapWidth, y: F }, p2: { x: S.femaleMm + wrapWidth, y: F + netWrapLen }, kind: 'seam' },
    ],
    dimensions: [
      { id: 'ow-w', p1: { x: S.femaleMm, y: F + netWrapLen }, p2: { x: S.femaleMm + wrapWidth, y: F + netWrapLen }, label: `${isVert ? 'W' : 'D'} ${wrapWidth} (+${S.femaleMm * 2})`, offset: 34 },
      { id: 'ow-l', p1: { x: S.femaleMm * 2 + wrapWidth, y: 0 }, p2: { x: S.femaleMm * 2 + wrapWidth, y: F * 2 + netWrapLen }, label: `SLANT ${slantLen} + COLLARS = ${F * 2 + netWrapLen}`, offset: 40 },
    ],
    quantityPerFitting: 2,
  });

  return [cheekPart, wrapPart];
}

/**
 * 8. Branch / Shoe / Collar -> 4-side collar wrapper with angled shoe bevel & clinch tabs on trunk end
 */
function unfoldBranchShoe(item: DuctItem, settings: FabricationSettings): FlatPatternPart[] {
  const W = Math.max(50, item.width1);
  const D = Math.max(50, item.depth1);
  const L = Math.max(100, item.lengthOrRadius || 220);
  const tapDeg = Math.min(90, Math.max(30, item.angle || 45));
  const F = getFlangeAllowanceMm(item.flangeType, settings);
  const S = getLockProfile(settings.seamType, settings);
  const clinch = 25; // trunk attachment flange tab
  const shoeExtra = tapDeg < 85 ? Math.min(W * 0.45, Math.round(D / Math.tan((tapDeg * Math.PI) / 180) * 0.35)) : 0;

  // Full wrap if fits sheet, otherwise 2 L-wrappers
  const fullW = S.maleMm + 2 * W + 2 * D + S.femaleMm;
  const maxH = clinch + L + shoeExtra + F;
  const useFullWrap = fitsSheetDimensions(fullW, maxH, settings);

  if (useFullWrap) {
    const netW = 2 * W + 2 * D;
    // Bottom edge dips at heel for 45 deg shoe bevel
    const y0 = 0;
    const yBevel = shoeExtra;
    const totalW = S.maleMm + netW + S.femaleMm;

    const outer: Point2D[] = [
      { x: 0, y: yBevel },
      { x: S.maleMm, y: yBevel },
      { x: S.maleMm + W, y: y0 },
      { x: S.maleMm + W + D, y: yBevel },
      { x: S.maleMm + W + D + W, y: yBevel },
      { x: totalW, y: yBevel },
      { x: totalW, y: clinch + L + F },
      { x: 0, y: clinch + L + F },
    ];
    const net: Point2D[] = [
      { x: S.maleMm, y: clinch + yBevel },
      { x: S.maleMm + W, y: clinch },
      { x: S.maleMm + W + D, y: clinch + yBevel },
      { x: S.maleMm + netW, y: clinch + yBevel },
      { x: S.maleMm + netW, y: clinch + L },
      { x: S.maleMm, y: clinch + L },
    ];

    const topY = clinch + L;
    const bendLines: BendLine[] = [
      { id: 'bs-b1', p1: { x: S.maleMm + W, y: 0 }, p2: { x: S.maleMm + W, y: topY + F }, kind: 'bend', label: '90°', angleDeg: 90 },
      { id: 'bs-b2', p1: { x: S.maleMm + W + D, y: yBevel }, p2: { x: S.maleMm + W + D, y: topY + F }, kind: 'bend', label: '90°', angleDeg: 90 },
      { id: 'bs-b3', p1: { x: S.maleMm + W + D + W, y: yBevel }, p2: { x: S.maleMm + W + D + W, y: topY + F }, kind: 'bend', label: '90°', angleDeg: 90 },
      { id: 'bs-sm-l', p1: { x: S.maleMm, y: yBevel + clinch }, p2: { x: S.maleMm, y: topY }, kind: 'seam', label: `+${S.maleMm}` },
      { id: 'bs-sm-r', p1: { x: S.maleMm + netW, y: yBevel + clinch }, p2: { x: S.maleMm + netW, y: topY }, kind: 'seam', label: `+${S.femaleMm}` },
      { id: 'bs-clinch', p1: { x: S.maleMm, y: clinch + yBevel }, p2: { x: S.maleMm + netW, y: clinch + yBevel }, kind: 'flange', label: `SHOE TAB +${clinch}` },
    ];
    if (F > 0) {
      bendLines.push({ id: 'bs-fl-t', p1: { x: S.maleMm, y: topY }, p2: { x: S.maleMm + netW, y: topY }, kind: 'flange', label: `${item.flangeType} +${F}` });
    }

    return [
      buildPart(item, settings, {
        partSuffix: 'shoe-wrap',
        partName: `Shoe Collar Wrap (${W}×${D} · ${tapDeg}°)`,
        foldCount: 3,
        foldTypeLabel: `Shoe Full Wrap (3 folds · ${tapDeg}°)`,
        outerContour: outer,
        netContour: net,
        bendLines,
        dimensions: [
          { id: 'bs-w', p1: { x: 0, y: topY + F }, p2: { x: totalW, y: topY + F }, label: `WRAP ${totalW} mm`, offset: 40 },
          { id: 'bs-l', p1: { x: totalW, y: yBevel }, p2: { x: totalW, y: topY + F }, label: `LEN ${L} mm`, offset: 42 },
        ],
        quantityPerFitting: 1,
      }),
    ];
  }

  // Fallback 2× L-Wrapper
  const netW = W + D;
  const { outer, net } = makeNotchedRectContour(netW, L, S.maleMm, S.femaleMm, clinch, F);
  return [
    buildPart(item, settings, {
      partSuffix: 'shoe-l',
      partName: `Shoe Collar Half (${W}+${D})`,
      foldCount: 1,
      foldTypeLabel: 'Shoe L-Wrapper (1 fold)',
      outerContour: outer,
      netContour: net,
      bendLines: [
        { id: 'bsl-b', p1: { x: S.maleMm + W, y: 0 }, p2: { x: S.maleMm + W, y: clinch + L + F }, kind: 'bend', label: '90°', angleDeg: 90 },
        { id: 'bsl-c', p1: { x: S.maleMm, y: clinch }, p2: { x: S.maleMm + netW, y: clinch }, kind: 'flange', label: `SHOE +${clinch}` },
      ],
      dimensions: [
        { id: 'bsl-w', p1: { x: 0, y: clinch + L + F }, p2: { x: S.maleMm + netW + S.femaleMm, y: clinch + L + F }, label: `BLANK ${S.maleMm + netW + S.femaleMm}`, offset: 36 },
      ],
      quantityPerFitting: 2,
    }),
  ];
}

/**
 * 9. End Cap
 */
function unfoldEndCap(item: DuctItem, settings: FabricationSettings): FlatPatternPart[] {
  const W = Math.max(50, item.width1);
  const D = Math.max(50, item.depth1);
  const F = getFlangeAllowanceMm(item.flangeType, settings);
  const hem = Math.max(25, item.lengthOrRadius || F || settings.fittingDefaults?.endCapHemMm || 30);

  const outer: Point2D[] = [
    { x: hem, y: 0 },
    { x: hem + W, y: 0 },
    { x: hem + W, y: hem },
    { x: hem + W + hem, y: hem },
    { x: hem + W + hem, y: hem + D },
    { x: hem + W, y: hem + D },
    { x: hem + W, y: hem + D + hem },
    { x: hem, y: hem + D + hem },
    { x: hem, y: hem + D },
    { x: 0, y: hem + D },
    { x: 0, y: hem },
    { x: hem, y: hem },
  ];

  const net: Point2D[] = [
    { x: hem, y: hem },
    { x: hem + W, y: hem },
    { x: hem + W, y: hem + D },
    { x: hem, y: hem + D },
  ];

  const bendLines: BendLine[] = [
    { id: 'ec-b', p1: { x: hem, y: hem }, p2: { x: hem + W, y: hem }, kind: 'bend', label: '90° UP', angleDeg: 90 },
    { id: 'ec-r', p1: { x: hem + W, y: hem }, p2: { x: hem + W, y: hem + D }, kind: 'bend', label: '90° UP', angleDeg: 90 },
    { id: 'ec-t', p1: { x: hem, y: hem + D }, p2: { x: hem + W, y: hem + D }, kind: 'bend', label: '90° UP', angleDeg: 90 },
    { id: 'ec-l', p1: { x: hem, y: hem }, p2: { x: hem, y: hem + D }, kind: 'bend', label: '90° UP', angleDeg: 90 },
  ];

  return [
    buildPart(item, settings, {
      partSuffix: 'endcap',
      partName: `End Cap (${W} × ${D})`,
      foldCount: 4,
      foldTypeLabel: '4-Side Hemmed Cap',
      outerContour: outer,
      netContour: net,
      bendLines,
      dimensions: [
        { id: 'ec-w', p1: { x: hem, y: hem + D }, p2: { x: hem + W, y: hem + D }, label: `W ${W} (+${hem * 2})`, offset: 48 },
        { id: 'ec-d', p1: { x: hem + W, y: hem }, p2: { x: hem + W, y: hem + D }, label: `D ${D} (+${hem * 2})`, offset: 48 },
      ],
      quantityPerFitting: 1,
    }),
  ];
}

/**
 * 10. Round / Spiral Straight Duct -> Circumference blank split at maxDuctLengthMm
 */
function unfoldRoundStraight(item: DuctItem, settings: FabricationSettings): FlatPatternPart[] {
  const Dia = Math.max(80, item.width1);
  const circ = Number((Math.PI * Dia).toFixed(1));
  const totalLen = Math.max(80, item.lengthOrRadius);
  const maxLen = Math.max(300, settings.maxDuctLengthMm);
  const S = getLockProfile(settings.seamType, settings);
  const lap = Math.max(15, S.maleMm + 8);
  const collar = Math.min(35, getFlangeAllowanceMm(item.flangeType, settings));

  const jointLengths: number[] = [];
  let remaining = totalLen;
  while (remaining > 0.5) {
    const seg = Math.min(remaining, maxLen);
    jointLengths.push(Number(seg.toFixed(1)));
    remaining -= seg;
  }

  const grouped = new Map<number, number>();
  for (const jl of jointLengths) {
    grouped.set(jl, (grouped.get(jl) ?? 0) + 1);
  }

  const parts: FlatPatternPart[] = [];
  let idx = 0;

  for (const [segLen, count] of grouped.entries()) {
    idx += 1;
    const { outer, net } = makeNotchedRectContour(circ, segLen, 0, lap, collar, collar);
    const totalW = circ + lap;
    const totalH = collar + segLen + collar;

    const bendLines: BendLine[] = [
      { id: 'rs-seam', p1: { x: circ, y: collar }, p2: { x: circ, y: collar + segLen }, kind: 'seam', label: `SEAM LAP +${lap}` },
      { id: 'rs-roll-mid', p1: { x: circ * 0.5, y: collar }, p2: { x: circ * 0.5, y: collar + segLen }, kind: 'center', label: `Ø${Dia} ROLL` },
    ];
    if (collar > 0) {
      bendLines.push(
        { id: 'rs-c1', p1: { x: 0, y: collar }, p2: { x: circ, y: collar }, kind: 'flange', label: `BEAD +${collar}` },
        { id: 'rs-c2', p1: { x: 0, y: collar + segLen }, p2: { x: circ, y: collar + segLen }, kind: 'flange', label: `BEAD +${collar}` }
      );
    }

    parts.push(
      buildPart(item, settings, {
        partSuffix: `rnd-j${idx}`,
        partName: `Round Shell (Ø${Dia} · C${Math.round(circ)})`,
        jointLabel: jointLengths.length > 1 ? `Joint ${segLen} mm ×${count}` : undefined,
        foldCount: 0,
        foldTypeLabel: 'Rolled Cylinder / Spiral Strip',
        outerContour: outer,
        netContour: net,
        bendLines,
        dimensions: [
          { id: 'rs-dw', p1: { x: 0, y: totalH }, p2: { x: totalW, y: totalH }, label: `π×Ø${Dia} = ${circ} (+${lap} lap)`, offset: 40 },
          { id: 'rs-dl', p1: { x: totalW, y: 0 }, p2: { x: totalW, y: totalH }, label: `LEN ${segLen} (+${collar * 2})`, offset: 44 },
        ],
        quantityPerFitting: count,
      })
    );
  }

  return parts;
}

/**
 * 11. Round Segmented Gore Elbow -> True Sine-Wave End Half-Gores & Center Full-Gores
 */
function unfoldRoundElbow(item: DuctItem, settings: FabricationSettings): FlatPatternPart[] {
  const Dia = Math.max(80, item.width1);
  const Rrad = Dia * 0.5;
  const deg = Math.min(120, Math.max(15, item.angle || 90));
  const theta = (deg * Math.PI) / 180;
  const centerR = Math.max(Dia * 0.75, item.lengthOrRadius || Dia * 1.25);
  const gores = Math.max(3, Math.min(7, Math.round(item.goreCount || (deg <= 50 ? 3 : 5))));
  const miterCuts = 2 * (gores - 1);
  const alpha = theta / miterCuts; // half-angle per miter cut
  const tanAlpha = Math.tan(alpha);

  const circ = Math.PI * Dia;
  const S = getLockProfile(settings.seamType, settings);
  const seamLap = Math.max(12, S.maleMm + 6);
  const steps = 32;

  const minCenterLen = centerR * tanAlpha;
  const endThroat = Math.max(35, minCenterLen - Rrad * tanAlpha + 25);
  const midCenterLen = 2 * minCenterLen;
  const midThroat = Math.max(24, midCenterLen - 2 * Rrad * tanAlpha);

  // End Gore (2 pieces): flat bottom y = 0, sine-cut top edge y(i) = endThroat + Rrad*(1 - cos(phi))*tanAlpha
  const endOuter: Point2D[] = [{ x: 0, y: 0 }, { x: circ + seamLap, y: 0 }];
  for (let i = steps; i >= 0; i--) {
    const phi = (i / steps) * Math.PI * 2;
    const x = (i / steps) * circ;
    const y = endThroat + Rrad * (1 - Math.cos(phi)) * tanAlpha;
    if (i === steps) {
      endOuter.push({ x: circ + seamLap, y });
    }
    endOuter.push({ x, y });
  }
  const endPart = buildPart(item, settings, {
    partSuffix: 'gore-end',
    partName: `Round End Gore (Ø${Dia} · ${deg}°)`,
    foldCount: 0,
    foldTypeLabel: `${gores}-Gore Rolled Shell`,
    outerContour: endOuter,
    bendLines: [
      { id: 'ge-seam', p1: { x: circ, y: 0 }, p2: { x: circ, y: endThroat + 2 * Rrad * tanAlpha }, kind: 'seam', label: `LAP +${seamLap}` },
      { id: 'ge-collar', p1: { x: 0, y: 25 }, p2: { x: circ, y: 25 }, kind: 'flange', label: 'BEAD +25' },
    ],
    dimensions: [
      { id: 'ge-w', p1: { x: 0, y: 0 }, p2: { x: circ, y: 0 }, label: `π×Ø${Dia} = ${Math.round(circ)} mm`, offset: -30 },
      { id: 'ge-h', p1: { x: circ + seamLap, y: 0 }, p2: { x: circ + seamLap, y: endThroat + 2 * Rrad * tanAlpha }, label: `PEAK ${Math.round(endThroat + 2 * Rrad * tanAlpha)}`, offset: 36 },
    ],
    quantityPerFitting: 2,
  });

  // Middle Full Gores (gores - 2 pieces)
  const midCount = gores - 2;
  const maxMidH = midThroat + 4 * Rrad * tanAlpha;
  const midOuter: Point2D[] = [];
  for (let i = 0; i <= steps; i++) {
    const phi = (i / steps) * Math.PI * 2;
    const x = (i / steps) * circ;
    const yBot = 2 * Rrad * tanAlpha - Rrad * (1 - Math.cos(phi)) * tanAlpha;
    midOuter.push({ x, y: yBot });
    if (i === steps) {
      midOuter.push({ x: circ + seamLap, y: yBot });
    }
  }
  for (let i = steps; i >= 0; i--) {
    const phi = (i / steps) * Math.PI * 2;
    const x = (i / steps) * circ;
    const yTop = midThroat + 2 * Rrad * tanAlpha + Rrad * (1 - Math.cos(phi)) * tanAlpha;
    if (i === steps) {
      midOuter.push({ x: circ + seamLap, y: yTop });
    }
    midOuter.push({ x, y: yTop });
  }

  const midPart = buildPart(item, settings, {
    partSuffix: 'gore-mid',
    partName: `Round Center Gore (Ø${Dia} ×${midCount})`,
    foldCount: 0,
    foldTypeLabel: `${gores}-Gore Center Segment`,
    outerContour: midOuter,
    bendLines: [
      { id: 'gm-cl', p1: { x: 0, y: maxMidH / 2 }, p2: { x: circ, y: maxMidH / 2 }, kind: 'center', label: `R${Math.round(centerR)} CENTER` },
      { id: 'gm-sm', p1: { x: circ, y: 0 }, p2: { x: circ, y: maxMidH }, kind: 'seam', label: `LAP +${seamLap}` },
    ],
    dimensions: [
      { id: 'gm-w', p1: { x: 0, y: 0 }, p2: { x: circ, y: 0 }, label: `CIRC ${Math.round(circ)} mm`, offset: -32 },
      { id: 'gm-h', p1: { x: circ + seamLap, y: 0 }, p2: { x: circ + seamLap, y: maxMidH }, label: `HEEL ${Math.round(maxMidH)} mm`, offset: 36 },
    ],
    quantityPerFitting: midCount,
  });

  return [endPart, midPart];
}

/**
 * 12. Round Reducer -> Centered (Concentric) or Side-Flat (Eccentric) Cone Frustum
 */
function unfoldRoundReducer(item: DuctItem, settings: FabricationSettings): FlatPatternPart[] {
  const D1 = Math.max(80, item.width1);
  const D2 = Math.max(60, item.width2 || Math.round(D1 * 0.7));
  const L = Math.max(80, item.lengthOrRadius || 350);
  const bigD = Math.max(D1, D2);
  const smallD = Math.min(D1, D2);
  const S = getLockProfile(settings.seamType, settings);
  const lap = Math.max(12, S.maleMm + 6);

  if (bigD - smallD < 4) {
    return unfoldRoundStraight({ ...item, width1: D1, depth1: D1 }, settings);
  }

  // Eccentric Side-Flat Round Cone (triangulated frustum with one flush edge)
  const isSideFlat = Boolean(item.eccentricAlign && item.eccentricAlign !== 'centered');
  if (isSideFlat) {
    const rBig = bigD * 0.5;
    const rSmall = smallD * 0.5;
    const ecc = rBig - rSmall; // tangent flush along phi = 0 side
    const segs = 24;

    const base3D: { x: number; y: number; z: number }[] = [];
    const top3D: { x: number; y: number; z: number }[] = [];
    for (let i = 0; i <= segs; i++) {
      // Split at phi = 0 (flat side) around full circle 0..2pi
      const phi = (i / segs) * Math.PI * 2;
      base3D.push({ x: rBig * Math.cos(phi), y: rBig * Math.sin(phi), z: 0 });
      top3D.push({ x: ecc + rSmall * Math.cos(phi), y: rSmall * Math.sin(phi), z: L });
    }

    const dist3 = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) =>
      Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

    const placeTri = (
      p1: Point2D,
      p2: Point2D,
      d1: number,
      d2: number,
      leftSide: boolean
    ): Point2D => {
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const base = Math.max(0.001, Math.hypot(dx, dy));
      const a = (d1 * d1 - d2 * d2 + base * base) / (2 * base);
      const h = Math.sqrt(Math.max(0, d1 * d1 - a * a));
      const ux = dx / base;
      const uy = dy / base;
      const sign = leftSide ? 1 : -1;
      return {
        x: p1.x + a * ux - sign * h * uy,
        y: p1.y + a * uy + sign * h * ux,
      };
    };

    const bot2D: Point2D[] = [{ x: 0, y: 0 }];
    const top2D: Point2D[] = [{ x: 0, y: dist3(base3D[0], top3D[0]) }]; // straight flat edge at phi = 0

    for (let i = 0; i < segs; i++) {
      const bPrev = bot2D[i];
      const tPrev = top2D[i];
      // Step base[i+1] anchored from bPrev (chord) and tPrev (diagonal)
      const bNext = placeTri(
        bPrev,
        tPrev,
        dist3(base3D[i], base3D[i + 1]),
        dist3(top3D[i], base3D[i + 1]),
        false
      );
      // Step top[i+1] anchored from tPrev (top chord) and bNext (generatrix)
      const tNext = placeTri(
        tPrev,
        bNext,
        dist3(top3D[i], top3D[i + 1]),
        dist3(base3D[i + 1], top3D[i + 1]),
        false
      );
      bot2D.push(bNext);
      top2D.push(tNext);
    }

    const pBEnd = bot2D[segs];
    const pTEnd = top2D[segs];
    const dxS = pTEnd.x - pBEnd.x;
    const dyS = pTEnd.y - pBEnd.y;
    const lenS = Math.max(1, Math.hypot(dxS, dyS));
    const nxS = dyS / lenS;
    const nyS = -dxS / lenS;

    const outerContour: Point2D[] = [
      ...bot2D,
      { x: pBEnd.x + nxS * lap, y: pBEnd.y + nyS * lap },
      { x: pTEnd.x + nxS * lap, y: pTEnd.y + nyS * lap },
      ...[...top2D].reverse(),
    ];

    return [
      buildPart(item, settings, {
        partSuffix: 'rnd-ecc-red',
        partName: `Side-Flat Eccentric Cone (Ø${D1} → Ø${D2})`,
        foldCount: 0,
        foldTypeLabel: 'Eccentric Side-Flat Cone',
        outerContour,
        bendLines: [
          { id: 'rre-seam', p1: pBEnd, p2: pTEnd, kind: 'seam', label: `LAP +${lap}` },
          { id: 'rre-flat', p1: bot2D[0], p2: top2D[0], kind: 'center', label: `FLAT EDGE L${L}` },
        ],
        dimensions: [
          { id: 'rre-fl', p1: bot2D[0], p2: top2D[0], label: `FLAT SIDE ${L} mm`, offset: -28 },
          { id: 'rre-c1', p1: bot2D[0], p2: pBEnd, label: `Ø${bigD} ARC (${Math.round(Math.PI * bigD)})`, offset: -36 },
        ],
        quantityPerFitting: 1,
      }),
    ];
  }

  const slant = Math.hypot(L, (bigD - smallD) / 2);
  const outerR = (slant * bigD) / (bigD - smallD);
  const innerR = Math.max(10, outerR - slant);
  const sweepRad = (Math.PI * bigD) / outerR;
  const startA = -sweepRad / 2;
  const endA = sweepRad / 2;
  const steps = 28;

  const outerContour: Point2D[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = startA + (i / steps) * sweepRad;
    outerContour.push({ x: outerR * Math.cos(a), y: outerR * Math.sin(a) });
  }
  const nxEnd = -Math.sin(endA);
  const nyEnd = Math.cos(endA);
  outerContour.push({
    x: outerR * Math.cos(endA) + nxEnd * lap,
    y: outerR * Math.sin(endA) + nyEnd * lap,
  });
  outerContour.push({
    x: innerR * Math.cos(endA) + nxEnd * lap,
    y: innerR * Math.sin(endA) + nyEnd * lap,
  });
  for (let i = steps; i >= 0; i--) {
    const a = startA + (i / steps) * sweepRad;
    outerContour.push({ x: innerR * Math.cos(a), y: innerR * Math.sin(a) });
  }

  return [
    buildPart(item, settings, {
      partSuffix: 'rnd-red',
      partName: `Centered Cone Frustum (Ø${D1} → Ø${D2})`,
      foldCount: 0,
      foldTypeLabel: `Rolled Concentric Cone (${Math.round((sweepRad * 180) / Math.PI)}° Sector)`,
      outerContour,
      bendLines: [
        {
          id: 'rr-seam',
          p1: { x: innerR * Math.cos(endA), y: innerR * Math.sin(endA) },
          p2: { x: outerR * Math.cos(endA), y: outerR * Math.sin(endA) },
          kind: 'seam',
          label: `LAP +${lap}`,
        },
        {
          id: 'rr-cl',
          p1: { x: innerR, y: 0 },
          p2: { x: outerR, y: 0 },
          kind: 'center',
          label: `SLANT ${Math.round(slant)}`,
        },
      ],
      dimensions: [
        {
          id: 'rr-sl',
          p1: { x: innerR * Math.cos(startA), y: innerR * Math.sin(startA) },
          p2: { x: outerR * Math.cos(startA), y: outerR * Math.sin(startA) },
          label: `SLANT ${Math.round(slant)} mm`,
          offset: -28,
        },
        {
          id: 'rr-c1',
          p1: { x: outerR * Math.cos(startA), y: outerR * Math.sin(startA) },
          p2: { x: outerR * Math.cos(endA), y: outerR * Math.sin(endA) },
          label: `Ø${bigD} ARC (${Math.round(Math.PI * bigD)})`,
          offset: 36,
        },
      ],
      quantityPerFitting: 1,
    }),
  ];
}

/**
 * Helper for Saddle/Fishmouth branch contour tapping Ø2 onto main Ø1 at angleDeg
 */
function buildRoundBranchContour(
  mainD: number,
  branchD: number,
  branchLen: number,
  angleDeg: number,
  seamLap: number
): { outer: Point2D[]; bendLines: BendLine[] } {
  const R1 = mainD * 0.5;
  const R2 = Math.min(R1 * 0.96, branchD * 0.5);
  const alpha = (Math.min(90, Math.max(30, angleDeg)) * Math.PI) / 180;
  const sinA = Math.sin(alpha);
  const cosA = Math.cos(alpha);
  const circ2 = Math.PI * branchD;
  const steps = 32;

  const baseHeights: number[] = [];
  let minH = Infinity;
  for (let i = 0; i <= steps; i++) {
    const phi = (i / steps) * Math.PI * 2;
    const saddleOffset =
      (R1 - Math.sqrt(Math.max(0, R1 * R1 - Math.pow(R2 * Math.sin(phi), 2)))) / sinA -
      (R2 * Math.cos(phi) * cosA) / sinA;
    baseHeights.push(saddleOffset);
    if (saddleOffset < minH) minH = saddleOffset;
  }

  const shifted = baseHeights.map((h) => h - minH + 18); // +18 mm flared saddle tab
  const maxSaddle = Math.max(...shifted);
  const topY = maxSaddle + branchLen;

  const outer: Point2D[] = [];
  for (let i = 0; i <= steps; i++) {
    outer.push({ x: (i / steps) * circ2, y: shifted[i] });
  }
  outer.push({ x: circ2 + seamLap, y: shifted[steps] });
  outer.push({ x: circ2 + seamLap, y: topY });
  outer.push({ x: 0, y: topY });

  const bendLines: BendLine[] = [
    { id: 'br-seam', p1: { x: circ2, y: shifted[steps] }, p2: { x: circ2, y: topY }, kind: 'seam', label: `LAP +${seamLap}` },
    { id: 'br-fl', p1: { x: 0, y: maxSaddle }, p2: { x: circ2, y: maxSaddle }, kind: 'flange', label: 'SADDLE BASE' },
  ];

  return { outer, bendLines };
}

/**
 * 13. Round Tee / Lateral -> Main Barrel Wrapper + Fishmouth Branch Tap
 */
function unfoldRoundTeeLateral(item: DuctItem, settings: FabricationSettings): FlatPatternPart[] {
  const D1 = Math.max(100, item.width1);
  const D2 = Math.max(80, Math.min(D1, item.width2 || Math.round(D1 * 0.65)));
  const mainLen = Math.max(D2 + 120, item.lengthOrRadius || 600);
  const tapDeg = Math.min(90, Math.max(30, item.angle || 90));
  const S = getLockProfile(settings.seamType, settings);
  const lap = Math.max(12, S.maleMm + 6);
  const circ1 = Number((Math.PI * D1).toFixed(1));

  const { outer: mOut, net: mNet } = makeNotchedRectContour(circ1, mainLen, 0, lap, 0, 0);
  // Mark tap hole center and crosshairs in the center of main barrel
  const cx = circ1 * 0.5;
  const cy = mainLen * 0.5;
  const rx = D2 * 0.5;
  const ry = (D2 * 0.5) / Math.sin((tapDeg * Math.PI) / 180);

  const mainPart = buildPart(item, settings, {
    partSuffix: 'tee-main',
    partName: `Tee Main Barrel (Ø${D1})`,
    foldCount: 0,
    foldTypeLabel: `Rolled Main + Ø${D2} Tap Cutout`,
    outerContour: mOut,
    netContour: mNet,
    bendLines: [
      { id: 'tm-seam', p1: { x: circ1, y: 0 }, p2: { x: circ1, y: mainLen }, kind: 'seam', label: `LAP +${lap}` },
      { id: 'tm-hole-h', p1: { x: cx - rx, y: cy }, p2: { x: cx + rx, y: cy }, kind: 'center', label: `TAP HOLE Ø${D2}` },
      { id: 'tm-hole-v', p1: { x: cx, y: cy - ry }, p2: { x: cx, y: cy + ry }, kind: 'center' },
      { id: 'tm-d1', p1: { x: cx - rx, y: cy }, p2: { x: cx, y: cy + ry }, kind: 'bend' },
      { id: 'tm-d2', p1: { x: cx, y: cy + ry }, p2: { x: cx + rx, y: cy }, kind: 'bend' },
      { id: 'tm-d3', p1: { x: cx + rx, y: cy }, p2: { x: cx, y: cy - ry }, kind: 'bend' },
      { id: 'tm-d4', p1: { x: cx, y: cy - ry }, p2: { x: cx - rx, y: cy }, kind: 'bend' },
    ],
    dimensions: [
      { id: 'tm-w', p1: { x: 0, y: mainLen }, p2: { x: circ1 + lap, y: mainLen }, label: `CIRC ${circ1} (+${lap})`, offset: 36 },
      { id: 'tm-l', p1: { x: circ1 + lap, y: 0 }, p2: { x: circ1 + lap, y: mainLen }, label: `LEN ${mainLen} mm`, offset: 36 },
    ],
    quantityPerFitting: 1,
  });

  const branchLen = Math.max(120, Math.round(D2 * 0.55));
  const br = buildRoundBranchContour(D1, D2, branchLen, tapDeg, lap);
  const branchPart = buildPart(item, settings, {
    partSuffix: 'tee-branch',
    partName: `Fishmouth Branch (Ø${D2} @ ${tapDeg}°)`,
    foldCount: 0,
    foldTypeLabel: `Saddle-Cut Branch (${tapDeg}°)`,
    outerContour: br.outer,
    bendLines: br.bendLines,
    dimensions: [
      { id: 'tb-c', p1: { x: 0, y: 0 }, p2: { x: Math.PI * D2, y: 0 }, label: `CIRC ${Math.round(Math.PI * D2)} mm`, offset: -28 },
    ],
    quantityPerFitting: 1,
  });

  return [mainPart, branchPart];
}

/**
 * 14. Round Saddle Tap -> Contoured Collar + Flared Saddle Base
 */
function unfoldRoundSaddleTap(item: DuctItem, settings: FabricationSettings): FlatPatternPart[] {
  const D1 = Math.max(100, item.width1);
  const D2 = Math.max(80, Math.min(D1, item.width2 || Math.round(D1 * 0.5)));
  const tapLen = Math.max(100, item.lengthOrRadius || 180);
  const tapDeg = Math.min(90, Math.max(30, item.angle || 90));
  const S = getLockProfile(settings.seamType, settings);
  const lap = Math.max(12, S.maleMm + 6);

  const br = buildRoundBranchContour(D1, D2, tapLen, tapDeg, lap);
  return [
    buildPart(item, settings, {
      partSuffix: 'saddle-tap',
      partName: `Saddle Tap Ø${D2} on Ø${D1} (${tapDeg}°)`,
      foldCount: 0,
      foldTypeLabel: 'Contoured Saddle Collar',
      outerContour: br.outer,
      bendLines: br.bendLines,
      dimensions: [
        { id: 'st-c', p1: { x: 0, y: 0 }, p2: { x: Math.PI * D2, y: 0 }, label: `π×Ø${D2} = ${Math.round(Math.PI * D2)} mm`, offset: -28 },
      ],
      quantityPerFitting: 1,
    }),
  ];
}

/**
 * 15. Round End Cap -> Circular Disc + Crimped Insertion Skirt
 */
function unfoldRoundEndCap(item: DuctItem, settings: FabricationSettings): FlatPatternPart[] {
  const Dia = Math.max(80, item.width1);
  const R = Dia * 0.5;
  const skirtLen = Math.max(25, item.lengthOrRadius || 40);
  const hem = 12;
  const outerR = R + hem;
  const steps = 32;

  const discOuter: Point2D[] = [];
  const discNet: Point2D[] = [];
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    discOuter.push({ x: outerR * Math.cos(a), y: outerR * Math.sin(a) });
    discNet.push({ x: R * Math.cos(a), y: R * Math.sin(a) });
  }

  const discPart = buildPart(item, settings, {
    partSuffix: 'rnd-cap-disc',
    partName: `Round Cap Disc (Ø${Dia})`,
    foldCount: 0,
    foldTypeLabel: 'Circular Blank + Edge Bead',
    outerContour: discOuter,
    netContour: discNet,
    bendLines: [
      { id: 'rc-cx', p1: { x: -R, y: 0 }, p2: { x: R, y: 0 }, kind: 'center', label: `Ø${Dia}` },
      { id: 'rc-cy', p1: { x: 0, y: -R }, p2: { x: 0, y: R }, kind: 'center' },
    ],
    dimensions: [
      { id: 'rc-d', p1: { x: -outerR, y: 0 }, p2: { x: outerR, y: 0 }, label: `Ø${Dia} (+${hem * 2} = ${Dia + hem * 2})`, offset: outerR + 24 },
    ],
    quantityPerFitting: 1,
  });

  const circ = Number((Math.PI * Dia).toFixed(1));
  const { outer: skOut, net: skNet } = makeNotchedRectContour(circ, skirtLen, 0, 15, 0, 0);
  const skirtPart = buildPart(item, settings, {
    partSuffix: 'rnd-cap-skirt',
    partName: `Cap Insertion Skirt (Ø${Dia})`,
    foldCount: 0,
    foldTypeLabel: 'Rolled Crimp Skirt',
    outerContour: skOut,
    netContour: skNet,
    bendLines: [{ id: 'rcs-sm', p1: { x: circ, y: 0 }, p2: { x: circ, y: skirtLen }, kind: 'seam', label: '+15' }],
    dimensions: [
      { id: 'rcs-w', p1: { x: 0, y: skirtLen }, p2: { x: circ + 15, y: skirtLen }, label: `CIRC ${circ} + 15`, offset: 28 },
    ],
    quantityPerFitting: 1,
  });

  return [discPart, skirtPart];
}

/**
 * 16. Custom DXF Library Part -> Uses uploaded DXF contour + bend marks scaled to W1×D1
 */
function unfoldCustomDxf(item: DuctItem, settings: FabricationSettings): FlatPatternPart[] {
  const W = Math.max(50, item.width1 || 400);
  const H = Math.max(50, item.depth1 || 300);

  if (item.customData && item.customData.outerContour.length >= 3) {
    const scaled = scaleCustomPartGeometry(item.customData, W, H);
    const bendCount = scaled.bendLines.filter((b) => b.kind === 'bend').length;
    return [
      buildPart(item, settings, {
        partSuffix: 'custom-dxf',
        partName: item.customData.name || 'Custom DXF Part',
        foldCount: bendCount,
        foldTypeLabel:
          bendCount > 0 ? `Custom DXF (${bendCount} bends)` : 'Custom DXF Profile',
        outerContour: scaled.outerContour,
        bendLines: scaled.bendLines,
        dimensions: [
          {
            id: 'cdxf-w',
            p1: { x: 0, y: scaled.bboxHeight },
            p2: { x: scaled.bboxWidth, y: scaled.bboxHeight },
            label: `W ${Math.round(scaled.bboxWidth)} mm`,
            offset: 38,
          },
          {
            id: 'cdxf-h',
            p1: { x: scaled.bboxWidth, y: 0 },
            p2: { x: scaled.bboxWidth, y: scaled.bboxHeight },
            label: `H ${Math.round(scaled.bboxHeight)} mm`,
            offset: 42,
          },
        ],
        quantityPerFitting: 1,
      }),
    ];
  }

  // Fallback rectangle if Custom DXF row was added without template contour
  const { outer, net } = makeNotchedRectContour(W, H, 0, 0, 0, 0);
  return [
    buildPart(item, settings, {
      partSuffix: 'custom-dxf',
      partName: 'Custom DXF Blank',
      foldCount: 0,
      foldTypeLabel: 'Custom DXF Profile',
      outerContour: outer,
      netContour: net,
      bendLines: [],
      dimensions: [
        { id: 'cdxf-fw', p1: { x: 0, y: H }, p2: { x: W, y: H }, label: `W ${W} mm`, offset: 36 },
        { id: 'cdxf-fh', p1: { x: W, y: 0 }, p2: { x: W, y: H }, label: `H ${H} mm`, offset: 40 },
      ],
      quantityPerFitting: 1,
    }),
  ];
}

/**
 * Specialized Item Library flat-pattern unfolding with cutouts, holes, blades, plain hood tops, and VAV boxes
 */
function unfoldLibraryItem(
  item: DuctItem,
  settings: FabricationSettings
): FlatPatternPart[] | null {
  const specs = item.custom_specs;
  const libId = item.lib_id;
  if (!libId || !specs) return null;

  const S = getLockProfile(settings.seamType, settings);
  const F = getFlangeAllowanceMm(item.flangeType, settings);

  // 1. Volume Control Damper (ACC-VCD) -> Casing with Axle/Actuator Holes + Blades with Pin Holes + Bracket
  if (libId === 'lib-acc-vcd' || (specs.blade_action !== undefined && specs.operation !== undefined)) {
    const isRound = specs.shape === 'Round';
    const diaOrH = Math.max(80, Number(specs.height_or_dia_mm) || item.depth1 || 300);
    const W = isRound ? diaOrH : Math.max(80, Number(specs.width_mm) || item.width1 || 500);
    const D = Math.max(80, Number(specs.depth_mm) || item.lengthOrRadius || 150);

    // Actuator / Manual Quadrant Standoff Mounting Bracket (with shaft & bolt holes)
    const brW = 100;
    const brH = 75;
    const bracketContour = makeNotchedRectContour(brW, brH, 0, 0, 22, 0);
    const bracketHoles: Point2D[][] = [
      makeCircleHole(brW * 0.5, 22 + brH * 0.55, 14, 16), // center spindle clearance bore
      makeCircleHole(22, 11, 7, 12),
      makeCircleHole(brW - 22, 11, 7, 12),
      makeCircleHole(24, 22 + brH * 0.28, 6.5, 12),
      makeCircleHole(brW - 24, 22 + brH * 0.28, 6.5, 12),
    ];
    const bracketPart = buildPart(item, settings, {
      partSuffix: 'vcd-bracket',
      partName: `${specs.operation === 'Manual Quadrant' ? 'Quadrant' : 'Actuator'} Bracket Plate`,
      foldCount: 1,
      foldTypeLabel: 'Folded Standoff Bracket + Bolt Holes',
      outerContour: bracketContour.outer,
      netContour: bracketContour.net,
      innerHoles: bracketHoles,
      bendLines: [
        { id: 'vcd-brk-b', p1: { x: 0, y: 22 }, p2: { x: brW, y: 22 }, kind: 'bend', label: '90° FOOT', angleDeg: 90 },
      ],
      dimensions: [
        { id: 'vcd-brk-w', p1: { x: 0, y: 22 + brH }, p2: { x: brW, y: 22 + brH }, label: `${brW}×${brH + 22} (5 Holes)`, offset: 30 },
      ],
      quantityPerFitting: 1,
    });

    if (isRound) {
      const circ = Math.round(Math.PI * diaOrH);
      const lap = Math.max(15, S.maleMm + 6);
      const { outer, net } = makeNotchedRectContour(circ, D, 0, lap, F, F);
      const sleeveHoles: Point2D[][] = [
        // Two opposite 12mm spindle bearing bores
        makeCircleHole(circ * 0.25, F + D * 0.5, 12, 16),
        makeCircleHole(circ * 0.75, F + D * 0.5, 12, 16),
        // Two 7mm bracket mounting screw holes flanking the first spindle
        makeCircleHole(circ * 0.25 - 28, F + D * 0.5 - 16, 7, 12),
        makeCircleHole(circ * 0.25 - 28, F + D * 0.5 + 16, 7, 12),
      ];
      const casingPart = buildPart(item, settings, {
        partSuffix: 'vcd-sleeve',
        partName: `VCD Round Casing (Ø${diaOrH} · Axle & Bracket Holes)`,
        foldCount: 0,
        foldTypeLabel: 'Rolled Barrel + 4 Shaft/Bracket Holes',
        outerContour: outer,
        netContour: net,
        innerHoles: sleeveHoles,
        bendLines: [
          { id: 'vcd-lap', p1: { x: circ, y: F }, p2: { x: circ, y: F + D }, kind: 'seam', label: `LAP +${lap}` },
        ],
        dimensions: [
          { id: 'vcd-w', p1: { x: 0, y: F + D + F }, p2: { x: circ + lap, y: F + D + F }, label: `πØ${diaOrH} = ${circ} mm`, offset: 32 },
          { id: 'vcd-d', p1: { x: circ + lap, y: 0 }, p2: { x: circ + lap, y: F + D + F }, label: `D ${D} mm`, offset: 36 },
        ],
        quantityPerFitting: 1,
      });

      const bladeDia = Math.max(60, diaOrH - 4);
      const bladeR = bladeDia * 0.5;
      const discOuter: Point2D[] = [];
      for (let i = 0; i < 32; i++) {
        const a = (i / 32) * Math.PI * 2;
        discOuter.push({ x: bladeR * Math.cos(a), y: bladeR * Math.sin(a) });
      }
      const discPart = buildPart(item, settings, {
        partSuffix: 'vcd-blade-disc',
        partName: `Round Damper Blade Disc (Ø${bladeDia})`,
        foldCount: 0,
        foldTypeLabel: 'Laser-Cut Blade + 4 Shaft Clip Holes',
        outerContour: discOuter,
        innerHoles: [
          makeCircleHole(-bladeR * 0.55, 0, 6.5, 12),
          makeCircleHole(-bladeR * 0.2, 0, 6.5, 12),
          makeCircleHole(bladeR * 0.2, 0, 6.5, 12),
          makeCircleHole(bladeR * 0.55, 0, 6.5, 12),
        ],
        bendLines: [
          { id: 'vcd-bd-cl', p1: { x: -bladeR, y: 0 }, p2: { x: bladeR, y: 0 }, kind: 'center', label: 'SHAFT AXIS' },
        ],
        dimensions: [
          { id: 'vcd-bd-d', p1: { x: -bladeR, y: 0 }, p2: { x: bladeR, y: 0 }, label: `BLADE Ø${bladeDia} mm`, offset: bladeR + 24 },
        ],
        quantityPerFitting: 1,
      });

      return [casingPart, discPart, bracketPart];
    }

    // Rectangular VCD
    const bladeCount = Math.max(1, Math.round(diaOrH / 125));
    const bladePitch = diaOrH / bladeCount;
    const perim = 2 * (W + diaOrH);
    const { outer, net } = makeNotchedRectContour(perim, D, S.maleMm, S.femaleMm, F, F);
    const bx1 = S.maleMm + W; // Right wall start (D)
    const bx2 = bx1 + diaOrH;
    const bx3 = bx2 + W; // Left wall start (D)

    const casingHoles: Point2D[][] = [];
    for (let b = 0; b < bladeCount; b++) {
      const bladeOffset = (b + 0.5) * bladePitch;
      // Right side wall axle hole
      casingHoles.push(makeCircleHole(bx1 + bladeOffset, F + D * 0.5, 12, 14));
      // Left side wall opposing axle hole
      casingHoles.push(makeCircleHole(bx3 + (diaOrH - bladeOffset), F + D * 0.5, 12, 14));
    }
    // Actuator / quadrant bracket mounting holes centered on drive wall
    casingHoles.push(makeCircleHole(bx1 + diaOrH * 0.5 - 24, F + D * 0.5 - 18, 7, 12));
    casingHoles.push(makeCircleHole(bx1 + diaOrH * 0.5 + 24, F + D * 0.5 - 18, 7, 12));

    const framePart = buildPart(item, settings, {
      partSuffix: 'vcd-frame',
      partName: `VCD Frame Wrapper (${W}×${diaOrH} · ${bladeCount}×2 Axle Holes)`,
      foldCount: 3,
      foldTypeLabel: `4-Sided Sleeve + ${casingHoles.length} Holes`,
      outerContour: outer,
      netContour: net,
      innerHoles: casingHoles,
      bendLines: [
        { id: 'vcd-b1', p1: { x: bx1, y: F }, p2: { x: bx1, y: F + D }, kind: 'bend', angleDeg: 90 },
        { id: 'vcd-b2', p1: { x: bx2, y: F }, p2: { x: bx2, y: F + D }, kind: 'bend', angleDeg: 90 },
        { id: 'vcd-b3', p1: { x: bx3, y: F }, p2: { x: bx3, y: F + D }, kind: 'bend', angleDeg: 90 },
      ],
      dimensions: [
        { id: 'vcd-pw', p1: { x: 0, y: F + D + F }, p2: { x: S.maleMm + perim + S.femaleMm, y: F + D + F }, label: `2(W+H) = ${perim} mm`, offset: 36 },
        { id: 'vcd-pd', p1: { x: S.maleMm + perim + S.femaleMm, y: 0 }, p2: { x: S.maleMm + perim + S.femaleMm, y: F + D + F }, label: `DEPTH ${D} mm`, offset: 36 },
      ],
      quantityPerFitting: 1,
    });

    // Individual Damper Blades with Spindle + Linkage Pin Holes
    const bladeLen = Math.max(60, W - 6);
    const bladeBlankH = Math.round(bladePitch + 24);
    const bladeGeo = makeNotchedRectContour(bladeLen, bladeBlankH, 0, 0, 0, 0);
    const bladeHoles: Point2D[][] = [
      // Left & Right spindle bore / end-pin mounting holes
      makeCircleHole(20, bladeBlankH * 0.5, 10, 14),
      makeCircleHole(bladeLen - 20, bladeBlankH * 0.5, 10, 14),
      // Drive linkage pin & center stiffener rivet holes
      makeCircleHole(bladeLen * 0.25, bladeBlankH * 0.5, 6, 12),
      makeCircleHole(bladeLen * 0.5, bladeBlankH * 0.5, 6, 12),
      makeCircleHole(bladeLen * 0.75, bladeBlankH * 0.5, 6, 12),
    ];
    const bladePart = buildPart(item, settings, {
      partSuffix: 'vcd-blade',
      partName: `Damper Blade (${bladeLen}×${bladeBlankH} · Axle & Pin Holes)`,
      foldCount: 2,
      foldTypeLabel: `${specs.blade_action ?? 'Opposed'} Airfoil Blade + 5 Holes`,
      outerContour: bladeGeo.outer,
      netContour: bladeGeo.net,
      innerHoles: bladeHoles,
      bendLines: [
        { id: 'bl-v1', p1: { x: 0, y: bladeBlankH * 0.28 }, p2: { x: bladeLen, y: bladeBlankH * 0.28 }, kind: 'bend', label: '30° LIP', angleDeg: 30 },
        { id: 'bl-v2', p1: { x: 0, y: bladeBlankH * 0.72 }, p2: { x: bladeLen, y: bladeBlankH * 0.72 }, kind: 'bend', label: '30° LIP', angleDeg: 30 },
        { id: 'bl-cl', p1: { x: 0, y: bladeBlankH * 0.5 }, p2: { x: bladeLen, y: bladeBlankH * 0.5 }, kind: 'center', label: 'AXLE LINE' },
      ],
      dimensions: [
        { id: 'bl-w', p1: { x: 0, y: bladeBlankH }, p2: { x: bladeLen, y: bladeBlankH }, label: `BLADE W ${bladeLen} mm`, offset: 30 },
        { id: 'bl-h', p1: { x: bladeLen, y: 0 }, p2: { x: bladeLen, y: bladeBlankH }, label: `${bladeBlankH} mm`, offset: 30 },
      ],
      quantityPerFitting: bladeCount,
    });

    // Blade Linkage Drive Bar
    const barH = Math.max(80, Math.round(diaOrH - 30));
    const barW = 24;
    const barGeo = makeNotchedRectContour(barW, barH, 0, 0, 0, 0);
    const barHoles: Point2D[][] = [];
    for (let b = 0; b < bladeCount; b++) {
      barHoles.push(
        makeCircleHole(
          barW * 0.5,
          Math.max(12, Math.min(barH - 12, ((b + 0.5) / bladeCount) * barH)),
          6.5,
          12
        )
      );
    }
    const linkagePart = buildPart(item, settings, {
      partSuffix: 'vcd-linkage',
      partName: `Blade Drive Linkage Bar (${barW}×${barH})`,
      foldCount: 0,
      foldTypeLabel: `Linkage Strip + ${bladeCount} Pin Holes`,
      outerContour: barGeo.outer,
      netContour: barGeo.net,
      innerHoles: barHoles,
      bendLines: [],
      dimensions: [
        { id: 'lnk-h', p1: { x: barW, y: 0 }, p2: { x: barW, y: barH }, label: `LINK ${barH} mm`, offset: 26 },
      ],
      quantityPerFitting: 1,
    });

    return [framePart, bladePart, linkagePart, bracketPart];
  }

  // 2. Kitchen Hood - Island & Wall Mounted (PLAIN TOP WITHOUT OPENING + Centered or Side Flat)
  if (
    libId === 'lib-hood-isl' ||
    libId === 'lib-hood-wall' ||
    specs.baffle_filter_qty !== undefined
  ) {
    const isIsland = libId === 'lib-hood-isl' || specs.height_mm !== undefined;
    const L = Math.max(400, Number(specs.length_mm) || item.width1 || 2000);
    const W = Math.max(400, Number(specs.width_mm) || item.depth1 || 1100);
    const frontH = Math.max(200, Number(isIsland ? specs.height_mm : specs.front_height_mm) || 450);
    const rearH = Math.max(200, Number(isIsland ? specs.height_mm : specs.rear_height_mm) || 600);
    const spigotSize = String(specs.exhaust_spigot_size ?? '500×350');
    const spigotNums = spigotSize.replace(/[Øø]/g, '').match(/\d+(\.\d+)?/g);
    const spW = spigotNums && spigotNums[0] ? Math.max(150, Number(spigotNums[0])) : 500;
    const spD = spigotNums && spigotNums[1] ? Math.max(150, Number(spigotNums[1])) : 350;

    const hoodAlign = String(specs.hood_alignment ?? 'Centered');
    const isLeftFlat = hoodAlign === 'Left Side Flat' || hoodAlign === 'Side Flat (Left)';
    const isRightFlat = hoodAlign === 'Right Side Flat' || hoodAlign === 'Side Flat (Right)';
    const isFrontFlat = isIsland && hoodAlign === 'Side Flat (Front)';
    const isRearFlat = isIsland && hoodAlign === 'Side Flat (Rear)';

    // Canopy crown proportions (plain solid top deck, no cutout opening!)
    const crownL = Math.min(L, Math.max(Math.round(L * 0.65), spW + 160));
    const crownW = Math.min(W, Math.max(Math.round(W * 0.55), spD + 140));
    const b1L = isLeftFlat ? 0 : isRightFlat ? L - crownL : (L - crownL) / 2;
    const b1R = b1L + crownL;
    const b1FrontOffset = isIsland
      ? isFrontFlat
        ? 0
        : isRearFlat
          ? W - crownW
          : (W - crownW) / 2
      : W - crownW; // Wall hood rear is always flat against the wall
    const b1RearOffset = W - (b1FrontOffset + crownW);

    const hem = 35;
    const lap = 25;
    const parts: FlatPatternPart[] = [];

    // 2A. PLAIN TOP CANOPY DECK (NO CUTOUT OPENING -> cut during site installation)
    const topDeck = makeNotchedRectContour(crownL, crownW, lap, lap, lap, lap);
    parts.push(
      buildPart(item, settings, {
        partSuffix: 'hood-top-plain',
        partName: `Hood Top Deck — PLAIN NO OPENING (${crownL}×${crownW})`,
        foldCount: 0,
        foldTypeLabel: `Plain Top (Field-Cut Spigot ${spW}×${spD})`,
        outerContour: topDeck.outer,
        netContour: topDeck.net,
        // Intentionally NO innerHoles: top of hood stays completely plain for site installation cutout!
        bendLines: [
          { id: 'ht-s1', p1: { x: lap, y: lap }, p2: { x: lap + crownL, y: lap }, kind: 'seam', label: `SEAM +${lap}` },
          { id: 'ht-s2', p1: { x: lap, y: lap + crownW }, p2: { x: lap + crownL, y: lap + crownW }, kind: 'seam' },
        ],
        dimensions: [
          { id: 'ht-l', p1: { x: lap, y: lap + crownW }, p2: { x: lap + crownL, y: lap + crownW }, label: `TOP DECK ${crownL}×${crownW} (PLAIN)`, offset: 38 },
        ],
        quantityPerFitting: 1,
      })
    );

    // 2B. Front Apron & Rear Apron (or Wall Back Panel)
    const frontSlant = Math.round(Math.hypot(frontH, b1FrontOffset));
    const frontApron = buildTrapezoidPanel(0, L, b1L, b1R, frontSlant, hem, lap, lap);
    parts.push(
      buildPart(item, settings, {
        partSuffix: 'hood-front',
        partName: `Hood Front Apron (${L}→${crownL} · ${hoodAlign})`,
        foldCount: 2,
        foldTypeLabel: isFrontFlat ? 'Vertical Front Apron' : 'Sloped Front Canopy Apron',
        outerContour: frontApron.outer,
        netContour: frontApron.net,
        bendLines: frontApron.bendLines,
        dimensions: [
          { id: 'hf-w', p1: { x: 0, y: 0 }, p2: { x: L, y: 0 }, label: `BASE L ${L} mm`, offset: -28 },
          { id: 'hf-s', p1: { x: L + lap, y: hem }, p2: { x: L + lap, y: hem + frontSlant }, label: `SLOPE ${frontSlant}`, offset: 36 },
        ],
        quantityPerFitting: 1,
      })
    );

    if (isIsland) {
      const rearSlant = Math.round(Math.hypot(rearH, b1RearOffset));
      const rearApron = buildTrapezoidPanel(0, L, b1L, b1R, rearSlant, hem, lap, lap);
      parts.push(
        buildPart(item, settings, {
          partSuffix: 'hood-rear',
          partName: `Island Hood Rear Apron (${L}→${crownL})`,
          foldCount: 2,
          foldTypeLabel: isRearFlat ? 'Vertical Rear Apron' : 'Sloped Rear Apron',
          outerContour: rearApron.outer,
          netContour: rearApron.net,
          bendLines: rearApron.bendLines,
          dimensions: [
            { id: 'hr-w', p1: { x: 0, y: 0 }, p2: { x: L, y: 0 }, label: `REAR L ${L} mm`, offset: -28 },
          ],
          quantityPerFitting: 1,
        })
      );
    } else {
      const wallBack = buildTrapezoidPanel(0, L, b1L, b1R, rearH, hem, lap, lap);
      parts.push(
        buildPart(item, settings, {
          partSuffix: 'hood-backwall',
          partName: `Wall Hood Flush Back Sheet (${L}×${rearH})`,
          foldCount: 1,
          foldTypeLabel: 'Flush Wall Back Panel',
          outerContour: wallBack.outer,
          netContour: wallBack.net,
          bendLines: wallBack.bendLines,
          dimensions: [
            { id: 'hw-w', p1: { x: 0, y: 0 }, p2: { x: L, y: 0 }, label: `WALL BACK ${L}×${rearH}`, offset: -28 },
          ],
          quantityPerFitting: 1,
        })
      );
    }

    // 2C. Left & Right Side Cheek Panels (asymmetric when Side Flat!)
    const leftSlant = Math.round(Math.hypot(Math.max(frontH, rearH), b1L));
    const rightSlant = Math.round(Math.hypot(Math.max(frontH, rearH), L - b1R));
    const sameSides = Math.abs(leftSlant - rightSlant) < 2 && Math.abs(b1L - (L - b1R)) < 2;
    const leftCheek = buildTrapezoidPanel(0, W, b1FrontOffset, b1FrontOffset + crownW, leftSlant, hem, lap, lap);
    parts.push(
      buildPart(item, settings, {
        partSuffix: 'hood-side-l',
        partName: sameSides
          ? `Hood Side End Panels (${W}→${crownW})`
          : isLeftFlat
            ? `Hood Left Flat Side Panel (${W}→${crownW})`
            : `Hood Left Tapered Side (${W}→${crownW})`,
        foldCount: 2,
        foldTypeLabel: isLeftFlat ? 'Flush Left Flat End' : 'Tapered Side End',
        outerContour: leftCheek.outer,
        netContour: leftCheek.net,
        bendLines: leftCheek.bendLines,
        dimensions: [
          { id: 'hsl-w', p1: { x: 0, y: 0 }, p2: { x: W, y: 0 }, label: `W ${W} mm`, offset: -28 },
        ],
        quantityPerFitting: sameSides ? 2 : 1,
      })
    );
    if (!sameSides) {
      const rightCheek = buildTrapezoidPanel(0, W, b1FrontOffset, b1FrontOffset + crownW, rightSlant, hem, lap, lap);
      parts.push(
        buildPart(item, settings, {
          partSuffix: 'hood-side-r',
          partName: isRightFlat
            ? `Hood Right Flat Side Panel (${W}→${crownW})`
            : `Hood Right Tapered Side (${W}→${crownW})`,
          foldCount: 2,
          foldTypeLabel: isRightFlat ? 'Flush Right Flat End' : 'Tapered Side End',
          outerContour: rightCheek.outer,
          netContour: rightCheek.net,
          bendLines: rightCheek.bendLines,
          dimensions: [
            { id: 'hsr-w', p1: { x: 0, y: 0 }, p2: { x: W, y: 0 }, label: `W ${W} mm`, offset: -28 },
          ],
          quantityPerFitting: 1,
        })
      );
    }

    // 2D. Internal Grease Trough Channel (with Ø22mm drain plug hole) & Baffle Filter Channel
    const troughNetW = Math.max(300, L - 20);
    const troughBlank = makeNotchedRectContour(troughNetW, 130, 15, 15, 0, 0);
    parts.push(
      buildPart(item, settings, {
        partSuffix: 'hood-grease-trough',
        partName: `Grease Trough & Baffle Channel (${troughNetW} mm + Drain Hole)`,
        foldCount: 3,
        foldTypeLabel: '3-Fold Trough + Ø22 Drain Hole',
        outerContour: troughBlank.outer,
        netContour: troughBlank.net,
        innerHoles: [makeCircleHole(troughNetW - 45, 65, 22, 18)],
        bendLines: [
          { id: 'hgt-1', p1: { x: 15, y: 35 }, p2: { x: 15 + troughNetW, y: 35 }, kind: 'bend', angleDeg: 90 },
          { id: 'hgt-2', p1: { x: 15, y: 95 }, p2: { x: 15 + troughNetW, y: 95 }, kind: 'bend', angleDeg: 90 },
        ],
        dimensions: [
          { id: 'hgt-l', p1: { x: 0, y: 130 }, p2: { x: troughNetW + 30, y: 130 }, label: `TROUGH ${troughNetW} mm`, offset: 30 },
        ],
        quantityPerFitting: isIsland ? 2 : 1,
      })
    );

    // 2E. Loose Field-Cut Exhaust Spigot Collar (shipped loose to mount on plain top at site)
    const spigotPerim = 2 * (spW + spD);
    const spigotCollar = makeNotchedRectContour(spigotPerim, 110, S.maleMm, S.femaleMm, 25, F);
    parts.push(
      buildPart(item, settings, {
        partSuffix: 'hood-spigot-loose',
        partName: `Loose Site-Cut Exhaust Spigot Collar (${spW}×${spD})`,
        foldCount: 3,
        foldTypeLabel: 'Loose Collar for Plain Top Cut-In',
        outerContour: spigotCollar.outer,
        netContour: spigotCollar.net,
        bendLines: [
          { id: 'hs-b1', p1: { x: S.maleMm + spW, y: 25 }, p2: { x: S.maleMm + spW, y: 135 }, kind: 'bend', angleDeg: 90 },
          { id: 'hs-b2', p1: { x: S.maleMm + spW + spD, y: 25 }, p2: { x: S.maleMm + spW + spD, y: 135 }, kind: 'bend', angleDeg: 90 },
          { id: 'hs-b3', p1: { x: S.maleMm + spW * 2 + spD, y: 25 }, p2: { x: S.maleMm + spW * 2 + spD, y: 135 }, kind: 'bend', angleDeg: 90 },
        ],
        dimensions: [
          { id: 'hs-w', p1: { x: 0, y: 135 + F }, p2: { x: S.maleMm + spigotPerim + S.femaleMm, y: 135 + F }, label: `LOOSE SPIGOT ${spW}×${spD}`, offset: 32 },
        ],
        quantityPerFitting: 1,
      })
    );

    if (specs.makeup_air_plenum) {
      const muaH = 380;
      const muaPlenum = makeNotchedRectContour(L, muaH, lap, lap, 25, 25);
      const slotCount = Math.max(2, Math.floor((L - 120) / 260));
      const slotW = 180;
      const slotStep = (L - 80) / slotCount;
      const muaSlots: Point2D[][] = [];
      for (let i = 0; i < slotCount; i++) {
        muaSlots.push(makeRectHole(lap + 40 + i * slotStep + (slotStep - slotW) * 0.5, 110, slotW, 40));
      }
      parts.push(
        buildPart(item, settings, {
          partSuffix: 'hood-mua',
          partName: `Make-Up Air Plenum Wrapper (${L} mm · ${slotCount} Slot Cutouts)`,
          foldCount: 3,
          foldTypeLabel: `MUA Plenum + ${slotCount} Discharge Slots`,
          outerContour: muaPlenum.outer,
          netContour: muaPlenum.net,
          innerHoles: muaSlots,
          bendLines: [
            { id: 'mua-b1', p1: { x: lap, y: 25 + 180 }, p2: { x: lap + L, y: 25 + 180 }, kind: 'bend', angleDeg: 90 },
          ],
          dimensions: [
            { id: 'hm-l', p1: { x: 0, y: 0 }, p2: { x: L + lap * 2, y: 0 }, label: `MUA ${L} mm`, offset: -28 },
          ],
          quantityPerFitting: 1,
        })
      );
    }

    return parts;
  }

  // 3. Filter Box (BOX-FLT) -> Casing with Service Door Cutout & Latch Holes + Access Door + Filter Holding Rails
  if (libId === 'lib-box-flt' || specs.stages !== undefined) {
    const W = Math.max(150, item.width1 || 600);
    const D = Math.max(150, item.depth1 || 400);
    const L = Math.max(200, Number(specs.box_length_mm) || item.lengthOrRadius || 600);
    const boxW = Math.max(W + 60, 220);
    const boxD = Math.max(D + 60, 220);
    const accessSide = String(specs.access_side ?? 'Right');

    const topBot = makeNotchedRectContour(boxW, L, S.maleMm, S.femaleMm, F, F);
    const bottomDoorCutW = Math.max(120, boxW - 100);
    const sideDoorCutW = Math.max(120, boxD - 80);
    const doorCutLen = Math.max(120, L - 110);

    const sideWallPlain = makeNotchedRectContour(boxD, L, S.maleMm, S.femaleMm, F, F);
    const accessCutoutHole =
      accessSide === 'Bottom'
        ? makeRectHole(S.maleMm + (boxW - bottomDoorCutW) * 0.5, F + (L - doorCutLen) * 0.5, bottomDoorCutW, doorCutLen)
        : makeRectHole(S.maleMm + (boxD - sideDoorCutW) * 0.5, F + (L - doorCutLen) * 0.5, sideDoorCutW, doorCutLen);

    const doorPanelSpan = accessSide === 'Bottom' ? boxW - 20 : boxD - 20;
    const doorCoverLen = Math.max(140, L - 50);
    const doorBlank = makeNotchedRectContour(doorPanelSpan, doorCoverLen, 22, 22, 22, 22);
    const doorLatchHoles: Point2D[][] = [
      makeCircleHole(22 + 22, 22 + 22, 8, 12),
      makeCircleHole(22 + doorPanelSpan - 22, 22 + 22, 8, 12),
      makeCircleHole(22 + 22, 22 + doorCoverLen - 22, 8, 12),
      makeCircleHole(22 + doorPanelSpan - 22, 22 + doorCoverLen - 22, 8, 12),
    ];

    // Internal Filter Holding C-Channel Rails (with mounting rivet holes)
    const railLen = accessSide === 'Bottom' ? boxD - 10 : boxW - 10;
    const railBlank = makeNotchedRectContour(railLen, 85, 0, 0, 0, 0);
    const railHoles: Point2D[][] = [
      makeCircleHole(25, 42.5, 6, 10),
      makeCircleHole(railLen * 0.5, 42.5, 6, 10),
      makeCircleHole(railLen - 25, 42.5, 6, 10),
    ];

    const parts: FlatPatternPart[] = [
      buildPart(item, settings, {
        partSuffix: 'fbox-tb',
        partName:
          accessSide === 'Bottom'
            ? `Filter Box Top & Access Bottom (${boxW}×${L})`
            : `Filter Box Top/Bottom (${boxW}×${L})`,
        foldCount: 2,
        foldTypeLabel: accessSide === 'Bottom' ? 'Housing + Bottom Door Cutout' : 'Housing Panel',
        outerContour: topBot.outer,
        netContour: topBot.net,
        innerHoles: accessSide === 'Bottom' ? [accessCutoutHole] : undefined,
        bendLines: [],
        dimensions: [{ id: 'fb-w', p1: { x: 0, y: L + F * 2 }, p2: { x: boxW + S.maleMm + S.femaleMm, y: L + F * 2 }, label: `${boxW}×${L} mm`, offset: 36 }],
        quantityPerFitting: accessSide === 'Bottom' ? 1 : 2,
      }),
    ];

    if (accessSide === 'Bottom') {
      parts.push(
        buildPart(item, settings, {
          partSuffix: 'fbox-top-plain',
          partName: `Filter Box Top Plain Panel (${boxW}×${L})`,
          foldCount: 0,
          foldTypeLabel: 'Plain Top Panel',
          outerContour: topBot.outer,
          netContour: topBot.net,
          bendLines: [],
          dimensions: [{ id: 'fbt-w', p1: { x: 0, y: L + F * 2 }, p2: { x: boxW + S.maleMm + S.femaleMm, y: L + F * 2 }, label: `${boxW}×${L} mm`, offset: 36 }],
          quantityPerFitting: 1,
        }),
        buildPart(item, settings, {
          partSuffix: 'fbox-sides',
          partName: `Filter Box Side Walls (${boxD}×${L})`,
          foldCount: 0,
          foldTypeLabel: 'Side Housing',
          outerContour: sideWallPlain.outer,
          netContour: sideWallPlain.net,
          bendLines: [],
          dimensions: [{ id: 'fs-w', p1: { x: 0, y: L + F * 2 }, p2: { x: boxD + S.maleMm + S.femaleMm, y: L + F * 2 }, label: `${boxD}×${L} mm`, offset: 36 }],
          quantityPerFitting: 2,
        })
      );
    } else {
      const accessWallHoles: Point2D[][] = [
        accessCutoutHole,
        makeCircleHole(S.maleMm + 18, F + 28, 7, 12),
        makeCircleHole(S.maleMm + boxD - 18, F + 28, 7, 12),
        makeCircleHole(S.maleMm + 18, F + L - 28, 7, 12),
        makeCircleHole(S.maleMm + boxD - 18, F + L - 28, 7, 12),
      ];
      parts.push(
        buildPart(item, settings, {
          partSuffix: 'fbox-access-wall',
          partName: `Access Side Wall (${accessSide} · Door Cutout + Latch Holes)`,
          foldCount: 0,
          foldTypeLabel: 'Cutout Wall + 4 Latch Holes',
          outerContour: sideWallPlain.outer,
          netContour: sideWallPlain.net,
          innerHoles: accessWallHoles,
          bendLines: [],
          dimensions: [{ id: 'faw-w', p1: { x: 0, y: L + F * 2 }, p2: { x: boxD + S.maleMm + S.femaleMm, y: L + F * 2 }, label: `${boxD}×${L} (CUTOUT)`, offset: 36 }],
          quantityPerFitting: 1,
        }),
        buildPart(item, settings, {
          partSuffix: 'fbox-back-wall',
          partName: `Opposite Side Wall (${boxD}×${L})`,
          foldCount: 0,
          foldTypeLabel: 'Solid Side Wall',
          outerContour: sideWallPlain.outer,
          netContour: sideWallPlain.net,
          bendLines: [],
          dimensions: [{ id: 'fbw-w', p1: { x: 0, y: L + F * 2 }, p2: { x: boxD + S.maleMm + S.femaleMm, y: L + F * 2 }, label: `${boxD}×${L} mm`, offset: 36 }],
          quantityPerFitting: 1,
        })
      );
    }

    parts.push(
      buildPart(item, settings, {
        partSuffix: 'fbox-door',
        partName: `Service Access Door (${accessSide} · Cam-Latch Holes)`,
        foldCount: 4,
        foldTypeLabel: '4-Fold Cover Door + 4 Latch Holes',
        outerContour: doorBlank.outer,
        netContour: doorBlank.net,
        innerHoles: doorLatchHoles,
        bendLines: [
          { id: 'fbd-1', p1: { x: 22, y: 22 }, p2: { x: 22 + doorPanelSpan, y: 22 }, kind: 'bend', angleDeg: 90 },
          { id: 'fbd-2', p1: { x: 22, y: 22 + doorCoverLen }, p2: { x: 22 + doorPanelSpan, y: 22 + doorCoverLen }, kind: 'bend', angleDeg: 90 },
        ],
        dimensions: [{ id: 'fd-w', p1: { x: 0, y: doorCoverLen + 44 }, p2: { x: doorPanelSpan + 44, y: doorCoverLen + 44 }, label: `DOOR ${doorPanelSpan}×${doorCoverLen}`, offset: 32 }],
        quantityPerFitting: 1,
      }),
      buildPart(item, settings, {
        partSuffix: 'fbox-rails',
        partName: `Filter Holding C-Channel Rails (${specs.stages ?? 'Pre-Filter'})`,
        foldCount: 2,
        foldTypeLabel: 'U-Channel Track + 3 Rivet Holes',
        outerContour: railBlank.outer,
        netContour: railBlank.net,
        innerHoles: railHoles,
        bendLines: [
          { id: 'fbr-1', p1: { x: 0, y: 25 }, p2: { x: railLen, y: 25 }, kind: 'bend', angleDeg: 90 },
          { id: 'fbr-2', p1: { x: 0, y: 60 }, p2: { x: railLen, y: 60 }, kind: 'bend', angleDeg: 90 },
        ],
        dimensions: [{ id: 'fbr-w', p1: { x: 0, y: 85 }, p2: { x: railLen, y: 85 }, label: `RAIL ${railLen} mm`, offset: 28 }],
        quantityPerFitting: specs.stages === 'Pre-Filter Only' ? 2 : 4,
      })
    );

    return parts;
  }

  // 4. VAV Box Assembly (UNIT-VAV) -> Complete Box Casing, Inlet Spigot Plate Cutout, Spigot, Damper Disc, DDC Box & Discharge Plenum
  if (libId === 'lib-unit-vav' || specs.vav_type !== undefined) {
    const dia = Math.max(100, Number(specs.inlet_dia_mm) || 250);
    const lining = Number(specs.acoustic_lining_mm) || 0;
    const isFreeIssue = specs.unit_supply === 'Client Free-Issue';
    const isMultiSpigot = specs.discharge_config === 'Multi-Spigot Plenum';
    const hasReheat =
      specs.vav_type === 'Electric Reheat' || specs.vav_type === 'Hot Water Reheat';

    const boxW = Math.max(200, Number(specs.box_width_mm) || Math.round((dia + lining * 2) * 1.25));
    const boxH = Math.max(180, Number(specs.box_height_mm) || Math.round(dia + lining * 2));
    const boxL = Math.max(350, Number(specs.box_length_mm) || (hasReheat ? 950 : 750));

    const parts: FlatPatternPart[] = [];

    if (!isFreeIssue) {
      // 4A. 4-Wall Rectangular VAV Box Casing Wrapper with DDC & Sensor Access Holes
      const perim = 2 * (boxW + boxH);
      const { outer: casOut, net: casNet } = makeNotchedRectContour(perim, boxL, S.maleMm, S.femaleMm, F, F);
      const bx1 = S.maleMm + boxW;
      const bx2 = bx1 + boxH;
      const bx3 = bx2 + boxW;
      const casingHoles: Point2D[][] = [
        // DDC Wiring pass-through + sensor tap holes on side wall
        makeCircleHole(bx1 + boxH * 0.5, F + boxL * 0.25, 22, 16),
        makeCircleHole(bx1 + boxH * 0.35, F + boxL * 0.14, 10, 12),
        makeCircleHole(bx1 + boxH * 0.65, F + boxL * 0.14, 10, 12),
        // Controller box mounting screw holes
        makeCircleHole(bx1 + boxH * 0.5 - 55, F + boxL * 0.25 - 45, 6, 10),
        makeCircleHole(bx1 + boxH * 0.5 + 55, F + boxL * 0.25 + 45, 6, 10),
      ];
      if (hasReheat) {
        // Reheat element / coil header access cutout on opposite side wall
        casingHoles.push(
          makeRectHole(bx3 + 25, F + boxL * 0.58, Math.max(60, boxH - 50), Math.round(boxL * 0.28))
        );
      }

      parts.push(
        buildPart(item, settings, {
          partSuffix: 'vav-casing',
          partName: `VAV Box Casing Wrap (${boxW}×${boxH}×${boxL})`,
          foldCount: 3,
          foldTypeLabel: `4-Wall Box Casing + ${casingHoles.length} Cutouts/Holes`,
          outerContour: casOut,
          netContour: casNet,
          innerHoles: casingHoles,
          bendLines: [
            { id: 'vav-b1', p1: { x: bx1, y: F }, p2: { x: bx1, y: F + boxL }, kind: 'bend', label: '90°', angleDeg: 90 },
            { id: 'vav-b2', p1: { x: bx2, y: F }, p2: { x: bx2, y: F + boxL }, kind: 'bend', label: '90°', angleDeg: 90 },
            { id: 'vav-b3', p1: { x: bx3, y: F }, p2: { x: bx3, y: F + boxL }, kind: 'bend', label: '90°', angleDeg: 90 },
          ],
          dimensions: [
            { id: 'vav-w', p1: { x: 0, y: F + boxL + F }, p2: { x: S.maleMm + perim + S.femaleMm, y: F + boxL + F }, label: `BOX PERIM ${perim} mm`, offset: 36 },
            { id: 'vav-l', p1: { x: S.maleMm + perim + S.femaleMm, y: 0 }, p2: { x: S.maleMm + perim + S.femaleMm, y: F + boxL + F }, label: `BOX LEN ${boxL}`, offset: 36 },
          ],
          quantityPerFitting: 1,
        })
      );

      // 4B. VAV Inlet End Plate with True Circular Spigot Cutout Øinlet
      const inPlate = makeNotchedRectContour(boxW, boxH, 20, 20, 20, 20);
      const inletHoleDia = Math.min(Math.min(boxW, boxH) - 16, dia);
      const inPlateHoles: Point2D[][] = [
        makeCircleHole(20 + boxW * 0.5, 20 + boxH * 0.5, inletHoleDia, 28),
        makeCircleHole(20 + 18, 20 + 18, 6.5, 10),
        makeCircleHole(20 + boxW - 18, 20 + 18, 6.5, 10),
        makeCircleHole(20 + 18, 20 + boxH - 18, 6.5, 10),
        makeCircleHole(20 + boxW - 18, 20 + boxH - 18, 6.5, 10),
      ];
      parts.push(
        buildPart(item, settings, {
          partSuffix: 'vav-inlet-plate',
          partName: `VAV Inlet Plate (${boxW}×${boxH} · Ø${dia} Cutout)`,
          foldCount: 4,
          foldTypeLabel: `End Plate + Ø${inletHoleDia} Spigot Cutout`,
          outerContour: inPlate.outer,
          netContour: inPlate.net,
          innerHoles: inPlateHoles,
          bendLines: [
            { id: 'vip-1', p1: { x: 20, y: 20 }, p2: { x: 20 + boxW, y: 20 }, kind: 'bend', angleDeg: 90 },
            { id: 'vip-2', p1: { x: 20, y: 20 + boxH }, p2: { x: 20 + boxW, y: 20 + boxH }, kind: 'bend', angleDeg: 90 },
          ],
          dimensions: [
            { id: 'vip-w', p1: { x: 0, y: 40 + boxH }, p2: { x: 40 + boxW, y: 40 + boxH }, label: `${boxW}×${boxH} (Ø${inletHoleDia} HOLE)`, offset: 32 },
          ],
          quantityPerFitting: 1,
        })
      );

      // 4C. Round Inlet Spigot Collar with 2 Opposing Axle Holes + Flow Sensor Probe Holes
      const spCirc = Math.round(Math.PI * dia);
      const spLen = 115;
      const spLap = 18;
      const spGeo = makeNotchedRectContour(spCirc, spLen, 0, spLap, 18, 0);
      parts.push(
        buildPart(item, settings, {
          partSuffix: 'vav-inlet-spigot',
          partName: `VAV Inlet Spigot Barrel (Ø${dia} · Axle & Flow Sensor Holes)`,
          foldCount: 0,
          foldTypeLabel: 'Rolled Spigot + 4 Shaft/Probe Holes',
          outerContour: spGeo.outer,
          netContour: spGeo.net,
          innerHoles: [
            makeCircleHole(spCirc * 0.25, 18 + spLen * 0.55, 12, 14),
            makeCircleHole(spCirc * 0.75, 18 + spLen * 0.55, 12, 14),
            makeCircleHole(spCirc * 0.5, 18 + spLen * 0.28, 9, 12),
            makeCircleHole(spCirc * 0.5, 18 + spLen * 0.75, 9, 12),
          ],
          bendLines: [
            { id: 'vis-s', p1: { x: spCirc, y: 18 }, p2: { x: spCirc, y: 18 + spLen }, kind: 'seam', label: `LAP +${spLap}` },
            { id: 'vis-tab', p1: { x: 0, y: 18 }, p2: { x: spCirc, y: 18 }, kind: 'flange', label: 'TAB +18' },
          ],
          dimensions: [
            { id: 'vis-w', p1: { x: 0, y: 18 + spLen }, p2: { x: spCirc + spLap, y: 18 + spLen }, label: `πØ${dia}=${spCirc} mm`, offset: 30 },
          ],
          quantityPerFitting: 1,
        })
      );

      // 4D. Circular VAV Damper Blade Disc with Shaft Saddle Holes
      const discDia = Math.max(70, dia - 4);
      const discR = discDia * 0.5;
      const discPoly: Point2D[] = [];
      for (let i = 0; i < 32; i++) {
        const a = (i / 32) * Math.PI * 2;
        discPoly.push({ x: discR * Math.cos(a), y: discR * Math.sin(a) });
      }
      parts.push(
        buildPart(item, settings, {
          partSuffix: 'vav-damper-disc',
          partName: `VAV Primary Damper Disc (Ø${discDia} + Axle Holes)`,
          foldCount: 0,
          foldTypeLabel: 'Laser-Cut Blade + 4 Shaft Holes',
          outerContour: discPoly,
          innerHoles: [
            makeCircleHole(-discR * 0.55, 0, 6.5, 12),
            makeCircleHole(-discR * 0.2, 0, 6.5, 12),
            makeCircleHole(discR * 0.2, 0, 6.5, 12),
            makeCircleHole(discR * 0.55, 0, 6.5, 12),
          ],
          bendLines: [
            { id: 'vdd-cl', p1: { x: -discR, y: 0 }, p2: { x: discR, y: 0 }, kind: 'center', label: 'SHAFT AXIS' },
          ],
          dimensions: [
            { id: 'vdd-w', p1: { x: -discR, y: 0 }, p2: { x: discR, y: 0 }, label: `DISC Ø${discDia}`, offset: discR + 22 },
          ],
          quantityPerFitting: 1,
        })
      );

      // 4E. Side DDC Control Enclosure Box Cover (with Gland Knockout Holes)
      const ctrlW = 200;
      const ctrlH = 140;
      const ctrlFlap = 55;
      const ctrlOut = makeNotchedRectContour(ctrlW, ctrlH, ctrlFlap, ctrlFlap, ctrlFlap, ctrlFlap);
      parts.push(
        buildPart(item, settings, {
          partSuffix: 'vav-ctrl-box',
          partName: `DDC Control Enclosure (${ctrlW}×${ctrlH}×${ctrlFlap} · Knockout Holes)`,
          foldCount: 4,
          foldTypeLabel: '4-Fold Cover + 2×Ø22 Knockouts',
          outerContour: ctrlOut.outer,
          netContour: ctrlOut.net,
          innerHoles: [
            makeCircleHole(ctrlFlap + ctrlW * 0.3, ctrlFlap + ctrlH * 0.5, 22, 16),
            makeCircleHole(ctrlFlap + ctrlW * 0.7, ctrlFlap + ctrlH * 0.5, 22, 16),
          ],
          bendLines: [
            { id: 'vcb-1', p1: { x: ctrlFlap, y: ctrlFlap }, p2: { x: ctrlFlap + ctrlW, y: ctrlFlap }, kind: 'bend', angleDeg: 90 },
            { id: 'vcb-2', p1: { x: ctrlFlap, y: ctrlFlap + ctrlH }, p2: { x: ctrlFlap + ctrlW, y: ctrlFlap + ctrlH }, kind: 'bend', angleDeg: 90 },
            { id: 'vcb-3', p1: { x: ctrlFlap, y: ctrlFlap }, p2: { x: ctrlFlap, y: ctrlFlap + ctrlH }, kind: 'bend', angleDeg: 90 },
            { id: 'vcb-4', p1: { x: ctrlFlap + ctrlW, y: ctrlFlap }, p2: { x: ctrlFlap + ctrlW, y: ctrlFlap + ctrlH }, kind: 'bend', angleDeg: 90 },
          ],
          dimensions: [
            { id: 'vcb-w', p1: { x: ctrlFlap, y: ctrlFlap + ctrlH }, p2: { x: ctrlFlap + ctrlW, y: ctrlFlap + ctrlH }, label: `CTRL ${ctrlW}×${ctrlH}`, offset: 48 },
          ],
          quantityPerFitting: 1,
        })
      );
    } else {
      // Client Free-Issue VAV: supply interface box collar around free-issue unit
      const perim = 2 * (boxW + boxH);
      const collarLen = 220;
      const { outer, net } = makeNotchedRectContour(perim, collarLen, S.maleMm, S.femaleMm, F, F);
      parts.push(
        buildPart(item, settings, {
          partSuffix: 'vav-free-collar',
          partName: `Free-Issue VAV Discharge Interface Sleeve (${boxW}×${boxH})`,
          foldCount: 3,
          foldTypeLabel: '4-Wall Interface Collar',
          outerContour: outer,
          netContour: net,
          bendLines: [
            { id: 'vfc-b1', p1: { x: S.maleMm + boxW, y: F }, p2: { x: S.maleMm + boxW, y: F + collarLen }, kind: 'bend', angleDeg: 90 },
          ],
          dimensions: [
            { id: 'vfc-w', p1: { x: 0, y: F * 2 + collarLen }, p2: { x: S.maleMm + perim + S.femaleMm, y: F * 2 + collarLen }, label: `SLEEVE ${perim}×${collarLen}`, offset: 34 },
          ],
          quantityPerFitting: 1,
        })
      );
    }

    // 4F. Multi-Spigot Discharge Plenum Plate + Spigot Collars (when Multi-Spigot Plenum selected)
    if (isMultiSpigot) {
      const spCount = boxW >= 420 ? 3 : 2;
      const outSpDia = Math.max(125, Math.min(200, Math.round(boxH * 0.55)));
      const outPlate = makeNotchedRectContour(boxW, boxH, 20, 20, 20, 20);
      const spHoles: Point2D[][] = [];
      for (let i = 0; i < spCount; i++) {
        const cx = 20 + ((i + 0.5) / spCount) * boxW;
        spHoles.push(makeCircleHole(cx, 20 + boxH * 0.5, outSpDia, 22));
      }
      parts.push(
        buildPart(item, settings, {
          partSuffix: 'vav-multispigot-plate',
          partName: `Multi-Spigot End Plate (${spCount}× Ø${outSpDia} Cutouts)`,
          foldCount: 4,
          foldTypeLabel: `Plenum Cap + ${spCount} Spigot Cutouts`,
          outerContour: outPlate.outer,
          netContour: outPlate.net,
          innerHoles: spHoles,
          bendLines: [],
          dimensions: [
            { id: 'vmp-w', p1: { x: 0, y: boxH + 40 }, p2: { x: boxW + 40, y: boxH + 40 }, label: `${spCount}× Ø${outSpDia} CUTOUTS`, offset: 32 },
          ],
          quantityPerFitting: 1,
        })
      );

      const outCirc = Math.round(Math.PI * outSpDia);
      const outSpCol = makeNotchedRectContour(outCirc, 95, 0, 15, 18, 0);
      parts.push(
        buildPart(item, settings, {
          partSuffix: 'vav-out-spigot',
          partName: `VAV Discharge Spigot Collar (Ø${outSpDia})`,
          foldCount: 0,
          foldTypeLabel: 'Rolled Discharge Spigot',
          outerContour: outSpCol.outer,
          netContour: outSpCol.net,
          bendLines: [{ id: 'vos-s', p1: { x: outCirc, y: 18 }, p2: { x: outCirc, y: 113 }, kind: 'seam', label: 'LAP +15' }],
          dimensions: [
            { id: 'vos-w', p1: { x: 0, y: 113 }, p2: { x: outCirc + 15, y: 113 }, label: `Ø${outSpDia} CIRC ${outCirc}`, offset: 30 },
          ],
          quantityPerFitting: spCount,
        })
      );
    }

    return parts;
  }

  // 5. Gooseneck Duct (FIT-GSN) -> Elbow + Drop Skirt + Bird Mesh Retainer Frame + Base Frame
  if (libId === 'lib-fit-gsn' || specs.drop_length_mm !== undefined) {
    const isRound = specs.shape === 'Round';
    const dropLen = Math.max(100, Number(specs.drop_length_mm) || 350);
    const ang = Number(specs.angle_deg) === 135 ? 135 : 180;
    const baseParts = isRound
      ? unfoldRoundElbow({ ...item, angle: ang, goreCount: 6 }, settings)
      : unfoldRadiusElbow({ ...item, angle: ang }, settings);

    const W = Math.max(80, item.width1 || 500);
    const D = Math.max(80, item.depth1 || 300);
    const skirtW = isRound ? Math.round(Math.PI * W) : 2 * (W + D);
    const { outer, net } = makeNotchedRectContour(skirtW, dropLen, S.maleMm, S.femaleMm, 20, F);
    const dropPart = buildPart(item, settings, {
      partSuffix: 'gsn-drop',
      partName: `Gooseneck Drop Skirt (${ang}° · Drop ${dropLen}mm)`,
      foldCount: isRound ? 0 : 3,
      foldTypeLabel: isRound ? 'Rolled Hood Skirt' : '4-Sided Hood Skirt',
      outerContour: outer,
      netContour: net,
      bendLines: [],
      dimensions: [
        { id: 'gsn-w', p1: { x: 0, y: dropLen + 20 + F }, p2: { x: skirtW + S.maleMm + S.femaleMm, y: dropLen + 20 + F }, label: `SKIRT ${skirtW} mm`, offset: 36 },
      ],
      quantityPerFitting: 1,
    });

    const outParts: FlatPatternPart[] = [...baseParts, dropPart];

    // Bird Screen Retainer Frame (with inner opening cutout & corner rivet holes)
    if (specs.bird_mesh && specs.bird_mesh !== 'None') {
      const frameRim = 25;
      if (isRound) {
        const outerR = W * 0.5 + frameRim;
        const ringOuter: Point2D[] = [];
        for (let i = 0; i < 28; i++) {
          const a = (i / 28) * Math.PI * 2;
          ringOuter.push({ x: outerR * Math.cos(a), y: outerR * Math.sin(a) });
        }
        outParts.push(
          buildPart(item, settings, {
            partSuffix: 'gsn-mesh-frame',
            partName: `Bird Mesh Retainer Ring (Ø${W} · ${specs.bird_mesh})`,
            foldCount: 0,
            foldTypeLabel: 'Screen Ring + Ø Cutout & Rivet Holes',
            outerContour: ringOuter,
            innerHoles: [makeCircleHole(0, 0, Math.max(40, W - 16), 24)],
            bendLines: [],
            dimensions: [{ id: 'gmr-d', p1: { x: -outerR, y: 0 }, p2: { x: outerR, y: 0 }, label: `RING Ø${Math.round(outerR * 2)}`, offset: outerR + 22 }],
            quantityPerFitting: 1,
          })
        );
      } else {
        const fw = W + frameRim * 2;
        const fd = D + frameRim * 2;
        const fGeo = makeNotchedRectContour(fw, fd, 0, 0, 0, 0);
        outParts.push(
          buildPart(item, settings, {
            partSuffix: 'gsn-mesh-frame',
            partName: `Bird Mesh Retainer Frame (${W}×${D} · ${specs.bird_mesh})`,
            foldCount: 0,
            foldTypeLabel: 'Screen Frame + Window Cutout & 4 Rivet Holes',
            outerContour: fGeo.outer,
            netContour: fGeo.net,
            innerHoles: [
              makeRectHole(frameRim, frameRim, W, D),
              makeCircleHole(12, 12, 6, 10),
              makeCircleHole(fw - 12, 12, 6, 10),
              makeCircleHole(12, fd - 12, 6, 10),
              makeCircleHole(fw - 12, fd - 12, 6, 10),
            ],
            bendLines: [],
            dimensions: [{ id: 'gmf-w', p1: { x: 0, y: fd }, p2: { x: fw, y: fd }, label: `MESH FRAME ${fw}×${fd}`, offset: 30 }],
            quantityPerFitting: 1,
          })
        );
      }
    }

    // Curb / Angle Base Mounting Flange with Bolt Holes when Angle Iron Frame
    if (specs.base_flange === 'Angle Iron Frame') {
      const rim = 40;
      const bw = W + rim * 2;
      const bd = D + rim * 2;
      const bGeo = makeNotchedRectContour(bw, bd, 0, 0, 0, 0);
      outParts.push(
        buildPart(item, settings, {
          partSuffix: 'gsn-base-frame',
          partName: `Curb Base Mounting Frame (${W}×${D} · 4×Ø12 Anchor Holes)`,
          foldCount: 0,
          foldTypeLabel: 'Curb Frame + Anchor Bolt Holes',
          outerContour: bGeo.outer,
          netContour: bGeo.net,
          innerHoles: [
            makeRectHole(rim, rim, W, D),
            makeCircleHole(20, 20, 12, 12),
            makeCircleHole(bw - 20, 20, 12, 12),
            makeCircleHole(20, bd - 20, 12, 12),
            makeCircleHole(bw - 20, bd - 20, 12, 12),
          ],
          bendLines: [],
          dimensions: [{ id: 'gbf-w', p1: { x: 0, y: bd }, p2: { x: bw, y: bd }, label: `BASE FLANGE ${bw}×${bd}`, offset: 30 }],
          quantityPerFitting: 1,
        })
      );
    }

    return outParts;
  }

  return null;
}

/**
 * Master dispatcher: unfolds any DuctItem into its 2D FlatPatternPart list
 */
export function unfoldDuctItem(
  item: DuctItem,
  settings: FabricationSettings
): FlatPatternPart[] {
  const libParts = unfoldLibraryItem(item, settings);
  if (libParts) return libParts;

  const ft = normalizeFittingType(item.fittingType);
  switch (ft) {
    case 'Straight Duct':
      return unfoldStraightDuct(item, settings);
    case 'Radius Elbow':
    case 'Radius Elbow 90°':
      return unfoldRadiusElbow(item, settings);
    case 'Square Elbow':
      return unfoldSquareElbow(item, settings);
    case 'Square-to-Round':
      return unfoldSquareToRound(item, settings);
    case 'Concentric Reducer':
      return unfoldConcentricReducer(item, settings);
    case 'Eccentric Reducer':
      return unfoldEccentricReducer(item, settings);
    case 'Offset':
      return unfoldOffset(item, settings);
    case 'Branch / Shoe':
      return unfoldBranchShoe(item, settings);
    case 'End Cap':
      return unfoldEndCap(item, settings);
    case 'Round Straight':
      return unfoldRoundStraight(item, settings);
    case 'Round Elbow':
      return unfoldRoundElbow(item, settings);
    case 'Round Reducer':
      return unfoldRoundReducer(item, settings);
    case 'Round Tee / Lateral':
      return unfoldRoundTeeLateral(item, settings);
    case 'Round Saddle Tap':
      return unfoldRoundSaddleTap(item, settings);
    case 'Round End Cap':
      return unfoldRoundEndCap(item, settings);
    case 'Custom DXF':
      return unfoldCustomDxf(item, settings);
    default:
      return unfoldStraightDuct(item, settings);
  }
}

export interface ItemSummaryMetrics {
  parts: FlatPatternPart[];
  totalPartsCount: number;
  grossAreaSqM: number;
  netAreaSqM: number;
  totalWeightKg: number;
  totalCorners: number;
  foldSummaryLabel?: string;
  activeFoldMode?: Exclude<FoldLayoutMode, 'auto'>;
  foldOptions?: FoldBreakdownOption[];
}

export function computeItemCorners(
  item: DuctItem,
  settings: FabricationSettings
): CornerItemBreakdown {
  const qty = Math.max(1, item.quantity);
  const ft = normalizeFittingType(item.fittingType);

  // Round/spiral ducts do not use rectangular TDC/TDF corner clips
  if (isRoundFittingType(ft)) {
    return {
      itemId: item.id,
      itemNo: item.itemNo,
      tagSystem: item.tagSystem,
      fittingType: ft,
      flangeType: item.flangeType,
      jointsCount: 1,
      endsPerJoint: 0,
      cornersPerEnd: 0,
      quantity: qty,
      totalCorners: 0,
    };
  }

  const cornersPerEnd = getFlangeCornersPerEnd(item.flangeType, settings);
  const endsPerJoint =
    item.lib_id === 'lib-fit-gsn' ||
    item.lib_id === 'lib-hood-isl' ||
    item.lib_id === 'lib-hood-wall' ||
    ft === 'End Cap' ||
    ft === 'Square-to-Round' ||
    ft === 'Branch / Shoe' ||
    ft === 'Custom DXF'
      ? 1
      : 2;

  let jointsCount = 1;
  if (ft === 'Straight Duct') {
    const totalLen = Math.max(50, item.lengthOrRadius);
    const maxLen = Math.max(300, settings.maxDuctLengthMm);
    jointsCount = Math.max(1, Math.ceil((totalLen - 0.5) / maxLen));
  }
  const totalCorners = jointsCount * endsPerJoint * cornersPerEnd * qty;
  return {
    itemId: item.id,
    itemNo: item.itemNo,
    tagSystem: item.tagSystem,
    fittingType: ft,
    flangeType: item.flangeType,
    jointsCount,
    endsPerJoint,
    cornersPerEnd,
    quantity: qty,
    totalCorners,
  };
}

export function computeCornerRequirements(
  items: DuctItem[],
  settings: FabricationSettings
): {
  totalCorners: number;
  totalFlangedEnds: number;
  byFlangeType: { flangeType: string; cornersPerEnd: number; flangedEnds: number; totalCorners: number }[];
  breakdown: CornerItemBreakdown[];
} {
  const breakdown: CornerItemBreakdown[] = [];
  const flangeMap = new Map<
    string,
    { flangeType: string; cornersPerEnd: number; flangedEnds: number; totalCorners: number }
  >();
  let totalCorners = 0;
  let totalFlangedEnds = 0;

  for (const item of items) {
    const row = computeItemCorners(item, settings);
    breakdown.push(row);
    const ends = row.jointsCount * row.endsPerJoint * row.quantity;
    if (row.cornersPerEnd > 0) {
      totalFlangedEnds += ends;
      totalCorners += row.totalCorners;
    }
    const prev = flangeMap.get(item.flangeType) ?? {
      flangeType: item.flangeType,
      cornersPerEnd: row.cornersPerEnd,
      flangedEnds: 0,
      totalCorners: 0,
    };
    flangeMap.set(item.flangeType, {
      ...prev,
      flangedEnds: prev.flangedEnds + ends,
      totalCorners: prev.totalCorners + row.totalCorners,
    });
  }

  return {
    totalCorners,
    totalFlangedEnds,
    byFlangeType: Array.from(flangeMap.values()),
    breakdown,
  };
}

export function summarizeDuctItem(
  item: DuctItem,
  settings: FabricationSettings
): ItemSummaryMetrics {
  const ft = normalizeFittingType(item.fittingType);
  const parts = unfoldDuctItem(item, settings);
  const qty = Math.max(1, item.quantity);
  let totalPartsCount = 0;
  let grossAreaMm2 = 0;
  let netAreaMm2 = 0;
  let totalWeightKg = 0;

  for (const p of parts) {
    const mult = p.quantityPerFitting * qty;
    totalPartsCount += mult;
    grossAreaMm2 += p.grossAreaMm2 * mult;
    netAreaMm2 += p.netAreaMm2 * mult;
    totalWeightKg += p.weightKg * mult;
  }

  const cornerInfo = computeItemCorners(item, settings);
  let foldSummaryLabel: string | undefined;
  let activeFoldMode: Exclude<FoldLayoutMode, 'auto'> | undefined;
  let foldOptions: FoldBreakdownOption[] | undefined;

  if (!item.lib_id && ft === 'Straight Duct') {
    const analysis = getStraightDuctFoldAnalysis(item, settings);
    foldSummaryLabel = analysis.summaryLabel;
    activeFoldMode = analysis.selectedMode;
    foldOptions = analysis.options;
  } else if (parts[0]?.foldTypeLabel) {
    foldSummaryLabel = `${Math.round(parts[0].bboxWidth)}×${Math.round(parts[0].bboxHeight)} · ${parts[0].foldTypeLabel}`;
  }

  return {
    parts,
    totalPartsCount,
    grossAreaSqM: grossAreaMm2 / 1_000_000,
    netAreaSqM: netAreaMm2 / 1_000_000,
    totalWeightKg,
    totalCorners: cornerInfo.totalCorners,
    foldSummaryLabel,
    activeFoldMode,
    foldOptions,
  };
}

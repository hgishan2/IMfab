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

function normalizePartGeometry(
  outerContour: Point2D[],
  netContour: Point2D[] | undefined,
  bendLines: BendLine[],
  dimensions: DimensionCallout[]
): {
  outerContour: Point2D[];
  netContour?: Point2D[];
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

  return {
    outerContour: outerContour.map(shift),
    netContour: netContour?.map(shift),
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
    bendLines: BendLine[];
    dimensions: DimensionCallout[];
    quantityPerFitting: number;
  }
): FlatPatternPart {
  const norm = normalizePartGeometry(
    config.outerContour,
    config.netContour,
    config.bendLines,
    config.dimensions
  );

  const grossAreaMm2 = computePolygonArea(norm.outerContour);
  const netAreaMm2 = norm.netContour ? computePolygonArea(norm.netContour) : grossAreaMm2;
  const cutLengthMm = computePolygonPerimeter(norm.outerContour);
  const gaugeSpec = getGaugeSpec(item.gauge, settings);
  const weightKg = (grossAreaMm2 / 1_000_000) * gaugeSpec.kgPerSqM;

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

/**
 * 5. Concentric Reducer
 */
function unfoldConcentricReducer(item: DuctItem, settings: FabricationSettings): FlatPatternPart[] {
  const W1 = Math.max(50, item.width1);
  const D1 = Math.max(50, item.depth1);
  const W2 = Math.max(50, item.width2 || W1);
  const D2 = Math.max(50, item.depth2 || D1);
  const L = Math.max(80, item.lengthOrRadius || 400);
  const F = getFlangeAllowanceMm(item.flangeType, settings);
  const S = getLockProfile(settings.seamType, settings);

  const slantTB = Number(Math.hypot(L, (D1 - D2) / 2).toFixed(1));
  const maxWTB = Math.max(W1, W2);
  const b1L_tb = (maxWTB - W1) / 2;
  const b1R_tb = b1L_tb + W1;
  const b2L_tb = (maxWTB - W2) / 2;
  const b2R_tb = b2L_tb + W2;

  const tb = buildTrapezoidPanel(b1L_tb, b1R_tb, b2L_tb, b2R_tb, slantTB, F, S.maleMm, S.maleMm);
  const tbPart = buildPart(item, settings, {
    partSuffix: 'con-tb',
    partName: `Top / Bottom Panel (${W1}→${W2})`,
    foldCount: 0,
    foldTypeLabel: '4-Piece Tapered Panel',
    outerContour: tb.outer,
    netContour: tb.net,
    bendLines: tb.bendLines,
    dimensions: [
      { id: 'tb-w1', p1: { x: b1L_tb, y: 0 }, p2: { x: b1R_tb, y: 0 }, label: `W1 ${W1}`, offset: -26 },
      { id: 'tb-w2', p1: { x: b2L_tb, y: F * 2 + slantTB }, p2: { x: b2R_tb, y: F * 2 + slantTB }, label: `W2 ${W2}`, offset: 26 },
      { id: 'tb-sl', p1: { x: Math.max(b1R_tb, b2R_tb) + S.maleMm, y: F }, p2: { x: Math.max(b1R_tb, b2R_tb) + S.maleMm, y: F + slantTB }, label: `SLANT ${slantTB} mm`, offset: 38 },
    ],
    quantityPerFitting: 2,
  });

  const slantLR = Number(Math.hypot(L, (W1 - W2) / 2).toFixed(1));
  const maxDLR = Math.max(D1, D2);
  const b1L_lr = (maxDLR - D1) / 2;
  const b1R_lr = b1L_lr + D1;
  const b2L_lr = (maxDLR - D2) / 2;
  const b2R_lr = b2L_lr + D2;

  const lr = buildTrapezoidPanel(b1L_lr, b1R_lr, b2L_lr, b2R_lr, slantLR, F, S.femaleMm, S.femaleMm);
  const lrPart = buildPart(item, settings, {
    partSuffix: 'con-lr',
    partName: `Side Panel (${D1}→${D2})`,
    foldCount: 0,
    foldTypeLabel: '4-Piece Tapered Panel',
    outerContour: lr.outer,
    netContour: lr.net,
    bendLines: lr.bendLines,
    dimensions: [
      { id: 'lr-d1', p1: { x: b1L_lr, y: 0 }, p2: { x: b1R_lr, y: 0 }, label: `D1 ${D1}`, offset: -26 },
      { id: 'lr-d2', p1: { x: b2L_lr, y: F * 2 + slantLR }, p2: { x: b2R_lr, y: F * 2 + slantLR }, label: `D2 ${D2}`, offset: 26 },
      { id: 'lr-sl', p1: { x: Math.max(b1R_lr, b2R_lr) + S.femaleMm, y: F }, p2: { x: Math.max(b1R_lr, b2R_lr) + S.femaleMm, y: F + slantLR }, label: `SLANT ${slantLR} mm`, offset: 38 },
    ],
    quantityPerFitting: 2,
  });

  return [tbPart, lrPart];
}

/**
 * 6. Eccentric Reducer
 */
function unfoldEccentricReducer(item: DuctItem, settings: FabricationSettings): FlatPatternPart[] {
  const W1 = Math.max(50, item.width1);
  const D1 = Math.max(50, item.depth1);
  const W2 = Math.max(50, item.width2 || W1);
  const D2 = Math.max(50, item.depth2 || D1);
  const L = Math.max(80, item.lengthOrRadius || 400);
  const F = getFlangeAllowanceMm(item.flangeType, settings);
  const S = getLockProfile(settings.seamType, settings);

  const bot = buildTrapezoidPanel(0, W1, 0, W2, L, F, S.maleMm, S.maleMm);
  const botPart = buildPart(item, settings, {
    partSuffix: 'ecc-bot',
    partName: `Bottom Flat Panel (${W1}→${W2})`,
    foldCount: 0,
    foldTypeLabel: 'Flush Flat Panel',
    outerContour: bot.outer,
    netContour: bot.net,
    bendLines: bot.bendLines,
    dimensions: [
      { id: 'eb-w1', p1: { x: 0, y: 0 }, p2: { x: W1, y: 0 }, label: `W1 ${W1}`, offset: -26 },
      { id: 'eb-w2', p1: { x: 0, y: F * 2 + L }, p2: { x: W2, y: F * 2 + L }, label: `W2 ${W2}`, offset: 26 },
      { id: 'eb-l', p1: { x: Math.max(W1, W2) + S.maleMm, y: F }, p2: { x: Math.max(W1, W2) + S.maleMm, y: F + L }, label: `TRUE LEN ${L} mm`, offset: 38 },
    ],
    quantityPerFitting: 1,
  });

  const slantTop = Number(Math.hypot(L, D1 - D2).toFixed(1));
  const top = buildTrapezoidPanel(0, W1, 0, W2, slantTop, F, S.maleMm, S.maleMm);
  const topPart = buildPart(item, settings, {
    partSuffix: 'ecc-top',
    partName: `Top Sloped Panel (${W1}→${W2})`,
    foldCount: 0,
    foldTypeLabel: 'Sloped Panel',
    outerContour: top.outer,
    netContour: top.net,
    bendLines: top.bendLines,
    dimensions: [
      { id: 'et-w1', p1: { x: 0, y: 0 }, p2: { x: W1, y: 0 }, label: `W1 ${W1}`, offset: -26 },
      { id: 'et-l', p1: { x: Math.max(W1, W2) + S.maleMm, y: F }, p2: { x: Math.max(W1, W2) + S.maleMm, y: F + slantTop }, label: `SLANT ${slantTop} mm`, offset: 38 },
    ],
    quantityPerFitting: 1,
  });

  const left = buildTrapezoidPanel(0, D1, 0, D2, L, F, S.femaleMm, S.femaleMm);
  const leftPart = buildPart(item, settings, {
    partSuffix: 'ecc-left',
    partName: `Left Flat Side (${D1}→${D2})`,
    foldCount: 0,
    foldTypeLabel: 'Flush Flat Side',
    outerContour: left.outer,
    netContour: left.net,
    bendLines: left.bendLines,
    dimensions: [
      { id: 'el-d1', p1: { x: 0, y: 0 }, p2: { x: D1, y: 0 }, label: `D1 ${D1}`, offset: -26 },
      { id: 'el-l', p1: { x: Math.max(D1, D2) + S.femaleMm, y: F }, p2: { x: Math.max(D1, D2) + S.femaleMm, y: F + L }, label: `TRUE LEN ${L} mm`, offset: 38 },
    ],
    quantityPerFitting: 1,
  });

  const slantRight = Number(Math.hypot(L, W1 - W2).toFixed(1));
  const right = buildTrapezoidPanel(0, D1, 0, D2, slantRight, F, S.femaleMm, S.femaleMm);
  const rightPart = buildPart(item, settings, {
    partSuffix: 'ecc-right',
    partName: `Right Sloped Side (${D1}→${D2})`,
    foldCount: 0,
    foldTypeLabel: 'Sloped Side',
    outerContour: right.outer,
    netContour: right.net,
    bendLines: right.bendLines,
    dimensions: [
      { id: 'er-d1', p1: { x: 0, y: 0 }, p2: { x: D1, y: 0 }, label: `D1 ${D1}`, offset: -26 },
      { id: 'er-l', p1: { x: Math.max(D1, D2) + S.femaleMm, y: F }, p2: { x: Math.max(D1, D2) + S.femaleMm, y: F + slantRight }, label: `SLANT ${slantRight} mm`, offset: 38 },
    ],
    quantityPerFitting: 1,
  });

  return [botPart, topPart, leftPart, rightPart];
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
 * 12. Round Reducer -> Concentric Frustum Sector Arc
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
  // Seam lap along endA radial line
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
      partName: `Round Cone Frustum (Ø${D1} → Ø${D2})`,
      foldCount: 0,
      foldTypeLabel: `Rolled Cone (${Math.round((sweepRad * 180) / Math.PI)}° Sector)`,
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
 * Master dispatcher: unfolds any DuctItem into its 2D FlatPatternPart list
 */
export function unfoldDuctItem(
  item: DuctItem,
  settings: FabricationSettings
): FlatPatternPart[] {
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
    ft === 'End Cap' || ft === 'Square-to-Round' || ft === 'Branch / Shoe' || ft === 'Custom DXF'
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

  if (ft === 'Straight Duct') {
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

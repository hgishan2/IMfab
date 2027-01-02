import {
  BendLine,
  CornerItemBreakdown,
  CutSegment,
  DimensionCallout,
  DuctItem,
  FabricationSettings,
  FlatPatternPart,
  FlangeCollarSlitConfig,
  FoldBreakdownOption,
  FoldLayoutMode,
  Point2D,
} from '../types/duct';
import {
  DEFAULT_FLANGE_COLLAR_SLIT,
  formatItemDuctSize,
  getFlangeAllowanceMm,
  getFlangeCornersPerEnd,
  getGaugeSpec,
  getLockProfile,
  isRoundFittingType,
  normalizeFittingType,
  resolveOffsetDimensionMm,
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

function pointInPoly2D(px: number, py: number, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function lineSegmentIntersection2D(
  lp1: Point2D,
  dir: Point2D,
  sp1: Point2D,
  sp2: Point2D
): { tLine: number; sSeg: number; point: Point2D } | null {
  const sx = sp2.x - sp1.x;
  const sy = sp2.y - sp1.y;
  const denom = dir.x * sy - dir.y * sx;
  if (Math.abs(denom) < 1e-6) return null;
  const rx = sp1.x - lp1.x;
  const ry = sp1.y - lp1.y;
  const tLine = (rx * sy - ry * sx) / denom;
  const sSeg = (rx * dir.y - ry * dir.x) / denom;
  return {
    tLine,
    sSeg,
    point: {
      x: Number((lp1.x + tLine * dir.x).toFixed(2)),
      y: Number((lp1.y + tLine * dir.y).toFixed(2)),
    },
  };
}

/**
 * Automatically generates CNC slit cuts wherever a fold (bend) line crosses a flange or collar allowance.
 * Depth dynamically matches the exact outer allowance thickness (e.g. F = 30mm TDC, 25mm clinch collar, etc.).
 */
function computeFlangeCollarSlitCuts(
  outerContour: Point2D[],
  bendLines: BendLine[],
  slitCfg: FlangeCollarSlitConfig
): { cutSegments: CutSegment[]; bendLines: BendLine[] } {
  if (!slitCfg.enabled || outerContour.length < 3) {
    return { cutSegments: [], bendLines };
  }

  const bends = bendLines.filter((b) => b.kind === 'bend');
  const flanges = bendLines.filter((b) => b.kind === 'flange');
  if (bends.length === 0 || flanges.length === 0) {
    return { cutSegments: [], bendLines };
  }

  const cutSegments: CutSegment[] = [];
  const emittedKeys: { x: number; y: number; dx: number; dy: number }[] = [];
  const trimAdjustments = new Map<string, { newP1?: Point2D; newP2?: Point2D }>();

  for (const bend of bends) {
    const bdx = bend.p2.x - bend.p1.x;
    const bdy = bend.p2.y - bend.p1.y;
    const bLen = Math.hypot(bdx, bdy);
    if (bLen < 2) continue;
    const u = { x: bdx / bLen, y: bdy / bLen };

    for (const fl of flanges) {
      const flLen = Math.hypot(fl.p2.x - fl.p1.x, fl.p2.y - fl.p1.y);
      if (flLen < 2) continue;

      const isCollar = /collar|shoe|tab|skirt|bead/i.test(fl.label ?? '');
      if (isCollar && !slitCfg.applyToCollars) continue;
      if (!isCollar && !slitCfg.applyToFlanges) continue;

      const hit = lineSegmentIntersection2D(bend.p1, u, fl.p1, fl.p2);
      if (!hit) continue;
      // Bend line must cross or meet flange segment within tolerance
      if (hit.sSeg < -0.02 || hit.sSeg > 1.02) continue;
      if (hit.tLine < -4 || hit.tLine > bLen + 4) continue;

      const inter = hit.point;

      for (const dirSign of [1, -1] as const) {
        const dir = { x: u.x * dirSign, y: u.y * dirSign };

        // Avoid duplicate slits when two collinear/adjacent flange segments meet at the same fold vertex
        if (
          emittedKeys.some(
            (k) =>
              Math.hypot(k.x - inter.x, k.y - inter.y) < 2.5 &&
              k.dx * dir.x + k.dy * dir.y > 0.9
          )
        ) {
          continue;
        }

        // Ray-cast along +dir to find exit distance through outerContour
        let minExitT = Infinity;
        for (let i = 0; i < outerContour.length; i++) {
          const e1 = outerContour[i];
          const e2 = outerContour[(i + 1) % outerContour.length];
          const edgeHit = lineSegmentIntersection2D(inter, dir, e1, e2);
          if (!edgeHit) continue;
          if (edgeHit.sSeg < -0.005 || edgeHit.sSeg > 1.005) continue;
          if (edgeHit.tLine > 0.5 && edgeHit.tLine < minExitT) {
            minExitT = edgeHit.tLine;
          }
        }

        if (!Number.isFinite(minExitT) || minExitT < 2 || minExitT > 140) {
          continue;
        }

        // Verify midpoint is solidly inside part outer contour and NOT lying along an outer cut edge
        const midPt = {
          x: inter.x + dir.x * (minExitT * 0.5),
          y: inter.y + dir.y * (minExitT * 0.5),
        };
        if (!pointInPoly2D(midPt.x, midPt.y, outerContour)) {
          continue;
        }
        let nearBoundary = false;
        for (let i = 0; i < outerContour.length; i++) {
          const e1 = outerContour[i];
          const e2 = outerContour[(i + 1) % outerContour.length];
          const ex = e2.x - e1.x;
          const ey = e2.y - e1.y;
          const elenSq = ex * ex + ey * ey;
          if (elenSq < 1e-6) continue;
          const t = Math.max(0, Math.min(1, ((midPt.x - e1.x) * ex + (midPt.y - e1.y) * ey) / elenSq));
          const px = e1.x + t * ex;
          const py = e1.y + t * ey;
          if (Math.hypot(midPt.x - px, midPt.y - py) < 0.75) {
            nearBoundary = true;
            break;
          }
        }
        if (nearBoundary) {
          continue;
        }

        // Reject rays traveling inward across body toward an opposite flange line
        let hitsOppositeFlange = false;
        for (const otherFl of flanges) {
          if (otherFl.id === fl.id) continue;
          const oh = lineSegmentIntersection2D(inter, dir, otherFl.p1, otherFl.p2);
          if (!oh) continue;
          if (oh.sSeg < -0.02 || oh.sSeg > 1.02) continue;
          if (oh.tLine > 2 && oh.tLine < minExitT - 0.5) {
            hitsOppositeFlange = true;
            break;
          }
        }
        if (hitsOppositeFlange) continue;

        const rawDepth = Number(minExitT.toFixed(2));
        const cutDepth = Number(
          Math.max(2, Math.min(rawDepth + 40, rawDepth + (slitCfg.depthOffsetMm || 0))).toFixed(2)
        );

        const pEdge: Point2D = {
          x: Number((inter.x + dir.x * minExitT).toFixed(2)),
          y: Number((inter.y + dir.y * minExitT).toFixed(2)),
        };
        const pIn: Point2D = {
          x: Number((pEdge.x - dir.x * cutDepth).toFixed(2)),
          y: Number((pEdge.y - dir.y * cutDepth).toFixed(2)),
        };

        const slitKind = isCollar ? 'collar-slit' : 'flange-slit';
        const slitIdx = cutSegments.length + 1;

        if (slitCfg.style === 'relief-notch') {
          const hw = Math.max(0.5, (slitCfg.slotWidthMm || 3) * 0.5);
          const perp = { x: -dir.y, y: dir.x };
          const eLeft: Point2D = {
            x: Number((pEdge.x + perp.x * hw).toFixed(2)),
            y: Number((pEdge.y + perp.y * hw).toFixed(2)),
          };
          const eRight: Point2D = {
            x: Number((pEdge.x - perp.x * hw).toFixed(2)),
            y: Number((pEdge.y - perp.y * hw).toFixed(2)),
          };
          cutSegments.push(
            {
              id: `${bend.id}-slit-${slitIdx}a`,
              p1: eLeft,
              p2: pIn,
              kind: slitKind,
              depthMm: cutDepth,
              label: `V-SLIT ${Math.round(cutDepth)}`,
            },
            {
              id: `${bend.id}-slit-${slitIdx}b`,
              p1: pIn,
              p2: eRight,
              kind: slitKind,
              depthMm: cutDepth,
            }
          );
        } else {
          cutSegments.push({
            id: `${bend.id}-slit-${slitIdx}`,
            p1: pIn,
            p2: pEdge,
            kind: slitKind,
            depthMm: cutDepth,
            label: `SLIT ${Math.round(cutDepth)}`,
          });
        }

        emittedKeys.push({ x: inter.x, y: inter.y, dx: dir.x, dy: dir.y });

        if (slitCfg.shortenFoldMarkLine) {
          const trim = trimAdjustments.get(bend.id) ?? {};
          const p1Proj = (bend.p1.x - inter.x) * dir.x + (bend.p1.y - inter.y) * dir.y;
          const p2Proj = (bend.p2.x - inter.x) * dir.x + (bend.p2.y - inter.y) * dir.y;
          if (p1Proj > 1) {
            trim.newP1 = pIn;
          }
          if (p2Proj > 1) {
            trim.newP2 = pIn;
          }
          trimAdjustments.set(bend.id, trim);
        }
      }
    }
  }

  const adjustedBends =
    trimAdjustments.size > 0
      ? bendLines.map((bl) => {
          const adj = trimAdjustments.get(bl.id);
          if (!adj) return bl;
          return {
            ...bl,
            p1: adj.newP1 ?? bl.p1,
            p2: adj.newP2 ?? bl.p2,
          };
        })
      : bendLines;

  return { cutSegments, bendLines: adjustedBends };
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

  const slitCfg: FlangeCollarSlitConfig = {
    ...DEFAULT_FLANGE_COLLAR_SLIT,
    ...(settings.flangeCollarSlit ?? {}),
  };
  const { cutSegments, bendLines: finalBendLines } = computeFlangeCollarSlitCuts(
    norm.outerContour,
    norm.bendLines,
    slitCfg
  );

  const slitCutLen = cutSegments.reduce(
    (sum, seg) => sum + Math.hypot(seg.p2.x - seg.p1.x, seg.p2.y - seg.p1.y),
    0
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
  const cutLengthMm =
    computePolygonPerimeter(norm.outerContour) + holesPerimMm + slitCutLen;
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
    bendLines: finalBendLines,
    cutSegments: cutSegments.length > 0 ? cutSegments : undefined,
    dimensions: norm.dimensions,
    ductSizeLabel: formatItemDuctSize(item, 'engrave'),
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
 * Computes all feasible Fold / Wrap options for a Straight Duct given sheet & coil constraints.
 * Default ('auto') prioritizes 2-part layouts (2× L-Wrapper or U-Fold + Cover), then 3-part, then 4-part.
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
  const threePartMaxW = Math.max(
    lBlankW,
    S.maleMm * 2 + W,
    S.femaleMm * 2 + D
  );
  const plateW = S.maleMm * 2 + Math.max(W, D);

  const options: FoldBreakdownOption[] = [
    {
      mode: 'l-wrapper',
      label: '2-Part — 2× L-Wrapper (1 fold ea)',
      fitsSheet: fitsSheetDimensions(lBlankW, H, settings),
      piecesPerJoint: 2,
      bendsPerPiece: 1,
      totalBendsPerJoint: 2,
      blankWidthMm: lBlankW,
      blankHeightMm: H,
      reason: `2× L-blank W${W}+D${D}+seam = ${lBlankW} mm (default)`,
    },
    {
      mode: 'u-fold',
      label: '2-Part — U-Fold + Cover (U+1)',
      fitsSheet: fitsSheetDimensions(uBlankW, H, settings),
      piecesPerJoint: 2,
      bendsPerPiece: 2,
      totalBendsPerJoint: 2,
      blankWidthMm: uBlankW,
      blankHeightMm: H,
      reason: `U-wrap ${uBlankW} mm (2 bends) + flat lid`,
    },
    {
      mode: 'three-piece',
      label: '3-Part — L-Wrap + 2 Plates (1 fold)',
      fitsSheet: fitsSheetDimensions(threePartMaxW, H, settings),
      piecesPerJoint: 3,
      bendsPerPiece: 1,
      totalBendsPerJoint: 1,
      blankWidthMm: threePartMaxW,
      blankHeightMm: H,
      reason: `1× L-blank ${lBlankW} mm + 2 flat plates`,
    },
    {
      mode: 'four-piece',
      label: '4-Part — 4 Flat Plates (0 body folds)',
      fitsSheet: fitsSheetDimensions(plateW, H, settings),
      piecesPerJoint: 4,
      bendsPerPiece: 0,
      totalBendsPerJoint: 0,
      blankWidthMm: plateW,
      blankHeightMm: H,
      reason: `Max plate ${plateW} mm (4 separate sides)`,
    },
    {
      mode: 'full-wrap',
      label: '1-Part — Full Wrap (3 folds)',
      fitsSheet: fitsSheetDimensions(fullW, H, settings),
      piecesPerJoint: 1,
      bendsPerPiece: 3,
      totalBendsPerJoint: 3,
      blankWidthMm: fullW,
      blankHeightMm: H,
      reason: `Perimeter ${2 * W + 2 * D} + seam ${S.maleMm + S.femaleMm} = ${fullW} mm`,
    },
  ];

  const itemMode = item.foldLayoutMode ?? 'auto';
  const requested =
    itemMode !== 'auto'
      ? itemMode
      : settings.defaultFoldLayoutMode && settings.defaultFoldLayoutMode !== 'auto'
        ? settings.defaultFoldLayoutMode
        : 'auto';
  let selectedMode: Exclude<FoldLayoutMode, 'auto'>;

  if (requested !== 'auto') {
    selectedMode = requested;
  } else {
    // Straight duct default: 2 parts (2×L or U+1), falling back to 3-part then 4-part if oversized
    const preferredOrder: Exclude<FoldLayoutMode, 'auto'>[] = [
      'l-wrapper',
      'u-fold',
      'three-piece',
      'four-piece',
    ];
    const autoPick = preferredOrder.find((m) =>
      options.find((o) => o.mode === m && o.fitsSheet)
    );
    selectedMode = autoPick ?? 'four-piece';
  }

  const chosen = options.find((o) => o.mode === selectedMode) ?? options[0];
  const summaryLabel = `${Math.round(chosen.blankWidthMm)}×${Math.round(chosen.blankHeightMm)} · ${
    selectedMode === 'full-wrap'
      ? '1-Part Wrap (3 folds)'
      : selectedMode === 'u-fold'
        ? '2-Part U+1 (2 folds)'
        : selectedMode === 'l-wrapper'
          ? '2-Part 2×L (1+1 folds)'
          : selectedMode === 'three-piece'
            ? '3-Part L+2 (1 fold)'
            : '4-Part Flat (0 folds)'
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
    } else if (foldInfo.selectedMode === 'three-piece') {
      makePanel(
        segLen,
        count,
        `lwrap-3p-j${jIdx}`,
        `L-Wrapper (W${W} + D${D})`,
        [W, D],
        S.maleMm,
        S.femaleMm,
        1,
        'L-Wrapper (1 fold)'
      );
      makePanel(
        segLen,
        count,
        `plate-w-3p-j${jIdx}`,
        `Flat Plate (W${W})`,
        [W],
        S.maleMm,
        S.maleMm,
        1,
        'Flat Plate (0 folds)'
      );
      makePanel(
        segLen,
        count,
        `plate-d-3p-j${jIdx}`,
        `Flat Plate (D${D})`,
        [D],
        S.femaleMm,
        S.femaleMm,
        1,
        'Flat Plate (0 folds)'
      );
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
  const collar = Math.max(15, settings.fittingDefaults?.squareToRoundCollarMm ?? 35); // round neck collar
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

type Vec3 = [number, number, number];

function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
}

function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function lenSq3(a: Vec3): number {
  return a[0] * a[0] + a[1] * a[1] + a[2] * a[2];
}

function norm3(a: Vec3): Vec3 {
  const l = Math.max(1e-6, Math.hypot(a[0], a[1], a[2]));
  return [a[0] / l, a[1] / l, a[2] / l];
}

function segmentsCross2D(a: Point2D, b: Point2D, c: Point2D, d: Point2D): boolean {
  const ccw1 = (d.y - a.y) * (c.x - a.x) > (c.y - a.y) * (d.x - a.x);
  const ccw2 = (d.y - b.y) * (c.x - b.x) > (c.y - b.y) * (d.x - b.x);
  if (ccw1 === ccw2) return false;
  const ccw3 = (c.y - a.y) * (b.x - a.x) > (b.y - a.y) * (c.x - a.x);
  const ccw4 = (d.y - a.y) * (b.x - a.x) > (b.y - a.y) * (d.x - a.x);
  return ccw3 !== ccw4;
}

function hasPolygonSelfIntersection(poly: Point2D[]): boolean {
  const n = poly.length;
  if (n < 4) return false;
  for (let i = 0; i < n; i++) {
    const a1 = poly[i];
    const a2 = poly[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const b1 = poly[j];
      const b2 = poly[(j + 1) % n];
      if (segmentsCross2D(a1, a2, b1, b2)) return true;
    }
  }
  return false;
}

function offsetOutRight2D(a: Point2D, b: Point2D, dist: number): [Point2D, Point2D] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.max(1e-4, Math.hypot(dx, dy));
  const nx = dy / len;
  const ny = -dx / len;
  return [
    { x: a.x + nx * dist, y: a.y + ny * dist },
    { x: b.x + nx * dist, y: b.y + ny * dist },
  ];
}

function lineIntersect2D(
  a1: Point2D,
  a2: Point2D,
  b1: Point2D,
  b2: Point2D
): Point2D | null {
  const dax = a2.x - a1.x;
  const day = a2.y - a1.y;
  const dbx = b2.x - b1.x;
  const dby = b2.y - b1.y;
  const denom = dax * dby - day * dbx;
  if (Math.abs(denom) < 1e-4) return null;
  const t = ((b1.x - a1.x) * dby - (b1.y - a1.y) * dbx) / denom;
  return { x: a1.x + t * dax, y: a1.y + t * day };
}

/**
 * Isometric unfolding of 1..4 contiguous reducer faces along their shared 3D fold crease(s).
 * Panels connected by a fold are cut as a single continuous blank with bend etch lines and corner V-notches.
 */
function buildFoldedReducerChain(
  faces: (0 | 1 | 2 | 3)[],
  v0: Vec3[],
  v1: Vec3[],
  flange: number,
  seamLeft: number,
  seamRight: number
): {
  outer: Point2D[];
  net: Point2D[];
  bendLines: BendLine[];
  dimensions: DimensionCallout[];
  bboxW: number;
  bboxH: number;
} | null {
  if (faces.length === 0) return null;

  const pIn: Point2D[] = [];
  const pOut: Point2D[] = [];

  const k0 = faces[0];
  const A1 = v0[k0];
  const B1 = v0[(k0 + 1) % 4];
  const A2 = v1[k0];
  const B2 = v1[(k0 + 1) % 4];

  const wIn0 = dist3(A1, B1);
  const e0 = norm3(sub3(B1, A1));
  const vA = sub3(A2, A1);
  const vB = sub3(B2, A1);
  const dxL = dot3(vA, e0);
  const dyL = Math.sqrt(Math.max(0, lenSq3(vA) - dxL * dxL));
  const dxR = dot3(vB, e0);
  const dyR = Math.sqrt(Math.max(0, lenSq3(vB) - dxR * dxR));

  pIn.push({ x: 0, y: 0 }, { x: wIn0, y: 0 });
  pOut.push({ x: dxL, y: dyL }, { x: dxR, y: dyR });

  for (let m = 1; m < faces.length; m++) {
    const k = faces[m];
    const P1 = pIn[m];
    const P2 = pOut[m];
    const C1 = v0[k];
    const C2 = v1[k];
    const N1 = v0[(k + 1) % 4];
    const N2 = v1[(k + 1) % 4];

    const cVec = sub3(C2, C1);
    const eC = norm3(cVec);
    const d2 = Math.max(1e-4, Math.hypot(P2.x - P1.x, P2.y - P1.y));
    const uc = { x: (P2.x - P1.x) / d2, y: (P2.y - P1.y) / d2 };
    const nc = { x: uc.y, y: -uc.x }; // outward right of P1 -> P2

    const d1 = sub3(N1, C1);
    const s1 = dot3(d1, eC);
    const t1 = Math.sqrt(Math.max(0, lenSq3(d1) - s1 * s1));

    const d2v = sub3(N2, C1);
    const s2 = dot3(d2v, eC);
    const t2 = Math.sqrt(Math.max(0, lenSq3(d2v) - s2 * s2));

    pIn.push({ x: P1.x + s1 * uc.x + t1 * nc.x, y: P1.y + s1 * uc.y + t1 * nc.y });
    pOut.push({ x: P1.x + s2 * uc.x + t2 * nc.x, y: P1.y + s2 * uc.y + t2 * nc.y });
  }

  const N = faces.length;
  const net: Point2D[] = [...pIn, ...[...pOut].reverse()];

  // Build outer boundary with flanges per face & miter/notch handling at crease corners
  const outer: Point2D[] = [];
  for (let m = 0; m < N; m++) {
    const a = pIn[m];
    const b = pIn[m + 1];
    if (flange > 0) {
      const [fa, fb] = offsetOutRight2D(a, b, flange);
      if (m > 0) {
        const prevStart = pIn[m - 1];
        const [, prevFb] = offsetOutRight2D(prevStart, a, flange);
        const crossPrev = (a.x - prevStart.x) * (b.y - a.y) - (a.y - prevStart.y) * (b.x - a.x);
        if (crossPrev > 0.05) {
          // Reflex V-notch opens outward -> return to corner point
          outer.push(a, fa, fb);
        } else {
          const miter = lineIntersect2D(prevFb, prevFb, fa, fb);
          void miter;
          outer.push(fa, fb);
        }
      } else {
        outer.push(fa, fb);
      }
      if (m === N - 1) outer.push(b);
    } else {
      outer.push(a);
      if (m === N - 1) outer.push(b);
    }
  }

  if (seamRight > 0) {
    const [sr1, sr2] = offsetOutRight2D(pIn[N], pOut[N], seamRight);
    outer.push(sr1, sr2);
  }
  outer.push(pOut[N]);

  for (let m = N - 1; m >= 0; m--) {
    const a = pOut[m + 1];
    const b = pOut[m];
    if (flange > 0) {
      const [fa, fb] = offsetOutRight2D(a, b, flange);
      if (m < N - 1) {
        const prevA = pOut[m + 2];
        const crossPrev = (a.x - prevA.x) * (b.y - a.y) - (a.y - prevA.y) * (b.x - a.x);
        if (crossPrev < -0.05) {
          // Small-end adjacent faces meet at obtuse angle (>180° inside) -> miter the flange edge cleanly
          const [pFa, pFb] = offsetOutRight2D(prevA, a, flange);
          const inter = lineIntersect2D(pFa, pFb, fa, fb);
          if (inter) {
            outer[outer.length - 1] = inter;
            outer.push(fb);
          } else {
            outer.push(fa, fb);
          }
        } else {
          outer.push(a, fa, fb);
        }
      } else {
        outer.push(fa, fb);
      }
      if (m === 0) outer.push(b);
    } else {
      if (m === 0) outer.push(b);
      else outer.push(b);
    }
  }

  if (seamLeft > 0) {
    const [sl1, sl2] = offsetOutRight2D(pOut[0], pIn[0], seamLeft);
    outer.push(sl1, sl2);
  }

  const cleanedOuter = outer.filter((p, idx) => {
    const prev = outer[(idx - 1 + outer.length) % outer.length];
    return Math.hypot(p.x - prev.x, p.y - prev.y) > 0.05;
  });

  if (hasPolygonSelfIntersection(cleanedOuter)) {
    return null;
  }

  const bendLines: BendLine[] = [];
  for (let m = 1; m < N; m++) {
    bendLines.push({
      id: `red-fold-${m}`,
      p1: pIn[m],
      p2: pOut[m],
      kind: 'bend',
      label: '90° FOLD',
      angleDeg: 90,
    });
  }
  if (seamLeft > 0) {
    bendLines.push({ id: 'seam-l', p1: pIn[0], p2: pOut[0], kind: 'seam', label: `+${seamLeft}` });
  }
  if (seamRight > 0) {
    bendLines.push({ id: 'seam-r', p1: pIn[N], p2: pOut[N], kind: 'seam', label: `+${seamRight}` });
  }
  if (flange > 0) {
    for (let m = 0; m < N; m++) {
      bendLines.push(
        { id: `fl-in-${m}`, p1: pIn[m], p2: pIn[m + 1], kind: 'flange' },
        { id: `fl-out-${m}`, p1: pOut[m], p2: pOut[m + 1], kind: 'flange' }
      );
    }
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of cleanedOuter) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const bboxW = Math.round(maxX - minX);
  const bboxH = Math.round(maxY - minY);
  const dimensions: DimensionCallout[] = [
    {
      id: 'rc-in',
      p1: pIn[0],
      p2: pIn[N],
      label: `${bboxW}×${bboxH} mm`,
      offset: -30,
    },
  ];

  return {
    outer: cleanedOuter,
    net,
    bendLines,
    dimensions,
    bboxW,
    bboxH,
  };
}

export function getReducerFoldAnalysis(
  item: DuctItem,
  settings: FabricationSettings,
  defaultEccentric = false
): {
  selectedMode: Exclude<FoldLayoutMode, 'auto'>;
  options: FoldBreakdownOption[];
  summaryLabel: string;
} {
  const W1 = Math.max(50, item.width1);
  const D1 = Math.max(50, item.depth1);
  const W2 = Math.max(50, item.width2 || W1);
  const D2 = Math.max(50, item.depth2 || D1);
  const L = Math.max(80, item.lengthOrRadius || 400);
  const F = getFlangeAllowanceMm(item.flangeType, settings);
  const S = getLockProfile(settings.seamType, settings);
  const { b1L, b2L, b1B, b2B } = resolveReducerPositions(item, defaultEccentric);
  const v0: Vec3[] = [
    [b1L, b1B, 0],
    [b1L + W1, b1B, 0],
    [b1L + W1, b1B + D1, 0],
    [b1L, b1B + D1, 0],
  ];
  const v1: Vec3[] = [
    [b2L, b2B, L],
    [b2L + W2, b2B, L],
    [b2L + W2, b2B + D2, L],
    [b2L, b2B + D2, L],
  ];

  const maxW = Math.max(W1, W2);
  const maxD = Math.max(D1, D2);
  const H = L + F * 2;

  const lChain = buildFoldedReducerChain([0, 1], v0, v1, F, S.maleMm, S.femaleMm);
  const uChain = buildFoldedReducerChain([3, 0, 1], v0, v1, F, S.femaleMm, S.femaleMm);
  const fullChain = buildFoldedReducerChain([0, 1, 2, 3], v0, v1, F, S.maleMm, S.femaleMm);

  const lW = lChain ? lChain.bboxW : maxW + maxD + S.maleMm + S.femaleMm;
  const lH = lChain ? lChain.bboxH : H;
  const uW = uChain ? uChain.bboxW : maxW + maxD * 2 + S.femaleMm * 2;
  const uH = uChain ? uChain.bboxH : H;
  const fullW = fullChain ? fullChain.bboxW : (maxW + maxD) * 2 + S.maleMm + S.femaleMm;
  const fullH = fullChain ? fullChain.bboxH : H;
  const plateW = Math.max(maxW, maxD) + S.maleMm * 2;

  const options: FoldBreakdownOption[] = [
    {
      mode: 'l-wrapper',
      label: '2-Part — 2× L-Wrapper (1 fold ea)',
      fitsSheet: Boolean(lChain) && fitsSheetDimensions(lW, lH, settings),
      piecesPerJoint: 2,
      bendsPerPiece: 1,
      totalBendsPerJoint: 2,
      blankWidthMm: lW,
      blankHeightMm: lH,
      reason: lChain ? `2× L-fold blanks (${lW}×${lH})` : 'Steep taper overlap — use 4-part',
    },
    {
      mode: 'u-fold',
      label: '2-Part — U-Fold + Cover (U+1)',
      fitsSheet: Boolean(uChain) && fitsSheetDimensions(uW, uH, settings),
      piecesPerJoint: 2,
      bendsPerPiece: 2,
      totalBendsPerJoint: 2,
      blankWidthMm: uW,
      blankHeightMm: uH,
      reason: uChain ? `3-wall U-wrap (${uW}×${uH}) + flat cover` : 'Steep taper overlap',
    },
    {
      mode: 'three-piece',
      label: '3-Part — L-Wrap + 2 Plates (1 fold)',
      fitsSheet: Boolean(lChain) && fitsSheetDimensions(lW, lH, settings),
      piecesPerJoint: 3,
      bendsPerPiece: 1,
      totalBendsPerJoint: 1,
      blankWidthMm: lW,
      blankHeightMm: lH,
      reason: lChain ? `1× L-fold (${lW}×${lH}) + 2 panels` : 'Steep taper overlap',
    },
    {
      mode: 'four-piece',
      label: '4-Part — 4 Tapered Panels (0 folds)',
      fitsSheet: fitsSheetDimensions(plateW, H, settings),
      piecesPerJoint: 4,
      bendsPerPiece: 0,
      totalBendsPerJoint: 0,
      blankWidthMm: plateW,
      blankHeightMm: H,
      reason: `4 individual panels (max ${plateW} mm)`,
    },
    {
      mode: 'full-wrap',
      label: '1-Part — Full 4-Side Wrap (3 folds)',
      fitsSheet: Boolean(fullChain) && fitsSheetDimensions(fullW, fullH, settings),
      piecesPerJoint: 1,
      bendsPerPiece: 3,
      totalBendsPerJoint: 3,
      blankWidthMm: fullW,
      blankHeightMm: fullH,
      reason: fullChain ? `Single 4-wall blank (${fullW}×${fullH})` : 'Steep taper overlap',
    },
  ];

  const requested = item.foldLayoutMode ?? 'auto';
  let selectedMode: Exclude<FoldLayoutMode, 'auto'>;
  if (requested !== 'auto') {
    const reqOpt = options.find((o) => o.mode === requested);
    if (requested === 'four-piece' || (reqOpt && reqOpt.reason !== 'Steep taper overlap' && reqOpt.reason !== 'Steep taper overlap — use 4-part')) {
      selectedMode = requested;
    } else {
      selectedMode = 'four-piece';
    }
  } else {
    const autoOrder: Exclude<FoldLayoutMode, 'auto'>[] = [
      'l-wrapper',
      'u-fold',
      'three-piece',
      'four-piece',
    ];
    selectedMode =
      autoOrder.find((m) => options.find((o) => o.mode === m && o.fitsSheet)) ??
      'four-piece';
  }

  const chosen = options.find((o) => o.mode === selectedMode) ?? options[3];
  const summaryLabel = `${Math.round(chosen.blankWidthMm)}×${Math.round(chosen.blankHeightMm)} · ${
    selectedMode === 'full-wrap'
      ? '1-Part Wrap (3 folds)'
      : selectedMode === 'u-fold'
        ? '2-Part U+1 (2 folds)'
        : selectedMode === 'l-wrapper'
          ? '2-Part 2×L (1+1 folds)'
          : selectedMode === 'three-piece'
            ? '3-Part L+2 (1 fold)'
            : '4-Part Panels (0 folds)'
  }`;

  return { selectedMode, options, summaryLabel };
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

  const v0: Vec3[] = [
    [b1L, b1B, 0],
    [b1R, b1B, 0],
    [b1R, b1T, 0],
    [b1L, b1T, 0],
  ];
  const v1: Vec3[] = [
    [b2L, b2B, L],
    [b2R, b2B, L],
    [b2R, b2T, L],
    [b2L, b2T, L],
  ];

  const analysis = getReducerFoldAnalysis(item, settings, defaultEccentric);

  if (analysis.selectedMode === 'full-wrap') {
    const chain = buildFoldedReducerChain([0, 1, 2, 3], v0, v1, F, S.maleMm, S.femaleMm);
    if (chain) {
      return [
        buildPart(item, settings, {
          partSuffix: 'red-full',
          partName: `Reducer Full Wrap (${W1}×${D1}→${W2}×${D2})`,
          foldCount: 3,
          foldTypeLabel: `${alignLabel} · 1-Part Full Wrap (3 folds)`,
          outerContour: chain.outer,
          netContour: chain.net,
          bendLines: chain.bendLines,
          dimensions: chain.dimensions,
          quantityPerFitting: 1,
        }),
      ];
    }
  } else if (analysis.selectedMode === 'u-fold') {
    const uChain = buildFoldedReducerChain([3, 0, 1], v0, v1, F, S.femaleMm, S.femaleMm);
    if (uChain) {
      const slantTop = Number(Math.hypot(L, b2T - b1T).toFixed(1));
      const top = buildTrapezoidPanel(b1L, b1R, b2L, b2R, slantTop, F, S.maleMm, S.maleMm);
      return [
        buildPart(item, settings, {
          partSuffix: 'red-u',
          partName: `Reducer U-Wrap (3 Faces · 2 Folds)`,
          foldCount: 2,
          foldTypeLabel: `${alignLabel} · 2-Part U-Fold (2 folds)`,
          outerContour: uChain.outer,
          netContour: uChain.net,
          bendLines: uChain.bendLines,
          dimensions: uChain.dimensions,
          quantityPerFitting: 1,
        }),
        buildPart(item, settings, {
          partSuffix: 'red-lid',
          partName: `Reducer Top Cover Panel (${W1}→${W2})`,
          foldCount: 0,
          foldTypeLabel: 'Flat Closing Panel (0 folds)',
          outerContour: top.outer,
          netContour: top.net,
          bendLines: top.bendLines,
          dimensions: [
            { id: 'rt-w1', p1: { x: b1L, y: 0 }, p2: { x: b1R, y: 0 }, label: `W1 ${W1}`, offset: -26 },
          ],
          quantityPerFitting: 1,
        }),
      ];
    }
  } else if (analysis.selectedMode === 'l-wrapper') {
    const l1 = buildFoldedReducerChain([0, 1], v0, v1, F, S.maleMm, S.femaleMm);
    const l2 = buildFoldedReducerChain([2, 3], v0, v1, F, S.maleMm, S.femaleMm);
    if (l1 && l2) {
      const samePair =
        Math.abs(l1.bboxW - l2.bboxW) < 1.5 &&
        Math.abs(l1.bboxH - l2.bboxH) < 1.5 &&
        b1L === (Math.max(W1, W2) - W1) / 2 &&
        b1B === (Math.max(D1, D2) - D1) / 2;
      if (samePair) {
        return [
          buildPart(item, settings, {
            partSuffix: 'red-l-pair',
            partName: `Reducer L-Wrapper (${W1}+${D1}→${W2}+${D2})`,
            foldCount: 1,
            foldTypeLabel: `${alignLabel} · 2-Part 2×L (1 fold ea)`,
            outerContour: l1.outer,
            netContour: l1.net,
            bendLines: l1.bendLines,
            dimensions: l1.dimensions,
            quantityPerFitting: 2,
          }),
        ];
      }
      return [
        buildPart(item, settings, {
          partSuffix: 'red-l1',
          partName: `Reducer L-Wrap Bottom+Right`,
          foldCount: 1,
          foldTypeLabel: `${alignLabel} · L-Fold Half (1 fold)`,
          outerContour: l1.outer,
          netContour: l1.net,
          bendLines: l1.bendLines,
          dimensions: l1.dimensions,
          quantityPerFitting: 1,
        }),
        buildPart(item, settings, {
          partSuffix: 'red-l2',
          partName: `Reducer L-Wrap Top+Left`,
          foldCount: 1,
          foldTypeLabel: `${alignLabel} · L-Fold Half (1 fold)`,
          outerContour: l2.outer,
          netContour: l2.net,
          bendLines: l2.bendLines,
          dimensions: l2.dimensions,
          quantityPerFitting: 1,
        }),
      ];
    }
  } else if (analysis.selectedMode === 'three-piece') {
    // Prefer folding [3, 0] (Left + Bottom) if either side is flat, else [0, 1] (Bottom + Right)
    const lChain = buildFoldedReducerChain([3, 0], v0, v1, F, S.maleMm, S.femaleMm);
    if (lChain) {
      const slantTop = Number(Math.hypot(L, b2T - b1T).toFixed(1));
      const slantRight = Number(Math.hypot(L, b2R - b1R).toFixed(1));
      const top = buildTrapezoidPanel(b1L, b1R, b2L, b2R, slantTop, F, S.maleMm, S.maleMm);
      const right = buildTrapezoidPanel(b1B, b1T, b2B, b2T, slantRight, F, S.femaleMm, S.femaleMm);
      return [
        buildPart(item, settings, {
          partSuffix: 'red-3p-l',
          partName: `Reducer L-Fold (Left+Bottom)`,
          foldCount: 1,
          foldTypeLabel: `${alignLabel} · 3-Part L-Wrap (1 fold)`,
          outerContour: lChain.outer,
          netContour: lChain.net,
          bendLines: lChain.bendLines,
          dimensions: lChain.dimensions,
          quantityPerFitting: 1,
        }),
        buildPart(item, settings, {
          partSuffix: 'red-3p-top',
          partName: `Reducer Top Panel (${W1}→${W2})`,
          foldCount: 0,
          foldTypeLabel: 'Flat Tapered Panel (0 folds)',
          outerContour: top.outer,
          netContour: top.net,
          bendLines: top.bendLines,
          dimensions: [
            { id: 'rt-w1', p1: { x: b1L, y: 0 }, p2: { x: b1R, y: 0 }, label: `W1 ${W1}`, offset: -26 },
          ],
          quantityPerFitting: 1,
        }),
        buildPart(item, settings, {
          partSuffix: 'red-3p-right',
          partName: `Reducer Right Side (${D1}→${D2})`,
          foldCount: 0,
          foldTypeLabel: 'Flat Tapered Side (0 folds)',
          outerContour: right.outer,
          netContour: right.net,
          bendLines: right.bendLines,
          dimensions: [
            { id: 'rr-d1', p1: { x: b1B, y: 0 }, p2: { x: b1T, y: 0 }, label: `D1 ${D1}`, offset: -26 },
          ],
          quantityPerFitting: 1,
        }),
      ];
    }
  }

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
  const cheekSpan1 = Math.max(25, isVert ? item.depth1 : item.width1);
  const cheekSpan2 = Math.max(25, isVert ? (item.depth2 || item.depth1) : (item.width2 || item.width1));
  const wrapWidth = Math.max(25, isVert ? item.width1 : item.depth1);
  const L = Math.max(50, item.lengthOrRadius || 500);
  const shiftY = Number(
    resolveOffsetDimensionMm(item, settings.fittingDefaults?.offsetDefaultMm ?? 250).toFixed(1)
  );
  const slantLen = Number(Math.hypot(L, shiftY).toFixed(1));
  const alphaDeg = Number(((Math.atan2(shiftY, L) * 180) / Math.PI).toFixed(1));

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
    partName: `${isVert ? 'V-Offset' : 'H-Offset'} Cheek (Offset ${Math.round(shiftY)} mm)`,
    foldCount: 0,
    foldTypeLabel: `${isVert ? 'Vertical' : 'Horizontal'} Offset (${Math.round(shiftY)} mm)`,
    outerContour: outerCheek,
    netContour: netCheek,
    bendLines: [
      { id: 'off-fl-in', p1: { x: 0, y: 0 }, p2: { x: 0, y: cheekSpan1 }, kind: 'flange', label: `+${F}` },
      { id: 'off-fl-out', p1: { x: baseCollar + L + baseCollar, y: shiftY }, p2: { x: baseCollar + L + baseCollar, y: shiftY + cheekSpan2 }, kind: 'flange', label: `+${F}` },
      { id: 'off-s-bot', p1: { x: baseCollar, y: 0 }, p2: { x: baseCollar + L, y: shiftY }, kind: 'seam' },
      { id: 'off-s-top', p1: { x: baseCollar, y: cheekSpan1 }, p2: { x: baseCollar + L, y: shiftY + cheekSpan2 }, kind: 'seam' },
    ],
    dimensions: [
      { id: 'off-len', p1: { x: baseCollar, y: -tab }, p2: { x: baseCollar + L, y: -tab }, label: `L ${L} · OFF ${Math.round(shiftY)} mm (${alphaDeg}°)` , offset: -28 },
      { id: 'off-w1', p1: { x: -F, y: 0 }, p2: { x: -F, y: cheekSpan1 }, label: `${isVert ? 'D1' : 'W1'} ${cheekSpan1}`, offset: -30 },
    ],
    quantityPerFitting: 2,
  });

  const netWrapLen = baseCollar + slantLen + baseCollar;
  const { outer: wOut, net: wNet } = makeNotchedRectContour(wrapWidth, netWrapLen, S.femaleMm, S.femaleMm, F, F);
  const wrapPart = buildPart(item, settings, {
    partSuffix: 'off-wrap',
    partName: `Offset Wrapper (Offset ${Math.round(shiftY)} mm)`,
    foldCount: 2,
    foldTypeLabel: `2 Brake Bends (±${alphaDeg}°)` ,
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
 * 8. Branch / Shoe / Collar -> Supports 2-Part / 3-Part / 4-Part / 1-Part single-piece fold selection
 */
export function getBranchShoeFoldAnalysis(
  item: DuctItem,
  settings: FabricationSettings
): {
  selectedMode: Exclude<FoldLayoutMode, 'auto'>;
  options: FoldBreakdownOption[];
  summaryLabel: string;
} {
  const W = Math.max(50, item.width1);
  const D = Math.max(50, item.depth1);
  const L = Math.max(100, item.lengthOrRadius || 220);
  const tapDeg = Math.min(90, Math.max(30, item.angle || 45));
  const F = getFlangeAllowanceMm(item.flangeType, settings);
  const S = getLockProfile(settings.seamType, settings);
  const clinch = Math.max(12, settings.fittingDefaults?.branchClinchTabMm ?? 25);
  const shoeExtra = tapDeg < 85 ? Math.min(W * 0.45, Math.round((D / Math.tan((tapDeg * Math.PI) / 180)) * 0.35)) : 0;
  const maxH = clinch + L + shoeExtra + F;

  const fullW = S.maleMm + 2 * W + 2 * D + S.femaleMm;
  const uMain = Math.min(W + 2 * D, 2 * W + D);
  const uW = S.femaleMm * 2 + uMain;
  const lW = S.maleMm + W + D + S.femaleMm;
  const plateW = S.maleMm * 2 + Math.max(W, D);

  const options: FoldBreakdownOption[] = [
    {
      mode: 'l-wrapper',
      label: '2-Part — 2× L-Wrapper (1 fold ea)',
      fitsSheet: fitsSheetDimensions(lW, maxH, settings),
      piecesPerJoint: 2,
      bendsPerPiece: 1,
      totalBendsPerJoint: 2,
      blankWidthMm: lW,
      blankHeightMm: maxH,
      reason: `2× L-collar ${lW}×${maxH} mm`,
    },
    {
      mode: 'u-fold',
      label: '2-Part — U-Fold + Cover (U+1)',
      fitsSheet: fitsSheetDimensions(uW, maxH, settings),
      piecesPerJoint: 2,
      bendsPerPiece: 2,
      totalBendsPerJoint: 2,
      blankWidthMm: uW,
      blankHeightMm: maxH,
      reason: `U-collar ${uW} mm + flat lid`,
    },
    {
      mode: 'three-piece',
      label: '3-Part — L-Wrap + 2 Plates (1 fold)',
      fitsSheet: fitsSheetDimensions(lW, maxH, settings),
      piecesPerJoint: 3,
      bendsPerPiece: 1,
      totalBendsPerJoint: 1,
      blankWidthMm: lW,
      blankHeightMm: maxH,
      reason: `1× L-collar + 2 flat cheeks`,
    },
    {
      mode: 'four-piece',
      label: '4-Part — 4 Flat Sides (0 folds)',
      fitsSheet: fitsSheetDimensions(plateW, maxH, settings),
      piecesPerJoint: 4,
      bendsPerPiece: 0,
      totalBendsPerJoint: 0,
      blankWidthMm: plateW,
      blankHeightMm: maxH,
      reason: `4 individual sides (max ${plateW} mm)`,
    },
    {
      mode: 'full-wrap',
      label: '1-Part — Shoe Full Wrap (3 folds)',
      fitsSheet: fitsSheetDimensions(fullW, maxH, settings),
      piecesPerJoint: 1,
      bendsPerPiece: 3,
      totalBendsPerJoint: 3,
      blankWidthMm: fullW,
      blankHeightMm: maxH,
      reason: `Single wrap ${fullW}×${maxH} mm`,
    },
  ];

  const req =
    item.foldLayoutMode && item.foldLayoutMode !== 'auto'
      ? item.foldLayoutMode
      : settings.defaultFoldLayoutMode && settings.defaultFoldLayoutMode !== 'auto'
        ? settings.defaultFoldLayoutMode
        : 'auto';
  const selectedMode: Exclude<FoldLayoutMode, 'auto'> =
    req !== 'auto'
      ? req
      : (['l-wrapper', 'u-fold', 'three-piece', 'four-piece'] as Exclude<FoldLayoutMode, 'auto'>[]).find((m) =>
          options.find((o) => o.mode === m && o.fitsSheet)
        ) ?? 'four-piece';

  const chosen = options.find((o) => o.mode === selectedMode) ?? options[0];
  return {
    selectedMode,
    options,
    summaryLabel: `${Math.round(chosen.blankWidthMm)}×${Math.round(chosen.blankHeightMm)} · ${selectedMode}`,
  };
}

function unfoldBranchShoe(item: DuctItem, settings: FabricationSettings): FlatPatternPart[] {
  const W = Math.max(50, item.width1);
  const D = Math.max(50, item.depth1);
  const L = Math.max(100, item.lengthOrRadius || 220);
  const tapDeg = Math.min(90, Math.max(30, item.angle || 45));
  const F = getFlangeAllowanceMm(item.flangeType, settings);
  const S = getLockProfile(settings.seamType, settings);
  const clinch = Math.max(12, settings.fittingDefaults?.branchClinchTabMm ?? 25); // trunk attachment flange tab
  const shoeExtra = tapDeg < 85 ? Math.min(W * 0.45, Math.round(D / Math.tan((tapDeg * Math.PI) / 180) * 0.35)) : 0;

  const { selectedMode } = getBranchShoeFoldAnalysis(item, settings);

  if (selectedMode === 'full-wrap') {
    const netW = 2 * W + 2 * D;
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
      { id: 'bs-clinch-a', p1: { x: S.maleMm, y: clinch + yBevel }, p2: { x: S.maleMm + W, y: clinch }, kind: 'flange', label: `SHOE TAB +${clinch}` },
      { id: 'bs-clinch-b', p1: { x: S.maleMm + W, y: clinch }, p2: { x: S.maleMm + W + D, y: clinch + yBevel }, kind: 'flange', label: `SHOE TAB +${clinch}` },
      { id: 'bs-clinch-c', p1: { x: S.maleMm + W + D, y: clinch + yBevel }, p2: { x: S.maleMm + netW, y: clinch + yBevel }, kind: 'flange', label: `SHOE TAB +${clinch}` },
    ];
    if (F > 0) {
      bendLines.push({ id: 'bs-fl-t', p1: { x: S.maleMm, y: topY }, p2: { x: S.maleMm + netW, y: topY }, kind: 'flange', label: `${item.flangeType} +${F}` });
    }

    return [
      buildPart(item, settings, {
        partSuffix: 'shoe-wrap',
        partName: `Shoe Collar Wrap (${W}×${D} · ${tapDeg}°)` ,
        foldCount: 3,
        foldTypeLabel: `1-Part Full Wrap (3 folds · ${tapDeg}°)` ,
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

  if (selectedMode === 'u-fold') {
    const useWidthBase = W + 2 * D <= 2 * W + D;
    const uPanels = useWidthBase ? [D, W, D] : [W, D, W];
    const lidPanel = useWidthBase ? W : D;
    const uNetW = uPanels.reduce((a, b) => a + b, 0);
    const { outer: uOut, net: uNet } = makeNotchedRectContour(uNetW, L, S.femaleMm, S.femaleMm, clinch, F);
    const { outer: lOut, net: lNet } = makeNotchedRectContour(lidPanel, L, S.maleMm, S.maleMm, clinch, F);
    return [
      buildPart(item, settings, {
        partSuffix: 'shoe-u',
        partName: `Shoe Collar U-Wrap (${uPanels.join('+')})`,
        foldCount: 2,
        foldTypeLabel: `2-Part U-Fold (2 folds · ${tapDeg}°)` ,
        outerContour: uOut,
        netContour: uNet,
        bendLines: [
          { id: 'bsu-b1', p1: { x: S.femaleMm + uPanels[0], y: 0 }, p2: { x: S.femaleMm + uPanels[0], y: clinch + L + F }, kind: 'bend', label: '90°', angleDeg: 90 },
          { id: 'bsu-b2', p1: { x: S.femaleMm + uPanels[0] + uPanels[1], y: 0 }, p2: { x: S.femaleMm + uPanels[0] + uPanels[1], y: clinch + L + F }, kind: 'bend', label: '90°', angleDeg: 90 },
          { id: 'bsu-c', p1: { x: S.femaleMm, y: clinch }, p2: { x: S.femaleMm + uNetW, y: clinch }, kind: 'flange', label: `SHOE +${clinch}` },
          ...(F > 0
            ? [{ id: 'bsu-f', p1: { x: S.femaleMm, y: clinch + L }, p2: { x: S.femaleMm + uNetW, y: clinch + L }, kind: 'flange' as const, label: `${item.flangeType} +${F}` }]
            : []),
        ],
        dimensions: [
          { id: 'bsu-w', p1: { x: 0, y: clinch + L + F }, p2: { x: S.femaleMm * 2 + uNetW, y: clinch + L + F }, label: `U-BLANK ${S.femaleMm * 2 + uNetW}`, offset: 36 },
        ],
        quantityPerFitting: 1,
      }),
      buildPart(item, settings, {
        partSuffix: 'shoe-lid',
        partName: `Shoe Collar Cover (${lidPanel})`,
        foldCount: 0,
        foldTypeLabel: 'Flat Cover Lid (0 folds)',
        outerContour: lOut,
        netContour: lNet,
        bendLines: [
          { id: 'bsl-c2', p1: { x: S.maleMm, y: clinch }, p2: { x: S.maleMm + lidPanel, y: clinch }, kind: 'flange', label: `SHOE +${clinch}` },
          ...(F > 0
            ? [{ id: 'bsl-f2', p1: { x: S.maleMm, y: clinch + L }, p2: { x: S.maleMm + lidPanel, y: clinch + L }, kind: 'flange' as const, label: `${item.flangeType} +${F}` }]
            : []),
        ],
        dimensions: [
          { id: 'bsl-lw', p1: { x: 0, y: clinch + L + F }, p2: { x: S.maleMm * 2 + lidPanel, y: clinch + L + F }, label: `LID ${S.maleMm * 2 + lidPanel}`, offset: 36 },
        ],
        quantityPerFitting: 1,
      }),
    ];
  }

  if (selectedMode === 'three-piece') {
    const netW = W + D;
    const { outer: lOut, net: lNet } = makeNotchedRectContour(netW, L, S.maleMm, S.femaleMm, clinch, F);
    const { outer: wOut, net: wNet } = makeNotchedRectContour(W, L, S.maleMm, S.maleMm, clinch, F);
    const { outer: dOut, net: dNet } = makeNotchedRectContour(D, L, S.femaleMm, S.femaleMm, clinch, F);
    return [
      buildPart(item, settings, {
        partSuffix: 'shoe-3p-l',
        partName: `Shoe L-Wrapper (${W}+${D})`,
        foldCount: 1,
        foldTypeLabel: '3-Part L-Wrapper (1 fold)',
        outerContour: lOut,
        netContour: lNet,
        bendLines: [
          { id: 'bs3-b', p1: { x: S.maleMm + W, y: 0 }, p2: { x: S.maleMm + W, y: clinch + L + F }, kind: 'bend', label: '90°', angleDeg: 90 },
          { id: 'bs3-c', p1: { x: S.maleMm, y: clinch }, p2: { x: S.maleMm + netW, y: clinch }, kind: 'flange', label: `SHOE +${clinch}` },
          ...(F > 0
            ? [{ id: 'bs3-f', p1: { x: S.maleMm, y: clinch + L }, p2: { x: S.maleMm + netW, y: clinch + L }, kind: 'flange' as const, label: `${item.flangeType} +${F}` }]
            : []),
        ],
        dimensions: [{ id: 'bs3-w', p1: { x: 0, y: clinch + L + F }, p2: { x: S.maleMm + netW + S.femaleMm, y: clinch + L + F }, label: `L-BLANK ${S.maleMm + netW + S.femaleMm}`, offset: 36 }],
        quantityPerFitting: 1,
      }),
      buildPart(item, settings, {
        partSuffix: 'shoe-3p-pw',
        partName: `Shoe Side Plate (W${W})`,
        foldCount: 0,
        foldTypeLabel: 'Flat Plate (0 folds)',
        outerContour: wOut,
        netContour: wNet,
        bendLines: [{ id: 'bs3-cw', p1: { x: S.maleMm, y: clinch }, p2: { x: S.maleMm + W, y: clinch }, kind: 'flange' }],
        dimensions: [{ id: 'bs3-ww', p1: { x: 0, y: clinch + L + F }, p2: { x: S.maleMm * 2 + W, y: clinch + L + F }, label: `W ${W}`, offset: 36 }],
        quantityPerFitting: 1,
      }),
      buildPart(item, settings, {
        partSuffix: 'shoe-3p-pd',
        partName: `Shoe Side Plate (D${D})`,
        foldCount: 0,
        foldTypeLabel: 'Flat Plate (0 folds)',
        outerContour: dOut,
        netContour: dNet,
        bendLines: [{ id: 'bs3-cd', p1: { x: S.femaleMm, y: clinch }, p2: { x: S.femaleMm + D, y: clinch }, kind: 'flange' }],
        dimensions: [{ id: 'bs3-wd', p1: { x: 0, y: clinch + L + F }, p2: { x: S.femaleMm * 2 + D, y: clinch + L + F }, label: `D ${D}`, offset: 36 }],
        quantityPerFitting: 1,
      }),
    ];
  }

  if (selectedMode === 'four-piece') {
    const { outer: wOut, net: wNet } = makeNotchedRectContour(W, L, S.maleMm, S.maleMm, clinch, F);
    const { outer: dOut, net: dNet } = makeNotchedRectContour(D, L, S.femaleMm, S.femaleMm, clinch, F);
    return [
      buildPart(item, settings, {
        partSuffix: 'shoe-4p-w',
        partName: `Shoe Top/Bottom Plate (W${W})`,
        foldCount: 0,
        foldTypeLabel: '4-Part Flat Plate (0 folds)',
        outerContour: wOut,
        netContour: wNet,
        bendLines: [{ id: 'bs4-cw', p1: { x: S.maleMm, y: clinch }, p2: { x: S.maleMm + W, y: clinch }, kind: 'flange' }],
        dimensions: [{ id: 'bs4-ww', p1: { x: 0, y: clinch + L + F }, p2: { x: S.maleMm * 2 + W, y: clinch + L + F }, label: `W ${W}`, offset: 36 }],
        quantityPerFitting: 2,
      }),
      buildPart(item, settings, {
        partSuffix: 'shoe-4p-d',
        partName: `Shoe Side Plate (D${D})`,
        foldCount: 0,
        foldTypeLabel: '4-Part Flat Plate (0 folds)',
        outerContour: dOut,
        netContour: dNet,
        bendLines: [{ id: 'bs4-cd', p1: { x: S.femaleMm, y: clinch }, p2: { x: S.femaleMm + D, y: clinch }, kind: 'flange' }],
        dimensions: [{ id: 'bs4-wd', p1: { x: 0, y: clinch + L + F }, p2: { x: S.femaleMm * 2 + D, y: clinch + L + F }, label: `D ${D}`, offset: 36 }],
        quantityPerFitting: 2,
      }),
    ];
  }

  // Default 2× L-Wrapper (2 parts)
  const netW = W + D;
  const { outer, net } = makeNotchedRectContour(netW, L, S.maleMm, S.femaleMm, clinch, F);
  return [
    buildPart(item, settings, {
      partSuffix: 'shoe-l',
      partName: `Shoe Collar Half (${W}+${D})`,
      foldCount: 1,
      foldTypeLabel: '2-Part L-Wrapper (1 fold)',
      outerContour: outer,
      netContour: net,
      bendLines: [
        { id: 'bsl-b', p1: { x: S.maleMm + W, y: 0 }, p2: { x: S.maleMm + W, y: clinch + L + F }, kind: 'bend', label: '90°', angleDeg: 90 },
        { id: 'bsl-c', p1: { x: S.maleMm, y: clinch }, p2: { x: S.maleMm + netW, y: clinch }, kind: 'flange', label: `SHOE +${clinch}` },
        ...(F > 0
          ? [{ id: 'bsl-f', p1: { x: S.maleMm, y: clinch + L }, p2: { x: S.maleMm + netW, y: clinch + L }, kind: 'flange' as const, label: `${item.flangeType} +${F}` }]
          : []),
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
  const lap = Math.max(8, settings.fittingDefaults?.roundLapMm ?? Math.max(15, S.maleMm + 8));
  const maxCollar = Math.max(0, settings.fittingDefaults?.roundElbowMaxCollarMm ?? 35);
  const collar = Math.min(maxCollar, getFlangeAllowanceMm(item.flangeType, settings));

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
  const defaultGore = Math.max(3, Math.min(7, settings.fittingDefaults?.defaultGoreCount ?? 5));
  const gores = Math.max(3, Math.min(7, Math.round(item.goreCount || (deg <= 50 ? Math.min(3, defaultGore) : defaultGore))));
  const miterCuts = 2 * (gores - 1);
  const alpha = theta / miterCuts; // half-angle per miter cut
  const tanAlpha = Math.tan(alpha);

  const circ = Math.PI * Dia;
  const S = getLockProfile(settings.seamType, settings);
  const seamLap = Math.max(8, settings.fittingDefaults?.roundLapMm ?? Math.max(12, S.maleMm + 6));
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

export function getFilterBoxFoldAnalysis(
  item: DuctItem,
  settings: FabricationSettings
): {
  selectedMode: Exclude<FoldLayoutMode, 'auto'>;
  options: FoldBreakdownOption[];
  summaryLabel: string;
} {
  const specs = item.custom_specs ?? {};
  const W = Math.max(150, item.width1 || 600);
  const D = Math.max(150, item.depth1 || 400);
  const L = Math.max(200, Number(specs.box_length_mm) || item.lengthOrRadius || 600);
  const boxW = Math.max(W + 60, 220);
  const boxD = Math.max(D + 60, 220);
  const F = getFlangeAllowanceMm(item.flangeType, settings);
  const S = getLockProfile(settings.seamType, settings);

  const fullW = S.maleMm + 2 * (boxW + boxD) + S.femaleMm;
  const uW = S.femaleMm * 2 + boxW + boxD * 2;
  const lW = S.maleMm + boxW + boxD + S.femaleMm;
  const plateW = S.maleMm * 2 + Math.max(boxW, boxD);
  const blankH = L + F * 2;

  const options: FoldBreakdownOption[] = [
    {
      mode: 'l-wrapper',
      label: '2-Part — 2× L-Wrapper (1 fold ea)',
      fitsSheet: fitsSheetDimensions(lW, blankH, settings),
      piecesPerJoint: 2,
      bendsPerPiece: 1,
      totalBendsPerJoint: 2,
      blankWidthMm: lW,
      blankHeightMm: blankH,
      reason: `2× L-shell (${lW}×${blankH} mm)`,
    },
    {
      mode: 'u-fold',
      label: '2-Part — U-Fold + Cover (U+1)',
      fitsSheet: fitsSheetDimensions(uW, blankH, settings),
      piecesPerJoint: 2,
      bendsPerPiece: 2,
      totalBendsPerJoint: 2,
      blankWidthMm: uW,
      blankHeightMm: blankH,
      reason: `3-wall U-shell (${uW}×${blankH}) + flat wall`,
    },
    {
      mode: 'three-piece',
      label: '3-Part — L-Wrap + 2 Plates (1 fold)',
      fitsSheet: fitsSheetDimensions(lW, blankH, settings),
      piecesPerJoint: 3,
      bendsPerPiece: 1,
      totalBendsPerJoint: 1,
      blankWidthMm: lW,
      blankHeightMm: blankH,
      reason: `1× L-shell (${lW}×${blankH}) + 2 flat walls`,
    },
    {
      mode: 'four-piece',
      label: '4-Part — 4 Flat Walls (0 folds)',
      fitsSheet: fitsSheetDimensions(plateW, blankH, settings),
      piecesPerJoint: 4,
      bendsPerPiece: 0,
      totalBendsPerJoint: 0,
      blankWidthMm: plateW,
      blankHeightMm: blankH,
      reason: `4 loose walls (max ${plateW} mm)`,
    },
    {
      mode: 'full-wrap',
      label: '1-Part — 4-Wall Box Wrap (3 folds)',
      fitsSheet: fitsSheetDimensions(fullW, blankH, settings),
      piecesPerJoint: 1,
      bendsPerPiece: 3,
      totalBendsPerJoint: 3,
      blankWidthMm: fullW,
      blankHeightMm: blankH,
      reason: `Single 4-wall shell (${fullW}×${blankH})`,
    },
  ];

  const req =
    item.foldLayoutMode && item.foldLayoutMode !== 'auto'
      ? item.foldLayoutMode
      : settings.defaultFoldLayoutMode && settings.defaultFoldLayoutMode !== 'auto'
        ? settings.defaultFoldLayoutMode
        : 'auto';
  const selectedMode: Exclude<FoldLayoutMode, 'auto'> =
    req !== 'auto'
      ? req
      : (['l-wrapper', 'u-fold', 'three-piece', 'four-piece'] as Exclude<FoldLayoutMode, 'auto'>[]).find((m) =>
          options.find((o) => o.mode === m && o.fitsSheet)
        ) ?? 'four-piece';

  const chosen = options.find((o) => o.mode === selectedMode) ?? options[0];
  return {
    selectedMode,
    options,
    summaryLabel: `${Math.round(chosen.blankWidthMm)}×${Math.round(chosen.blankHeightMm)} · ${selectedMode}`,
  };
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
        { id: 'vcd-b1', p1: { x: bx1, y: 0 }, p2: { x: bx1, y: F + D + F }, kind: 'bend', label: '90°', angleDeg: 90 },
        { id: 'vcd-b2', p1: { x: bx2, y: 0 }, p2: { x: bx2, y: F + D + F }, kind: 'bend', label: '90°', angleDeg: 90 },
        { id: 'vcd-b3', p1: { x: bx3, y: 0 }, p2: { x: bx3, y: F + D + F }, kind: 'bend', label: '90°', angleDeg: 90 },
        { id: 'vcd-sl', p1: { x: S.maleMm, y: F }, p2: { x: S.maleMm, y: F + D }, kind: 'seam', label: `+${S.maleMm}` },
        { id: 'vcd-sr', p1: { x: S.maleMm + perim, y: F }, p2: { x: S.maleMm + perim, y: F + D }, kind: 'seam', label: `+${S.femaleMm}` },
        ...(F > 0
          ? [
              { id: 'vcd-fl-b', p1: { x: S.maleMm, y: F }, p2: { x: S.maleMm + perim, y: F }, kind: 'flange' as const, label: `${item.flangeType} +${F}` },
              { id: 'vcd-fl-t', p1: { x: S.maleMm, y: F + D }, p2: { x: S.maleMm + perim, y: F + D }, kind: 'flange' as const, label: `${item.flangeType} +${F}` },
            ]
          : []),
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
          { id: 'hs-b1', p1: { x: S.maleMm + spW, y: 0 }, p2: { x: S.maleMm + spW, y: 135 + F }, kind: 'bend', label: '90°', angleDeg: 90 },
          { id: 'hs-b2', p1: { x: S.maleMm + spW + spD, y: 0 }, p2: { x: S.maleMm + spW + spD, y: 135 + F }, kind: 'bend', label: '90°', angleDeg: 90 },
          { id: 'hs-b3', p1: { x: S.maleMm + spW * 2 + spD, y: 0 }, p2: { x: S.maleMm + spW * 2 + spD, y: 135 + F }, kind: 'bend', label: '90°', angleDeg: 90 },
          { id: 'hs-col', p1: { x: S.maleMm, y: 25 }, p2: { x: S.maleMm + spigotPerim, y: 25 }, kind: 'flange', label: 'COLLAR +25' },
          ...(F > 0
            ? [{ id: 'hs-fl', p1: { x: S.maleMm, y: 135 }, p2: { x: S.maleMm + spigotPerim, y: 135 }, kind: 'flange' as const, label: `${item.flangeType} +${F}` }]
            : []),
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

  // 3. Filter Box (BOX-FLT) -> Fold-Connected Casing with Service Door Cutout & Latch Holes + Access Door + Filter Holding Rails
  if (libId === 'lib-box-flt' || specs.stages !== undefined) {
    const W = Math.max(150, item.width1 || 600);
    const D = Math.max(150, item.depth1 || 400);
    const L = Math.max(200, Number(specs.box_length_mm) || item.lengthOrRadius || 600);
    const boxW = Math.max(W + 60, 220);
    const boxD = Math.max(D + 60, 220);
    const accessSide = String(specs.access_side ?? 'Right');

    const bottomDoorCutW = Math.max(120, boxW - 100);
    const sideDoorCutW = Math.max(120, boxD - 80);
    const doorCutLen = Math.max(120, L - 110);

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

    interface BoxWallDef {
      width: number;
      label: string;
      localHoles: Point2D[][];
    }

    const accessWallSideHoles: Point2D[][] = [
      makeRectHole((boxD - sideDoorCutW) * 0.5, (L - doorCutLen) * 0.5, sideDoorCutW, doorCutLen),
      makeCircleHole(18, 28, 7, 12),
      makeCircleHole(boxD - 18, 28, 7, 12),
      makeCircleHole(18, L - 28, 7, 12),
      makeCircleHole(boxD - 18, L - 28, 7, 12),
    ];
    const accessBottomHoles: Point2D[][] = [
      makeRectHole((boxW - bottomDoorCutW) * 0.5, (L - doorCutLen) * 0.5, bottomDoorCutW, doorCutLen),
      makeCircleHole(22, 28, 7, 12),
      makeCircleHole(boxW - 22, 28, 7, 12),
      makeCircleHole(22, L - 28, 7, 12),
      makeCircleHole(boxW - 22, L - 28, 7, 12),
    ];

    const walls: BoxWallDef[] =
      accessSide === 'Bottom'
        ? [
            { width: boxW, label: 'Bottom Access', localHoles: accessBottomHoles },
            { width: boxD, label: 'Right Wall', localHoles: [] },
            { width: boxW, label: 'Top', localHoles: [] },
            { width: boxD, label: 'Left Wall', localHoles: [] },
          ]
        : [
            { width: boxW, label: 'Top', localHoles: [] },
            { width: boxD, label: `${accessSide} Access`, localHoles: accessWallSideHoles },
            { width: boxW, label: 'Bottom', localHoles: [] },
            { width: boxD, label: 'Back Wall', localHoles: [] },
          ];

    const { selectedMode: boxFoldMode } = getFilterBoxFoldAnalysis(item, settings);

    const makeBoxShellPart = (
      suffix: string,
      title: string,
      slice: BoxWallDef[],
      seamL: number,
      seamR: number,
      qtyMult: number,
      foldLabel: string
    ): FlatPatternPart => {
      const netW = slice.reduce((a, w) => a + w.width, 0);
      const { outer, net } = makeNotchedRectContour(netW, L, seamL, seamR, F, F);
      const holes: Point2D[][] = [];
      const bendLines: BendLine[] = [];
      let cursorX = seamL;
      slice.forEach((wall, idx) => {
        for (const h of wall.localHoles) {
          holes.push(h.map((pt) => ({ x: pt.x + cursorX, y: pt.y + F })));
        }
        if (idx < slice.length - 1) {
          const bendX = cursorX + wall.width;
          bendLines.push({
            id: `${suffix}-b-${idx}`,
            p1: { x: bendX, y: 0 },
            p2: { x: bendX, y: L + F * 2 },
            kind: 'bend',
            label: '90°',
            angleDeg: 90,
          });
        }
        cursorX += wall.width;
      });
      if (seamL > 0) {
        bendLines.push({ id: `${suffix}-sl`, p1: { x: seamL, y: F }, p2: { x: seamL, y: F + L }, kind: 'seam' });
      }
      if (seamR > 0) {
        bendLines.push({ id: `${suffix}-sr`, p1: { x: seamL + netW, y: F }, p2: { x: seamL + netW, y: F + L }, kind: 'seam' });
      }
      if (F > 0) {
        bendLines.push(
          { id: `${suffix}-fl-b`, p1: { x: seamL, y: F }, p2: { x: seamL + netW, y: F }, kind: 'flange', label: `${item.flangeType} +${F}` },
          { id: `${suffix}-fl-t`, p1: { x: seamL, y: F + L }, p2: { x: seamL + netW, y: F + L }, kind: 'flange', label: `${item.flangeType} +${F}` }
        );
      }
      return buildPart(item, settings, {
        partSuffix: suffix,
        partName: title,
        foldCount: Math.max(0, slice.length - 1),
        foldTypeLabel: foldLabel,
        outerContour: outer,
        netContour: net,
        innerHoles: holes.length > 0 ? holes : undefined,
        bendLines,
        dimensions: [
          {
            id: `${suffix}-dim`,
            p1: { x: 0, y: L + F * 2 },
            p2: { x: seamL + netW + seamR, y: L + F * 2 },
            label: `${netW}×${L} mm`,
            offset: 36,
          },
        ],
        quantityPerFitting: qtyMult,
      });
    };

    const parts: FlatPatternPart[] = [];
    if (boxFoldMode === 'full-wrap') {
      parts.push(
        makeBoxShellPart(
          'fbox-full',
          `Filter Box 4-Wall Wrap (${boxW}×${boxD}×${L} · ${accessSide} Cutout)`,
          walls,
          S.maleMm,
          S.femaleMm,
          1,
          '1-Part 4-Wall Wrap (3 folds)'
        )
      );
    } else if (boxFoldMode === 'u-fold') {
      parts.push(
        makeBoxShellPart(
          'fbox-u',
          `Filter Box U-Wrap (${boxW}+${boxD}+${boxW})`,
          [walls[0], walls[1], walls[2]],
          S.femaleMm,
          S.femaleMm,
          1,
          '2-Part U-Fold (2 folds)'
        ),
        makeBoxShellPart(
          'fbox-lid',
          `Filter Box Closing Wall (${boxD}×${L})`,
          [walls[3]],
          S.maleMm,
          S.maleMm,
          1,
          '2-Part Flat Cover (0 folds)'
        )
      );
    } else if (boxFoldMode === 'l-wrapper') {
      parts.push(
        makeBoxShellPart(
          'fbox-l-access',
          `Filter Box L-Wrap + ${accessSide} Cutout (${boxW}+${boxD})`,
          [walls[0], walls[1]],
          S.maleMm,
          S.femaleMm,
          1,
          '2-Part L-Wrap (1 fold)'
        ),
        makeBoxShellPart(
          'fbox-l-back',
          `Filter Box L-Wrap Back (${boxW}+${boxD})`,
          [walls[2], walls[3]],
          S.maleMm,
          S.femaleMm,
          1,
          '2-Part L-Wrap (1 fold)'
        )
      );
    } else if (boxFoldMode === 'three-piece') {
      parts.push(
        makeBoxShellPart(
          'fbox-3p-l',
          `Filter Box L-Wrap + ${accessSide} Cutout (${boxW}+${boxD})`,
          [walls[0], walls[1]],
          S.maleMm,
          S.femaleMm,
          1,
          '3-Part L-Wrap (1 fold)'
        ),
        makeBoxShellPart(
          'fbox-3p-w',
          `Filter Box Plain Panel (${boxW}×${L})`,
          [walls[2]],
          S.maleMm,
          S.maleMm,
          1,
          '3-Part Flat Panel (0 folds)'
        ),
        makeBoxShellPart(
          'fbox-3p-d',
          `Filter Box Plain Wall (${boxD}×${L})`,
          [walls[3]],
          S.femaleMm,
          S.femaleMm,
          1,
          '3-Part Flat Wall (0 folds)'
        )
      );
    } else {
      if (accessSide === 'Bottom') {
        parts.push(
          makeBoxShellPart(
            'fbox-4p-bot',
            `Filter Box Bottom Access (${boxW}×${L})`,
            [walls[0]],
            S.maleMm,
            S.femaleMm,
            1,
            '4-Part Cutout Wall (0 folds)'
          ),
          makeBoxShellPart(
            'fbox-4p-top',
            `Filter Box Top Panel (${boxW}×${L})`,
            [walls[2]],
            S.maleMm,
            S.femaleMm,
            1,
            '4-Part Flat Panel (0 folds)'
          ),
          makeBoxShellPart(
            'fbox-4p-sides',
            `Filter Box Side Walls (${boxD}×${L})`,
            [walls[1]],
            S.maleMm,
            S.femaleMm,
            2,
            '4-Part Flat Walls (0 folds)'
          )
        );
      } else {
        parts.push(
          makeBoxShellPart(
            'fbox-4p-tb',
            `Filter Box Top/Bottom (${boxW}×${L})`,
            [walls[0]],
            S.maleMm,
            S.femaleMm,
            2,
            '4-Part Flat Panel (0 folds)'
          ),
          makeBoxShellPart(
            'fbox-4p-access',
            `Access Side Wall (${accessSide} · Door Cutout + Latch Holes)`,
            [walls[1]],
            S.maleMm,
            S.femaleMm,
            1,
            '4-Part Cutout Wall (0 folds)'
          ),
          makeBoxShellPart(
            'fbox-4p-back',
            `Opposite Side Wall (${boxD}×${L})`,
            [walls[3]],
            S.maleMm,
            S.femaleMm,
            1,
            '4-Part Solid Wall (0 folds)'
          )
        );
      }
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
            { id: 'vav-b1', p1: { x: bx1, y: 0 }, p2: { x: bx1, y: F + boxL + F }, kind: 'bend', label: '90°', angleDeg: 90 },
            { id: 'vav-b2', p1: { x: bx2, y: 0 }, p2: { x: bx2, y: F + boxL + F }, kind: 'bend', label: '90°', angleDeg: 90 },
            { id: 'vav-b3', p1: { x: bx3, y: 0 }, p2: { x: bx3, y: F + boxL + F }, kind: 'bend', label: '90°', angleDeg: 90 },
            { id: 'vav-sl', p1: { x: S.maleMm, y: F }, p2: { x: S.maleMm, y: F + boxL }, kind: 'seam' },
            { id: 'vav-sr', p1: { x: S.maleMm + perim, y: F }, p2: { x: S.maleMm + perim, y: F + boxL }, kind: 'seam' },
            ...(F > 0
              ? [
                  { id: 'vav-fl-b', p1: { x: S.maleMm, y: F }, p2: { x: S.maleMm + perim, y: F }, kind: 'flange' as const, label: `${item.flangeType} +${F}` },
                  { id: 'vav-fl-t', p1: { x: S.maleMm, y: F + boxL }, p2: { x: S.maleMm + perim, y: F + boxL }, kind: 'flange' as const, label: `${item.flangeType} +${F}` },
                ]
              : []),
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
            { id: 'vfc-b1', p1: { x: S.maleMm + boxW, y: 0 }, p2: { x: S.maleMm + boxW, y: F + collarLen + F }, kind: 'bend', label: '90°', angleDeg: 90 },
            { id: 'vfc-b2', p1: { x: S.maleMm + boxW + boxH, y: 0 }, p2: { x: S.maleMm + boxW + boxH, y: F + collarLen + F }, kind: 'bend', label: '90°', angleDeg: 90 },
            { id: 'vfc-b3', p1: { x: S.maleMm + boxW * 2 + boxH, y: 0 }, p2: { x: S.maleMm + boxW * 2 + boxH, y: F + collarLen + F }, kind: 'bend', label: '90°', angleDeg: 90 },
            ...(F > 0
              ? [
                  { id: 'vfc-fl-b', p1: { x: S.maleMm, y: F }, p2: { x: S.maleMm + perim, y: F }, kind: 'flange' as const, label: `${item.flangeType} +${F}` },
                  { id: 'vfc-fl-t', p1: { x: S.maleMm, y: F + collarLen }, p2: { x: S.maleMm + perim, y: F + collarLen }, kind: 'flange' as const, label: `${item.flangeType} +${F}` },
                ]
              : []),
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
    const dropBends: BendLine[] = isRound
      ? [
          { id: 'gsn-s', p1: { x: skirtW, y: 20 }, p2: { x: skirtW, y: 20 + dropLen }, kind: 'seam', label: `LAP +${S.femaleMm}` },
          { id: 'gsn-c', p1: { x: 0, y: 20 }, p2: { x: skirtW, y: 20 }, kind: 'flange', label: 'COLLAR +20' },
        ]
      : [
          { id: 'gsn-b1', p1: { x: S.maleMm + W, y: 0 }, p2: { x: S.maleMm + W, y: 20 + dropLen + F }, kind: 'bend', label: '90°', angleDeg: 90 },
          { id: 'gsn-b2', p1: { x: S.maleMm + W + D, y: 0 }, p2: { x: S.maleMm + W + D, y: 20 + dropLen + F }, kind: 'bend', label: '90°', angleDeg: 90 },
          { id: 'gsn-b3', p1: { x: S.maleMm + W * 2 + D, y: 0 }, p2: { x: S.maleMm + W * 2 + D, y: 20 + dropLen + F }, kind: 'bend', label: '90°', angleDeg: 90 },
          { id: 'gsn-sl', p1: { x: S.maleMm, y: 20 }, p2: { x: S.maleMm, y: 20 + dropLen }, kind: 'seam' },
          { id: 'gsn-sr', p1: { x: S.maleMm + skirtW, y: 20 }, p2: { x: S.maleMm + skirtW, y: 20 + dropLen }, kind: 'seam' },
          { id: 'gsn-col', p1: { x: S.maleMm, y: 20 }, p2: { x: S.maleMm + skirtW, y: 20 }, kind: 'flange', label: 'COLLAR +20' },
          ...(F > 0
            ? [{ id: 'gsn-fl', p1: { x: S.maleMm, y: 20 + dropLen }, p2: { x: S.maleMm + skirtW, y: 20 + dropLen }, kind: 'flange' as const, label: `${item.flangeType} +${F}` }]
            : []),
        ];
    const dropPart = buildPart(item, settings, {
      partSuffix: 'gsn-drop',
      partName: `Gooseneck Drop Skirt (${ang}° · Drop ${dropLen}mm)`,
      foldCount: isRound ? 0 : 3,
      foldTypeLabel: isRound ? 'Rolled Hood Skirt' : '4-Sided Hood Skirt',
      outerContour: outer,
      netContour: net,
      bendLines: dropBends,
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
  } else if (!item.lib_id && (ft === 'Concentric Reducer' || ft === 'Eccentric Reducer')) {
    const analysis = getReducerFoldAnalysis(item, settings, ft === 'Eccentric Reducer');
    foldSummaryLabel = analysis.summaryLabel;
    activeFoldMode = analysis.selectedMode;
    foldOptions = analysis.options;
  } else if (!item.lib_id && ft === 'Branch / Shoe') {
    const analysis = getBranchShoeFoldAnalysis(item, settings);
    foldSummaryLabel = analysis.summaryLabel;
    activeFoldMode = analysis.selectedMode;
    foldOptions = analysis.options;
  } else if (item.lib_id === 'lib-box-flt' || item.custom_specs?.stages !== undefined) {
    const analysis = getFilterBoxFoldAnalysis(item, settings);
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

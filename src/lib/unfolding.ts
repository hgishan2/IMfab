import {
  BendLine,
  CornerItemBreakdown,
  DimensionCallout,
  DuctItem,
  FabricationSettings,
  FlatPatternPart,
  Point2D,
} from '../types/duct';
import {
  getFlangeAllowanceMm,
  getFlangeCornersPerEnd,
  getGaugeSpec,
  getLockProfile,
} from './constants';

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

/**
 * Normalize all coordinates so bounding box starts at (0, 0)
 */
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
    fittingType: item.fittingType,
    partName: config.partName,
    jointLabel: config.jointLabel,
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

/**
 * Creates a rectangular panel with corner relief notches at flange/seam intersections
 */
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
  const nL = seamLeft > 0 && (flangeBottom > 0 || flangeTop > 0) ? Math.min(seamLeft, 12) : 0;
  const nR = seamRight > 0 && (flangeBottom > 0 || flangeTop > 0) ? Math.min(seamRight, 12) : 0;

  const pts: Point2D[] = [];

  // Bottom edge (y = 0)
  if (flangeBottom > 0 && seamLeft > 0) {
    pts.push({ x: seamLeft, y: 0 });
    pts.push({ x: seamLeft + netW, y: 0 });
    pts.push({ x: seamLeft + netW, y: flangeBottom });
    pts.push({ x: totalW - (nR > 0 ? 0 : 0), y: flangeBottom });
  } else {
    pts.push({ x: 0, y: 0 });
    pts.push({ x: totalW, y: 0 });
  }

  // Top-right corner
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

  // Bottom-left return
  if (flangeBottom > 0 && seamLeft > 0) {
    pts.push({ x: 0, y: flangeBottom + netH });
    pts.push({ x: 0, y: flangeBottom });
    pts.push({ x: seamLeft, y: flangeBottom });
  }

  // Deduplicate adjacent identical points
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

  void nL;
  void nR;
  return { outer: cleaned, net };
}

/**
 * 1. Straight Duct -> Split by Max Duct Length, unfolded into 2 L-Wrapper halves (W + D)
 */
function unfoldStraightDuct(item: DuctItem, settings: FabricationSettings): FlatPatternPart[] {
  const W = Math.max(50, item.width1);
  const D = Math.max(50, item.depth1);
  const totalLen = Math.max(50, item.lengthOrRadius);
  const maxLen = Math.max(300, settings.maxDuctLengthMm);
  const F = getFlangeAllowanceMm(item.flangeType, settings);
  const S = getLockProfile(settings.seamType, settings);

  // Split into standard joints if longer than maxDuctLengthMm
  const jointLengths: number[] = [];
  let remaining = totalLen;
  while (remaining > 0.5) {
    const seg = Math.min(remaining, maxLen);
    jointLengths.push(Number(seg.toFixed(1)));
    remaining -= seg;
  }

  // Group identical joint lengths to keep clean parts with quantity multiplier
  const grouped = new Map<number, number>();
  for (const jl of jointLengths) {
    grouped.set(jl, (grouped.get(jl) ?? 0) + 1);
  }

  const parts: FlatPatternPart[] = [];
  let jIdx = 0;

  for (const [segLen, count] of grouped.entries()) {
    jIdx += 1;
    const netW = W + D;
    const { outer, net } = makeNotchedRectContour(netW, segLen, S.maleMm, S.femaleMm, F, F);

    const bendLines: BendLine[] = [
      {
        id: 'bend-90',
        p1: { x: S.maleMm + W, y: 0 },
        p2: { x: S.maleMm + W, y: F + segLen + F },
        kind: 'bend',
        label: '90° BEND',
        angleDeg: 90,
      },
      {
        id: 'seam-m',
        p1: { x: S.maleMm, y: F },
        p2: { x: S.maleMm, y: F + segLen },
        kind: 'seam',
        label: `MALE +${S.maleMm}`,
      },
      {
        id: 'seam-f',
        p1: { x: S.maleMm + netW, y: F },
        p2: { x: S.maleMm + netW, y: F + segLen },
        kind: 'seam',
        label: `${settings.seamType} +${S.femaleMm}`,
      },
    ];

    if (F > 0) {
      bendLines.push(
        {
          id: 'flange-b',
          p1: { x: S.maleMm, y: F },
          p2: { x: S.maleMm + netW, y: F },
          kind: 'flange',
          label: `${item.flangeType} +${F}`,
        },
        {
          id: 'flange-t',
          p1: { x: S.maleMm, y: F + segLen },
          p2: { x: S.maleMm + netW, y: F + segLen },
          kind: 'flange',
          label: `${item.flangeType} +${F}`,
        }
      );
    }

    const totalW = S.maleMm + netW + S.femaleMm;
    const totalH = F + segLen + F;

    const dimensions: DimensionCallout[] = [
      {
        id: 'dim-w',
        p1: { x: S.maleMm, y: F + segLen / 2 },
        p2: { x: S.maleMm + W, y: F + segLen / 2 },
        label: `W ${W}`,
        offset: -24,
      },
      {
        id: 'dim-d',
        p1: { x: S.maleMm + W, y: F + segLen / 2 },
        p2: { x: S.maleMm + W + D, y: F + segLen / 2 },
        label: `D ${D}`,
        offset: -24,
      },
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
      },
    ];

    parts.push(
      buildPart(item, settings, {
        partSuffix: `lwrap-j${jIdx}`,
        partName: `L-Wrapper (W${W} + D${D})`,
        jointLabel: jointLengths.length > 1 ? `Joint ${segLen} mm ×${count * 2}` : undefined,
        outerContour: outer,
        netContour: net,
        bendLines,
        dimensions,
        quantityPerFitting: 2 * count,
      })
    );
  }

  return parts;
}

/**
 * 2. Radius Elbow (default 90°, supports any angle 15°–120°) -> 2 Cheek Plates + Throat Wrapper + Heel Wrapper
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
  const collar = Math.max(F, 25); // tangent straight collar for flange roll/cleat

  const steps = 28;
  const cheekOuter: Point2D[] = [];
  const cheekNet: Point2D[] = [];

  // Net Cheek: center at (0, 0). Inlet tangent at angle 0 (along +X, extending down to y = -collar),
  // sweeping counter-clockwise to angle theta.
  // Net inlet line: x from R to R+W1 at y = 0; flange extension down to y = -collar.
  cheekNet.push({ x: R, y: -collar });
  cheekNet.push({ x: R + W1, y: -collar });
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = t * theta;
    const w = W1 + (W2 - W1) * t;
    cheekNet.push({ x: (R + w) * Math.cos(a), y: (R + w) * Math.sin(a) });
  }
  // Outlet flange tangent extension along angle theta + pi/2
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

  // Outer Cheek with seam tab (+S.maleMm along curved inner/outer edges) and collar end notches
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

  // Add inner/outer seam fold arcs as segmented bend lines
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

  const cheekDims: DimensionCallout[] = [
    {
      id: 'dim-inlet',
      p1: { x: R, y: -collar },
      p2: { x: R + W1, y: -collar },
      label: `W1 ${W1}`,
      offset: -28,
    },
    {
      id: 'dim-r',
      p1: { x: 0, y: 0 },
      p2: { x: R, y: 0 },
      label: `R ${R} · ${deg}°`,
      offset: -22,
    },
  ];

  const cheekPart = buildPart(item, settings, {
    partSuffix: 'cheek',
    partName: `Cheek Plate (${deg}° Elbow)`,
    outerContour: cheekOuter,
    netContour: cheekNet,
    bendLines: cheekBendLines,
    dimensions: cheekDims,
    quantityPerFitting: 2,
  });

  // Throat Wrapper
  const throatArc = Number((R * theta).toFixed(1));
  const throatTotalLen = throatArc + collar * 2;
  const { outer: tOuter, net: tNet } = makeNotchedRectContour(
    D,
    throatArc,
    S.femaleMm,
    S.femaleMm,
    collar,
    collar
  );
  const throatPart = buildPart(item, settings, {
    partSuffix: 'throat',
    partName: `Throat Wrapper (R${R})`,
    outerContour: tOuter,
    netContour: tNet,
    bendLines: [
      {
        id: 't-seam-l',
        p1: { x: S.femaleMm, y: collar },
        p2: { x: S.femaleMm, y: collar + throatArc },
        kind: 'seam',
        label: `SEAM +${S.femaleMm}`,
      },
      {
        id: 't-seam-r',
        p1: { x: S.femaleMm + D, y: collar },
        p2: { x: S.femaleMm + D, y: collar + throatArc },
        kind: 'seam',
        label: `SEAM +${S.femaleMm}`,
      },
      {
        id: 't-col-b',
        p1: { x: S.femaleMm, y: collar },
        p2: { x: S.femaleMm + D, y: collar },
        kind: 'flange',
        label: `COLLAR +${collar}`,
      },
      {
        id: 't-col-t',
        p1: { x: S.femaleMm, y: collar + throatArc },
        p2: { x: S.femaleMm + D, y: collar + throatArc },
        kind: 'flange',
        label: `COLLAR +${collar}`,
      },
    ],
    dimensions: [
      {
        id: 't-dim-w',
        p1: { x: S.femaleMm, y: collar + throatArc },
        p2: { x: S.femaleMm + D, y: collar + throatArc },
        label: `D ${D} (+${S.femaleMm * 2})`,
        offset: 36,
      },
      {
        id: 't-dim-l',
        p1: { x: S.femaleMm * 2 + D, y: 0 },
        p2: { x: S.femaleMm * 2 + D, y: throatTotalLen },
        label: `ARC ${throatArc} (+${collar * 2}) = ${throatTotalLen}`,
        offset: 40,
      },
    ],
    quantityPerFitting: 1,
  });

  // Heel Wrapper (uses average outer radius)
  const heelR = R + (W1 + W2) * 0.5;
  const heelArc = Number((heelR * theta).toFixed(1));
  const heelTotalLen = heelArc + collar * 2;
  const { outer: hOuter, net: hNet } = makeNotchedRectContour(
    D,
    heelArc,
    S.femaleMm,
    S.femaleMm,
    collar,
    collar
  );
  const heelPart = buildPart(item, settings, {
    partSuffix: 'heel',
    partName: `Heel Wrapper (R${Math.round(heelR)})`,
    outerContour: hOuter,
    netContour: hNet,
    bendLines: [
      {
        id: 'h-seam-l',
        p1: { x: S.femaleMm, y: collar },
        p2: { x: S.femaleMm, y: collar + heelArc },
        kind: 'seam',
        label: `SEAM +${S.femaleMm}`,
      },
      {
        id: 'h-seam-r',
        p1: { x: S.femaleMm + D, y: collar },
        p2: { x: S.femaleMm + D, y: collar + heelArc },
        kind: 'seam',
        label: `SEAM +${S.femaleMm}`,
      },
      {
        id: 'h-col-b',
        p1: { x: S.femaleMm, y: collar },
        p2: { x: S.femaleMm + D, y: collar },
        kind: 'flange',
        label: `COLLAR +${collar}`,
      },
      {
        id: 'h-col-t',
        p1: { x: S.femaleMm, y: collar + heelArc },
        p2: { x: S.femaleMm + D, y: collar + heelArc },
        kind: 'flange',
        label: `COLLAR +${collar}`,
      },
    ],
    dimensions: [
      {
        id: 'h-dim-w',
        p1: { x: S.femaleMm, y: collar + heelArc },
        p2: { x: S.femaleMm + D, y: collar + heelArc },
        label: `D ${D} (+${S.femaleMm * 2})`,
        offset: 36,
      },
      {
        id: 'h-dim-l',
        p1: { x: S.femaleMm * 2 + D, y: 0 },
        p2: { x: S.femaleMm * 2 + D, y: heelTotalLen },
        label: `ARC ${heelArc} (+${collar * 2}) = ${heelTotalLen}`,
        offset: 40,
      },
    ],
    quantityPerFitting: 1,
  });

  return [cheekPart, throatPart, heelPart];
}

/**
 * 3. Square Elbow (90° Mitered / Vane Elbow) -> 2 L-Cheeks + Heel Wrapper + Throat Wrapper
 */
function unfoldSquareElbow(item: DuctItem, settings: FabricationSettings): FlatPatternPart[] {
  const W1 = Math.max(50, item.width1);
  const W2 = Math.max(50, item.width2 || W1);
  const D = Math.max(50, item.depth1);
  const C = Math.max(40, item.lengthOrRadius || 100); // straight throat extension
  const F = getFlangeAllowanceMm(item.flangeType, settings);
  const S = getLockProfile(settings.seamType, settings);
  const tab = S.maleMm;

  // Net L-cheek geometry:
  // Inlet at x=0 (y from 0 to W1), Outlet at y=W1+C (x from C to C+W2)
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

  const cheekBendLines: BendLine[] = [
    {
      id: 'vane-diag',
      p1: { x: C, y: W1 },
      p2: { x: C + W2, y: 0 },
      kind: 'center',
      label: 'VANE TRACK',
    },
    {
      id: 'flange-in',
      p1: { x: 0, y: 0 },
      p2: { x: 0, y: W1 },
      kind: 'flange',
      label: F > 0 ? `+${F}` : undefined,
    },
    {
      id: 'flange-out',
      p1: { x: C, y: W1 + C },
      p2: { x: C + W2, y: W1 + C },
      kind: 'flange',
      label: F > 0 ? `+${F}` : undefined,
    },
    {
      id: 'heel-b',
      p1: { x: 0, y: 0 },
      p2: { x: C + W2, y: 0 },
      kind: 'seam',
    },
    {
      id: 'heel-r',
      p1: { x: C + W2, y: 0 },
      p2: { x: C + W2, y: W1 + C },
      kind: 'seam',
    },
  ];

  const cheekPart = buildPart(item, settings, {
    partSuffix: 'sq-cheek',
    partName: `Square Elbow Cheek (${W1}→${W2})`,
    outerContour: outerCheek,
    netContour: netCheek,
    bendLines: cheekBendLines,
    dimensions: [
      {
        id: 'sq-w1',
        p1: { x: -F, y: 0 },
        p2: { x: -F, y: W1 },
        label: `W1 ${W1}`,
        offset: -32,
      },
      {
        id: 'sq-w2',
        p1: { x: C, y: W1 + C + F },
        p2: { x: C + W2, y: W1 + C + F },
        label: `W2 ${W2}`,
        offset: 32,
      },
      {
        id: 'sq-tot-x',
        p1: { x: -F, y: -tab },
        p2: { x: C + W2 + tab, y: -tab },
        label: `${C + W2 + F + tab} mm`,
        offset: -36,
      },
    ],
    quantityPerFitting: 2,
  });

  // Heel Wrapper (90 deg fold)
  const heelSeg1 = C + W2;
  const heelSeg2 = W1 + C;
  const heelNetLen = heelSeg1 + heelSeg2;
  const { outer: hOut, net: hNet } = makeNotchedRectContour(
    D,
    heelNetLen,
    S.femaleMm,
    S.femaleMm,
    F,
    F
  );
  const heelPart = buildPart(item, settings, {
    partSuffix: 'sq-heel',
    partName: `Heel Wrapper (90° Fold)`,
    outerContour: hOut,
    netContour: hNet,
    bendLines: [
      {
        id: 'bend-90-heel',
        p1: { x: S.femaleMm, y: F + heelSeg1 },
        p2: { x: S.femaleMm + D, y: F + heelSeg1 },
        kind: 'bend',
        label: '90° BEND',
        angleDeg: 90,
      },
      {
        id: 'h-s-l',
        p1: { x: S.femaleMm, y: F },
        p2: { x: S.femaleMm, y: F + heelNetLen },
        kind: 'seam',
        label: `SEAM +${S.femaleMm}`,
      },
      {
        id: 'h-s-r',
        p1: { x: S.femaleMm + D, y: F },
        p2: { x: S.femaleMm + D, y: F + heelNetLen },
        kind: 'seam',
        label: `SEAM +${S.femaleMm}`,
      },
    ],
    dimensions: [
      {
        id: 'sqh-w',
        p1: { x: S.femaleMm, y: F + heelNetLen },
        p2: { x: S.femaleMm + D, y: F + heelNetLen },
        label: `D ${D} (+${S.femaleMm * 2})`,
        offset: 36,
      },
      {
        id: 'sqh-l',
        p1: { x: S.femaleMm * 2 + D, y: 0 },
        p2: { x: S.femaleMm * 2 + D, y: F * 2 + heelNetLen },
        label: `${heelSeg1}+${heelSeg2} (+${F * 2})`,
        offset: 40,
      },
    ],
    quantityPerFitting: 1,
  });

  // Throat Wrapper (90 deg fold)
  const throatNetLen = C + C;
  const { outer: tOut, net: tNet } = makeNotchedRectContour(
    D,
    throatNetLen,
    S.femaleMm,
    S.femaleMm,
    F,
    F
  );
  const throatPart = buildPart(item, settings, {
    partSuffix: 'sq-throat',
    partName: `Throat Wrapper (90° Fold)`,
    outerContour: tOut,
    netContour: tNet,
    bendLines: [
      {
        id: 'bend-90-throat',
        p1: { x: S.femaleMm, y: F + C },
        p2: { x: S.femaleMm + D, y: F + C },
        kind: 'bend',
        label: '90° BEND',
        angleDeg: 90,
      },
      {
        id: 't-s-l',
        p1: { x: S.femaleMm, y: F },
        p2: { x: S.femaleMm, y: F + throatNetLen },
        kind: 'seam',
      },
      {
        id: 't-s-r',
        p1: { x: S.femaleMm + D, y: F },
        p2: { x: S.femaleMm + D, y: F + throatNetLen },
        kind: 'seam',
      },
    ],
    dimensions: [
      {
        id: 'sqt-w',
        p1: { x: S.femaleMm, y: F + throatNetLen },
        p2: { x: S.femaleMm + D, y: F + throatNetLen },
        label: `D ${D}`,
        offset: 32,
      },
      {
        id: 'sqt-l',
        p1: { x: S.femaleMm * 2 + D, y: 0 },
        p2: { x: S.femaleMm * 2 + D, y: F * 2 + throatNetLen },
        label: `${C}+${C} (+${F * 2})`,
        offset: 38,
      },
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

  // Unit outward normals for left and right sloped edges
  const dxL = b2LeftX - b1LeftX;
  const dyL = slantLen;
  const lenL = Math.hypot(dxL, dyL);
  const nxL = -dyL / lenL; // points left
  const nyL = dxL / lenL;

  const dxR = b2RightX - b1RightX;
  const dyR = slantLen;
  const lenR = Math.hypot(dxR, dyR);
  const nxR = dyR / lenR; // points right
  const nyR = -dxR / lenR;

  const outer: Point2D[] = [];
  // Bottom flange collar
  if (flange > 0) {
    outer.push({ x: b1LeftX, y: 0 });
    outer.push({ x: b1RightX, y: 0 });
    outer.push({ x: b1RightX, y: flange });
  } else {
    outer.push({ x: b1LeftX, y: flange });
    outer.push({ x: b1RightX, y: flange });
  }

  // Right sloped seam allowance
  if (seamRight > 0) {
    outer.push({ x: b1RightX + nxR * seamRight, y: flange + nyR * seamRight });
    outer.push({ x: b2RightX + nxR * seamRight, y: flange + slantLen + nyR * seamRight });
    outer.push({ x: b2RightX, y: flange + slantLen });
  } else {
    outer.push({ x: b2RightX, y: flange + slantLen });
  }

  // Top flange collar
  if (flange > 0) {
    outer.push({ x: b2RightX, y: flange + slantLen + flange });
    outer.push({ x: b2LeftX, y: flange + slantLen + flange });
    outer.push({ x: b2LeftX, y: flange + slantLen });
  } else {
    outer.push({ x: b2LeftX, y: flange + slantLen });
  }

  // Left sloped seam allowance
  if (seamLeft > 0) {
    outer.push({ x: b2LeftX + nxL * seamLeft, y: flange + slantLen + nyL * seamLeft });
    outer.push({ x: b1LeftX + nxL * seamLeft, y: flange + nyL * seamLeft });
    outer.push({ x: b1LeftX, y: flange });
  }

  const bendLines: BendLine[] = [
    {
      id: 'seam-l',
      p1: { x: b1LeftX, y: flange },
      p2: { x: b2LeftX, y: flange + slantLen },
      kind: 'seam',
      label: `SEAM +${seamLeft}`,
    },
    {
      id: 'seam-r',
      p1: { x: b1RightX, y: flange },
      p2: { x: b2RightX, y: flange + slantLen },
      kind: 'seam',
      label: `SEAM +${seamRight}`,
    },
  ];

  if (flange > 0) {
    bendLines.push(
      {
        id: 'flange-b',
        p1: { x: b1LeftX, y: flange },
        p2: { x: b1RightX, y: flange },
        kind: 'flange',
        label: `FLANGE +${flange}`,
      },
      {
        id: 'flange-t',
        p1: { x: b2LeftX, y: flange + slantLen },
        p2: { x: b2RightX, y: flange + slantLen },
        kind: 'flange',
        label: `FLANGE +${flange}`,
      }
    );
  }

  return { outer, net, bendLines };
}

/**
 * 4. Concentric Reducer -> 2 Top/Bottom Trapezoids + 2 Left/Right Trapezoids
 */
function unfoldConcentricReducer(item: DuctItem, settings: FabricationSettings): FlatPatternPart[] {
  const W1 = Math.max(50, item.width1);
  const D1 = Math.max(50, item.depth1);
  const W2 = Math.max(50, item.width2 || W1);
  const D2 = Math.max(50, item.depth2 || D1);
  const L = Math.max(80, item.lengthOrRadius || 400);
  const F = getFlangeAllowanceMm(item.flangeType, settings);
  const S = getLockProfile(settings.seamType, settings);

  // Top & Bottom panels (true slant length accounts for half depth difference)
  const slantTB = Number(Math.hypot(L, (D1 - D2) / 2).toFixed(1));
  const maxWTB = Math.max(W1, W2);
  const b1L_tb = (maxWTB - W1) / 2;
  const b1R_tb = b1L_tb + W1;
  const b2L_tb = (maxWTB - W2) / 2;
  const b2R_tb = b2L_tb + W2;

  const tb = buildTrapezoidPanel(
    b1L_tb,
    b1R_tb,
    b2L_tb,
    b2R_tb,
    slantTB,
    F,
    S.maleMm,
    S.maleMm
  );

  const tbPart = buildPart(item, settings, {
    partSuffix: 'con-tb',
    partName: `Top / Bottom Panel (${W1}→${W2})`,
    outerContour: tb.outer,
    netContour: tb.net,
    bendLines: tb.bendLines,
    dimensions: [
      {
        id: 'tb-w1',
        p1: { x: b1L_tb, y: 0 },
        p2: { x: b1R_tb, y: 0 },
        label: `W1 ${W1}`,
        offset: -26,
      },
      {
        id: 'tb-w2',
        p1: { x: b2L_tb, y: F * 2 + slantTB },
        p2: { x: b2R_tb, y: F * 2 + slantTB },
        label: `W2 ${W2}`,
        offset: 26,
      },
      {
        id: 'tb-sl',
        p1: { x: Math.max(b1R_tb, b2R_tb) + S.maleMm, y: F },
        p2: { x: Math.max(b1R_tb, b2R_tb) + S.maleMm, y: F + slantTB },
        label: `SLANT ${slantTB} mm`,
        offset: 38,
      },
    ],
    quantityPerFitting: 2,
  });

  // Left & Right panels (true slant length accounts for half width difference)
  const slantLR = Number(Math.hypot(L, (W1 - W2) / 2).toFixed(1));
  const maxDLR = Math.max(D1, D2);
  const b1L_lr = (maxDLR - D1) / 2;
  const b1R_lr = b1L_lr + D1;
  const b2L_lr = (maxDLR - D2) / 2;
  const b2R_lr = b2L_lr + D2;

  const lr = buildTrapezoidPanel(
    b1L_lr,
    b1R_lr,
    b2L_lr,
    b2R_lr,
    slantLR,
    F,
    S.femaleMm,
    S.femaleMm
  );

  const lrPart = buildPart(item, settings, {
    partSuffix: 'con-lr',
    partName: `Side Panel (${D1}→${D2})`,
    outerContour: lr.outer,
    netContour: lr.net,
    bendLines: lr.bendLines,
    dimensions: [
      {
        id: 'lr-d1',
        p1: { x: b1L_lr, y: 0 },
        p2: { x: b1R_lr, y: 0 },
        label: `D1 ${D1}`,
        offset: -26,
      },
      {
        id: 'lr-d2',
        p1: { x: b2L_lr, y: F * 2 + slantLR },
        p2: { x: b2R_lr, y: F * 2 + slantLR },
        label: `D2 ${D2}`,
        offset: 26,
      },
      {
        id: 'lr-sl',
        p1: { x: Math.max(b1R_lr, b2R_lr) + S.femaleMm, y: F },
        p2: { x: Math.max(b1R_lr, b2R_lr) + S.femaleMm, y: F + slantLR },
        label: `SLANT ${slantLR} mm`,
        offset: 38,
      },
    ],
    quantityPerFitting: 2,
  });

  return [tbPart, lrPart];
}

/**
 * 5. Eccentric Reducer (Flat Bottom & Flat Left) -> 4 distinct panels
 */
function unfoldEccentricReducer(item: DuctItem, settings: FabricationSettings): FlatPatternPart[] {
  const W1 = Math.max(50, item.width1);
  const D1 = Math.max(50, item.depth1);
  const W2 = Math.max(50, item.width2 || W1);
  const D2 = Math.max(50, item.depth2 || D1);
  const L = Math.max(80, item.lengthOrRadius || 400);
  const F = getFlangeAllowanceMm(item.flangeType, settings);
  const S = getLockProfile(settings.seamType, settings);

  // Bottom (flat in Z -> true length = L, flush left)
  const bot = buildTrapezoidPanel(0, W1, 0, W2, L, F, S.maleMm, S.maleMm);
  const botPart = buildPart(item, settings, {
    partSuffix: 'ecc-bot',
    partName: `Bottom Flat Panel (${W1}→${W2})`,
    outerContour: bot.outer,
    netContour: bot.net,
    bendLines: bot.bendLines,
    dimensions: [
      { id: 'eb-w1', p1: { x: 0, y: 0 }, p2: { x: W1, y: 0 }, label: `W1 ${W1}`, offset: -26 },
      {
        id: 'eb-w2',
        p1: { x: 0, y: F * 2 + L },
        p2: { x: W2, y: F * 2 + L },
        label: `W2 ${W2}`,
        offset: 26,
      },
      {
        id: 'eb-l',
        p1: { x: Math.max(W1, W2) + S.maleMm, y: F },
        p2: { x: Math.max(W1, W2) + S.maleMm, y: F + L },
        label: `TRUE LEN ${L} mm`,
        offset: 38,
      },
    ],
    quantityPerFitting: 1,
  });

  // Top (sloped vertically by D1 - D2, flush left)
  const slantTop = Number(Math.hypot(L, D1 - D2).toFixed(1));
  const top = buildTrapezoidPanel(0, W1, 0, W2, slantTop, F, S.maleMm, S.maleMm);
  const topPart = buildPart(item, settings, {
    partSuffix: 'ecc-top',
    partName: `Top Sloped Panel (${W1}→${W2})`,
    outerContour: top.outer,
    netContour: top.net,
    bendLines: top.bendLines,
    dimensions: [
      { id: 'et-w1', p1: { x: 0, y: 0 }, p2: { x: W1, y: 0 }, label: `W1 ${W1}`, offset: -26 },
      {
        id: 'et-l',
        p1: { x: Math.max(W1, W2) + S.maleMm, y: F },
        p2: { x: Math.max(W1, W2) + S.maleMm, y: F + slantTop },
        label: `SLANT ${slantTop} mm`,
        offset: 38,
      },
    ],
    quantityPerFitting: 1,
  });

  // Left (flat in X -> true length = L, flush bottom)
  const left = buildTrapezoidPanel(0, D1, 0, D2, L, F, S.femaleMm, S.femaleMm);
  const leftPart = buildPart(item, settings, {
    partSuffix: 'ecc-left',
    partName: `Left Flat Side (${D1}→${D2})`,
    outerContour: left.outer,
    netContour: left.net,
    bendLines: left.bendLines,
    dimensions: [
      { id: 'el-d1', p1: { x: 0, y: 0 }, p2: { x: D1, y: 0 }, label: `D1 ${D1}`, offset: -26 },
      {
        id: 'el-l',
        p1: { x: Math.max(D1, D2) + S.femaleMm, y: F },
        p2: { x: Math.max(D1, D2) + S.femaleMm, y: F + L },
        label: `TRUE LEN ${L} mm`,
        offset: 38,
      },
    ],
    quantityPerFitting: 1,
  });

  // Right (sloped horizontally by W1 - W2, flush bottom)
  const slantRight = Number(Math.hypot(L, W1 - W2).toFixed(1));
  const right = buildTrapezoidPanel(0, D1, 0, D2, slantRight, F, S.femaleMm, S.femaleMm);
  const rightPart = buildPart(item, settings, {
    partSuffix: 'ecc-right',
    partName: `Right Sloped Side (${D1}→${D2})`,
    outerContour: right.outer,
    netContour: right.net,
    bendLines: right.bendLines,
    dimensions: [
      { id: 'er-d1', p1: { x: 0, y: 0 }, p2: { x: D1, y: 0 }, label: `D1 ${D1}`, offset: -26 },
      {
        id: 'er-l',
        p1: { x: Math.max(D1, D2) + S.femaleMm, y: F },
        p2: { x: Math.max(D1, D2) + S.femaleMm, y: F + slantRight },
        label: `SLANT ${slantRight} mm`,
        offset: 38,
      },
    ],
    quantityPerFitting: 1,
  });

  return [botPart, topPart, leftPart, rightPart];
}

/**
 * 6. Offset (S-Bend) -> 2 Offset Cheek Plates + 2 Folded Wrapper Strips
 */
function unfoldOffset(item: DuctItem, settings: FabricationSettings): FlatPatternPart[] {
  const W1 = Math.max(50, item.width1);
  const W2 = Math.max(50, item.width2 || W1);
  const D = Math.max(50, item.depth1);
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

  // Cheek plate oriented horizontally: X is axial length, Y is lateral width + offset
  const netCheek: Point2D[] = [
    { x: 0, y: 0 },
    { x: baseCollar, y: 0 },
    { x: baseCollar + L, y: shiftY },
    { x: baseCollar + L + baseCollar, y: shiftY },
    { x: baseCollar + L + baseCollar, y: shiftY + W2 },
    { x: baseCollar + L, y: shiftY + W2 },
    { x: baseCollar, y: W1 },
    { x: 0, y: W1 },
  ];

  const outerCheek: Point2D[] = [
    { x: -F, y: 0 },
    { x: baseCollar, y: 0 },
    { x: baseCollar, y: -tab },
    { x: baseCollar + L, y: shiftY - tab },
    { x: baseCollar + L, y: shiftY },
    { x: baseCollar + L + baseCollar + F, y: shiftY },
    { x: baseCollar + L + baseCollar + F, y: shiftY + W2 },
    { x: baseCollar + L, y: shiftY + W2 },
    { x: baseCollar + L, y: shiftY + W2 + tab },
    { x: baseCollar, y: W1 + tab },
    { x: baseCollar, y: W1 },
    { x: -F, y: W1 },
  ];

  const cheekPart = buildPart(item, settings, {
    partSuffix: 'off-cheek',
    partName: `Offset Cheek Plate (Shift ${Math.round(shiftY)} mm)`,
    outerContour: outerCheek,
    netContour: netCheek,
    bendLines: [
      { id: 'off-fl-in', p1: { x: 0, y: 0 }, p2: { x: 0, y: W1 }, kind: 'flange', label: `+${F}` },
      {
        id: 'off-fl-out',
        p1: { x: baseCollar + L + baseCollar, y: shiftY },
        p2: { x: baseCollar + L + baseCollar, y: shiftY + W2 },
        kind: 'flange',
        label: `+${F}`,
      },
      { id: 'off-s-bot', p1: { x: baseCollar, y: 0 }, p2: { x: baseCollar + L, y: shiftY }, kind: 'seam' },
      {
        id: 'off-s-top',
        p1: { x: baseCollar, y: W1 },
        p2: { x: baseCollar + L, y: shiftY + W2 },
        kind: 'seam',
      },
    ],
    dimensions: [
      {
        id: 'off-len',
        p1: { x: baseCollar, y: -tab },
        p2: { x: baseCollar + L, y: -tab },
        label: `L ${L} · ${alphaDeg}° (Shift ${shiftY})`,
        offset: -28,
      },
      {
        id: 'off-w1',
        p1: { x: -F, y: 0 },
        p2: { x: -F, y: W1 },
        label: `W1 ${W1}`,
        offset: -30,
      },
    ],
    quantityPerFitting: 2,
  });

  // Wrapper strips (2 pieces, each has 2 internal bend lines at +/- alphaDeg)
  const netWrapLen = baseCollar + slantLen + baseCollar;
  const { outer: wOut, net: wNet } = makeNotchedRectContour(
    D,
    netWrapLen,
    S.femaleMm,
    S.femaleMm,
    F,
    F
  );
  const wrapPart = buildPart(item, settings, {
    partSuffix: 'off-wrap',
    partName: `Offset Wrapper Strip (±${alphaDeg}° Bends)`,
    outerContour: wOut,
    netContour: wNet,
    bendLines: [
      {
        id: 'off-b1',
        p1: { x: S.femaleMm, y: collar },
        p2: { x: S.femaleMm + D, y: collar },
        kind: 'bend',
        label: `+${alphaDeg}° BEND`,
        angleDeg: alphaDeg,
      },
      {
        id: 'off-b2',
        p1: { x: S.femaleMm, y: collar + slantLen },
        p2: { x: S.femaleMm + D, y: collar + slantLen },
        kind: 'bend',
        label: `-${alphaDeg}° BEND`,
        angleDeg: -alphaDeg,
      },
      {
        id: 'off-s1',
        p1: { x: S.femaleMm, y: F },
        p2: { x: S.femaleMm, y: F + netWrapLen },
        kind: 'seam',
      },
      {
        id: 'off-s2',
        p1: { x: S.femaleMm + D, y: F },
        p2: { x: S.femaleMm + D, y: F + netWrapLen },
        kind: 'seam',
      },
    ],
    dimensions: [
      {
        id: 'ow-w',
        p1: { x: S.femaleMm, y: F + netWrapLen },
        p2: { x: S.femaleMm + D, y: F + netWrapLen },
        label: `D ${D} (+${S.femaleMm * 2})`,
        offset: 34,
      },
      {
        id: 'ow-l',
        p1: { x: S.femaleMm * 2 + D, y: 0 },
        p2: { x: S.femaleMm * 2 + D, y: F * 2 + netWrapLen },
        label: `SLANT ${slantLen} + COLLARS = ${F * 2 + netWrapLen}`,
        offset: 40,
      },
    ],
    quantityPerFitting: 2,
  });

  return [cheekPart, wrapPart];
}

/**
 * 7. End Cap -> 1 rectangular plate with 4 folded edge tabs & 45° miter corner notches
 */
function unfoldEndCap(item: DuctItem, settings: FabricationSettings): FlatPatternPart[] {
  const W = Math.max(50, item.width1);
  const D = Math.max(50, item.depth1);
  const F = getFlangeAllowanceMm(item.flangeType, settings);
  const hem = Math.max(
    25,
    item.lengthOrRadius || F || settings.fittingDefaults?.endCapHemMm || 30
  );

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

  const capPart = buildPart(item, settings, {
    partSuffix: 'endcap',
    partName: `End Cap (${W} × ${D})`,
    outerContour: outer,
    netContour: net,
    bendLines,
    dimensions: [
      { id: 'ec-w', p1: { x: hem, y: hem + D }, p2: { x: hem + W, y: hem + D }, label: `W ${W} (+${hem * 2})`, offset: 48 },
      { id: 'ec-d', p1: { x: hem + W, y: hem }, p2: { x: hem + W, y: hem + D }, label: `D ${D} (+${hem * 2})`, offset: 48 },
    ],
    quantityPerFitting: 1,
  });

  return [capPart];
}

/**
 * Master dispatcher: unfolds any DuctItem into its 2D FlatPatternPart list
 */
export function unfoldDuctItem(
  item: DuctItem,
  settings: FabricationSettings
): FlatPatternPart[] {
  switch (item.fittingType) {
    case 'Straight Duct':
      return unfoldStraightDuct(item, settings);
    case 'Radius Elbow 90°':
      return unfoldRadiusElbow(item, settings);
    case 'Square Elbow':
      return unfoldSquareElbow(item, settings);
    case 'Concentric Reducer':
      return unfoldConcentricReducer(item, settings);
    case 'Eccentric Reducer':
      return unfoldEccentricReducer(item, settings);
    case 'Offset':
      return unfoldOffset(item, settings);
    case 'End Cap':
      return unfoldEndCap(item, settings);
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
}

export function computeItemCorners(
  item: DuctItem,
  settings: FabricationSettings
): CornerItemBreakdown {
  const qty = Math.max(1, item.quantity);
  const cornersPerEnd = getFlangeCornersPerEnd(item.flangeType, settings);
  const endsPerJoint = item.fittingType === 'End Cap' ? 1 : 2;
  let jointsCount = 1;
  if (item.fittingType === 'Straight Duct') {
    const totalLen = Math.max(50, item.lengthOrRadius);
    const maxLen = Math.max(300, settings.maxDuctLengthMm);
    jointsCount = Math.max(1, Math.ceil((totalLen - 0.5) / maxLen));
  }
  const totalCorners = jointsCount * endsPerJoint * cornersPerEnd * qty;
  return {
    itemId: item.id,
    itemNo: item.itemNo,
    tagSystem: item.tagSystem,
    fittingType: item.fittingType,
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

  return {
    parts,
    totalPartsCount,
    grossAreaSqM: grossAreaMm2 / 1_000_000,
    netAreaSqM: netAreaMm2 / 1_000_000,
    totalWeightKg,
    totalCorners: cornerInfo.totalCorners,
  };
}

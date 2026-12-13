import {
  BendLine,
  CutSegment,
  DuctItem,
  FabricationSettings,
  FlatPatternPart,
  GaugeType,
  NestedPartInstance,
  NestedSheet,
  Point2D,
} from '../types/duct';
import { DEFAULT_GAUGE_PROFILES, getGaugeSpec } from './constants';
import { unfoldDuctItem } from './unfolding';

interface AABB {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

type RotationDeg = number;
type AutoRotationDeg = 0 | 90 | 180 | 270;

interface ShapeVariant {
  part: FlatPatternPart;
  deg: RotationDeg;
  w: number;
  h: number;
  localPoly: Point2D[];
  localHoles: Point2D[][];
  localBends: BendLine[];
  localCuts: CutSegment[];
  edgeAabbs: AABB[];
  fillRatio: number;
  isNearRect: boolean;
  concaveAnchors: Point2D[];
  centroid: Point2D;
}

interface PlacedPolygon {
  aabb: AABB;
  poly: Point2D[];
  edgeAabbs: AABB[];
  variant: ShapeVariant;
  dx: number;
  dy: number;
  instance: NestedPartInstance;
}

function normalizeDeg(deg: number): number {
  const n = ((deg % 360) + 360) % 360;
  return Number(n.toFixed(1));
}

function rotatePoint90(
  p: Point2D,
  bboxW: number,
  bboxH: number,
  deg: AutoRotationDeg
): Point2D {
  switch (deg) {
    case 0:
      return { x: p.x, y: p.y };
    case 90:
      return { x: p.y, y: bboxW - p.x };
    case 180:
      return { x: bboxW - p.x, y: bboxH - p.y };
    case 270:
      return { x: bboxH - p.y, y: p.x };
  }
}

function rotateContourAndBends(
  part: FlatPatternPart,
  deg: number
): {
  deg: number;
  w: number;
  h: number;
  localPoly: Point2D[];
  localHoles: Point2D[][];
  localBends: BendLine[];
  localCuts: CutSegment[];
} {
  const norm = normalizeDeg(deg);
  const srcHoles = part.innerHoles ?? [];
  const srcCuts = part.cutSegments ?? [];
  if (norm === 0 || norm === 90 || norm === 180 || norm === 270) {
    const d = norm as AutoRotationDeg;
    const w = d === 90 || d === 270 ? part.bboxHeight : part.bboxWidth;
    const h = d === 90 || d === 270 ? part.bboxWidth : part.bboxHeight;
    return {
      deg: d,
      w,
      h,
      localPoly: part.outerContour.map((p) => rotatePoint90(p, part.bboxWidth, part.bboxHeight, d)),
      localHoles: srcHoles.map((hole) =>
        hole.map((p) => rotatePoint90(p, part.bboxWidth, part.bboxHeight, d))
      ),
      localBends: part.bendLines.map((bl) => ({
        ...bl,
        p1: rotatePoint90(bl.p1, part.bboxWidth, part.bboxHeight, d),
        p2: rotatePoint90(bl.p2, part.bboxWidth, part.bboxHeight, d),
      })),
      localCuts: srcCuts.map((cs) => ({
        ...cs,
        p1: rotatePoint90(cs.p1, part.bboxWidth, part.bboxHeight, d),
        p2: rotatePoint90(cs.p2, part.bboxWidth, part.bboxHeight, d),
      })),
    };
  }

  // Arbitrary rotation angle matching legacy CCW convention (phi = -norm * PI/180 in Y-down space)
  const phi = -(norm * Math.PI) / 180;
  const c = Math.cos(phi);
  const s = Math.sin(phi);
  const rotRaw = (p: Point2D): Point2D => ({
    x: p.x * c - p.y * s,
    y: p.x * s + p.y * c,
  });

  const rawPoly = part.outerContour.map(rotRaw);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < rawPoly.length; i++) {
    const p = rawPoly[i];
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = part.bboxWidth;
    maxY = part.bboxHeight;
  }

  const shift = (p: Point2D): Point2D => ({
    x: Number((p.x - minX).toFixed(2)),
    y: Number((p.y - minY).toFixed(2)),
  });

  return {
    deg: norm,
    w: Number((maxX - minX).toFixed(2)),
    h: Number((maxY - minY).toFixed(2)),
    localPoly: rawPoly.map(shift),
    localHoles: srcHoles.map((hole) => hole.map((p) => shift(rotRaw(p)))),
    localBends: part.bendLines.map((bl) => ({
      ...bl,
      p1: shift(rotRaw(bl.p1)),
      p2: shift(rotRaw(bl.p2)),
    })),
    localCuts: srcCuts.map((cs) => ({
      ...cs,
      p1: shift(rotRaw(cs.p1)),
      p2: shift(rotRaw(cs.p2)),
    })),
  };
}

function translatePoint(p: Point2D, dx: number, dy: number): Point2D {
  return {
    x: Number((p.x + dx).toFixed(2)),
    y: Number((p.y + dy).toFixed(2)),
  };
}

function computePolygonCentroid(poly: Point2D[]): Point2D {
  if (poly.length === 0) return { x: 0, y: 0 };
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < poly.length; i++) {
    sx += poly[i].x;
    sy += poly[i].y;
  }
  return { x: sx / poly.length, y: sy / poly.length };
}

function extractConcaveAnchors(
  localPoly: Point2D[],
  w: number,
  h: number,
  fillRatio: number
): Point2D[] {
  if (fillRatio >= 0.9 || localPoly.length < 4) return [];

  // Collect vertices that sit meaningfully inside the bounding box (concave pockets / sloped edges)
  const interior: Point2D[] = [];
  const tol = 6;
  for (let i = 0; i < localPoly.length; i++) {
    const v = localPoly[i];
    const nearXEdge = v.x < tol || v.x > w - tol;
    const nearYEdge = v.y < tol || v.y > h - tol;
    if (!nearXEdge && !nearYEdge) {
      interior.push(v);
    } else if (!nearXEdge || !nearYEdge) {
      // Mid-edge step vertices (like square elbow L-step or trapezoid neck)
      const isCorner =
        (v.x < tol || v.x > w - tol) && (v.y < tol || v.y > h - tol);
      if (!isCorner) {
        interior.push(v);
      }
    }
  }

  if (interior.length <= 3) return interior;

  // Evenly sample 3 key points along the concave/sloped boundary (start, center, end)
  return [
    interior[0],
    interior[Math.floor((interior.length - 1) / 2)],
    interior[interior.length - 1],
  ];
}

function buildShapeVariant(part: FlatPatternPart, rawDeg: RotationDeg): ShapeVariant {
  const { deg, w, h, localPoly, localHoles, localBends, localCuts } = rotateContourAndBends(part, rawDeg);
  const edgeAabbs: AABB[] = [];
  for (let i = 0; i < localPoly.length; i++) {
    const a = localPoly[i];
    const b = localPoly[(i + 1) % localPoly.length];
    edgeAabbs.push({
      minX: Math.min(a.x, b.x),
      minY: Math.min(a.y, b.y),
      maxX: Math.max(a.x, b.x),
      maxY: Math.max(a.y, b.y),
    });
  }
  const fillRatio = part.grossAreaMm2 / Math.max(1, w * h);
  const isNearRect =
    (deg === 0 || deg === 90 || deg === 180 || deg === 270) &&
    fillRatio > 0.94 &&
    Math.min(w, h) > 80;
  return {
    part,
    deg,
    w,
    h,
    localPoly,
    localHoles,
    localBends,
    localCuts,
    edgeAabbs,
    fillRatio,
    isNearRect,
    concaveAnchors: extractConcaveAnchors(localPoly, w, h, fillRatio),
    centroid: computePolygonCentroid(localPoly),
  };
}

function pointInTranslatedPolygon(
  px: number,
  py: number,
  poly: Point2D[],
  dx: number,
  dy: number
): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x + dx;
    const yi = poly[i].y + dy;
    const xj = poly[j].x + dx;
    const yj = poly[j].y + dy;

    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function segmentsIntersectCoords(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): boolean {
  const ccw1 = (dy - ay) * (cx - ax) > (cy - ay) * (dx - ax);
  const ccw2 = (dy - by) * (cx - bx) > (cy - by) * (dx - bx);
  if (ccw1 === ccw2) return false;
  const ccw3 = (cy - ay) * (bx - ax) > (by - ay) * (cx - ax);
  const ccw4 = (dy - ay) * (bx - ax) > (by - ay) * (dx - ax);
  return ccw3 !== ccw4;
}

function pointToSegmentDistSqCoords(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) {
    const ex = px - ax;
    const ey = py - ay;
    return ex * ex + ey * ey;
  }
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const rx = px - (ax + t * dx);
  const ry = py - (ay + t * dy);
  return rx * rx + ry * ry;
}

/**
 * Fast exact polygon-to-polygon clearance check using zero heap allocations
 */
function variantHasClearanceAgainstPlaced(
  cand: ShapeVariant,
  cdx: number,
  cdy: number,
  candAabb: AABB,
  existing: PlacedPolygon,
  kerf: number,
  kerfSq: number
): boolean {
  const exAabb = existing.aabb;
  // Fast AABB rejection
  if (
    candAabb.maxX + kerf <= exAabb.minX + 0.01 ||
    exAabb.maxX + kerf <= candAabb.minX + 0.01 ||
    candAabb.maxY + kerf <= exAabb.minY + 0.01 ||
    exAabb.maxY + kerf <= candAabb.minY + 0.01
  ) {
    return true;
  }

  // Solid near-rectangular parts (e.g. Straight Duct wrappers, End Caps) cannot interlock
  if (cand.isNearRect && existing.variant.isNearRect) {
    return false;
  }

  const polyA = cand.localPoly;
  const polyB = existing.variant.localPoly;
  const edx = existing.dx;
  const edy = existing.dy;

  // Quick point-in-polygon checks (first vertex + centroid)
  if (
    pointInTranslatedPolygon(polyA[0].x + cdx, polyA[0].y + cdy, polyB, edx, edy) ||
    pointInTranslatedPolygon(
      cand.centroid.x + cdx,
      cand.centroid.y + cdy,
      polyB,
      edx,
      edy
    ) ||
    pointInTranslatedPolygon(polyB[0].x + edx, polyB[0].y + edy, polyA, cdx, cdy) ||
    pointInTranslatedPolygon(
      existing.variant.centroid.x + edx,
      existing.variant.centroid.y + edy,
      polyA,
      cdx,
      cdy
    )
  ) {
    return false;
  }

  const edgesA = cand.edgeAabbs;
  const edgesB = existing.variant.edgeAabbs;
  const nA = polyA.length;
  const nB = polyB.length;

  for (let i = 0; i < nA; i++) {
    const ea = edgesA[i];
    const eaMinX = ea.minX + cdx - kerf;
    const eaMaxX = ea.maxX + cdx + kerf;
    const eaMinY = ea.minY + cdy - kerf;
    const eaMaxY = ea.maxY + cdy + kerf;

    // Skip edge entirely if its expanded AABB misses the other polygon's AABB
    if (
      eaMaxX <= exAabb.minX + 0.01 ||
      eaMinX >= exAabb.maxX - 0.01 ||
      eaMaxY <= exAabb.minY + 0.01 ||
      eaMinY >= exAabb.maxY - 0.01
    ) {
      continue;
    }

    const a1 = polyA[i];
    const a2 = polyA[(i + 1) % nA];
    const a1x = a1.x + cdx;
    const a1y = a1.y + cdy;
    const a2x = a2.x + cdx;
    const a2y = a2.y + cdy;

    for (let j = 0; j < nB; j++) {
      const eb = edgesB[j];
      if (
        eaMaxX <= eb.minX + edx + 0.01 ||
        eaMinX >= eb.maxX + edx - 0.01 ||
        eaMaxY <= eb.minY + edy + 0.01 ||
        eaMinY >= eb.maxY + edy - 0.01
      ) {
        continue;
      }

      const b1 = polyB[j];
      const b2 = polyB[(j + 1) % nB];
      const b1x = b1.x + edx;
      const b1y = b1.y + edy;
      const b2x = b2.x + edx;
      const b2y = b2.y + edy;

      if (segmentsIntersectCoords(a1x, a1y, a2x, a2y, b1x, b1y, b2x, b2y)) {
        return false;
      }

      const d1 = pointToSegmentDistSqCoords(a1x, a1y, b1x, b1y, b2x, b2y);
      if (d1 < kerfSq) return false;
      const d2 = pointToSegmentDistSqCoords(a2x, a2y, b1x, b1y, b2x, b2y);
      if (d2 < kerfSq) return false;
      const d3 = pointToSegmentDistSqCoords(b1x, b1y, a1x, a1y, a2x, a2y);
      if (d3 < kerfSq) return false;
      const d4 = pointToSegmentDistSqCoords(b2x, b2y, a1x, a1y, a2x, a2y);
      if (d4 < kerfSq) return false;
    }
  }

  return true;
}

function fitsInBin(
  cand: ShapeVariant,
  dx: number,
  dy: number,
  placed: PlacedPolygon[],
  kerf: number,
  kerfSq: number
): boolean {
  const candAabb: AABB = {
    minX: dx,
    minY: dy,
    maxX: dx + cand.w,
    maxY: dy + cand.h,
  };
  for (let i = 0; i < placed.length; i++) {
    if (
      !variantHasClearanceAgainstPlaced(
        cand,
        dx,
        dy,
        candAabb,
        placed[i],
        kerf,
        kerfSq
      )
    ) {
      return false;
    }
  }
  return true;
}

function buildPlacedInstance(
  variant: ShapeVariant,
  instanceId: string,
  x: number,
  y: number
): PlacedPolygon {
  const { part, deg, w, h, localPoly, localHoles, localBends, localCuts, edgeAabbs } = variant;
  const rx = Number(x.toFixed(2));
  const ry = Number(y.toFixed(2));
  const transformedOuter = localPoly.map((p) => translatePoint(p, rx, ry));
  const transformedHoles = localHoles.map((hole) =>
    hole.map((p) => translatePoint(p, rx, ry))
  );
  const rotatedBends = localBends.map((bl) => ({
    ...bl,
    p1: translatePoint(bl.p1, rx, ry),
    p2: translatePoint(bl.p2, rx, ry),
  }));
  const transformedCuts = localCuts.map((cs) => ({
    ...cs,
    p1: translatePoint(cs.p1, rx, ry),
    p2: translatePoint(cs.p2, rx, ry),
  }));

  return {
    aabb: { minX: rx, minY: ry, maxX: rx + w, maxY: ry + h },
    poly: transformedOuter,
    edgeAabbs,
    variant,
    dx: rx,
    dy: ry,
    instance: {
      instanceId,
      part,
      x: rx,
      y: ry,
      rotationDeg: deg,
      placedWidth: w,
      placedHeight: h,
      transformedContour: transformedOuter,
      transformedHoles: transformedHoles.length > 0 ? transformedHoles : undefined,
      transformedBendLines: rotatedBends,
      transformedCutSegments: transformedCuts.length > 0 ? transformedCuts : undefined,
    },
  };
}

interface BinState {
  placed: PlacedPolygon[];
  maxX: number;
  maxY: number;
  usedArea: number;
}

type CandidateSortMode = 'left-bottom' | 'bottom-left';

/**
 * Generates compact, high-value Skyline + Concave Pocket candidate coordinates (fast O(N) + focused anchors)
 */
function generateCandidatesForSheet(
  placed: PlacedPolygon[],
  cand: ShapeVariant,
  margin: number,
  kerf: number,
  bedX: number,
  bedY: number,
  sortMode: CandidateSortMode
): Point2D[] {
  const cw = cand.w;
  const ch = cand.h;
  const maxAllowedX = bedX - margin - cw;
  const maxAllowedY = bedY - margin - ch;
  if (maxAllowedX < margin - 0.01 || maxAllowedY < margin - 0.01) return [];

  const seen = new Set<number>();
  const pts: Point2D[] = [];

  const pushPt = (rawX: number, rawY: number) => {
    if (rawX < margin - 0.05 || rawX > maxAllowedX + 0.05) return;
    if (rawY < margin - 0.05 || rawY > maxAllowedY + 0.05) return;
    const ix = Math.round(Math.max(margin, Math.min(maxAllowedX, rawX)) * 10);
    const iy = Math.round(Math.max(margin, Math.min(maxAllowedY, rawY)) * 10);
    const key = ix * 200000 + iy;
    if (!seen.has(key)) {
      seen.add(key);
      pts.push({ x: ix / 10, y: iy / 10 });
    }
  };

  pushPt(margin, margin);

  const xs = new Set<number>([margin, Number(maxAllowedX.toFixed(1))]);
  const ys = new Set<number>([margin, Number(maxAllowedY.toFixed(1))]);

  const addX = (val: number) => {
    if (val >= margin - 0.05 && val <= maxAllowedX + 0.05) {
      xs.add(Math.max(margin, Math.min(maxAllowedX, Number(val.toFixed(1)))));
    }
  };
  const addY = (val: number) => {
    if (val >= margin - 0.05 && val <= maxAllowedY + 0.05) {
      ys.add(Math.max(margin, Math.min(maxAllowedY, Number(val.toFixed(1)))));
    }
  };

  for (let i = 0; i < placed.length; i++) {
    const p = placed[i];
    const ax1 = p.aabb.minX;
    const ay1 = p.aabb.minY;
    const ax2 = p.aabb.maxX;
    const ay2 = p.aabb.maxY;

    // AABB skyline ledges
    addX(ax2 + kerf);
    addY(ay2 + kerf);
    addX(ax1);
    addY(ay1);
    addX(ax1 - cw - kerf);
    addY(ay1 - ch - kerf);

    // Direct contact pairs for flush alignment along right/top walls
    pushPt(ax2 + kerf, margin);
    pushPt(margin, ay2 + kerf);
    pushPt(ax2 + kerf, ay1);
    pushPt(ax1, ay2 + kerf);
    pushPt(ax2 + kerf, ay2 - ch);
    pushPt(ax2 - cw, ay2 + kerf);
    pushPt(maxAllowedX, ay1);
    pushPt(ax1, maxAllowedY);

    // Concave pocket interlocking anchors (only for irregular shapes like elbows, reducers, offsets)
    if (p.variant.concaveAnchors.length > 0) {
      const anchors = p.variant.concaveAnchors;
      for (let k = 0; k < anchors.length; k++) {
        const vx = anchors[k].x + p.dx;
        const vy = anchors[k].y + p.dy;
        pushPt(vx + kerf, vy + kerf);
        pushPt(vx - cw - kerf, vy + kerf);
        pushPt(vx + kerf, vy - ch - kerf);
        pushPt(vx - cw - kerf, vy - ch - kerf);
        pushPt(ax1, vy + kerf);
        pushPt(vx + kerf, ay1);
        pushPt(ax2 - cw, vy - ch - kerf);
        pushPt(vx - cw - kerf, ay2 - ch);
      }
    }

    // Reciprocal pocket anchors when candidate itself is concave (tuck candidate pocket around existing part corners)
    if (cand.concaveAnchors.length > 0) {
      const anchors = cand.concaveAnchors;
      for (let k = 0; k < anchors.length; k++) {
        const cx = anchors[k].x;
        const cy = anchors[k].y;
        pushPt(ax2 + kerf - cx, ay1);
        pushPt(ax1, ay2 + kerf - cy);
        pushPt(ax1 - cx - kerf, ay1 - cy - kerf);
        pushPt(ax2 + kerf - cx, ay2 + kerf - cy);
      }
    }
  }

  // Combine interval-filtered AABB skyline ledges (eliminates useless O(N^2) empty-air intersections)
  const xArr = Array.from(xs);
  const yArr = Array.from(ys);

  // For each x ledge, pair ONLY with margin/maxAllowedY and top ledges of parts whose X-span actually overlaps [x, x+cw]
  for (let xi = 0; xi < xArr.length; xi++) {
    const x = xArr[xi];
    pushPt(x, margin);
    pushPt(x, maxAllowedY);
    for (let i = 0; i < placed.length; i++) {
      const p = placed[i];
      if (p.aabb.maxX + kerf > x - 0.01 && p.aabb.minX - kerf < x + cw + 0.01) {
        pushPt(x, p.aabb.maxY + kerf);
        pushPt(x, p.aabb.minY - ch - kerf);
      }
      // Concave diagonal probe: allow sliding into concave bounding-box voids
      if (p.variant.fillRatio < 0.85 && cand.fillRatio < 0.88) {
        pushPt(x, p.aabb.minY);
        pushPt(x, p.aabb.maxY - ch);
      }
    }
  }

  // Symmetrically, for each y ledge, pair ONLY with margin/maxAllowedX and right ledges of parts whose Y-span overlaps [y, y+ch]
  for (let yi = 0; yi < yArr.length; yi++) {
    const y = yArr[yi];
    pushPt(margin, y);
    pushPt(maxAllowedX, y);
    for (let i = 0; i < placed.length; i++) {
      const p = placed[i];
      if (p.aabb.maxY + kerf > y - 0.01 && p.aabb.minY - kerf < y + ch + 0.01) {
        pushPt(p.aabb.maxX + kerf, y);
        pushPt(p.aabb.minX - cw - kerf, y);
      }
    }
  }

  if (sortMode === 'left-bottom') {
    pts.sort((a, b) => (Math.abs(a.x - b.x) > 0.5 ? a.x - b.x : a.y - b.y));
  } else {
    pts.sort((a, b) => (Math.abs(a.y - b.y) > 0.5 ? a.y - b.y : a.x - b.x));
  }
  return pts;
}

interface NestStrategy {
  name: string;
  sortMode: CandidateSortMode;
  bestBinSearch: boolean;
  binSelectionMode?: 'first-fit' | 'best-fit-slack';
  sortParts: (a: FlatPatternPart, b: FlatPatternPart) => number;
  scorePlacement: (
    bin: BinState,
    pt: Point2D,
    cw: number,
    ch: number
  ) => number;
}

function getVariant(
  cache: Map<string, ShapeVariant>,
  part: FlatPatternPart,
  deg: RotationDeg
): ShapeVariant {
  const key = `${part.partId}@${deg}`;
  let v = cache.get(key);
  if (!v) {
    v = buildShapeVariant(part, deg);
    cache.set(key, v);
  }
  return v;
}

function runSingleStrategy(
  parts: FlatPatternPart[],
  bedX: number,
  bedY: number,
  margin: number,
  kerf: number,
  kerfSq: number,
  allowedRotations: RotationDeg[],
  strategy: NestStrategy,
  variantCache: Map<string, ShapeVariant>
): { bins: BinState[]; oversized: FlatPatternPart[] } {
  const usableW = bedX - margin * 2;
  const usableH = bedY - margin * 2;

  const sorted = [...parts].sort(strategy.sortParts);
  const bins: BinState[] = [];
  const oversized: FlatPatternPart[] = [];

  for (let idx = 0; idx < sorted.length; idx++) {
    const part = sorted[idx];

    const validVariants: ShapeVariant[] = [];
    for (let r = 0; r < allowedRotations.length; r++) {
      const deg = allowedRotations[r];
      const v = getVariant(variantCache, part, deg);
      if (v.w > usableW + 0.01 || v.h > usableH + 0.01) continue;
      // Deduplicate 180/270 symmetric rotations on near-rectangular blanks
      if (v.isNearRect) {
        if (deg === 180 && validVariants.some((u) => u.deg === 0)) continue;
        if (deg === 270 && validVariants.some((u) => u.deg === 90)) continue;
        if (deg === 90 && Math.abs(v.w - v.h) < 0.5 && validVariants.some((u) => u.deg === 0)) {
          continue;
        }
      }
      validVariants.push(v);
    }

    if (validVariants.length === 0) {
      oversized.push(part);
      continue;
    }

    let chosenBinIndex = -1;
    let chosenVariant: ShapeVariant | null = null;
    let chosenPt: Point2D | null = null;
    let globalBestScore = Infinity;

    for (let bIdx = 0; bIdx < bins.length; bIdx++) {
      const bin = bins[bIdx];

      // Quick physical capacity check before searching candidates on this sheet
      if (bin.usedArea + part.grossAreaMm2 > usableW * usableH + 1) {
        continue;
      }

      let binBestVariant: ShapeVariant | null = null;
      let binBestPt: Point2D | null = null;
      let binBestScore = Infinity;

      for (let vIdx = 0; vIdx < validVariants.length; vIdx++) {
        const cand = validVariants[vIdx];
        const candidates = generateCandidatesForSheet(
          bin.placed,
          cand,
          margin,
          kerf,
          bedX,
          bedY,
          strategy.sortMode
        );

        let validHits = 0;
        for (let cIdx = 0; cIdx < candidates.length; cIdx++) {
          const pt = candidates[cIdx];
          const score = strategy.scorePlacement(bin, pt, cand.w, cand.h);
          if (score >= binBestScore) continue;

          if (fitsInBin(cand, pt.x, pt.y, bin.placed, kerf, kerfSq)) {
            binBestScore = score;
            binBestVariant = cand;
            binBestPt = pt;
            validHits += 1;
            if (validHits >= 4) break;
          }
        }
      }

      if (binBestVariant && binBestPt) {
        const expandsX = binBestPt.x + binBestVariant.w > bin.maxX + 0.5;
        const expandsY = binBestPt.y + binBestVariant.h > bin.maxY + 0.5;
        const interiorBonus = !expandsX && !expandsY ? -280 : 0;

        let totalScore: number;
        if (strategy.binSelectionMode === 'best-fit-slack') {
          // Best-Fit Decreasing: strongly prefer the fullest open bin that leaves minimal remaining slack area
          const usableArea = usableW * usableH;
          const remainingSlack = Math.max(0, usableArea - (bin.usedArea + part.grossAreaMm2));
          totalScore = (remainingSlack / Math.max(1, bedX)) * 1.4 + binBestScore * 0.35 + interiorBonus;
        } else {
          totalScore = binBestScore + bIdx * 160 + interiorBonus;
        }

        if (totalScore < globalBestScore) {
          globalBestScore = totalScore;
          chosenBinIndex = bIdx;
          chosenVariant = binBestVariant;
          chosenPt = binBestPt;
        }
        // Stop scanning later sheets if First-Fit mode is active or part dropped inside existing envelope under non-BFD
        if (
          !strategy.bestBinSearch ||
          (strategy.binSelectionMode !== 'best-fit-slack' && !expandsX && !expandsY)
        ) {
          break;
        }
      }
    }

    if (chosenVariant && chosenPt && chosenBinIndex >= 0) {
      const target = bins[chosenBinIndex];
      const placed = buildPlacedInstance(
        chosenVariant,
        `${part.partId}-inst-${idx}`,
        chosenPt.x,
        chosenPt.y
      );
      target.placed.push(placed);
      target.maxX = Math.max(target.maxX, placed.aabb.maxX);
      target.maxY = Math.max(target.maxY, placed.aabb.maxY);
      target.usedArea += part.grossAreaMm2;
    } else {
      // Open new sheet: orient so longest dimension aligns cleanly with sheet length or minimizes sheet strip consumption
      let chosenVariantNew = validVariants[0];
      let bestSpan = Infinity;
      for (let vIdx = 0; vIdx < validVariants.length; vIdx++) {
        const v = validVariants[vIdx];
        const span =
          strategy.sortMode === 'left-bottom'
            ? v.w * 1.15 + v.h * 0.25
            : v.h * 1.15 + v.w * 0.25;
        if (span < bestSpan) {
          bestSpan = span;
          chosenVariantNew = v;
        }
      }
      const first = buildPlacedInstance(
        chosenVariantNew,
        `${part.partId}-inst-${idx}`,
        margin,
        margin
      );
      bins.push({
        placed: [first],
        maxX: first.aabb.maxX,
        maxY: first.aabb.maxY,
        usedArea: part.grossAreaMm2,
      });
    }
  }

  return { bins, oversized };
}

/**
 * Post-pack consolidation: tries to empty the sparsest sheet by re-nesting all of its parts into earlier sheets
 */
function consolidateSparseBins(
  bins: BinState[],
  bedX: number,
  bedY: number,
  margin: number,
  kerf: number,
  kerfSq: number,
  allowedRotations: RotationDeg[],
  variantCache: Map<string, ShapeVariant>
): BinState[] {
  if (bins.length <= 1) return bins;
  const usableW = bedX - margin * 2;
  const usableH = bedY - margin * 2;

  let current = bins.map((b) => ({
    placed: [...b.placed],
    maxX: b.maxX,
    maxY: b.maxY,
    usedArea: b.usedArea,
  }));

  let improved = true;
  while (improved && current.length > 1) {
    improved = false;
    // Find bin with smallest usedArea
    let minIdx = 0;
    for (let i = 1; i < current.length; i++) {
      if (current[i].usedArea < current[minIdx].usedArea) minIdx = i;
    }

    const victim = current[minIdx];
    const others = current
      .filter((_, idx) => idx !== minIdx)
      .map((b) => ({
        placed: [...b.placed],
        maxX: b.maxX,
        maxY: b.maxY,
        usedArea: b.usedArea,
      }));

    // Sort victim parts largest-first before attempting re-insertion
    const victimParts = [...victim.placed].sort(
      (a, b) => b.variant.part.grossAreaMm2 - a.variant.part.grossAreaMm2
    );

    let allMoved = true;
    for (let pIdx = 0; pIdx < victimParts.length; pIdx++) {
      const vp = victimParts[pIdx];
      const part = vp.variant.part;
      let moved = false;

      for (let bIdx = 0; bIdx < others.length && !moved; bIdx++) {
        const bin = others[bIdx];
        if (bin.usedArea + part.grossAreaMm2 > usableW * usableH + 1) continue;

        for (let r = 0; r < allowedRotations.length && !moved; r++) {
          const cand = getVariant(variantCache, part, allowedRotations[r]);
          if (cand.w > usableW + 0.01 || cand.h > usableH + 0.01) continue;

          const candidates = generateCandidatesForSheet(
            bin.placed,
            cand,
            margin,
            kerf,
            bedX,
            bedY,
            'left-bottom'
          );

          for (let cIdx = 0; cIdx < candidates.length; cIdx++) {
            const pt = candidates[cIdx];
            if (fitsInBin(cand, pt.x, pt.y, bin.placed, kerf, kerfSq)) {
              const placed = buildPlacedInstance(cand, vp.instance.instanceId, pt.x, pt.y);
              bin.placed.push(placed);
              bin.maxX = Math.max(bin.maxX, placed.aabb.maxX);
              bin.maxY = Math.max(bin.maxY, placed.aabb.maxY);
              bin.usedArea += part.grossAreaMm2;
              moved = true;
              break;
            }
          }
        }
      }

      if (!moved) {
        allMoved = false;
        break;
      }
    }

    if (allMoved) {
      current = others;
      improved = true;
    }
  }

  return current;
}

function runNaiveShelfBaselineCount(
  parts: FlatPatternPart[],
  bedX: number,
  bedY: number,
  margin: number,
  kerf: number
): number {
  const usableW = bedX - margin * 2;
  const usableH = bedY - margin * 2;
  if (parts.length === 0) return 0;

  // Standard sequential shelf baseline (schedule order, 0/180 only, no BFD or interlocking)
  const shelves: { rows: { x: number; y: number; rowH: number }[] }[] = [];
  let oversized = 0;

  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    let pw = p.bboxWidth;
    let ph = p.bboxHeight;
    const fitsNatural = pw <= usableW + 0.01 && ph <= usableH + 0.01;
    const fitsRotated90 = ph <= usableW + 0.01 && pw <= usableH + 0.01;
    if (!fitsNatural && !fitsRotated90) {
      oversized++;
      continue;
    }
    if (!fitsNatural && fitsRotated90) {
      const tmp = pw;
      pw = ph;
      ph = tmp;
    }

    let placed = false;
    for (let s = 0; s < shelves.length && !placed; s++) {
      const sh = shelves[s];
      for (let r = 0; r < sh.rows.length; r++) {
        const row = sh.rows[r];
        if (row.x + pw <= bedX - margin + 0.01 && row.y + ph <= bedY - margin + 0.01 && ph <= row.rowH + 0.01) {
          row.x += pw + kerf;
          placed = true;
          break;
        }
      }
      if (!placed) {
        const lastRow = sh.rows[sh.rows.length - 1];
        const nextY = lastRow ? lastRow.y + lastRow.rowH + kerf : margin;
        if (nextY + ph <= bedY - margin + 0.01) {
          sh.rows.push({ x: margin + pw + kerf, y: nextY, rowH: ph });
          placed = true;
        }
      }
    }

    if (!placed) {
      shelves.push({
        rows: [{ x: margin + pw + kerf, y: margin, rowH: ph }],
      });
    }
  }

  return shelves.length + (shelves.length === 0 && oversized > 0 ? 1 : 0);
}

function packPartsPolygonSkyline(
  parts: FlatPatternPart[],
  bedX: number,
  bedY: number,
  margin: number,
  kerf: number,
  allowedRotations: RotationDeg[]
): { bins: PlacedPolygon[][]; oversized: FlatPatternPart[]; strategyName: string } {
  if (parts.length === 0) {
    return { bins: [], oversized: [], strategyName: 'Best-Fit Decreasing' };
  }

  const kerfSq = Math.max(0, kerf * kerf - 0.01);
  const variantCache = new Map<string, ShapeVariant>();

  const strategies: NestStrategy[] = [
    {
      name: 'Best-Fit Decreasing (Slack-Min)',
      sortMode: 'left-bottom',
      bestBinSearch: true,
      binSelectionMode: 'best-fit-slack',
      sortParts: (a, b) => {
        const areaDiff = b.grossAreaMm2 - a.grossAreaMm2;
        if (Math.abs(areaDiff) > 50) return areaDiff;
        return Math.max(b.bboxWidth, b.bboxHeight) - Math.max(a.bboxWidth, a.bboxHeight);
      },
      scorePlacement: (bin, pt, cw, ch) => {
        const newMaxX = Math.max(bin.maxX, pt.x + cw);
        const expandX = Math.max(0, pt.x + cw - bin.maxX);
        const expandY = Math.max(0, pt.y + ch - bin.maxY);
        return newMaxX * 1.2 + pt.x + pt.y * 0.35 + expandX * 1.8 + expandY * 0.8;
      },
    },
    {
      name: 'Best-Fit Decreasing (Compact-Y)',
      sortMode: 'bottom-left',
      bestBinSearch: true,
      binSelectionMode: 'best-fit-slack',
      sortParts: (a, b) => {
        const areaDiff = b.grossAreaMm2 - a.grossAreaMm2;
        if (Math.abs(areaDiff) > 50) return areaDiff;
        return Math.max(b.bboxWidth, b.bboxHeight) - Math.max(a.bboxWidth, a.bboxHeight);
      },
      scorePlacement: (bin, pt, cw, ch) => {
        const newMaxY = Math.max(bin.maxY, pt.y + ch);
        const expandY = Math.max(0, pt.y + ch - bin.maxY);
        const expandX = Math.max(0, pt.x + cw - bin.maxX);
        return newMaxY * 1.2 + pt.y + pt.x * 0.35 + expandY * 1.8 + expandX * 0.8;
      },
    },
    {
      name: 'AreaDesc-CompactX',
      sortMode: 'left-bottom',
      bestBinSearch: true,
      sortParts: (a, b) => {
        const areaDiff = b.grossAreaMm2 - a.grossAreaMm2;
        if (Math.abs(areaDiff) > 50) return areaDiff;
        return Math.max(b.bboxWidth, b.bboxHeight) - Math.max(a.bboxWidth, a.bboxHeight);
      },
      scorePlacement: (bin, pt, cw, ch) => {
        const newMaxX = Math.max(bin.maxX, pt.x + cw);
        const expandX = Math.max(0, pt.x + cw - bin.maxX);
        const expandY = Math.max(0, pt.y + ch - bin.maxY);
        return newMaxX * 1.25 + pt.x + pt.y * 0.35 + expandX * 1.8 + expandY * 0.8;
      },
    },
    {
      name: 'LongestEdge-StripX',
      sortMode: 'left-bottom',
      bestBinSearch: true,
      sortParts: (a, b) => {
        const maxA = Math.max(a.bboxWidth, a.bboxHeight);
        const maxB = Math.max(b.bboxWidth, b.bboxHeight);
        if (Math.abs(maxB - maxA) > 5) return maxB - maxA;
        return b.grossAreaMm2 - a.grossAreaMm2;
      },
      scorePlacement: (bin, pt, cw, ch) => {
        const newMaxX = Math.max(bin.maxX, pt.x + cw);
        const expandPenalty = Math.max(0, pt.x + cw - bin.maxX) * 2.0;
        return newMaxX * 1.1 + pt.x * 1.2 + pt.y * 0.3 + ch * 0.05 + expandPenalty;
      },
    },
    {
      name: 'LongestEdge-StripY',
      sortMode: 'bottom-left',
      bestBinSearch: true,
      sortParts: (a, b) => {
        const maxA = Math.max(a.bboxWidth, a.bboxHeight);
        const maxB = Math.max(b.bboxWidth, b.bboxHeight);
        if (Math.abs(maxB - maxA) > 5) return maxB - maxA;
        return b.grossAreaMm2 - a.grossAreaMm2;
      },
      scorePlacement: (bin, pt, cw, ch) => {
        const newMaxY = Math.max(bin.maxY, pt.y + ch);
        const expandY = Math.max(0, pt.y + ch - bin.maxY) * 2.0;
        return newMaxY * 1.1 + pt.y * 1.2 + pt.x * 0.3 + cw * 0.05 + expandY;
      },
    },
    {
      name: 'BBoxWaste-MinEnv',
      sortMode: 'left-bottom',
      bestBinSearch: true,
      sortParts: (a, b) => {
        const boxA = a.bboxWidth * a.bboxHeight;
        const boxB = b.bboxWidth * b.bboxHeight;
        if (Math.abs(boxB - boxA) > 50) return boxB - boxA;
        return b.grossAreaMm2 - a.grossAreaMm2;
      },
      scorePlacement: (bin, pt, cw, ch) => {
        const wasteBox =
          Math.max(bin.maxX, pt.x + cw) * Math.max(bin.maxY, pt.y + ch);
        return wasteBox / Math.max(1, bedY) + pt.x * 0.9 + pt.y * 0.45;
      },
    },
    {
      name: 'ConcaveFirst-Interlock',
      sortMode: 'left-bottom',
      bestBinSearch: true,
      sortParts: (a, b) => {
        const fillA = a.grossAreaMm2 / Math.max(1, a.bboxWidth * a.bboxHeight);
        const fillB = b.grossAreaMm2 / Math.max(1, b.bboxWidth * b.bboxHeight);
        const concA = fillA < 0.88 ? 1 : 0;
        const concB = fillB < 0.88 ? 1 : 0;
        if (concA !== concB) return concB - concA;
        return b.grossAreaMm2 - a.grossAreaMm2;
      },
      scorePlacement: (bin, pt, cw, ch) => {
        const envX = Math.max(bin.maxX, pt.x + cw);
        const envY = Math.max(bin.maxY, pt.y + ch);
        return envX * 0.85 + envY * 0.85 + pt.x * 0.7 + pt.y * 0.5;
      },
    },
    {
      name: 'ShortSideCluster-X',
      sortMode: 'left-bottom',
      bestBinSearch: true,
      sortParts: (a, b) => {
        const minA = Math.min(a.bboxWidth, a.bboxHeight);
        const minB = Math.min(b.bboxWidth, b.bboxHeight);
        if (Math.abs(minB - minA) > 5) return minB - minA;
        return b.grossAreaMm2 - a.grossAreaMm2;
      },
      scorePlacement: (bin, pt, cw, ch) => {
        const newMaxX = Math.max(bin.maxX, pt.x + cw);
        return newMaxX * 1.15 + pt.x + pt.y * 0.3 + (cw + ch) * 0.05;
      },
    },
    {
      name: 'PerimeterDesc-FirstFit',
      sortMode: 'bottom-left',
      bestBinSearch: false,
      sortParts: (a, b) => {
        const pA = a.bboxWidth + a.bboxHeight;
        const pB = b.bboxWidth + b.bboxHeight;
        if (Math.abs(pB - pA) > 5) return pB - pA;
        return b.grossAreaMm2 - a.grossAreaMm2;
      },
      scorePlacement: (bin, pt, cw, ch) => {
        const newMaxX = Math.max(bin.maxX, pt.x + cw);
        const newMaxY = Math.max(bin.maxY, pt.y + ch);
        return newMaxX * 0.7 + newMaxY * 0.7 + pt.y * 0.8 + pt.x * 0.6;
      },
    },
  ];

  // For larger cutting lists (>48 parts), evaluate top 5 most diverse strategies for snappy live editing
  const activeStrategies =
    parts.length > 48
      ? [strategies[0], strategies[1], strategies[2], strategies[4], strategies[5]]
      : strategies;

  let bestRawBins: BinState[] = [];
  let bestOversized: FlatPatternPart[] = [];
  let bestScoreTuple: [number, number] = [Infinity, Infinity];
  let bestStrategyName = activeStrategies[0].name;

  for (let s = 0; s < activeStrategies.length; s++) {
    const res = runSingleStrategy(
      parts,
      bedX,
      bedY,
      margin,
      kerf,
      kerfSq,
      allowedRotations,
      activeStrategies[s],
      variantCache
    );

    const sheetCount = res.bins.length;
    let minArea = Infinity;
    let sparsestEnv = Infinity;
    for (let i = 0; i < res.bins.length; i++) {
      const b = res.bins[i];
      if (b.usedArea < minArea) {
        minArea = b.usedArea;
        sparsestEnv = (b.maxX - margin) * (b.maxY - margin);
      }
    }

    const tuple: [number, number] = [sheetCount, sparsestEnv];
    if (
      tuple[0] < bestScoreTuple[0] ||
      (tuple[0] === bestScoreTuple[0] && tuple[1] < bestScoreTuple[1])
    ) {
      bestScoreTuple = tuple;
      bestRawBins = res.bins;
      bestOversized = res.oversized;
      bestStrategyName = activeStrategies[s].name;
    }
  }

  // Run sparse-bin consolidation once on the winning solution to eliminate any marginal trailing sheet
  const finalBins = consolidateSparseBins(
    bestRawBins,
    bedX,
    bedY,
    margin,
    kerf,
    kerfSq,
    allowedRotations,
    variantCache
  );

  return {
    bins: finalBins.map((b) => b.placed),
    oversized: bestOversized,
    strategyName: bestStrategyName,
  };
}

export interface NestingResult {
  sheets: NestedSheet[];
  totalSheets: number;
  totalPartsPlaced: number;
  oversizedPartsCount: number;
  overallUtilizationPct: number;
  scrapPct: number;
  totalUsedAreaSqM: number;
  totalSheetAreaSqM: number;
  totalPartsWeightKg: number;
  totalGrossSheetWeightKg: number;
  winningAlgorithm: string;
  baselineSheets: number;
  baselineUtilizationPct: number;
  baselineScrapPct: number;
  scrapReductionPctPts: number;
  sheetsSaved: number;
  scrapAreaSavedSqM: number;
  materialWeightSavedKg: number;
}

/**
 * Runs 2D polygon-aware Skyline + Rotation nesting across all Cutting List items
 */
export function runSheetNesting(
  items: DuctItem[],
  settings: FabricationSettings
): NestingResult {
  const allowedRotations: RotationDeg[] =
    settings.rotationMode === '0_90_180_270' ? [0, 90, 180, 270] : [0, 180];

  // Expand all cutting list items into physical flat-pattern part instances
  const buckets: { key: GaugeType | 'MIXED'; parts: FlatPatternPart[] }[] = [];

  if (settings.groupByGauge) {
    const byGauge = new Map<GaugeType, FlatPatternPart[]>();
    for (const item of items) {
      const qty = Math.max(1, item.quantity);
      const unfolded = unfoldDuctItem(item, settings);
      const list = byGauge.get(item.gauge) ?? [];
      for (const part of unfolded) {
        const copies = part.quantityPerFitting * qty;
        for (let c = 0; c < copies; c++) list.push(part);
      }
      byGauge.set(item.gauge, list);
    }

    const configuredOrder = (settings.gaugeProfiles ?? DEFAULT_GAUGE_PROFILES).map(
      (g) => g.id
    );
    const seen = new Set<string>(configuredOrder);
    for (const key of byGauge.keys()) {
      if (!seen.has(key)) configuredOrder.push(key);
    }

    for (const g of configuredOrder) {
      const list = byGauge.get(g);
      if (list && list.length > 0) {
        buckets.push({ key: g, parts: list });
      }
    }
  } else {
    const allParts: FlatPatternPart[] = [];
    for (const item of items) {
      const qty = Math.max(1, item.quantity);
      const unfolded = unfoldDuctItem(item, settings);
      for (const part of unfolded) {
        const copies = part.quantityPerFitting * qty;
        for (let c = 0; c < copies; c++) allParts.push(part);
      }
    }
    if (allParts.length > 0) {
      buckets.push({ key: 'MIXED', parts: allParts });
    }
  }

  // Landscape CNC sheet bed: X = longer edge, Y = shorter edge
  const bedX = Math.max(settings.sheetLengthMm, settings.sheetWidthMm);
  const bedY = Math.min(settings.sheetLengthMm, settings.sheetWidthMm);
  const margin = Math.max(0, settings.sheetMarginMm);
  const kerf = Math.max(0, settings.partKerfMm);
  const grossSheetAreaMm2 = bedX * bedY;

  const sheets: NestedSheet[] = [];
  let globalSheetCounter = 0;
  let totalPartsPlaced = 0;
  let oversizedPartsCount = 0;
  let totalUsedAreaMm2 = 0;
  let totalPartsWeightKg = 0;
  let totalGrossSheetWeightKg = 0;
  let baselineSheets = 0;
  let baselineGrossWeightKg = 0;
  const strategyCounts = new Map<string, number>();

  for (const bucket of buckets) {
    const bucketBaselineSheets = runNaiveShelfBaselineCount(
      bucket.parts,
      bedX,
      bedY,
      margin,
      kerf
    );
    const bucketGauge: GaugeType =
      bucket.key === 'MIXED' ? settings.defaultGauge : bucket.key;
    const bucketSheetKg =
      (grossSheetAreaMm2 / 1_000_000) * getGaugeSpec(bucketGauge, settings).kgPerSqM;

    const { bins, oversized, strategyName } = packPartsPolygonSkyline(
      bucket.parts,
      bedX,
      bedY,
      margin,
      kerf,
      allowedRotations
    );

    const effectiveBaselineSheets = Math.max(bins.length, bucketBaselineSheets);
    baselineSheets += effectiveBaselineSheets;
    baselineGrossWeightKg += effectiveBaselineSheets * bucketSheetKg;
    strategyCounts.set(strategyName, (strategyCounts.get(strategyName) ?? 0) + bins.length);

    oversizedPartsCount += oversized.length;

    bins.forEach((placedList, bIdx) => {
      globalSheetCounter += 1;
      const instances = placedList.map((p) => p.instance);
      const usedAreaMm2 = instances.reduce((acc, inst) => acc + inst.part.grossAreaMm2, 0);
      const utilPct = Math.min(100, (usedAreaMm2 / grossSheetAreaMm2) * 100);
      const scrapPct = Math.max(0, 100 - utilPct);
      const partsWeight = instances.reduce((acc, inst) => acc + inst.part.weightKg, 0);

      // Determine actual gauge label on this sheet
      const uniqueGauges = Array.from(new Set(instances.map((i) => i.part.gauge)));
      const sheetGauge: GaugeType | 'MIXED' =
        uniqueGauges.length === 1 ? uniqueGauges[0] : 'MIXED';
      const fallbackGauge: GaugeType =
        sheetGauge === 'MIXED' ? settings.defaultGauge : sheetGauge;
      const sheetGrossWeightKg =
        (grossSheetAreaMm2 / 1_000_000) * getGaugeSpec(fallbackGauge, settings).kgPerSqM;

      totalPartsPlaced += instances.length;
      totalUsedAreaMm2 += usedAreaMm2;
      totalPartsWeightKg += partsWeight;
      totalGrossSheetWeightKg += sheetGrossWeightKg;

      sheets.push({
        sheetIndex: globalSheetCounter,
        sheetId: `SH-${String(globalSheetCounter).padStart(2, '0')}-${sheetGauge}`,
        gauge: sheetGauge,
        sheetWidthMm: bedY,
        sheetLengthMm: bedX,
        parts: instances,
        usedAreaMm2,
        grossSheetAreaMm2,
        utilizationPct: Number(utilPct.toFixed(1)),
        scrapPct: Number(scrapPct.toFixed(1)),
        totalWeightKg: Number(partsWeight.toFixed(2)),
        oversizedParts: bIdx === 0 ? oversized : [],
      });
    });

    if (bins.length === 0 && oversized.length > 0) {
      globalSheetCounter += 1;
      sheets.push({
        sheetIndex: globalSheetCounter,
        sheetId: `SH-${String(globalSheetCounter).padStart(2, '0')}-${bucket.key}`,
        gauge: bucket.key,
        sheetWidthMm: bedY,
        sheetLengthMm: bedX,
        parts: [],
        usedAreaMm2: 0,
        grossSheetAreaMm2,
        utilizationPct: 0,
        scrapPct: 100,
        totalWeightKg: 0,
        oversizedParts: oversized,
      });
    }
  }

  const totalSheetAreaMm2 = sheets.length * grossSheetAreaMm2;
  const overallUtil = totalSheetAreaMm2 > 0 ? (totalUsedAreaMm2 / totalSheetAreaMm2) * 100 : 0;
  const scrapPct = sheets.length > 0 ? Math.max(0, 100 - overallUtil) : 0;

  const baselineSheetAreaMm2 = baselineSheets * grossSheetAreaMm2;
  const baselineUtil =
    baselineSheetAreaMm2 > 0 ? (totalUsedAreaMm2 / baselineSheetAreaMm2) * 100 : 0;
  const baselineScrap = baselineSheets > 0 ? Math.max(0, 100 - baselineUtil) : 0;

  const sheetsSaved = Math.max(0, baselineSheets - sheets.length);
  const scrapReductionPctPts = Math.max(0, Number((baselineScrap - scrapPct).toFixed(1)));
  const scrapAreaSavedSqM = Number(
    ((sheetsSaved * grossSheetAreaMm2) / 1_000_000).toFixed(2)
  );
  const materialWeightSavedKg = Math.max(
    0,
    Number((baselineGrossWeightKg - totalGrossSheetWeightKg).toFixed(1))
  );

  let winningAlgorithm = 'Best-Fit Decreasing (Slack-Min)';
  let topCount = -1;
  for (const [name, cnt] of strategyCounts.entries()) {
    if (cnt > topCount) {
      topCount = cnt;
      winningAlgorithm = name;
    }
  }

  return {
    sheets,
    totalSheets: sheets.length,
    totalPartsPlaced,
    oversizedPartsCount,
    overallUtilizationPct: Number(overallUtil.toFixed(1)),
    scrapPct: Number(scrapPct.toFixed(1)),
    totalUsedAreaSqM: Number((totalUsedAreaMm2 / 1_000_000).toFixed(2)),
    totalSheetAreaSqM: Number((totalSheetAreaMm2 / 1_000_000).toFixed(2)),
    totalPartsWeightKg: Number(totalPartsWeightKg.toFixed(2)),
    totalGrossSheetWeightKg: Number(totalGrossSheetWeightKg.toFixed(2)),
    winningAlgorithm,
    baselineSheets,
    baselineUtilizationPct: Number(baselineUtil.toFixed(1)),
    baselineScrapPct: Number(baselineScrap.toFixed(1)),
    scrapReductionPctPts,
    sheetsSaved,
    scrapAreaSavedSqM,
    materialWeightSavedKg,
  };
}

/**
 * Deterministic fingerprint of unfolded part instances for syncing manual overrides
 */
export function computePartsSignature(
  items: DuctItem[],
  settings: FabricationSettings
): string {
  const tokens: string[] = [
    `g=${settings.groupByGauge ? 1 : 0}`,
    `s=${settings.seamType}`,
  ];
  for (const it of items) {
    const parts = unfoldDuctItem(it, settings);
    const qty = Math.max(1, it.quantity);
    for (const p of parts) {
      tokens.push(
        `${p.partId}:${p.partName}:${Math.round(p.bboxWidth)}x${Math.round(p.bboxHeight)}:h${p.innerHoles?.length ?? 0}:${p.gauge}:${p.quantityPerFitting * qty}`
      );
    }
  }
  return tokens.join('|');
}

/**
 * Computes transformed contour, internal cutouts/holes, bend lines, and bounding box for a placed part at (x, y, rotationDeg)
 */
export function transformPlacedInstance(
  part: FlatPatternPart,
  instanceId: string,
  x: number,
  y: number,
  rotationDeg: number
): NestedPartInstance {
  const { deg, w, h, localPoly, localHoles, localBends, localCuts } = rotateContourAndBends(part, rotationDeg);
  const rx = Number(x.toFixed(1));
  const ry = Number(y.toFixed(1));

  const transformedContour = localPoly.map((p) => translatePoint(p, rx, ry));
  const transformedHoles = localHoles.map((hole) =>
    hole.map((p) => translatePoint(p, rx, ry))
  );
  const transformedBendLines = localBends.map((bl) => ({
    ...bl,
    p1: translatePoint(bl.p1, rx, ry),
    p2: translatePoint(bl.p2, rx, ry),
  }));
  const transformedCutSegments = localCuts.map((cs) => ({
    ...cs,
    p1: translatePoint(cs.p1, rx, ry),
    p2: translatePoint(cs.p2, rx, ry),
  }));

  return {
    instanceId,
    part,
    x: rx,
    y: ry,
    rotationDeg: deg,
    placedWidth: Number(w.toFixed(2)),
    placedHeight: Number(h.toFixed(2)),
    transformedContour,
    transformedHoles: transformedHoles.length > 0 ? transformedHoles : undefined,
    transformedBendLines,
    transformedCutSegments: transformedCutSegments.length > 0 ? transformedCutSegments : undefined,
  };
}

/**
 * Validates sheet boundary margins and minimum kerf clearance for all parts on a sheet
 */
export function validateSheetPartPlacements(
  sheet: NestedSheet,
  marginMm: number,
  kerfMm: number
): Record<string, { outOfBounds: boolean; overlappingIds: string[] }> {
  const margin = Math.max(0, marginMm);
  const kerf = Math.max(0, kerfMm);
  const kerfSq = Math.max(0, kerf * kerf - 0.05);

  const built: PlacedPolygon[] = sheet.parts.map((inst) => {
    const variant = buildShapeVariant(inst.part, inst.rotationDeg);
    return {
      aabb: {
        minX: inst.x,
        minY: inst.y,
        maxX: inst.x + inst.placedWidth,
        maxY: inst.y + inst.placedHeight,
      },
      poly: inst.transformedContour,
      edgeAabbs: variant.edgeAabbs,
      variant,
      dx: inst.x,
      dy: inst.y,
      instance: inst,
    };
  });

  const conflicts: Record<string, { outOfBounds: boolean; overlappingIds: string[] }> = {};
  for (let i = 0; i < built.length; i++) {
    const cur = built[i];
    const outOfBounds =
      cur.aabb.minX < margin - 0.5 ||
      cur.aabb.minY < margin - 0.5 ||
      cur.aabb.maxX > sheet.sheetLengthMm - margin + 0.5 ||
      cur.aabb.maxY > sheet.sheetWidthMm - margin + 0.5;

    const overlappingIds: string[] = [];
    for (let j = 0; j < built.length; j++) {
      if (i === j) continue;
      const other = built[j];
      const clear = variantHasClearanceAgainstPlaced(
        cur.variant,
        cur.dx,
        cur.dy,
        cur.aabb,
        other,
        kerf,
        kerfSq
      );
      if (!clear) {
        overlappingIds.push(other.instance.instanceId);
      }
    }

    conflicts[cur.instance.instanceId] = { outOfBounds, overlappingIds };
  }

  return conflicts;
}

/**
 * Checks whether a part placed at (x, y, rotDeg) stays inside sheet margins
 * and maintains at least kerfMm clearance without overlapping any other part on the sheet.
 */
export function isInstancePlacementValid(
  sheet: NestedSheet,
  part: FlatPatternPart,
  instanceId: string,
  x: number,
  y: number,
  rotDeg: number,
  marginMm: number,
  kerfMm: number
): { valid: boolean; reason?: 'bounds' | 'overlap'; width: number; height: number } {
  const margin = Math.max(0, marginMm);
  const kerf = Math.max(0, kerfMm);
  const kerfSq = Math.max(0, kerf * kerf - 0.05);
  const variant = buildShapeVariant(part, rotDeg);

  if (
    x < margin - 0.05 ||
    y < margin - 0.05 ||
    x + variant.w > sheet.sheetLengthMm - margin + 0.05 ||
    y + variant.h > sheet.sheetWidthMm - margin + 0.05
  ) {
    return { valid: false, reason: 'bounds', width: variant.w, height: variant.h };
  }

  const candAabb: AABB = {
    minX: x,
    minY: y,
    maxX: x + variant.w,
    maxY: y + variant.h,
  };

  for (let i = 0; i < sheet.parts.length; i++) {
    const otherInst = sheet.parts[i];
    if (otherInst.instanceId === instanceId) continue;
    const otherVariant = buildShapeVariant(otherInst.part, otherInst.rotationDeg);
    const placedOther: PlacedPolygon = {
      aabb: {
        minX: otherInst.x,
        minY: otherInst.y,
        maxX: otherInst.x + otherInst.placedWidth,
        maxY: otherInst.y + otherInst.placedHeight,
      },
      poly: otherInst.transformedContour,
      edgeAabbs: otherVariant.edgeAabbs,
      variant: otherVariant,
      dx: otherInst.x,
      dy: otherInst.y,
      instance: otherInst,
    };

    const clear = variantHasClearanceAgainstPlaced(
      variant,
      x,
      y,
      candAabb,
      placedOther,
      kerf,
      kerfSq
    );
    if (!clear) {
      return { valid: false, reason: 'overlap', width: variant.w, height: variant.h };
    }
  }

  return { valid: true, width: variant.w, height: variant.h };
}

/**
 * Finds the first (or closest) non-overlapping, margin-compliant placement on a target sheet.
 */
export function findFirstValidSpotOnSheet(
  targetSheet: NestedSheet,
  part: FlatPatternPart,
  instanceId: string,
  preferredRotDeg: number,
  marginMm: number,
  kerfMm: number,
  options?: {
    preferredAnchor?: { x: number; y: number };
    allowFallbackRotations?: boolean;
    maxOffsetFromAnchor?: number;
  }
): { x: number; y: number; rotationDeg: number } | null {
  const margin = Math.max(0, marginMm);
  const kerf = Math.max(0, kerfMm);
  const kerfSq = Math.max(0, kerf * kerf - 0.05);
  const bedX = targetSheet.sheetLengthMm;
  const bedY = targetSheet.sheetWidthMm;

  const builtPlaced: PlacedPolygon[] = [];
  for (let i = 0; i < targetSheet.parts.length; i++) {
    const inst = targetSheet.parts[i];
    if (inst.instanceId === instanceId) continue;
    const v = buildShapeVariant(inst.part, inst.rotationDeg);
    builtPlaced.push({
      aabb: {
        minX: inst.x,
        minY: inst.y,
        maxX: inst.x + inst.placedWidth,
        maxY: inst.y + inst.placedHeight,
      },
      poly: inst.transformedContour,
      edgeAabbs: v.edgeAabbs,
      variant: v,
      dx: inst.x,
      dy: inst.y,
      instance: inst,
    });
  }

  const rotCandidates: number[] = [Number((((preferredRotDeg % 360) + 360) % 360).toFixed(1))];
  if (options?.allowFallbackRotations !== false) {
    for (const r of [0, 90, 180, 270]) {
      if (!rotCandidates.some((c) => Math.abs(c - r) < 0.1)) {
        rotCandidates.push(r);
      }
    }
  }

  for (const rot of rotCandidates) {
    const variant = buildShapeVariant(part, rot);
    const maxAllowedX = bedX - margin - variant.w;
    const maxAllowedY = bedY - margin - variant.h;
    if (maxAllowedX < margin - 0.05 || maxAllowedY < margin - 0.05) {
      continue;
    }

    const candidates: Point2D[] = [];
    if (options?.preferredAnchor) {
      const clampedX = Number(
        Math.max(margin, Math.min(maxAllowedX, options.preferredAnchor.x)).toFixed(1)
      );
      const clampedY = Number(
        Math.max(margin, Math.min(maxAllowedY, options.preferredAnchor.y)).toFixed(1)
      );
      candidates.push({ x: clampedX, y: clampedY });
    }

    const skylinePts = generateCandidatesForSheet(
      builtPlaced,
      variant,
      margin,
      kerf,
      bedX,
      bedY,
      'left-bottom'
    );
    for (const p of skylinePts) {
      candidates.push(p);
    }

    // Coarse grid fallback so irregular pockets are still discovered
    const stepX = Math.max(25, Math.floor((maxAllowedX - margin) / 14) || 25);
    const stepY = Math.max(25, Math.floor((maxAllowedY - margin) / 10) || 25);
    for (let gy = margin; gy <= maxAllowedY + 0.01; gy += stepY) {
      for (let gx = margin; gx <= maxAllowedX + 0.01; gx += stepX) {
        candidates.push({
          x: Number(Math.min(maxAllowedX, gx).toFixed(1)),
          y: Number(Math.min(maxAllowedY, gy).toFixed(1)),
        });
      }
    }

    let validCandidates = candidates.filter((pt) =>
      fitsInBin(variant, pt.x, pt.y, builtPlaced, kerf, kerfSq)
    );

    if (options?.preferredAnchor && options.maxOffsetFromAnchor !== undefined) {
      const anchor = options.preferredAnchor;
      const maxDist = options.maxOffsetFromAnchor;
      validCandidates = validCandidates
        .filter((pt) => Math.hypot(pt.x - anchor.x, pt.y - anchor.y) <= maxDist)
        .sort(
          (a, b) =>
            Math.hypot(a.x - anchor.x, a.y - anchor.y) -
            Math.hypot(b.x - anchor.x, b.y - anchor.y)
        );
    }

    if (validCandidates.length > 0) {
      return {
        x: validCandidates[0].x,
        y: validCandidates[0].y,
        rotationDeg: rot,
      };
    }
  }

  return null;
}

/**
 * Recomputes per-sheet and global utilization, scrap %, weight, and savings metrics
 * from an arbitrary (e.g., manually edited) NestedSheet[] layout
 */
export function recomputeNestingFromSheets(
  rawSheets: NestedSheet[],
  settings: FabricationSettings,
  baselineRef?: Pick<NestingResult, 'baselineSheets' | 'baselineUtilizationPct' | 'baselineScrapPct'>
): NestingResult {
  const bedX = Math.max(settings.sheetLengthMm, settings.sheetWidthMm);
  const bedY = Math.min(settings.sheetLengthMm, settings.sheetWidthMm);
  const grossSheetAreaMm2 = bedX * bedY;

  const nonEmptySheets = rawSheets.filter(
    (sh) => sh.parts.length > 0 || sh.oversizedParts.length > 0
  );

  let totalPartsPlaced = 0;
  let oversizedPartsCount = 0;
  let totalUsedAreaMm2 = 0;
  let totalPartsWeightKg = 0;
  let totalGrossSheetWeightKg = 0;

  const sheets: NestedSheet[] = nonEmptySheets.map((sh, idx) => {
    const sheetIndex = idx + 1;
    const instances = sh.parts;
    const usedAreaMm2 = instances.reduce((acc, inst) => acc + inst.part.grossAreaMm2, 0);
    const utilPct = Math.min(100, (usedAreaMm2 / grossSheetAreaMm2) * 100);
    const scrapPct = Math.max(0, 100 - utilPct);
    const partsWeight = instances.reduce((acc, inst) => acc + inst.part.weightKg, 0);

    const uniqueGauges = Array.from(new Set(instances.map((i) => i.part.gauge)));
    const sheetGauge: GaugeType | 'MIXED' =
      uniqueGauges.length === 1
        ? uniqueGauges[0]
        : uniqueGauges.length === 0
          ? sh.gauge
          : 'MIXED';
    const fallbackGauge: GaugeType =
      sheetGauge === 'MIXED' ? settings.defaultGauge : sheetGauge;
    const sheetGrossWeightKg =
      (grossSheetAreaMm2 / 1_000_000) * getGaugeSpec(fallbackGauge, settings).kgPerSqM;

    totalPartsPlaced += instances.length;
    oversizedPartsCount += sh.oversizedParts.length;
    totalUsedAreaMm2 += usedAreaMm2;
    totalPartsWeightKg += partsWeight;
    totalGrossSheetWeightKg += sheetGrossWeightKg;

    return {
      ...sh,
      sheetIndex,
      sheetId: `SH-${String(sheetIndex).padStart(2, '0')}-${sheetGauge}`,
      gauge: sheetGauge,
      sheetWidthMm: bedY,
      sheetLengthMm: bedX,
      usedAreaMm2,
      grossSheetAreaMm2,
      utilizationPct: Number(utilPct.toFixed(1)),
      scrapPct: Number(scrapPct.toFixed(1)),
      totalWeightKg: Number(partsWeight.toFixed(2)),
    };
  });

  const totalSheetAreaMm2 = sheets.length * grossSheetAreaMm2;
  const overallUtil = totalSheetAreaMm2 > 0 ? (totalUsedAreaMm2 / totalSheetAreaMm2) * 100 : 0;
  const scrapPct = sheets.length > 0 ? Math.max(0, 100 - overallUtil) : 0;

  const baselineSheets = Math.max(sheets.length, baselineRef?.baselineSheets ?? sheets.length);
  const baselineSheetAreaMm2 = baselineSheets * grossSheetAreaMm2;
  const baselineUtil =
    baselineSheetAreaMm2 > 0 ? (totalUsedAreaMm2 / baselineSheetAreaMm2) * 100 : 0;
  const baselineScrap = baselineSheets > 0 ? Math.max(0, 100 - baselineUtil) : 0;
  const baselineGrossWeightKg =
    (baselineSheetAreaMm2 / 1_000_000) * getGaugeSpec(settings.defaultGauge, settings).kgPerSqM;

  const sheetsSaved = Math.max(0, baselineSheets - sheets.length);
  const scrapReductionPctPts = Math.max(0, Number((baselineScrap - scrapPct).toFixed(1)));
  const scrapAreaSavedSqM = Number(
    ((sheetsSaved * grossSheetAreaMm2) / 1_000_000).toFixed(2)
  );
  const materialWeightSavedKg = Math.max(
    0,
    Number((baselineGrossWeightKg - totalGrossSheetWeightKg).toFixed(1))
  );

  return {
    sheets,
    totalSheets: sheets.length,
    totalPartsPlaced,
    oversizedPartsCount,
    overallUtilizationPct: Number(overallUtil.toFixed(1)),
    scrapPct: Number(scrapPct.toFixed(1)),
    totalUsedAreaSqM: Number((totalUsedAreaMm2 / 1_000_000).toFixed(2)),
    totalSheetAreaSqM: Number((totalSheetAreaMm2 / 1_000_000).toFixed(2)),
    totalPartsWeightKg: Number(totalPartsWeightKg.toFixed(2)),
    totalGrossSheetWeightKg: Number(totalGrossSheetWeightKg.toFixed(2)),
    winningAlgorithm: 'Manual Interactive Layout',
    baselineSheets,
    baselineUtilizationPct: Number(baselineUtil.toFixed(1)),
    baselineScrapPct: Number(baselineScrap.toFixed(1)),
    scrapReductionPctPts,
    sheetsSaved,
    scrapAreaSavedSqM,
    materialWeightSavedKg,
  };
}

export function extractManualNestLayout(
  sheets: NestedSheet[],
  partsSignature: string,
  removedInstanceIds: string[] = []
) {
  const placements = sheets.flatMap((sh) =>
    sh.parts.map((inst) => ({
      instanceId: inst.instanceId,
      sheetIndex: sh.sheetIndex,
      sheetGauge: sh.gauge,
      x: inst.x,
      y: inst.y,
      rotationDeg: inst.rotationDeg,
    }))
  );
  const uniqueRemoved = Array.from(new Set(removedInstanceIds));
  return {
    partsSignature,
    placements,
    removedInstanceIds: uniqueRemoved.length > 0 ? uniqueRemoved : undefined,
  };
}

export function applyManualNestLayout(
  autoResult: NestingResult,
  manualLayout: {
    partsSignature: string;
    placements: {
      instanceId: string;
      sheetIndex: number;
      sheetGauge: GaugeType | 'MIXED';
      x: number;
      y: number;
      rotationDeg: number;
    }[];
    removedInstanceIds?: string[];
  } | null | undefined,
  currentSignature: string,
  settings: FabricationSettings
): { result: NestingResult; isManualActive: boolean; removedParts: NestedPartInstance[] } {
  if (!manualLayout || manualLayout.partsSignature !== currentSignature) {
    return { result: autoResult, isManualActive: false, removedParts: [] };
  }

  const byInstanceId = new Map<string, NestedPartInstance>();
  for (const sh of autoResult.sheets) {
    for (const inst of sh.parts) {
      byInstanceId.set(inst.instanceId, inst);
    }
  }

  const removedIds = Array.from(new Set(manualLayout.removedInstanceIds ?? []));
  const removedSet = new Set(removedIds);

  if (byInstanceId.size === 0) {
    return { result: autoResult, isManualActive: false, removedParts: [] };
  }

  // Validate 1-to-1 coverage: placed + removed must equal every unfolded part instance
  const seenIds = new Set<string>();
  for (const pl of manualLayout.placements) {
    if (!byInstanceId.has(pl.instanceId) || removedSet.has(pl.instanceId) || seenIds.has(pl.instanceId)) {
      return { result: autoResult, isManualActive: false, removedParts: [] };
    }
    seenIds.add(pl.instanceId);
  }
  for (const remId of removedSet) {
    if (!byInstanceId.has(remId) || seenIds.has(remId)) {
      return { result: autoResult, isManualActive: false, removedParts: [] };
    }
    seenIds.add(remId);
  }
  if (seenIds.size !== byInstanceId.size) {
    return { result: autoResult, isManualActive: false, removedParts: [] };
  }

  const removedParts: NestedPartInstance[] = [];
  for (const remId of removedIds) {
    const inst = byInstanceId.get(remId);
    if (inst) removedParts.push(inst);
  }

  const sheetBuckets = new Map<number, { gauge: GaugeType | 'MIXED'; parts: NestedPartInstance[] }>();
  for (const pl of manualLayout.placements) {
    const src = byInstanceId.get(pl.instanceId)!;
    const transformed = transformPlacedInstance(
      src.part,
      src.instanceId,
      pl.x,
      pl.y,
      pl.rotationDeg
    );
    const bucket = sheetBuckets.get(pl.sheetIndex) ?? {
      gauge: pl.sheetGauge,
      parts: [],
    };
    bucket.parts.push(transformed);
    sheetBuckets.set(pl.sheetIndex, bucket);
  }

  const bedX = Math.max(settings.sheetLengthMm, settings.sheetWidthMm);
  const bedY = Math.min(settings.sheetLengthMm, settings.sheetWidthMm);
  const grossSheetAreaMm2 = bedX * bedY;
  const oversized = autoResult.sheets.flatMap((s) => s.oversizedParts);

  const sortedIndices = Array.from(sheetBuckets.keys()).sort((a, b) => a - b);
  const rebuiltSheets: NestedSheet[] = sortedIndices.map((idx, i) => {
    const bucket = sheetBuckets.get(idx)!;
    return {
      sheetIndex: i + 1,
      sheetId: `SH-${String(i + 1).padStart(2, '0')}-${bucket.gauge}`,
      gauge: bucket.gauge,
      sheetWidthMm: bedY,
      sheetLengthMm: bedX,
      parts: bucket.parts,
      usedAreaMm2: 0,
      grossSheetAreaMm2,
      utilizationPct: 0,
      scrapPct: 0,
      totalWeightKg: 0,
      oversizedParts: i === 0 ? oversized : [],
    };
  });

  if (rebuiltSheets.length === 0 && oversized.length > 0) {
    rebuiltSheets.push({
      sheetIndex: 1,
      sheetId: `SH-01-${settings.defaultGauge}`,
      gauge: settings.defaultGauge,
      sheetWidthMm: bedY,
      sheetLengthMm: bedX,
      parts: [],
      usedAreaMm2: 0,
      grossSheetAreaMm2,
      utilizationPct: 0,
      scrapPct: 100,
      totalWeightKg: 0,
      oversizedParts: oversized,
    });
  }

  return {
    result: recomputeNestingFromSheets(rebuiltSheets, settings, autoResult),
    isManualActive: true,
    removedParts,
  };
}

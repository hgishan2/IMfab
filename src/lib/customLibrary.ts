import DxfParser, {
  IArcEntity,
  ICircleEntity,
  ILineEntity,
  ILwpolylineEntity,
  IPolylineEntity,
} from 'dxf-parser';
import {
  BendLine,
  CustomDuctSnapshot,
  CustomDuctTemplate,
  FlangeType,
  GaugeType,
  Point2D,
} from '../types/duct';

export interface ParsedCustomDxfPreview {
  template: Omit<CustomDuctTemplate, 'id' | 'createdAt'>;
  stats: {
    entityCount: number;
    contourVertices: number;
    bendLineCount: number;
    layers: string[];
  };
}

interface RawSegment {
  p1: Point2D;
  p2: Point2D;
  layer: string;
}

function dedupeConsecutivePoints(pts: Point2D[], tol = 0.05): Point2D[] {
  const out: Point2D[] = [];
  for (const p of pts) {
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > tol) {
      out.push(p);
    }
  }
  if (out.length > 1) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) <= tol) {
      out.pop();
    }
  }
  return out;
}

function polygonSignedArea(pts: Point2D[]): number {
  if (pts.length < 3) return 0;
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a.x * b.y - b.x * a.y;
  }
  return Math.abs(area) * 0.5;
}

function bboxOfPoints(pts: Point2D[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  w: number;
  h: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 100, maxY: 100, w: 100, h: 100 };
  }
  return {
    minX,
    minY,
    maxX,
    maxY,
    w: Math.max(1, maxX - minX),
    h: Math.max(1, maxY - minY),
  };
}

function sampleArcPoints(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number,
  segments = 18
): Point2D[] {
  let span = endAngle - startAngle;
  while (span <= 0) span += Math.PI * 2;
  const steps = Math.max(6, Math.round((span / (Math.PI * 2)) * segments * 2));
  const pts: Point2D[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = startAngle + (i / steps) * span;
    pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return pts;
}

function isMarkLayer(layer: string): boolean {
  return /(MARK|BEND|FOLD|ETCH|SCORE|CREASE|CENTER|CL|FLANGE|SEAM)/i.test(layer);
}

function isOuterCutLayer(layer: string): boolean {
  return /(CUT|OUTER|PROFILE|EXT|BORDER|PERIM|CONTOUR)/i.test(layer);
}

/**
 * Chains open line/polyline segments into closed (or longest) loops within endpoint tolerance.
 */
function chainSegmentsToLoops(segments: RawSegment[], tol = 1.2): {
  loops: { points: Point2D[]; closed: boolean; area: number }[];
  unconsumed: RawSegment[];
} {
  const remaining = segments.map((s) => ({ ...s }));
  const chains: { points: Point2D[]; closed: boolean; area: number }[] = [];
  const used = new Array<boolean>(remaining.length).fill(false);

  const dist = (a: Point2D, b: Point2D) => Math.hypot(a.x - b.x, a.y - b.y);

  for (let i = 0; i < remaining.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    const pts: Point2D[] = [remaining[i].p1, remaining[i].p2];

    let extended = true;
    while (extended) {
      extended = false;
      const head = pts[0];
      const tail = pts[pts.length - 1];

      for (let j = 0; j < remaining.length; j++) {
        if (used[j]) continue;
        const seg = remaining[j];
        if (dist(tail, seg.p1) <= tol) {
          pts.push(seg.p2);
          used[j] = true;
          extended = true;
          break;
        }
        if (dist(tail, seg.p2) <= tol) {
          pts.push(seg.p1);
          used[j] = true;
          extended = true;
          break;
        }
        if (dist(head, seg.p2) <= tol) {
          pts.unshift(seg.p1);
          used[j] = true;
          extended = true;
          break;
        }
        if (dist(head, seg.p1) <= tol) {
          pts.unshift(seg.p2);
          used[j] = true;
          extended = true;
          break;
        }
      }
    }

    const closed = pts.length >= 3 && dist(pts[0], pts[pts.length - 1]) <= tol * 1.5;
    const cleaned = dedupeConsecutivePoints(pts);
    if (cleaned.length >= 3) {
      chains.push({
        points: cleaned,
        closed,
        area: polygonSignedArea(cleaned),
      });
    }
  }

  return { loops: chains, unconsumed: [] };
}

/**
 * Converts a raw uploaded ASCII DXF file completely client-side into a normalized CustomDuctTemplate
 */
export function parseDxfToCustomTemplate(
  dxfSource: string,
  fileName: string,
  defaults?: {
    depthMm?: number;
    flangeType?: FlangeType;
    gauge?: GaugeType;
  }
): ParsedCustomDxfPreview {
  const parser = new DxfParser();
  const dxf = parser.parseSync(dxfSource);
  if (!dxf || !Array.isArray(dxf.entities) || dxf.entities.length === 0) {
    throw new Error('No DXF geometry entities found. Export as ASCII DXF (R12/2000/2010) with polylines, lines, arcs, or circles.');
  }

  const closedLoops: { points: Point2D[]; layer: string; area: number }[] = [];
  const openSegments: RawSegment[] = [];
  const markSegments: RawSegment[] = [];
  const layersSet = new Set<string>();
  let entityCount = 0;

  for (const ent of dxf.entities) {
    const layer = (ent.layer || '0').trim();
    layersSet.add(layer);

    if (ent.type === 'LWPOLYLINE' || ent.type === 'POLYLINE') {
      const e = ent as ILwpolylineEntity | IPolylineEntity;
      if (!e.vertices || e.vertices.length < 2) continue;
      entityCount += 1;
      const pts = e.vertices
        .filter((v) => Number.isFinite(v.x) && Number.isFinite(v.y))
        .map((v) => ({ x: v.x, y: v.y }));
      if (pts.length < 2) continue;

      const isClosed =
        Boolean((e as ILwpolylineEntity).shape) ||
        (pts.length >= 3 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) <= 1.2);

      if (isMarkLayer(layer)) {
        for (let i = 0; i < pts.length - 1; i++) {
          markSegments.push({ p1: pts[i], p2: pts[i + 1], layer });
        }
        if (isClosed && pts.length > 2) {
          markSegments.push({ p1: pts[pts.length - 1], p2: pts[0], layer });
        }
      } else if (isClosed && pts.length >= 3) {
        const cleaned = dedupeConsecutivePoints(pts);
        if (cleaned.length >= 3) {
          closedLoops.push({
            points: cleaned,
            layer,
            area: polygonSignedArea(cleaned),
          });
        }
      } else {
        for (let i = 0; i < pts.length - 1; i++) {
          openSegments.push({ p1: pts[i], p2: pts[i + 1], layer });
        }
      }
    } else if (ent.type === 'LINE') {
      const e = ent as ILineEntity;
      if (!e.vertices || e.vertices.length < 2) continue;
      const p1 = e.vertices[0];
      const p2 = e.vertices[1];
      if (!Number.isFinite(p1.x) || !Number.isFinite(p1.y) || !Number.isFinite(p2.x) || !Number.isFinite(p2.y)) {
        continue;
      }
      entityCount += 1;
      const seg = { p1: { x: p1.x, y: p1.y }, p2: { x: p2.x, y: p2.y }, layer };
      if (isMarkLayer(layer)) {
        markSegments.push(seg);
      } else {
        openSegments.push(seg);
      }
    } else if (ent.type === 'CIRCLE') {
      const e = ent as ICircleEntity;
      if (!e.center || !(e.radius > 0)) continue;
      entityCount += 1;
      const steps = 32;
      const pts: Point2D[] = [];
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        pts.push({
          x: e.center.x + e.radius * Math.cos(a),
          y: e.center.y + e.radius * Math.sin(a),
        });
      }
      if (!isMarkLayer(layer)) {
        closedLoops.push({
          points: pts,
          layer,
          area: polygonSignedArea(pts),
        });
      } else {
        for (let i = 0; i < pts.length; i++) {
          markSegments.push({ p1: pts[i], p2: pts[(i + 1) % pts.length], layer });
        }
      }
    } else if (ent.type === 'ARC') {
      const e = ent as IArcEntity;
      if (!e.center || !(e.radius > 0)) continue;
      entityCount += 1;
      const arcPts = sampleArcPoints(e.center.x, e.center.y, e.radius, e.startAngle, e.endAngle, 16);
      const target = isMarkLayer(layer) ? markSegments : openSegments;
      for (let i = 0; i < arcPts.length - 1; i++) {
        target.push({ p1: arcPts[i], p2: arcPts[i + 1], layer });
      }
    }
  }

  // Choose primary outer contour:
  // 1) Largest closed loop on CUT/OUTER layer (if present)
  // 2) Else largest closed loop from polylines/circles
  // 3) Else chain open LINE/ARC segments into closed loops
  let chosenOuter: Point2D[] | null = null;
  let chosenLayer = '0';

  const cutLayerLoops = closedLoops.filter((l) => isOuterCutLayer(l.layer));
  if (cutLayerLoops.length > 0) {
    cutLayerLoops.sort((a, b) => b.area - a.area);
    chosenOuter = cutLayerLoops[0].points;
    chosenLayer = cutLayerLoops[0].layer;
  } else if (closedLoops.length > 0) {
    closedLoops.sort((a, b) => b.area - a.area);
    chosenOuter = closedLoops[0].points;
    chosenLayer = closedLoops[0].layer;
  }

  // Chain open segments (either for primary contour or interior bend detection)
  const cutOpenSegments = openSegments.filter((s) => isOuterCutLayer(s.layer));
  const primaryPool = cutOpenSegments.length >= 3 ? cutOpenSegments : openSegments;
  const chained = chainSegmentsToLoops(primaryPool, 1.5);

  if (!chosenOuter) {
    const closedChained = chained.loops.filter((l) => l.closed).sort((a, b) => b.area - a.area);
    if (closedChained.length > 0) {
      chosenOuter = closedChained[0].points;
    } else if (chained.loops.length > 0) {
      chained.loops.sort((a, b) => b.area - a.area);
      chosenOuter = chained.loops[0].points;
    } else if (openSegments.length > 0 || markSegments.length > 0) {
      const allPts = [...openSegments, ...markSegments].flatMap((s) => [s.p1, s.p2]);
      const bb = bboxOfPoints(allPts);
      chosenOuter = [
        { x: bb.minX, y: bb.minY },
        { x: bb.maxX, y: bb.minY },
        { x: bb.maxX, y: bb.maxY },
        { x: bb.minX, y: bb.maxY },
      ];
    }
  }

  if (!chosenOuter || chosenOuter.length < 3) {
    throw new Error('Could not extract a closed cut contour from this DXF file.');
  }

  // Gather interior bend/mark lines from explicit MARK/BEND layers AND interior unclosed lines
  const rawBends: RawSegment[] = [...markSegments];
  const outerBox = bboxOfPoints(chosenOuter);

  const pointStrictlyInsideBox = (p: Point2D) =>
    p.x >= outerBox.minX - 0.5 &&
    p.x <= outerBox.maxX + 0.5 &&
    p.y >= outerBox.minY - 0.5 &&
    p.y <= outerBox.maxY + 0.5;

  const isEdgeOfChosenOuter = (seg: RawSegment) => {
    for (let i = 0; i < chosenOuter!.length; i++) {
      const a = chosenOuter![i];
      const b = chosenOuter![(i + 1) % chosenOuter!.length];
      const matchForward =
        Math.hypot(seg.p1.x - a.x, seg.p1.y - a.y) < 0.8 &&
        Math.hypot(seg.p2.x - b.x, seg.p2.y - b.y) < 0.8;
      const matchReverse =
        Math.hypot(seg.p1.x - b.x, seg.p1.y - b.y) < 0.8 &&
        Math.hypot(seg.p2.x - a.x, seg.p2.y - a.y) < 0.8;
      if (matchForward || matchReverse) return true;
    }
    return false;
  };

  if (openSegments.length > 0 && openSegments.length <= 240) {
    for (const seg of openSegments) {
      if (
        seg.layer !== chosenLayer &&
        !isOuterCutLayer(seg.layer) &&
        pointStrictlyInsideBox(seg.p1) &&
        pointStrictlyInsideBox(seg.p2) &&
        !isEdgeOfChosenOuter(seg)
      ) {
        rawBends.push(seg);
      }
    }
  }

  // Flip Y into top-down SVG/CAM space (maxY - y) and normalize minX = 0, minY = 0
  const mapPoint = (p: Point2D): Point2D => ({
    x: Number((p.x - outerBox.minX).toFixed(2)),
    y: Number((outerBox.maxY - p.y).toFixed(2)),
  });

  const outerContour = dedupeConsecutivePoints(chosenOuter.map(mapPoint), 0.05);
  const bboxWidth = Number(outerBox.w.toFixed(2));
  const bboxHeight = Number(outerBox.h.toFixed(2));

  const bendLines: BendLine[] = rawBends.map((seg, idx) => {
    const up = seg.layer.toUpperCase();
    const kind: BendLine['kind'] = up.includes('FLANGE')
      ? 'flange'
      : up.includes('SEAM')
        ? 'seam'
        : up.includes('CENTER') || up.includes('CL')
          ? 'center'
          : 'bend';
    return {
      id: `dxf-mark-${idx}`,
      p1: mapPoint(seg.p1),
      p2: mapPoint(seg.p2),
      kind,
    };
  });

  const cleanBaseName = fileName
    .replace(/\.dxf$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();

  return {
    template: {
      name: cleanBaseName || 'Custom DXF Part',
      sourceFileName: fileName,
      outerContour,
      bendLines,
      bboxWidth,
      bboxHeight,
      defaultDepthMm: defaults?.depthMm ?? 300,
      defaultFlangeType: defaults?.flangeType ?? 'Raw Edge',
      defaultGauge: defaults?.gauge ?? '22G',
    },
    stats: {
      entityCount,
      contourVertices: outerContour.length,
      bendLineCount: bendLines.length,
      layers: Array.from(layersSet),
    },
  };
}

/**
 * Scales a saved CustomDuctSnapshot proportionally if the user modifies W or H in the Cutting List
 */
export function scaleCustomPartGeometry(
  data: CustomDuctSnapshot,
  targetW: number,
  targetH: number
): {
  outerContour: Point2D[];
  bendLines: BendLine[];
  bboxWidth: number;
  bboxHeight: number;
} {
  const srcW = Math.max(1, data.bboxWidth);
  const srcH = Math.max(1, data.bboxHeight);
  const sx = targetW > 1 ? targetW / srcW : 1;
  const sy = targetH > 1 ? targetH / srcH : 1;

  const scalePt = (p: Point2D): Point2D => ({
    x: Number((p.x * sx).toFixed(2)),
    y: Number((p.y * sy).toFixed(2)),
  });

  return {
    outerContour: data.outerContour.map(scalePt),
    bendLines: data.bendLines.map((bl) => ({
      ...bl,
      p1: scalePt(bl.p1),
      p2: scalePt(bl.p2),
    })),
    bboxWidth: Number((srcW * sx).toFixed(2)),
    bboxHeight: Number((srcH * sy).toFixed(2)),
  };
}

import DxfParser, {
  IArcEntity,
  ICircleEntity,
  ILineEntity,
  ILwpolylineEntity,
  IMtextEntity,
  IPolylineEntity,
  ITextEntity,
} from 'dxf-parser';
import { FittingType } from '../types/duct';
import { ExtractedTakeoffRow } from './takeoffSplit';

export interface DxfRenderLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  layer: string;
}

export interface DxfRenderPolyline {
  points: { x: number; y: number }[];
  closed: boolean;
  layer: string;
}

export interface DxfRenderCircle {
  cx: number;
  cy: number;
  r: number;
  layer: string;
}

export interface DxfRenderArc {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  r: number;
  largeArc: boolean;
  sweep: boolean;
  layer: string;
}

export interface DxfRenderText {
  x: number;
  y: number;
  text: string;
  height: number;
  layer: string;
}

export interface DxfSummaryPayload {
  layers: string[];
  textAnnotations: string[];
  entityCounts: Record<string, number>;
  lineSegmentsSample: { layer: string; lengthMm: number; dx: number; dy: number }[];
  boundingBox?: { width: number; height: number };
}

export interface ParsedDxfResult {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  lines: DxfRenderLine[];
  polylines: DxfRenderPolyline[];
  circles: DxfRenderCircle[];
  arcs: DxfRenderArc[];
  texts: DxfRenderText[];
  summary: DxfSummaryPayload;
}

function cleanMtext(raw: string): string {
  return raw
    .replace(/\\P/gi, ' ')
    .replace(/\{\\[^;]+;/g, '')
    .replace(/[{}]/g, '')
    .replace(/\\[A-Za-z][0-9.-]*;?/g, '')
    .trim();
}

export function parseDxfDocument(dxfSource: string): ParsedDxfResult {
  const parser = new DxfParser();
  const dxf = parser.parseSync(dxfSource);
  if (!dxf || !Array.isArray(dxf.entities)) {
    throw new Error('Could not parse DXF entities. Ensure the file is a valid ASCII DXF.');
  }

  const lines: DxfRenderLine[] = [];
  const polylines: DxfRenderPolyline[] = [];
  const circles: DxfRenderCircle[] = [];
  const arcs: DxfRenderArc[] = [];
  const texts: DxfRenderText[] = [];
  const entityCounts: Record<string, number> = {};
  const layersSet = new Set<string>(Object.keys(dxf.tables?.layer?.layers ?? {}));
  const textAnnotations: string[] = [];
  const lineSegmentsSample: { layer: string; lengthMm: number; dx: number; dy: number }[] = [];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const trackPt = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  for (const ent of dxf.entities) {
    const layer = ent.layer || '0';
    layersSet.add(layer);
    entityCounts[ent.type] = (entityCounts[ent.type] ?? 0) + 1;

    if (ent.type === 'LINE') {
      const e = ent as ILineEntity;
      if (e.vertices && e.vertices.length >= 2) {
        const p1 = e.vertices[0];
        const p2 = e.vertices[1];
        trackPt(p1.x, p1.y);
        trackPt(p2.x, p2.y);
        lines.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, layer });
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const len = Math.hypot(dx, dy);
        if (len > 1 && lineSegmentsSample.length < 150) {
          lineSegmentsSample.push({ layer, lengthMm: len, dx, dy });
        }
      }
    } else if (ent.type === 'LWPOLYLINE' || ent.type === 'POLYLINE') {
      const e = ent as ILwpolylineEntity | IPolylineEntity;
      if (e.vertices && e.vertices.length >= 2) {
        const pts = e.vertices.map((v) => {
          trackPt(v.x, v.y);
          return { x: v.x, y: v.y };
        });
        const closed = Boolean((e as ILwpolylineEntity).shape);
        polylines.push({ points: pts, closed, layer });
        for (let i = 0; i < pts.length - 1; i++) {
          const dx = pts[i + 1].x - pts[i].x;
          const dy = pts[i + 1].y - pts[i].y;
          const len = Math.hypot(dx, dy);
          if (len > 1 && lineSegmentsSample.length < 150) {
            lineSegmentsSample.push({ layer, lengthMm: len, dx, dy });
          }
        }
      }
    } else if (ent.type === 'CIRCLE') {
      const e = ent as ICircleEntity;
      if (e.center && e.radius > 0) {
        trackPt(e.center.x - e.radius, e.center.y - e.radius);
        trackPt(e.center.x + e.radius, e.center.y + e.radius);
        circles.push({ cx: e.center.x, cy: e.center.y, r: e.radius, layer });
      }
    } else if (ent.type === 'ARC') {
      const e = ent as IArcEntity;
      if (e.center && e.radius > 0) {
        const start = e.startAngle;
        const end = e.endAngle;
        const x1 = e.center.x + e.radius * Math.cos(start);
        const y1 = e.center.y + e.radius * Math.sin(start);
        const x2 = e.center.x + e.radius * Math.cos(end);
        const y2 = e.center.y + e.radius * Math.sin(end);
        trackPt(x1, y1);
        trackPt(x2, y2);
        trackPt(e.center.x, e.center.y);
        let diff = end - start;
        while (diff < 0) diff += Math.PI * 2;
        arcs.push({
          x1,
          y1,
          x2,
          y2,
          r: e.radius,
          largeArc: diff > Math.PI,
          sweep: false,
          layer,
        });
      }
    } else if (ent.type === 'TEXT') {
      const e = ent as ITextEntity;
      const content = (e.text ?? '').trim();
      if (content && e.startPoint) {
        trackPt(e.startPoint.x, e.startPoint.y);
        texts.push({
          x: e.startPoint.x,
          y: e.startPoint.y,
          text: content,
          height: e.textHeight || 120,
          layer,
        });
        textAnnotations.push(`[${layer}] ${content}`);
      }
    } else if (ent.type === 'MTEXT') {
      const e = ent as IMtextEntity;
      const content = cleanMtext(e.text ?? '');
      if (content && e.position) {
        trackPt(e.position.x, e.position.y);
        texts.push({
          x: e.position.x,
          y: e.position.y,
          text: content,
          height: e.height || 120,
          layer,
        });
        textAnnotations.push(`[${layer}] ${content}`);
      }
    }
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 1000;
    maxY = 1000;
  }

  const width = Math.max(100, maxX - minX);
  const height = Math.max(100, maxY - minY);

  return {
    minX,
    minY,
    maxX,
    maxY,
    width,
    height,
    lines,
    polylines,
    circles,
    arcs,
    texts,
    summary: {
      layers: Array.from(layersSet),
      textAnnotations,
      entityCounts,
      lineSegmentsSample,
      boundingBox: { width, height },
    },
  };
}

/**
 * Built-in valid ASCII DXF HVAC Mechanical Plan for instant testing
 */
export const SAMPLE_HVAC_DXF = [
  '0', 'SECTION', '2', 'HEADER', '0', 'ENDSEC',
  '0', 'SECTION', '2', 'ENTITIES',
  // Main SA-01 Trunk (600x400, L=3600)
  '0', 'LINE', '8', 'M-DUCT-SA', '10', '0', '20', '2000', '11', '3600', '21', '2000',
  '0', 'LINE', '8', 'M-DUCT-SA', '10', '0', '20', '2600', '11', '3600', '21', '2600',
  '0', 'LINE', '8', 'M-DUCT-SA', '10', '0', '20', '2000', '11', '0', '21', '2600',
  '0', 'TEXT', '8', 'M-ANNO', '10', '1200', '20', '2250', '40', '150', '1', 'SA-01 600x400 L=3600mm',
  // 90° Radius Elbow R300
  '0', 'ARC', '8', 'M-DUCT-SA', '10', '3600', '20', '1700', '40', '300', '50', '0', '51', '90',
  '0', 'ARC', '8', 'M-DUCT-SA', '10', '3600', '20', '1700', '40', '900', '50', '0', '51', '90',
  '0', 'TEXT', '8', 'M-ANNO', '10', '3850', '20', '2300', '40', '140', '1', 'SA-01 600x400 90 DEG ELBOW R300',
  // Concentric Reducer 600x400 -> 400x300 L=500
  '0', 'LINE', '8', 'M-DUCT-SA', '10', '3900', '20', '1700', '11', '4000', '21', '1200',
  '0', 'LINE', '8', 'M-DUCT-SA', '10', '4500', '20', '1700', '11', '4400', '21', '1200',
  '0', 'TEXT', '8', 'M-ANNO', '10', '4600', '20', '1450', '40', '140', '1', 'SA-02 REDUCER 600x400 TO 400x300 L=500',
  // Branch SA-02 (400x300, L=2400)
  '0', 'LINE', '8', 'M-DUCT-SA', '10', '4000', '20', '1200', '11', '4000', '21', '-1200',
  '0', 'LINE', '8', 'M-DUCT-SA', '10', '4400', '20', '1200', '11', '4400', '21', '-1200',
  '0', 'TEXT', '8', 'M-ANNO', '10', '4520', '20', '100', '40', '140', '1', 'SA-02 400x300 L=2400mm + END CAP',
  // Return Trunk RA-01 (500x350, L=3000)
  '0', 'LINE', '8', 'M-DUCT-RA', '10', '200', '20', '400', '11', '3200', '21', '400',
  '0', 'LINE', '8', 'M-DUCT-RA', '10', '200', '20', '900', '11', '3200', '21', '900',
  '0', 'TEXT', '8', 'M-ANNO', '10', '1000', '20', '600', '40', '150', '1', 'RA-01 500x350 L=3000mm',
  '0', 'ENDSEC', '0', 'EOF',
].join('\n');

/**
 * 100% Client-Side Offline DXF Callout Extractor (runs with zero network requests)
 */
export function extractDxfTakeoffLocally(
  parsed: ParsedDxfResult,
  defaultLengthMm = 1200
): ExtractedTakeoffRow[] {
  const rows: ExtractedTakeoffRow[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < parsed.texts.length; i++) {
    const raw = parsed.texts[i].text.trim();
    if (!raw) continue;

    const dimMatches = Array.from(raw.matchAll(/(\d{2,4})\s*[xX×]\s*(\d{2,4})/g));
    const diaMatches = Array.from(raw.matchAll(/(?:Ø|DIA|ø)\s*(\d{2,4})/g));
    if (dimMatches.length === 0 && diaMatches.length === 0) continue;

    const upper = raw.toUpperCase();
    const hasRect = dimMatches.length > 0;
    const hasDia = diaMatches.length > 0;

    let w1 = hasRect ? Math.max(50, Number(dimMatches[0][1]) || 400) : Math.max(80, Number(diaMatches[0][1]) || 315);
    let d1 = hasRect ? Math.max(50, Number(dimMatches[0][2]) || 250) : w1;
    let w2 =
      dimMatches.length > 1
        ? Math.max(50, Number(dimMatches[1][1]) || w1)
        : hasRect && hasDia
          ? Math.max(80, Number(diaMatches[0][1]) || w1)
          : diaMatches.length > 1
            ? Math.max(80, Number(diaMatches[1][1]) || w1)
            : w1;
    let d2 =
      dimMatches.length > 1
        ? Math.max(50, Number(dimMatches[1][2]) || d1)
        : hasRect && hasDia
          ? w2
          : diaMatches.length > 1
            ? w2
            : d1;

    const tagMatch = upper.match(/\b((?:SA|RA|EA|OA|FA|MA|TE)[-\s]?\d{1,3})\b/);
    const layerPrefix = parsed.texts[i].layer.toUpperCase().includes('RA')
      ? 'RA-01'
      : parsed.texts[i].layer.toUpperCase().includes('EA')
        ? 'EA-01'
        : 'SA-01';
    const tagSystem = tagMatch ? tagMatch[1].replace(/\s+/, '-') : layerPrefix;

    let fittingType: FittingType = hasRect ? 'Straight Duct' : 'Round Straight';
    if (hasRect && hasDia && (upper.includes('SQ') || upper.includes('ROUND') || upper.includes('TRANS') || upper.includes('->') || upper.includes('TO'))) {
      fittingType = 'Square-to-Round';
    } else if (!hasRect && hasDia) {
      if (upper.includes('ELBOW') || upper.includes('BEND')) {
        fittingType = 'Round Elbow';
      } else if (upper.includes('RED') || upper.includes('TRANS') || upper.includes('CONE') || diaMatches.length > 1) {
        fittingType = 'Round Reducer';
      } else if (upper.includes('TEE') || upper.includes('LATERAL') || upper.includes('WYE')) {
        fittingType = 'Round Tee / Lateral';
      } else if (upper.includes('SADDLE') || upper.includes('TAP')) {
        fittingType = 'Round Saddle Tap';
      } else if (upper.includes('END CAP') || upper.includes('ENDCAP') || upper.includes('CAP')) {
        fittingType = 'Round End Cap';
      } else {
        fittingType = 'Round Straight';
      }
    } else if (upper.includes('SQUARE') && upper.includes('ELBOW')) {
      fittingType = 'Square Elbow';
    } else if (upper.includes('ELBOW') || upper.includes('BEND')) {
      fittingType = 'Radius Elbow';
    } else if (upper.includes('ECC') && (upper.includes('RED') || upper.includes('TRANS'))) {
      fittingType = 'Eccentric Reducer';
    } else if (upper.includes('REDUCER') || upper.includes('TRANS') || dimMatches.length > 1) {
      fittingType = 'Concentric Reducer';
    } else if (upper.includes('OFFSET')) {
      fittingType = 'Offset';
    } else if (upper.includes('SHOE') || upper.includes('BRANCH') || upper.includes('TAP')) {
      fittingType = 'Branch / Shoe';
    } else if (upper.includes('END CAP') || upper.includes('ENDCAP')) {
      fittingType = 'End Cap';
    }

    const lenMatch = raw.match(/\bL\s*[=:]?\s*(\d{2,5})\b/i);
    const radMatch = raw.match(/\bR\s*[=:]?\s*(\d{2,4})\b/i);
    const angMatch = raw.match(/(\d{2,3})\s*(?:DEG|°)/i);
    const qtyMatch = raw.match(/\b(?:QTY|NO|NOS)\s*[=:]?\s*(\d{1,3})\b/i);

    let lengthOrRadius = defaultLengthMm;
    if (fittingType === 'Radius Elbow') {
      lengthOrRadius = radMatch ? Math.max(80, Number(radMatch[1])) : 250;
    } else if (fittingType === 'Round Elbow') {
      lengthOrRadius = radMatch ? Math.max(120, Number(radMatch[1])) : Math.round(w1 * 1.25);
    } else if (
      fittingType === 'Concentric Reducer' ||
      fittingType === 'Eccentric Reducer' ||
      fittingType === 'Square-to-Round' ||
      fittingType === 'Round Reducer' ||
      fittingType === 'Offset'
    ) {
      lengthOrRadius = lenMatch ? Math.max(150, Number(lenMatch[1])) : 500;
    } else if (fittingType === 'End Cap' || fittingType === 'Round End Cap') {
      lengthOrRadius = 35;
    } else if (fittingType === 'Square Elbow') {
      lengthOrRadius = 100;
    } else if (fittingType === 'Branch / Shoe' || fittingType === 'Round Saddle Tap') {
      lengthOrRadius = lenMatch ? Math.max(120, Number(lenMatch[1])) : 220;
    } else {
      lengthOrRadius = lenMatch ? Math.max(100, Number(lenMatch[1])) : defaultLengthMm;
    }

    const parsedAngle = angMatch ? Number(angMatch[1]) : undefined;
    const angle =
      fittingType === 'Radius Elbow' ||
      fittingType === 'Square Elbow' ||
      fittingType === 'Round Elbow'
        ? parsedAngle || 90
        : fittingType === 'Branch / Shoe' || fittingType === 'Round Tee / Lateral'
          ? parsedAngle || 45
          : 0;
    const offsetMm =
      fittingType === 'Offset'
        ? Math.min(
            5000,
            Math.round(lengthOrRadius * Math.tan(((parsedAngle || 30) * Math.PI) / 180))
          )
        : undefined;

    if (fittingType === 'Round Straight' || fittingType === 'Round Elbow' || fittingType === 'Round End Cap') {
      d1 = w1;
      w2 = w1;
      d2 = w1;
    }

    const dedupeKey = `${tagSystem}|${fittingType}|${w1}x${d1}|${w2}x${d2}|${lengthOrRadius}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    rows.push({
      tempId: `dxf-local-${Date.now()}-${rows.length}`,
      selected: true,
      tagSystem,
      fittingType,
      width1: w1,
      depth1: d1,
      width2: w2,
      depth2: d2,
      lengthOrRadius,
      angle,
      offsetMm,
      quantity: qtyMatch ? Math.max(1, Number(qtyMatch[1])) : 1,
      confidence: lenMatch || radMatch || fittingType !== 'Straight Duct' ? 'High' : 'Medium',
      notes: `Offline DXF annotation: "${raw}"`,
    });

    // If annotation explicitly mentions "+ END CAP" alongside a straight run, extract the End Cap too
    if (
      (fittingType === 'Straight Duct' || fittingType === 'Round Straight') &&
      (upper.includes('+ END CAP') || upper.includes('+END CAP'))
    ) {
      rows.push({
        tempId: `dxf-local-cap-${Date.now()}-${rows.length}`,
        selected: true,
        tagSystem,
        fittingType: fittingType === 'Round Straight' ? 'Round End Cap' : 'End Cap',
        width1: w1,
        depth1: d1,
        width2: w1,
        depth2: d1,
        lengthOrRadius: 35,
        angle: 0,
        quantity: 1,
        confidence: 'High',
        notes: `Offline DXF end-cap callout from "${raw}"`,
      });
    }
  }

  return rows;
}


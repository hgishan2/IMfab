import JSZip from 'jszip';
import {
  BendLine,
  DuctItem,
  FabricationSettings,
  FlatPatternPart,
  ItemLibraryEntry,
  NestedSheet,
  Point2D,
} from '../types/duct';
import {
  getFlangeAllowanceMm,
  getGaugeSpec,
  getLockProfile,
  resolveOffsetDimensionMm,
} from './constants';
import {
  SEED_ITEM_LIBRARY,
  formatCustomSpecsSummary,
  getReadinessLabel,
} from './itemLibrary';
import { summarizeDuctItem } from './unfolding';

function dxfLine(x1: number, y1: number, x2: number, y2: number, layer: string): string {
  return [
    '0',
    'LINE',
    '8',
    layer,
    '10',
    x1.toFixed(3),
    '20',
    y1.toFixed(3),
    '30',
    '0.0',
    '11',
    x2.toFixed(3),
    '21',
    y2.toFixed(3),
    '31',
    '0.0',
  ].join('\n');
}

function dxfText(x: number, y: number, height: number, text: string, layer: string): string {
  return [
    '0',
    'TEXT',
    '8',
    layer,
    '10',
    x.toFixed(3),
    '20',
    y.toFixed(3),
    '30',
    '0.0',
    '40',
    height.toFixed(1),
    '1',
    text,
  ].join('\n');
}

/**
 * Multi-layer ASCII DXF Header & Layer Table:
 * - CUT       (Color 3 = Green)  : Outer cut profiles
 * - CUT_INNER (Color 1 = Red)    : Internal holes, bores & cutouts
 * - MARK      (Color 2 = Yellow) : Internal bend / flange / seam mark lines
 * - TEXT      (Color 4 = Cyan)   : Part IDs & shop text
 * - SHEET     (Color 7 = White)  : Stock sheet boundary
 */
function dxfHeaderAndTables(): string {
  return [
    '0',
    'SECTION',
    '2',
    'HEADER',
    '9',
    '$INSUNITS',
    '70',
    '4', // Millimeters
    '0',
    'ENDSEC',
    '0',
    'SECTION',
    '2',
    'TABLES',
    '0',
    'TABLE',
    '2',
    'LAYER',
    '70',
    '5',
    // CUT -> Green (ACI 3)
    '0',
    'LAYER',
    '2',
    'CUT',
    '70',
    '0',
    '62',
    '3',
    '6',
    'CONTINUOUS',
    // CUT_INNER -> Red (ACI 1)
    '0',
    'LAYER',
    '2',
    'CUT_INNER',
    '70',
    '0',
    '62',
    '1',
    '6',
    'CONTINUOUS',
    // MARK -> Yellow (ACI 2)
    '0',
    'LAYER',
    '2',
    'MARK',
    '70',
    '0',
    '62',
    '2',
    '6',
    'DASHED',
    // TEXT -> Cyan (ACI 4)
    '0',
    'LAYER',
    '2',
    'TEXT',
    '70',
    '0',
    '62',
    '4',
    '6',
    'CONTINUOUS',
    // SHEET -> White (ACI 7)
    '0',
    'LAYER',
    '2',
    'SHEET',
    '70',
    '0',
    '62',
    '7',
    '6',
    'CONTINUOUS',
    '0',
    'ENDTAB',
    '0',
    'ENDSEC',
    '0',
    'SECTION',
    '2',
    'ENTITIES',
  ].join('\n');
}

function contourToDxfEntities(
  contour: Point2D[],
  bendLines: BendLine[],
  partLabel?: string,
  innerHoles?: Point2D[][]
): string[] {
  const entities: string[] = [];

  // Internal holes / cutouts -> Layer "CUT_INNER" (Red, cut before outer perimeter)
  if (innerHoles && innerHoles.length > 0) {
    for (const hole of innerHoles) {
      if (hole.length < 3) continue;
      for (let i = 0; i < hole.length; i++) {
        const a = hole[i];
        const b = hole[(i + 1) % hole.length];
        entities.push(dxfLine(a.x, a.y, b.x, b.y, 'CUT_INNER'));
      }
    }
  }

  // Outer cut profiles -> Layer "CUT" (Green)
  for (let i = 0; i < contour.length; i++) {
    const a = contour[i];
    const b = contour[(i + 1) % contour.length];
    entities.push(dxfLine(a.x, a.y, b.x, b.y, 'CUT'));
  }

  // Internal bend / mark lines -> Layer "MARK" (Yellow)
  for (const bl of bendLines) {
    entities.push(dxfLine(bl.p1.x, bl.p1.y, bl.p2.x, bl.p2.y, 'MARK'));
  }

  // Part IDs -> Layer "TEXT" (Cyan)
  if (partLabel && contour.length > 0) {
    const cx = contour.reduce((s, p) => s + p.x, 0) / contour.length;
    const cy = contour.reduce((s, p) => s + p.y, 0) / contour.length;
    entities.push(dxfText(Math.max(5, cx - 35), cy, 16, partLabel, 'TEXT'));
  }

  return entities;
}

/**
 * Generates an AutoCAD / FastCAM / CypCut / Lantek / ProNest compatible ASCII DXF string for a single flat pattern part
 */
export function generatePartDXF(part: FlatPatternPart): string {
  const entities = contourToDxfEntities(
    part.outerContour,
    part.bendLines,
    `#${part.sourceItemNo} ${part.tagSystem} ${part.partName}`,
    part.innerHoles
  );
  return [dxfHeaderAndTables(), ...entities, '0', 'ENDSEC', '0', 'EOF'].join('\n');
}

/**
 * Generates an AutoCAD / FastCAM / CypCut / Lantek / ProNest compatible multi-layer ASCII DXF string for a nested sheet
 */
export function generateSheetDXF(sheet: NestedSheet): string {
  const entities: string[] = [];

  // Sheet boundary rectangle -> Layer "SHEET"
  const sw = sheet.sheetLengthMm;
  const sh = sheet.sheetWidthMm;
  entities.push(dxfLine(0, 0, sw, 0, 'SHEET'));
  entities.push(dxfLine(sw, 0, sw, sh, 'SHEET'));
  entities.push(dxfLine(sw, sh, 0, sh, 'SHEET'));
  entities.push(dxfLine(0, sh, 0, 0, 'SHEET'));

  for (const inst of sheet.parts) {
    const tagCode = inst.part.tagSystem.split(' ')[0] || 'DUCT';
    const label = `#${inst.part.sourceItemNo} ${tagCode} ${inst.part.partName} (${inst.part.gauge})`;
    entities.push(
      ...contourToDxfEntities(
        inst.transformedContour,
        inst.transformedBendLines,
        label,
        inst.transformedHoles
      )
    );
  }

  return [dxfHeaderAndTables(), ...entities, '0', 'ENDSEC', '0', 'EOF'].join('\n');
}

export interface ToolpathSegment {
  type: 'rapid' | 'cut';
  p1: Point2D;
  p2: Point2D;
}

export interface GCodeStats {
  pierceCount: number;
  cutDistanceMm: number;
  rapidDistanceMm: number;
  estimatedMinutes: number;
  lineCount: number;
}

export interface GCodeOptions {
  feedRate?: number;
  pierceDelaySec?: number;
  rapidSpeedMmMin?: number;
  pierceHeightMm?: number;
  cutHeightMm?: number;
  safeZMm?: number;
  includeMarkEtch?: boolean;
  settings?: FabricationSettings;
}

/**
 * Generates metric CNC Plasma / Fiber Laser G-Code (.nc / .tap) for a nested sheet
 */
export function generateSheetGCode(
  sheet: NestedSheet,
  options?: GCodeOptions
): { gcode: string; stats: GCodeStats; toolpathSegments: ToolpathSegment[] } {
  const feedRate = options?.feedRate ?? 3600;
  const pierceDelay = options?.pierceDelaySec ?? 0.4;
  const rapidSpeed = options?.rapidSpeedMmMin ?? 15000;
  const pierceHeight = options?.pierceHeightMm ?? 3.5;
  const cutHeight = options?.cutHeightMm ?? 1.5;
  const safeZ = options?.safeZMm ?? 25.0;

  const materialLabel =
    sheet.gauge === 'MIXED' ? 'Mixed Gauges' : getGaugeSpec(sheet.gauge, options?.settings).label;

  const lines: string[] = [
    `(IMFAB - CNC PLASMA / FIBER LASER POST PROCESSOR)`,
    `(SHEET: ${sheet.sheetId} | MATERIAL: ${materialLabel})`,
    `(SIZE: ${sheet.sheetLengthMm} x ${sheet.sheetWidthMm} mm | PARTS: ${sheet.parts.length})`,
    `(FEED: ${feedRate} mm/min | PIERCE DELAY: ${pierceDelay.toFixed(2)} s)`,
    `G21 (METRIC MILLIMETERS)`,
    `G90 (ABSOLUTE PROGRAMMING)`,
    `G00 Z${safeZ.toFixed(3)} (SAFE CLEARANCE)`,
    `G00 X0.000 Y0.000`,
  ];

  const segments: ToolpathSegment[] = [];
  let cursor: Point2D = { x: 0, y: 0 };
  let cutDistanceMm = 0;
  let rapidDistanceMm = 0;
  let pierceCount = 0;

  const emitClosedLoop = (loopPts: Point2D[], commentLabel?: string) => {
    if (loopPts.length < 3) return;
    const start = loopPts[0];
    rapidDistanceMm += Math.hypot(start.x - cursor.x, start.y - cursor.y);
    segments.push({ type: 'rapid', p1: cursor, p2: start });

    if (commentLabel) {
      lines.push(commentLabel);
    }
    lines.push(`G00 X${start.x.toFixed(3)} Y${start.y.toFixed(3)}`);
    lines.push(`G00 Z${pierceHeight.toFixed(3)} (PIERCE HEIGHT)`);
    lines.push(`M03 (TORCH / LASER ON)`);
    if (pierceDelay > 0) {
      lines.push(`G04 P${pierceDelay.toFixed(2)} (PIERCE DELAY)`);
    }
    lines.push(`G01 Z${cutHeight.toFixed(3)} F800 (CUT HEIGHT)`);

    pierceCount += 1;
    let prev = start;

    for (let i = 1; i <= loopPts.length; i++) {
      const next = loopPts[i % loopPts.length];
      const segLen = Math.hypot(next.x - prev.x, next.y - prev.y);
      cutDistanceMm += segLen;
      segments.push({ type: 'cut', p1: prev, p2: next });
      lines.push(`G01 X${next.x.toFixed(3)} Y${next.y.toFixed(3)} F${feedRate}`);
      prev = next;
    }

    lines.push(`M05 (TORCH / LASER OFF)`);
    lines.push(`G00 Z${safeZ.toFixed(3)}`);
    cursor = start;
  };

  for (const inst of sheet.parts) {
    const pts = inst.transformedContour;
    if (pts.length < 3) continue;

    lines.push(``);
    lines.push(
      `(PART: #${inst.part.sourceItemNo} ${inst.part.tagSystem} - ${inst.part.partName} | ROT ${inst.rotationDeg} DEG)`
    );

    // Cut all internal cutouts / holes first so part remains anchored on skeleton
    const holes = inst.transformedHoles ?? [];
    for (let hi = 0; hi < holes.length; hi++) {
      emitClosedLoop(holes[hi], `(INNER CUTOUT ${hi + 1}/${holes.length})`);
    }

    // Cut outer blank perimeter last
    emitClosedLoop(pts, holes.length > 0 ? `(OUTER PERIMETER)` : undefined);
  }

  rapidDistanceMm += Math.hypot(cursor.x, cursor.y);
  segments.push({ type: 'rapid', p1: cursor, p2: { x: 0, y: 0 } });
  lines.push(``);
  lines.push(`G00 X0.000 Y0.000`);
  lines.push(`M30 (END OF PROGRAM)`);

  const cutMins = cutDistanceMm / feedRate;
  const rapidMins = rapidDistanceMm / rapidSpeed;
  const pierceMins = (pierceCount * pierceDelay) / 60;
  const estimatedMinutes = Number((cutMins + rapidMins + pierceMins).toFixed(2));

  return {
    gcode: lines.join('\n'),
    stats: {
      pierceCount,
      cutDistanceMm: Math.round(cutDistanceMm),
      rapidDistanceMm: Math.round(rapidDistanceMm),
      estimatedMinutes,
      lineCount: lines.length,
    },
    toolpathSegments: segments,
  };
}

/**
 * Generates a ZIP archive containing DXF files for all nested sheets
 */
export async function generateAllSheetsDxfZip(
  sheets: NestedSheet[],
  projectName: string
): Promise<Blob> {
  const zip = new JSZip();
  const folderName = projectName.replace(/[^a-zA-Z0-9_-]/g, '_') || 'IMfab_DXF_Bundle';
  const root = zip.folder(folderName) ?? zip;

  for (const sh of sheets) {
    root.file(`${sh.sheetId}.dxf`, generateSheetDXF(sh));
  }

  root.file(
    'CAM_LAYER_MAP.txt',
    [
      `IMfab - Multi-Layer CNC DXF Export`,
      `Project: ${projectName}`,
      `Total Sheets: ${sheets.length}`,
      ``,
      `Layer Mapping (FastCAM / CypCut / Lantek / ProNest):`,
      `  CUT       (Color 3 - Green)  : Outer cut contours`,
      `  CUT_INNER (Color 1 - Red)    : Internal holes, bores & cutouts (cut prior to perimeter)`,
      `  MARK      (Color 2 - Yellow) : Internal bend, flange, and seam mark lines`,
      `  TEXT      (Color 4 - Cyan)   : Part IDs and shop labels`,
      `  SHEET     (Color 7 - White)  : Stock sheet boundary`,
    ].join('\n')
  );

  return zip.generateAsync({ type: 'blob' });
}

/**
 * Generates a ZIP archive containing G-Code (.nc or .tap) files for all nested sheets
 */
export async function generateAllSheetsGCodeZip(
  sheets: NestedSheet[],
  projectName: string,
  ext: 'nc' | 'tap',
  options?: GCodeOptions
): Promise<Blob> {
  const zip = new JSZip();
  const folderName = projectName.replace(/[^a-zA-Z0-9_-]/g, '_') || 'IMfab_CNC_GCode';
  const root = zip.folder(folderName) ?? zip;

  for (const sh of sheets) {
    const prog = generateSheetGCode(sh, options);
    root.file(`${sh.sheetId}.${ext}`, prog.gcode);
  }

  return zip.generateAsync({ type: 'blob' });
}

/**
 * Generates CSV Bill of Materials & Cutting Schedule
 */
export function generateBomCSV(
  items: DuctItem[],
  settings: FabricationSettings,
  itemLibrary: ItemLibraryEntry[] = SEED_ITEM_LIBRARY
): string {
  const headers = [
    'Item #',
    'Tag / System',
    'Library Code',
    'Fitting Type',
    'Material',
    'W1 (mm)',
    'D1 (mm)',
    'W2 (mm)',
    'D2 (mm)',
    'Length / Radius (mm)',
    'Angle (deg) / Offset (mm)',
    'Flange Type',
    'Flange Allowance (mm)',
    'Seam Type',
    'Seam Allowance (mm)',
    'Gauge',
    'Quantity',
    'Unfolded Parts Count',
    'Gross Blank Area (m2)',
    'Weight (kg)',
    'Bought-Out / Free-Issue Readiness',
    'Custom Specs Summary',
    'Notes',
  ];

  const rows = items.map((item) => {
    const summary = summarizeDuctItem(item, settings);
    const flangeMm = getFlangeAllowanceMm(item.flangeType, settings);
    const seamMm = getLockProfile(settings.seamType, settings).femaleMm;
    const libEntry = item.lib_id
      ? itemLibrary.find((l) => l.id === item.lib_id) ?? null
      : null;

    const fittingLabel = libEntry
      ? libEntry.name
      : item.fittingType === 'Custom DXF' && item.customData?.name
        ? `Custom DXF: ${item.customData.name}`
        : item.fittingType;

    const specsSummary = libEntry ? formatCustomSpecsSummary(item, libEntry) : '';
    const readiness = getReadinessLabel(item, libEntry) ?? 'Sheet Metal Only';

    return [
      item.itemNo,
      `"${item.tagSystem.replace(/"/g, '""')}"`,
      `"${libEntry?.code ?? ''}"`,
      `"${fittingLabel.replace(/"/g, '""')}"`,
      `"${(item.material ?? item.gauge).replace(/"/g, '""')}"`,
      item.width1,
      item.depth1,
      item.width2,
      item.depth2,
      item.lengthOrRadius,
      item.fittingType === 'Offset'
        ? `${resolveOffsetDimensionMm(item, settings.fittingDefaults?.offsetDefaultMm ?? 250)} mm`
        : item.angle,
      `"${item.flangeType}"`,
      flangeMm,
      `"${settings.seamType}"`,
      seamMm,
      item.gauge,
      item.quantity,
      summary.totalPartsCount,
      summary.grossAreaSqM.toFixed(3),
      summary.totalWeightKg.toFixed(2),
      `"${readiness.replace(/"/g, '""')}"`,
      `"${specsSummary.replace(/"/g, '""')}"`,
      `"${(item.notes ?? '').replace(/"/g, '""')}"`,
    ].join(',');
  });

  return [headers.join(','), ...rows].join('\n');
}

export function triggerFileDownload(filename: string, content: string, mimeType = 'text/plain'): void {
  const blob = new Blob([content], { type: mimeType });
  triggerBlobDownload(filename, blob);
}

export function triggerBlobDownload(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

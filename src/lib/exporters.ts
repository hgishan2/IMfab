import JSZip from 'jszip';
import {
  BendLine,
  CutSegment,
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
import {
  EngraveOptions,
  buildPartEngravePolylines,
  buildPartMarkLines,
} from './strokeFont';

function resolveEngraveOptions(
  settings?: FabricationSettings,
  maxHOverride?: number
): EngraveOptions {
  const mfg = settings?.manufacturer;
  return {
    maxTextHeightMm:
      maxHOverride ?? settings?.fittingDefaults?.cncEngraveTextHeightMm ?? 16,
    manufacturerName: mfg?.name ?? 'IMfab',
    includeManufacturerName: mfg?.includeNameInEngraving ?? true,
    includeManufacturerLogo: mfg?.includeLogoMarkInEngraving ?? true,
  };
}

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
 * - CUT       (Color 3 = Green)   : Outer cut profiles
 * - CUT_INNER (Color 1 = Red)     : Internal holes, bores & cutouts
 * - MARK      (Color 2 = Yellow)  : Internal bend / flange / seam mark lines
 * - ENGRAVE   (Color 6 = Magenta) : Low-power laser engraving (TAG / fitting type / size)
 * - TEXT      (Color 4 = Cyan)    : Reference shop text annotations
 * - SHEET     (Color 7 = White)   : Stock sheet boundary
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
    '6',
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
    // ENGRAVE -> Magenta (ACI 6) : Low-power laser surface marking (TAG / type / size)
    '0',
    'LAYER',
    '2',
    'ENGRAVE',
    '70',
    '0',
    '62',
    '6',
    '6',
    'CONTINUOUS',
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
  innerHoles?: Point2D[][],
  cutSegments?: CutSegment[],
  settings?: FabricationSettings
): string[] {
  const entities: string[] = [];
  const cutInnerFirst = settings?.fittingDefaults?.dxfCutInnerFirst ?? true;
  const includeText = settings?.fittingDefaults?.dxfIncludeTextLabels ?? true;
  const textHeight = Math.max(8, Math.min(60, settings?.fittingDefaults?.dxfTextHeightMm ?? 16));

  const pushInner = () => {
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
  };

  if (cutInnerFirst) {
    pushInner();
  }

  // Flange / collar relief slit cuts -> Layer "CUT" (Green)
  if (cutSegments && cutSegments.length > 0) {
    for (const seg of cutSegments) {
      entities.push(dxfLine(seg.p1.x, seg.p1.y, seg.p2.x, seg.p2.y, 'CUT'));
    }
  }

  // Outer cut profiles -> Layer "CUT" (Green)
  for (let i = 0; i < contour.length; i++) {
    const a = contour[i];
    const b = contour[(i + 1) % contour.length];
    entities.push(dxfLine(a.x, a.y, b.x, b.y, 'CUT'));
  }

  if (!cutInnerFirst) {
    pushInner();
  }

  // Internal bend / mark lines -> Layer "MARK" (Yellow)
  for (const bl of bendLines) {
    entities.push(dxfLine(bl.p1.x, bl.p1.y, bl.p2.x, bl.p2.y, 'MARK'));
  }

  // Part IDs -> Layer "TEXT" (Cyan)
  if (includeText && partLabel && contour.length > 0) {
    const cx = contour.reduce((s, p) => s + p.x, 0) / contour.length;
    const cy = contour.reduce((s, p) => s + p.y, 0) / contour.length;
    entities.push(dxfText(Math.max(5, cx - 35), cy, textHeight, partLabel, 'TEXT'));
  }

  return entities;
}

/**
 * Generates an AutoCAD / FastCAM / CypCut / Lantek / ProNest compatible ASCII DXF string for a single flat pattern part
 */
export function generatePartDXF(
  part: FlatPatternPart,
  settings?: FabricationSettings
): string {
  const mark = buildPartMarkLines(part, part.bboxWidth, part.bboxHeight);
  const entities = contourToDxfEntities(
    part.outerContour,
    part.bendLines,
    `${mark.tagLine} ${mark.typeLine} ${mark.sizeLine}`,
    part.innerHoles,
    part.cutSegments,
    settings
  );
  const includeEngrave = settings?.fittingDefaults?.cncIncludeLaserEngrave ?? true;
  if (includeEngrave) {
    const engrave = buildPartEngravePolylines(
      {
        instanceId: part.partId,
        part,
        x: 0,
        y: 0,
        rotationDeg: 0,
        placedWidth: part.bboxWidth,
        placedHeight: part.bboxHeight,
        transformedContour: part.outerContour,
        transformedHoles: part.innerHoles,
        transformedCutSegments: part.cutSegments,
        transformedBendLines: part.bendLines,
      },
      resolveEngraveOptions(settings)
    );
    for (const poly of engrave.polylines) {
      for (let i = 0; i < poly.length - 1; i++) {
        entities.push(dxfLine(poly[i].x, poly[i].y, poly[i + 1].x, poly[i + 1].y, 'ENGRAVE'));
      }
    }
  }
  return [dxfHeaderAndTables(), ...entities, '0', 'ENDSEC', '0', 'EOF'].join('\n');
}

/**
 * Generates an AutoCAD / FastCAM / CypCut / Lantek / ProNest compatible multi-layer ASCII DXF string for a nested sheet
 */
export function generateSheetDXF(
  sheet: NestedSheet,
  settings?: FabricationSettings
): string {
  const entities: string[] = [];
  const includeEngrave = settings?.fittingDefaults?.cncIncludeLaserEngrave ?? true;
  const maxEngraveH = settings?.fittingDefaults?.cncEngraveTextHeightMm ?? 16;

  // Sheet boundary rectangle -> Layer "SHEET"
  const sw = sheet.sheetLengthMm;
  const sh = sheet.sheetWidthMm;
  entities.push(dxfLine(0, 0, sw, 0, 'SHEET'));
  entities.push(dxfLine(sw, 0, sw, sh, 'SHEET'));
  entities.push(dxfLine(sw, sh, 0, sh, 'SHEET'));
  entities.push(dxfLine(0, sh, 0, 0, 'SHEET'));

  for (const inst of sheet.parts) {
    const mark = buildPartMarkLines(inst.part, inst.placedWidth, inst.placedHeight);
    const label = `${mark.tagLine} ${mark.typeLine} ${mark.sizeLine}`;
    entities.push(
      ...contourToDxfEntities(
        inst.transformedContour,
        inst.transformedBendLines,
        label,
        inst.transformedHoles,
        inst.transformedCutSegments,
        settings
      )
    );

    if (includeEngrave) {
      const engrave = buildPartEngravePolylines(
        inst,
        resolveEngraveOptions(settings, maxEngraveH)
      );
      for (const poly of engrave.polylines) {
        for (let i = 0; i < poly.length - 1; i++) {
          entities.push(dxfLine(poly[i].x, poly[i].y, poly[i + 1].x, poly[i + 1].y, 'ENGRAVE'));
        }
      }
    }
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
  engraveStrokeCount: number;
  cutDistanceMm: number;
  engraveDistanceMm: number;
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
  includeLaserEngrave?: boolean;
  engravePowerPct?: number;
  engraveFeedRateMmMin?: number;
  engraveTextHeightMm?: number;
  settings?: FabricationSettings;
}

/**
 * Generates metric CNC Plasma / Fiber Laser G-Code (.nc / .tap) for a nested sheet
 */
export function generateSheetGCode(
  sheet: NestedSheet,
  options?: GCodeOptions
): {
  gcode: string;
  stats: GCodeStats;
  toolpathSegments: ToolpathSegment[];
  engraveSegments: { p1: Point2D; p2: Point2D }[];
} {
  const fd = options?.settings?.fittingDefaults;
  const feedRate = options?.feedRate ?? fd?.cncFeedRateMmMin ?? 3600;
  const pierceDelay = options?.pierceDelaySec ?? fd?.cncPierceDelaySec ?? 0.4;
  const rapidSpeed = options?.rapidSpeedMmMin ?? fd?.cncRapidSpeedMmMin ?? 12000;
  const pierceHeight = options?.pierceHeightMm ?? fd?.cncPierceHeightMm ?? 3.5;
  const cutHeight = options?.cutHeightMm ?? fd?.cncCutHeightMm ?? 1.5;
  const safeZ = options?.safeZMm ?? fd?.cncSafeZMm ?? 18.0;
  const includeMarkEtch = options?.includeMarkEtch ?? fd?.cncIncludeMarkEtch ?? false;
  const includeLaserEngrave =
    options?.includeLaserEngrave ?? fd?.cncIncludeLaserEngrave ?? true;
  const engravePowerPct = Math.max(
    1,
    Math.min(60, options?.engravePowerPct ?? fd?.cncEngravePowerPct ?? 20)
  );
  const engravePowerS = Math.round((engravePowerPct / 100) * 1000);
  const engraveFeed = Math.max(
    500,
    Math.min(20000, options?.engraveFeedRateMmMin ?? fd?.cncEngraveFeedRateMmMin ?? 6000)
  );
  const engraveMaxH = Math.max(
    6,
    Math.min(40, options?.engraveTextHeightMm ?? fd?.cncEngraveTextHeightMm ?? 16)
  );

  const materialLabel =
    sheet.gauge === 'MIXED' ? 'Mixed Gauges' : getGaugeSpec(sheet.gauge, options?.settings).label;

  const lines: string[] = [
    `(IMFAB - CNC PLASMA / FIBER LASER POST PROCESSOR)`,
    `(SHEET: ${sheet.sheetId} | MATERIAL: ${materialLabel})`,
    `(SIZE: ${sheet.sheetLengthMm} x ${sheet.sheetWidthMm} mm | PARTS: ${sheet.parts.length})`,
    `(CUT FEED: ${feedRate} mm/min | RAPID: ${rapidSpeed} mm/min | PIERCE DELAY: ${pierceDelay.toFixed(2)} s)`,
    includeLaserEngrave
      ? `(LASER ENGRAVE: ON | POWER: ${engravePowerPct}% [S${engravePowerS}] | FEED: ${engraveFeed} mm/min | SURFACE MARK ONLY)`
      : `(LASER ENGRAVE: OFF)`,
    `G21 (METRIC MILLIMETERS)`,
    `G90 (ABSOLUTE PROGRAMMING)`,
    `G00 Z${safeZ.toFixed(3)} (SAFE CLEARANCE)`,
    `G00 X0.000 Y0.000`,
  ];

  const segments: ToolpathSegment[] = [];
  const engraveSegments: { p1: Point2D; p2: Point2D }[] = [];
  let cursor: Point2D = { x: 0, y: 0 };
  let cutDistanceMm = 0;
  let engraveDistanceMm = 0;
  let rapidDistanceMm = 0;
  let pierceCount = 0;
  let engraveStrokeCount = 0;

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
    lines.push(`M03 S1000 (TORCH / LASER ON - FULL CUT POWER)`);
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

  const emitOpenSegment = (
    p1: Point2D,
    p2: Point2D,
    commentLabel?: string,
    isEtch = false
  ) => {
    const segLen = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    if (segLen < 0.5) return;
    rapidDistanceMm += Math.hypot(p1.x - cursor.x, p1.y - cursor.y);
    segments.push({ type: 'rapid', p1: cursor, p2: p1 });

    if (commentLabel) {
      lines.push(commentLabel);
    }
    lines.push(`G00 X${p1.x.toFixed(3)} Y${p1.y.toFixed(3)}`);
    lines.push(`G00 Z${pierceHeight.toFixed(3)} (${isEtch ? 'ETCH HEIGHT' : 'PIERCE HEIGHT'})`);
    lines.push(
      isEtch
        ? `M03 S${engravePowerS} (LOW-POWER MARK ON - ${engravePowerPct}%)`
        : `M03 S1000 (TORCH / LASER ON - FULL CUT POWER)`
    );
    if (!isEtch && pierceDelay > 0) {
      lines.push(`G04 P${pierceDelay.toFixed(2)} (PIERCE DELAY)`);
    }
    lines.push(`G01 Z${cutHeight.toFixed(3)} F800`);

    pierceCount += 1;
    cutDistanceMm += segLen;
    segments.push({ type: 'cut', p1, p2 });
    lines.push(
      `G01 X${p2.x.toFixed(3)} Y${p2.y.toFixed(3)} F${isEtch ? engraveFeed : feedRate}`
    );
    lines.push(`M05 (TORCH / LASER OFF)`);
    lines.push(`G00 Z${safeZ.toFixed(3)}`);
    cursor = p2;
  };

  const emitEngravePolyline = (poly: Point2D[]) => {
    if (poly.length < 2) return;
    const start = poly[0];
    rapidDistanceMm += Math.hypot(start.x - cursor.x, start.y - cursor.y);
    segments.push({ type: 'rapid', p1: cursor, p2: start });
    lines.push(`G00 X${start.x.toFixed(3)} Y${start.y.toFixed(3)}`);
    lines.push(`M03 S${engravePowerS}`);
    let prev = start;
    for (let i = 1; i < poly.length; i++) {
      const next = poly[i];
      const segLen = Math.hypot(next.x - prev.x, next.y - prev.y);
      if (segLen < 0.15) continue;
      engraveDistanceMm += segLen;
      engraveSegments.push({ p1: prev, p2: next });
      lines.push(`G01 X${next.x.toFixed(3)} Y${next.y.toFixed(3)} F${engraveFeed}`);
      prev = next;
    }
    lines.push(`M05`);
    engraveStrokeCount += 1;
    cursor = prev;
  };

  // PASS 1: Low-power laser engraving while the sheet is completely flat and rigid
  if (includeLaserEngrave) {
    lines.push(``);
    lines.push(
      `(=== PASS 1: LOW-POWER LASER ENGRAVING [${engravePowerPct}% POWER / NO THROUGH-CUT] ===)`
    );
    lines.push(`G00 Z${(cutHeight + 0.5).toFixed(3)} (ENGRAVE FOCUS HEIGHT)`);
    for (const inst of sheet.parts) {
      if (inst.transformedContour.length < 3) continue;
      const engrave = buildPartEngravePolylines(
        inst,
        resolveEngraveOptions(options?.settings, engraveMaxH)
      );
      if (engrave.polylines.length === 0) continue;
      lines.push(
        `(ENGRAVE: ${engrave.linesText.join(' / ')} | H=${engrave.textHeightMm}mm)`
      );
      for (const poly of engrave.polylines) {
        emitEngravePolyline(poly);
      }
    }
    lines.push(`G00 Z${safeZ.toFixed(3)} (END ENGRAVE PASS)`);
  }

  // PASS 2: Full-power cutting (inner holes -> relief slits -> outer perimeter)
  lines.push(``);
  lines.push(`(=== PASS 2: FULL-POWER SHEET CUTTING ===)`);

  for (const inst of sheet.parts) {
    const pts = inst.transformedContour;
    if (pts.length < 3) continue;

    lines.push(``);
    lines.push(
      `(PART: #${inst.part.sourceItemNo} ${inst.part.tagSystem} - ${inst.part.partName} | ROT ${inst.rotationDeg} DEG)`
    );

    if (includeMarkEtch) {
      const markLines = inst.transformedBendLines.filter(
        (b) => b.kind === 'bend' || b.kind === 'flange'
      );
      for (let mi = 0; mi < markLines.length; mi++) {
        emitOpenSegment(
          markLines[mi].p1,
          markLines[mi].p2,
          `(MARK ETCH ${mi + 1}/${markLines.length} ${markLines[mi].kind.toUpperCase()})`,
          true
        );
      }
    }

    // Cut all internal cutouts / holes first so part remains anchored on skeleton
    const holes = inst.transformedHoles ?? [];
    for (let hi = 0; hi < holes.length; hi++) {
      emitClosedLoop(holes[hi], `(INNER CUTOUT ${hi + 1}/${holes.length})`);
    }

    // Cut flange / collar relief slits prior to outer contour release
    const slits = inst.transformedCutSegments ?? [];
    for (let si = 0; si < slits.length; si++) {
      emitOpenSegment(
        slits[si].p1,
        slits[si].p2,
        `(FLANGE/COLLAR SLIT ${si + 1}/${slits.length} - ${slits[si].depthMm}mm)`,
        false
      );
    }

    // Cut outer blank perimeter last
    emitClosedLoop(
      pts,
      holes.length > 0 || slits.length > 0 ? `(OUTER PERIMETER)` : undefined
    );
  }

  rapidDistanceMm += Math.hypot(cursor.x, cursor.y);
  segments.push({ type: 'rapid', p1: cursor, p2: { x: 0, y: 0 } });
  lines.push(``);
  lines.push(`G00 X0.000 Y0.000`);
  lines.push(`M30 (END OF PROGRAM)`);

  const cutMins = cutDistanceMm / feedRate;
  const engraveMins = engraveDistanceMm / engraveFeed;
  const rapidMins = rapidDistanceMm / rapidSpeed;
  const pierceMins = (pierceCount * pierceDelay) / 60;
  const estimatedMinutes = Number((cutMins + engraveMins + rapidMins + pierceMins).toFixed(2));

  return {
    gcode: lines.join('\n'),
    stats: {
      pierceCount,
      engraveStrokeCount,
      cutDistanceMm: Math.round(cutDistanceMm),
      engraveDistanceMm: Math.round(engraveDistanceMm),
      rapidDistanceMm: Math.round(rapidDistanceMm),
      estimatedMinutes,
      lineCount: lines.length,
    },
    toolpathSegments: segments,
    engraveSegments,
  };
}

/**
 * Generates a ZIP archive containing DXF files for all nested sheets
 */
export async function generateAllSheetsDxfZip(
  sheets: NestedSheet[],
  projectName: string,
  settings?: FabricationSettings
): Promise<Blob> {
  const zip = new JSZip();
  const folderName = projectName.replace(/[^a-zA-Z0-9_-]/g, '_') || 'IMfab_DXF_Bundle';
  const root = zip.folder(folderName) ?? zip;

  for (const sh of sheets) {
    root.file(`${sh.sheetId}.dxf`, generateSheetDXF(sh, settings));
  }

  root.file(
    'CAM_LAYER_MAP.txt',
    [
      `IMfab - Multi-Layer CNC DXF Export`,
      `Project: ${projectName}`,
      `Total Sheets: ${sheets.length}`,
      ``,
      `Layer Mapping (FastCAM / CypCut / Lantek / ProNest):`,
      `  CUT       (Color 3 - Green)   : Outer cut contours (full power through-cut)`,
      `  CUT_INNER (Color 1 - Red)     : Internal holes, bores & cutouts (cut prior to perimeter)`,
      `  MARK      (Color 2 - Yellow)  : Internal bend, flange, and seam mark lines`,
      `  ENGRAVE   (Color 6 - Magenta) : Low-power laser engraving (TAG / fitting type / size — NOT a through-cut)`,
      `  TEXT      (Color 4 - Cyan)    : Reference shop text labels`,
      `  SHEET     (Color 7 - White)   : Stock sheet boundary`,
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

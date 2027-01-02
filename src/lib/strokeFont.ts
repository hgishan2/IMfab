import { FlatPatternPart, NestedPartInstance, Point2D } from '../types/duct';

/**
 * Single-line CNC vector stroke font (normalized glyph box: x in [0, 1], y in [0, 1] bottom-to-top).
 * Designed specifically for low-power fiber laser / plasma surface engraving (no closed double loops,
 * minimal pierces, legible at 6–28 mm text heights).
 */
const GLYPHS: Record<string, [number, number][][]> = {
  A: [
    [[0, 0], [0.5, 1], [1, 0]],
    [[0.2, 0.35], [0.8, 0.35]],
  ],
  B: [
    [[0, 0], [0, 1], [0.75, 1], [0.95, 0.85], [0.95, 0.65], [0.75, 0.52], [0, 0.52]],
    [[0.75, 0.52], [0.98, 0.38], [0.98, 0.14], [0.75, 0], [0, 0]],
  ],
  C: [[[1, 0.82], [0.75, 1], [0.25, 1], [0, 0.78], [0, 0.22], [0.25, 0], [0.75, 0], [1, 0.18]]],
  D: [[[0, 0], [0, 1], [0.68, 1], [1, 0.72], [1, 0.28], [0.68, 0], [0, 0]]],
  E: [
    [[0.95, 1], [0, 1], [0, 0], [0.95, 0]],
    [[0, 0.5], [0.72, 0.5]],
  ],
  F: [
    [[0.95, 1], [0, 1], [0, 0]],
    [[0, 0.5], [0.72, 0.5]],
  ],
  G: [[[1, 0.82], [0.75, 1], [0.25, 1], [0, 0.78], [0, 0.22], [0.25, 0], [0.8, 0], [1, 0.22], [1, 0.48], [0.58, 0.48]]],
  H: [
    [[0, 0], [0, 1]],
    [[1, 0], [1, 1]],
    [[0, 0.5], [1, 0.5]],
  ],
  I: [
    [[0.2, 1], [0.8, 1]],
    [[0.5, 1], [0.5, 0]],
    [[0.2, 0], [0.8, 0]],
  ],
  J: [[[0.25, 1], [0.95, 1]], [[0.7, 1], [0.7, 0.2], [0.5, 0], [0.2, 0], [0, 0.2]]],
  K: [
    [[0, 0], [0, 1]],
    [[0.95, 1], [0, 0.45], [0.98, 0]],
  ],
  L: [[[0, 1], [0, 0], [0.95, 0]]],
  M: [[[0, 0], [0, 1], [0.5, 0.35], [1, 1], [1, 0]]],
  N: [[[0, 0], [0, 1], [1, 0], [1, 1]]],
  O: [[[0.25, 0], [0.75, 0], [1, 0.25], [1, 0.75], [0.75, 1], [0.25, 1], [0, 0.75], [0, 0.25], [0.25, 0]]],
  P: [[[0, 0], [0, 1], [0.75, 1], [1, 0.82], [1, 0.62], [0.75, 0.46], [0, 0.46]]],
  Q: [
    [[0.25, 0], [0.75, 0], [1, 0.25], [1, 0.75], [0.75, 1], [0.25, 1], [0, 0.75], [0, 0.25], [0.25, 0]],
    [[0.62, 0.28], [1, -0.05]],
  ],
  R: [
    [[0, 0], [0, 1], [0.75, 1], [1, 0.82], [1, 0.64], [0.75, 0.48], [0, 0.48]],
    [[0.55, 0.48], [1, 0]],
  ],
  S: [[[0.95, 0.85], [0.75, 1], [0.25, 1], [0, 0.8], [0, 0.65], [0.25, 0.52], [0.75, 0.48], [1, 0.34], [1, 0.16], [0.75, 0], [0.2, 0], [0, 0.16]]],
  T: [
    [[0, 1], [1, 1]],
    [[0.5, 1], [0.5, 0]],
  ],
  U: [[[0, 1], [0, 0.22], [0.25, 0], [0.75, 0], [1, 0.22], [1, 1]]],
  V: [[[0, 1], [0.5, 0], [1, 1]]],
  W: [[[0, 1], [0.22, 0], [0.5, 0.55], [0.78, 0], [1, 1]]],
  X: [
    [[0, 1], [1, 0]],
    [[1, 1], [0, 0]],
  ],
  Y: [
    [[0, 1], [0.5, 0.48], [1, 1]],
    [[0.5, 0.48], [0.5, 0]],
  ],
  Z: [[[0, 1], [1, 1], [0, 0], [1, 0]]],
  '0': [
    [[0.25, 0], [0.75, 0], [1, 0.22], [1, 0.78], [0.75, 1], [0.25, 1], [0, 0.78], [0, 0.22], [0.25, 0]],
    [[0.15, 0.18], [0.85, 0.82]],
  ],
  '1': [
    [[0.25, 0.78], [0.55, 1], [0.55, 0]],
    [[0.22, 0], [0.88, 0]],
  ],
  '2': [[[0.05, 0.8], [0.28, 1], [0.75, 1], [0.98, 0.8], [0.98, 0.58], [0, 0], [1, 0]]],
  '3': [[[0.05, 0.85], [0.28, 1], [0.75, 1], [0.98, 0.82], [0.98, 0.62], [0.6, 0.5], [0.98, 0.36], [0.98, 0.16], [0.75, 0], [0.25, 0], [0.02, 0.16]]],
  '4': [
    [[0.78, 0], [0.78, 1], [0.05, 0.32], [1, 0.32]],
  ],
  '5': [[[0.95, 1], [0.08, 1], [0.05, 0.56], [0.72, 0.56], [0.98, 0.38], [0.98, 0.16], [0.72, 0], [0.22, 0], [0.02, 0.16]]],
  '6': [[[0.88, 0.92], [0.65, 1], [0.25, 1], [0, 0.72], [0, 0.22], [0.25, 0], [0.75, 0], [0.98, 0.22], [0.98, 0.42], [0.75, 0.56], [0, 0.56]]],
  '7': [[[0, 1], [1, 1], [0.35, 0]]],
  '8': [
    [[0.25, 0.5], [0.05, 0.68], [0.05, 0.84], [0.25, 1], [0.75, 1], [0.95, 0.84], [0.95, 0.68], [0.75, 0.5], [0.25, 0.5], [0, 0.32], [0, 0.16], [0.25, 0], [0.75, 0], [1, 0.16], [1, 0.32], [0.75, 0.5]],
  ],
  '9': [[[0.12, 0.08], [0.35, 0], [0.75, 0], [1, 0.28], [1, 0.78], [0.75, 1], [0.25, 1], [0.02, 0.78], [0.02, 0.58], [0.25, 0.44], [1, 0.44]]],
  '#': [
    [[0.3, 0.05], [0.42, 0.95]],
    [[0.62, 0.05], [0.74, 0.95]],
    [[0.08, 0.65], [0.95, 0.65]],
    [[0.05, 0.35], [0.92, 0.35]],
  ],
  '-': [[[0.15, 0.5], [0.85, 0.5]]],
  '+': [
    [[0.15, 0.5], [0.85, 0.5]],
    [[0.5, 0.18], [0.5, 0.82]],
  ],
  '_': [[[0.05, 0.02], [0.95, 0.02]]],
  '/': [[[0.12, 0], [0.88, 1]]],
  '.': [[[0.46, 0.02], [0.54, 0.02], [0.54, 0.1], [0.46, 0.1], [0.46, 0.02]]],
  ':': [
    [[0.46, 0.24], [0.54, 0.24], [0.54, 0.32], [0.46, 0.32]],
    [[0.46, 0.68], [0.54, 0.68], [0.54, 0.76], [0.46, 0.76]],
  ],
  '(': [[[0.72, 1], [0.35, 0.7], [0.35, 0.3], [0.72, 0]]],
  ')': [[[0.28, 1], [0.65, 0.7], [0.65, 0.3], [0.28, 0]]],
  '°': [[[0.35, 0.8], [0.5, 0.96], [0.68, 0.96], [0.8, 0.8], [0.68, 0.66], [0.5, 0.66], [0.35, 0.8]]],
  'Ø': [
    [[0.25, 0.08], [0.75, 0.08], [0.98, 0.3], [0.98, 0.7], [0.75, 0.92], [0.25, 0.92], [0.02, 0.7], [0.02, 0.3], [0.25, 0.08]],
    [[0.08, 0.0], [0.92, 1.0]],
  ],
  '×': [
    [[0.18, 0.22], [0.82, 0.78]],
    [[0.82, 0.22], [0.18, 0.78]],
  ],
  '&': [
    [[0.95, 0], [0.18, 0.68], [0.18, 0.88], [0.38, 1], [0.64, 1], [0.78, 0.86], [0.78, 0.7], [0.05, 0.28], [0.05, 0.12], [0.25, 0], [0.62, 0], [0.95, 0.34]],
  ],
  ',': [[[0.55, 0.12], [0.46, 0.12], [0.46, 0.04], [0.55, 0.04], [0.36, -0.14]]],
  "'": [[[0.5, 0.98], [0.46, 0.72]]],
  '!': [
    [[0.5, 1], [0.5, 0.28]],
    [[0.46, 0.02], [0.54, 0.02], [0.54, 0.1], [0.46, 0.1], [0.46, 0.02]],
  ],
  '*': [
    [[0.5, 0.2], [0.5, 0.8]],
    [[0.22, 0.34], [0.78, 0.66]],
    [[0.78, 0.34], [0.22, 0.66]],
  ],
  '=': [
    [[0.15, 0.64], [0.85, 0.64]],
    [[0.15, 0.36], [0.85, 0.36]],
  ],
  '@': [
    [[0.72, 0.32], [0.55, 0.26], [0.36, 0.32], [0.32, 0.5], [0.42, 0.68], [0.64, 0.68], [0.74, 0.5], [0.72, 0.24], [0.88, 0.22], [0.96, 0.44], [0.92, 0.78], [0.68, 0.98], [0.32, 0.98], [0.06, 0.74], [0.06, 0.26], [0.32, 0.02], [0.78, 0.02]],
  ],
};

/**
 * Single-stroke geometric duct emblem mark (normalized [0,1]x[0,1]) for CNC laser engraving.
 */
const MANUFACTURER_LOGO_STROKES: [number, number][][] = [
  [[0.18, 0.04], [0.82, 0.04], [0.96, 0.18], [0.96, 0.82], [0.82, 0.96], [0.18, 0.96], [0.04, 0.82], [0.04, 0.18], [0.18, 0.04]],
  [[0.22, 0.22], [0.78, 0.78]],
  [[0.22, 0.78], [0.78, 0.22]],
];

function sanitizeEngraveText(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/•|·|\|/g, ' ')
    .replace(/—|–/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getShortFittingLabel(fittingType: string, partName?: string): string {
  const ft = fittingType.toLowerCase();
  if (ft.includes('straight') && ft.includes('round')) return 'RND STR';
  if (ft.includes('straight')) return 'STRAIGHT';
  if (ft.includes('radius elbow')) return 'RAD ELB';
  if (ft.includes('mitered elbow')) return 'MIT ELB';
  if (ft.includes('round elbow')) return 'RND ELB';
  if (ft.includes('square-to-round')) return 'SQ-RND';
  if (ft.includes('concentric reducer')) return 'CON RED';
  if (ft.includes('eccentric reducer')) return 'ECC RED';
  if (ft.includes('round reducer')) return 'RND RED';
  if (ft.includes('round tee')) return 'RND TEE';
  if (ft.includes('saddle')) return 'SADDLE';
  if (ft.includes('branch') || ft.includes('shoe')) return 'BRANCH';
  if (ft.includes('offset')) return 'OFFSET';
  if (ft.includes('round end cap')) return 'RND CAP';
  if (ft.includes('end cap')) return 'END CAP';
  if (ft.includes('custom')) return partName ? partName.slice(0, 12).toUpperCase() : 'CUSTOM';
  return fittingType.slice(0, 12).toUpperCase();
}

/**
 * Generates consistent part identification lines shared by Sheet Nesting SVG and CNC laser engraving.
 */
export function buildPartMarkLines(
  part: FlatPatternPart,
  widthMm: number,
  heightMm: number
): { tagLine: string; typeLine: string; sizeLine: string; allLines: string[] } {
  const tagToken = (part.tagSystem.split(' ')[0] || 'DUCT').slice(0, 14);
  const tagLine = `#${part.sourceItemNo} ${tagToken}`;
  const shortType = getShortFittingLabel(part.fittingType, part.partName);
  const typeLine =
    part.partName && part.partName.length <= 16
      ? `${shortType}`
      : shortType;
  const sizeLine =
    part.ductSizeLabel && part.ductSizeLabel.trim().length > 0
      ? part.ductSizeLabel.trim()
      : `${Math.round(widthMm)}x${Math.round(heightMm)}`;
  return {
    tagLine,
    typeLine,
    sizeLine,
    allLines: [tagLine, typeLine, sizeLine],
  };
}

export interface EngraveOptions {
  maxTextHeightMm?: number;
  minTextHeightMm?: number;
  rotationDeg?: number;
  manufacturerName?: string;
  includeManufacturerName?: boolean;
  includeManufacturerLogo?: boolean;
}

/**
 * Generates centered, auto-scaled, rotation-matched single-line vector engraving polylines
 * directly in nested sheet coordinates (mm).
 * Skips engraving cleanly on tiny clips (< 42 x 24 mm) so the laser never marks outside the blank.
 */
export function buildPartEngravePolylines(
  inst: NestedPartInstance,
  options?: EngraveOptions
): { linesText: string[]; polylines: Point2D[][]; textHeightMm: number } {
  const maxH = Math.max(6, Math.min(40, options?.maxTextHeightMm ?? 16));
  const minH = Math.max(3.5, Math.min(maxH, options?.minTextHeightMm ?? 4.5));

  // Unrotated blank dimensions match the local part axis
  const localW = Math.max(1, inst.part.bboxWidth);
  const localH = Math.max(1, inst.part.bboxHeight);

  // Align text along the longer axis of the unrotated blank for maximum readability
  const swapAlongHeight = localH > localW * 1.45;
  const usableW = (swapAlongHeight ? localH : localW) * 0.78;
  const usableH = (swapAlongHeight ? localW : localH) * 0.62;

  if (usableW < 34 || usableH < 18) {
    return { linesText: [], polylines: [], textHeightMm: 0 };
  }

  const mark = buildPartMarkLines(inst.part, inst.placedWidth, inst.placedHeight);
  const cleanMfgName = options?.includeManufacturerName
    ? sanitizeEngraveText(options.manufacturerName ?? '')
    : '';
  const showMfgLogo = Boolean(options?.includeManufacturerLogo);
  const hasMfgHeader = usableH >= 36 && (showMfgLogo || Boolean(cleanMfgName));

  const coreRawLines =
    usableH >= (hasMfgHeader ? 62 : 52)
      ? [mark.tagLine, mark.typeLine, mark.sizeLine]
      : usableH >= 32
        ? [mark.tagLine, `${mark.typeLine} ${mark.sizeLine}`]
        : [`${mark.tagLine} ${mark.sizeLine}`];

  type EngraveRow = {
    text: string;
    withLogoMark: boolean;
  };

  const rows: EngraveRow[] = [];
  if (hasMfgHeader) {
    rows.push({ text: cleanMfgName, withLogoMark: showMfgLogo });
  }
  for (const rl of coreRawLines) {
    const clean = sanitizeEngraveText(rl);
    if (clean) rows.push({ text: clean, withLogoMark: false });
  }

  const linesText = rows
    .map((r) => (r.withLogoMark ? (r.text ? `[LOGO] ${r.text}` : '[LOGO]') : r.text))
    .filter(Boolean);
  if (rows.length === 0) {
    return { linesText: [], polylines: [], textHeightMm: 0 };
  }

  const charAdvance = 1.0; // relative to text height: 0.72 glyph + 0.28 spacing
  const glyphWidth = 0.72;
  const logoFactor = 1.05;
  const logoGapFactor = 0.45;
  const lineGap = 0.45;

  const getRowWidthFactor = (row: EngraveRow): number => {
    const textWFactor =
      row.text.length > 0
        ? row.text.length * charAdvance - (charAdvance - glyphWidth)
        : 0;
    if (row.withLogoMark && row.text.length > 0) {
      return logoFactor + logoGapFactor + textWFactor;
    }
    if (row.withLogoMark) {
      return logoFactor;
    }
    return textWFactor;
  };

  const totalWidthFactor = Math.max(1, ...rows.map(getRowWidthFactor));
  const totalHeightFactor = rows.length + (rows.length - 1) * lineGap;

  const hByW = usableW / totalWidthFactor;
  const hByH = usableH / totalHeightFactor;
  const textH = Math.max(minH, Math.min(maxH, hByW, hByH));

  // Verify the text still fits comfortably inside the blank at minimum height
  if (totalWidthFactor * textH > (swapAlongHeight ? localH : localW) * 0.92) {
    return { linesText: [], polylines: [], textHeightMm: 0 };
  }

  const totalBlockH = totalHeightFactor * textH;
  const cx = inst.x + inst.placedWidth / 2;
  const cy = inst.y + inst.placedHeight / 2;

  // Match nesting CCW rotation convention in Y-down coordinates; flip 180° if upside down
  let effDeg = ((inst.rotationDeg % 360) + 360) % 360;
  if (swapAlongHeight) {
    effDeg = (effDeg + 90) % 360;
  }
  if (effDeg > 90 && effDeg <= 270) {
    effDeg = (effDeg + 180) % 360;
  }

  const phi = -(effDeg * Math.PI) / 180;
  const cosP = Math.cos(phi);
  const sinP = Math.sin(phi);

  const transformLocal = (lx: number, ly: number): Point2D => ({
    x: cx + lx * cosP - ly * sinP,
    y: cy + lx * sinP + ly * cosP,
  });

  const polylines: Point2D[][] = [];
  const stepX = charAdvance * textH;
  const gW = glyphWidth * textH;

  rows.forEach((row, lineIdx) => {
    const rowWidth = getRowWidthFactor(row) * textH;
    const startX = -rowWidth / 2;
    // Y-down space: top line has negative ly, bottom line has positive ly
    const baseY = -totalBlockH / 2 + lineIdx * (1 + lineGap) * textH + textH;

    let textStartX = startX;

    if (row.withLogoMark) {
      const logoSize = logoFactor * textH;
      for (const stroke of MANUFACTURER_LOGO_STROKES) {
        if (stroke.length < 2) continue;
        polylines.push(
          stroke.map(([sx, sy]) =>
            transformLocal(startX + sx * logoSize, baseY - sy * textH)
          )
        );
      }
      textStartX = startX + (logoFactor + logoGapFactor) * textH;
    }

    for (let ci = 0; ci < row.text.length; ci++) {
      const ch = row.text[ci];
      if (ch === ' ') continue;
      const strokes = GLYPHS[ch];
      if (!strokes) continue;
      const gx0 = textStartX + ci * stepX;

      for (const stroke of strokes) {
        if (stroke.length < 2) continue;
        polylines.push(
          stroke.map(([sx, sy]) => transformLocal(gx0 + sx * gW, baseY - sy * textH))
        );
      }
    }
  });

  return { linesText, polylines, textHeightMm: Number(textH.toFixed(1)) };
}

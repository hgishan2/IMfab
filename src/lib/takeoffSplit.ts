import { DuctItem, FabricationSettings, FittingType } from '../types/duct';
import { isRoundFittingType, normalizeFittingType } from './constants';

export interface ExtractedTakeoffRow {
  tempId: string;
  selected: boolean;
  tagSystem: string;
  fittingType: FittingType;
  width1: number;
  depth1: number;
  width2: number;
  depth2: number;
  lengthOrRadius: number;
  angle: number;
  offsetMm?: number;
  quantity: number;
  confidence: 'High' | 'Medium' | 'Low';
  notes: string;
}

export interface SplitResultPreview {
  pieces: { lengthMm: number; quantity: number; note: string }[];
  wasSplit: boolean;
  summaryText: string;
}

/**
 * Computes how a straight duct run splits according to settings.maxDuctLengthMm
 */
export function previewMaxLengthSplit(
  row: Pick<ExtractedTakeoffRow, 'fittingType' | 'lengthOrRadius' | 'quantity'>,
  maxDuctLengthMm: number,
  autoSplit = true
): SplitResultPreview {
  const qty = Math.max(1, row.quantity);
  const len = Math.max(50, row.lengthOrRadius);
  const maxLen = Math.max(300, maxDuctLengthMm);
  const normalized = normalizeFittingType(row.fittingType);

  if (
    !autoSplit ||
    (normalized !== 'Straight Duct' && normalized !== 'Round Straight') ||
    len <= maxLen
  ) {
    return {
      pieces: [{ lengthMm: len, quantity: qty, note: '' }],
      wasSplit: false,
      summaryText: `${qty} × ${len} mm`,
    };
  }

  const fullCount = Math.floor(len / maxLen);
  const remainder = Math.round(len - fullCount * maxLen);
  const pieces: { lengthMm: number; quantity: number; note: string }[] = [];

  if (fullCount > 0) {
    pieces.push({
      lengthMm: maxLen,
      quantity: fullCount * qty,
      note: `Split from ${len} mm run (${fullCount} × ${maxLen} mm std)`,
    });
  }
  if (remainder > 0) {
    pieces.push({
      lengthMm: remainder,
      quantity: qty,
      note: `Split from ${len} mm run (remainder ${remainder} mm)`,
    });
  }

  const summaryText = pieces.map((p) => `${p.quantity}×${p.lengthMm}mm`).join(' + ');
  return {
    pieces,
    wasSplit: true,
    summaryText,
  };
}

/**
 * Expands approved takeoff rows into Cutting List DuctItems, applying the Max Duct Length rule
 */
export function expandTakeoffRowsToDuctItems(
  rows: ExtractedTakeoffRow[],
  settings: FabricationSettings
): Omit<DuctItem, 'id' | 'itemNo'>[] {
  const out: Omit<DuctItem, 'id' | 'itemNo'>[] = [];
  const autoSplit = settings.fittingDefaults?.autoSplitTakeoffRuns ?? true;
  const fallbackTag = settings.fittingDefaults?.defaultTagPrefix?.trim() || 'SA-01';
  const defaultFold = settings.defaultFoldLayoutMode ?? 'auto';
  const defaultGores = settings.fittingDefaults?.defaultGoreCount ?? 5;

  for (const row of rows) {
    if (!row.selected) continue;
    const validFitting = normalizeFittingType(row.fittingType);
    const isRound = isRoundFittingType(validFitting);

    const split = previewMaxLengthSplit(
      {
        fittingType: validFitting,
        lengthOrRadius: row.lengthOrRadius,
        quantity: row.quantity,
      },
      settings.maxDuctLengthMm,
      autoSplit
    );

    for (const piece of split.pieces) {
      const w1 = Math.max(50, Math.round(row.width1));
      const d1 = isRound ? w1 : Math.max(50, Math.round(row.depth1));
      const w2 = Math.max(50, Math.round(row.width2 || w1));
      const d2 =
        isRound || validFitting === 'Square-to-Round'
          ? w2
          : Math.max(50, Math.round(row.depth2 || d1));

      out.push({
        tagSystem: row.tagSystem || fallbackTag,
        fittingType: validFitting,
        width1: w1,
        depth1: d1,
        width2: w2,
        depth2: d2,
        lengthOrRadius: piece.lengthMm,
        angle: validFitting === 'Offset' ? 0 : Math.round(row.angle || 0),
        offsetMm:
          validFitting === 'Offset'
            ? (row.offsetMm ?? settings.fittingDefaults?.offsetDefaultMm ?? 250)
            : row.offsetMm,
        flangeType: settings.defaultFlangeType,
        gauge: settings.defaultGauge,
        quantity: piece.quantity,
        foldLayoutMode: validFitting === 'Straight Duct' ? defaultFold : undefined,
        goreCount: validFitting === 'Round Elbow' ? defaultGores : undefined,
        notes: [row.notes, piece.note].filter(Boolean).join(' · '),
      });
    }
  }

  return out;
}

/**
 * Converts an inline SVG element (e.g., DXF viewer) into a PNG base64 string for Gemini multimodal analysis
 */
export async function svgElementToPngBase64(svgEl: SVGSVGElement): Promise<string> {
  const serializer = new XMLSerializer();
  const svgStr = serializer.serializeToString(svgEl);
  const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Failed to rasterize DXF SVG preview.'));
      image.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = 1400;
    canvas.height = 900;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.fillStyle = '#09101d';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/png');
    return dataUrl.replace(/^data:image\/png;base64,/, '');
  } finally {
    URL.revokeObjectURL(url);
  }
}

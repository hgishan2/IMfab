import {
  DuctItem,
  FabricationSettings,
  FittingGeometryDefaults,
  FittingType,
  FlangeProfile,
  GaugeSpec,
  LockProfile,
  QuotationConfig,
  SheetStockPreset,
} from '../types/duct';

export const FITTING_TYPES: FittingType[] = [
  'Straight Duct',
  'Radius Elbow 90°',
  'Square Elbow',
  'Concentric Reducer',
  'Eccentric Reducer',
  'Offset',
  'End Cap',
];

export const DEFAULT_FLANGE_PROFILES: FlangeProfile[] = [
  {
    id: 'TDC/TDF',
    name: 'TDC/TDF',
    allowanceMm: 35,
    cornersPerEnd: 4,
    description: 'Transverse Duct Connector roll-formed flange (+35 mm end allowance, 4 corners/end).',
  },
  {
    id: 'Slip & Drive',
    name: 'Slip & Drive',
    allowanceMm: 15,
    cornersPerEnd: 0,
    description: 'S-cleat & drive cleat field connection (+15 mm turn-down edge, 0 corners).',
  },
  {
    id: 'Raw Edge',
    name: 'Raw Edge',
    allowanceMm: 0,
    cornersPerEnd: 0,
    description: 'Butt joint or welded/sleeve connection (0 mm end allowance, 0 corners).',
  },
];

export const DEFAULT_LOCK_PROFILES: LockProfile[] = [
  {
    id: 'Pittsburgh Lock',
    name: 'Pittsburgh Lock',
    femaleMm: 25,
    maleMm: 10,
    description: 'Standard 25 mm female pocket lock + 10 mm mating right-angle flange.',
  },
  {
    id: 'Snap-Lock',
    name: 'Snap-Lock',
    femaleMm: 18,
    maleMm: 8,
    description: 'Button-punch snap-lock 18 mm pocket + 8 mm male tab.',
  },
];

export const DEFAULT_GAUGE_PROFILES: GaugeSpec[] = [
  {
    id: '24G',
    label: 'GI 24G (0.6 mm)',
    thicknessMm: 0.6,
    material: 'Galvanized Iron (Z275)',
    densityKgM3: 7850,
    kgPerSqM: 0.6 * 7.85,
  },
  {
    id: '22G',
    label: 'GI 22G (0.8 mm)',
    thicknessMm: 0.8,
    material: 'Galvanized Iron (Z275)',
    densityKgM3: 7850,
    kgPerSqM: 0.8 * 7.85,
  },
  {
    id: '20G',
    label: 'GI 20G (1.0 mm)',
    thicknessMm: 1.0,
    material: 'Galvanized Iron (Z275)',
    densityKgM3: 7850,
    kgPerSqM: 1.0 * 7.85,
  },
  {
    id: '18G',
    label: 'GI 18G (1.2 mm)',
    thicknessMm: 1.2,
    material: 'Galvanized Iron (Z275)',
    densityKgM3: 7850,
    kgPerSqM: 1.2 * 7.85,
  },
];

export const DEFAULT_SHEET_PRESETS: SheetStockPreset[] = [
  { id: '1220x2440', label: '1220 × 2440 mm (4′ × 8′)', widthMm: 1220, lengthMm: 2440 },
  { id: '1250x2500', label: '1250 × 2500 mm (Metric Std)', widthMm: 1250, lengthMm: 2500 },
  { id: '1500x3000', label: '1500 × 3000 mm (Large Bed)', widthMm: 1500, lengthMm: 3000 },
];

export const DEFAULT_FITTING_DEFAULTS: FittingGeometryDefaults = {
  straightCollarMm: 50,
  elbowThroatRadiusMm: 250,
  endCapHemMm: 35,
  offsetAngleDeg: 30,
  cornerNotchMm: 12,
  cncFeedRateMmMin: 3600,
  cncPierceDelaySec: 0.4,
  cncPierceHeightMm: 3.5,
  cncCutHeightMm: 1.5,
};

// Legacy record exports kept compatible for quick fallbacks
export const FLANGE_ALLOWANCES: Record<string, { allowanceMm: number; label: string; description: string }> =
  Object.fromEntries(
    DEFAULT_FLANGE_PROFILES.map((f) => [
      f.name,
      { allowanceMm: f.allowanceMm, label: `${f.name} (+${f.allowanceMm} mm)`, description: f.description },
    ])
  );

export const SEAM_ALLOWANCES: Record<string, { femaleMm: number; maleMm: number; label: string; description: string }> =
  Object.fromEntries(
    DEFAULT_LOCK_PROFILES.map((l) => [
      l.name,
      { femaleMm: l.femaleMm, maleMm: l.maleMm, label: `${l.name} (+${l.femaleMm} mm)`, description: l.description },
    ])
  );

export const GAUGE_SPECS: Record<string, GaugeSpec> = Object.fromEntries(
  DEFAULT_GAUGE_PROFILES.map((g) => [g.id, g])
);

export const STANDARD_DUCT_LENGTHS = [1200, 1500, 2400];

export const STANDARD_SHEET_SIZES = DEFAULT_SHEET_PRESETS.map((s) => ({
  label: s.label,
  width: s.widthMm,
  length: s.lengthMm,
}));

export const KERF_PRESETS = [
  { label: 'Fiber Laser (0.5 mm)', kerfMm: 0.5 },
  { label: 'HD Plasma (1.5 mm)', kerfMm: 1.5 },
  { label: 'Std Plasma (3.0 mm)', kerfMm: 3.0 },
];

export const DEFAULT_SETTINGS: FabricationSettings = {
  projectName: 'North Wing HVAC Riser — Level 03',
  maxDuctLengthMm: 1200,
  standardLengthsMm: [1200, 1500, 2400],
  defaultFlangeType: 'TDC/TDF',
  seamType: 'Pittsburgh Lock',
  defaultGauge: '22G',
  sheetWidthMm: 1220,
  sheetLengthMm: 2440,
  sheetMarginMm: 10,
  partKerfMm: 1.5,
  rotationMode: '0_90_180_270',
  groupByGauge: true,
  flangeProfiles: DEFAULT_FLANGE_PROFILES,
  lockProfiles: DEFAULT_LOCK_PROFILES,
  gaugeProfiles: DEFAULT_GAUGE_PROFILES,
  sheetPresets: DEFAULT_SHEET_PRESETS,
  fittingDefaults: DEFAULT_FITTING_DEFAULTS,
};

export function getFlangeAllowanceMm(
  flangeName: string,
  settings?: FabricationSettings
): number {
  const list = settings?.flangeProfiles ?? DEFAULT_FLANGE_PROFILES;
  const found = list.find((f) => f.name === flangeName || f.id === flangeName);
  if (found) return Math.max(0, found.allowanceMm);
  return FLANGE_ALLOWANCES[flangeName]?.allowanceMm ?? 0;
}

export function getFlangeCornersPerEnd(
  flangeName: string,
  settings?: FabricationSettings
): number {
  const list = settings?.flangeProfiles ?? DEFAULT_FLANGE_PROFILES;
  const found = list.find((f) => f.name === flangeName || f.id === flangeName);
  if (found && found.cornersPerEnd !== undefined) {
    return Math.max(0, Math.round(found.cornersPerEnd));
  }
  const fallback = DEFAULT_FLANGE_PROFILES.find(
    (f) => f.name === flangeName || f.id === flangeName
  );
  if (fallback && fallback.cornersPerEnd !== undefined) {
    return fallback.cornersPerEnd;
  }
  return flangeName.toUpperCase().includes('TDC') || flangeName.toUpperCase().includes('TDF')
    ? 4
    : 0;
}

export function getLockProfile(
  seamName: string,
  settings?: FabricationSettings
): LockProfile {
  const list = settings?.lockProfiles ?? DEFAULT_LOCK_PROFILES;
  const found = list.find((l) => l.name === seamName || l.id === seamName);
  if (found) return found;
  return DEFAULT_LOCK_PROFILES[0];
}

export function getGaugeSpec(
  gaugeId: string,
  settings?: FabricationSettings
): GaugeSpec {
  const list = settings?.gaugeProfiles ?? DEFAULT_GAUGE_PROFILES;
  const found = list.find((g) => g.id === gaugeId || g.label === gaugeId);
  if (found) {
    return {
      ...found,
      kgPerSqM: Number(((found.thicknessMm * found.densityKgM3) / 1000).toFixed(4)),
    };
  }
  return DEFAULT_GAUGE_PROFILES[1];
}

export const INITIAL_CUTTING_LIST: DuctItem[] = [
  {
    id: 'item-1',
    itemNo: 1,
    tagSystem: 'SA-01 Supply',
    fittingType: 'Straight Duct',
    width1: 600,
    depth1: 350,
    width2: 600,
    depth2: 350,
    lengthOrRadius: 2400,
    angle: 0,
    flangeType: 'TDC/TDF',
    gauge: '22G',
    quantity: 2,
    notes: 'Main trunk — splits at 1200 mm max joint',
  },
  {
    id: 'item-2',
    itemNo: 2,
    tagSystem: 'SA-01 Supply',
    fittingType: 'Radius Elbow 90°',
    width1: 600,
    depth1: 350,
    width2: 600,
    depth2: 350,
    lengthOrRadius: 300,
    angle: 90,
    flangeType: 'TDC/TDF',
    gauge: '22G',
    quantity: 2,
    notes: 'R = 300 mm throat radius',
  },
  {
    id: 'item-3',
    itemNo: 3,
    tagSystem: 'SA-02 Branch',
    fittingType: 'Concentric Reducer',
    width1: 600,
    depth1: 350,
    width2: 400,
    depth2: 250,
    lengthOrRadius: 500,
    angle: 0,
    flangeType: 'TDC/TDF',
    gauge: '22G',
    quantity: 1,
    notes: 'Main-to-branch transition',
  },
  {
    id: 'item-4',
    itemNo: 4,
    tagSystem: 'SA-02 Branch',
    fittingType: 'Square Elbow',
    width1: 400,
    depth1: 250,
    width2: 400,
    depth2: 250,
    lengthOrRadius: 100,
    angle: 90,
    flangeType: 'Slip & Drive',
    gauge: '24G',
    quantity: 2,
    notes: 'Requires turning vane rail',
  },
  {
    id: 'item-5',
    itemNo: 5,
    tagSystem: 'RA-01 Return',
    fittingType: 'Eccentric Reducer',
    width1: 700,
    depth1: 400,
    width2: 500,
    depth2: 300,
    lengthOrRadius: 550,
    angle: 0,
    flangeType: 'TDC/TDF',
    gauge: '20G',
    quantity: 1,
    notes: 'Flat bottom & flat left',
  },
  {
    id: 'item-6',
    itemNo: 6,
    tagSystem: 'EA-03 Exhaust',
    fittingType: 'Offset',
    width1: 450,
    depth1: 300,
    width2: 450,
    depth2: 300,
    lengthOrRadius: 500,
    angle: 28,
    flangeType: 'Slip & Drive',
    gauge: '24G',
    quantity: 1,
    notes: 'Beam clearance offset',
  },
  {
    id: 'item-7',
    itemNo: 7,
    tagSystem: 'SA-02 Branch',
    fittingType: 'End Cap',
    width1: 400,
    depth1: 250,
    width2: 400,
    depth2: 250,
    lengthOrRadius: 35,
    angle: 0,
    flangeType: 'Raw Edge',
    gauge: '24G',
    quantity: 2,
    notes: '4-side hemmed cap',
  },
];

export const DEFAULT_QUOTATION_CONFIG: QuotationConfig = {
  quoteNumber: 'QT-2026-0104',
  clientName: 'Apex Mechanical Contractors',
  clientContact: 'MEP Procurement · Level 03 Package',
  currencySymbol: '$',
  basis: 'sqm',
  ratePerSqMByGauge: {
    '24G': 24,
    '22G': 29,
    '20G': 35,
    '18G': 42,
  },
  ratePerSheetByGauge: {
    '24G': 68,
    '22G': 84,
    '20G': 102,
    '18G': 124,
  },
  cornerUnitPrice: 0.45,
  includeCornersLine: true,
  fabricationAddonPerSqM: 0,
  deliveryFee: 180,
  discountPct: 0,
  taxPct: 0,
  validityDays: 30,
  notes:
    'Includes factory roll-formed TDC/TDF flanges, longitudinal seams, and shop-labeled parts ready for site installation.',
};


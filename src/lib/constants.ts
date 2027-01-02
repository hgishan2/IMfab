import {
  DuctItem,
  FabricationSettings,
  FittingCategory,
  FittingGeometryDefaults,
  FittingType,
  FlangeCollarSlitConfig,
  FlangeProfile,
  GaugeSpec,
  LockProfile,
  ManufacturerBrandingConfig,
  QuotationConfig,
  QuotationDefaultsConfig,
  SheetStockPreset,
  WorkspaceLayoutConfig,
} from '../types/duct';

export interface FittingCatalogEntry {
  type: FittingType;
  category: FittingCategory;
  shortLabel: string;
  description: string;
  isRoundPrimary: boolean;
  isRoundSecondary: boolean;
  usesSecondDim: boolean;
  usesAngle: boolean;
  usesGoreCount?: boolean;
  usesOffsetDir?: boolean;
  usesOffsetDim?: boolean;
  usesAlignment?: boolean;
  w1Label: string;
  d1Label: string;
  w2Label: string;
  d2Label: string;
  lenLabel: string;
  angleLabel: string;
  defaultPatch: Partial<DuctItem>;
}

export const FITTING_CATALOG: FittingCatalogEntry[] = [
  {
    type: 'Straight Duct',
    category: 'rectangular',
    shortLabel: 'Straight Duct',
    description: 'Standard rectangular duct section with auto-optimized wrap/fold breakdown.',
    isRoundPrimary: false,
    isRoundSecondary: false,
    usesSecondDim: false,
    usesAngle: false,
    w1Label: 'Width (W1)',
    d1Label: 'Depth (D1)',
    w2Label: 'W2',
    d2Label: 'D2',
    lenLabel: 'Length (L)',
    angleLabel: 'Angle',
    defaultPatch: { width1: 500, depth1: 300, width2: 500, depth2: 300, lengthOrRadius: 1200, angle: 0 },
  },
  {
    type: 'Radius Elbow',
    category: 'rectangular',
    shortLabel: 'Radius Elbow',
    description: 'Curved radiused rectangular elbow (45°, 90°, or custom angle).',
    isRoundPrimary: false,
    isRoundSecondary: false,
    usesSecondDim: true,
    usesAngle: true,
    w1Label: 'Inlet W1',
    d1Label: 'Depth D1',
    w2Label: 'Outlet W2',
    d2Label: 'Outlet D2',
    lenLabel: 'Throat R',
    angleLabel: 'Angle (°)',
    defaultPatch: { width1: 500, depth1: 300, width2: 500, depth2: 300, lengthOrRadius: 250, angle: 90 },
  },
  {
    type: 'Square Elbow',
    category: 'rectangular',
    shortLabel: 'Square Elbow',
    description: 'Mitered square-throat elbow with turning vane rail track.',
    isRoundPrimary: false,
    isRoundSecondary: false,
    usesSecondDim: true,
    usesAngle: true,
    w1Label: 'Inlet W1',
    d1Label: 'Depth D1',
    w2Label: 'Outlet W2',
    d2Label: 'Outlet D2',
    lenLabel: 'Collar (C)',
    angleLabel: 'Angle (°)',
    defaultPatch: { width1: 400, depth1: 250, width2: 400, depth2: 250, lengthOrRadius: 100, angle: 90 },
  },
  {
    type: 'Square-to-Round',
    category: 'rectangular',
    shortLabel: 'Square-to-Round',
    description: 'Triangulated transition from rectangular duct (W1×D1) to round neck (Ø2).',
    isRoundPrimary: false,
    isRoundSecondary: true,
    usesSecondDim: true,
    usesAngle: false,
    w1Label: 'Rect W1',
    d1Label: 'Rect D1',
    w2Label: 'Round Ø2',
    d2Label: 'Offset Y',
    lenLabel: 'Length (L)',
    angleLabel: 'Angle',
    defaultPatch: { width1: 500, depth1: 400, width2: 315, depth2: 315, lengthOrRadius: 450, angle: 0 },
  },
  {
    type: 'Concentric Reducer',
    category: 'rectangular',
    shortLabel: 'Concentric Reducer',
    description: 'Centered or side-flat 4-panel rectangular transition from W1×D1 to W2×D2.',
    isRoundPrimary: false,
    isRoundSecondary: false,
    usesSecondDim: true,
    usesAngle: false,
    usesAlignment: true,
    w1Label: 'Inlet W1',
    d1Label: 'Inlet D1',
    w2Label: 'Outlet W2',
    d2Label: 'Outlet D2',
    lenLabel: 'Length (L)',
    angleLabel: 'Angle',
    defaultPatch: { width1: 600, depth1: 350, width2: 400, depth2: 250, lengthOrRadius: 500, angle: 0, eccentricAlign: 'centered' },
  },
  {
    type: 'Eccentric Reducer',
    category: 'rectangular',
    shortLabel: 'Eccentric Reducer',
    description: 'Side-flat / flush-bottom transition from W1×D1 to W2×D2 with selectable flat side.',
    isRoundPrimary: false,
    isRoundSecondary: false,
    usesSecondDim: true,
    usesAngle: false,
    usesAlignment: true,
    w1Label: 'Inlet W1',
    d1Label: 'Inlet D1',
    w2Label: 'Outlet W2',
    d2Label: 'Outlet D2',
    lenLabel: 'Length (L)',
    angleLabel: 'Angle',
    defaultPatch: { width1: 600, depth1: 350, width2: 400, depth2: 250, lengthOrRadius: 500, angle: 0, eccentricAlign: 'bottom-left-flat' },
  },
  {
    type: 'Offset',
    category: 'rectangular',
    shortLabel: 'Offset (H/V)',
    description: 'Horizontal or vertical S-offset duct run around beams/columns using lateral offset dimension (mm).',
    isRoundPrimary: false,
    isRoundSecondary: false,
    usesSecondDim: true,
    usesAngle: false,
    usesOffsetDir: true,
    usesOffsetDim: true,
    w1Label: 'Inlet W1',
    d1Label: 'Depth D1',
    w2Label: 'Outlet W2',
    d2Label: 'Outlet D2',
    lenLabel: 'Axial Len',
    angleLabel: 'Offset (mm)',
    defaultPatch: {
      width1: 450,
      depth1: 300,
      width2: 450,
      depth2: 300,
      lengthOrRadius: 500,
      angle: 0,
      offsetMm: 250,
      offsetDirection: 'horizontal',
    },
  },
  {
    type: 'Branch / Shoe',
    category: 'rectangular',
    shortLabel: 'Branch / Shoe / Collar',
    description: '45° bevel shoe tap or straight rectangular branch collar take-off.',
    isRoundPrimary: false,
    isRoundSecondary: false,
    usesSecondDim: false,
    usesAngle: true,
    w1Label: 'Branch W1',
    d1Label: 'Branch D1',
    w2Label: 'Shoe W2',
    d2Label: 'Shoe D2',
    lenLabel: 'Collar Len',
    angleLabel: 'Tap (°)',
    defaultPatch: { width1: 350, depth1: 250, width2: 350, depth2: 250, lengthOrRadius: 220, angle: 45 },
  },
  {
    type: 'End Cap',
    category: 'rectangular',
    shortLabel: 'End Cap',
    description: 'Rectangular blank end cap with 4 hemmed perimeter tabs.',
    isRoundPrimary: false,
    isRoundSecondary: false,
    usesSecondDim: false,
    usesAngle: false,
    w1Label: 'Width (W1)',
    d1Label: 'Depth (D1)',
    w2Label: 'W2',
    d2Label: 'D2',
    lenLabel: 'Hem (mm)',
    angleLabel: 'Angle',
    defaultPatch: { width1: 400, depth1: 250, width2: 400, depth2: 250, lengthOrRadius: 35, angle: 0 },
  },
  {
    type: 'Round Straight',
    category: 'round',
    shortLabel: 'Round / Spiral Straight',
    description: 'Circular longitudinal or spiral duct shell (Ø1 × Length).',
    isRoundPrimary: true,
    isRoundSecondary: true,
    usesSecondDim: false,
    usesAngle: false,
    w1Label: 'Dia Ø1',
    d1Label: 'Dia (Ø1)',
    w2Label: 'Ø2',
    d2Label: 'Ø2',
    lenLabel: 'Length (L)',
    angleLabel: 'Angle',
    defaultPatch: { width1: 315, depth1: 315, width2: 315, depth2: 315, lengthOrRadius: 1200, angle: 0 },
  },
  {
    type: 'Round Elbow',
    category: 'round',
    shortLabel: 'Round Gore Elbow',
    description: 'Segmented gored circular elbow (sine-developed gores, custom angle & radius).',
    isRoundPrimary: true,
    isRoundSecondary: true,
    usesSecondDim: false,
    usesAngle: true,
    usesGoreCount: true,
    w1Label: 'Dia Ø1',
    d1Label: 'Dia (Ø1)',
    w2Label: 'Ø2',
    d2Label: 'Ø2',
    lenLabel: 'Center R',
    angleLabel: 'Angle (°)',
    defaultPatch: {
      width1: 315,
      depth1: 315,
      width2: 315,
      depth2: 315,
      lengthOrRadius: 400,
      angle: 90,
      goreCount: 5,
    },
  },
  {
    type: 'Round Reducer',
    category: 'round',
    shortLabel: 'Round Reducer / Cone',
    description: 'Centered (concentric) or side-flat (eccentric) circular cone transition (Ø1 → Ø2 over L).',
    isRoundPrimary: true,
    isRoundSecondary: true,
    usesSecondDim: true,
    usesAngle: false,
    usesAlignment: true,
    w1Label: 'Inlet Ø1',
    d1Label: 'Inlet Ø1',
    w2Label: 'Outlet Ø2',
    d2Label: 'Outlet Ø2',
    lenLabel: 'Length (L)',
    angleLabel: 'Angle',
    defaultPatch: { width1: 400, depth1: 400, width2: 250, depth2: 250, lengthOrRadius: 350, angle: 0, eccentricAlign: 'centered' },
  },
  {
    type: 'Round Tee / Lateral',
    category: 'round',
    shortLabel: 'Round Tee / Lateral',
    description: 'Main round barrel (Ø1) with contoured 90°/45° branch tap (Ø2).',
    isRoundPrimary: true,
    isRoundSecondary: true,
    usesSecondDim: true,
    usesAngle: true,
    w1Label: 'Main Ø1',
    d1Label: 'Main Ø1',
    w2Label: 'Branch Ø2',
    d2Label: 'Branch Ø2',
    lenLabel: 'Main Len',
    angleLabel: 'Tap (°)',
    defaultPatch: { width1: 400, depth1: 400, width2: 250, depth2: 250, lengthOrRadius: 650, angle: 90 },
  },
  {
    type: 'Round Saddle Tap',
    category: 'round',
    shortLabel: 'Round Saddle Tap',
    description: 'Flared saddle-cut branch collar (Ø2) mounting onto main round duct (Ø1).',
    isRoundPrimary: true,
    isRoundSecondary: true,
    usesSecondDim: true,
    usesAngle: true,
    w1Label: 'Main Ø1',
    d1Label: 'Main Ø1',
    w2Label: 'Tap Ø2',
    d2Label: 'Tap Ø2',
    lenLabel: 'Tap Len',
    angleLabel: 'Tap (°)',
    defaultPatch: { width1: 450, depth1: 450, width2: 200, depth2: 200, lengthOrRadius: 180, angle: 90 },
  },
  {
    type: 'Round End Cap',
    category: 'round',
    shortLabel: 'Round End Cap',
    description: 'Circular plug disc (Ø1) with rolled insertion skirt strip.',
    isRoundPrimary: true,
    isRoundSecondary: true,
    usesSecondDim: false,
    usesAngle: false,
    w1Label: 'Dia Ø1',
    d1Label: 'Dia Ø1',
    w2Label: 'Ø2',
    d2Label: 'Ø2',
    lenLabel: 'Skirt (mm)',
    angleLabel: 'Angle',
    defaultPatch: { width1: 315, depth1: 315, width2: 315, depth2: 315, lengthOrRadius: 40, angle: 0 },
  },
  {
    type: 'Custom DXF',
    category: 'custom',
    shortLabel: 'Custom DXF Library Part',
    description: 'User-uploaded DXF contour and bend marks with scalable W×H and 3D depth.',
    isRoundPrimary: false,
    isRoundSecondary: false,
    usesSecondDim: false,
    usesAngle: false,
    w1Label: 'Width (W)',
    d1Label: 'Height (H)',
    w2Label: 'W2',
    d2Label: 'D2',
    lenLabel: '3D Depth',
    angleLabel: 'Angle',
    defaultPatch: { width1: 400, depth1: 300, width2: 400, depth2: 300, lengthOrRadius: 200, angle: 0 },
  },
];

export const FITTING_TYPES: FittingType[] = FITTING_CATALOG.map((c) => c.type);

export const RECTANGULAR_FITTING_TYPES: FittingType[] = FITTING_CATALOG.filter(
  (c) => c.category === 'rectangular'
).map((c) => c.type);

export const ROUND_FITTING_TYPES: FittingType[] = FITTING_CATALOG.filter(
  (c) => c.category === 'round'
).map((c) => c.type);

export const CUSTOM_FITTING_TYPES: FittingType[] = FITTING_CATALOG.filter(
  (c) => c.category === 'custom'
).map((c) => c.type);

export function normalizeFittingType(raw?: string): FittingType {
  if (!raw) return 'Straight Duct';
  if (raw === 'Radius Elbow 90°') return 'Radius Elbow';
  const match = FITTING_CATALOG.find(
    (c) => c.type.toLowerCase() === raw.trim().toLowerCase()
  );
  return match ? match.type : 'Straight Duct';
}

export function getFittingCatalogEntry(type: FittingType): FittingCatalogEntry {
  const normalized = normalizeFittingType(type);
  return FITTING_CATALOG.find((c) => c.type === normalized) ?? FITTING_CATALOG[0];
}

export function isRoundFittingType(type: FittingType): boolean {
  return getFittingCatalogEntry(type).category === 'round';
}

/**
 * Resolves lateral offset dimension in mm (supports legacy items saved with angle)
 */
export function resolveOffsetDimensionMm(
  item: Pick<DuctItem, 'offsetMm' | 'angle' | 'lengthOrRadius'>,
  fallbackMm = 250
): number {
  if (typeof item.offsetMm === 'number' && Number.isFinite(item.offsetMm)) {
    return Math.min(5000, Math.max(0, item.offsetMm));
  }
  if (typeof item.angle === 'number' && item.angle > 0) {
    const L = Math.max(100, item.lengthOrRadius || 500);
    const alphaDeg = Math.min(60, Math.max(5, item.angle));
    return Math.min(5000, Math.round(L * Math.tan((alphaDeg * Math.PI) / 180)));
  }
  return Math.min(5000, Math.max(0, fallbackMm));
}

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
  {
    id: 'SS304-1.2',
    label: 'SS 304 1.2mm (Brushed)',
    thicknessMm: 1.2,
    material: 'Stainless Steel 304 (Brushed)',
    densityKgM3: 7930,
    kgPerSqM: 1.2 * 7.93,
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
  offsetDefaultMm: 250,
  cornerNotchMm: 12,
  branchClinchTabMm: 25,
  squareToRoundCollarMm: 35,
  roundLapMm: 15,
  roundElbowMaxCollarMm: 38,
  defaultGoreCount: 5,
  cncFeedRateMmMin: 3600,
  cncRapidSpeedMmMin: 12000,
  cncPierceDelaySec: 0.4,
  cncPierceHeightMm: 3.5,
  cncCutHeightMm: 1.5,
  cncSafeZMm: 18,
  cncIncludeMarkEtch: false,
  cncIncludeLaserEngrave: true,
  cncEngravePowerPct: 20,
  cncEngraveFeedRateMmMin: 6000,
  cncEngraveTextHeightMm: 16,
  cncGcodeExtension: 'nc',
  dxfIncludeMarkLines: false,
  dxfIncludeTextLabels: true,
  dxfTextHeightMm: 18,
  dxfCutInnerFirst: true,
  manualSnapToleranceMm: 12,
  defaultNestViewMode: 'all',
  autoSplitTakeoffRuns: true,
  enableAiTakeoff: true,
  defaultTagPrefix: 'SA-01 Supply',
};

export const DEFAULT_FLANGE_COLLAR_SLIT: FlangeCollarSlitConfig = {
  enabled: true,
  applyToFlanges: true,
  applyToCollars: true,
  style: 'single-cut',
  slotWidthMm: 3,
  depthOffsetMm: 0,
  shortenFoldMarkLine: true,
};

export const DEFAULT_QUOTATION_DEFAULTS: QuotationDefaultsConfig = {
  currencySymbol: '$',
  basis: 'sqm',
  cornerUnitPrice: 0.45,
  includeCornersLine: true,
  fabricationAddonPerSqM: 0,
  deliveryFee: 180,
  taxPct: 0,
  discountPct: 0,
  validityDays: 30,
  notes: 'Fabrication per SMACNA / DW144 tolerances. Excludes site erection unless specified.',
};

export const DEFAULT_WORKSPACE_LAYOUT: WorkspaceLayoutConfig = {
  locked: false,
  autoFitScreen: true,
  browserWidthPx: 212,
  inspectorWidthPx: 300,
  viewportSplitPct: 50,
  showBrowser: true,
  showInspector: true,
  density: 'compact',
  uiScalePct: 80,
  nestCanvasHeightPx: 460,
};

export function computeAutoFitLayout(
  screenW: number,
  screenH: number
): Omit<WorkspaceLayoutConfig, 'locked'> {
  const w = Math.max(960, screenW || 1440);
  const h = Math.max(600, screenH || 900);

  if (w < 1366) {
    return {
      autoFitScreen: true,
      browserWidthPx: 184,
      inspectorWidthPx: 264,
      viewportSplitPct: 48,
      showBrowser: true,
      showInspector: true,
      density: 'compact',
      uiScalePct: 80,
      nestCanvasHeightPx: Math.max(320, Math.min(500, Math.round(h * 0.56))),
    };
  }
  if (w < 1680) {
    return {
      autoFitScreen: true,
      browserWidthPx: 204,
      inspectorWidthPx: 288,
      viewportSplitPct: 50,
      showBrowser: true,
      showInspector: true,
      density: 'compact',
      uiScalePct: 80,
      nestCanvasHeightPx: Math.max(380, Math.min(580, Math.round(h * 0.6))),
    };
  }
  if (w < 2200) {
    return {
      autoFitScreen: true,
      browserWidthPx: 224,
      inspectorWidthPx: 316,
      viewportSplitPct: 52,
      showBrowser: true,
      showInspector: true,
      density: 'compact',
      uiScalePct: 80,
      nestCanvasHeightPx: Math.max(460, Math.min(680, Math.round(h * 0.64))),
    };
  }
  // 2K / Ultrawide / 4K monitors
  return {
    autoFitScreen: true,
    browserWidthPx: 260,
    inspectorWidthPx: 360,
    viewportSplitPct: 56,
    showBrowser: true,
    showInspector: true,
    density: 'compact',
    uiScalePct: 80,
    nestCanvasHeightPx: Math.max(560, Math.min(820, Math.round(h * 0.66))),
  };
}

export const SCREEN_LAYOUT_PRESETS: {
  id: string;
  label: string;
  subtitle: string;
  layout: Omit<WorkspaceLayoutConfig, 'locked' | 'autoFitScreen'>;
}[] = [
  {
    id: 'laptop',
    label: 'Laptop',
    subtitle: '1366 × 768',
    layout: {
      browserWidthPx: 184,
      inspectorWidthPx: 264,
      viewportSplitPct: 48,
      showBrowser: true,
      showInspector: true,
      density: 'compact',
      uiScalePct: 80,
      nestCanvasHeightPx: 400,
    },
  },
  {
    id: 'desktop-hd',
    label: 'Full HD',
    subtitle: '1920 × 1080',
    layout: {
      browserWidthPx: 224,
      inspectorWidthPx: 316,
      viewportSplitPct: 52,
      showBrowser: true,
      showInspector: true,
      density: 'compact',
      uiScalePct: 80,
      nestCanvasHeightPx: 540,
    },
  },
  {
    id: 'widescreen',
    label: '2K / 4K Wide',
    subtitle: '2560 × 1440+',
    layout: {
      browserWidthPx: 260,
      inspectorWidthPx: 360,
      viewportSplitPct: 56,
      showBrowser: true,
      showInspector: true,
      density: 'comfortable',
      uiScalePct: 85,
      nestCanvasHeightPx: 660,
    },
  },
];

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

export const DEFAULT_MANUFACTURER_BRANDING: ManufacturerBrandingConfig = {
  name: 'IMfab',
  showNameOnQrSticker: true,
  showLogoOnQrSticker: true,
  includeNameInEngraving: true,
  includeLogoMarkInEngraving: true,
};

export const DEFAULT_SETTINGS: FabricationSettings = {
  projectName: 'North Wing HVAC Riser — Level 03',
  clientName: 'Apex Mechanical Contractors',
  projectDescription: 'Level 03 main supply & return ductwork takeoff',
  maxDuctLengthMm: 1200,
  standardLengthsMm: [1200, 1500, 2400],
  defaultFlangeType: 'TDC/TDF',
  seamType: 'Pittsburgh Lock',
  defaultGauge: '22G',
  defaultFoldLayoutMode: 'auto',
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
  flangeCollarSlit: DEFAULT_FLANGE_COLLAR_SLIT,
  quotationDefaults: DEFAULT_QUOTATION_DEFAULTS,
  workspaceLayout: DEFAULT_WORKSPACE_LAYOUT,
  manufacturer: DEFAULT_MANUFACTURER_BRANDING,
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
  const found =
    list.find((g) => g.id === gaugeId || g.label === gaugeId) ??
    DEFAULT_GAUGE_PROFILES.find((g) => g.id === gaugeId || g.label === gaugeId);
  if (found) {
    return {
      ...found,
      kgPerSqM: Number(((found.thicknessMm * found.densityKgM3) / 1000).toFixed(4)),
    };
  }
  return DEFAULT_GAUGE_PROFILES[1];
}

/**
 * Formats a DuctItem's entered nominal duct dimensions (not the sheet blank size)
 * for engraving marks, nesting labels, and QR stickers.
 */
export function formatItemDuctSize(
  item: Pick<DuctItem, 'fittingType' | 'width1' | 'depth1' | 'width2' | 'depth2' | 'lengthOrRadius'>,
  mode: 'engrave' | 'sticker' = 'engrave'
): string {
  const ft = normalizeFittingType(item.fittingType);
  const w1 = Math.round(item.width1 || 0);
  const d1 = Math.round(item.depth1 || 0);
  const w2 = Math.round(item.width2 || 0);
  const d2 = Math.round(item.depth2 || 0);
  const len = Math.round(item.lengthOrRadius || 0);
  const isRadiusElbow =
    ft === 'Radius Elbow' || ft === 'Radius Elbow 90°' || ft === 'Round Elbow';
  const mult = mode === 'sticker' ? '×' : 'x';
  const arrow = mode === 'sticker' ? ' → ' : '-';

  let dimPart: string;
  if (isRoundFittingType(ft)) {
    dimPart = w2 > 0 && w2 !== w1 ? `Ø${w1}${arrow}Ø${w2}` : `Ø${w1}`;
  } else if (ft === 'Square-to-Round') {
    dimPart = `${w1}${mult}${d1}${arrow}Ø${w2}`;
  } else if ((w2 > 0 && w2 !== w1) || (d2 > 0 && d2 !== d1)) {
    dimPart = `${w1}${mult}${d1}${arrow}${w2}${mult}${d2}`;
  } else {
    dimPart = `${w1}${mult}${d1}`;
  }

  if (mode === 'sticker') {
    if (ft === 'Custom DXF') return `${w1}×${d1} (Depth ${len})`;
    return `${dimPart} · ${isRadiusElbow ? `R${len}` : `L${len}`}`;
  }

  if (ft === 'Custom DXF') return `${w1}x${d1}`;
  if (isRadiusElbow && len > 0) return `${dimPart} R${len}`;
  if (
    (ft === 'Straight Duct' || ft === 'Round Straight') &&
    len > 0
  ) {
    return `${dimPart} L${len}`;
  }
  return dimPart;
}

/**
 * Builds a new DuctItem draft for a fitting type, carrying forward the last used
 * downstream duct size, tag, flange, and gauge. Reducing transitions automatically
 * step down from bigger inlet (W1×D1/Ø1) to smaller outlet (W2×D2/Ø2).
 */
export function buildNextDuctItemDraft(
  targetType: FittingType,
  existingItems: DuctItem[],
  settings: FabricationSettings
): DuctItem {
  const catalog = getFittingCatalogEntry(targetType);
  const dp = catalog.defaultPatch;
  const maxNo = existingItems.reduce((m, i) => Math.max(m, i.itemNo), 0);
  const prefix = settings.fittingDefaults?.defaultTagPrefix || 'SA-01';
  const isRoundElbow = targetType === 'Round Elbow';

  const prev = existingItems.length > 0 ? existingItems[existingItems.length - 1] : null;
  const stepDownSize = (val: number): number => {
    const v = Math.max(100, Math.round(val));
    if (v > 300) return Math.max(100, Math.round((v - 100) / 25) * 25);
    if (v > 150) return Math.max(100, Math.round((v - 50) / 25) * 25);
    return Math.max(100, v - 25);
  };

  let width1 = dp.width1 ?? 500;
  let depth1 = dp.depth1 ?? 300;
  let width2 = dp.width2 ?? width1;
  let depth2 = dp.depth2 ?? depth1;

  if (prev) {
    const prevCat = getFittingCatalogEntry(prev.fittingType);
    const prevIsRound = isRoundFittingType(prev.fittingType);
    const nextIsRound = isRoundFittingType(targetType);

    const prevOutW = prevCat.usesSecondDim && prev.width2 > 0 ? prev.width2 : prev.width1;
    const prevOutD =
      prev.fittingType === 'Square-to-Round'
        ? prevOutW
        : prevCat.usesSecondDim && prev.depth2 > 0
          ? prev.depth2
          : prev.depth1;
    const prevWasSqToRnd = prev.fittingType === 'Square-to-Round';

    if (targetType === 'Square-to-Round') {
      width1 = Math.max(100, Math.round(prevOutW));
      depth1 = prevIsRound || prevWasSqToRnd ? width1 : Math.max(100, Math.round(prevOutD));
      const rndOut = Math.max(
        100,
        Math.round((Math.min(width1, depth1) * 0.8) / 25) * 25
      );
      width2 = Math.min(Math.min(width1, depth1), rndOut);
      depth2 = width2;
    } else if (targetType === 'Round Reducer') {
      const bigDia =
        prevIsRound || prevWasSqToRnd
          ? Math.max(100, Math.round(prevOutW))
          : Math.max(100, Math.round(Math.min(prevOutW, prevOutD)));
      width1 = bigDia;
      depth1 = bigDia;
      const smallDia = Math.min(bigDia, stepDownSize(bigDia));
      width2 = smallDia;
      depth2 = smallDia;
    } else if (targetType === 'Concentric Reducer' || targetType === 'Eccentric Reducer') {
      width1 = Math.max(100, Math.round(prevOutW));
      depth1 = prevIsRound || prevWasSqToRnd ? width1 : Math.max(100, Math.round(prevOutD));
      width2 = Math.min(width1, stepDownSize(width1));
      depth2 = Math.min(depth1, stepDownSize(depth1));
    } else if (nextIsRound) {
      const dia =
        prevIsRound || prevWasSqToRnd
          ? Math.max(100, Math.round(prevOutW))
          : Math.max(100, Math.round(Math.min(prevOutW, prevOutD)));
      width1 = dia;
      depth1 = dia;
      width2 = dia;
      depth2 = dia;
    } else {
      width1 = Math.max(100, Math.round(prevOutW));
      depth1 = prevIsRound || prevWasSqToRnd ? width1 : Math.max(100, Math.round(prevOutD));
      width2 = width1;
      depth2 = depth1;
    }
  } else if (
    targetType === 'Concentric Reducer' ||
    targetType === 'Eccentric Reducer' ||
    targetType === 'Round Reducer' ||
    targetType === 'Square-to-Round'
  ) {
    if (targetType === 'Square-to-Round') {
      width2 = Math.min(width2, Math.max(100, Math.min(width1, depth1)));
      depth2 = width2;
    } else {
      width2 = Math.min(width1, width2);
      depth2 = Math.min(depth1, depth2);
    }
  }

  return {
    id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    itemNo: maxNo + 1,
    tagSystem: prev?.tagSystem || `${prefix} Supply`,
    fittingType: targetType,
    width1,
    depth1,
    width2,
    depth2,
    lengthOrRadius:
      targetType === 'Straight Duct' || targetType === 'Round Straight'
        ? settings.maxDuctLengthMm
        : (dp.lengthOrRadius ?? 450),
    angle: dp.angle ?? 0,
    offsetMm:
      dp.offsetMm ??
      (targetType === 'Offset'
        ? (settings.fittingDefaults?.offsetDefaultMm ?? 250)
        : undefined),
    flangeType: prev?.flangeType || settings.defaultFlangeType,
    gauge: prev?.gauge || settings.defaultGauge,
    quantity: 1,
    foldLayoutMode:
      targetType === 'Straight Duct'
        ? (settings.defaultFoldLayoutMode ?? 'auto')
        : undefined,
    offsetDirection: dp.offsetDirection,
    goreCount: isRoundElbow
      ? (settings.fittingDefaults?.defaultGoreCount ?? dp.goreCount ?? 5)
      : dp.goreCount,
  };
}

export const INITIAL_CUTTING_LIST: DuctItem[] = [
  {
    id: 'item-1',
    itemNo: 1,
    tagSystem: 'SA-01 Supply',
    fittingType: 'Straight Duct',
    width1: 350,
    depth1: 225,
    width2: 350,
    depth2: 225,
    lengthOrRadius: 2400,
    angle: 0,
    flangeType: 'TDC/TDF',
    gauge: '22G',
    quantity: 2,
    foldLayoutMode: 'auto',
    notes: 'Default 2-part layout (2× L-Wrapper / U+1) split at 1200 mm max joint',
  },
  {
    id: 'item-2',
    itemNo: 2,
    tagSystem: 'SA-01 Supply',
    fittingType: 'Radius Elbow',
    width1: 600,
    depth1: 350,
    width2: 600,
    depth2: 350,
    lengthOrRadius: 300,
    angle: 90,
    flangeType: 'TDC/TDF',
    gauge: '22G',
    quantity: 2,
    notes: 'R = 300 mm throat radius · 90°',
  },
  {
    id: 'item-3',
    itemNo: 3,
    tagSystem: 'SA-02 Branch',
    fittingType: 'Square-to-Round',
    width1: 500,
    depth1: 350,
    width2: 315,
    depth2: 315,
    lengthOrRadius: 450,
    angle: 0,
    flangeType: 'TDC/TDF',
    gauge: '22G',
    quantity: 1,
    notes: 'AHU discharge square-to-round Ø315',
  },
  {
    id: 'item-4',
    itemNo: 4,
    tagSystem: 'SA-02 Spiral',
    fittingType: 'Round Elbow',
    width1: 315,
    depth1: 315,
    width2: 315,
    depth2: 315,
    lengthOrRadius: 400,
    angle: 90,
    flangeType: 'Raw Edge',
    gauge: '24G',
    quantity: 2,
    goreCount: 5,
    notes: '5-gore segmented Ø315 mm spiral elbow',
  },
  {
    id: 'item-5',
    itemNo: 5,
    tagSystem: 'RA-01 Return',
    fittingType: 'Concentric Reducer',
    width1: 700,
    depth1: 400,
    width2: 500,
    depth2: 300,
    lengthOrRadius: 550,
    angle: 0,
    flangeType: 'TDC/TDF',
    gauge: '20G',
    quantity: 1,
    notes: 'Main return concentric reducer',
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
    angle: 0,
    offsetMm: 250,
    flangeType: 'Slip & Drive',
    gauge: '24G',
    quantity: 1,
    offsetDirection: 'horizontal',
    notes: 'Beam clearance horizontal offset (250 mm shift)',
  },
  {
    id: 'item-7',
    itemNo: 7,
    tagSystem: 'SA-03 Spiral',
    fittingType: 'Round Tee / Lateral',
    width1: 400,
    depth1: 400,
    width2: 250,
    depth2: 250,
    lengthOrRadius: 650,
    angle: 90,
    flangeType: 'Raw Edge',
    gauge: '24G',
    quantity: 1,
    notes: 'Ø400 main run with Ø250 branch tap',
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
    'SS304-1.2': 88,
  },
  ratePerSheetByGauge: {
    '24G': 68,
    '22G': 84,
    '20G': 102,
    '18G': 124,
    'SS304-1.2': 260,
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

export type InterfaceMode = 'simple' | 'advanced';

export type WorkflowTab =
  | 'takeoff'
  | 'cutting-list'
  | 'nesting'
  | 'export'
  | 'quotation'
  | 'settings';

export type FittingCategory = 'rectangular' | 'round' | 'custom';

export type FoldLayoutMode =
  | 'auto'
  | 'full-wrap'
  | 'u-fold'
  | 'l-wrapper'
  | 'three-piece'
  | 'four-piece';

export type ReducerAlignment =
  | 'centered'
  | 'left-flat'
  | 'right-flat'
  | 'bottom-flat'
  | 'top-flat'
  | 'bottom-left-flat'
  | 'bottom-right-flat';

export type FittingType =
  // Rectangular & Straight Fittings
  | 'Straight Duct'
  | 'Radius Elbow'
  | 'Radius Elbow 90°'
  | 'Square Elbow'
  | 'Square-to-Round'
  | 'Concentric Reducer'
  | 'Eccentric Reducer'
  | 'Offset'
  | 'Branch / Shoe'
  | 'End Cap'
  // Round & Spiral Ductwork
  | 'Round Straight'
  | 'Round Elbow'
  | 'Round Reducer'
  | 'Round Tee / Lateral'
  | 'Round Saddle Tap'
  | 'Round End Cap'
  // Custom DXF Library Geometry
  | 'Custom DXF';

export type FlangeType = string;

export type SeamType = string;

export type GaugeType = string;

export interface FlangeProfile {
  id: string;
  name: string;
  allowanceMm: number;
  cornersPerEnd?: number;
  description: string;
}

export interface LockProfile {
  id: string;
  name: string;
  femaleMm: number;
  maleMm: number;
  description: string;
}

export interface GaugeSpec {
  id: string;
  label: string;
  thicknessMm: number;
  material: string;
  densityKgM3: number;
  kgPerSqM: number;
}

export interface SheetStockPreset {
  id: string;
  label: string;
  widthMm: number;
  lengthMm: number;
}

export interface FlangeCollarSlitConfig {
  enabled: boolean;
  applyToFlanges: boolean;
  applyToCollars: boolean;
  style: 'single-cut' | 'relief-notch';
  slotWidthMm: number;
  depthOffsetMm: number;
  shortenFoldMarkLine: boolean;
}

export interface QuotationDefaultsConfig {
  currencySymbol: string;
  basis: QuotationBasis;
  cornerUnitPrice: number;
  includeCornersLine: boolean;
  deliveryFee: number;
  taxPct: number;
  discountPct: number;
  validityDays: number;
  fabricationAddonPerSqM: number;
  notes: string;
}

export type WorkspaceDensity = 'compact' | 'comfortable' | 'spacious';

export interface WorkspaceLayoutConfig {
  locked: boolean;
  autoFitScreen: boolean;
  browserWidthPx: number;
  inspectorWidthPx: number;
  viewportSplitPct: number;
  showBrowser: boolean;
  showInspector: boolean;
  density: WorkspaceDensity;
  uiScalePct: number;
  nestCanvasHeightPx: number;
}

export interface FittingGeometryDefaults {
  straightCollarMm: number;
  elbowThroatRadiusMm: number;
  endCapHemMm: number;
  offsetAngleDeg: number;
  offsetDefaultMm?: number;
  cornerNotchMm: number;
  branchClinchTabMm?: number;
  squareToRoundCollarMm?: number;
  roundLapMm?: number;
  roundElbowMaxCollarMm?: number;
  defaultGoreCount?: number;
  cncFeedRateMmMin: number;
  cncPierceDelaySec: number;
  cncPierceHeightMm: number;
  cncCutHeightMm: number;
  cncRapidSpeedMmMin?: number;
  cncSafeZMm?: number;
  cncIncludeMarkEtch?: boolean;
  cncIncludeLaserEngrave?: boolean;
  cncEngravePowerPct?: number;
  cncEngraveFeedRateMmMin?: number;
  cncEngraveTextHeightMm?: number;
  cncGcodeExtension?: 'nc' | 'tap';
  dxfIncludeMarkLines?: boolean;
  dxfIncludeTextLabels?: boolean;
  dxfTextHeightMm?: number;
  dxfCutInnerFirst?: boolean;
  manualSnapToleranceMm?: number;
  defaultNestViewMode?: 'all' | 'single';
  autoSplitTakeoffRuns?: boolean;
  enableAiTakeoff?: boolean;
  defaultTagPrefix?: string;
}

export type RotationMode = '0_180' | '0_90_180_270';

export interface ManufacturerBrandingConfig {
  name: string;
  logoDataUrl?: string;
  showNameOnQrSticker: boolean;
  showLogoOnQrSticker: boolean;
  includeNameInEngraving: boolean;
  includeLogoMarkInEngraving: boolean;
}

export interface FabricationSettings {
  projectName: string;
  clientName?: string;
  projectDescription?: string;
  maxDuctLengthMm: number;
  standardLengthsMm: number[];
  defaultFlangeType: FlangeType;
  seamType: SeamType;
  defaultGauge: GaugeType;
  defaultFoldLayoutMode?: FoldLayoutMode;
  sheetWidthMm: number;
  sheetLengthMm: number;
  sheetMarginMm: number;
  partKerfMm: number;
  rotationMode: RotationMode;
  groupByGauge: boolean;
  flangeProfiles: FlangeProfile[];
  lockProfiles: LockProfile[];
  gaugeProfiles: GaugeSpec[];
  sheetPresets: SheetStockPreset[];
  fittingDefaults: FittingGeometryDefaults;
  flangeCollarSlit?: FlangeCollarSlitConfig;
  quotationDefaults?: QuotationDefaultsConfig;
  workspaceLayout?: WorkspaceLayoutConfig;
  manufacturer?: ManufacturerBrandingConfig;
}

export interface CustomDuctSnapshot {
  templateId?: string;
  name: string;
  outerContour: Point2D[];
  bendLines: BendLine[];
  bboxWidth: number;
  bboxHeight: number;
}

export interface CustomDuctTemplate {
  id: string;
  name: string;
  sourceFileName: string;
  outerContour: Point2D[];
  bendLines: BendLine[];
  bboxWidth: number;
  bboxHeight: number;
  defaultDepthMm: number;
  defaultFlangeType: FlangeType;
  defaultGauge: GaugeType;
  notes?: string;
  createdAt: string;
}

export type ItemLibraryCategory =
  | 'Damper_Control'
  | 'Kitchen_Hood'
  | 'Air_Terminal_Box'
  | 'Fitting'
  | 'Custom';

export type ItemSpecTemplateKey =
  | 'vcd'
  | 'kitchen_hood_island'
  | 'kitchen_hood_wall'
  | 'filter_box'
  | 'vav_box'
  | 'gooseneck'
  | 'generic';

export interface CustomFieldDefinition {
  key: string;
  label: string;
  type: 'text' | 'number' | 'boolean' | 'select';
  options?: string[];
  unit?: string;
  defaultValue?: string | number | boolean;
}

export type CustomSpecsRecord = Record<string, string | number | boolean | undefined>;

export interface ItemLibraryEntry {
  id: string;
  code: string;
  name: string;
  category: ItemLibraryCategory | string;
  default_material: string;
  has_bought_out_parts: boolean;
  spec_template: ItemSpecTemplateKey;
  default_fitting_type: FittingType;
  description?: string;
  default_specs: CustomSpecsRecord;
  custom_fields?: CustomFieldDefinition[];
  is_built_in?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DuctItem {
  id: string;
  itemNo: number;
  tagSystem: string;
  fittingType: FittingType;
  lib_id?: string;
  material?: string;
  custom_specs?: CustomSpecsRecord;
  width1: number;
  depth1: number;
  width2: number;
  depth2: number;
  lengthOrRadius: number;
  angle: number;
  offsetMm?: number;
  flangeType: FlangeType;
  gauge: GaugeType;
  quantity: number;
  foldLayoutMode?: FoldLayoutMode;
  offsetDirection?: 'horizontal' | 'vertical';
  eccentricAlign?: ReducerAlignment;
  goreCount?: number;
  notes?: string;
  customData?: CustomDuctSnapshot;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface BendLine {
  id: string;
  p1: Point2D;
  p2: Point2D;
  kind: 'bend' | 'flange' | 'seam' | 'center';
  label?: string;
  angleDeg?: number;
}

export interface CutSegment {
  id: string;
  p1: Point2D;
  p2: Point2D;
  kind: 'flange-slit' | 'collar-slit';
  depthMm: number;
  label?: string;
}

export interface DimensionCallout {
  id: string;
  p1: Point2D;
  p2: Point2D;
  label: string;
  offset: number;
}

export interface FoldBreakdownOption {
  mode: Exclude<FoldLayoutMode, 'auto'>;
  label: string;
  fitsSheet: boolean;
  piecesPerJoint: number;
  bendsPerPiece: number;
  totalBendsPerJoint: number;
  blankWidthMm: number;
  blankHeightMm: number;
  reason?: string;
}

export interface FlatPatternPart {
  partId: string;
  sourceItemId: string;
  sourceItemNo: number;
  tagSystem: string;
  fittingType: FittingType;
  partName: string;
  jointLabel?: string;
  foldCount?: number;
  foldTypeLabel?: string;
  gauge: GaugeType;
  flangeType: FlangeType;
  seamType: SeamType;
  outerContour: Point2D[];
  netContour?: Point2D[];
  innerHoles?: Point2D[][];
  cutSegments?: CutSegment[];
  bendLines: BendLine[];
  dimensions: DimensionCallout[];
  ductSizeLabel?: string;
  bboxWidth: number;
  bboxHeight: number;
  grossAreaMm2: number;
  netAreaMm2: number;
  cutLengthMm: number;
  weightKg: number;
  quantityPerFitting: number;
}

export interface NestedPartInstance {
  instanceId: string;
  part: FlatPatternPart;
  x: number;
  y: number;
  rotationDeg: number;
  placedWidth: number;
  placedHeight: number;
  transformedContour: Point2D[];
  transformedHoles?: Point2D[][];
  transformedCutSegments?: CutSegment[];
  transformedBendLines: BendLine[];
}

export interface PartPlacementConflict {
  outOfBounds: boolean;
  overlappingIds: string[];
}

export interface NestedSheet {
  sheetIndex: number;
  sheetId: string;
  gauge: GaugeType | 'MIXED';
  sheetWidthMm: number;
  sheetLengthMm: number;
  parts: NestedPartInstance[];
  usedAreaMm2: number;
  grossSheetAreaMm2: number;
  utilizationPct: number;
  scrapPct: number;
  totalWeightKg: number;
  oversizedParts: FlatPatternPart[];
}

export interface ManualPlacementEntry {
  instanceId: string;
  sheetIndex: number;
  sheetGauge: GaugeType | 'MIXED';
  x: number;
  y: number;
  rotationDeg: number;
}

export interface ManualNestLayout {
  partsSignature: string;
  placements: ManualPlacementEntry[];
  removedInstanceIds?: string[];
}

export interface TakeoffMarker {
  id: string;
  kind: 'duct' | 'fitting';
  p1: Point2D;
  p2?: Point2D;
  label: string;
  fittingType: FittingType;
  linkedItemId: string;
  measuredLengthMm?: number;
}

export type QuotationBasis = 'sqm' | 'sheets';

export interface QuotationConfig {
  quoteNumber: string;
  clientName: string;
  clientContact: string;
  currencySymbol: string;
  basis: QuotationBasis;
  ratePerSqMByGauge: Record<string, number>;
  ratePerSheetByGauge: Record<string, number>;
  cornerUnitPrice: number;
  includeCornersLine: boolean;
  fabricationAddonPerSqM: number;
  deliveryFee: number;
  discountPct: number;
  taxPct: number;
  validityDays: number;
  notes: string;
}

export interface CornerItemBreakdown {
  itemId: string;
  itemNo: number;
  tagSystem: string;
  fittingType: FittingType;
  flangeType: FlangeType;
  jointsCount: number;
  endsPerJoint: number;
  cornersPerEnd: number;
  quantity: number;
  totalCorners: number;
}

export interface SavedJobRecord {
  id: string;
  name: string;
  updatedAt: string;
  items: DuctItem[];
  settings: FabricationSettings;
  quote: QuotationConfig;
  manualNestLayout?: ManualNestLayout | null;
}

export interface WorkspaceBackupPayload {
  app: 'IMfab';
  schemaVersion: 1;
  exportedAt: string;
  activeJobId: string;
  interfaceMode: InterfaceMode;
  isDark?: boolean;
  jobs: SavedJobRecord[];
  customLibrary?: CustomDuctTemplate[];
  itemLibrary?: ItemLibraryEntry[];
}

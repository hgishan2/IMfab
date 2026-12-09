import {
  CustomFieldDefinition,
  CustomSpecsRecord,
  DuctItem,
  FabricationSettings,
  FittingType,
  GaugeType,
  ItemLibraryCategory,
  ItemLibraryEntry,
} from '../types/duct';

export const ITEM_LIBRARY_CATEGORIES: {
  id: ItemLibraryCategory;
  label: string;
}[] = [
  { id: 'Damper_Control', label: 'Damper & Control' },
  { id: 'Kitchen_Hood', label: 'Kitchen Hood' },
  { id: 'Air_Terminal_Box', label: 'Air Terminal & Box' },
  { id: 'Fitting', label: 'Specialized Fitting' },
  { id: 'Custom', label: 'Custom Item' },
];

export const MATERIAL_PRESETS: string[] = [
  'GI 0.6mm (24G)',
  'GI 0.8mm (22G)',
  'GI 1.0mm',
  'GI 1.0mm (Insulated)',
  'GI 1.2mm',
  'SS 304 1.2mm (Brushed)',
  'SS 304 1.0mm',
  'SS 316 1.2mm',
  'Aluminium 1.2mm',
];

const SEED_TIMESTAMP = '2026-01-01T00:00:00.000Z';

export const SEED_ITEM_LIBRARY: ItemLibraryEntry[] = [
  {
    id: 'lib-acc-vcd',
    code: 'ACC-VCD',
    name: 'Volume Control Damper (VCD)',
    category: 'Damper_Control',
    default_material: 'GI 1.2mm',
    has_bought_out_parts: true,
    spec_template: 'vcd',
    default_fitting_type: 'Straight Duct',
    description:
      'Duct-mounted opposed/parallel blade volume damper with sleeve casing and actuator/quadrant assembly.',
    default_specs: {
      shape: 'Rectangular',
      width_mm: 500,
      height_or_dia_mm: 300,
      depth_mm: 150,
      blade_action: 'Opposed',
      operation: 'Manual Quadrant',
      blade_seal: true,
    },
    is_built_in: true,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'lib-hood-isl',
    code: 'HOOD-ISL',
    name: 'Kitchen Hood - Island Type',
    category: 'Kitchen_Hood',
    default_material: 'SS 304 1.2mm (Brushed)',
    has_bought_out_parts: true,
    spec_template: 'kitchen_hood_island',
    default_fitting_type: 'Concentric Reducer',
    description:
      '4-sided canopy island exhaust hood with plain top panel (no cutout, field-cut spigot at site), baffle filter bank, and grease trough.',
    default_specs: {
      length_mm: 2400,
      width_mm: 1400,
      height_mm: 550,
      hood_alignment: 'Centered',
      makeup_air_plenum: false,
      exhaust_spigot_size: '500×350',
      baffle_filter_qty: 6,
      light_cutouts_qty: 2,
    },
    is_built_in: true,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'lib-hood-wall',
    code: 'HOOD-WALL',
    name: 'Kitchen Hood - Wall Mounted',
    category: 'Kitchen_Hood',
    default_material: 'SS 304 1.2mm (Brushed)',
    has_bought_out_parts: true,
    spec_template: 'kitchen_hood_wall',
    default_fitting_type: 'Eccentric Reducer',
    description:
      'Wall-mounted canopy hood with plain closed top deck (spigot field-cut during installation), sloped apron, grease trough, and baffle filters.',
    default_specs: {
      length_mm: 2000,
      width_mm: 1100,
      front_height_mm: 450,
      rear_height_mm: 600,
      hood_alignment: 'Centered',
      makeup_air_plenum: false,
      exhaust_spigot_size: '450×300',
      baffle_filter_qty: 4,
    },
    is_built_in: true,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'lib-box-flt',
    code: 'BOX-FLT',
    name: 'Filter Box',
    category: 'Air_Terminal_Box',
    default_material: 'GI 1.0mm',
    has_bought_out_parts: true,
    spec_template: 'filter_box',
    default_fitting_type: 'Straight Duct',
    description:
      'Inline sheet-metal filter housing with access cutout, bolted/latched cover door, internal C-channel rails, and holding frames.',
    default_specs: {
      inlet_size: '600×400',
      outlet_size: '600×400',
      box_length_mm: 600,
      stages: 'Pre + Bag Filter',
      filter_size_mm: '592×592',
      filter_qty: 2,
      access_side: 'Right',
    },
    is_built_in: true,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'lib-unit-vav',
    code: 'UNIT-VAV',
    name: 'VAV Box Assembly',
    category: 'Air_Terminal_Box',
    default_material: 'GI 1.0mm (Insulated)',
    has_bought_out_parts: true,
    spec_template: 'vav_box',
    default_fitting_type: 'Straight Duct',
    description:
      'Variable Air Volume terminal box assembly with rectangular acoustic casing, round inlet spigot & damper disc, DDC enclosure, and discharge plenum.',
    default_specs: {
      vav_type: 'Cooling Only',
      inlet_dia_mm: 250,
      box_width_mm: 380,
      box_height_mm: 300,
      box_length_mm: 750,
      airflow_cfm: 650,
      acoustic_lining_mm: 25,
      discharge_config: 'Rectangular Flange',
      unit_supply: 'Workshop Supplied',
    },
    is_built_in: true,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'lib-fit-gsn',
    code: 'FIT-GSN',
    name: 'Gooseneck Duct',
    category: 'Fitting',
    default_material: 'GI 1.0mm',
    has_bought_out_parts: false,
    spec_template: 'gooseneck',
    default_fitting_type: 'Radius Elbow',
    description:
      'Rooftop weatherproof intake/exhaust gooseneck elbow with drop skirt, bird screen retainer frame, and base mounting flange.',
    default_specs: {
      shape: 'Rectangular',
      width_mm: 500,
      height_or_dia_mm: 300,
      angle_deg: 180,
      throat_radius_mm: 200,
      drop_length_mm: 350,
      bird_mesh: 'GI Wire Mesh',
      base_flange: 'TDC',
    },
    is_built_in: true,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
];

export function formatCategoryLabel(category: string): string {
  const match = ITEM_LIBRARY_CATEGORIES.find((c) => c.id === category);
  if (match) return match.label;
  return category.replace(/_/g, ' ');
}

export function inferGaugeFromMaterial(
  material: string,
  settings: FabricationSettings
): GaugeType {
  const norm = material.toUpperCase();
  if (norm.includes('SS 304') || norm.includes('SS304') || norm.includes('SS 316')) {
    const ssMatch = settings.gaugeProfiles.find(
      (g) => g.id.toUpperCase().includes('SS') || g.material.toUpperCase().includes('STAINLESS')
    );
    if (ssMatch) return ssMatch.id;
    return 'SS304-1.2';
  }
  if (norm.includes('1.2MM') || norm.includes('18G')) {
    const g18 = settings.gaugeProfiles.find(
      (g) => g.id === '18G' || Math.abs(g.thicknessMm - 1.2) < 0.05
    );
    if (g18) return g18.id;
  }
  if (norm.includes('1.0MM') || norm.includes('20G')) {
    const g20 = settings.gaugeProfiles.find(
      (g) => g.id === '20G' || Math.abs(g.thicknessMm - 1.0) < 0.05
    );
    if (g20) return g20.id;
  }
  if (norm.includes('0.8MM') || norm.includes('22G')) {
    const g22 = settings.gaugeProfiles.find(
      (g) => g.id === '22G' || Math.abs(g.thicknessMm - 0.8) < 0.05
    );
    if (g22) return g22.id;
  }
  if (norm.includes('0.6MM') || norm.includes('24G')) {
    const g24 = settings.gaugeProfiles.find(
      (g) => g.id === '24G' || Math.abs(g.thicknessMm - 0.6) < 0.05
    );
    if (g24) return g24.id;
  }
  return settings.defaultGauge;
}

export function parseSizePairMm(
  sizeStr: string | undefined,
  fallbackW = 600,
  fallbackH = 400
): { w: number; h: number } {
  if (!sizeStr) return { w: fallbackW, h: fallbackH };
  const cleaned = sizeStr.trim().replace(/[Øø]/g, '');
  const nums = cleaned.match(/\d+(\.\d+)?/g);
  if (!nums || nums.length === 0) return { w: fallbackW, h: fallbackH };
  if (nums.length === 1) {
    const d = Math.max(50, Math.round(Number(nums[0]) || fallbackW));
    return { w: d, h: d };
  }
  return {
    w: Math.max(50, Math.round(Number(nums[0]) || fallbackW)),
    h: Math.max(50, Math.round(Number(nums[1]) || fallbackH)),
  };
}

export function resolveHoodEccentricAlign(
  alignment: string | undefined,
  isIsland: boolean
): DuctItem['eccentricAlign'] {
  const norm = String(alignment ?? 'Centered');
  if (norm === 'Left Side Flat' || norm === 'Side Flat (Left)') {
    return isIsland ? 'left-flat' : 'bottom-left-flat';
  }
  if (norm === 'Right Side Flat' || norm === 'Side Flat (Right)') {
    return isIsland ? 'right-flat' : 'bottom-right-flat';
  }
  if (norm === 'Side Flat (Front)') return 'bottom-flat';
  if (norm === 'Side Flat (Rear)') return 'top-flat';
  return isIsland ? 'centered' : 'bottom-flat';
}

export function computeVavBoxDimensions(specs: CustomSpecsRecord): {
  boxW: number;
  boxH: number;
  boxL: number;
  inletDia: number;
} {
  const inletDia = Math.max(100, Number(specs.inlet_dia_mm) || 250);
  const lining = Number(specs.acoustic_lining_mm) || 0;
  const hasReheat =
    specs.vav_type === 'Electric Reheat' || specs.vav_type === 'Hot Water Reheat';
  const defaultW = Math.max(260, Math.round((inletDia + lining * 2) * 1.25));
  const defaultH = Math.max(220, Math.round(inletDia + lining * 2));
  const defaultL = hasReheat ? 950 : 750;
  return {
    boxW: Math.max(200, Number(specs.box_width_mm) || defaultW),
    boxH: Math.max(180, Number(specs.box_height_mm) || defaultH),
    boxL: Math.max(350, Number(specs.box_length_mm) || defaultL),
    inletDia,
  };
}

/**
 * Synchronizes standard envelope dimensions (W1/D1/W2/D2/Len/Angle/FittingType) from specialized custom_specs
 */
export function syncDuctItemEnvelopeFromSpecs(
  entry: ItemLibraryEntry,
  specs: CustomSpecsRecord,
  settings?: FabricationSettings
): Partial<DuctItem> {
  switch (entry.spec_template) {
    case 'vcd': {
      const shape = specs.shape === 'Round' ? 'Round' : 'Rectangular';
      const diaOrH = Math.max(80, Number(specs.height_or_dia_mm) || 300);
      const w = shape === 'Round' ? diaOrH : Math.max(80, Number(specs.width_mm) || 500);
      const depth = Math.max(80, Number(specs.depth_mm) || 150);
      return {
        fittingType: shape === 'Round' ? 'Round Straight' : 'Straight Duct',
        width1: w,
        depth1: diaOrH,
        width2: w,
        depth2: diaOrH,
        lengthOrRadius: depth,
        angle: 0,
      };
    }
    case 'kitchen_hood_island': {
      const len = Math.max(400, Number(specs.length_mm) || 2400);
      const wid = Math.max(400, Number(specs.width_mm) || 1400);
      const ht = Math.max(200, Number(specs.height_mm) || 550);
      const spigot = parseSizePairMm(String(specs.exhaust_spigot_size ?? '500x350'), 500, 350);
      const align = resolveHoodEccentricAlign(String(specs.hood_alignment ?? 'Centered'), true);
      return {
        fittingType: align === 'centered' ? 'Concentric Reducer' : 'Eccentric Reducer',
        eccentricAlign: align,
        width1: len,
        depth1: wid,
        width2: spigot.w,
        depth2: spigot.h,
        lengthOrRadius: ht,
        angle: 0,
      };
    }
    case 'kitchen_hood_wall': {
      const len = Math.max(400, Number(specs.length_mm) || 2000);
      const wid = Math.max(400, Number(specs.width_mm) || 1100);
      const rearH = Math.max(200, Number(specs.rear_height_mm) || 600);
      const spigot = parseSizePairMm(String(specs.exhaust_spigot_size ?? '450x300'), 450, 300);
      const align = resolveHoodEccentricAlign(String(specs.hood_alignment ?? 'Centered'), false);
      return {
        fittingType: 'Eccentric Reducer',
        eccentricAlign: align,
        width1: len,
        depth1: wid,
        width2: spigot.w,
        depth2: spigot.h,
        lengthOrRadius: rearH,
        angle: 0,
      };
    }
    case 'filter_box': {
      const inlet = parseSizePairMm(String(specs.inlet_size ?? '600x400'), 600, 400);
      const outlet = parseSizePairMm(String(specs.outlet_size ?? specs.inlet_size ?? '600x400'), inlet.w, inlet.h);
      const boxLen = Math.max(150, Number(specs.box_length_mm) || 600);
      return {
        fittingType: 'Straight Duct',
        width1: inlet.w,
        depth1: inlet.h,
        width2: outlet.w,
        depth2: outlet.h,
        lengthOrRadius: boxLen,
        angle: 0,
      };
    }
    case 'vav_box': {
      const { boxW, boxH, boxL } = computeVavBoxDimensions(specs);
      return {
        fittingType: 'Straight Duct',
        width1: boxW,
        depth1: boxH,
        width2: boxW,
        depth2: boxH,
        lengthOrRadius: boxL,
        angle: 0,
      };
    }
    case 'gooseneck': {
      const shape = specs.shape === 'Round' ? 'Round' : 'Rectangular';
      const diaOrH = Math.max(80, Number(specs.height_or_dia_mm) || 300);
      const w = shape === 'Round' ? diaOrH : Math.max(80, Number(specs.width_mm) || 500);
      const r = Math.max(100, Number(specs.throat_radius_mm) || 200);
      const ang = Number(specs.angle_deg) === 135 ? 135 : 180;
      const baseFlange = String(specs.base_flange ?? 'TDC');
      const mappedFlange =
        baseFlange === 'Raw Edge'
          ? 'Raw Edge'
          : baseFlange === 'TDC'
            ? settings?.flangeProfiles.find((f) => f.name.includes('TDC'))?.name ?? 'TDC/TDF'
            : settings?.flangeProfiles.find((f) => f.name === baseFlange)?.name ?? baseFlange;
      return {
        fittingType: shape === 'Round' ? 'Round Elbow' : 'Radius Elbow',
        width1: w,
        depth1: diaOrH,
        width2: w,
        depth2: diaOrH,
        lengthOrRadius: r,
        angle: ang,
        goreCount: shape === 'Round' ? 6 : undefined,
        flangeType: mappedFlange,
      };
    }
    default: {
      const w = Math.max(50, Number(specs.width_mm ?? specs.length_mm ?? 400));
      const d = Math.max(50, Number(specs.height_or_dia_mm ?? specs.width_mm ?? 300));
      const len = Math.max(50, Number(specs.depth_mm ?? specs.box_length_mm ?? 400));
      return {
        fittingType: entry.default_fitting_type || 'Straight Duct',
        width1: w,
        depth1: d,
        width2: w,
        depth2: d,
        lengthOrRadius: len,
      };
    }
  }
}

export function buildDuctItemFromLibraryEntry(
  entry: ItemLibraryEntry,
  settings: FabricationSettings,
  itemNo: number
): DuctItem {
  const specs: CustomSpecsRecord = { ...entry.default_specs };
  if (entry.custom_fields) {
    for (const cf of entry.custom_fields) {
      if (specs[cf.key] === undefined && cf.defaultValue !== undefined) {
        specs[cf.key] = cf.defaultValue;
      }
    }
  }
  const envelope = syncDuctItemEnvelopeFromSpecs(entry, specs, settings);
  const material = entry.default_material;
  const gauge = inferGaugeFromMaterial(material, settings);

  return {
    id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    itemNo,
    tagSystem: `${entry.code}`,
    fittingType: (envelope.fittingType ?? entry.default_fitting_type ?? 'Straight Duct') as FittingType,
    lib_id: entry.id,
    material,
    custom_specs: specs,
    width1: envelope.width1 ?? 500,
    depth1: envelope.depth1 ?? 300,
    width2: envelope.width2 ?? envelope.width1 ?? 500,
    depth2: envelope.depth2 ?? envelope.depth1 ?? 300,
    lengthOrRadius: envelope.lengthOrRadius ?? 400,
    angle: envelope.angle ?? 0,
    flangeType: envelope.flangeType ?? settings.defaultFlangeType,
    gauge,
    quantity: 1,
    eccentricAlign: envelope.eccentricAlign,
    goreCount: envelope.goreCount,
    notes: entry.description,
  };
}

export function isBoughtOutOrFreeIssue(
  item: DuctItem,
  entry?: ItemLibraryEntry | null
): boolean {
  if (item.custom_specs?.unit_supply === 'Client Free-Issue') return true;
  if (entry?.has_bought_out_parts) return true;
  return false;
}

export function getReadinessLabel(
  item: DuctItem,
  entry?: ItemLibraryEntry | null
): string | null {
  const isFreeIssue = item.custom_specs?.unit_supply === 'Client Free-Issue';
  if (isFreeIssue) {
    return 'Client Free-Issue · Bought-Out Parts';
  }
  if (entry?.has_bought_out_parts) {
    return 'Requires Bought-Out / Free-Issue Parts';
  }
  return null;
}

export function formatCustomSpecsSummary(
  item: DuctItem,
  entry?: ItemLibraryEntry | null
): string {
  const specs = item.custom_specs;
  if (!specs || !entry) return '';

  switch (entry.spec_template) {
    case 'vcd':
      return [
        specs.shape === 'Round'
          ? `Ø${specs.height_or_dia_mm ?? item.width1}`
          : `${specs.width_mm ?? item.width1}×${specs.height_or_dia_mm ?? item.depth1}`,
        `D:${specs.depth_mm ?? 150}mm`,
        `${specs.blade_action ?? 'Opposed'}`,
        `${specs.operation ?? 'Manual Quadrant'}`,
        specs.blade_seal ? 'Blade Seal' : 'No Seal',
      ].join(' · ');

    case 'kitchen_hood_island':
      return [
        `${specs.length_mm ?? item.width1}×${specs.width_mm ?? item.depth1}×H${specs.height_mm ?? item.lengthOrRadius}`,
        `${specs.hood_alignment ?? 'Centered'}`,
        `Plain Top (Site Cut Spigot ${specs.exhaust_spigot_size ?? '500×350'})`,
        `${specs.baffle_filter_qty ?? 0} Baffles`,
        `${specs.light_cutouts_qty ?? 0} Lights`,
        specs.makeup_air_plenum ? 'MUA Plenum' : null,
      ]
        .filter(Boolean)
        .join(' · ');

    case 'kitchen_hood_wall':
      return [
        `${specs.length_mm ?? item.width1}×${specs.width_mm ?? item.depth1} (F${specs.front_height_mm ?? 450}/R${specs.rear_height_mm ?? 600})`,
        `${specs.hood_alignment ?? 'Centered'}`,
        `Plain Top (Site Cut Spigot ${specs.exhaust_spigot_size ?? '450×300'})`,
        `${specs.baffle_filter_qty ?? 0} Baffles`,
        specs.makeup_air_plenum ? 'MUA Plenum' : null,
      ]
        .filter(Boolean)
        .join(' · ');

    case 'filter_box':
      return [
        `In ${specs.inlet_size ?? '600×400'} → Out ${specs.outlet_size ?? '600×400'}`,
        `L:${specs.box_length_mm ?? item.lengthOrRadius}mm`,
        `${specs.stages ?? 'Pre-Filter Only'}`,
        `${specs.filter_qty ?? 1}× (${specs.filter_size_mm ?? '592×592'})`,
        `Access ${specs.access_side ?? 'Right'}`,
      ].join(' · ');

    case 'vav_box': {
      const dims = computeVavBoxDimensions(specs);
      return [
        `${specs.vav_type ?? 'Cooling Only'}`,
        `Box ${dims.boxW}×${dims.boxH}×${dims.boxL}`,
        `In Ø${dims.inletDia}mm`,
        `${specs.airflow_cfm ?? 650} CFM`,
        `${specs.acoustic_lining_mm ?? 25}mm Lining`,
        `${specs.discharge_config ?? 'Rectangular Flange'}`,
        `${specs.unit_supply ?? 'Workshop Supplied'}`,
      ].join(' · ');
    }

    case 'gooseneck':
      return [
        specs.shape === 'Round'
          ? `Ø${specs.height_or_dia_mm ?? item.width1}`
          : `${specs.width_mm ?? item.width1}×${specs.height_or_dia_mm ?? item.depth1}`,
        `${specs.angle_deg ?? 180}°`,
        `R${specs.throat_radius_mm ?? 200}`,
        `Drop ${specs.drop_length_mm ?? 350}mm`,
        `${specs.bird_mesh ?? 'None'}`,
        `${specs.base_flange ?? 'TDC'}`,
      ].join(' · ');

    default: {
      const fields = entry.custom_fields ?? [];
      if (fields.length > 0) {
        return fields
          .map((f) => {
            const val = specs[f.key];
            if (val === undefined || val === '') return null;
            if (typeof val === 'boolean') return `${f.label}: ${val ? 'Yes' : 'No'}`;
            return `${f.label}: ${val}${f.unit ? ` ${f.unit}` : ''}`;
          })
          .filter(Boolean)
          .slice(0, 5)
          .join(' · ');
      }
      return Object.entries(specs)
        .filter(([, v]) => v !== undefined && v !== '')
        .slice(0, 4)
        .map(([k, v]) => `${k}: ${String(v)}`)
        .join(' · ');
    }
  }
}

export function createBlankCustomField(): CustomFieldDefinition {
  return {
    key: `spec_${Date.now().toString(36)}`,
    label: 'Custom Parameter',
    type: 'text',
    defaultValue: '',
  };
}

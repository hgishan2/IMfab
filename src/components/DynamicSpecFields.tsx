import React from 'react';
import { PackageCheck, RotateCcw } from 'lucide-react';
import {
  CustomSpecsRecord,
  DuctItem,
  FabricationSettings,
  GaugeType,
  ItemLibraryEntry,
} from '../types/duct';
import {
  MATERIAL_PRESETS,
  computeVavBoxDimensions,
  formatCategoryLabel,
  formatCustomSpecsSummary,
  getReadinessLabel,
  inferGaugeFromMaterial,
  syncDuctItemEnvelopeFromSpecs,
} from '../lib/itemLibrary';

interface DynamicSpecFieldsProps {
  item: DuctItem;
  libraryEntry: ItemLibraryEntry;
  settings: FabricationSettings;
  onChangeSpecs: (nextSpecs: CustomSpecsRecord, envelopePatch: Partial<DuctItem>) => void;
  onChangeMaterial: (nextMaterial: string, inferredGauge: GaugeType) => void;
}

export const DynamicSpecFields: React.FC<DynamicSpecFieldsProps> = ({
  item,
  libraryEntry,
  settings,
  onChangeSpecs,
  onChangeMaterial,
}) => {
  const specs: CustomSpecsRecord = {
    ...libraryEntry.default_specs,
    ...(item.custom_specs ?? {}),
  };

  const updateSpec = (key: string, value: string | number | boolean) => {
    const nextSpecs: CustomSpecsRecord = { ...specs, [key]: value };
    const envelopePatch = syncDuctItemEnvelopeFromSpecs(libraryEntry, nextSpecs, settings);
    onChangeSpecs(nextSpecs, envelopePatch);
  };

  const activeMaterial = item.material ?? libraryEntry.default_material;
  const isMaterialOverridden = activeMaterial !== libraryEntry.default_material;
  const readinessLabel = getReadinessLabel(item, libraryEntry);
  const specSummary = formatCustomSpecsSummary({ ...item, custom_specs: specs }, libraryEntry);

  const renderTemplateFields = () => {
    switch (libraryEntry.spec_template) {
      case 'vcd': {
        const isRound = specs.shape === 'Round';
        return (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Shape
              </label>
              <select
                value={String(specs.shape ?? 'Rectangular')}
                onChange={(e) => updateSpec('shape', e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="Rectangular">Rectangular</option>
                <option value="Round">Round</option>
              </select>
            </div>

            {!isRound && (
              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Width (mm)
                </label>
                <input
                  type="number"
                  min={80}
                  step={25}
                  value={Number(specs.width_mm ?? 500)}
                  onChange={(e) => updateSpec('width_mm', Math.max(80, Number(e.target.value) || 80))}
                  className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                {isRound ? 'Diameter (mm)' : 'Height (mm)'}
              </label>
              <input
                type="number"
                min={80}
                step={25}
                value={Number(specs.height_or_dia_mm ?? 300)}
                onChange={(e) =>
                  updateSpec('height_or_dia_mm', Math.max(80, Number(e.target.value) || 80))
                }
                className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Casing Depth (mm)
              </label>
              <input
                type="number"
                min={80}
                step={10}
                value={Number(specs.depth_mm ?? 150)}
                onChange={(e) => updateSpec('depth_mm', Math.max(80, Number(e.target.value) || 150))}
                className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Blade Action
              </label>
              <select
                value={String(specs.blade_action ?? 'Opposed')}
                onChange={(e) => updateSpec('blade_action', e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="Opposed">Opposed</option>
                <option value="Parallel">Parallel</option>
              </select>
            </div>

            <div className="col-span-2 sm:col-span-1">
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Operation
              </label>
              <select
                value={String(specs.operation ?? 'Manual Quadrant')}
                onChange={(e) => updateSpec('operation', e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="Manual Quadrant">Manual Quadrant</option>
                <option value="Motorized 24V">Motorized 24V</option>
                <option value="Motorized 230V">Motorized 230V</option>
              </select>
            </div>

            <div className="col-span-2 sm:col-span-3 flex items-center pt-1">
              <label className="inline-flex items-center gap-2 cursor-pointer text-xs text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={Boolean(specs.blade_seal)}
                  onChange={(e) => updateSpec('blade_seal', e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-600"
                />
                <span>Low-Leakage Blade Edge Seal Included</span>
              </label>
            </div>
          </div>
        );
      }

      case 'kitchen_hood_island':
      case 'kitchen_hood_wall': {
        const isIsland = libraryEntry.spec_template === 'kitchen_hood_island';
        return (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Length (mm)
              </label>
              <input
                type="number"
                min={400}
                step={50}
                value={Number(specs.length_mm ?? 2000)}
                onChange={(e) => updateSpec('length_mm', Math.max(400, Number(e.target.value) || 400))}
                className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Width / Depth (mm)
              </label>
              <input
                type="number"
                min={400}
                step={50}
                value={Number(specs.width_mm ?? 1100)}
                onChange={(e) => updateSpec('width_mm', Math.max(400, Number(e.target.value) || 400))}
                className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            {isIsland ? (
              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Canopy Height (mm)
                </label>
                <input
                  type="number"
                  min={200}
                  step={25}
                  value={Number(specs.height_mm ?? 550)}
                  onChange={(e) => updateSpec('height_mm', Math.max(200, Number(e.target.value) || 200))}
                  className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            ) : (
              <>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Front Height (mm)
                  </label>
                  <input
                    type="number"
                    min={200}
                    step={25}
                    value={Number(specs.front_height_mm ?? 450)}
                    onChange={(e) =>
                      updateSpec('front_height_mm', Math.max(200, Number(e.target.value) || 200))
                    }
                    className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Rear Height (mm)
                  </label>
                  <input
                    type="number"
                    min={200}
                    step={25}
                    value={Number(specs.rear_height_mm ?? 600)}
                    onChange={(e) =>
                      updateSpec('rear_height_mm', Math.max(200, Number(e.target.value) || 200))
                    }
                    className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Canopy Alignment
              </label>
              <select
                value={String(specs.hood_alignment ?? 'Centered')}
                onChange={(e) => updateSpec('hood_alignment', e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="Centered">
                  {isIsland ? 'Centered' : 'Centered (Wall Flush)'}
                </option>
                <option value="Left Side Flat">Side Flat (Left)</option>
                <option value="Right Side Flat">Side Flat (Right)</option>
                {isIsland && <option value="Side Flat (Front)">Side Flat (Front)</option>}
                {isIsland && <option value="Side Flat (Rear)">Side Flat (Rear)</option>}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Loose Spigot Size (Field Cut)
              </label>
              <input
                type="text"
                value={String(specs.exhaust_spigot_size ?? '500×350')}
                onChange={(e) => updateSpec('exhaust_spigot_size', e.target.value)}
                placeholder="e.g. 500×350"
                className="w-full px-2.5 py-1.5 font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Baffle Filter Qty
              </label>
              <input
                type="number"
                min={0}
                step={1}
                value={Number(specs.baffle_filter_qty ?? 4)}
                onChange={(e) =>
                  updateSpec('baffle_filter_qty', Math.max(0, Number(e.target.value) || 0))
                }
                className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            {isIsland && (
              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Light Cutouts Qty
                </label>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={Number(specs.light_cutouts_qty ?? 2)}
                  onChange={(e) =>
                    updateSpec('light_cutouts_qty', Math.max(0, Number(e.target.value) || 0))
                  }
                  className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            )}

            <div className="col-span-2 sm:col-span-3 flex flex-col gap-1.5 pt-1">
              <label className="inline-flex items-center gap-2 cursor-pointer text-xs text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={Boolean(specs.makeup_air_plenum)}
                  onChange={(e) => updateSpec('makeup_air_plenum', e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-600"
                />
                <span>Integrated Make-Up Air (MUA) Plenum</span>
              </label>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Top canopy panel is fabricated plain without an exhaust opening (spigot supplied loose for site cutout during installation).
              </p>
            </div>
          </div>
        );
      }

      case 'filter_box':
        return (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Inlet Size (mm)
              </label>
              <input
                type="text"
                value={String(specs.inlet_size ?? '600×400')}
                onChange={(e) => updateSpec('inlet_size', e.target.value)}
                className="w-full px-2.5 py-1.5 font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Outlet Size (mm)
              </label>
              <input
                type="text"
                value={String(specs.outlet_size ?? '600×400')}
                onChange={(e) => updateSpec('outlet_size', e.target.value)}
                className="w-full px-2.5 py-1.5 font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Box Length (mm)
              </label>
              <input
                type="number"
                min={150}
                step={50}
                value={Number(specs.box_length_mm ?? 600)}
                onChange={(e) =>
                  updateSpec('box_length_mm', Math.max(150, Number(e.target.value) || 150))
                }
                className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Filtration Stages
              </label>
              <select
                value={String(specs.stages ?? 'Pre + Bag Filter')}
                onChange={(e) => updateSpec('stages', e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="Pre-Filter Only">Pre-Filter Only</option>
                <option value="Pre + Bag Filter">Pre + Bag Filter</option>
                <option value="Pre + HEPA">Pre + HEPA</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Filter Media Size (mm)
              </label>
              <input
                type="text"
                value={String(specs.filter_size_mm ?? '592×592')}
                onChange={(e) => updateSpec('filter_size_mm', e.target.value)}
                className="w-full px-2.5 py-1.5 font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Filter Qty
              </label>
              <input
                type="number"
                min={1}
                step={1}
                value={Number(specs.filter_qty ?? 2)}
                onChange={(e) =>
                  updateSpec('filter_qty', Math.max(1, Number(e.target.value) || 1))
                }
                className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div className="col-span-2 sm:col-span-3">
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Service Access Door Side
              </label>
              <select
                value={String(specs.access_side ?? 'Right')}
                onChange={(e) => updateSpec('access_side', e.target.value)}
                className="w-full sm:w-44 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="Left">Left</option>
                <option value="Right">Right</option>
                <option value="Bottom">Bottom</option>
              </select>
            </div>
          </div>
        );

      case 'vav_box': {
        const vavDim = computeVavBoxDimensions(specs);
        return (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                VAV Type
              </label>
              <select
                value={String(specs.vav_type ?? 'Cooling Only')}
                onChange={(e) => {
                  const nextType = e.target.value;
                  const nextL =
                    nextType === 'Electric Reheat' || nextType === 'Hot Water Reheat' ? 950 : 750;
                  const nextSpecs: CustomSpecsRecord = {
                    ...specs,
                    vav_type: nextType,
                    box_length_mm: nextL,
                  };
                  onChangeSpecs(
                    nextSpecs,
                    syncDuctItemEnvelopeFromSpecs(libraryEntry, nextSpecs, settings)
                  );
                }}
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="Cooling Only">Cooling Only</option>
                <option value="Electric Reheat">Electric Reheat</option>
                <option value="Hot Water Reheat">Hot Water Reheat</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Inlet Spigot Ø (mm)
              </label>
              <input
                type="number"
                min={100}
                step={25}
                value={vavDim.inletDia}
                onChange={(e) => {
                  const nextDia = Math.max(100, Number(e.target.value) || 100);
                  const lining = Number(specs.acoustic_lining_mm ?? 25) || 0;
                  const nextSpecs: CustomSpecsRecord = {
                    ...specs,
                    inlet_dia_mm: nextDia,
                    box_width_mm: Math.max(260, Math.round((nextDia + lining * 2) * 1.25)),
                    box_height_mm: Math.max(220, Math.round(nextDia + lining * 2)),
                  };
                  onChangeSpecs(
                    nextSpecs,
                    syncDuctItemEnvelopeFromSpecs(libraryEntry, nextSpecs, settings)
                  );
                }}
                className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Airflow (CFM)
              </label>
              <input
                type="number"
                min={50}
                step={25}
                value={Number(specs.airflow_cfm ?? 650)}
                onChange={(e) =>
                  updateSpec('airflow_cfm', Math.max(50, Number(e.target.value) || 50))
                }
                className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Box Width (mm)
              </label>
              <input
                type="number"
                min={200}
                step={25}
                value={vavDim.boxW}
                onChange={(e) =>
                  updateSpec('box_width_mm', Math.max(200, Number(e.target.value) || 200))
                }
                className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Box Height (mm)
              </label>
              <input
                type="number"
                min={180}
                step={25}
                value={vavDim.boxH}
                onChange={(e) =>
                  updateSpec('box_height_mm', Math.max(180, Number(e.target.value) || 180))
                }
                className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Box Length (mm)
              </label>
              <input
                type="number"
                min={350}
                step={50}
                value={vavDim.boxL}
                onChange={(e) =>
                  updateSpec('box_length_mm', Math.max(350, Number(e.target.value) || 350))
                }
                className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Acoustic Lining
              </label>
              <select
                value={Number(specs.acoustic_lining_mm ?? 25)}
                onChange={(e) => {
                  const lining = Number(e.target.value);
                  const nextSpecs: CustomSpecsRecord = {
                    ...specs,
                    acoustic_lining_mm: lining,
                    box_width_mm: Math.max(260, Math.round((vavDim.inletDia + lining * 2) * 1.25)),
                    box_height_mm: Math.max(220, Math.round(vavDim.inletDia + lining * 2)),
                  };
                  onChangeSpecs(
                    nextSpecs,
                    syncDuctItemEnvelopeFromSpecs(libraryEntry, nextSpecs, settings)
                  );
                }}
                className="w-full px-2.5 py-1.5 font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value={0}>0 mm (Unlined)</option>
                <option value={25}>25 mm Liner</option>
                <option value={50}>50 mm Liner</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Discharge Config
              </label>
              <select
                value={String(specs.discharge_config ?? 'Rectangular Flange')}
                onChange={(e) => updateSpec('discharge_config', e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="Rectangular Flange">Rectangular Flange</option>
                <option value="Multi-Spigot Plenum">Multi-Spigot Plenum</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Unit Supply Scope
              </label>
              <select
                value={String(specs.unit_supply ?? 'Workshop Supplied')}
                onChange={(e) => updateSpec('unit_supply', e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="Workshop Supplied">Workshop Supplied</option>
                <option value="Client Free-Issue">Client Free-Issue</option>
              </select>
            </div>
          </div>
        );
      }

      case 'gooseneck': {
        const isRound = specs.shape === 'Round';
        return (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Shape
              </label>
              <select
                value={String(specs.shape ?? 'Rectangular')}
                onChange={(e) => updateSpec('shape', e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="Rectangular">Rectangular</option>
                <option value="Round">Round</option>
              </select>
            </div>

            {!isRound && (
              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Width (mm)
                </label>
                <input
                  type="number"
                  min={80}
                  step={25}
                  value={Number(specs.width_mm ?? 500)}
                  onChange={(e) => updateSpec('width_mm', Math.max(80, Number(e.target.value) || 80))}
                  className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                {isRound ? 'Diameter (mm)' : 'Height (mm)'}
              </label>
              <input
                type="number"
                min={80}
                step={25}
                value={Number(specs.height_or_dia_mm ?? 300)}
                onChange={(e) =>
                  updateSpec('height_or_dia_mm', Math.max(80, Number(e.target.value) || 80))
                }
                className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Bend Angle
              </label>
              <select
                value={Number(specs.angle_deg ?? 180)}
                onChange={(e) => updateSpec('angle_deg', Number(e.target.value) === 135 ? 135 : 180)}
                className="w-full px-2.5 py-1.5 font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value={180}>180°</option>
                <option value={135}>135°</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Throat Radius (mm)
              </label>
              <input
                type="number"
                min={100}
                step={25}
                value={Number(specs.throat_radius_mm ?? 200)}
                onChange={(e) =>
                  updateSpec('throat_radius_mm', Math.max(100, Number(e.target.value) || 100))
                }
                className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Drop Length (mm)
              </label>
              <input
                type="number"
                min={100}
                step={25}
                value={Number(specs.drop_length_mm ?? 350)}
                onChange={(e) =>
                  updateSpec('drop_length_mm', Math.max(100, Number(e.target.value) || 100))
                }
                className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Bird Mesh Screen
              </label>
              <select
                value={String(specs.bird_mesh ?? 'GI Wire Mesh')}
                onChange={(e) => updateSpec('bird_mesh', e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="None">None</option>
                <option value="GI Wire Mesh">GI Wire Mesh</option>
                <option value="SS 304 Wire Mesh">SS 304 Wire Mesh</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Base Flange
              </label>
              <select
                value={String(specs.base_flange ?? 'TDC')}
                onChange={(e) => updateSpec('base_flange', e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="TDC">TDC</option>
                <option value="Angle Iron Frame">Angle Iron Frame</option>
                <option value="Raw Edge">Raw Edge</option>
              </select>
            </div>
          </div>
        );
      }

      default: {
        const fields = libraryEntry.custom_fields ?? [];
        if (fields.length === 0) {
          return (
            <div className="grid grid-cols-3 gap-2.5 text-xs">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Width (mm)
                </label>
                <input
                  type="number"
                  min={50}
                  step={25}
                  value={Number(specs.width_mm ?? item.width1 ?? 400)}
                  onChange={(e) =>
                    updateSpec('width_mm', Math.max(50, Number(e.target.value) || 50))
                  }
                  className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Height (mm)
                </label>
                <input
                  type="number"
                  min={50}
                  step={25}
                  value={Number(specs.height_or_dia_mm ?? item.depth1 ?? 300)}
                  onChange={(e) =>
                    updateSpec('height_or_dia_mm', Math.max(50, Number(e.target.value) || 50))
                  }
                  className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Length / Depth (mm)
                </label>
                <input
                  type="number"
                  min={50}
                  step={25}
                  value={Number(specs.depth_mm ?? item.lengthOrRadius ?? 400)}
                  onChange={(e) =>
                    updateSpec('depth_mm', Math.max(50, Number(e.target.value) || 50))
                  }
                  className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
          );
        }

        return (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
            {fields.map((cf) => {
              const val = specs[cf.key] ?? cf.defaultValue ?? '';
              if (cf.type === 'boolean') {
                return (
                  <div key={cf.key} className="col-span-2 sm:col-span-3 flex items-center pt-1">
                    <label className="inline-flex items-center gap-2 cursor-pointer text-xs text-slate-700 dark:text-slate-200">
                      <input
                        type="checkbox"
                        checked={Boolean(val)}
                        onChange={(e) => updateSpec(cf.key, e.target.checked)}
                        className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-600"
                      />
                      <span>{cf.label}</span>
                    </label>
                  </div>
                );
              }
              if (cf.type === 'select' && cf.options && cf.options.length > 0) {
                return (
                  <div key={cf.key}>
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      {cf.label}
                    </label>
                    <select
                      value={String(val)}
                      onChange={(e) => updateSpec(cf.key, e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {cf.options.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              }
              return (
                <div key={cf.key}>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    {cf.label}
                    {cf.unit ? ` (${cf.unit})` : ''}
                  </label>
                  <input
                    type={cf.type === 'number' ? 'number' : 'text'}
                    value={cf.type === 'number' ? Number(val || 0) : String(val)}
                    onChange={(e) =>
                      updateSpec(
                        cf.key,
                        cf.type === 'number' ? Number(e.target.value) || 0 : e.target.value
                      )
                    }
                    className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              );
            })}
          </div>
        );
      }
    }
  };

  return (
    <div className="space-y-3">
      {/* Catalog Identity & Category Metadata */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
        <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
          {libraryEntry.code} · {formatCategoryLabel(libraryEntry.category)}
        </span>
        {specSummary && (
          <span className="font-mono tabular-nums truncate max-w-full">
            {specSummary}
          </span>
        )}
      </div>

      {/* Bought-Out / Client Free-Issue Readiness Banner */}
      {readinessLabel && (
        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-md border border-amber-300 dark:border-amber-700/70 bg-amber-50/70 dark:bg-amber-950/35 text-xs text-amber-800 dark:text-amber-300">
          <div className="inline-flex items-center gap-2 font-medium">
            <PackageCheck className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>{readinessLabel}</span>
          </div>
          <span className="text-[11px] font-mono opacity-85 shrink-0">
            Store / Procurement Check
          </span>
        </div>
      )}

      {/* Material Auto-Populated + Manual Override */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
        <div className="sm:col-span-2">
          <div className="flex items-center justify-between mb-1">
            <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Material Specification (Default: {libraryEntry.default_material})
            </label>
            {isMaterialOverridden && (
              <button
                type="button"
                onClick={() =>
                  onChangeMaterial(
                    libraryEntry.default_material,
                    inferGaugeFromMaterial(libraryEntry.default_material, settings)
                  )
                }
                className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
              >
                <RotateCcw className="w-3 h-3" />
                Reset Default
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <select
              aria-label="Material preset"
              value={MATERIAL_PRESETS.includes(activeMaterial) ? activeMaterial : '__custom__'}
              onChange={(e) => {
                if (e.target.value === '__custom__') return;
                const mat = e.target.value;
                onChangeMaterial(mat, inferGaugeFromMaterial(mat, settings));
              }}
              className="w-48 px-2 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              {MATERIAL_PRESETS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
              {!MATERIAL_PRESETS.includes(activeMaterial) && (
                <option value="__custom__">Custom Material</option>
              )}
            </select>
            <input
              type="text"
              aria-label="Material override text"
              value={activeMaterial}
              onChange={(e) => {
                const mat = e.target.value;
                onChangeMaterial(mat, inferGaugeFromMaterial(mat, settings));
              }}
              placeholder="Override material specification..."
              className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
        </div>
      </div>

      {/* Dynamic Spec Controls */}
      <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
        {renderTemplateFields()}
      </div>
    </div>
  );
};

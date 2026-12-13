import React from 'react';
import { X, RotateCcw, Check, Wrench } from 'lucide-react';
import {
  FabricationSettings,
  FlangeType,
  GaugeType,
} from '../types/duct';
import { DEFAULT_SETTINGS } from '../lib/constants';

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  settings: FabricationSettings;
  onChange: (next: FabricationSettings) => void;
  onApplyFlangeToAll: (flange: FlangeType) => void;
  onApplyGaugeToAll: (gauge: GaugeType) => void;
  onOpenMasterSettings?: () => void;
}

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  open,
  onClose,
  settings,
  onChange,
  onApplyFlangeToAll,
  onApplyGaugeToAll,
  onOpenMasterSettings,
}) => {
  if (!open) return null;

  const update = <K extends keyof FabricationSettings>(
    key: K,
    value: FabricationSettings[K]
  ) => {
    onChange({ ...settings, [key]: value });
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Fabrication Guidelines and Settings"
    >
      <div className="flex flex-col w-full max-w-lg h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Fabrication Guidelines & Settings
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Quick-select active shop presets or open Master Settings to add custom locks, flanges, and materials.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-2 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* Project Title */}
          <section className="space-y-2">
            <label
              htmlFor="proj-name"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Project / Shop Work Order
            </label>
            <input
              id="proj-name"
              type="text"
              value={settings.projectName}
              onChange={(e) => update('projectName', e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </section>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* Standard Max Duct Length */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Standard Max Duct Length
              </h3>
              <span className="text-xs font-mono tabular-nums text-blue-600 dark:text-blue-400">
                {settings.maxDuctLengthMm} mm
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Straight runs exceeding this length automatically split into standard joint blanks.
            </p>
            <div className="grid grid-cols-4 gap-2">
              {settings.standardLengthsMm.map((len) => {
                const active = settings.maxDuctLengthMm === len;
                return (
                  <button
                    key={len}
                    type="button"
                    onClick={() => update('maxDuctLengthMm', len)}
                    className={`px-3 py-2 text-xs font-mono tabular-nums font-medium rounded-md border transition-colors ${
                      active
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600'
                    }`}
                  >
                    {len} mm
                  </button>
                );
              })}
              <input
                type="number"
                min={200}
                max={5000}
                step={1}
                aria-label="Custom max duct length in mm"
                value={settings.maxDuctLengthMm}
                onChange={(e) =>
                  update('maxDuctLengthMm', Math.min(5000, Math.max(200, Number(e.target.value) || 1200)))
                }
                className="px-2.5 py-2 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </section>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* Default Flange Type */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Default Flange Type
              </h3>
              <button
                type="button"
                onClick={() => onApplyFlangeToAll(settings.defaultFlangeType)}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
              >
                <Check className="w-3.5 h-3.5" />
                Apply to all items
              </button>
            </div>
            <div className="space-y-2">
              {settings.flangeProfiles.map((spec) => {
                const active = settings.defaultFlangeType === spec.name;
                return (
                  <button
                    key={spec.id}
                    type="button"
                    onClick={() => update('defaultFlangeType', spec.name)}
                    className={`w-full text-left px-3.5 py-2.5 rounded-md border transition-colors ${
                      active
                        ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {spec.name} (+{spec.allowanceMm} mm)
                      </span>
                      <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        +{spec.allowanceMm} mm / end
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {spec.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* Longitudinal Seam Type */}
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Longitudinal Seam Type
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {settings.lockProfiles.map((spec) => {
                const active = settings.seamType === spec.name;
                return (
                  <button
                    key={spec.id}
                    type="button"
                    onClick={() => update('seamType', spec.name)}
                    className={`text-left px-3.5 py-2.5 rounded-md border transition-colors ${
                      active
                        ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {spec.name}
                    </div>
                    <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-1">
                      Pocket +{spec.femaleMm} mm · Male +{spec.maleMm} mm
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* Sheet Metal Material & Gauge */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Sheet Metal Material & Gauge
              </h3>
              <button
                type="button"
                onClick={() => onApplyGaugeToAll(settings.defaultGauge)}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
              >
                <Check className="w-3.5 h-3.5" />
                Apply to all items
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {settings.gaugeProfiles.map((spec) => {
                const active = settings.defaultGauge === spec.id;
                const kgSqM = (spec.thicknessMm * spec.densityKgM3) / 1000;
                return (
                  <button
                    key={spec.id}
                    type="button"
                    onClick={() => update('defaultGauge', spec.id)}
                    className={`text-left px-3 py-2.5 rounded-md border transition-colors ${
                      active
                        ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {spec.label}
                      </span>
                    </div>
                    <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                      {kgSqM.toFixed(2)} kg/m² · {spec.densityKgM3} kg/m³
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* Sheet Stock & Nesting Parameters */}
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Sheet Stock & CNC Kerf Parameters
            </h3>
            <div className="grid grid-cols-1 gap-2">
              {settings.sheetPresets.map((preset) => {
                const active =
                  settings.sheetWidthMm === preset.widthMm &&
                  settings.sheetLengthMm === preset.lengthMm;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      onChange({
                        ...settings,
                        sheetWidthMm: preset.widthMm,
                        sheetLengthMm: preset.lengthMm,
                      })
                    }
                    className={`text-left px-3 py-2 text-xs font-mono tabular-nums rounded-md border transition-colors ${
                      active
                        ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 text-slate-900 dark:text-slate-100 font-semibold'
                        : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-3 gap-3 pt-1">
              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  Width (mm)
                </label>
                <input
                  type="number"
                  min={200}
                  max={5000}
                  step={1}
                  value={settings.sheetWidthMm}
                  onChange={(e) =>
                    update('sheetWidthMm', Math.min(5000, Math.max(200, Number(e.target.value) || 1220)))
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  Length (mm)
                </label>
                <input
                  type="number"
                  min={200}
                  max={5000}
                  step={1}
                  value={settings.sheetLengthMm}
                  onChange={(e) =>
                    update('sheetLengthMm', Math.min(5000, Math.max(200, Number(e.target.value) || 2440)))
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  Kerf / Gap (mm)
                </label>
                <input
                  type="number"
                  min={0}
                  max={25}
                  step={0.5}
                  value={settings.partKerfMm}
                  onChange={(e) =>
                    update('partKerfMm', Math.max(0, Number(e.target.value) || 0))
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="space-y-3 pt-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Allowed Nesting Rotation
                </span>
                <select
                  aria-label="Allowed Nesting Rotation"
                  value={settings.rotationMode}
                  onChange={(e) =>
                    update('rotationMode', e.target.value as '0_180' | '0_90_180_270')
                  }
                  className="px-2.5 py-1 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="0_180">0° / 180° only</option>
                  <option value="0_90_180_270">0° / 90° / 180° / 270°</option>
                </select>
              </div>

              <div className="flex items-center justify-between">
                <label
                  htmlFor="group-gauge"
                  className="text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Group Sheets by Material Gauge
                </label>
                <input
                  id="group-gauge"
                  type="checkbox"
                  checked={settings.groupByGauge}
                  onChange={(e) => update('groupByGauge', e.target.checked)}
                  className="w-4 h-4 accent-blue-600 rounded"
                />
              </div>

              <div className="flex items-center justify-between">
                <label
                  htmlFor="slit-cuts-toggle"
                  className="text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Auto Slit Cuts at Flange / Collar Folds
                </label>
                <input
                  id="slit-cuts-toggle"
                  type="checkbox"
                  checked={settings.flangeCollarSlit?.enabled ?? true}
                  onChange={(e) =>
                    onChange({
                      ...settings,
                      flangeCollarSlit: {
                        applyToFlanges: true,
                        applyToCollars: true,
                        style: 'single-cut',
                        slotWidthMm: 4,
                        depthOffsetMm: 0,
                        shortenFoldMarkLine: true,
                        ...settings.flangeCollarSlit,
                        enabled: e.target.checked,
                      },
                    })
                  }
                  className="w-4 h-4 accent-blue-600 rounded"
                />
              </div>
            </div>
          </section>
        </div>

        <div className="flex items-center justify-between gap-2 px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
          <button
            type="button"
            onClick={() => onChange(DEFAULT_SETTINGS)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-md hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>

          <div className="flex items-center gap-2">
            {onOpenMasterSettings && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenMasterSettings();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap"
              >
                <Wrench className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                Master Settings
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

import React, { useRef, useState } from 'react';
import {
  Check,
  Download,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  Wrench,
} from 'lucide-react';
import {
  FabricationSettings,
  FittingGeometryDefaults,
  FlangeProfile,
  FlangeType,
  GaugeSpec,
  GaugeType,
  LockProfile,
  RotationMode,
  SheetStockPreset,
} from '../types/duct';
import { DEFAULT_SETTINGS } from '../lib/constants';

interface MasterSettingsTabProps {
  settings: FabricationSettings;
  itemCount: number;
  onUpdateSettings: (next: FabricationSettings) => void;
  onApplyFlangeToAll: (flange: FlangeType) => void;
  onApplyGaugeToAll: (gauge: GaugeType) => void;
  onRenameFlangeInItems?: (oldName: string, newName: string) => void;
  onRenameGaugeInItems?: (oldId: string, newId: string) => void;
}

type SettingsSectionId =
  | 'locks'
  | 'flanges'
  | 'dimensions'
  | 'materials'
  | 'nesting-cnc';

export const MasterSettingsTab: React.FC<MasterSettingsTabProps> = ({
  settings,
  itemCount,
  onUpdateSettings,
  onApplyFlangeToAll,
  onApplyGaugeToAll,
  onRenameFlangeInItems,
  onRenameGaugeInItems,
}) => {
  const [activeSection, setActiveSection] = useState<SettingsSectionId>('locks');
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Add Lock form state
  const [newLockName, setNewLockName] = useState<string>('');
  const [newLockFemale, setNewLockFemale] = useState<number>(28);
  const [newLockMale, setNewLockMale] = useState<number>(12);
  const [newLockDesc, setNewLockDesc] = useState<string>('');

  // Add Flange form state
  const [newFlangeName, setNewFlangeName] = useState<string>('');
  const [newFlangeAllow, setNewFlangeAllow] = useState<number>(40);
  const [newFlangeCorners, setNewFlangeCorners] = useState<number>(4);
  const [newFlangeDesc, setNewFlangeDesc] = useState<string>('');

  // Add Standard Length state
  const [newLengthMm, setNewLengthMm] = useState<number>(1800);

  // Add Gauge / Material form state
  const [newGaugeId, setNewGaugeId] = useState<string>('');
  const [newGaugeLabel, setNewGaugeLabel] = useState<string>('');
  const [newGaugeMaterial, setNewGaugeMaterial] = useState<string>('Stainless Steel 304');
  const [newGaugeThick, setNewGaugeThick] = useState<number>(1.5);
  const [newGaugeDensity, setNewGaugeDensity] = useState<number>(7930);

  // Add Sheet Stock Preset state
  const [newSheetLabel, setNewSheetLabel] = useState<string>('');
  const [newSheetWidth, setNewSheetWidth] = useState<number>(1220);
  const [newSheetLength, setNewSheetLength] = useState<number>(3050);

  const flashNote = (msg: string) => {
    setStatusNote(msg);
    setTimeout(() => {
      setStatusNote((cur) => (cur === msg ? null : cur));
    }, 3500);
  };

  const updateField = <K extends keyof FabricationSettings>(
    key: K,
    value: FabricationSettings[K]
  ) => {
    onUpdateSettings({ ...settings, [key]: value });
  };

  const updateFittingDefault = <K extends keyof FittingGeometryDefaults>(
    key: K,
    value: number
  ) => {
    onUpdateSettings({
      ...settings,
      fittingDefaults: {
        ...settings.fittingDefaults,
        [key]: value,
      },
    });
  };

  // --- Lock Profile Handlers ---
  const handleUpdateLock = (id: string, patch: Partial<LockProfile>) => {
    const existing = settings.lockProfiles.find((l) => l.id === id);
    if (!existing) return;
    const nextName = patch.name !== undefined ? patch.name : existing.name;
    const nextProfiles = settings.lockProfiles.map((l) =>
      l.id === id ? { ...l, ...patch } : l
    );
    const nextSeamType =
      settings.seamType === existing.name && patch.name !== undefined
        ? nextName
        : settings.seamType;
    onUpdateSettings({
      ...settings,
      seamType: nextSeamType,
      lockProfiles: nextProfiles,
    });
  };

  const handleAddLock = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newLockName.trim();
    if (!cleanName) return;
    if (
      settings.lockProfiles.some(
        (l) => l.name.toLowerCase() === cleanName.toLowerCase()
      )
    ) {
      flashNote(`Lock profile "${cleanName}" already exists.`);
      return;
    }
    const created: LockProfile = {
      id: `lock-${Date.now()}`,
      name: cleanName,
      femaleMm: Math.max(0, Number(newLockFemale) || 0),
      maleMm: Math.max(0, Number(newLockMale) || 0),
      description:
        newLockDesc.trim() ||
        `Custom longitudinal lock (+${newLockFemale} mm female / +${newLockMale} mm male).`,
    };
    onUpdateSettings({
      ...settings,
      lockProfiles: [...settings.lockProfiles, created],
    });
    setNewLockName('');
    setNewLockDesc('');
    flashNote(`Added lock profile "${cleanName}".`);
  };

  const handleDeleteLock = (id: string) => {
    if (settings.lockProfiles.length <= 1) return;
    const target = settings.lockProfiles.find((l) => l.id === id);
    const remaining = settings.lockProfiles.filter((l) => l.id !== id);
    const nextSeam =
      target && settings.seamType === target.name ? remaining[0].name : settings.seamType;
    onUpdateSettings({
      ...settings,
      seamType: nextSeam,
      lockProfiles: remaining,
    });
  };

  // --- Flange Profile Handlers ---
  const handleUpdateFlange = (id: string, patch: Partial<FlangeProfile>) => {
    const existing = settings.flangeProfiles.find((f) => f.id === id);
    if (!existing) return;
    const nextProfiles = settings.flangeProfiles.map((f) =>
      f.id === id ? { ...f, ...patch } : f
    );
    const nextDefault =
      settings.defaultFlangeType === existing.name && patch.name !== undefined
        ? patch.name
        : settings.defaultFlangeType;
    onUpdateSettings({
      ...settings,
      defaultFlangeType: nextDefault,
      flangeProfiles: nextProfiles,
    });
    if (patch.name !== undefined && patch.name !== existing.name) {
      onRenameFlangeInItems?.(existing.name, patch.name);
    }
  };

  const handleAddFlange = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newFlangeName.trim();
    if (!cleanName) return;
    if (
      settings.flangeProfiles.some(
        (f) => f.name.toLowerCase() === cleanName.toLowerCase()
      )
    ) {
      flashNote(`Flange profile "${cleanName}" already exists.`);
      return;
    }
    const created: FlangeProfile = {
      id: `flange-${Date.now()}`,
      name: cleanName,
      allowanceMm: Math.max(0, Number(newFlangeAllow) || 0),
      cornersPerEnd: Math.max(0, Math.round(Number(newFlangeCorners) || 0)),
      description:
        newFlangeDesc.trim() ||
        `Custom transverse joint (+${newFlangeAllow} mm end allowance, ${newFlangeCorners} corners/end).`,
    };
    onUpdateSettings({
      ...settings,
      flangeProfiles: [...settings.flangeProfiles, created],
    });
    setNewFlangeName('');
    setNewFlangeDesc('');
    flashNote(`Added flange profile "${cleanName}".`);
  };

  const handleDeleteFlange = (id: string) => {
    if (settings.flangeProfiles.length <= 1) return;
    const target = settings.flangeProfiles.find((f) => f.id === id);
    const remaining = settings.flangeProfiles.filter((f) => f.id !== id);
    const nextDefault =
      target && settings.defaultFlangeType === target.name
        ? remaining[0].name
        : settings.defaultFlangeType;
    onUpdateSettings({
      ...settings,
      defaultFlangeType: nextDefault,
      flangeProfiles: remaining,
    });
    if (target) {
      onRenameFlangeInItems?.(target.name, nextDefault);
    }
  };

  // --- Standard Duct Lengths ---
  const handleAddLength = (e: React.FormEvent) => {
    e.preventDefault();
    const val = Math.round(Number(newLengthMm) || 0);
    if (val < 300 || val > 5000) {
      flashNote('Standard duct length must be between 300 mm and 5000 mm.');
      return;
    }
    if (settings.standardLengthsMm.includes(val)) {
      updateField('maxDuctLengthMm', val);
      return;
    }
    const sorted = [...settings.standardLengthsMm, val].sort((a, b) => a - b);
    onUpdateSettings({
      ...settings,
      standardLengthsMm: sorted,
      maxDuctLengthMm: val,
    });
    flashNote(`Added ${val} mm standard duct length.`);
  };

  const handleDeleteLength = (len: number) => {
    if (settings.standardLengthsMm.length <= 1) return;
    const remaining = settings.standardLengthsMm.filter((l) => l !== len);
    const nextActive =
      settings.maxDuctLengthMm === len ? remaining[0] : settings.maxDuctLengthMm;
    onUpdateSettings({
      ...settings,
      standardLengthsMm: remaining,
      maxDuctLengthMm: nextActive,
    });
  };

  // --- Gauge / Material Profile Handlers ---
  const handleUpdateGauge = (id: string, patch: Partial<GaugeSpec>) => {
    const existing = settings.gaugeProfiles.find((g) => g.id === id);
    if (!existing) return;
    const nextId = patch.id !== undefined ? patch.id.trim() || existing.id : existing.id;
    const nextThick =
      patch.thicknessMm !== undefined
        ? Math.max(0.1, patch.thicknessMm)
        : existing.thicknessMm;
    const nextDensity =
      patch.densityKgM3 !== undefined
        ? Math.max(500, patch.densityKgM3)
        : existing.densityKgM3;
    const nextKgPerSqM = Number(((nextThick * nextDensity) / 1000).toFixed(4));

    const nextProfiles = settings.gaugeProfiles.map((g) =>
      g.id === id
        ? {
            ...g,
            ...patch,
            id: nextId,
            thicknessMm: nextThick,
            densityKgM3: nextDensity,
            kgPerSqM: nextKgPerSqM,
          }
        : g
    );
    const nextDefault =
      settings.defaultGauge === id && patch.id !== undefined
        ? nextId
        : settings.defaultGauge;

    onUpdateSettings({
      ...settings,
      defaultGauge: nextDefault,
      gaugeProfiles: nextProfiles,
    });
    if (patch.id !== undefined && nextId !== id) {
      onRenameGaugeInItems?.(id, nextId);
    }
  };

  const handleAddGauge = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = newGaugeId.trim();
    if (!cleanId) return;
    if (
      settings.gaugeProfiles.some(
        (g) => g.id.toLowerCase() === cleanId.toLowerCase()
      )
    ) {
      flashNote(`Material/gauge code "${cleanId}" already exists.`);
      return;
    }
    const thick = Math.max(0.1, Number(newGaugeThick) || 0.8);
    const density = Math.max(500, Number(newGaugeDensity) || 7850);
    const created: GaugeSpec = {
      id: cleanId,
      label: newGaugeLabel.trim() || `${cleanId} (${thick} mm)`,
      material: newGaugeMaterial.trim() || 'Sheet Metal',
      thicknessMm: thick,
      densityKgM3: density,
      kgPerSqM: Number(((thick * density) / 1000).toFixed(4)),
    };
    onUpdateSettings({
      ...settings,
      gaugeProfiles: [...settings.gaugeProfiles, created],
    });
    setNewGaugeId('');
    setNewGaugeLabel('');
    flashNote(`Added material profile "${created.label}".`);
  };

  const handleDeleteGauge = (id: string) => {
    if (settings.gaugeProfiles.length <= 1) return;
    const remaining = settings.gaugeProfiles.filter((g) => g.id !== id);
    const nextDefault =
      settings.defaultGauge === id ? remaining[0].id : settings.defaultGauge;
    onUpdateSettings({
      ...settings,
      defaultGauge: nextDefault,
      gaugeProfiles: remaining,
    });
    onRenameGaugeInItems?.(id, nextDefault);
  };

  // --- Sheet Stock Preset Handlers ---
  const handleUpdateSheetPreset = (id: string, patch: Partial<SheetStockPreset>) => {
    const next = settings.sheetPresets.map((s) =>
      s.id === id ? { ...s, ...patch } : s
    );
    updateField('sheetPresets', next);
  };

  const handleAddSheetPreset = (e: React.FormEvent) => {
    e.preventDefault();
    const w = Math.max(500, Math.round(Number(newSheetWidth) || 1220));
    const l = Math.max(800, Math.round(Number(newSheetLength) || 2440));
    const label = newSheetLabel.trim() || `${w} × ${l} mm (Custom)`;
    const created: SheetStockPreset = {
      id: `sheet-${Date.now()}`,
      label,
      widthMm: w,
      lengthMm: l,
    };
    onUpdateSettings({
      ...settings,
      sheetPresets: [...settings.sheetPresets, created],
      sheetWidthMm: w,
      sheetLengthMm: l,
    });
    setNewSheetLabel('');
    flashNote(`Added sheet stock preset "${label}" and set active.`);
  };

  const handleDeleteSheetPreset = (id: string) => {
    if (settings.sheetPresets.length <= 1) return;
    updateField(
      'sheetPresets',
      settings.sheetPresets.filter((s) => s.id !== id)
    );
  };

  // --- JSON Export / Import ---
  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(settings, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `imfab-master-settings.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    flashNote('Exported Master Settings JSON.');
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<FabricationSettings>;
      const merged: FabricationSettings = {
        ...DEFAULT_SETTINGS,
        ...parsed,
        standardLengthsMm:
          Array.isArray(parsed.standardLengthsMm) && parsed.standardLengthsMm.length > 0
            ? parsed.standardLengthsMm
            : DEFAULT_SETTINGS.standardLengthsMm,
        flangeProfiles:
          Array.isArray(parsed.flangeProfiles) && parsed.flangeProfiles.length > 0
            ? parsed.flangeProfiles
            : DEFAULT_SETTINGS.flangeProfiles,
        lockProfiles:
          Array.isArray(parsed.lockProfiles) && parsed.lockProfiles.length > 0
            ? parsed.lockProfiles
            : DEFAULT_SETTINGS.lockProfiles,
        gaugeProfiles:
          Array.isArray(parsed.gaugeProfiles) && parsed.gaugeProfiles.length > 0
            ? parsed.gaugeProfiles
            : DEFAULT_SETTINGS.gaugeProfiles,
        sheetPresets:
          Array.isArray(parsed.sheetPresets) && parsed.sheetPresets.length > 0
            ? parsed.sheetPresets
            : DEFAULT_SETTINGS.sheetPresets,
        fittingDefaults: {
          ...DEFAULT_SETTINGS.fittingDefaults,
          ...(parsed.fittingDefaults ?? {}),
        },
      };
      onUpdateSettings(merged);
      flashNote(`Imported settings from ${file.name}.`);
    } catch {
      flashNote('Invalid settings JSON file.');
    } finally {
      e.target.value = '';
    }
  };

  const SECTIONS: { id: SettingsSectionId; label: string; meta: string }[] = [
    {
      id: 'locks',
      label: 'Longitudinal Locks',
      meta: `${settings.lockProfiles.length} · ${settings.seamType}`,
    },
    {
      id: 'flanges',
      label: 'Transverse Flanges',
      meta: `${settings.flangeProfiles.length} · ${settings.defaultFlangeType}`,
    },
    {
      id: 'dimensions',
      label: 'Lengths & Fitting Dimensions',
      meta: `${settings.maxDuctLengthMm} mm max`,
    },
    {
      id: 'materials',
      label: 'Materials & Gauges',
      meta: `${settings.gaugeProfiles.length} · ${settings.defaultGauge}`,
    },
    {
      id: 'nesting-cnc',
      label: 'Sheet Stock & CNC Defaults',
      meta: `${settings.sheetWidthMm}×${settings.sheetLengthMm}`,
    },
  ];

  return (
    <div className="space-y-5">
      {/* Master Header & Global Settings Actions */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Wrench className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Master Fabrication Standards & Parameter Library
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Customize or add shop locks, flange joints, standard duct lengths, fitting geometry allowances, sheet materials, and CNC defaults. All flat patterns, nesting, DXF layers, and BOM weights update live.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={(e) => void handleImportJson(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              Import JSON
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Export JSON
            </button>
            <button
              type="button"
              onClick={() => {
                onUpdateSettings(DEFAULT_SETTINGS);
                flashNote('Restored factory fabrication defaults.');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 dark:text-red-400 border border-red-200 dark:border-red-900/60 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset All Defaults
            </button>
          </div>
        </div>

        <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-5">
            <label
              htmlFor="master-project-name"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              Project / Shop Work Order Title
            </label>
            <input
              id="master-project-name"
              type="text"
              value={settings.projectName}
              onChange={(e) => updateField('projectName', e.target.value)}
              className="w-full px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="md:col-span-7 flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            <div>
              Active Standards: {settings.maxDuctLengthMm} mm max · {settings.seamType} ·{' '}
              {settings.defaultFlangeType} · {settings.defaultGauge}
            </div>
            {statusNote && (
              <span className="font-sans font-medium text-blue-600 dark:text-blue-400">
                {statusNote}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Section Navigation + Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Section Index */}
        <aside className="lg:col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
          {SECTIONS.map((sec, idx) => {
            const isActive = activeSection === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => setActiveSection(sec.id)}
                className={`w-full text-left px-4 py-3 transition-colors ${
                  isActive
                    ? 'bg-blue-50/80 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-700 dark:text-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">
                    0{idx + 1}. {sec.label}
                  </span>
                  {isActive && (
                    <span className="w-1.5 h-1.5 bg-blue-600 dark:bg-blue-400 shrink-0" />
                  )}
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  {sec.meta}
                </div>
              </button>
            );
          })}
        </aside>

        {/* Right Editable Parameter Workbench */}
        <div className="lg:col-span-9 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-6">
          {/* 01. LONGITUDINAL LOCKS & SEAMS */}
          {activeSection === 'locks' && (
            <div className="space-y-5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Longitudinal Locks & Seam Allowances
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Edit female pocket and male mating tab allowances in millimeters, or add custom shop lock seams (e.g. Acme Lock, Standing Seam, Welded Lap).
                </p>
              </div>

              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 px-3">Default</th>
                      <th className="py-2.5 px-3">Lock / Seam Name</th>
                      <th className="py-2.5 px-3 text-right">Female Pocket (mm)</th>
                      <th className="py-2.5 px-3 text-right">Male Tab (mm)</th>
                      <th className="py-2.5 px-3">Shop Notes</th>
                      <th className="py-2.5 px-3 text-right">Remove</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {settings.lockProfiles.map((lock) => {
                      const isDefault = settings.seamType === lock.name;
                      return (
                        <tr key={lock.id} className={isDefault ? 'bg-blue-50/40 dark:bg-blue-950/20' : ''}>
                          <td className="py-2 px-3">
                            <button
                              type="button"
                              onClick={() => updateField('seamType', lock.name)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap ${
                                isDefault
                                  ? 'bg-blue-600 text-white border-blue-600'
                                  : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-blue-500'
                              }`}
                            >
                              {isDefault && <Check className="w-3 h-3" />}
                              {isDefault ? 'Active' : 'Set Active'}
                            </button>
                          </td>
                          <td className="py-2 px-3">
                            <input
                              type="text"
                              value={lock.name}
                              aria-label={`Lock name ${lock.name}`}
                              onChange={(e) => handleUpdateLock(lock.id, { name: e.target.value })}
                              className="w-40 px-2 py-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                            />
                          </td>
                          <td className="py-2 px-3 text-right">
                            <input
                              type="number"
                              min={0}
                              max={80}
                              step={0.5}
                              value={lock.femaleMm}
                              aria-label={`Female pocket mm for ${lock.name}`}
                              onChange={(e) =>
                                handleUpdateLock(lock.id, {
                                  femaleMm: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className="w-20 px-2 py-1 text-right font-mono tabular-nums rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                          </td>
                          <td className="py-2 px-3 text-right">
                            <input
                              type="number"
                              min={0}
                              max={80}
                              step={0.5}
                              value={lock.maleMm}
                              aria-label={`Male tab mm for ${lock.name}`}
                              onChange={(e) =>
                                handleUpdateLock(lock.id, {
                                  maleMm: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className="w-20 px-2 py-1 text-right font-mono tabular-nums rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                          </td>
                          <td className="py-2 px-3">
                            <input
                              type="text"
                              value={lock.description}
                              aria-label={`Description for ${lock.name}`}
                              onChange={(e) =>
                                handleUpdateLock(lock.id, { description: e.target.value })
                              }
                              className="w-full min-w-44 px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300"
                            />
                          </td>
                          <td className="py-2 px-3 text-right">
                            <button
                              type="button"
                              disabled={settings.lockProfiles.length <= 1}
                              onClick={() => handleDeleteLock(lock.id)}
                              title="Delete lock profile"
                              className="p-1.5 rounded text-slate-400 hover:text-red-600 disabled:opacity-30 hover:bg-red-50 dark:hover:bg-red-950/40"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Add New Lock Profile Form */}
              <form
                onSubmit={handleAddLock}
                className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3"
              >
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Add Custom Longitudinal Lock
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Lock Name
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Grooved Seam"
                      value={newLockName}
                      onChange={(e) => setNewLockName(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Female (mm)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={80}
                      step={0.5}
                      value={newLockFemale}
                      onChange={(e) => setNewLockFemale(Number(e.target.value) || 0)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Male (mm)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={80}
                      step={0.5}
                      value={newLockMale}
                      onChange={(e) => setNewLockMale(Number(e.target.value) || 0)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Notes
                    </label>
                    <input
                      type="text"
                      placeholder="Allowance notes"
                      value={newLockDesc}
                      onChange={(e) => setNewLockDesc(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <button
                      type="submit"
                      disabled={!newLockName.trim()}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-40 rounded-md transition-colors whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Lock
                    </button>
                  </div>
                </div>
              </form>
            </div>
          )}

          {/* 02. TRANSVERSE FLANGES & CONNECTIONS */}
          {activeSection === 'flanges' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Transverse Flange & Joint Connections
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Configure end-turn allowances applied to both ends of unfolded ductwork blanks (e.g. TDC/TDF, J-Flange, Companion Angle, Slip & Drive).
                  </p>
                </div>
                <button
                  type="button"
                  disabled={itemCount === 0}
                  onClick={() => {
                    onApplyFlangeToAll(settings.defaultFlangeType);
                    flashNote(
                      `Applied "${settings.defaultFlangeType}" to all ${itemCount} cutting list items.`
                    );
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-900/60 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <Check className="w-3.5 h-3.5" />
                  Apply Default Flange to All Items ({itemCount})
                </button>
              </div>

              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 px-3">Default</th>
                      <th className="py-2.5 px-3">Flange / Joint Name</th>
                      <th className="py-2.5 px-3 text-right">Allowance / End (mm)</th>
                      <th className="py-2.5 px-3 text-right">Corners / End</th>
                      <th className="py-2.5 px-3">Description</th>
                      <th className="py-2.5 px-3 text-right">Remove</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {settings.flangeProfiles.map((fl) => {
                      const isDefault = settings.defaultFlangeType === fl.name;
                      return (
                        <tr key={fl.id} className={isDefault ? 'bg-blue-50/40 dark:bg-blue-950/20' : ''}>
                          <td className="py-2 px-3">
                            <button
                              type="button"
                              onClick={() => updateField('defaultFlangeType', fl.name)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap ${
                                isDefault
                                  ? 'bg-blue-600 text-white border-blue-600'
                                  : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-blue-500'
                              }`}
                            >
                              {isDefault && <Check className="w-3 h-3" />}
                              {isDefault ? 'Default' : 'Set Default'}
                            </button>
                          </td>
                          <td className="py-2 px-3">
                            <input
                              type="text"
                              value={fl.name}
                              aria-label={`Flange name ${fl.name}`}
                              onChange={(e) => handleUpdateFlange(fl.id, { name: e.target.value })}
                              className="w-36 px-2 py-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                            />
                          </td>
                          <td className="py-2 px-3 text-right">
                            <input
                              type="number"
                              min={0}
                              max={120}
                              step={1}
                              value={fl.allowanceMm}
                              aria-label={`Allowance mm for ${fl.name}`}
                              onChange={(e) =>
                                handleUpdateFlange(fl.id, {
                                  allowanceMm: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className="w-20 px-2 py-1 text-right font-mono tabular-nums rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                          </td>
                          <td className="py-2 px-3 text-right">
                            <input
                              type="number"
                              min={0}
                              max={16}
                              step={1}
                              value={fl.cornersPerEnd ?? 0}
                              aria-label={`Corners per end for ${fl.name}`}
                              onChange={(e) =>
                                handleUpdateFlange(fl.id, {
                                  cornersPerEnd: Math.max(0, Math.round(Number(e.target.value) || 0)),
                                })
                              }
                              className="w-16 px-2 py-1 text-right font-mono tabular-nums rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                          </td>
                          <td className="py-2 px-3">
                            <input
                              type="text"
                              value={fl.description}
                              aria-label={`Description for ${fl.name}`}
                              onChange={(e) =>
                                handleUpdateFlange(fl.id, { description: e.target.value })
                              }
                              className="w-full min-w-44 px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300"
                            />
                          </td>
                          <td className="py-2 px-3 text-right">
                            <button
                              type="button"
                              disabled={settings.flangeProfiles.length <= 1}
                              onClick={() => handleDeleteFlange(fl.id)}
                              title="Delete flange profile"
                              className="p-1.5 rounded text-slate-400 hover:text-red-600 disabled:opacity-30 hover:bg-red-50 dark:hover:bg-red-950/40"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <form
                onSubmit={handleAddFlange}
                className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3"
              >
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Add Custom Flange / End Connection
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Flange Name
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. TDF-40 Heavy"
                      value={newFlangeName}
                      onChange={(e) => setNewFlangeName(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Allow (mm)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={120}
                      step={1}
                      value={newFlangeAllow}
                      onChange={(e) => setNewFlangeAllow(Number(e.target.value) || 0)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Corners/End
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={16}
                      step={1}
                      value={newFlangeCorners}
                      onChange={(e) => setNewFlangeCorners(Number(e.target.value) || 0)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Description
                    </label>
                    <input
                      type="text"
                      placeholder="Flange specification"
                      value={newFlangeDesc}
                      onChange={(e) => setNewFlangeDesc(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <button
                      type="submit"
                      disabled={!newFlangeName.trim()}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-40 rounded-md transition-colors whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Flange
                    </button>
                  </div>
                </div>
              </form>
            </div>
          )}

          {/* 03. STANDARD DUCT LENGTHS & FITTING GEOMETRY DIMENSIONS */}
          {activeSection === 'dimensions' && (
            <div className="space-y-6">
              <div className="space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Standard Duct Lengths & Auto-Split Rule
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Manage shop standard straight joint lengths. Straight runs longer than the active Max Duct Length automatically split during Drawing Takeoff and Flat-Pattern unfolding.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {settings.standardLengthsMm.map((len) => {
                    const isActive = settings.maxDuctLengthMm === len;
                    return (
                      <div
                        key={len}
                        className={`inline-flex items-center rounded-md border overflow-hidden ${
                          isActive
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => updateField('maxDuctLengthMm', len)}
                          className="px-3 py-1.5 text-xs font-mono tabular-nums font-medium"
                        >
                          {len} mm
                        </button>
                        {settings.standardLengthsMm.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleDeleteLength(len)}
                            aria-label={`Remove ${len} mm preset`}
                            className={`px-2 py-1.5 text-xs border-l ${
                              isActive
                                ? 'border-blue-500 hover:bg-blue-700 text-white'
                                : 'border-slate-200 dark:border-slate-800 text-slate-400 hover:text-red-600'
                            }`}
                          >
                            ×
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Active Max Straight Joint Length (mm)
                    </label>
                    <input
                      type="number"
                      min={200}
                      max={5000}
                      step={1}
                      value={settings.maxDuctLengthMm}
                      onChange={(e) =>
                        updateField(
                          'maxDuctLengthMm',
                          Math.min(5000, Math.max(200, Number(e.target.value) || 1200))
                        )
                      }
                      className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>

                  <form onSubmit={handleAddLength} className="flex items-end gap-2">
                    <div className="flex-1">
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Add Standard Length Preset (mm)
                      </label>
                      <input
                        type="number"
                        min={200}
                        max={5000}
                        step={1}
                        value={newLengthMm}
                        onChange={(e) =>
                          setNewLengthMm(Math.min(5000, Math.max(200, Number(e.target.value) || 1200)))
                        }
                        className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Length
                    </button>
                  </form>
                </div>
              </div>

              <hr className="border-slate-200 dark:border-slate-800" />

              {/* Fitting Geometry & Dimension Allowances */}
              <div className="space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Fitting Geometry & Default Allowances
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Control default fitting collars, elbow throat radii, end cap fold hems, offset angles, and flange corner notches used in 2D pattern unfolding.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Elbow / Square Collar Extension (mm)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={5000}
                      step={1}
                      value={settings.fittingDefaults.straightCollarMm}
                      onChange={(e) =>
                        updateFittingDefault(
                          'straightCollarMm',
                          Math.min(5000, Math.max(0, Number(e.target.value) || 0))
                        )
                      }
                      className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Default Elbow Throat Radius (mm)
                    </label>
                    <input
                      type="number"
                      min={25}
                      max={5000}
                      step={1}
                      value={settings.fittingDefaults.elbowThroatRadiusMm}
                      onChange={(e) =>
                        updateFittingDefault(
                          'elbowThroatRadiusMm',
                          Math.min(5000, Math.max(25, Number(e.target.value) || 250))
                        )
                      }
                      className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Default End Cap Fold Hem (mm)
                    </label>
                    <input
                      type="number"
                      min={10}
                      max={5000}
                      step={1}
                      value={settings.fittingDefaults.endCapHemMm}
                      onChange={(e) =>
                        updateFittingDefault(
                          'endCapHemMm',
                          Math.min(5000, Math.max(10, Number(e.target.value) || 35))
                        )
                      }
                      className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Default Offset Dimension (mm)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={5000}
                      step={1}
                      value={settings.fittingDefaults.offsetDefaultMm ?? 250}
                      onChange={(e) =>
                        updateFittingDefault(
                          'offsetDefaultMm',
                          Math.min(5000, Math.max(0, Number(e.target.value) || 0))
                        )
                      }
                      className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Corner Notch Relief (mm)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={40}
                      step={1}
                      value={settings.fittingDefaults.cornerNotchMm}
                      onChange={(e) =>
                        updateFittingDefault(
                          'cornerNotchMm',
                          Math.max(0, Number(e.target.value) || 0)
                        )
                      }
                      className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 04. SHEET METAL MATERIALS & GAUGES */}
          {activeSection === 'materials' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Sheet Metal Materials & Gauge Library
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Edit thickness and density for galvanized iron or add custom grades like Stainless Steel 304, Aluminum 5052, or heavy-gauge 16G GI.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={itemCount === 0}
                  onClick={() => {
                    onApplyGaugeToAll(settings.defaultGauge);
                    flashNote(
                      `Applied gauge "${settings.defaultGauge}" to all ${itemCount} cutting list items.`
                    );
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-900/60 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <Check className="w-3.5 h-3.5" />
                  Apply Default Gauge to All Items ({itemCount})
                </button>
              </div>

              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 px-3">Default</th>
                      <th className="py-2.5 px-3">Code</th>
                      <th className="py-2.5 px-3">Display Label</th>
                      <th className="py-2.5 px-3">Material Grade</th>
                      <th className="py-2.5 px-3 text-right">Thick (mm)</th>
                      <th className="py-2.5 px-3 text-right">Density (kg/m³)</th>
                      <th className="py-2.5 px-3 text-right">kg/m²</th>
                      <th className="py-2.5 px-3 text-right">Remove</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {settings.gaugeProfiles.map((g) => {
                      const isDefault = settings.defaultGauge === g.id;
                      const kgPerSqM = (g.thicknessMm * g.densityKgM3) / 1000;
                      return (
                        <tr key={g.id} className={isDefault ? 'bg-blue-50/40 dark:bg-blue-950/20' : ''}>
                          <td className="py-2 px-3">
                            <button
                              type="button"
                              onClick={() => updateField('defaultGauge', g.id)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap ${
                                isDefault
                                  ? 'bg-blue-600 text-white border-blue-600'
                                  : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-blue-500'
                              }`}
                            >
                              {isDefault && <Check className="w-3 h-3" />}
                              {isDefault ? 'Default' : 'Set Default'}
                            </button>
                          </td>
                          <td className="py-2 px-3">
                            <input
                              type="text"
                              value={g.id}
                              aria-label={`Gauge code ${g.id}`}
                              onChange={(e) => handleUpdateGauge(g.id, { id: e.target.value })}
                              className="w-20 px-2 py-1 font-mono text-xs font-semibold rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                          </td>
                          <td className="py-2 px-3">
                            <input
                              type="text"
                              value={g.label}
                              aria-label={`Display label for ${g.id}`}
                              onChange={(e) => handleUpdateGauge(g.id, { label: e.target.value })}
                              className="w-36 px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                          </td>
                          <td className="py-2 px-3">
                            <input
                              type="text"
                              value={g.material}
                              aria-label={`Material for ${g.id}`}
                              onChange={(e) =>
                                handleUpdateGauge(g.id, { material: e.target.value })
                              }
                              className="w-40 px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                          </td>
                          <td className="py-2 px-3 text-right">
                            <input
                              type="number"
                              min={0.2}
                              max={12}
                              step={0.1}
                              value={g.thicknessMm}
                              aria-label={`Thickness mm for ${g.id}`}
                              onChange={(e) =>
                                handleUpdateGauge(g.id, {
                                  thicknessMm: Math.max(0.2, Number(e.target.value) || 0.6),
                                })
                              }
                              className="w-18 px-2 py-1 text-right font-mono tabular-nums rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                          </td>
                          <td className="py-2 px-3 text-right">
                            <input
                              type="number"
                              min={1000}
                              max={15000}
                              step={10}
                              value={g.densityKgM3}
                              aria-label={`Density kg/m3 for ${g.id}`}
                              onChange={(e) =>
                                handleUpdateGauge(g.id, {
                                  densityKgM3: Math.max(1000, Number(e.target.value) || 7850),
                                })
                              }
                              className="w-20 px-2 py-1 text-right font-mono tabular-nums rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {kgPerSqM.toFixed(2)}
                          </td>
                          <td className="py-2 px-3 text-right">
                            <button
                              type="button"
                              disabled={settings.gaugeProfiles.length <= 1}
                              onClick={() => handleDeleteGauge(g.id)}
                              title="Delete gauge profile"
                              className="p-1.5 rounded text-slate-400 hover:text-red-600 disabled:opacity-30 hover:bg-red-50 dark:hover:bg-red-950/40"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Add Custom Gauge / Material */}
              <form
                onSubmit={handleAddGauge}
                className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3"
              >
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Add Custom Gauge / Sheet Metal Grade
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Code
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. SS304"
                      value={newGaugeId}
                      onChange={(e) => setNewGaugeId(e.target.value)}
                      className="w-full px-2.5 py-1.5 font-mono text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Display Label
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. SS 304 (1.5 mm)"
                      value={newGaugeLabel}
                      onChange={(e) => setNewGaugeLabel(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Material Grade
                    </label>
                    <input
                      type="text"
                      value={newGaugeMaterial}
                      onChange={(e) => setNewGaugeMaterial(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div className="sm:col-span-1">
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      mm
                    </label>
                    <input
                      type="number"
                      min={0.2}
                      max={12}
                      step={0.1}
                      value={newGaugeThick}
                      onChange={(e) => setNewGaugeThick(Number(e.target.value) || 1.0)}
                      className="w-full px-2 py-1.5 font-mono tabular-nums text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div className="sm:col-span-1">
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      kg/m³
                    </label>
                    <input
                      type="number"
                      min={1000}
                      max={15000}
                      step={10}
                      value={newGaugeDensity}
                      onChange={(e) => setNewGaugeDensity(Number(e.target.value) || 7850)}
                      className="w-full px-2 py-1.5 font-mono tabular-nums text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <button
                      type="submit"
                      disabled={!newGaugeId.trim()}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-40 rounded-md transition-colors whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Material
                    </button>
                  </div>
                </div>
              </form>
            </div>
          )}

          {/* 05. SHEET STOCK LIBRARY, NESTING & CNC DEFAULTS */}
          {activeSection === 'nesting-cnc' && (
            <div className="space-y-6">
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Sheet Stock Presets & Nesting Defaults
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Define standard sheet stock formats available in Sheet Nesting, along with default kerf, edge trim margin, rotation rule, and gauge grouping.
                  </p>
                </div>

                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 px-3">Active</th>
                        <th className="py-2.5 px-3">Stock Label</th>
                        <th className="py-2.5 px-3 text-right">Width (mm)</th>
                        <th className="py-2.5 px-3 text-right">Length (mm)</th>
                        <th className="py-2.5 px-3 text-right">Remove</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {settings.sheetPresets.map((preset) => {
                        const isActive =
                          settings.sheetWidthMm === preset.widthMm &&
                          settings.sheetLengthMm === preset.lengthMm;
                        return (
                          <tr key={preset.id} className={isActive ? 'bg-blue-50/40 dark:bg-blue-950/20' : ''}>
                            <td className="py-2 px-3">
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateSettings({
                                    ...settings,
                                    sheetWidthMm: preset.widthMm,
                                    sheetLengthMm: preset.lengthMm,
                                  })
                                }
                                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap ${
                                  isActive
                                    ? 'bg-blue-600 text-white border-blue-600'
                                    : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-blue-500'
                                }`}
                              >
                                {isActive && <Check className="w-3 h-3" />}
                                {isActive ? 'Active' : 'Use Stock'}
                              </button>
                            </td>
                            <td className="py-2 px-3">
                              <input
                                type="text"
                                value={preset.label}
                                onChange={(e) =>
                                  handleUpdateSheetPreset(preset.id, { label: e.target.value })
                                }
                                className="w-full min-w-44 px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                              />
                            </td>
                            <td className="py-2 px-3 text-right">
                              <input
                                type="number"
                                min={200}
                                max={5000}
                                step={1}
                                value={preset.widthMm}
                                onChange={(e) =>
                                  handleUpdateSheetPreset(preset.id, {
                                    widthMm: Math.min(5000, Math.max(200, Number(e.target.value) || 1220)),
                                  })
                                }
                                className="w-24 px-2 py-1 text-right font-mono tabular-nums rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                              />
                            </td>
                            <td className="py-2 px-3 text-right">
                              <input
                                type="number"
                                min={200}
                                max={5000}
                                step={1}
                                value={preset.lengthMm}
                                onChange={(e) =>
                                  handleUpdateSheetPreset(preset.id, {
                                    lengthMm: Math.min(5000, Math.max(200, Number(e.target.value) || 2440)),
                                  })
                                }
                                className="w-24 px-2 py-1 text-right font-mono tabular-nums rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                              />
                            </td>
                            <td className="py-2 px-3 text-right">
                              <button
                                type="button"
                                disabled={settings.sheetPresets.length <= 1}
                                onClick={() => handleDeleteSheetPreset(preset.id)}
                                title="Delete sheet stock preset"
                                className="p-1.5 rounded text-slate-400 hover:text-red-600 disabled:opacity-30 hover:bg-red-50 dark:hover:bg-red-950/40"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Add Sheet Stock Preset */}
                <form
                  onSubmit={handleAddSheetPreset}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
                >
                  <div className="sm:col-span-5">
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      New Sheet Stock Label
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. 1220 × 3050 mm (4′ × 10′)"
                      value={newSheetLabel}
                      onChange={(e) => setNewSheetLabel(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Width (mm)
                    </label>
                    <input
                      type="number"
                      min={200}
                      max={5000}
                      step={1}
                      value={newSheetWidth}
                      onChange={(e) =>
                        setNewSheetWidth(Math.min(5000, Math.max(200, Number(e.target.value) || 1220)))
                      }
                      className="w-full px-2.5 py-1.5 font-mono tabular-nums text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Length (mm)
                    </label>
                    <input
                      type="number"
                      min={200}
                      max={5000}
                      step={1}
                      value={newSheetLength}
                      onChange={(e) =>
                        setNewSheetLength(Math.min(5000, Math.max(200, Number(e.target.value) || 2440)))
                      }
                      className="w-full px-2.5 py-1.5 font-mono tabular-nums text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <button
                      type="submit"
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Stock Sheet
                    </button>
                  </div>
                </form>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Cutting Kerf Gap (mm)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={25}
                      step={0.5}
                      value={settings.partKerfMm}
                      onChange={(e) =>
                        updateField('partKerfMm', Math.max(0, Number(e.target.value) || 0))
                      }
                      className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Sheet Edge Margin (mm)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={1}
                      value={settings.sheetMarginMm}
                      onChange={(e) =>
                        updateField('sheetMarginMm', Math.max(0, Number(e.target.value) || 0))
                      }
                      className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Allowed Rotation
                    </label>
                    <select
                      value={settings.rotationMode}
                      onChange={(e) =>
                        updateField('rotationMode', e.target.value as RotationMode)
                      }
                      className="w-full px-3 py-1.5 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="0_180">0° / 180° only</option>
                      <option value="0_90_180_270">0° / 90° / 180° / 270°</option>
                    </select>
                  </div>
                  <div className="flex items-end pb-1.5">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={settings.groupByGauge}
                        onChange={(e) => updateField('groupByGauge', e.target.checked)}
                        className="w-4 h-4 accent-blue-600 rounded"
                      />
                      <span>Group Sheets by Gauge</span>
                    </label>
                  </div>
                </div>
              </div>

              <hr className="border-slate-200 dark:border-slate-800" />

              {/* Default CNC Plasma / Fiber Laser Parameters */}
              <div className="space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Default CNC Plasma / Fiber Laser Post-Processor Settings
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Default feed rates and torch heights used when exporting .nc / .tap G-code.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Feed Rate (mm/min)
                    </label>
                    <input
                      type="number"
                      min={500}
                      max={15000}
                      step={200}
                      value={settings.fittingDefaults.cncFeedRateMmMin}
                      onChange={(e) =>
                        updateFittingDefault(
                          'cncFeedRateMmMin',
                          Math.max(500, Number(e.target.value) || 3600)
                        )
                      }
                      className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Pierce Delay (s)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={5}
                      step={0.1}
                      value={settings.fittingDefaults.cncPierceDelaySec}
                      onChange={(e) =>
                        updateFittingDefault(
                          'cncPierceDelaySec',
                          Math.max(0, Number(e.target.value) || 0)
                        )
                      }
                      className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Z-Pierce Height (mm)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      step={0.5}
                      value={settings.fittingDefaults.cncPierceHeightMm}
                      onChange={(e) =>
                        updateFittingDefault(
                          'cncPierceHeightMm',
                          Math.max(1, Number(e.target.value) || 3.5)
                        )
                      }
                      className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Z-Cut Height (mm)
                    </label>
                    <input
                      type="number"
                      min={0.5}
                      max={15}
                      step={0.5}
                      value={settings.fittingDefaults.cncCutHeightMm}
                      onChange={(e) =>
                        updateFittingDefault(
                          'cncCutHeightMm',
                          Math.max(0.5, Number(e.target.value) || 1.5)
                        )
                      }
                      className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

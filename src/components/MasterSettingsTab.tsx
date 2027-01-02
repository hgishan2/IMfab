import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Download,
  Image as ImageIcon,
  Lock,
  Monitor,
  Moon,
  Plus,
  RotateCcw,
  Scissors,
  Sun,
  Trash2,
  Unlock,
  Upload,
  Wrench,
} from 'lucide-react';
import {
  FabricationSettings,
  FittingGeometryDefaults,
  FlangeCollarSlitConfig,
  FlangeProfile,
  FlangeType,
  FoldLayoutMode,
  GaugeSpec,
  GaugeType,
  InterfaceMode,
  LockProfile,
  ManufacturerBrandingConfig,
  QuotationBasis,
  QuotationDefaultsConfig,
  RotationMode,
  SheetStockPreset,
  WorkspaceDensity,
  WorkspaceLayoutConfig,
} from '../types/duct';
import {
  DEFAULT_FLANGE_COLLAR_SLIT,
  DEFAULT_MANUFACTURER_BRANDING,
  DEFAULT_QUOTATION_DEFAULTS,
  DEFAULT_SETTINGS,
  DEFAULT_WORKSPACE_LAYOUT,
  SCREEN_LAYOUT_PRESETS,
  computeAutoFitLayout,
  getFlangeAllowanceMm,
} from '../lib/constants';
import { NumericInput } from './NumericInput';

interface MasterSettingsTabProps {
  settings: FabricationSettings;
  itemCount: number;
  interfaceMode?: InterfaceMode;
  isDark?: boolean;
  onUpdateSettings: (next: FabricationSettings) => void;
  onApplyFlangeToAll: (flange: FlangeType) => void;
  onApplyGaugeToAll: (gauge: GaugeType) => void;
  onRenameFlangeInItems?: (oldName: string, newName: string) => void;
  onRenameGaugeInItems?: (oldId: string, newId: string) => void;
  onApplyQuoteDefaults?: () => void;
  onSwitchInterfaceMode?: (mode: InterfaceMode) => void;
  onToggleDark?: () => void;
  onExportWorkspaceJson?: () => void;
  onTriggerWorkspaceImport?: () => void;
}

type SettingsSectionId =
  | 'locks'
  | 'flanges'
  | 'slit-cuts'
  | 'dimensions'
  | 'materials'
  | 'nesting-cnc'
  | 'commercial'
  | 'workspace';

const CURRENCIES = ['$', '€', '£', 'AED ', 'AUD $', 'INR ₹', 'LKR '];

export const MasterSettingsTab: React.FC<MasterSettingsTabProps> = ({
  settings,
  itemCount,
  interfaceMode = 'advanced',
  isDark = true,
  onUpdateSettings,
  onApplyFlangeToAll,
  onApplyGaugeToAll,
  onRenameFlangeInItems,
  onRenameGaugeInItems,
  onApplyQuoteDefaults,
  onSwitchInterfaceMode,
  onToggleDark,
  onExportWorkspaceJson,
  onTriggerWorkspaceImport,
}) => {
  const [activeSection, setActiveSection] = useState<SettingsSectionId>('slit-cuts');
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);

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

  const slitCfg: FlangeCollarSlitConfig =
    settings.flangeCollarSlit ?? DEFAULT_FLANGE_COLLAR_SLIT;
  const quoteDefaults: QuotationDefaultsConfig =
    settings.quotationDefaults ?? DEFAULT_QUOTATION_DEFAULTS;
  const layoutCfg: WorkspaceLayoutConfig =
    settings.workspaceLayout ?? DEFAULT_WORKSPACE_LAYOUT;
  const mfgCfg: ManufacturerBrandingConfig =
    settings.manufacturer ?? DEFAULT_MANUFACTURER_BRANDING;
  const fd: FittingGeometryDefaults = settings.fittingDefaults;
  const activeFlangeAllowMm = getFlangeAllowanceMm(settings.defaultFlangeType, settings);

  const [screenSize, setScreenSize] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1440,
    h: typeof window !== 'undefined' ? window.innerHeight : 900,
  }));

  useEffect(() => {
    const onResize = () => {
      setScreenSize({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const updateLayoutCfg = (patch: Partial<WorkspaceLayoutConfig>) => {
    onUpdateSettings({
      ...settings,
      workspaceLayout: {
        ...layoutCfg,
        ...patch,
      },
    });
  };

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
    value: FittingGeometryDefaults[K]
  ) => {
    onUpdateSettings({
      ...settings,
      fittingDefaults: {
        ...settings.fittingDefaults,
        [key]: value,
      },
    });
  };

  const updateSlitCfg = (patch: Partial<FlangeCollarSlitConfig>) => {
    onUpdateSettings({
      ...settings,
      flangeCollarSlit: {
        ...slitCfg,
        ...patch,
      },
    });
  };

  const updateQuoteDefaults = (patch: Partial<QuotationDefaultsConfig>) => {
    onUpdateSettings({
      ...settings,
      quotationDefaults: {
        ...quoteDefaults,
        ...patch,
      },
    });
  };

  const updateManufacturer = (patch: Partial<ManufacturerBrandingConfig>) => {
    onUpdateSettings({
      ...settings,
      manufacturer: {
        ...mfgCfg,
        ...patch,
      },
    });
  };

  const handleManufacturerLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isSvg = file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg');
    const isImage = file.type.startsWith('image/');
    if (!isImage && !isSvg) {
      flashNote('Please select a PNG, JPG, WebP, or SVG logo image.');
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawDataUrl) return;
      if (isSvg) {
        if (rawDataUrl.length > 220_000) {
          flashNote('SVG logo is too large (max ~180 KB). Simplify paths or upload a PNG.');
          return;
        }
        updateManufacturer({ logoDataUrl: rawDataUrl });
        flashNote(`Uploaded manufacturer SVG logo "${file.name}".`);
        return;
      }

      const img = new Image();
      img.onload = () => {
        const maxW = 360;
        const maxH = 140;
        const ratio = Math.min(maxW / img.width, maxH / img.height, 1);
        const w = Math.max(1, Math.round(img.width * ratio));
        const h = Math.max(1, Math.round(img.height * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          updateManufacturer({ logoDataUrl: rawDataUrl });
          flashNote(`Uploaded manufacturer logo "${file.name}".`);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const optimized = canvas.toDataURL('image/png');
        updateManufacturer({ logoDataUrl: optimized });
        flashNote(`Uploaded manufacturer logo "${file.name}" (${w}×${h} px).`);
      };
      img.onerror = () => {
        flashNote('Could not decode selected logo image.');
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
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
    const w = Math.max(200, Math.min(5000, Math.round(Number(newSheetWidth) || 1220)));
    const l = Math.max(200, Math.min(5000, Math.round(Number(newSheetLength) || 2440)));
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
        flangeCollarSlit: {
          ...DEFAULT_FLANGE_COLLAR_SLIT,
          ...(parsed.flangeCollarSlit ?? {}),
        },
        quotationDefaults: {
          ...DEFAULT_QUOTATION_DEFAULTS,
          ...(parsed.quotationDefaults ?? {}),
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
      id: 'slit-cuts',
      label: 'Flange / Collar Slits',
      meta: slitCfg.enabled
        ? `ON · ${slitCfg.style === 'relief-notch' ? `V ${slitCfg.slotWidthMm}mm` : 'Single Cut'}`
        : 'Disabled',
    },
    {
      id: 'locks',
      label: 'Locks & Seams',
      meta: `${settings.lockProfiles.length} · ${settings.seamType}`,
    },
    {
      id: 'flanges',
      label: 'Flanges & Joints',
      meta: `${settings.flangeProfiles.length} · ${settings.defaultFlangeType}`,
    },
    {
      id: 'dimensions',
      label: 'Lengths, Fold & Fittings',
      meta: `${settings.maxDuctLengthMm} mm · ${settings.defaultFoldLayoutMode ?? 'auto'}`,
    },
    {
      id: 'materials',
      label: 'Materials & Gauges',
      meta: `${settings.gaugeProfiles.length} · ${settings.defaultGauge}`,
    },
    {
      id: 'nesting-cnc',
      label: 'Nesting, CNC & DXF',
      meta: `${settings.sheetWidthMm}×${settings.sheetLengthMm} · ${fd.cncFeedRateMmMin}`,
    },
    {
      id: 'commercial',
      label: 'Takeoff & Quotation',
      meta: `${quoteDefaults.currencySymbol.trim()} · ${quoteDefaults.basis.toUpperCase()}`,
    },
    {
      id: 'workspace',
      label: 'Layout & Workspace',
      meta: `${layoutCfg.locked ? 'Locked' : 'Unlocked'} · ${layoutCfg.uiScalePct}%`,
    },
  ];

  const effectivePreviewDepth = Math.max(1, activeFlangeAllowMm + slitCfg.depthOffsetMm);

  return (
    <div className="space-y-4">
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        onChange={(e) => void handleImportJson(e)}
        className="hidden"
      />

      {/* TOP WORKBENCH: Editable Active Fabrication Settings Operations */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs p-5 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Wrench className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {SECTIONS.find((s) => s.id === activeSection)?.label ?? 'Master Settings'}
            </h2>
            {statusNote && (
              <span className="text-xs font-medium text-blue-600 dark:text-blue-400 ml-2">
                {statusNote}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              Import Settings
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Export Settings
            </button>
            <button
              type="button"
              onClick={() => {
                onUpdateSettings(DEFAULT_SETTINGS);
                flashNote('Restored factory fabrication defaults.');
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-red-700 dark:text-red-400 border border-red-200 dark:border-red-900/60 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Factory
            </button>
          </div>
        </div>

        {/* SECTION: FLANGE / COLLAR BEND SLIT & RELIEF CUTS */}
        {activeSection === 'slit-cuts' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <Scissors className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                  Automatic Bend-Line Slit / Relief Cuts at Flanges & Collars
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Whenever a fold (bend) line crosses a flange or collar allowance, generate a single CNC cut (or relief notch) automatically sized to the exact flange (`F`) or collar depth so corners fold cleanly without collision.
                </p>
              </div>

              <label className="inline-flex items-center gap-2.5 px-3.5 py-2 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 cursor-pointer">
                <input
                  type="checkbox"
                  checked={slitCfg.enabled}
                  onChange={(e) => updateSlitCfg({ enabled: e.target.checked })}
                  className="w-4 h-4 accent-blue-600 rounded"
                />
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {slitCfg.enabled ? 'Slit Cuts Enabled' : 'Slit Cuts Disabled'}
                </span>
              </label>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left Editable Parameters */}
              <div className="lg:col-span-7 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="flex items-start gap-2.5 p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!slitCfg.enabled}
                      checked={slitCfg.applyToFlanges}
                      onChange={(e) => updateSlitCfg({ applyToFlanges: e.target.checked })}
                      className="w-4 h-4 mt-0.5 accent-blue-600 rounded"
                    />
                    <div>
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Apply to Transverse Flanges
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Slit depth auto-matches end flange allowance (`F = {activeFlangeAllowMm} mm`).
                      </div>
                    </div>
                  </label>

                  <label className="flex items-start gap-2.5 p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!slitCfg.enabled}
                      checked={slitCfg.applyToCollars}
                      onChange={(e) => updateSlitCfg({ applyToCollars: e.target.checked })}
                      className="w-4 h-4 mt-0.5 accent-blue-600 rounded"
                    />
                    <div>
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Apply to Collars & Clinch Tabs
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Slits corners on straight collars, branch clinch tabs, and hood/damper collars.
                      </div>
                    </div>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Cut Geometry Style
                    </label>
                    <select
                      disabled={!slitCfg.enabled}
                      value={slitCfg.style}
                      onChange={(e) =>
                        updateSlitCfg({
                          style: e.target.value as FlangeCollarSlitConfig['style'],
                        })
                      }
                      className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-50"
                    >
                      <option value="single-cut">Single Slit Cut (Kerf Width)</option>
                      <option value="relief-notch">V-Relief Notch Cutout</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Depth Offset vs F/Collar (mm)
                    </label>
                    <NumericInput
                      min={-15}
                      max={30}
                      step={0.5}
                      allowDecimal
                      disabled={!slitCfg.enabled}
                      value={slitCfg.depthOffsetMm}
                      onValueChange={(val) => updateSlitCfg({ depthOffsetMm: val })}
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-50"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Relief V-Width (mm)
                    </label>
                    <NumericInput
                      min={1}
                      max={25}
                      step={0.5}
                      allowDecimal
                      disabled={!slitCfg.enabled || slitCfg.style !== 'relief-notch'}
                      value={slitCfg.slotWidthMm}
                      onValueChange={(val) => updateSlitCfg({ slotWidthMm: val })}
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-40"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!slitCfg.enabled}
                    checked={slitCfg.shortenFoldMarkLine}
                    onChange={(e) =>
                      updateSlitCfg({ shortenFoldMarkLine: e.target.checked })
                    }
                    className="w-4 h-4 accent-blue-600 rounded"
                  />
                  <span>
                    Trim yellow bend MARK line inside cut slit zone (prevents double-marking over cut slit)
                  </span>
                </label>

                <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs font-mono tabular-nums flex flex-wrap items-center justify-between gap-2">
                  <span className="text-slate-600 dark:text-slate-400">
                    Live Auto-Depth Preview ({settings.defaultFlangeType}):
                  </span>
                  <span className="font-semibold text-cyan-700 dark:text-cyan-400">
                    F ({activeFlangeAllowMm} mm) {slitCfg.depthOffsetMm >= 0 ? '+' : ''}{' '}
                    {slitCfg.depthOffsetMm} mm = {effectivePreviewDepth.toFixed(1)} mm cut length
                  </span>
                </div>
              </div>

              {/* Right Interactive Visual Schematic */}
              <div className="lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-950 p-4 space-y-2">
                <div className="flex items-center justify-between text-[11px] font-mono text-slate-300">
                  <span>Flange / Collar Bend Crossing Detail</span>
                  <span className="text-cyan-400">DXF Layer: CUT</span>
                </div>

                <svg viewBox="0 0 340 185" className="w-full h-40 block">
                  {/* Blank sheet body */}
                  <rect
                    x={30}
                    y={24}
                    width={280}
                    height={138}
                    fill="#111c33"
                    stroke="#38bdf8"
                    strokeWidth={2}
                  />
                  {/* Flange/Collar fold line (horizontal green) */}
                  <line
                    x1={30}
                    y1={64}
                    x2={310}
                    y2={64}
                    stroke="#10b981"
                    strokeWidth={1.8}
                    strokeDasharray="6 4"
                  />
                  <text x={42} y={48} fill="#6ee7b7" fontSize={10} fontFamily="JetBrains Mono">
                    FLANGE / COLLAR ZONE (F = {activeFlangeAllowMm}mm)
                  </text>

                  {/* Bend fold lines (vertical amber) */}
                  <line
                    x1={120}
                    y1={slitCfg.enabled && slitCfg.shortenFoldMarkLine ? 64 : 24}
                    x2={120}
                    y2={162}
                    stroke="#f59e0b"
                    strokeWidth={1.8}
                    strokeDasharray="7 4"
                  />
                  <line
                    x1={230}
                    y1={slitCfg.enabled && slitCfg.shortenFoldMarkLine ? 64 : 24}
                    x2={230}
                    y2={162}
                    stroke="#f59e0b"
                    strokeWidth={1.8}
                    strokeDasharray="7 4"
                  />

                  {/* Automatic Cyan Slit Cuts along bend lines across flange zone */}
                  {slitCfg.enabled && slitCfg.applyToFlanges && (
                    <>
                      {slitCfg.style === 'relief-notch' ? (
                        <>
                          <polyline
                            points="115,24 120,64 125,24"
                            fill="none"
                            stroke="#22d3ee"
                            strokeWidth={2.6}
                          />
                          <polyline
                            points="225,24 230,64 235,24"
                            fill="none"
                            stroke="#22d3ee"
                            strokeWidth={2.6}
                          />
                        </>
                      ) : (
                        <>
                          <line
                            x1={120}
                            y1={24}
                            x2={120}
                            y2={64}
                            stroke="#22d3ee"
                            strokeWidth={3}
                            strokeLinecap="round"
                          />
                          <line
                            x1={230}
                            y1={24}
                            x2={230}
                            y2={64}
                            stroke="#22d3ee"
                            strokeWidth={3}
                            strokeLinecap="round"
                          />
                        </>
                      )}
                      <text x={175} y={88} textAnchor="middle" fill="#22d3ee" fontSize={10} fontFamily="JetBrains Mono">
                        AUTO SLIT CUTS ({effectivePreviewDepth.toFixed(0)}mm)
                      </text>
                    </>
                  )}

                  <text x={175} y={136} textAnchor="middle" fill="#fbbf24" fontSize={10} fontFamily="JetBrains Mono">
                    FOLD / BEND LINES (90° BRAKE)
                  </text>
                </svg>
              </div>
            </div>
          </div>
        )}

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
                          <NumericInput
                            min={0}
                            max={80}
                            step={0.5}
                            allowDecimal
                            value={lock.femaleMm}
                            aria-label={`Female pocket mm for ${lock.name}`}
                            onValueChange={(val) =>
                              handleUpdateLock(lock.id, { femaleMm: val })
                            }
                            className="w-20 px-2 py-1 text-right font-mono tabular-nums rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </td>
                        <td className="py-2 px-3 text-right">
                          <NumericInput
                            min={0}
                            max={80}
                            step={0.5}
                            allowDecimal
                            value={lock.maleMm}
                            aria-label={`Male tab mm for ${lock.name}`}
                            onValueChange={(val) =>
                              handleUpdateLock(lock.id, { maleMm: val })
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
                  <NumericInput
                    min={0}
                    max={80}
                    step={0.5}
                    allowDecimal
                    value={newLockFemale}
                    onValueChange={setNewLockFemale}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    Male (mm)
                  </label>
                  <NumericInput
                    min={0}
                    max={80}
                    step={0.5}
                    allowDecimal
                    value={newLockMale}
                    onValueChange={setNewLockMale}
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
                  Configure end-turn allowances applied to both ends of unfolded blanks (TDC/TDF, J-Flange, Companion Angle, Slip & Drive).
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
                          <NumericInput
                            min={0}
                            max={120}
                            step={1}
                            value={fl.allowanceMm}
                            aria-label={`Allowance mm for ${fl.name}`}
                            onValueChange={(val) =>
                              handleUpdateFlange(fl.id, { allowanceMm: val })
                            }
                            className="w-20 px-2 py-1 text-right font-mono tabular-nums rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </td>
                        <td className="py-2 px-3 text-right">
                          <NumericInput
                            min={0}
                            max={16}
                            step={1}
                            value={fl.cornersPerEnd ?? 0}
                            aria-label={`Corners per end for ${fl.name}`}
                            onValueChange={(val) =>
                              handleUpdateFlange(fl.id, { cornersPerEnd: Math.round(val) })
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
                  <NumericInput
                    min={0}
                    max={120}
                    step={1}
                    value={newFlangeAllow}
                    onValueChange={setNewFlangeAllow}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    Corners/End
                  </label>
                  <NumericInput
                    min={0}
                    max={16}
                    step={1}
                    value={newFlangeCorners}
                    onValueChange={setNewFlangeCorners}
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

        {/* 03. STANDARD DUCT LENGTHS, FOLD DEFAULTS & FITTING GEOMETRY */}
        {activeSection === 'dimensions' && (
          <div className="space-y-6">
            {/* Straight Joint Lengths & Default Fold Mode */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Standard Duct Lengths & Default Fold Strategy
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Configure standard straight duct lengths and the default 2-Part / 3-Part / 4-Part / Full-Wrap folding split when adding items.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Default Straight Duct Fold:
                  </label>
                  <select
                    value={settings.defaultFoldLayoutMode ?? 'auto'}
                    onChange={(e) =>
                      updateField('defaultFoldLayoutMode', e.target.value as FoldLayoutMode)
                    }
                    className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="auto">Auto (Default 2-Part: 2×L or U+1)</option>
                    <option value="l-wrapper">2-Part — 2× L-Wrapper (1+1)</option>
                    <option value="u-fold">2-Part — U-Fold + Cover (U+1)</option>
                    <option value="three-piece">3-Part — L-Wrap + 2 Plates</option>
                    <option value="four-piece">4-Part — 4 Flat Sides (0 folds)</option>
                    <option value="full-wrap">1-Part — Full 4-Wall Wrap (3 folds)</option>
                  </select>
                </div>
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Active Max Straight Joint Length (mm)
                  </label>
                  <NumericInput
                    min={200}
                    max={5000}
                    step={1}
                    value={settings.maxDuctLengthMm}
                    onValueChange={(val) => updateField('maxDuctLengthMm', val)}
                    className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <form onSubmit={handleAddLength} className="flex items-end gap-2">
                  <div className="flex-1">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Add Standard Length Preset (mm)
                    </label>
                    <NumericInput
                      min={200}
                      max={5000}
                      step={1}
                      value={newLengthMm}
                      onValueChange={setNewLengthMm}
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

            {/* Rectangular & Round Fitting Geometry Defaults */}
            <div className="space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Rectangular & Round Fitting Geometry Allowances
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Every fitting collar extension, throat radius, clinch tab, round gore collar, and V-notch relief used across 2D flat-pattern unfolding.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Elbow / Square Collar (mm)
                  </label>
                  <NumericInput
                    min={0}
                    max={5000}
                    step={1}
                    value={fd.straightCollarMm}
                    onValueChange={(val) => updateFittingDefault('straightCollarMm', val)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Branch Clinch Tab (mm)
                  </label>
                  <NumericInput
                    min={0}
                    max={150}
                    step={1}
                    value={fd.branchClinchTabMm ?? 25}
                    onValueChange={(val) => updateFittingDefault('branchClinchTabMm', val)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Sq-to-Round Collar (mm)
                  </label>
                  <NumericInput
                    min={0}
                    max={500}
                    step={1}
                    value={fd.squareToRoundCollarMm ?? 50}
                    onValueChange={(val) => updateFittingDefault('squareToRoundCollarMm', val)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Corner V-Notch Relief (mm)
                  </label>
                  <NumericInput
                    min={0}
                    max={40}
                    step={1}
                    value={fd.cornerNotchMm}
                    onValueChange={(val) => updateFittingDefault('cornerNotchMm', val)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Elbow Throat Radius (mm)
                  </label>
                  <NumericInput
                    min={25}
                    max={5000}
                    step={1}
                    value={fd.elbowThroatRadiusMm}
                    onValueChange={(val) => updateFittingDefault('elbowThroatRadiusMm', val)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    End Cap Fold Hem (mm)
                  </label>
                  <NumericInput
                    min={10}
                    max={5000}
                    step={1}
                    value={fd.endCapHemMm}
                    onValueChange={(val) => updateFittingDefault('endCapHemMm', val)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Default Offset Shift (mm)
                  </label>
                  <NumericInput
                    min={0}
                    max={5000}
                    step={1}
                    value={fd.offsetDefaultMm ?? 250}
                    onValueChange={(val) => updateFittingDefault('offsetDefaultMm', val)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Fallback Offset Angle (°)
                  </label>
                  <NumericInput
                    min={5}
                    max={80}
                    step={1}
                    value={fd.offsetAngleDeg}
                    onValueChange={(val) => updateFittingDefault('offsetAngleDeg', val)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Round Seam Lap (mm)
                  </label>
                  <NumericInput
                    min={0}
                    max={60}
                    step={0.5}
                    allowDecimal
                    value={fd.roundLapMm ?? 15}
                    onValueChange={(val) => updateFittingDefault('roundLapMm', val)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Round Elbow Collar Max (mm)
                  </label>
                  <NumericInput
                    min={0}
                    max={150}
                    step={1}
                    value={fd.roundElbowMaxCollarMm ?? 30}
                    onValueChange={(val) => updateFittingDefault('roundElbowMaxCollarMm', val)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Default Round Elbow Gores
                  </label>
                  <select
                    value={fd.defaultGoreCount ?? 5}
                    onChange={(e) =>
                      updateFittingDefault('defaultGoreCount', Number(e.target.value))
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {[3, 4, 5, 6, 7].map((g) => (
                      <option key={g} value={g}>
                        {g} Gores
                      </option>
                    ))}
                  </select>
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
                          <NumericInput
                            min={0.2}
                            max={12}
                            step={0.1}
                            allowDecimal
                            value={g.thicknessMm}
                            aria-label={`Thickness mm for ${g.id}`}
                            onValueChange={(val) =>
                              handleUpdateGauge(g.id, { thicknessMm: val })
                            }
                            className="w-18 px-2 py-1 text-right font-mono tabular-nums rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </td>
                        <td className="py-2 px-3 text-right">
                          <NumericInput
                            min={1000}
                            max={15000}
                            step={10}
                            value={g.densityKgM3}
                            aria-label={`Density kg/m3 for ${g.id}`}
                            onValueChange={(val) =>
                              handleUpdateGauge(g.id, { densityKgM3: val })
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
                  <NumericInput
                    min={0.2}
                    max={12}
                    step={0.1}
                    allowDecimal
                    value={newGaugeThick}
                    onValueChange={setNewGaugeThick}
                    className="w-full px-2 py-1.5 font-mono tabular-nums text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div className="sm:col-span-1">
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    kg/m³
                  </label>
                  <NumericInput
                    min={1000}
                    max={15000}
                    step={10}
                    value={newGaugeDensity}
                    onValueChange={setNewGaugeDensity}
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

        {/* 05. SHEET STOCK, NESTING, CNC & DXF EXPORT */}
        {activeSection === 'nesting-cnc' && (
          <div className="space-y-6">
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Sheet Stock Presets & Interactive Nesting Defaults
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Configure sheet stock sizes, kerf/gap, edge trim, snap tolerance, rotation rules, and default sheet view mode.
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
                            <NumericInput
                              min={200}
                              max={5000}
                              step={1}
                              value={preset.widthMm}
                              onValueChange={(val) =>
                                handleUpdateSheetPreset(preset.id, { widthMm: val })
                              }
                              className="w-24 px-2 py-1 text-right font-mono tabular-nums rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                          </td>
                          <td className="py-2 px-3 text-right">
                            <NumericInput
                              min={200}
                              max={5000}
                              step={1}
                              value={preset.lengthMm}
                              onValueChange={(val) =>
                                handleUpdateSheetPreset(preset.id, { lengthMm: val })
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
                  <NumericInput
                    min={200}
                    max={5000}
                    step={1}
                    value={newSheetWidth}
                    onValueChange={setNewSheetWidth}
                    className="w-full px-2.5 py-1.5 font-mono tabular-nums text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    Length (mm)
                  </label>
                  <NumericInput
                    min={200}
                    max={5000}
                    step={1}
                    value={newSheetLength}
                    onValueChange={setNewSheetLength}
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

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Cutting Kerf / Gap (mm)
                  </label>
                  <NumericInput
                    min={0}
                    max={200}
                    step={0.5}
                    allowDecimal
                    value={settings.partKerfMm}
                    onValueChange={(val) => updateField('partKerfMm', val)}
                    className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Sheet Edge Margin (mm)
                  </label>
                  <NumericInput
                    min={0}
                    max={500}
                    step={1}
                    value={settings.sheetMarginMm}
                    onValueChange={(val) => updateField('sheetMarginMm', val)}
                    className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Manual Drag Snap Tolerance (mm)
                  </label>
                  <NumericInput
                    min={0}
                    max={40}
                    step={1}
                    value={fd.manualSnapToleranceMm ?? 10}
                    onValueChange={(val) => updateFittingDefault('manualSnapToleranceMm', val)}
                    className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Allowed Auto-Nest Rotation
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
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Default Nest View Mode
                  </label>
                  <select
                    value={fd.defaultNestViewMode ?? 'all'}
                    onChange={(e) =>
                      updateFittingDefault(
                        'defaultNestViewMode',
                        e.target.value as 'all' | 'single'
                      )
                    }
                    className="w-full px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="all">All Sheets Grid (Recommended)</option>
                    <option value="single">Single Sheet Inspector</option>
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
                    <span>Group Sheets by Material Gauge</span>
                  </label>
                </div>
              </div>
            </div>

            <hr className="border-slate-200 dark:border-slate-800" />

            {/* CNC Post-Processor & DXF Layer Options */}
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  CNC Post-Processor & DXF Export Layer Rules
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Full feed/rapid speeds, Z-heights, MARK etch output, and DXF annotation & inner-cut ordering.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Cut Feed Rate (mm/min)
                  </label>
                  <NumericInput
                    min={500}
                    max={25000}
                    step={100}
                    value={fd.cncFeedRateMmMin}
                    onValueChange={(val) => updateFittingDefault('cncFeedRateMmMin', val)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Rapid Traverse (mm/min)
                  </label>
                  <NumericInput
                    min={1000}
                    max={40000}
                    step={500}
                    value={fd.cncRapidSpeedMmMin ?? 12000}
                    onValueChange={(val) => updateFittingDefault('cncRapidSpeedMmMin', val)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Pierce Delay (s)
                  </label>
                  <NumericInput
                    min={0}
                    max={10}
                    step={0.1}
                    allowDecimal
                    value={fd.cncPierceDelaySec}
                    onValueChange={(val) => updateFittingDefault('cncPierceDelaySec', val)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Default G-Code Ext
                  </label>
                  <select
                    value={fd.cncGcodeExtension ?? 'nc'}
                    onChange={(e) =>
                      updateFittingDefault(
                        'cncGcodeExtension',
                        e.target.value as 'nc' | 'tap'
                      )
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="nc">.nc (ISO / Fanuc)</option>
                    <option value="tap">.tap (ShopSabre / Mach3)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Z-Pierce Height (mm)
                  </label>
                  <NumericInput
                    min={0.5}
                    max={25}
                    step={0.5}
                    allowDecimal
                    value={fd.cncPierceHeightMm}
                    onValueChange={(val) => updateFittingDefault('cncPierceHeightMm', val)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Z-Cut Height (mm)
                  </label>
                  <NumericInput
                    min={0.2}
                    max={20}
                    step={0.5}
                    allowDecimal
                    value={fd.cncCutHeightMm}
                    onValueChange={(val) => updateFittingDefault('cncCutHeightMm', val)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Z-Safe Clearance (mm)
                  </label>
                  <NumericInput
                    min={5}
                    max={100}
                    step={1}
                    value={fd.cncSafeZMm ?? 25}
                    onValueChange={(val) => updateFittingDefault('cncSafeZMm', val)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    DXF Text Label Height (mm)
                  </label>
                  <NumericInput
                    min={4}
                    max={60}
                    step={1}
                    value={fd.dxfTextHeightMm ?? 14}
                    onValueChange={(val) => updateFittingDefault('dxfTextHeightMm', val)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-6 pt-1 text-xs text-slate-700 dark:text-slate-300">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fd.cncIncludeMarkEtch ?? false}
                    onChange={(e) =>
                      updateFittingDefault('cncIncludeMarkEtch', e.target.checked)
                    }
                    className="w-4 h-4 accent-blue-600 rounded"
                  />
                  <span>Include Low-Power Fold Mark Pass in G-Code (Not a cut)</span>
                </label>

                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fd.dxfIncludeMarkLines ?? false}
                    onChange={(e) =>
                      updateFittingDefault('dxfIncludeMarkLines', e.target.checked)
                    }
                    className="w-4 h-4 accent-blue-600 rounded"
                  />
                  <span>Include Fold / Bend Lines on DXF Layer MARK</span>
                </label>

                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fd.dxfIncludeTextLabels ?? true}
                    onChange={(e) =>
                      updateFittingDefault('dxfIncludeTextLabels', e.target.checked)
                    }
                    className="w-4 h-4 accent-blue-600 rounded"
                  />
                  <span>Include Part Tags on DXF Layer TEXT</span>
                </label>

                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fd.dxfCutInnerFirst ?? true}
                    onChange={(e) =>
                      updateFittingDefault('dxfCutInnerFirst', e.target.checked)
                    }
                    className="w-4 h-4 accent-blue-600 rounded"
                  />
                  <span>Order Slit Cuts & Internal Holes Before Outer Contour</span>
                </label>
              </div>

              {/* Laser Engraving (TAG / Fitting Type / Size — Low-Power Surface Mark) */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Laser Engraving — Part Marking (DXF Layer ENGRAVE &amp; G-Code Pass 1)
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Marks each part with TAG, fitting type, and size using reduced laser power (not a deep cut) before through-cutting starts.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-fuchsia-700 dark:text-fuchsia-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fd.cncIncludeLaserEngrave ?? true}
                      onChange={(e) =>
                        updateFittingDefault('cncIncludeLaserEngrave', e.target.checked)
                      }
                      className="w-4 h-4 accent-fuchsia-600 rounded"
                    />
                    <span>Enable Laser Engraving</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Engrave Laser Power (%)
                    </label>
                    <NumericInput
                      min={1}
                      max={60}
                      step={1}
                      disabled={!(fd.cncIncludeLaserEngrave ?? true)}
                      value={fd.cncEngravePowerPct ?? 20}
                      onValueChange={(val) =>
                        updateFittingDefault(
                          'cncEngravePowerPct',
                          Math.max(1, Math.min(60, val))
                        )
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Engrave Feed Rate (mm/min)
                    </label>
                    <NumericInput
                      min={500}
                      max={20000}
                      step={100}
                      disabled={!(fd.cncIncludeLaserEngrave ?? true)}
                      value={fd.cncEngraveFeedRateMmMin ?? 6000}
                      onValueChange={(val) =>
                        updateFittingDefault('cncEngraveFeedRateMmMin', val)
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Max Engraved Text Height (mm)
                    </label>
                    <NumericInput
                      min={6}
                      max={40}
                      step={1}
                      disabled={!(fd.cncIncludeLaserEngrave ?? true)}
                      value={fd.cncEngraveTextHeightMm ?? 16}
                      onValueChange={(val) =>
                        updateFittingDefault(
                          'cncEngraveTextHeightMm',
                          Math.max(6, Math.min(40, val))
                        )
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-50"
                    />
                  </div>
                </div>
              </div>

              {/* Manufacturer Branding (QR Sticker Sheet & Laser Engraving) */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Manufacturer Name &amp; Logo Branding (QR Stickers, Reports &amp; Laser Engraving)
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Configure your fabrication shop name and logo for 100×50 mm QR sticker sheets, printable reports, and CNC laser engraving (uses single-stroke vector emblem on DXF/G-Code).
                    </p>
                  </div>
                </div>

                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg"
                  onChange={handleManufacturerLogoUpload}
                  className="hidden"
                />

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                  <div className="space-y-2">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Manufacturer / Shop Name
                    </label>
                    <input
                      type="text"
                      value={mfgCfg.name}
                      onChange={(e) => updateManufacturer({ name: e.target.value })}
                      placeholder="IMfab"
                      className="w-full px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Engraved automatically in uppercase single-stroke vector glyphs when enabled.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Manufacturer Logo (QR Stickers &amp; Reports)
                    </label>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <div className="h-11 min-w-16 max-w-36 px-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white flex items-center justify-center overflow-hidden">
                        {mfgCfg.logoDataUrl ? (
                          <img
                            src={mfgCfg.logoDataUrl}
                            alt={mfgCfg.name || 'Manufacturer Logo'}
                            className="h-9 max-w-32 object-contain"
                          />
                        ) : (
                          <svg
                            viewBox="0 0 24 24"
                            className="w-6 h-6 text-slate-700"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.1"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-label="Default geometric duct emblem"
                          >
                            <polygon points="5,2 19,2 22,5 22,19 19,22 5,22 2,19 2,5" />
                            <line x1="6" y1="6" x2="18" y2="18" />
                            <line x1="6" y1="18" x2="18" y2="6" />
                          </svg>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => logoInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 transition-colors"
                      >
                        <ImageIcon className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        <span>{mfgCfg.logoDataUrl ? 'Replace Logo' : 'Upload Logo'}</span>
                      </button>
                      {mfgCfg.logoDataUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            updateManufacturer({ logoDataUrl: undefined });
                            flashNote('Reverted QR sticker logo to default vector emblem.');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer p-2 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60">
                    <input
                      type="checkbox"
                      checked={mfgCfg.showNameOnQrSticker}
                      onChange={(e) =>
                        updateManufacturer({ showNameOnQrSticker: e.target.checked })
                      }
                      className="w-4 h-4 accent-blue-600 rounded"
                    />
                    <span>Show Manufacturer Name on QR Sticker Sheet</span>
                  </label>

                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer p-2 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60">
                    <input
                      type="checkbox"
                      checked={mfgCfg.showLogoOnQrSticker}
                      onChange={(e) =>
                        updateManufacturer({ showLogoOnQrSticker: e.target.checked })
                      }
                      className="w-4 h-4 accent-blue-600 rounded"
                    />
                    <span>Show Manufacturer Logo on QR Sticker Sheet</span>
                  </label>

                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer p-2 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60">
                    <input
                      type="checkbox"
                      checked={mfgCfg.includeNameInEngraving}
                      disabled={!(fd.cncIncludeLaserEngrave ?? true)}
                      onChange={(e) =>
                        updateManufacturer({ includeNameInEngraving: e.target.checked })
                      }
                      className="w-4 h-4 accent-fuchsia-600 rounded disabled:opacity-50"
                    />
                    <span className={!(fd.cncIncludeLaserEngrave ?? true) ? 'opacity-50' : ''}>
                      Include Manufacturer Name in Laser Engraving
                    </span>
                  </label>

                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer p-2 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60">
                    <input
                      type="checkbox"
                      checked={mfgCfg.includeLogoMarkInEngraving}
                      disabled={!(fd.cncIncludeLaserEngrave ?? true)}
                      onChange={(e) =>
                        updateManufacturer({ includeLogoMarkInEngraving: e.target.checked })
                      }
                      className="w-4 h-4 accent-fuchsia-600 rounded disabled:opacity-50"
                    />
                    <span className={!(fd.cncIncludeLaserEngrave ?? true) ? 'opacity-50' : ''}>
                      Include Vector Logo Emblem in Laser Engraving
                    </span>
                  </label>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 06. COMMERCIAL QUOTATION & DRAWING TAKEOFF DEFAULTS */}
        {activeSection === 'commercial' && (
          <div className="space-y-6">
            {/* Drawing Takeoff Defaults */}
            <div className="space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Drawing Takeoff & Tagging Rules
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Configure default tag naming and whether long straight duct runs extracted from drawings auto-split to Max Duct Length.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                <label className="sm:col-span-2 inline-flex items-center gap-2.5 px-3 py-2.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fd.enableAiTakeoff ?? true}
                    onChange={(e) =>
                      updateFittingDefault('enableAiTakeoff', e.target.checked)
                    }
                    className="w-4 h-4 accent-blue-600 rounded"
                  />
                  <span>
                    Enable AI Drawing Takeoff Section{' '}
                    <span className="font-normal text-slate-500 dark:text-slate-400">
                      (Shows or hides the Takeoff tab in the workflow bar and Ctrl+K palette)
                    </span>
                  </span>
                </label>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Default New Item / Takeoff Tag Prefix
                  </label>
                  <input
                    type="text"
                    value={fd.defaultTagPrefix ?? 'SA-01'}
                    onChange={(e) =>
                      updateFittingDefault('defaultTagPrefix', e.target.value)
                    }
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <label className="inline-flex items-center gap-2.5 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer pt-4">
                  <input
                    type="checkbox"
                    checked={fd.autoSplitTakeoffRuns ?? true}
                    onChange={(e) =>
                      updateFittingDefault('autoSplitTakeoffRuns', e.target.checked)
                    }
                    className="w-4 h-4 accent-blue-600 rounded"
                  />
                  <span>Auto-Split Straight Runs Over {settings.maxDuctLengthMm} mm During Takeoff</span>
                </label>
              </div>
            </div>

            <hr className="border-slate-200 dark:border-slate-800" />

            {/* Commercial Quotation Defaults */}
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Commercial Quotation Defaults (New Jobs & Sync)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Used when creating new jobs, or click &ldquo;Apply Defaults to Active Quote&rdquo; to push directly to the active quotation.
                  </p>
                </div>

                {onApplyQuoteDefaults && (
                  <button
                    type="button"
                    onClick={() => {
                      onApplyQuoteDefaults();
                      flashNote('Applied quotation defaults to current job quote.');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Apply Defaults to Active Quote
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Default Currency
                  </label>
                  <select
                    value={quoteDefaults.currencySymbol}
                    onChange={(e) =>
                      updateQuoteDefaults({ currencySymbol: e.target.value })
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c} value={c}>
                        {c.trim()}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Default Pricing Basis
                  </label>
                  <select
                    value={quoteDefaults.basis}
                    onChange={(e) =>
                      updateQuoteDefaults({ basis: e.target.value as QuotationBasis })
                    }
                    className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="sqm">Fabricated Area (m² / Sqm)</option>
                    <option value="sheets">Nested Sheets Required</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Fab Add-on (/m²)
                  </label>
                  <NumericInput
                    min={0}
                    max={500}
                    step={0.5}
                    allowDecimal
                    value={quoteDefaults.fabricationAddonPerSqM}
                    onValueChange={(val) =>
                      updateQuoteDefaults({ fabricationAddonPerSqM: val })
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Corner Hardware Price (/pc)
                  </label>
                  <NumericInput
                    min={0}
                    max={100}
                    step={0.05}
                    allowDecimal
                    value={quoteDefaults.cornerUnitPrice}
                    onValueChange={(val) =>
                      updateQuoteDefaults({ cornerUnitPrice: val })
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Default Delivery Fee
                  </label>
                  <NumericInput
                    min={0}
                    max={50000}
                    step={10}
                    allowDecimal
                    value={quoteDefaults.deliveryFee}
                    onValueChange={(val) => updateQuoteDefaults({ deliveryFee: val })}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Default Tax / VAT (%)
                  </label>
                  <NumericInput
                    min={0}
                    max={40}
                    step={0.5}
                    allowDecimal
                    value={quoteDefaults.taxPct}
                    onValueChange={(val) => updateQuoteDefaults({ taxPct: val })}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Quote Validity (Days)
                  </label>
                  <NumericInput
                    min={1}
                    max={365}
                    step={1}
                    value={quoteDefaults.validityDays}
                    onValueChange={(val) => updateQuoteDefaults({ validityDays: val })}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <div className="flex items-end pb-1.5">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={quoteDefaults.includeCornersLine}
                      onChange={(e) =>
                        updateQuoteDefaults({ includeCornersLine: e.target.checked })
                      }
                      className="w-4 h-4 accent-blue-600 rounded"
                    />
                    <span>Bill Flange Corners Line</span>
                  </label>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 08. WORKSPACE, SCREEN LAYOUT, INTERFACE MODE & FULL BACKUPS */}
        {activeSection === 'workspace' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Screen Layout, Lockable Panel Sizes &amp; Workspace Backups
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Match the workspace to your monitor, customize every panel size, and lock the layout so operators cannot accidentally shift splitters.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300">
                  <Monitor className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  {screenSize.w} × {screenSize.h} px
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const nextLocked = !layoutCfg.locked;
                    updateLayoutCfg({ locked: nextLocked });
                    flashNote(
                      nextLocked
                        ? 'Workspace layout locked.'
                        : 'Workspace layout unlocked — drag splitters or edit sizes.'
                    );
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                    layoutCfg.locked
                      ? 'border-amber-400/80 bg-amber-50 dark:bg-amber-950/45 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50'
                      : 'border-blue-600 bg-blue-600 hover:bg-blue-700 text-white'
                  }`}
                >
                  {layoutCfg.locked ? (
                    <>
                      <Lock className="w-3.5 h-3.5" />
                      Locked — Click to Unlock
                    </>
                  ) : (
                    <>
                      <Unlock className="w-3.5 h-3.5" />
                      Unlocked — Lock Layout
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Screen Layout & Custom Panel Sizes Card */}
            <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Screen Presets
                  </span>
                  <button
                    type="button"
                    disabled={layoutCfg.locked}
                    onClick={() => {
                      const fit = computeAutoFitLayout(screenSize.w, screenSize.h);
                      updateLayoutCfg({ ...fit, autoFitScreen: true });
                      flashNote(`Auto-fitted layout for ${screenSize.w}×${screenSize.h} px.`);
                    }}
                    className={`px-2.5 py-1 text-xs font-semibold rounded border transition-colors whitespace-nowrap ${
                      layoutCfg.locked
                        ? 'border-slate-200 dark:border-slate-800 text-slate-400 cursor-not-allowed opacity-60'
                        : 'border-blue-500/70 bg-blue-50 dark:bg-blue-950/45 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50'
                    }`}
                  >
                    Auto-Fit This Screen
                  </button>
                  {SCREEN_LAYOUT_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={layoutCfg.locked}
                      onClick={() => {
                        updateLayoutCfg({ ...preset.layout, autoFitScreen: false });
                        flashNote(`Applied ${preset.label} (${preset.subtitle}) layout.`);
                      }}
                      className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap ${
                        layoutCfg.locked
                          ? 'border-slate-200 dark:border-slate-800 text-slate-400 cursor-not-allowed opacity-60'
                          : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {preset.label}{' '}
                      <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                        {preset.subtitle}
                      </span>
                    </button>
                  ))}
                </div>

                <label
                  className={`inline-flex items-center gap-2 text-xs font-medium ${
                    layoutCfg.locked
                      ? 'text-slate-400 cursor-not-allowed'
                      : 'text-slate-700 dark:text-slate-300 cursor-pointer'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={layoutCfg.locked}
                    checked={layoutCfg.autoFitScreen}
                    onChange={(e) => {
                      if (e.target.checked) {
                        const fit = computeAutoFitLayout(screenSize.w, screenSize.h);
                        updateLayoutCfg({ ...fit, autoFitScreen: true });
                      } else {
                        updateLayoutCfg({ autoFitScreen: false });
                      }
                    }}
                    className="w-4 h-4 accent-blue-600 rounded"
                  />
                  <span>Auto-fit on screen resize</span>
                </label>
              </div>

              {layoutCfg.locked && (
                <div className="px-3 py-2 rounded border border-amber-300/70 dark:border-amber-700/70 bg-amber-50/80 dark:bg-amber-950/35 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Layout is locked. Drag splitters, panel collapse toggles, and size controls are frozen until you click Unlock.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {/* Interface Scale */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="layout-ui-scale" className="font-medium text-slate-700 dark:text-slate-300">
                      Interface Scale
                    </label>
                    <span className="font-mono tabular-nums font-semibold text-blue-600 dark:text-blue-400">
                      {layoutCfg.uiScalePct}%
                    </span>
                  </div>
                  <input
                    id="layout-ui-scale"
                    type="range"
                    min={70}
                    max={120}
                    step={1}
                    disabled={layoutCfg.locked}
                    value={layoutCfg.uiScalePct}
                    onChange={(e) =>
                      updateLayoutCfg({
                        autoFitScreen: false,
                        uiScalePct: Math.max(70, Math.min(120, Number(e.target.value) || 80)),
                      })
                    }
                    className="w-full accent-blue-600 disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                  <div className="flex justify-between text-[10px] font-mono text-slate-400">
                    <span>70% (Small)</span>
                    <span>80% (Default)</span>
                    <span>120% (Large)</span>
                  </div>
                </div>

                {/* Table / Control Density */}
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Row &amp; Control Density
                  </div>
                  <div className="grid grid-cols-3 gap-1 p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-md">
                    {(['compact', 'comfortable', 'spacious'] as WorkspaceDensity[]).map((d) => (
                      <button
                        key={d}
                        type="button"
                        disabled={layoutCfg.locked}
                        onClick={() => updateLayoutCfg({ autoFitScreen: false, density: d })}
                        className={`py-1.5 text-[11px] font-medium rounded capitalize transition-colors ${
                          layoutCfg.density === d
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        } disabled:opacity-50 disabled:cursor-not-allowed`}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Left Browser Width */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="layout-browser-w" className="font-medium text-slate-700 dark:text-slate-300">
                      Item Browser Width
                    </label>
                    <label className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                      <input
                        type="checkbox"
                        disabled={layoutCfg.locked}
                        checked={layoutCfg.showBrowser}
                        onChange={(e) => updateLayoutCfg({ showBrowser: e.target.checked })}
                        className="accent-blue-600"
                      />
                      <span>Show</span>
                    </label>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      id="layout-browser-w"
                      type="range"
                      min={160}
                      max={420}
                      step={4}
                      disabled={layoutCfg.locked || !layoutCfg.showBrowser}
                      value={layoutCfg.browserWidthPx}
                      onChange={(e) =>
                        updateLayoutCfg({
                          autoFitScreen: false,
                          browserWidthPx: Math.max(160, Math.min(420, Number(e.target.value) || 228)),
                        })
                      }
                      className="flex-1 accent-blue-600 disabled:opacity-50 disabled:cursor-not-allowed"
                    />
                    <span className="w-14 text-right font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300">
                      {layoutCfg.browserWidthPx} px
                    </span>
                  </div>
                </div>

                {/* Right Inspector Width */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="layout-inspector-w" className="font-medium text-slate-700 dark:text-slate-300">
                      Inspector Width
                    </label>
                    <label className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                      <input
                        type="checkbox"
                        disabled={layoutCfg.locked}
                        checked={layoutCfg.showInspector}
                        onChange={(e) => updateLayoutCfg({ showInspector: e.target.checked })}
                        className="accent-blue-600"
                      />
                      <span>Show</span>
                    </label>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      id="layout-inspector-w"
                      type="range"
                      min={240}
                      max={520}
                      step={4}
                      disabled={layoutCfg.locked || !layoutCfg.showInspector}
                      value={layoutCfg.inspectorWidthPx}
                      onChange={(e) =>
                        updateLayoutCfg({
                          autoFitScreen: false,
                          inspectorWidthPx: Math.max(240, Math.min(520, Number(e.target.value) || 320)),
                        })
                      }
                      className="flex-1 accent-blue-600 disabled:opacity-50 disabled:cursor-not-allowed"
                    />
                    <span className="w-14 text-right font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300">
                      {layoutCfg.inspectorWidthPx} px
                    </span>
                  </div>
                </div>

                {/* CAD Viewport / Table Split */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="layout-vp-split" className="font-medium text-slate-700 dark:text-slate-300">
                      CAD Viewport Height
                    </label>
                    <span className="font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300">
                      {layoutCfg.viewportSplitPct}%
                    </span>
                  </div>
                  <input
                    id="layout-vp-split"
                    type="range"
                    min={25}
                    max={80}
                    step={1}
                    disabled={layoutCfg.locked}
                    value={layoutCfg.viewportSplitPct}
                    onChange={(e) =>
                      updateLayoutCfg({
                        autoFitScreen: false,
                        viewportSplitPct: Math.max(25, Math.min(80, Number(e.target.value) || 56)),
                      })
                    }
                    className="w-full accent-blue-600 disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                  <div className="flex justify-between text-[10px] font-mono text-slate-400">
                    <span>More Table (25%)</span>
                    <span>More 3D (80%)</span>
                  </div>
                </div>

                {/* Nesting Sheet Canvas Height */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="layout-nest-h" className="font-medium text-slate-700 dark:text-slate-300">
                      Nesting Canvas Height
                    </label>
                    <span className="font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300">
                      {layoutCfg.nestCanvasHeightPx} px
                    </span>
                  </div>
                  <input
                    id="layout-nest-h"
                    type="range"
                    min={320}
                    max={900}
                    step={10}
                    disabled={layoutCfg.locked}
                    value={layoutCfg.nestCanvasHeightPx}
                    onChange={(e) =>
                      updateLayoutCfg({
                        autoFitScreen: false,
                        nestCanvasHeightPx: Math.max(320, Math.min(900, Number(e.target.value) || 520)),
                      })
                    }
                    className="w-full accent-blue-600 disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                  <div className="flex justify-between text-[10px] font-mono text-slate-400">
                    <span>320 px</span>
                    <span>520 px</span>
                    <span>900 px</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Operator Interface Mode
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Simple hides Takeoff/CNC/Master Settings for quick shop quoting; Advanced unlocks all CAM engineering controls.
                </p>
                {onSwitchInterfaceMode && (
                  <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-md">
                    <button
                      type="button"
                      onClick={() => onSwitchInterfaceMode('simple')}
                      className={`flex-1 px-2.5 py-1.5 text-xs font-medium rounded ${
                        interfaceMode === 'simple'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Simple Mode
                    </button>
                    <button
                      type="button"
                      onClick={() => onSwitchInterfaceMode('advanced')}
                      className={`flex-1 px-2.5 py-1.5 text-xs font-medium rounded ${
                        interfaceMode === 'advanced'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Advanced Mode
                    </button>
                  </div>
                )}
              </div>

              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Shop Display Theme
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Switch between dark mode and a low-glare soft grey theme designed to reduce eye strain.
                </p>
                {onToggleDark && (
                  <button
                    type="button"
                    onClick={onToggleDark}
                    className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    {isDark ? (
                      <>
                        <Sun className="w-3.5 h-3.5 text-amber-400" />
                        Switch to Soft Grey Theme
                      </>
                    ) : (
                      <>
                        <Moon className="w-3.5 h-3.5 text-slate-600" />
                        Switch to Dark Theme
                      </>
                    )}
                  </button>
                )}
              </div>

              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Full Workspace Backup (IndexedDB)
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Export or restore all saved jobs, item library catalog, DXF templates, and settings.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {onExportWorkspaceJson && (
                    <button
                      type="button"
                      onClick={onExportWorkspaceJson}
                      className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export All
                    </button>
                  )}
                  {onTriggerWorkspaceImport && (
                    <button
                      type="button"
                      onClick={onTriggerWorkspaceImport}
                      className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Restore All
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* BOTTOM TABS & DETAILS STRIP */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {/* Horizontal Section Tabs Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 border-b border-slate-200 dark:border-slate-800">
          {SECTIONS.map((sec, idx) => {
            const isActive = activeSection === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => setActiveSection(sec.id)}
                className={`text-left px-3 py-2.5 transition-colors relative ${
                  isActive
                    ? 'bg-blue-50/80 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-700 dark:text-slate-300'
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 top-0 h-0.5 bg-blue-600 dark:bg-blue-400"
                  />
                )}
                <div className="text-xs font-semibold truncate">
                  0{idx + 1}. {sec.label}
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  {sec.meta}
                </div>
              </button>
            );
          })}
        </div>

        {/* Project / Work Order Details & Active Standards Readout */}
        <div className="px-4 py-3 bg-slate-50/70 dark:bg-slate-950/60 space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
            <div className="flex items-center gap-2 min-w-0">
              <label
                htmlFor="master-project-name"
                className="text-xs font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap"
              >
                Project:
              </label>
              <input
                id="master-project-name"
                type="text"
                value={settings.projectName}
                onChange={(e) => updateField('projectName', e.target.value)}
                className="w-full px-2.5 py-1 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="flex items-center gap-2 min-w-0">
              <label
                htmlFor="master-client-name"
                className="text-xs font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap"
              >
                Client:
              </label>
              <input
                id="master-client-name"
                type="text"
                value={settings.clientName ?? ''}
                placeholder="Mechanical contractor / client"
                onChange={(e) => updateField('clientName', e.target.value)}
                className="w-full px-2.5 py-1 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="flex items-center gap-2 min-w-0">
              <label
                htmlFor="master-project-desc"
                className="text-xs font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap"
              >
                Description:
              </label>
              <input
                id="master-project-desc"
                type="text"
                value={settings.projectDescription ?? ''}
                placeholder="Site zone, pressure class, or notes"
                onChange={(e) => updateField('projectDescription', e.target.value)}
                className="w-full px-2.5 py-1 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-200/70 dark:border-slate-800/70">
            <span>
              Manufacturer: {mfgCfg.name || 'IMfab'} (QR {mfgCfg.showNameOnQrSticker || mfgCfg.showLogoOnQrSticker ? 'ON' : 'OFF'} · Engrave {mfgCfg.includeNameInEngraving || mfgCfg.includeLogoMarkInEngraving ? 'ON' : 'OFF'})
            </span>
            <span>
              Active Standards: {settings.maxDuctLengthMm} mm max · {settings.seamType} ·{' '}
              {settings.defaultFlangeType} (+{activeFlangeAllowMm}mm) · Slits{' '}
              {slitCfg.enabled ? 'ON' : 'OFF'} · {settings.defaultGauge}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

import {
  CustomDuctSnapshot,
  CustomDuctTemplate,
  CustomSpecsRecord,
  DuctItem,
  FabricationSettings,
  InterfaceMode,
  ItemLibraryEntry,
  ManualNestLayout,
  QuotationConfig,
  SavedJobRecord,
  WorkspaceBackupPayload,
} from '../types/duct';
import {
  DEFAULT_QUOTATION_CONFIG,
  DEFAULT_SETTINGS,
  INITIAL_CUTTING_LIST,
  normalizeFittingType,
} from './constants';
import { SEED_ITEM_LIBRARY } from './itemLibrary';

const DB_NAME = 'imfab_offline_db';
const DB_VERSION = 3;
const STORE_JOBS = 'jobs';
const STORE_META = 'meta';
const STORE_LIBRARY = 'customLibrary';
const STORE_ITEM_LIBRARY = 'item_library';

export const LEGACY_STORAGE_KEYS = {
  items: ['imfab_items_v1', 'ductcam_items_v1'],
  settings: ['imfab_settings_v1', 'ductcam_settings_v1'],
  theme: ['imfab_theme_v1', 'ductcam_theme_v1'],
  mode: ['imfab_mode_v1'],
  quote: ['imfab_quote_v1'],
};

interface WorkspaceMetaRecord {
  key: 'workspace';
  activeJobId: string;
  interfaceMode: InterfaceMode;
  isDark: boolean;
  updatedAt: string;
}

export interface HydratedWorkspaceState {
  jobs: SavedJobRecord[];
  customLibrary: CustomDuctTemplate[];
  itemLibrary: ItemLibraryEntry[];
  activeJobId: string;
  interfaceMode: InterfaceMode;
  isDark: boolean;
  migratedFromLocalStorage: boolean;
}

export function normalizeSettings(
  raw?: Partial<FabricationSettings> | null
): FabricationSettings {
  if (!raw) return DEFAULT_SETTINGS;
  return {
    ...DEFAULT_SETTINGS,
    ...raw,
    defaultFoldLayoutMode: raw.defaultFoldLayoutMode ?? DEFAULT_SETTINGS.defaultFoldLayoutMode,
    standardLengthsMm:
      Array.isArray(raw.standardLengthsMm) && raw.standardLengthsMm.length > 0
        ? raw.standardLengthsMm
        : DEFAULT_SETTINGS.standardLengthsMm,
    flangeProfiles:
      Array.isArray(raw.flangeProfiles) && raw.flangeProfiles.length > 0
        ? raw.flangeProfiles
        : DEFAULT_SETTINGS.flangeProfiles,
    lockProfiles:
      Array.isArray(raw.lockProfiles) && raw.lockProfiles.length > 0
        ? raw.lockProfiles
        : DEFAULT_SETTINGS.lockProfiles,
    gaugeProfiles:
      Array.isArray(raw.gaugeProfiles) && raw.gaugeProfiles.length > 0
        ? raw.gaugeProfiles
        : DEFAULT_SETTINGS.gaugeProfiles,
    sheetPresets:
      Array.isArray(raw.sheetPresets) && raw.sheetPresets.length > 0
        ? raw.sheetPresets
        : DEFAULT_SETTINGS.sheetPresets,
    fittingDefaults: {
      ...DEFAULT_SETTINGS.fittingDefaults,
      ...(raw.fittingDefaults ?? {}),
    },
    flangeCollarSlit: {
      ...DEFAULT_SETTINGS.flangeCollarSlit!,
      ...(raw.flangeCollarSlit ?? {}),
    },
    quotationDefaults: {
      ...DEFAULT_SETTINGS.quotationDefaults!,
      ...(raw.quotationDefaults ?? {}),
    },
    workspaceLayout: {
      ...DEFAULT_SETTINGS.workspaceLayout!,
      ...(raw.workspaceLayout ?? {}),
    },
    manufacturer: {
      ...DEFAULT_SETTINGS.manufacturer!,
      ...(raw.manufacturer ?? {}),
    },
  };
}

export function normalizeQuote(
  raw?: Partial<QuotationConfig> | null
): QuotationConfig {
  if (!raw) return DEFAULT_QUOTATION_CONFIG;
  return {
    ...DEFAULT_QUOTATION_CONFIG,
    ...raw,
    ratePerSqMByGauge: {
      ...DEFAULT_QUOTATION_CONFIG.ratePerSqMByGauge,
      ...(raw.ratePerSqMByGauge ?? {}),
    },
    ratePerSheetByGauge: {
      ...DEFAULT_QUOTATION_CONFIG.ratePerSheetByGauge,
      ...(raw.ratePerSheetByGauge ?? {}),
    },
  };
}

function normalizeCustomSnapshot(raw: unknown): CustomDuctSnapshot | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Partial<CustomDuctSnapshot>;
  if (!Array.isArray(obj.outerContour) || obj.outerContour.length < 3) return undefined;
  return {
    templateId: typeof obj.templateId === 'string' ? obj.templateId : undefined,
    name: typeof obj.name === 'string' && obj.name ? obj.name : 'Custom DXF Part',
    outerContour: obj.outerContour.map((p) => ({
      x: Number(p.x) || 0,
      y: Number(p.y) || 0,
    })),
    bendLines: Array.isArray(obj.bendLines) ? obj.bendLines : [],
    bboxWidth: Math.max(10, Number(obj.bboxWidth) || 300),
    bboxHeight: Math.max(10, Number(obj.bboxHeight) || 200),
  };
}

export function normalizeCustomTemplate(raw: unknown, idx = 0): CustomDuctTemplate | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<CustomDuctTemplate>;
  if (!Array.isArray(obj.outerContour) || obj.outerContour.length < 3) return null;
  return {
    id: typeof obj.id === 'string' && obj.id ? obj.id : `tpl-${Date.now()}-${idx}`,
    name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : `Custom Part #${idx + 1}`,
    sourceFileName: typeof obj.sourceFileName === 'string' ? obj.sourceFileName : 'custom.dxf',
    outerContour: obj.outerContour.map((p) => ({
      x: Number(p.x) || 0,
      y: Number(p.y) || 0,
    })),
    bendLines: Array.isArray(obj.bendLines) ? obj.bendLines : [],
    bboxWidth: Math.max(10, Number(obj.bboxWidth) || 300),
    bboxHeight: Math.max(10, Number(obj.bboxHeight) || 200),
    defaultDepthMm: Math.max(20, Number(obj.defaultDepthMm) || 250),
    defaultFlangeType: typeof obj.defaultFlangeType === 'string' && obj.defaultFlangeType ? obj.defaultFlangeType : 'Raw Edge',
    defaultGauge: typeof obj.defaultGauge === 'string' && obj.defaultGauge ? obj.defaultGauge : '22G',
    notes: typeof obj.notes === 'string' ? obj.notes : undefined,
    createdAt: typeof obj.createdAt === 'string' && obj.createdAt ? obj.createdAt : new Date().toISOString(),
  };
}

export function normalizeCustomLibrary(raw?: unknown): CustomDuctTemplate[] {
  if (!Array.isArray(raw)) return [];
  const out: CustomDuctTemplate[] = [];
  raw.forEach((entry, idx) => {
    const t = normalizeCustomTemplate(entry, idx);
    if (t) out.push(t);
  });
  return out;
}

function normalizeCustomSpecs(raw: unknown): CustomSpecsRecord | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: CustomSpecsRecord = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      out[k] = v;
    }
  }
  return out;
}

export function normalizeItemLibraryEntry(
  raw: unknown,
  idx = 0
): ItemLibraryEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<ItemLibraryEntry>;
  if (typeof obj.name !== 'string' || !obj.name.trim()) return null;
  return {
    id: typeof obj.id === 'string' && obj.id ? obj.id : `lib-custom-${Date.now()}-${idx}`,
    code:
      typeof obj.code === 'string' && obj.code.trim()
        ? obj.code.trim().toUpperCase()
        : `CUST-${String(idx + 1).padStart(3, '0')}`,
    name: obj.name.trim(),
    category:
      typeof obj.category === 'string' && obj.category.trim()
        ? obj.category.trim()
        : 'Custom',
    default_material:
      typeof obj.default_material === 'string' && obj.default_material.trim()
        ? obj.default_material.trim()
        : 'GI 1.0mm',
    has_bought_out_parts: Boolean(obj.has_bought_out_parts),
    spec_template: obj.spec_template ?? 'generic',
    default_fitting_type: normalizeFittingType(obj.default_fitting_type),
    description: typeof obj.description === 'string' ? obj.description : undefined,
    default_specs: normalizeCustomSpecs(obj.default_specs) ?? {},
    custom_fields: Array.isArray(obj.custom_fields) ? obj.custom_fields : undefined,
    is_built_in: Boolean(obj.is_built_in),
    createdAt:
      typeof obj.createdAt === 'string' && obj.createdAt
        ? obj.createdAt
        : new Date().toISOString(),
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt
        ? obj.updatedAt
        : new Date().toISOString(),
  };
}

export function normalizeItemLibrary(raw?: unknown): ItemLibraryEntry[] {
  if (!Array.isArray(raw)) return SEED_ITEM_LIBRARY;
  const out: ItemLibraryEntry[] = [];
  raw.forEach((entry, idx) => {
    const normalized = normalizeItemLibraryEntry(entry, idx);
    if (normalized) out.push(normalized);
  });
  return out.length > 0 ? out : SEED_ITEM_LIBRARY;
}

export function normalizeCuttingItems(raw?: unknown): DuctItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((entry, idx) => {
    const it = (entry ?? {}) as Partial<DuctItem>;
    const fittingType = normalizeFittingType(it.fittingType);
    const customData = normalizeCustomSnapshot(it.customData);
    const custom_specs = normalizeCustomSpecs(it.custom_specs);
    return {
      id: typeof it.id === 'string' && it.id ? it.id : `item-${Date.now()}-${idx}`,
      itemNo: typeof it.itemNo === 'number' && it.itemNo > 0 ? it.itemNo : idx + 1,
      tagSystem: typeof it.tagSystem === 'string' ? it.tagSystem : 'SA-01 Supply',
      fittingType,
      lib_id: typeof it.lib_id === 'string' && it.lib_id ? it.lib_id : undefined,
      material: typeof it.material === 'string' && it.material ? it.material : undefined,
      custom_specs,
      width1: Math.min(5000, Math.max(25, Number(it.width1) || 400)),
      depth1: Math.min(5000, Math.max(25, Number(it.depth1) || 300)),
      width2: Math.min(5000, Math.max(25, Number(it.width2) || Number(it.width1) || 400)),
      depth2: Math.min(5000, Math.max(25, Number(it.depth2) || Number(it.depth1) || 300)),
      lengthOrRadius: Math.min(5000, Math.max(10, Number(it.lengthOrRadius) || 1200)),
      angle: Number.isFinite(Number(it.angle)) ? Number(it.angle) : 0,
      offsetMm:
        typeof it.offsetMm === 'number' && Number.isFinite(it.offsetMm)
          ? Math.min(5000, Math.max(0, it.offsetMm))
          : undefined,
      flangeType: typeof it.flangeType === 'string' && it.flangeType ? it.flangeType : 'TDC/TDF',
      gauge: typeof it.gauge === 'string' && it.gauge ? it.gauge : '22G',
      quantity: Math.max(1, Number(it.quantity) || 1),
      foldLayoutMode:
        it.foldLayoutMode === 'full-wrap' ||
        it.foldLayoutMode === 'u-fold' ||
        it.foldLayoutMode === 'l-wrapper' ||
        it.foldLayoutMode === 'three-piece' ||
        it.foldLayoutMode === 'four-piece' ||
        it.foldLayoutMode === 'auto'
          ? it.foldLayoutMode
          : undefined,
      offsetDirection: it.offsetDirection,
      eccentricAlign: it.eccentricAlign,
      goreCount: it.goreCount,
      notes: typeof it.notes === 'string' ? it.notes : undefined,
      customData,
    };
  });
}

function normalizeManualLayout(raw: unknown): ManualNestLayout | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<ManualNestLayout>;
  if (typeof obj.partsSignature !== 'string' || !Array.isArray(obj.placements)) {
    return null;
  }
  return {
    partsSignature: obj.partsSignature,
    placements: obj.placements,
    removedInstanceIds: Array.isArray(obj.removedInstanceIds)
      ? obj.removedInstanceIds.filter((id): id is string => typeof id === 'string')
      : undefined,
  };
}

function readFirstLocalStorage(keys: string[]): string | null {
  try {
    for (const k of keys) {
      const val = localStorage.getItem(k);
      if (val !== null) return val;
    }
  } catch {
    // ignore storage access errors
  }
  return null;
}

export function getInitialLocalSnapshot(): {
  job: SavedJobRecord;
  interfaceMode: InterfaceMode;
  isDark: boolean;
} {
  let settings = DEFAULT_SETTINGS;
  let items = INITIAL_CUTTING_LIST;
  let quote = DEFAULT_QUOTATION_CONFIG;
  let interfaceMode: InterfaceMode = 'simple';
  let isDark = true;

  try {
    const rawSettings = readFirstLocalStorage(LEGACY_STORAGE_KEYS.settings);
    if (rawSettings) settings = normalizeSettings(JSON.parse(rawSettings));

    const rawItems = readFirstLocalStorage(LEGACY_STORAGE_KEYS.items);
    if (rawItems) {
      const parsedItems = JSON.parse(rawItems);
      if (Array.isArray(parsedItems)) items = normalizeCuttingItems(parsedItems);
    }

    const rawQuote = readFirstLocalStorage(LEGACY_STORAGE_KEYS.quote);
    if (rawQuote) quote = normalizeQuote(JSON.parse(rawQuote));

    const rawMode = readFirstLocalStorage(LEGACY_STORAGE_KEYS.mode);
    if (rawMode === 'advanced') interfaceMode = 'advanced';

    const rawTheme = readFirstLocalStorage(LEGACY_STORAGE_KEYS.theme);
    if (rawTheme === 'light') isDark = false;
    else if (rawTheme === 'dark') isDark = true;
  } catch {
    // fallback cleanly to defaults
  }

  return {
    job: {
      id: 'job-default-01',
      name: settings.projectName || DEFAULT_SETTINGS.projectName,
      updatedAt: new Date().toISOString(),
      items,
      settings,
      quote,
    },
    interfaceMode,
    isDark,
  };
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser environment.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_JOBS)) {
        db.createObjectStore(STORE_JOBS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_LIBRARY)) {
        db.createObjectStore(STORE_LIBRARY, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_ITEM_LIBRARY)) {
        db.createObjectStore(STORE_ITEM_LIBRARY, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB.'));
  });
}

function idbGetAllJobs(db: IDBDatabase): Promise<SavedJobRecord[]> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_JOBS, 'readonly');
    const req = tx.objectStore(STORE_JOBS).getAll();
    req.onsuccess = () => resolve((req.result as SavedJobRecord[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

function idbGetMeta(db: IDBDatabase): Promise<WorkspaceMetaRecord | null> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_META, 'readonly');
    const req = tx.objectStore(STORE_META).get('workspace');
    req.onsuccess = () => resolve((req.result as WorkspaceMetaRecord) ?? null);
    req.onerror = () => reject(req.error);
  });
}

function idbGetAllLibrary(db: IDBDatabase): Promise<CustomDuctTemplate[]> {
  return new Promise((resolve, reject) => {
    if (!db.objectStoreNames.contains(STORE_LIBRARY)) {
      resolve([]);
      return;
    }
    const tx = db.transaction(STORE_LIBRARY, 'readonly');
    const req = tx.objectStore(STORE_LIBRARY).getAll();
    req.onsuccess = () => resolve((req.result as CustomDuctTemplate[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

function idbGetAllItemLibrary(db: IDBDatabase): Promise<ItemLibraryEntry[]> {
  return new Promise((resolve, reject) => {
    if (!db.objectStoreNames.contains(STORE_ITEM_LIBRARY)) {
      resolve([]);
      return;
    }
    const tx = db.transaction(STORE_ITEM_LIBRARY, 'readonly');
    const req = tx.objectStore(STORE_ITEM_LIBRARY).getAll();
    req.onsuccess = () => resolve((req.result as ItemLibraryEntry[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

export async function saveItemLibraryEntryToIdb(entry: ItemLibraryEntry): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_ITEM_LIBRARY, 'readwrite');
      tx.objectStore(STORE_ITEM_LIBRARY).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

export async function deleteItemLibraryEntryFromIdb(entryId: string): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_ITEM_LIBRARY, 'readwrite');
      tx.objectStore(STORE_ITEM_LIBRARY).delete(entryId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

export async function replaceAllItemLibraryInIdb(entries: ItemLibraryEntry[]): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_ITEM_LIBRARY, 'readwrite');
      const store = tx.objectStore(STORE_ITEM_LIBRARY);
      store.clear();
      for (const item of entries) {
        store.put(item);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

export async function saveCustomTemplateToIdb(tpl: CustomDuctTemplate): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_LIBRARY, 'readwrite');
      tx.objectStore(STORE_LIBRARY).put(tpl);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

export async function deleteCustomTemplateFromIdb(templateId: string): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_LIBRARY, 'readwrite');
      tx.objectStore(STORE_LIBRARY).delete(templateId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

export async function replaceAllCustomLibraryInIdb(templates: CustomDuctTemplate[]): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_LIBRARY, 'readwrite');
      const store = tx.objectStore(STORE_LIBRARY);
      store.clear();
      for (const tpl of templates) {
        store.put(tpl);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

export async function saveJobToIdb(job: SavedJobRecord): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_JOBS, 'readwrite');
      tx.objectStore(STORE_JOBS).put(job);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Graceful degradation if IndexedDB is blocked in private mode
  }
}

export async function deleteJobFromIdb(jobId: string): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_JOBS, 'readwrite');
      tx.objectStore(STORE_JOBS).delete(jobId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

export async function saveWorkspaceMetaToIdb(meta: {
  activeJobId: string;
  interfaceMode: InterfaceMode;
  isDark: boolean;
}): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_META, 'readwrite');
      tx.objectStore(STORE_META).put({
        key: 'workspace',
        ...meta,
        updatedAt: new Date().toISOString(),
      } satisfies WorkspaceMetaRecord);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

export async function replaceAllJobsInIdb(
  jobs: SavedJobRecord[],
  meta: { activeJobId: string; interfaceMode: InterfaceMode; isDark: boolean }
): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_JOBS, STORE_META], 'readwrite');
      const jobsStore = tx.objectStore(STORE_JOBS);
      jobsStore.clear();
      for (const job of jobs) {
        jobsStore.put(job);
      }
      tx.objectStore(STORE_META).put({
        key: 'workspace',
        ...meta,
        updatedAt: new Date().toISOString(),
      } satisfies WorkspaceMetaRecord);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

export async function loadWorkspaceFromIdb(): Promise<HydratedWorkspaceState> {
  const snapshot = getInitialLocalSnapshot();
  try {
    const db = await openDatabase();
    const [existingJobs, existingMeta, rawLibrary, rawItemLibrary] = await Promise.all([
      idbGetAllJobs(db),
      idbGetMeta(db),
      idbGetAllLibrary(db),
      idbGetAllItemLibrary(db),
    ]);
    db.close();

    const customLibrary = normalizeCustomLibrary(rawLibrary).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );

    let itemLibrary: ItemLibraryEntry[];
    if (rawItemLibrary.length === 0) {
      itemLibrary = SEED_ITEM_LIBRARY;
      await replaceAllItemLibraryInIdb(SEED_ITEM_LIBRARY);
    } else {
      itemLibrary = normalizeItemLibrary(rawItemLibrary);
    }

    if (existingJobs.length > 0) {
      const normalizedJobs = existingJobs
        .map((j) => ({
          ...j,
          settings: normalizeSettings(j.settings),
          quote: normalizeQuote(j.quote),
          items: normalizeCuttingItems(j.items),
          manualNestLayout: normalizeManualLayout(j.manualNestLayout),
        }))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

      const activeId =
        existingMeta?.activeJobId &&
        normalizedJobs.some((j) => j.id === existingMeta.activeJobId)
          ? existingMeta.activeJobId
          : normalizedJobs[0].id;

      return {
        jobs: normalizedJobs,
        customLibrary,
        itemLibrary,
        activeJobId: activeId,
        interfaceMode: existingMeta?.interfaceMode ?? snapshot.interfaceMode,
        isDark: existingMeta?.isDark ?? snapshot.isDark,
        migratedFromLocalStorage: false,
      };
    }

    // First run with empty IndexedDB: seed from localStorage or defaults
    await replaceAllJobsInIdb([snapshot.job], {
      activeJobId: snapshot.job.id,
      interfaceMode: snapshot.interfaceMode,
      isDark: snapshot.isDark,
    });

    return {
      jobs: [snapshot.job],
      customLibrary,
      itemLibrary,
      activeJobId: snapshot.job.id,
      interfaceMode: snapshot.interfaceMode,
      isDark: snapshot.isDark,
      migratedFromLocalStorage: true,
    };
  } catch {
    return {
      jobs: [snapshot.job],
      customLibrary: [],
      itemLibrary: SEED_ITEM_LIBRARY,
      activeJobId: snapshot.job.id,
      interfaceMode: snapshot.interfaceMode,
      isDark: snapshot.isDark,
      migratedFromLocalStorage: false,
    };
  }
}

export function createWorkspaceBackup(
  jobs: SavedJobRecord[],
  activeJobId: string,
  interfaceMode: InterfaceMode,
  isDark: boolean,
  customLibrary: CustomDuctTemplate[] = [],
  itemLibrary: ItemLibraryEntry[] = SEED_ITEM_LIBRARY
): WorkspaceBackupPayload {
  return {
    app: 'IMfab',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    activeJobId,
    interfaceMode,
    isDark,
    jobs,
    customLibrary,
    itemLibrary,
  };
}

export function parseWorkspaceBackup(rawJson: string): {
  jobs: SavedJobRecord[];
  customLibrary?: CustomDuctTemplate[];
  itemLibrary?: ItemLibraryEntry[];
  activeJobId?: string;
  interfaceMode?: InterfaceMode;
  isDark?: boolean;
} {
  const parsed = JSON.parse(rawJson) as Record<string, unknown>;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Backup file is not a valid JSON object.');
  }

  const customLibrary = Array.isArray(parsed.customLibrary)
    ? normalizeCustomLibrary(parsed.customLibrary)
    : undefined;

  const itemLibrary = Array.isArray(parsed.itemLibrary)
    ? normalizeItemLibrary(parsed.itemLibrary)
    : undefined;

  // Case A: Full multi-job IMfab workspace backup
  if (Array.isArray(parsed.jobs) && parsed.jobs.length > 0) {
    const jobs: SavedJobRecord[] = parsed.jobs.map((entry, idx) => {
      const rec = entry as Partial<SavedJobRecord>;
      if (!Array.isArray(rec.items)) {
        throw new Error(`Job #${idx + 1} in backup is missing cutting list items.`);
      }
      const settings = normalizeSettings(rec.settings);
      return {
        id: typeof rec.id === 'string' && rec.id ? rec.id : `job-imported-${Date.now()}-${idx}`,
        name:
          typeof rec.name === 'string' && rec.name.trim()
            ? rec.name.trim()
            : settings.projectName || `Imported Job ${idx + 1}`,
        updatedAt:
          typeof rec.updatedAt === 'string' && rec.updatedAt
            ? rec.updatedAt
            : new Date().toISOString(),
        items: normalizeCuttingItems(rec.items),
        settings,
        quote: normalizeQuote(rec.quote),
        manualNestLayout: normalizeManualLayout(rec.manualNestLayout),
      };
    });

    return {
      jobs,
      customLibrary,
      itemLibrary,
      activeJobId: typeof parsed.activeJobId === 'string' ? parsed.activeJobId : jobs[0].id,
      interfaceMode:
        parsed.interfaceMode === 'advanced' || parsed.interfaceMode === 'simple'
          ? parsed.interfaceMode
          : undefined,
      isDark: typeof parsed.isDark === 'boolean' ? parsed.isDark : undefined,
    };
  }

  // Case B: Single-job JSON export (items + optional settings + quote)
  if (Array.isArray(parsed.items)) {
    const settings = normalizeSettings(parsed.settings as Partial<FabricationSettings> | undefined);
    const singleJob: SavedJobRecord = {
      id: `job-imported-${Date.now()}`,
      name:
        typeof parsed.name === 'string' && parsed.name.trim()
          ? parsed.name.trim()
          : settings.projectName || 'Imported Job',
      updatedAt: new Date().toISOString(),
      items: normalizeCuttingItems(parsed.items),
      settings,
      quote: normalizeQuote(parsed.quote as Partial<QuotationConfig> | undefined),
      manualNestLayout: normalizeManualLayout(parsed.manualNestLayout),
    };
    return {
      jobs: [singleJob],
      customLibrary,
      itemLibrary,
      activeJobId: singleJob.id,
    };
  }

  throw new Error('Unrecognized backup JSON format. Expected IMfab jobs[] or items[].');
}

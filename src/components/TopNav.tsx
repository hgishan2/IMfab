import React from 'react';
import {
  Database,
  Download,
  FolderPlus,
  Lock,
  Moon,
  Search,
  SlidersHorizontal,
  Sun,
  Trash2,
  Unlock,
  Upload,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { InterfaceMode, SavedJobRecord, WorkflowTab } from '../types/duct';
import { PWAInstallButton } from './PWAInstallButton';

interface TopNavProps {
  interfaceMode: InterfaceMode;
  isOnline: boolean;
  isDark: boolean;
  layoutLocked?: boolean;
  jobs: SavedJobRecord[];
  activeJobId: string;
  guidelinesSummary: string;
  backupNotice: { type: 'ok' | 'err'; text: string } | null;
  onSelectHome: () => void;
  onSelectJob: (jobId: string) => void;
  onCreateNewJob: () => void;
  onDeleteCurrentJob: () => void;
  onOpenCommandPalette: () => void;
  onSwitchMode: (mode: InterfaceMode) => void;
  onOpenGuidelines: () => void;
  onToggleDark: () => void;
  onToggleLayoutLock?: () => void;
  onDismissBackupNotice: () => void;
  onPrimaryAction: () => void;
}

interface BottomWorkflowDockProps {
  activeTab: WorkflowTab;
  interfaceMode: InterfaceMode;
  enableAiTakeoff?: boolean;
  projectTotals: {
    itemCount: number;
    totalParts: number;
    totalArea: number;
    totalWeight: number;
    totalCorners: number;
  };
  onSelectTab: (tab: WorkflowTab) => void;
  onExportBackupJson: () => void;
  onTriggerImportJson: () => void;
}

const SIMPLE_TABS: { id: WorkflowTab; label: string; keyHint: string }[] = [
  { id: 'cutting-list', label: '1. Duct Schedule', keyHint: 'Alt+1' },
  { id: 'nesting', label: '2. Sheet Nesting', keyHint: 'Alt+2' },
  { id: 'quotation', label: '3. Quotation', keyHint: 'Alt+3' },
];

const ADVANCED_TABS: { id: WorkflowTab; label: string; keyHint: string }[] = [
  { id: 'takeoff', label: '1. Takeoff', keyHint: 'Alt+1' },
  { id: 'cutting-list', label: '2. Cutting List', keyHint: 'Alt+2' },
  { id: 'nesting', label: '3. Sheet Nesting', keyHint: 'Alt+3' },
  { id: 'export', label: '4. CNC & Quote', keyHint: 'Alt+4' },
  { id: 'settings', label: '5. Master Settings', keyHint: 'Alt+5' },
];

export const TopNav: React.FC<TopNavProps> = ({
  interfaceMode,
  isOnline,
  isDark,
  layoutLocked = false,
  jobs,
  activeJobId,
  guidelinesSummary,
  backupNotice,
  onSelectHome,
  onSelectJob,
  onCreateNewJob,
  onDeleteCurrentJob,
  onOpenCommandPalette,
  onSwitchMode,
  onOpenGuidelines,
  onToggleDark,
  onToggleLayoutLock,
  onDismissBackupNotice,
  onPrimaryAction,
}) => {
  const isSimple = interfaceMode === 'simple';
  const ctaLabel = isSimple ? 'Quotation' : 'Export CNC';

  return (
    <header className="no-print sticky top-0 z-30 shrink-0 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
      <div className="w-full px-3 sm:px-4 h-11 flex items-center justify-between gap-2.5 overflow-x-auto no-scrollbar">
        {/* Left: Brand + Active Job Switcher + Quick Command Launcher */}
        <div className="flex items-center gap-2.5 min-w-0 shrink-0">
          <button
            type="button"
            onClick={onSelectHome}
            title="IMfab — Built by Ishan Madhushanka"
            className="text-base font-bold tracking-tight text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0 pr-2.5 border-r border-slate-200 dark:border-slate-800"
          >
            IMfab
          </button>

          {/* Local IndexedDB Job Switcher */}
          <div className="inline-flex items-center gap-1 shrink-0">
            <span title="Stored locally in IndexedDB" className="hidden sm:inline-flex shrink-0">
              <Database className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            </span>
            <select
              aria-label="Active fabrication job"
              value={activeJobId}
              title={(() => {
                const active = jobs.find((j) => j.id === activeJobId);
                if (!active) return 'Active fabrication job';
                return [
                  active.name,
                  active.settings.clientName ? `Client: ${active.settings.clientName}` : '',
                  active.settings.projectDescription || '',
                ]
                  .filter(Boolean)
                  .join(' — ');
              })()}
              onChange={(e) => onSelectJob(e.target.value)}
              className="max-w-36 sm:max-w-52 px-2 py-1 text-xs font-semibold rounded border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
            >
              {jobs.map((job) => (
                <option key={job.id} value={job.id} className="bg-white dark:bg-slate-950">
                  {job.name}
                  {job.settings.clientName ? ` (${job.settings.clientName})` : ''}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={onCreateNewJob}
              title="Create new local job"
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <FolderPlus className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span className="hidden md:inline">New</span>
            </button>
            {jobs.length > 1 && (
              <button
                type="button"
                onClick={onDeleteCurrentJob}
                title="Delete current job"
                aria-label="Delete current job"
                className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded transition-colors shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Instant CAM Command / Fitting Search (Ctrl+K) */}
          <button
            type="button"
            onClick={onOpenCommandPalette}
            title="Quick launch fitting, library item, tab, or action (Ctrl+K)"
            className="hidden sm:inline-flex items-center gap-2 px-2.5 py-1 text-xs rounded border border-slate-200 dark:border-slate-700/90 bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:border-slate-300 dark:hover:border-slate-600 transition-colors whitespace-nowrap shrink-0"
          >
            <Search className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden lg:inline">Quick add or jump...</span>
            <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-slate-700 rounded px-1">
              Ctrl+K
            </span>
          </button>
        </div>

        {/* Right: Mode Switch, Guidelines, Theme, Connection, Primary Operational Action */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Simple vs Advanced Interface Switch */}
          <div
            role="group"
            aria-label="Interface Mode"
            className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-700 shrink-0"
          >
            <button
              type="button"
              onClick={() => onSwitchMode('simple')}
              className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                isSimple
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Simple
            </button>
            <button
              type="button"
              onClick={() => onSwitchMode('advanced')}
              className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                !isSimple
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Advanced
            </button>
          </div>

          {!isSimple && (
            <button
              type="button"
              onClick={onOpenGuidelines}
              title={`Active guidelines: ${guidelinesSummary}`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span className="hidden md:inline">Guidelines</span>
              <span className="hidden 2xl:inline font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                {guidelinesSummary}
              </span>
            </button>
          )}

          {onToggleLayoutLock && (
            <button
              type="button"
              onClick={onToggleLayoutLock}
              title={
                layoutLocked
                  ? 'Layout is locked — click to unlock drag resizing'
                  : 'Lock workspace layout and panel sizes'
              }
              aria-label={layoutLocked ? 'Unlock workspace layout' : 'Lock workspace layout'}
              className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                layoutLocked
                  ? 'border-amber-400/70 bg-amber-50 dark:bg-amber-950/45 text-amber-700 dark:text-amber-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {layoutLocked ? (
                <Lock className="w-3.5 h-3.5" />
              ) : (
                <Unlock className="w-3.5 h-3.5" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onToggleDark}
            aria-label={isDark ? 'Switch to soft grey theme' : 'Switch to dark theme'}
            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            {isDark ? (
              <Sun className="w-3.5 h-3.5 text-amber-400" />
            ) : (
              <Moon className="w-3.5 h-3.5 text-slate-600" />
            )}
          </button>

          {/* Online / Offline PWA Status */}
          <div
            role="status"
            aria-live="polite"
            title={
              isOnline
                ? 'Online — Local fabrication + AI scan ready'
                : 'Offline Mode — Fabrication, nesting, DXF & exports running locally'
            }
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono font-medium rounded border whitespace-nowrap shrink-0 ${
              isOnline
                ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-300'
                : 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/45 text-amber-800 dark:text-amber-300'
            }`}
          >
            {isOnline ? (
              <Wifi className="w-3 h-3 shrink-0" />
            ) : (
              <WifiOff className="w-3 h-3 shrink-0" />
            )}
            <span className="hidden xl:inline">{isOnline ? 'Online' : 'Offline'}</span>
          </div>

          <PWAInstallButton />

          <button
            type="button"
            onClick={onPrimaryAction}
            className="px-3 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 active:bg-blue-800 rounded transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            {ctaLabel}
          </button>
        </div>
      </div>

      {backupNotice && (
        <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900">
          <div className="w-full px-4 py-1 flex items-center justify-between text-xs">
            <span
              className={
                backupNotice.type === 'ok'
                  ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                  : 'text-red-700 dark:text-red-400 font-medium'
              }
            >
              {backupNotice.text}
            </span>
            <button
              type="button"
              onClick={onDismissBackupNotice}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
    </header>
  );
};

export const BottomWorkflowDock: React.FC<BottomWorkflowDockProps> = ({
  activeTab,
  interfaceMode,
  enableAiTakeoff = true,
  projectTotals,
  onSelectTab,
  onExportBackupJson,
  onTriggerImportJson,
}) => {
  const tabs =
    interfaceMode === 'simple'
      ? SIMPLE_TABS
      : enableAiTakeoff
        ? ADVANCED_TABS
        : [
            { id: 'cutting-list' as WorkflowTab, label: '1. Cutting List', keyHint: 'Alt+1' },
            { id: 'nesting' as WorkflowTab, label: '2. Sheet Nesting', keyHint: 'Alt+2' },
            { id: 'export' as WorkflowTab, label: '3. CNC & Quote', keyHint: 'Alt+3' },
            { id: 'settings' as WorkflowTab, label: '4. Master Settings', keyHint: 'Alt+4' },
          ];

  return (
    <footer className="no-print sticky bottom-0 z-30 shrink-0 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
      <div className="w-full px-3 sm:px-4 h-9 flex items-center justify-between gap-3 overflow-x-auto no-scrollbar">
        {/* Bottom Workflow Navigation Tabs */}
        <nav
          aria-label="Workflow steps"
          className="flex items-center gap-0.5 sm:gap-1 shrink-0"
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                title={`${tab.label} (${tab.keyHint})`}
                className={`relative px-2.5 sm:px-3 h-9 text-xs font-medium whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-blue-600 ${
                  isActive
                    ? 'text-blue-600 dark:text-blue-400 font-semibold bg-blue-50/70 dark:bg-blue-950/35'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-900'
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 top-0 h-0.5 bg-blue-600 dark:bg-blue-400"
                  />
                )}
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Bottom Job Details Summary & Workspace JSON Backup */}
        <div className="flex items-center gap-3 shrink-0">
          <div className="hidden md:flex items-center gap-2 font-mono tabular-nums text-[11px] whitespace-nowrap">
            <span className="text-slate-600 dark:text-slate-400">
              {projectTotals.itemCount} Items
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
            <span className="text-slate-600 dark:text-slate-400">
              {projectTotals.totalParts} Blanks
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
            <span className="text-slate-600 dark:text-slate-400">
              {projectTotals.totalArea.toFixed(2)} m²
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
            <span className="text-slate-800 dark:text-slate-200 font-medium">
              {projectTotals.totalWeight.toFixed(1)} kg
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
            <span className="text-blue-600 dark:text-blue-400 font-semibold">
              {projectTotals.totalCorners} Corners
            </span>
          </div>

          <div className="inline-flex items-center rounded border border-slate-200 dark:border-slate-700/90 bg-white dark:bg-slate-900 overflow-hidden shrink-0">
            <button
              type="button"
              onClick={onExportBackupJson}
              title="Export all jobs, library items & nesting settings to JSON"
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3 h-3 text-blue-600 dark:text-blue-400" />
              <span className="hidden sm:inline">Export</span>
            </button>
            <button
              type="button"
              onClick={onTriggerImportJson}
              title="Restore jobs, library items & settings from JSON backup"
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border-l border-slate-200 dark:border-slate-700/90 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
              <span className="hidden sm:inline">Import</span>
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
};

import React from 'react';
import {
  Database,
  Download,
  FolderPlus,
  Moon,
  SlidersHorizontal,
  Sun,
  Trash2,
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
  jobs: SavedJobRecord[];
  activeJobId: string;
  guidelinesSummary: string;
  backupNotice: { type: 'ok' | 'err'; text: string } | null;
  onSelectHome: () => void;
  onSelectJob: (jobId: string) => void;
  onCreateNewJob: () => void;
  onDeleteCurrentJob: () => void;
  onSwitchMode: (mode: InterfaceMode) => void;
  onOpenGuidelines: () => void;
  onToggleDark: () => void;
  onDismissBackupNotice: () => void;
  onPrimaryAction: () => void;
}

interface BottomWorkflowDockProps {
  activeTab: WorkflowTab;
  interfaceMode: InterfaceMode;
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

const SIMPLE_TABS: { id: WorkflowTab; label: string }[] = [
  { id: 'cutting-list', label: '1. Duct Schedule' },
  { id: 'nesting', label: '2. Sheet Nesting' },
  { id: 'quotation', label: '3. Quotation' },
];

const ADVANCED_TABS: { id: WorkflowTab; label: string }[] = [
  { id: 'takeoff', label: '1. Drawing Takeoff' },
  { id: 'cutting-list', label: '2. Cutting List' },
  { id: 'nesting', label: '3. Sheet Nesting' },
  { id: 'export', label: '4. CNC & Quote' },
  { id: 'settings', label: 'Master Settings' },
];

export const TopNav: React.FC<TopNavProps> = ({
  interfaceMode,
  isOnline,
  isDark,
  jobs,
  activeJobId,
  guidelinesSummary,
  backupNotice,
  onSelectHome,
  onSelectJob,
  onCreateNewJob,
  onDeleteCurrentJob,
  onSwitchMode,
  onOpenGuidelines,
  onToggleDark,
  onDismissBackupNotice,
  onPrimaryAction,
}) => {
  const isSimple = interfaceMode === 'simple';
  const ctaLabel = isSimple ? 'Build Quotation' : 'Export CNC Package';

  return (
    <header className="no-print sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800/90 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 min-h-14 py-1.5 flex flex-wrap items-center justify-between gap-3">
        {/* Left: Brand + Active Job Operations */}
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onSelectHome}
            className="flex flex-col items-start text-left whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-600 rounded leading-tight group pr-2 border-r border-slate-200 dark:border-slate-800"
          >
            <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-white leading-none group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
              IMfab
            </span>
            <span className="text-[10px] font-normal tracking-normal text-slate-500 dark:text-slate-400 mt-0.5 leading-none">
              Built by Ishan Madhushanka
            </span>
          </button>

          {/* Local IndexedDB Job Switcher */}
          <div className="inline-flex items-center gap-1.5">
            <span title="Stored locally in IndexedDB" className="inline-flex shrink-0">
              <Database className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            </span>
            <select
              aria-label="Active fabrication job"
              value={activeJobId}
              onChange={(e) => onSelectJob(e.target.value)}
              className="max-w-44 sm:max-w-56 px-1.5 py-1 text-xs font-semibold rounded border border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-slate-50/70 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
            >
              {jobs.map((job) => (
                <option key={job.id} value={job.id} className="bg-white dark:bg-slate-950">
                  {job.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={onCreateNewJob}
              title="Create new local job in IndexedDB"
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <FolderPlus className="w-3 h-3 text-blue-600 dark:text-blue-400" />
              New Job
            </button>
            {jobs.length > 1 && (
              <button
                type="button"
                onClick={onDeleteCurrentJob}
                title="Delete current local job"
                aria-label="Delete current local job"
                className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded transition-colors shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Right: Mode Switch, Guidelines, Theme, Status, PWA, Primary Operational Action */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Simple vs Advanced Interface Switch */}
          <div
            role="group"
            aria-label="Interface Mode"
            className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800/90 rounded-md border border-slate-200 dark:border-slate-700"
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
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>Guidelines</span>
              <span className="hidden xl:inline font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                {guidelinesSummary}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleDark}
            aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            {isDark ? (
              <Sun className="w-3.5 h-3.5 text-amber-400" />
            ) : (
              <Moon className="w-3.5 h-3.5 text-slate-600" />
            )}
            <span className="hidden md:inline">{isDark ? 'Light' : 'Dark'}</span>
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
            className={`inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-mono font-medium rounded-md border whitespace-nowrap shrink-0 ${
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
            <span className="hidden lg:inline">{isOnline ? 'Online' : 'Offline'}</span>
          </div>

          <PWAInstallButton />

          <button
            type="button"
            onClick={onPrimaryAction}
            className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 active:bg-blue-800 rounded-md shadow-xs transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            {ctaLabel}
          </button>
        </div>
      </div>

      {backupNotice && (
        <div className="border-t border-slate-200/80 dark:border-slate-800/80 bg-slate-50/90 dark:bg-slate-900/90">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-1.5 flex items-center justify-between text-xs">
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
  projectTotals,
  onSelectTab,
  onExportBackupJson,
  onTriggerImportJson,
}) => {
  const tabs = interfaceMode === 'simple' ? SIMPLE_TABS : ADVANCED_TABS;

  return (
    <footer className="no-print sticky bottom-0 z-30 border-t border-slate-200 dark:border-slate-800/90 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 flex flex-wrap items-center justify-between gap-3">
        {/* Bottom Workflow Navigation Tabs */}
        <nav
          aria-label="Workflow steps"
          className="flex items-center gap-1 sm:gap-2 overflow-x-auto no-scrollbar"
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                className={`relative px-3 py-3 text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-blue-600 ${
                  isActive
                    ? 'text-blue-600 dark:text-blue-400 font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-2 top-0 h-0.5 bg-blue-600 dark:bg-blue-400 rounded-full"
                  />
                )}
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Bottom Job Details Summary & Workspace JSON Backup */}
        <div className="flex flex-wrap items-center gap-3 py-1.5 shrink-0">
          <div className="hidden md:flex items-center gap-2 font-mono tabular-nums text-[11px]">
            <span className="text-slate-600 dark:text-slate-400">
              {projectTotals.itemCount} Items
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
            <span className="text-slate-600 dark:text-slate-400">
              {projectTotals.totalParts} Parts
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

          <div className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700/90 bg-white dark:bg-slate-900 overflow-hidden">
            <button
              type="button"
              onClick={onExportBackupJson}
              title="Export all jobs, guidelines, cutting lists & nesting settings to JSON"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3 h-3 text-blue-600 dark:text-blue-400" />
              <span>Export JSON</span>
            </button>
            <button
              type="button"
              onClick={onTriggerImportJson}
              title="Restore jobs, guidelines & settings from a JSON backup"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium border-l border-slate-200 dark:border-slate-700/90 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
              <span>Import JSON</span>
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
};

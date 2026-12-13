import React from 'react';
import { Wifi, WifiOff } from 'lucide-react';
import { InterfaceMode, WorkflowTab } from '../types/duct';
import { PWAInstallButton } from './PWAInstallButton';

interface TopNavProps {
  activeTab: WorkflowTab;
  interfaceMode: InterfaceMode;
  isOnline: boolean;
  onSelectTab: (tab: WorkflowTab) => void;
  onPrimaryAction: () => void;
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
  activeTab,
  interfaceMode,
  isOnline,
  onSelectTab,
  onPrimaryAction,
}) => {
  const tabs = interfaceMode === 'simple' ? SIMPLE_TABS : ADVANCED_TABS;
  const ctaLabel =
    interfaceMode === 'simple' ? 'Build Quotation' : 'Export CNC Package';

  return (
    <header className="no-print sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800/90 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md">
      <div className="max-w-[1440px] mx-auto px-6 h-14 flex items-center justify-between gap-6">
        <button
          type="button"
          onClick={() => onSelectTab('cutting-list')}
          className="flex flex-col items-start text-left whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-600 rounded leading-tight group"
        >
          <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-white leading-none group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
            IMfab
          </span>
          <span className="text-[10px] font-normal tracking-normal text-slate-500 dark:text-slate-400 mt-0.5 leading-none">
            Built by Ishan Madhushanka
          </span>
        </button>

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
                className={`relative px-3 py-4 text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-blue-600 ${
                  isActive
                    ? 'text-blue-600 dark:text-blue-400 font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {tab.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-2 bottom-0 h-0.5 bg-blue-600 dark:bg-blue-400 rounded-full"
                  />
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          {/* Online / Offline PWA Status Indicator */}
          <div
            role="status"
            aria-live="polite"
            title={
              isOnline
                ? 'Online — Local fabrication + Gemini AI scan ready'
                : 'Offline Mode — Fabrication, nesting, DXF & exports running locally'
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono font-medium rounded-md border whitespace-nowrap shrink-0 ${
              isOnline
                ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-300'
                : 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/45 text-amber-800 dark:text-amber-300'
            }`}
          >
            {isOnline ? (
              <Wifi className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="hidden sm:inline">{isOnline ? 'Online' : 'Offline'}</span>
          </div>

          <PWAInstallButton />

          <button
            type="button"
            onClick={onPrimaryAction}
            className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 active:bg-blue-800 rounded-md shadow-xs transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            {ctaLabel}
          </button>
        </div>
      </div>
    </header>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  FileCode2,
  FolderPlus,
  Layers,
  Lock,
  Monitor,
  Moon,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Sun,
  Unlock,
  X,
} from 'lucide-react';
import {
  CustomDuctTemplate,
  DuctItem,
  FittingType,
  InterfaceMode,
  ItemLibraryEntry,
  SavedJobRecord,
  WorkflowTab,
} from '../types/duct';
import { RECTANGULAR_FITTING_TYPES, ROUND_FITTING_TYPES } from '../lib/constants';
import { FittingGlyph } from './FittingGlyph';

interface CommandAction {
  id: string;
  group: 'Workflow' | 'Add Rectangular' | 'Add Round' | 'Item Library' | 'DXF Library' | 'Job Items' | 'Jobs' | 'Actions';
  title: string;
  subtitle?: string;
  shortcut?: string;
  icon: React.ReactNode;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  interfaceMode: InterfaceMode;
  enableAiTakeoff?: boolean;
  isDark: boolean;
  layoutLocked?: boolean;
  isManualNestActive: boolean;
  items: DuctItem[];
  jobs: SavedJobRecord[];
  activeJobId: string;
  itemLibrary: ItemLibraryEntry[];
  customLibrary: CustomDuctTemplate[];
  onSelectTab: (tab: WorkflowTab) => void;
  onAddFitting: (type: FittingType) => void;
  onAddLibraryItem: (entry: ItemLibraryEntry) => void;
  onAddCustomTemplate: (tpl: CustomDuctTemplate) => void;
  onSelectItem: (id: string) => void;
  onSelectJob: (id: string) => void;
  onCreateNewJob: () => void;
  onToggleDark: () => void;
  onToggleLayoutLock?: () => void;
  onAutoFitLayout?: () => void;
  onSwitchMode: (mode: InterfaceMode) => void;
  onResetAutoNest: () => void;
  onExportJson: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  interfaceMode,
  enableAiTakeoff = true,
  isDark,
  layoutLocked = false,
  isManualNestActive,
  items,
  jobs,
  activeJobId,
  itemLibrary,
  customLibrary,
  onSelectTab,
  onAddFitting,
  onAddLibraryItem,
  onAddCustomTemplate,
  onSelectItem,
  onSelectJob,
  onCreateNewJob,
  onToggleDark,
  onToggleLayoutLock,
  onAutoFitLayout,
  onSwitchMode,
  onResetAutoNest,
  onExportJson,
}) => {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setCursor(0);
      window.setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  const actions = useMemo<CommandAction[]>(() => {
    const list: CommandAction[] = [];

    const tabs: { id: WorkflowTab; label: string; key: string }[] =
      interfaceMode === 'simple'
        ? [
            { id: 'cutting-list', label: 'Duct Schedule', key: 'Alt+1' },
            { id: 'nesting', label: 'Sheet Nesting', key: 'Alt+2' },
            { id: 'quotation', label: 'Quotation', key: 'Alt+3' },
          ]
        : enableAiTakeoff
          ? [
              { id: 'takeoff', label: 'Drawing Takeoff', key: 'Alt+1' },
              { id: 'cutting-list', label: 'Cutting List Workbench', key: 'Alt+2' },
              { id: 'nesting', label: 'Sheet Nesting', key: 'Alt+3' },
              { id: 'export', label: 'CNC & Quote Export', key: 'Alt+4' },
              { id: 'settings', label: 'Master Settings', key: 'Alt+5' },
            ]
          : [
              { id: 'cutting-list', label: 'Cutting List Workbench', key: 'Alt+1' },
              { id: 'nesting', label: 'Sheet Nesting', key: 'Alt+2' },
              { id: 'export', label: 'CNC & Quote Export', key: 'Alt+3' },
              { id: 'settings', label: 'Master Settings', key: 'Alt+4' },
            ];

    for (const t of tabs) {
      list.push({
        id: `tab-${t.id}`,
        group: 'Workflow',
        title: `Go to ${t.label}`,
        shortcut: t.key,
        icon: t.id === 'settings' ? <Settings className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />,
        run: () => onSelectTab(t.id),
      });
    }

    for (const ft of RECTANGULAR_FITTING_TYPES) {
      list.push({
        id: `add-rect-${ft}`,
        group: 'Add Rectangular',
        title: `Add ${ft}`,
        subtitle: 'Rectangular / Transition fitting',
        icon: <FittingGlyph type={ft} className="w-5 h-4 text-blue-600 dark:text-blue-400" />,
        run: () => {
          onAddFitting(ft);
          onSelectTab('cutting-list');
        },
      });
    }

    for (const ft of ROUND_FITTING_TYPES) {
      list.push({
        id: `add-round-${ft}`,
        group: 'Add Round',
        title: `Add ${ft}`,
        subtitle: 'Round / Spiral ductwork',
        icon: <FittingGlyph type={ft} className="w-5 h-4 text-cyan-600 dark:text-cyan-400" />,
        run: () => {
          onAddFitting(ft);
          onSelectTab('cutting-list');
        },
      });
    }

    for (const entry of itemLibrary) {
      list.push({
        id: `lib-${entry.id}`,
        group: 'Item Library',
        title: `${entry.code} — ${entry.name}`,
        subtitle: entry.default_material,
        icon: <BookOpen className="w-4 h-4 text-amber-600 dark:text-amber-400" />,
        run: () => {
          onAddLibraryItem(entry);
          onSelectTab('cutting-list');
        },
      });
    }

    for (const tpl of customLibrary) {
      list.push({
        id: `dxf-${tpl.id}`,
        group: 'DXF Library',
        title: `Add DXF: ${tpl.name}`,
        subtitle: `${Math.round(tpl.bboxWidth)}×${Math.round(tpl.bboxHeight)} mm`,
        icon: <FileCode2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
        run: () => {
          onAddCustomTemplate(tpl);
          onSelectTab('cutting-list');
        },
      });
    }

    for (const it of items) {
      list.push({
        id: `item-${it.id}`,
        group: 'Job Items',
        title: `Item #${it.itemNo} — ${it.tagSystem}`,
        subtitle: `${it.fittingType} · ${it.width1}×${it.depth1} · Qty ${it.quantity}`,
        icon: <Layers className="w-4 h-4 text-slate-500" />,
        run: () => {
          onSelectItem(it.id);
          onSelectTab('cutting-list');
        },
      });
    }

    for (const job of jobs) {
      if (job.id === activeJobId) continue;
      list.push({
        id: `job-${job.id}`,
        group: 'Jobs',
        title: `Switch job: ${job.name}`,
        subtitle: `${job.items.length} item(s)`,
        icon: <Plus className="w-4 h-4 text-slate-500" />,
        run: () => onSelectJob(job.id),
      });
    }

    list.push({
      id: 'act-new-job',
      group: 'Actions',
      title: 'Create New Job',
      icon: <FolderPlus className="w-4 h-4 text-blue-600 dark:text-blue-400" />,
      run: onCreateNewJob,
    });
    if (isManualNestActive) {
      list.push({
        id: 'act-reset-nest',
        group: 'Actions',
        title: 'Reset Auto-Nest Layout',
        icon: <RotateCcw className="w-4 h-4 text-amber-600 dark:text-amber-400" />,
        run: () => {
          onResetAutoNest();
          onSelectTab('nesting');
        },
      });
    }
    list.push({
      id: 'act-toggle-mode',
      group: 'Actions',
      title: `Switch to ${interfaceMode === 'simple' ? 'Advanced' : 'Simple'} Mode`,
      icon: <ArrowRight className="w-4 h-4 text-slate-500" />,
      run: () => onSwitchMode(interfaceMode === 'simple' ? 'advanced' : 'simple'),
    });
    if (onToggleLayoutLock) {
      list.push({
        id: 'act-toggle-layout-lock',
        group: 'Actions',
        title: layoutLocked ? 'Unlock Workspace Layout' : 'Lock Workspace Layout',
        subtitle: layoutLocked
          ? 'Allow dragging splitters & resizing panels'
          : 'Prevent accidental panel resizing',
        icon: layoutLocked ? (
          <Unlock className="w-4 h-4 text-amber-500" />
        ) : (
          <Lock className="w-4 h-4 text-slate-500" />
        ),
        run: onToggleLayoutLock,
      });
    }
    if (onAutoFitLayout) {
      list.push({
        id: 'act-autofit-layout',
        group: 'Actions',
        title: 'Auto-Fit Layout to Screen Size',
        subtitle: 'Optimize widths, scale & nesting height for this monitor',
        icon: <Monitor className="w-4 h-4 text-blue-600 dark:text-blue-400" />,
        run: onAutoFitLayout,
      });
    }
    list.push({
      id: 'act-toggle-theme',
      group: 'Actions',
      title: `Switch to ${isDark ? 'Soft Grey' : 'Dark'} Theme`,
      icon: isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-600" />,
      run: onToggleDark,
    });
    list.push({
      id: 'act-export-json',
      group: 'Actions',
      title: 'Export Workspace JSON Backup',
      icon: <ArrowRight className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
      run: onExportJson,
    });

    return list;
  }, [
    interfaceMode,
    isDark,
    layoutLocked,
    isManualNestActive,
    items,
    jobs,
    activeJobId,
    itemLibrary,
    customLibrary,
    onSelectTab,
    onAddFitting,
    onAddLibraryItem,
    onAddCustomTemplate,
    onSelectItem,
    onSelectJob,
    onCreateNewJob,
    onToggleDark,
    onToggleLayoutLock,
    onAutoFitLayout,
    onSwitchMode,
    onResetAutoNest,
    onExportJson,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions.slice(0, 24);
    return actions
      .filter(
        (a) =>
          a.title.toLowerCase().includes(q) ||
          a.group.toLowerCase().includes(q) ||
          (a.subtitle?.toLowerCase().includes(q) ?? false)
      )
      .slice(0, 30);
  }, [actions, query]);

  useEffect(() => {
    if (cursor >= filtered.length) setCursor(0);
  }, [filtered.length, cursor]);

  if (!open) return null;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-4 bg-slate-950/60 backdrop-blur-[2px]"
      onMouseDown={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Quick Command & Fitting Launcher"
        className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setCursor(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setCursor((c) => (filtered.length > 0 ? (c + 1) % filtered.length : 0));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setCursor((c) =>
                  filtered.length > 0 ? (c - 1 + filtered.length) % filtered.length : 0
                );
              } else if (e.key === 'Enter' && filtered[cursor]) {
                e.preventDefault();
                filtered[cursor].run();
                onClose();
              }
            }}
            placeholder="Add fitting, jump to item, switch tab, or run action..."
            className="flex-1 text-sm bg-transparent text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick search"
            className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto py-1.5 divide-y divide-slate-100 dark:divide-slate-800/60">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No matching fittings, items, or commands for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            filtered.map((action, idx) => {
              const active = idx === cursor;
              return (
                <button
                  key={action.id}
                  type="button"
                  onMouseEnter={() => setCursor(idx)}
                  onClick={() => {
                    action.run();
                    onClose();
                  }}
                  className={`w-full px-3.5 py-2 flex items-center justify-between gap-3 text-left transition-colors ${
                    active
                      ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-900 dark:text-blue-100'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-6 flex items-center justify-center shrink-0">
                      {action.icon}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{action.title}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {action.group}
                        {action.subtitle ? ` · ${action.subtitle}` : ''}
                      </div>
                    </div>
                  </div>
                  {action.shortcut && (
                    <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
                      {action.shortcut}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>

        <div className="px-3.5 py-1.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/70 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <span>↑↓ navigate · Enter run · Esc close</span>
          <span className="font-mono">Ctrl+K</span>
        </div>
      </div>
    </div>
  );
};

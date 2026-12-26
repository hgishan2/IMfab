import React, { useEffect, useRef, useState } from 'react';
import { FolderPlus, X } from 'lucide-react';

export interface NewJobFormValues {
  projectName: string;
  clientName: string;
  projectDescription: string;
  inheritSettings: boolean;
}

interface NewJobModalProps {
  open: boolean;
  defaultProjectName: string;
  defaultClientName?: string;
  onClose: () => void;
  onCreate: (values: NewJobFormValues) => void;
}

export const NewJobModal: React.FC<NewJobModalProps> = ({
  open,
  defaultProjectName,
  defaultClientName = '',
  onClose,
  onCreate,
}) => {
  const [projectName, setProjectName] = useState(defaultProjectName);
  const [clientName, setClientName] = useState(defaultClientName);
  const [projectDescription, setProjectDescription] = useState('');
  const [inheritSettings, setInheritSettings] = useState(true);
  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setProjectName(defaultProjectName);
    setClientName(defaultClientName);
    setProjectDescription('');
    setInheritSettings(true);
    const timer = window.setTimeout(() => {
      nameInputRef.current?.focus();
      nameInputRef.current?.select();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [open, defaultProjectName, defaultClientName]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanProject = projectName.trim() || defaultProjectName;
    onCreate({
      projectName: cleanProject,
      clientName: clientName.trim(),
      projectDescription: projectDescription.trim(),
      inheritSettings,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-job-modal-title"
        className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
          <div className="flex items-center gap-2">
            <FolderPlus className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <h2
              id="new-job-modal-title"
              className="text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              Create New Local Job
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3.5">
          <div>
            <label
              htmlFor="new-job-project-name"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1"
            >
              Project Name <span className="text-red-500">*</span>
            </label>
            <input
              ref={nameInputRef}
              id="new-job-project-name"
              type="text"
              required
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              placeholder="e.g., West Tower HVAC Supply Riser"
              className="w-full px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label
              htmlFor="new-job-client-name"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1"
            >
              Client Name / Mechanical Contractor
            </label>
            <input
              id="new-job-client-name"
              type="text"
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder="e.g., Apex Mechanical Contractors"
              className="w-full px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label
              htmlFor="new-job-description"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1"
            >
              Project Description / Site Notes
            </label>
            <textarea
              id="new-job-description"
              rows={2}
              value={projectDescription}
              onChange={(e) => setProjectDescription(e.target.value)}
              placeholder="Scope, floor/zone, duct pressure class, or delivery schedule..."
              className="w-full px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600 resize-y"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer pt-0.5">
            <input
              type="checkbox"
              checked={inheritSettings}
              onChange={(e) => setInheritSettings(e.target.checked)}
              className="w-4 h-4 accent-blue-600 rounded"
            />
            <span>Carry over current Master Settings &amp; Manufacturer branding</span>
          </label>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-blue-600 hover:bg-blue-700 text-white transition-colors"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              Create Local Job
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

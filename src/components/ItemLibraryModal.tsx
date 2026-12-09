import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Edit3,
  PackageCheck,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  CustomFieldDefinition,
  CustomSpecsRecord,
  FabricationSettings,
  FittingType,
  ItemLibraryCategory,
  ItemLibraryEntry,
  ItemSpecTemplateKey,
} from '../types/duct';
import { FITTING_TYPES } from '../lib/constants';
import {
  ITEM_LIBRARY_CATEGORIES,
  MATERIAL_PRESETS,
  createBlankCustomField,
  formatCategoryLabel,
} from '../lib/itemLibrary';

interface ItemLibraryModalProps {
  open: boolean;
  onClose: () => void;
  library: ItemLibraryEntry[];
  settings: FabricationSettings;
  onSaveEntry: (entry: ItemLibraryEntry) => void;
  onDeleteEntry: (entryId: string) => void;
  onAddEntryToJob: (entry: ItemLibraryEntry) => void;
}

const SPEC_TEMPLATE_OPTIONS: { key: ItemSpecTemplateKey; label: string }[] = [
  { key: 'generic', label: 'Generic / Custom Specification Fields' },
  { key: 'vcd', label: 'VCD Damper (Shape, Blade Action, Operation, Seal)' },
  { key: 'kitchen_hood_island', label: 'Kitchen Hood - Island (L/W/H, Spigot, Baffles, Lights)' },
  { key: 'kitchen_hood_wall', label: 'Kitchen Hood - Wall (Front/Rear H, Spigot, Baffles)' },
  { key: 'filter_box', label: 'Filter Box (Inlet/Outlet, Stages, Filter Size, Access)' },
  { key: 'vav_box', label: 'VAV Box Assembly (Type, Dia, CFM, Lining, Supply Scope)' },
  { key: 'gooseneck', label: 'Gooseneck Duct (180°/135°, Radius, Drop, Bird Mesh)' },
];

export const ItemLibraryModal: React.FC<ItemLibraryModalProps> = ({
  open,
  onClose,
  library,
  onSaveEntry,
  onDeleteEntry,
  onAddEntryToJob,
}) => {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState<boolean>(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Editor Form State
  const [formCode, setFormCode] = useState<string>('');
  const [formName, setFormName] = useState<string>('');
  const [formCategory, setFormCategory] = useState<string>('Custom');
  const [formMaterial, setFormMaterial] = useState<string>('GI 1.0mm');
  const [formBoughtOut, setFormBoughtOut] = useState<boolean>(false);
  const [formTemplate, setFormTemplate] = useState<ItemSpecTemplateKey>('generic');
  const [formFittingType, setFormFittingType] = useState<FittingType>('Straight Duct');
  const [formDescription, setFormDescription] = useState<string>('');
  const [formDefaultSpecs, setFormDefaultSpecs] = useState<CustomSpecsRecord>({});
  const [formCustomFields, setFormCustomFields] = useState<CustomFieldDefinition[]>([]);
  const [formIsBuiltIn, setFormIsBuiltIn] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const filteredLibrary = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return library.filter((entry) => {
      if (categoryFilter !== 'ALL' && entry.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        entry.code.toLowerCase().includes(q) ||
        entry.name.toLowerCase().includes(q) ||
        entry.default_material.toLowerCase().includes(q) ||
        formatCategoryLabel(entry.category).toLowerCase().includes(q) ||
        (entry.description ?? '').toLowerCase().includes(q)
      );
    });
  }, [library, searchQuery, categoryFilter]);

  if (!open) return null;

  const startCreate = () => {
    setIsCreating(true);
    setEditingEntryId(null);
    setFormError(null);
    setFormCode(`CUST-${String(library.length + 1).padStart(2, '0')}`);
    setFormName('');
    setFormCategory('Custom');
    setFormMaterial('GI 1.0mm');
    setFormBoughtOut(false);
    setFormTemplate('generic');
    setFormFittingType('Straight Duct');
    setFormDescription('');
    setFormDefaultSpecs({ width_mm: 400, height_or_dia_mm: 300, depth_mm: 400 });
    setFormCustomFields([
      { key: 'width_mm', label: 'Width', type: 'number', unit: 'mm', defaultValue: 400 },
      { key: 'height_or_dia_mm', label: 'Height', type: 'number', unit: 'mm', defaultValue: 300 },
      { key: 'depth_mm', label: 'Length / Depth', type: 'number', unit: 'mm', defaultValue: 400 },
    ]);
    setFormIsBuiltIn(false);
  };

  const startEdit = (entry: ItemLibraryEntry) => {
    setIsCreating(false);
    setEditingEntryId(entry.id);
    setFormError(null);
    setFormCode(entry.code);
    setFormName(entry.name);
    setFormCategory(entry.category);
    setFormMaterial(entry.default_material);
    setFormBoughtOut(entry.has_bought_out_parts);
    setFormTemplate(entry.spec_template);
    setFormFittingType(entry.default_fitting_type);
    setFormDescription(entry.description ?? '');
    setFormDefaultSpecs({ ...entry.default_specs });
    setFormCustomFields(entry.custom_fields ? entry.custom_fields.map((f) => ({ ...f })) : []);
    setFormIsBuiltIn(Boolean(entry.is_built_in));
  };

  const cancelEditor = () => {
    setIsCreating(false);
    setEditingEntryId(null);
    setFormError(null);
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = formName.trim();
    const cleanCode = formCode.trim().toUpperCase();
    if (!cleanName || !cleanCode) {
      setFormError('Both Item Code and Item Name are required.');
      return;
    }

    const existing = editingEntryId
      ? library.find((item) => item.id === editingEntryId)
      : undefined;

    const nextDefaults: CustomSpecsRecord = { ...formDefaultSpecs };
    if (formTemplate === 'generic') {
      for (const cf of formCustomFields) {
        if (nextDefaults[cf.key] === undefined && cf.defaultValue !== undefined) {
          nextDefaults[cf.key] = cf.defaultValue;
        }
      }
    }

    const now = new Date().toISOString();
    const saved: ItemLibraryEntry = {
      id: existing?.id ?? `lib-custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      code: cleanCode,
      name: cleanName,
      category: formCategory.trim() || 'Custom',
      default_material: formMaterial.trim() || 'GI 1.0mm',
      has_bought_out_parts: formBoughtOut,
      spec_template: formTemplate,
      default_fitting_type: formFittingType,
      description: formDescription.trim() || undefined,
      default_specs: nextDefaults,
      custom_fields: formTemplate === 'generic' ? formCustomFields : existing?.custom_fields,
      is_built_in: formIsBuiltIn,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    onSaveEntry(saved);
    setNotice(existing ? `Updated "${saved.code} — ${saved.name}".` : `Added "${saved.code} — ${saved.name}" to Item Library.`);
    cancelEditor();
  };

  const showEditor = isCreating || editingEntryId !== null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="HVAC Specialized Item Library"
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-6xl max-h-[92vh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
          <div>
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                HVAC Item Library (Master Catalog)
              </h2>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {library.length} items
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Reusable HVAC dampers, kitchen hoods, filter boxes, VAV assemblies, goosenecks, and custom workshop items.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={startCreate}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Library Item
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Item Library"
              className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Search & Category Filter Bar */}
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search code, name, material..."
              className="pl-8 pr-3 py-1.5 text-xs w-64 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md">
            <button
              type="button"
              onClick={() => setCategoryFilter('ALL')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                categoryFilter === 'ALL'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              All ({library.length})
            </button>
            {ITEM_LIBRARY_CATEGORIES.map((cat) => {
              const count = library.filter((item) => item.category === cat.id).length;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoryFilter(cat.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    categoryFilter === cat.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {cat.label} ({count})
                </button>
              );
            })}
          </div>
        </div>

        {notice && (
          <div className="px-5 py-2 bg-emerald-50 dark:bg-emerald-950/40 border-b border-emerald-200 dark:border-emerald-900 flex items-center justify-between text-xs text-emerald-700 dark:text-emerald-300">
            <span>{notice}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-emerald-600 dark:text-emerald-400 hover:underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Main Content Grid */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
          {/* Catalog List */}
          <div className={`${showEditor ? 'lg:col-span-7' : 'lg:col-span-12'} p-5`}>
            {filteredLibrary.length === 0 ? (
              <div className="py-12 px-6 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg space-y-2">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  No library items match your filter.
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Clear your search or add a new reusable item to the catalog.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      <th className="py-2 pr-3 whitespace-nowrap">Code</th>
                      <th className="py-2 px-3 whitespace-nowrap">Item Name &amp; Category</th>
                      <th className="py-2 px-3 whitespace-nowrap">Default Material</th>
                      <th className="py-2 px-3 whitespace-nowrap">Component Scope</th>
                      <th className="py-2 pl-3 text-right whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {filteredLibrary.map((entry) => {
                      const isEditing = editingEntryId === entry.id;
                      const isConfirmDel = confirmDeleteId === entry.id;
                      return (
                        <tr
                          key={entry.id}
                          className={`transition-colors ${
                            isEditing
                              ? 'bg-blue-50/70 dark:bg-blue-950/35'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <td className="py-2.5 pr-3 font-mono font-bold text-blue-600 dark:text-blue-400 whitespace-nowrap align-top">
                            {entry.code}
                          </td>
                          <td className="py-2.5 px-3 align-top">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {entry.name}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {formatCategoryLabel(entry.category)}
                              {entry.description ? ` · ${entry.description}` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-slate-700 dark:text-slate-200 whitespace-nowrap align-top">
                            {entry.default_material}
                          </td>
                          <td className="py-2.5 px-3 align-top whitespace-nowrap">
                            {entry.has_bought_out_parts ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-amber-300 dark:border-amber-700/70 bg-amber-50/80 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-[11px] font-medium">
                                <PackageCheck className="w-3 h-3 shrink-0" />
                                Bought-Out / Free-Issue
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                Sheet Metal Fabricated
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 pl-3 text-right align-top whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  onAddEntryToJob(entry);
                                  onClose();
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded transition-colors"
                              >
                                <Plus className="w-3 h-3" />
                                Add to Job
                              </button>
                              <button
                                type="button"
                                onClick={() => startEdit(entry)}
                                title="Edit library item"
                                aria-label={`Edit ${entry.name}`}
                                className="p-1.5 rounded text-slate-400 hover:text-blue-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              {!entry.is_built_in && (
                                isConfirmDel ? (
                                  <span className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onDeleteEntry(entry.id);
                                        setConfirmDeleteId(null);
                                        if (editingEntryId === entry.id) cancelEditor();
                                      }}
                                      className="px-2 py-1 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded"
                                    >
                                      Confirm
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(null)}
                                      className="px-1.5 py-1 text-[11px] text-slate-500"
                                    >
                                      No
                                    </button>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(entry.id)}
                                    title="Delete custom library item"
                                    aria-label={`Delete ${entry.name}`}
                                    className="p-1.5 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Add / Edit Form Panel */}
          {showEditor && (
            <form onSubmit={handleSubmitForm} className="lg:col-span-5 p-5 space-y-3.5 bg-slate-50/70 dark:bg-slate-950/50">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
                <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  {isCreating ? 'New Library Catalog Item' : `Edit ${formCode}`}
                </h3>
                <button
                  type="button"
                  onClick={cancelEditor}
                  className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  Cancel
                </button>
              </div>

              {formError && (
                <div className="p-2.5 rounded border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Item Code
                  </label>
                  <input
                    type="text"
                    required
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value)}
                    placeholder="e.g. ACC-NRD"
                    className="w-full px-2.5 py-1.5 font-mono uppercase rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Category
                  </label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value as ItemLibraryCategory)}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {ITEM_LIBRARY_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="col-span-2">
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Item Name
                  </label>
                  <input
                    type="text"
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="e.g. Motorized Fire & Smoke Damper"
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <div className="col-span-2">
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Default Material
                  </label>
                  <div className="flex gap-2">
                    <select
                      value={MATERIAL_PRESETS.includes(formMaterial) ? formMaterial : '__custom__'}
                      onChange={(e) => {
                        if (e.target.value !== '__custom__') setFormMaterial(e.target.value);
                      }}
                      className="w-40 px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {MATERIAL_PRESETS.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                      {!MATERIAL_PRESETS.includes(formMaterial) && (
                        <option value="__custom__">Custom</option>
                      )}
                    </select>
                    <input
                      type="text"
                      value={formMaterial}
                      onChange={(e) => setFormMaterial(e.target.value)}
                      placeholder="Custom material..."
                      className="flex-1 min-w-0 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                </div>

                <div className="col-span-2">
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Dynamic Specification Template
                  </label>
                  <select
                    value={formTemplate}
                    onChange={(e) => setFormTemplate(e.target.value as ItemSpecTemplateKey)}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {SPEC_TEMPLATE_OPTIONS.map((opt) => (
                      <option key={opt.key} value={opt.key}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {formTemplate === 'generic' && (
                  <div className="col-span-2">
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Base 3D / Geometry Envelope Shape
                    </label>
                    <select
                      value={formFittingType}
                      onChange={(e) => setFormFittingType(e.target.value as FittingType)}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {FITTING_TYPES.map((ft) => (
                        <option key={ft} value={ft}>
                          {ft}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="col-span-2">
                  <label className="inline-flex items-center gap-2 cursor-pointer text-xs text-slate-700 dark:text-slate-200 py-1">
                    <input
                      type="checkbox"
                      checked={formBoughtOut}
                      onChange={(e) => setFormBoughtOut(e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-600"
                    />
                    <span>Has Bought-Out / Free-Issue Parts (flag readiness in jobs)</span>
                  </label>
                </div>

                <div className="col-span-2">
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Description / Fabrication Notes
                  </label>
                  <input
                    type="text"
                    value={formDescription}
                    onChange={(e) => setFormDescription(e.target.value)}
                    placeholder="Brief description of scope or standard..."
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              {/* Custom Spec Schema Builder for Generic Items */}
              {formTemplate === 'generic' && (
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                      Custom Specification Fields
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setFormCustomFields((prev) => [...prev, createBlankCustomField()])
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      <Plus className="w-3 h-3" />
                      Add Field
                    </button>
                  </div>

                  <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                    {formCustomFields.map((cf, idx) => (
                      <div
                        key={cf.key}
                        className="grid grid-cols-12 gap-1.5 items-center text-[11px]"
                      >
                        <input
                          type="text"
                          value={cf.label}
                          onChange={(e) =>
                            setFormCustomFields((prev) =>
                              prev.map((f, i) =>
                                i === idx
                                  ? {
                                      ...f,
                                      label: e.target.value,
                                      key:
                                        f.key.startsWith('spec_') || isCreating
                                          ? e.target.value
                                              .toLowerCase()
                                              .replace(/[^a-z0-9]+/g, '_')
                                              .replace(/^_|_$/g, '') || f.key
                                          : f.key,
                                    }
                                  : f
                              )
                            )
                          }
                          placeholder="Label"
                          className="col-span-5 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                        <select
                          value={cf.type}
                          onChange={(e) =>
                            setFormCustomFields((prev) =>
                              prev.map((f, i) =>
                                i === idx
                                  ? { ...f, type: e.target.value as CustomFieldDefinition['type'] }
                                  : f
                              )
                            )
                          }
                          className="col-span-3 px-1.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          <option value="text">Text</option>
                          <option value="number">Number</option>
                          <option value="boolean">Yes/No</option>
                        </select>
                        <input
                          type="text"
                          value={String(cf.defaultValue ?? '')}
                          onChange={(e) =>
                            setFormCustomFields((prev) =>
                              prev.map((f, i) =>
                                i === idx ? { ...f, defaultValue: e.target.value } : f
                              )
                            )
                          }
                          placeholder="Default"
                          className="col-span-3 px-2 py-1 font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setFormCustomFields((prev) => prev.filter((_, i) => i !== idx))
                          }
                          aria-label="Remove field"
                          className="col-span-1 p-1 text-slate-400 hover:text-red-500"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={cancelEditor}
                  className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md"
                >
                  {isCreating ? 'Save to Catalog' : 'Save Changes'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

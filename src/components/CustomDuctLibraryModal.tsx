import React, { ChangeEvent, DragEvent, useMemo, useRef, useState } from 'react';
import {
  FileCode2,
  FolderOpen,
  Layers,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  CustomDuctTemplate,
  FabricationSettings,
  FlangeType,
  GaugeType,
} from '../types/duct';
import { ParsedCustomDxfPreview, parseDxfToCustomTemplate } from '../lib/customLibrary';

interface CustomDuctLibraryModalProps {
  open: boolean;
  onClose: () => void;
  templates: CustomDuctTemplate[];
  settings: FabricationSettings;
  onSaveTemplate: (
    tpl: Omit<CustomDuctTemplate, 'id' | 'createdAt'>
  ) => CustomDuctTemplate;
  onDeleteTemplate: (templateId: string) => void;
  onAddTemplateToList: (tpl: CustomDuctTemplate, qty?: number) => void;
}

function contourToSvgPoints(pts: { x: number; y: number }[]): string {
  return pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
}

export const CustomDuctLibraryModal: React.FC<CustomDuctLibraryModalProps> = ({
  open,
  onClose,
  templates,
  settings,
  onSaveTemplate,
  onDeleteTemplate,
  onAddTemplateToList,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedCustomDxfPreview | null>(null);

  const [tplName, setTplName] = useState<string>('');
  const [tplDepth, setTplDepth] = useState<number>(300);
  const [tplFlange, setTplFlange] = useState<FlangeType>(settings.defaultFlangeType);
  const [tplGauge, setTplGauge] = useState<GaugeType>(settings.defaultGauge);
  const [tplNotes, setTplNotes] = useState<string>('');

  const [libraryQuery, setLibraryQuery] = useState<string>('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const filteredTemplates = useMemo(() => {
    const q = libraryQuery.trim().toLowerCase();
    if (!q) return templates;
    return templates.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.sourceFileName.toLowerCase().includes(q) ||
        (t.notes ?? '').toLowerCase().includes(q)
    );
  }, [templates, libraryQuery]);

  if (!open) return null;

  const processFile = async (file: File) => {
    setParseError(null);
    setStatusNotice(null);
    if (!file.name.toLowerCase().endsWith('.dxf')) {
      setParseError('Please upload an ASCII .dxf file (R12 / 2000 / 2010 format).');
      return;
    }
    try {
      const content = await file.text();
      const result = parseDxfToCustomTemplate(content, file.name, {
        depthMm: 300,
        flangeType: settings.defaultFlangeType,
        gauge: settings.defaultGauge,
      });
      setParsed(result);
      setTplName(result.template.name);
      setTplDepth(result.template.defaultDepthMm);
      setTplFlange(result.template.defaultFlangeType);
      setTplGauge(result.template.defaultGauge);
      setTplNotes('');
    } catch (err) {
      setParsed(null);
      setParseError(
        err instanceof Error
          ? err.message
          : 'Could not parse DXF geometry. Ensure the file is ASCII DXF.'
      );
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) await processFile(file);
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) await processFile(file);
  };

  const buildTemplatePayload = (): Omit<CustomDuctTemplate, 'id' | 'createdAt'> | null => {
    if (!parsed) return null;
    return {
      ...parsed.template,
      name: tplName.trim() || parsed.template.name || 'Custom DXF Part',
      defaultDepthMm: Math.max(25, Number(tplDepth) || 300),
      defaultFlangeType: tplFlange,
      defaultGauge: tplGauge,
      notes: tplNotes.trim() || undefined,
    };
  };

  const handleSaveOnly = () => {
    const payload = buildTemplatePayload();
    if (!payload) return;
    const saved = onSaveTemplate(payload);
    setStatusNotice(`Saved "${saved.name}" to offline Custom DXF Library.`);
    setParsed(null);
  };

  const handleSaveAndAdd = () => {
    const payload = buildTemplatePayload();
    if (!payload) return;
    const saved = onSaveTemplate(payload);
    onAddTemplateToList(saved, 1);
    setParsed(null);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Custom DXF Duct Library"
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
          <div>
            <div className="flex items-center gap-2">
              <FileCode2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Custom DXF Duct Library
              </h2>
              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                ({templates.length} saved offline)
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Upload any ASCII DXF pattern offline to extract outer CUT profiles &amp; MARK/BEND lines, save reusable templates, and nest or export to CNC.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Custom DXF Library"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
          {/* Left: DXF Upload & Inspector */}
          <div className="lg:col-span-5 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                1. Import New DXF Template
              </h3>
              {parsed && (
                <button
                  type="button"
                  onClick={() => {
                    setParsed(null);
                    setParseError(null);
                  }}
                  className="text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  Clear Preview
                </button>
              )}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".dxf"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => void handleDrop(e)}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-lg p-5 text-center cursor-pointer transition-colors ${
                isDragging
                  ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30'
                  : 'border-slate-300 dark:border-slate-700 hover:border-blue-500 dark:hover:border-blue-500 bg-slate-50/60 dark:bg-slate-950/50'
              }`}
            >
              <Upload className="w-6 h-6 mx-auto text-blue-600 dark:text-blue-400 mb-2" />
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Drop .dxf file here or click to browse
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Supports LWPOLYLINE, POLYLINE, LINE, ARC, CIRCLE. Layers matching{' '}
                <span className="font-mono">MARK/BEND/FOLD/SEAM</span> become yellow score lines.
              </p>
            </div>

            {parseError && (
              <div className="p-3 rounded-md border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
                {parseError}
              </div>
            )}

            {statusNotice && (
              <div className="p-3 rounded-md border border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-700 dark:text-emerald-300">
                {statusNotice}
              </div>
            )}

            {parsed && (
              <div className="space-y-3 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 bg-slate-50/60 dark:bg-slate-950/40">
                {/* CAD Preview Box */}
                <div className="rounded border border-slate-800 bg-slate-950 p-3">
                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-300 mb-2">
                    <span className="inline-flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-sky-400" />
                      {parsed.template.bboxWidth.toFixed(1)} × {parsed.template.bboxHeight.toFixed(1)} mm
                    </span>
                    <span className="text-slate-400">
                      {parsed.stats.contourVertices} pts · {parsed.stats.bendLineCount} marks
                    </span>
                  </div>
                  <svg
                    viewBox={`${-parsed.template.bboxWidth * 0.08} ${-parsed.template.bboxHeight * 0.08} ${parsed.template.bboxWidth * 1.16} ${parsed.template.bboxHeight * 1.16}`}
                    className="w-full h-36 block"
                  >
                    <polygon
                      points={contourToSvgPoints(parsed.template.outerContour)}
                      fill="rgba(56, 189, 248, 0.14)"
                      stroke="#38bdf8"
                      strokeWidth={Math.max(1.5, Math.max(parsed.template.bboxWidth, parsed.template.bboxHeight) * 0.006)}
                    />
                    {parsed.template.bendLines.map((bl) => (
                      <line
                        key={bl.id}
                        x1={bl.p1.x}
                        y1={bl.p1.y}
                        x2={bl.p2.x}
                        y2={bl.p2.y}
                        stroke="#f59e0b"
                        strokeWidth={Math.max(1.2, Math.max(parsed.template.bboxWidth, parsed.template.bboxHeight) * 0.005)}
                        strokeDasharray={`${Math.max(4, parsed.template.bboxWidth * 0.015)} ${Math.max(3, parsed.template.bboxWidth * 0.01)}`}
                      />
                    ))}
                  </svg>
                  <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 mt-1.5">
                    <span>Layers: {parsed.stats.layers.join(', ') || '0'}</span>
                    <span>CUT: Cyan · MARK: Amber</span>
                  </div>
                </div>

                {/* Metadata Inputs */}
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="col-span-2">
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Template Name
                    </label>
                    <input
                      type="text"
                      value={tplName}
                      onChange={(e) => setTplName(e.target.value)}
                      placeholder="e.g., Plenum Take-Off Hood"
                      className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      3D Extrusion Depth (mm)
                    </label>
                    <input
                      type="number"
                      min={10}
                      max={5000}
                      step={1}
                      value={tplDepth}
                      onChange={(e) =>
                        setTplDepth(Math.min(5000, Math.max(10, Number(e.target.value) || 200)))
                      }
                      className="w-full px-2.5 py-1.5 font-mono tabular-nums text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Default Gauge
                    </label>
                    <select
                      value={tplGauge}
                      onChange={(e) => setTplGauge(e.target.value as GaugeType)}
                      className="w-full px-2.5 py-1.5 font-mono text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {settings.gaugeProfiles.map((gp) => (
                        <option key={gp.id} value={gp.id}>
                          {gp.id}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="col-span-2">
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Default Flange Profile
                    </label>
                    <select
                      value={tplFlange}
                      onChange={(e) => setTplFlange(e.target.value as FlangeType)}
                      className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {settings.flangeProfiles.map((fp) => (
                        <option key={fp.id} value={fp.name}>
                          {fp.name} (+{fp.allowanceMm} mm)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="col-span-2">
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Shop Notes (optional)
                    </label>
                    <input
                      type="text"
                      value={tplNotes}
                      onChange={(e) => setTplNotes(e.target.value)}
                      placeholder="Fold direction, gasket note..."
                      className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleSaveOnly}
                    className="px-3 py-2 text-xs font-semibold rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  >
                    Save to Library
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveAndAdd}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md text-white bg-blue-600 hover:bg-blue-700 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Save &amp; Add to List
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right: Saved Templates Library */}
          <div className="lg:col-span-7 p-5 flex flex-col space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                2. Saved Custom Duct Items ({templates.length})
              </h3>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={libraryQuery}
                  onChange={(e) => setLibraryQuery(e.target.value)}
                  placeholder="Search saved parts..."
                  className="pl-8 pr-3 py-1.5 text-xs w-52 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            {filteredTemplates.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center py-12 px-6 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50/50 dark:bg-slate-950/30">
                <FolderOpen className="w-8 h-8 text-slate-400 mb-2" />
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {templates.length === 0
                    ? 'Your offline Custom DXF Library is empty.'
                    : 'No saved DXF templates match your search.'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 max-w-sm">
                  Upload any DXF file on the left to save it permanently in IndexedDB for instant reuse across fabrication jobs.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[58vh] overflow-y-auto pr-1">
                {filteredTemplates.map((tpl) => {
                  const isConfirmingDelete = confirmDeleteId === tpl.id;
                  return (
                    <div
                      key={tpl.id}
                      className="flex items-center gap-3.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 hover:border-blue-400 dark:hover:border-blue-600 transition-colors"
                    >
                      {/* Mini SVG Preview */}
                      <div className="w-20 h-16 shrink-0 rounded border border-slate-800 bg-slate-950 p-1.5 flex items-center justify-center">
                        <svg
                          viewBox={`${-tpl.bboxWidth * 0.08} ${-tpl.bboxHeight * 0.08} ${tpl.bboxWidth * 1.16} ${tpl.bboxHeight * 1.16}`}
                          className="w-full h-full block"
                        >
                          <polygon
                            points={contourToSvgPoints(tpl.outerContour)}
                            fill="rgba(56, 189, 248, 0.2)"
                            stroke="#38bdf8"
                            strokeWidth={Math.max(1.8, Math.max(tpl.bboxWidth, tpl.bboxHeight) * 0.012)}
                          />
                          {tpl.bendLines.map((bl) => (
                            <line
                              key={bl.id}
                              x1={bl.p1.x}
                              y1={bl.p1.y}
                              x2={bl.p2.x}
                              y2={bl.p2.y}
                              stroke="#f59e0b"
                              strokeWidth={Math.max(1.4, Math.max(tpl.bboxWidth, tpl.bboxHeight) * 0.01)}
                            />
                          ))}
                        </svg>
                      </div>

                      {/* Metadata */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                            {tpl.name}
                          </span>
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                            {tpl.defaultGauge}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400 mt-0.5">
                          {Math.round(tpl.bboxWidth)} × {Math.round(tpl.bboxHeight)} mm · Depth{' '}
                          {tpl.defaultDepthMm} mm · {tpl.bendLines.length} mark(s)
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          Source: {tpl.sourceFileName} · {tpl.defaultFlangeType}
                          {tpl.notes ? ` · ${tpl.notes}` : ''}
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            onAddTemplateToList(tpl, 1);
                            onClose();
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap"
                        >
                          <Sparkles className="w-3 h-3" />
                          Add to List
                        </button>

                        {isConfirmingDelete ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteTemplate(tpl.id);
                                setConfirmDeleteId(null);
                              }}
                              className="px-2 py-1.5 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded-md"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1.5 text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(tpl.id)}
                            title="Delete saved template"
                            aria-label={`Delete ${tpl.name}`}
                            className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

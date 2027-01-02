import React, { useMemo, useRef, useState } from 'react';
import {
  Upload,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Plus,
  Trash2,
  ArrowRight,
  AlertCircle,
  FileCode,
  FileText,
  Layers,
  CheckSquare,
  WifiOff,
  Cpu,
} from 'lucide-react';
import { DuctItem, FabricationSettings, FittingType } from '../types/duct';
import { FITTING_TYPES, normalizeFittingType } from '../lib/constants';
import {
  extractDxfTakeoffLocally,
  parseDxfDocument,
  ParsedDxfResult,
  SAMPLE_HVAC_DXF,
} from '../lib/dxfTakeoff';
import { loadPdfDocument, PdfDocumentHandle } from '../lib/pdfTakeoff';
import {
  expandTakeoffRowsToDuctItems,
  ExtractedTakeoffRow,
  previewMaxLengthSplit,
  svgElementToPngBase64,
} from '../lib/takeoffSplit';

interface DrawingTakeoffTabProps {
  settings: FabricationSettings;
  items: DuctItem[];
  isOnline: boolean;
  apiAvailable: boolean;
  onImportItems: (newItems: Omit<DuctItem, 'id' | 'itemNo'>[]) => void;
  onReplaceItems: (newItems: Omit<DuctItem, 'id' | 'itemNo'>[]) => void;
  onGoToCuttingList: () => void;
}

type LoadedSource =
  | { kind: 'sample-plan'; fileName: string }
  | { kind: 'image'; fileName: string; dataUrl: string; base64: string; mimeType: string }
  | {
      kind: 'pdf';
      fileName: string;
      handle: PdfDocumentHandle;
      pageNumber: number;
      numPages: number;
      dataUrl: string;
      base64: string;
      width: number;
      height: number;
    }
  | { kind: 'dxf'; fileName: string; parsed: ParsedDxfResult };

export const DrawingTakeoffTab: React.FC<DrawingTakeoffTabProps> = ({
  settings,
  items,
  isOnline,
  apiAvailable,
  onImportItems,
  onReplaceItems,
  onGoToCuttingList,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const viewerSvgRef = useRef<SVGSVGElement>(null);

  const [source, setSource] = useState<LoadedSource>({
    kind: 'sample-plan',
    fileName: 'Sample_Mechanical_Plan_L03.svg',
  });
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState<boolean>(false);
  const [dragOrigin, setDragOrigin] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [isRenderingPage, setIsRenderingPage] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [analysisSummary, setAnalysisSummary] = useState<string | null>(null);
  const [scaleNote, setScaleNote] = useState<string | null>(null);
  const [extractedRows, setExtractedRows] = useState<ExtractedTakeoffRow[]>([]);
  const [pushFeedback, setPushFeedback] = useState<string | null>(null);

  const resetViewport = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handleLoadSampleDxf = () => {
    setErrorMsg(null);
    setPushFeedback(null);
    try {
      const parsed = parseDxfDocument(SAMPLE_HVAC_DXF);
      setSource({
        kind: 'dxf',
        fileName: 'Sample_HVAC_Mechanical.dxf',
        parsed,
      });
      setExtractedRows([]);
      setAnalysisSummary(null);
      setScaleNote(null);
      resetViewport();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse sample DXF.');
    }
  };

  const processUploadedFile = async (file: File) => {
    setErrorMsg(null);
    setPushFeedback(null);
    setExtractedRows([]);
    setAnalysisSummary(null);
    setScaleNote(null);
    resetViewport();

    const lower = file.name.toLowerCase();

    if (lower.endsWith('.dwg')) {
      setErrorMsg(
        `Binary .DWG files ("${file.name}") require export to ASCII .DXF (R12–2018) or .PDF before browser parsing and AI takeoff.`
      );
      return;
    }

    if (lower.endsWith('.dxf')) {
      try {
        const text = await file.text();
        if (text.trimStart().startsWith('AC10')) {
          setErrorMsg(
            `"${file.name}" appears to be a binary DWG/DXB header. Please export as ASCII DXF or PDF.`
          );
          return;
        }
        const parsed = parseDxfDocument(text);
        setSource({ kind: 'dxf', fileName: file.name, parsed });
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Failed to parse DXF file.'
        );
      }
      return;
    }

    if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
      try {
        setIsRenderingPage(true);
        const buf = await file.arrayBuffer();
        const handle = await loadPdfDocument(buf);
        const page1 = await handle.renderPageToPng(1, 2.0);
        setSource({
          kind: 'pdf',
          fileName: file.name,
          handle,
          pageNumber: 1,
          numPages: handle.numPages,
          dataUrl: page1.dataUrl,
          base64: page1.base64,
          width: page1.width,
          height: page1.height,
        });
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Failed to render PDF drawing.'
        );
      } finally {
        setIsRenderingPage(false);
      }
      return;
    }

    if (file.type.startsWith('image/') || /\.(png|jpg|jpeg|webp)$/i.test(lower)) {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          const dataUrl = reader.result;
          const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
          if (match) {
            setSource({
              kind: 'image',
              fileName: file.name,
              dataUrl,
              mimeType: match[1],
              base64: match[2],
            });
          }
        }
      };
      reader.readAsDataURL(file);
      return;
    }

    setErrorMsg('Unsupported file format. Please upload a PDF, DXF, or drawing image (PNG/JPG/WEBP).');
  };

  const handleChangePdfPage = async (nextPage: number) => {
    if (source.kind !== 'pdf') return;
    if (nextPage < 1 || nextPage > source.numPages) return;
    try {
      setIsRenderingPage(true);
      const rendered = await source.handle.renderPageToPng(nextPage, 2.0);
      setSource({
        ...source,
        pageNumber: nextPage,
        dataUrl: rendered.dataUrl,
        base64: rendered.base64,
        width: rendered.width,
        height: rendered.height,
      });
      resetViewport();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to render PDF page.');
    } finally {
      setIsRenderingPage(false);
    }
  };

  const handleExtractDxfLocally = () => {
    if (source.kind !== 'dxf') return;
    setErrorMsg(null);
    setPushFeedback(null);
    const localRows = extractDxfTakeoffLocally(
      source.parsed,
      settings.maxDuctLengthMm
    );
    setExtractedRows(localRows);
    setScaleNote('Client-side ASCII DXF parser (100% offline, mm units)');
    setAnalysisSummary(
      localRows.length > 0
        ? `Extracted ${localRows.length} ductwork callout(s) locally from DXF text annotations without network calls.`
        : 'No W×D dimension text annotations (e.g. "600x400") found in DXF text entities. You can add rows manually on the right.'
    );
  };

  const handleAnalyzeWithGemini = async () => {
    setErrorMsg(null);
    setPushFeedback(null);

    const browserOnline =
      typeof navigator !== 'undefined' ? navigator.onLine : true;
    if (!browserOnline || !isOnline) {
      setErrorMsg(
        'AI scan extraction (PDF / image) requires an internet connection. DXF local extraction and manual cutting list entry remain fully available offline.'
      );
      return;
    }

    if (!apiAvailable) {
      setErrorMsg(
        'The AI extraction service is currently unreachable or not configured. You can still upload/parse DXF files locally or add cutting list items manually.'
      );
      return;
    }

    setIsAnalyzing(true);

    try {
      let payload: Record<string, unknown> = {
        fileName: source.fileName,
        maxDuctLengthMm: settings.maxDuctLengthMm,
      };

      if (source.kind === 'pdf') {
        payload = {
          ...payload,
          sourceType: 'pdf-page',
          pageNumber: source.pageNumber,
          imageBase64: source.base64,
          imageMimeType: 'image/png',
        };
      } else if (source.kind === 'image') {
        payload = {
          ...payload,
          sourceType: 'image',
          imageBase64: source.base64,
          imageMimeType: source.mimeType,
        };
      } else if (source.kind === 'dxf') {
        let pngBase64: string | undefined;
        if (viewerSvgRef.current) {
          pngBase64 = await svgElementToPngBase64(viewerSvgRef.current);
        }
        payload = {
          ...payload,
          sourceType: 'dxf',
          dxfSummary: source.parsed.summary,
          imageBase64: pngBase64,
          imageMimeType: pngBase64 ? 'image/png' : undefined,
        };
      } else if (source.kind === 'sample-plan') {
        if (!viewerSvgRef.current) {
          throw new Error('Drawing viewport not ready.');
        }
        const pngBase64 = await svgElementToPngBase64(viewerSvgRef.current);
        payload = {
          ...payload,
          sourceType: 'image',
          imageBase64: pngBase64,
          imageMimeType: 'image/png',
        };
      }

      const res = await fetch('/api/takeoff/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || `Analysis failed with status ${res.status}`);
      }

      const rawItems = Array.isArray(data.items) ? data.items : [];
      const mapped: ExtractedTakeoffRow[] = rawItems.map(
        (it: Record<string, unknown>, idx: number) => {
          const ft = normalizeFittingType(String(it.fittingType || 'Straight Duct'));
          const w1 = Math.max(50, Number(it.width1) || 400);
          const d1 = Math.max(50, Number(it.depth1) || 250);
          return {
            tempId: `ex-${Date.now()}-${idx}`,
            selected: true,
            tagSystem: String(it.tagSystem || `SA-${String(idx + 1).padStart(2, '0')}`),
            fittingType: ft,
            width1: w1,
            depth1: d1,
            width2: Math.max(50, Number(it.width2) || w1),
            depth2: Math.max(50, Number(it.depth2) || d1),
            lengthOrRadius: Math.max(30, Number(it.lengthOrRadius) || settings.maxDuctLengthMm),
            angle: Number(it.angle) || (ft.includes('Elbow') ? 90 : 0),
            quantity: Math.max(1, Number(it.quantity) || 1),
            confidence:
              it.confidence === 'High' || it.confidence === 'Low' ? it.confidence : 'Medium',
            notes: String(it.notes || ''),
          };
        }
      );

      setAnalysisSummary(String(data.summary || ''));
      setScaleNote(data.scaleNote ? String(data.scaleNote) : null);
      setExtractedRows(mapped);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to analyze drawing.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const updateRow = (tempId: string, patch: Partial<ExtractedTakeoffRow>) => {
    setExtractedRows((prev) =>
      prev.map((r) => (r.tempId === tempId ? { ...r, ...patch } : r))
    );
  };

  const removeRow = (tempId: string) => {
    setExtractedRows((prev) => prev.filter((r) => r.tempId !== tempId));
  };

  const addManualExtractedRow = () => {
    const tagPrefix = settings.fittingDefaults?.defaultTagPrefix?.trim() || 'SA-01';
    setExtractedRows((prev) => [
      ...prev,
      {
        tempId: `ex-${Date.now()}`,
        selected: true,
        tagSystem: tagPrefix,
        fittingType: 'Straight Duct',
        width1: 500,
        depth1: 300,
        width2: 500,
        depth2: 300,
        lengthOrRadius: 2400,
        angle: 0,
        quantity: 1,
        confidence: 'High',
        notes: 'Manual takeoff entry',
      },
    ]);
  };

  const expandedPreview = useMemo(
    () => expandTakeoffRowsToDuctItems(extractedRows, settings),
    [extractedRows, settings]
  );

  const selectedRawCount = useMemo(
    () => extractedRows.filter((r) => r.selected).length,
    [extractedRows]
  );

  const handlePushToCuttingList = (mode: 'append' | 'replace') => {
    if (expandedPreview.length === 0) return;
    if (mode === 'replace') {
      onReplaceItems(expandedPreview);
    } else {
      onImportItems(expandedPreview);
    }
    setPushFeedback(
      `${mode === 'replace' ? 'Replaced cutting list with' : 'Appended'} ${expandedPreview.length} fabricated entries (Max Length ${settings.maxDuctLengthMm} mm applied).`
    );
  };

  // Compute SVG viewBox for DXF or Sample Plan
  const renderLeftViewer = () => {
    if (isRenderingPage) {
      return (
        <div className="h-[360px] lg:h-full lg:flex-1 lg:min-h-0 flex items-center justify-center bg-slate-950 text-xs text-slate-300 font-mono">
          Rendering PDF drawing page...
        </div>
      );
    }

    if (source.kind === 'pdf' || source.kind === 'image') {
      return (
        <div
          onMouseDown={(e) => {
            setDragging(true);
            setDragOrigin({ x: e.clientX, y: e.clientY });
          }}
          onMouseMove={(e) => {
            if (!dragging) return;
            setPan((p) => ({
              x: p.x + (e.clientX - dragOrigin.x),
              y: p.y + (e.clientY - dragOrigin.y),
            }));
            setDragOrigin({ x: e.clientX, y: e.clientY });
          }}
          onMouseUp={() => setDragging(false)}
          onMouseLeave={() => setDragging(false)}
          className="h-[360px] lg:h-full lg:flex-1 lg:min-h-0 bg-slate-950 overflow-hidden flex items-center justify-center cursor-grab active:cursor-grabbing select-none"
        >
          <img
            src={source.dataUrl}
            alt={source.fileName}
            draggable={false}
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transition: dragging ? 'none' : 'transform 120ms ease-out',
            }}
            className="max-h-full max-w-full object-contain pointer-events-none"
          />
        </div>
      );
    }

    if (source.kind === 'dxf') {
      const d = source.parsed;
      const pad = Math.max(d.width, d.height) * 0.08;
      const baseW = d.width + pad * 2;
      const baseH = d.height + pad * 2;
      const viewW = baseW / zoom;
      const viewH = baseH / zoom;
      // CAD Y increases upward; SVG Y increases downward, so we flip Y using -y
      const minSvgY = -d.maxY;
      const viewX = d.minX - pad + (baseW - viewW) / 2 - pan.x;
      const viewY = minSvgY - pad + (baseH - viewH) / 2 - pan.y;
      const sw = Math.max(1.5, viewW * 0.0022);

      return (
        <svg
          ref={viewerSvgRef}
          viewBox={`${viewX} ${viewY} ${viewW} ${viewH}`}
          onMouseDown={(e) => {
            setDragging(true);
            setDragOrigin({ x: e.clientX, y: e.clientY });
          }}
          onMouseMove={(e) => {
            if (!dragging) return;
            const dx = ((e.clientX - dragOrigin.x) / 650) * viewW;
            const dy = ((e.clientY - dragOrigin.y) / 500) * viewH;
            setPan((p) => ({ x: p.x + dx, y: p.y + dy }));
            setDragOrigin({ x: e.clientX, y: e.clientY });
          }}
          onMouseUp={() => setDragging(false)}
          onMouseLeave={() => setDragging(false)}
          className="w-full h-[360px] lg:h-full lg:flex-1 lg:min-h-0 bg-slate-950 cursor-grab active:cursor-grabbing block select-none"
        >
          <rect x={viewX} y={viewY} width={viewW} height={viewH} fill="#09101d" />

          {d.lines.map((ln, idx) => (
            <line
              key={`ln-${idx}`}
              x1={ln.x1}
              y1={-ln.y1}
              x2={ln.x2}
              y2={-ln.y2}
              stroke={ln.layer.includes('RA') ? '#34d399' : '#38bdf8'}
              strokeWidth={sw}
            />
          ))}

          {d.polylines.map((pl, idx) => {
            const pts = pl.points.map((p) => `${p.x},${-p.y}`).join(' ');
            return pl.closed ? (
              <polygon
                key={`pl-${idx}`}
                points={pts}
                fill="none"
                stroke="#38bdf8"
                strokeWidth={sw}
              />
            ) : (
              <polyline
                key={`pl-${idx}`}
                points={pts}
                fill="none"
                stroke="#38bdf8"
                strokeWidth={sw}
              />
            );
          })}

          {d.circles.map((c, idx) => (
            <circle
              key={`c-${idx}`}
              cx={c.cx}
              cy={-c.cy}
              r={c.r}
              fill="none"
              stroke="#60a5fa"
              strokeWidth={sw}
            />
          ))}

          {d.arcs.map((a, idx) => (
            <path
              key={`a-${idx}`}
              d={`M ${a.x1} ${-a.y1} A ${a.r} ${a.r} 0 ${a.largeArc ? 1 : 0} ${a.sweep ? 1 : 0} ${a.x2} ${-a.y2}`}
              fill="none"
              stroke="#38bdf8"
              strokeWidth={sw}
            />
          ))}

          {d.texts.map((t, idx) => (
            <text
              key={`tx-${idx}`}
              x={t.x}
              y={-t.y}
              fill="#fde68a"
              fontSize={Math.max(t.height * 0.9, viewW * 0.015)}
              fontFamily="JetBrains Mono"
            >
              {t.text}
            </text>
          ))}
        </svg>
      );
    }

    // Built-in Sample Mechanical Plan (SVG)
    const viewW = 1000 / zoom;
    const viewH = 600 / zoom;
    const viewX = (1000 - viewW) / 2 - pan.x;
    const viewY = (600 - viewH) / 2 - pan.y;

    return (
      <svg
        ref={viewerSvgRef}
        viewBox={`${viewX} ${viewY} ${viewW} ${viewH}`}
        onMouseDown={(e) => {
          setDragging(true);
          setDragOrigin({ x: e.clientX, y: e.clientY });
        }}
        onMouseMove={(e) => {
          if (!dragging) return;
          const dx = ((e.clientX - dragOrigin.x) / 650) * viewW;
          const dy = ((e.clientY - dragOrigin.y) / 500) * viewH;
          setPan((p) => ({ x: p.x + dx, y: p.y + dy }));
          setDragOrigin({ x: e.clientX, y: e.clientY });
        }}
        onMouseUp={() => setDragging(false)}
        onMouseLeave={() => setDragging(false)}
        className="w-full h-[360px] lg:h-full lg:flex-1 lg:min-h-0 bg-slate-950 cursor-grab active:cursor-grabbing block select-none"
      >
        <defs>
          <pattern id="sample-grid" width="25" height="25" patternUnits="userSpaceOnUse">
            <path d="M 25 0 L 0 0 0 25" fill="none" stroke="rgba(148,163,184,0.12)" strokeWidth="0.7" />
          </pattern>
        </defs>
        <rect x={viewX} y={viewY} width={viewW} height={viewH} fill="#09101d" />
        <rect x={0} y={0} width={1000} height={600} fill="url(#sample-grid)" />

        <rect x={50} y={45} width={900} height={510} fill="none" stroke="#334155" strokeWidth={2} />
        <text x={70} y={78} fill="#94a3b8" fontSize={13} fontFamily="JetBrains Mono" fontWeight="600">
          MECHANICAL HVAC DUCTWORK PLAN — LEVEL 03 (METRIC mm)
        </text>

        {/* AHU */}
        <rect x={80} y={130} width={110} height={85} fill="#172554" stroke="#3b82f6" strokeWidth={1.5} />
        <text x={135} y={176} textAnchor="middle" fill="#93c5fd" fontSize={12} fontFamily="JetBrains Mono">
          AHU-01
        </text>

        {/* SA-01 Main Trunk 3600mm */}
        <rect x={190} y={145} width={280} height={46} fill="rgba(56,189,248,0.18)" stroke="#38bdf8" strokeWidth={1.5} />
        <text x={330} y={134} textAnchor="middle" fill="#e0f2fe" fontSize={12} fontFamily="JetBrains Mono">
          SA-01 · 600×400 · L=3600 mm
        </text>

        {/* 90 Elbow R300 */}
        <path
          d="M 470 145 Q 540 145 540 215 L 494 215 Q 494 191 470 191 Z"
          fill="rgba(56,189,248,0.25)"
          stroke="#38bdf8"
          strokeWidth={1.5}
        />
        <text x={555} y={168} fill="#7dd3fc" fontSize={11} fontFamily="JetBrains Mono">
          SA-01 90° ELBOW (600×400, R=300)
        </text>

        {/* Concentric Reducer 600x400 -> 400x250 L=500 */}
        <polygon
          points="494,215 540,215 532,270 502,270"
          fill="rgba(56,189,248,0.22)"
          stroke="#38bdf8"
          strokeWidth={1.5}
        />
        <text x={552} y={246} fill="#bae6fd" fontSize={11} fontFamily="JetBrains Mono">
          SA-02 CONCENTRIC REDUCER 600×400 → 400×250 (L=500)
        </text>

        {/* SA-02 Branch 2400mm + End Cap */}
        <rect x={502} y={270} width={30} height={190} fill="rgba(56,189,248,0.16)" stroke="#38bdf8" strokeWidth={1.5} />
        <line x1={498} y1={460} x2={536} y2={460} stroke="#f59e0b" strokeWidth={3} />
        <text x={546} y={365} fill="#e0f2fe" fontSize={11} fontFamily="JetBrains Mono">
          SA-02 · 400×250 · L=2400 mm
        </text>
        <text x={546} y={465} fill="#fde68a" fontSize={11} fontFamily="JetBrains Mono">
          SA-02 END CAP (400×250)
        </text>

        {/* RA-01 Return Trunk */}
        <rect x={140} y={385} width={260} height={48} fill="rgba(16,185,129,0.16)" stroke="#34d399" strokeWidth={1.5} />
        <text x={270} y={374} textAnchor="middle" fill="#d1fae5" fontSize={12} fontFamily="JetBrains Mono">
          RA-01 RETURN · 700×400 · L=3000 mm
        </text>
      </svg>
    );
  };

  return (
    <div className="space-y-2.5 lg:space-y-0 lg:h-full lg:flex lg:flex-col lg:gap-2 lg:min-h-0">
      {/* Top Upload & Dropzone Strip */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingFile(true);
        }}
        onDragLeave={() => setIsDraggingFile(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDraggingFile(false);
          const f = e.dataTransfer.files?.[0];
          if (f) void processUploadedFile(f);
        }}
        className={`flex flex-wrap items-center justify-between gap-3 px-4 py-2 rounded-lg border transition-colors shrink-0 ${
          isDraggingFile
            ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/40'
            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
        }`}
      >
        <div className="flex items-center gap-3">
          <Upload className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
          <div>
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Upload Mechanical Drawing (PDF, ASCII DXF, or Image)
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Drag & drop a blueprint here, or choose a file. Straight runs automatically apply your{' '}
              <span className="font-mono tabular-nums font-medium text-slate-700 dark:text-slate-200">
                {settings.maxDuctLengthMm} mm
              </span>{' '}
              Max Duct Length rule.
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.dxf,.dwg,image/*"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void processUploadedFile(f);
            }}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            Choose PDF / DXF / Image
          </button>

          <button
            type="button"
            onClick={handleLoadSampleDxf}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <FileCode className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
            Load Sample DXF
          </button>

          <button
            type="button"
            onClick={() => {
              setErrorMsg(null);
              setSource({
                kind: 'sample-plan',
                fileName: 'Sample_Mechanical_Plan_L03.svg',
              });
              resetViewport();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <FileText className="w-3.5 h-3.5 text-slate-500" />
            Sample Plan
          </button>
        </div>
      </div>

      {(!isOnline || !apiAvailable) && (
        <div
          role="status"
          className="flex items-start gap-2.5 px-4 py-3 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200"
        >
          <WifiOff className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
          <div>
            <span className="font-semibold">
              {!isOnline
                ? 'Offline Mode — AI scan extraction requires an internet connection.'
                : 'AI Takeoff Service Unavailable — Running in local offline-capable mode.'}
            </span>{' '}
            PDF rendering, ASCII DXF upload & local DXF annotation parsing, flat-pattern unfolding, 2D nesting, CNC exports, and manual cutting list entry remain 100% functional without internet.
          </div>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2.5 px-4 py-3 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-xs text-red-800 dark:text-red-300"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Split Workspace: Left = Drawing Viewer, Right = Extracted Items Review */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-stretch lg:flex-1 lg:min-h-0">
        {/* Left Drawing Viewer */}
        <div className="xl:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden flex flex-col lg:min-h-0">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 shrink-0">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                {source.fileName}
              </div>
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {source.kind === 'pdf' && `PDF Page ${source.pageNumber} of ${source.numPages} (${source.width}×${source.height} px)`}
                {source.kind === 'dxf' &&
                  `DXF · ${source.parsed.summary.layers.length} layers · ${source.parsed.lines.length + source.parsed.polylines.length} vectors · ${source.parsed.texts.length} annotations`}
                {source.kind === 'image' && `Drawing Image (${source.mimeType})`}
                {source.kind === 'sample-plan' && 'Built-in Mechanical Plan Vector Preview'}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {source.kind === 'pdf' && source.numPages > 1 && (
                <div className="flex items-center border border-slate-200 dark:border-slate-700 rounded-md overflow-hidden bg-white dark:bg-slate-900">
                  <button
                    type="button"
                    disabled={source.pageNumber <= 1 || isRenderingPage}
                    onClick={() => void handleChangePdfPage(source.pageNumber - 1)}
                    aria-label="Previous PDF page"
                    className="p-1.5 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-2 text-xs font-mono tabular-nums">
                    {source.pageNumber}/{source.numPages}
                  </span>
                  <button
                    type="button"
                    disabled={source.pageNumber >= source.numPages || isRenderingPage}
                    onClick={() => void handleChangePdfPage(source.pageNumber + 1)}
                    aria-label="Next PDF page"
                    className="p-1.5 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="flex items-center border border-slate-200 dark:border-slate-700 rounded-md overflow-hidden bg-white dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                  aria-label="Zoom out drawing"
                  className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="px-2 text-xs font-mono tabular-nums">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))))}
                  aria-label="Zoom in drawing"
                  className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={resetViewport}
                  aria-label="Reset view"
                  className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 border-l border-slate-200 dark:border-slate-700"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {renderLeftViewer()}

          {/* Analyze Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {!isOnline
                ? 'AI scan extraction is paused while offline. Use local DXF extraction or add items manually.'
                : source.kind === 'dxf'
                  ? 'Parse DXF entities locally offline, or combine with Gemini vision analysis.'
                  : 'Uses server-side Gemini multimodal analysis to extract duct runs & fittings.'}
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {source.kind === 'dxf' && (
                <button
                  type="button"
                  onClick={handleExtractDxfLocally}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap"
                >
                  <Cpu className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  Parse DXF Offline
                </button>
              )}
              <button
                type="button"
                disabled={isAnalyzing || isRenderingPage || !isOnline || !apiAvailable}
                onClick={() => void handleAnalyzeWithGemini()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap"
              >
                {!isOnline ? (
                  <WifiOff className="w-3.5 h-3.5" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                {isAnalyzing
                  ? 'Analyzing Drawing...'
                  : !isOnline
                    ? 'AI Scan Offline'
                    : !apiAvailable
                      ? 'AI Service Unavailable'
                      : 'Extract Ductwork with Gemini'}
              </button>
            </div>
          </div>

          {/* DXF Parsed Entities Summary Strip */}
          {source.kind === 'dxf' && (
            <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <Layers className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                Parsed DXF Annotations ({source.parsed.summary.textAnnotations.length})
              </div>
              {source.parsed.summary.textAnnotations.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No TEXT/MTEXT entities found; vector geometry will be analyzed visually.
                </p>
              ) : (
                <div className="max-h-24 overflow-y-auto text-[11px] font-mono text-slate-600 dark:text-slate-300 space-y-0.5">
                  {source.parsed.summary.textAnnotations.map((txt, idx) => (
                    <div key={idx}>{txt}</div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Extracted Takeoff Review & Max-Length Split Panel */}
        <div className="xl:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden flex flex-col lg:min-h-0">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 shrink-0">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Extracted Ductwork & Fittings ({extractedRows.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                Max Length Rule: {settings.maxDuctLengthMm} mm · {selectedRawCount} selected → {expandedPreview.length} cutting list rows
              </p>
            </div>

            <button
              type="button"
              onClick={addManualExtractedRow}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Row
            </button>
          </div>

          {analysisSummary && (
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-blue-50/50 dark:bg-blue-950/25 text-xs space-y-0.5">
              <div className="text-slate-800 dark:text-slate-200">{analysisSummary}</div>
              {scaleNote && (
                <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  Drawing Scale / Units: {scaleNote}
                </div>
              )}
            </div>
          )}

          {isAnalyzing ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="h-10 rounded bg-slate-100 dark:bg-slate-800 animate-pulse"
                />
              ))}
              <p className="text-xs text-center text-slate-500 dark:text-slate-400">
                Analyzing drawing geometry, duct tags, and fitting callouts...
              </p>
            </div>
          ) : extractedRows.length === 0 ? (
            <div className="py-16 px-6 text-center space-y-3">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                No extracted items yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Upload a PDF drawing or DXF file (or use the Sample DXF / Sample Plan) on the left and click{' '}
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  Extract Ductwork with Gemini
                </span>{' '}
                to populate dimensions, fittings, and automatic Max Duct Length splits here.
              </p>
            </div>
          ) : (
            <div className="overflow-auto lg:flex-1 lg:min-h-0 max-h-[430px] lg:max-h-none">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-2 px-2">Use</th>
                    <th className="py-2 px-2">Tag</th>
                    <th className="py-2 px-2">Fitting Type</th>
                    <th className="py-2 px-1.5 text-right">W1</th>
                    <th className="py-2 px-1.5 text-right">D1</th>
                    <th className="py-2 px-1.5 text-right">Len / R</th>
                    <th className="py-2 px-1.5 text-right">Qty</th>
                    <th className="py-2 px-2">Auto-Split ({settings.maxDuctLengthMm}mm)</th>
                    <th className="py-2 px-2 text-right">Del</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {extractedRows.map((row) => {
                    const split = previewMaxLengthSplit(
                      row,
                      settings.maxDuctLengthMm,
                      settings.fittingDefaults?.autoSplitTakeoffRuns ?? true
                    );
                    return (
                      <tr
                        key={row.tempId}
                        className={
                          row.selected
                            ? 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                            : 'opacity-50'
                        }
                      >
                        <td className="px-2 py-1.5">
                          <input
                            type="checkbox"
                            checked={row.selected}
                            onChange={(e) =>
                              updateRow(row.tempId, { selected: e.target.checked })
                            }
                            aria-label={`Include ${row.tagSystem}`}
                            className="accent-blue-600"
                          />
                        </td>

                        <td className="px-2 py-1.5">
                          <input
                            type="text"
                            value={row.tagSystem}
                            onChange={(e) =>
                              updateRow(row.tempId, { tagSystem: e.target.value })
                            }
                            className="w-20 px-1.5 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </td>

                        <td className="px-2 py-1.5">
                          <select
                            value={row.fittingType}
                            onChange={(e) =>
                              updateRow(row.tempId, {
                                fittingType: e.target.value as FittingType,
                              })
                            }
                            className="w-36 px-1.5 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                          >
                            {FITTING_TYPES.map((ft) => (
                              <option key={ft} value={ft}>
                                {ft}
                              </option>
                            ))}
                          </select>
                        </td>

                        <td className="px-1.5 py-1.5 text-right">
                          <input
                            type="number"
                            min={25}
                            max={5000}
                            step={1}
                            value={row.width1}
                            onChange={(e) =>
                              updateRow(row.tempId, {
                                width1: Math.min(5000, Math.max(25, Number(e.target.value) || 25)),
                              })
                            }
                            className="w-16 px-1.5 py-1 text-right font-mono tabular-nums rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </td>

                        <td className="px-1.5 py-1.5 text-right">
                          <input
                            type="number"
                            min={25}
                            max={5000}
                            step={1}
                            value={row.depth1}
                            onChange={(e) =>
                              updateRow(row.tempId, {
                                depth1: Math.min(5000, Math.max(25, Number(e.target.value) || 25)),
                              })
                            }
                            className="w-16 px-1.5 py-1 text-right font-mono tabular-nums rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </td>

                        <td className="px-1.5 py-1.5 text-right">
                          <input
                            type="number"
                            min={10}
                            max={5000}
                            step={1}
                            value={row.lengthOrRadius}
                            onChange={(e) =>
                              updateRow(row.tempId, {
                                lengthOrRadius: Math.min(5000, Math.max(10, Number(e.target.value) || 100)),
                              })
                            }
                            className="w-16 px-1.5 py-1 text-right font-mono tabular-nums rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </td>

                        <td className="px-1.5 py-1.5 text-right">
                          <input
                            type="number"
                            min={1}
                            value={row.quantity}
                            onChange={(e) =>
                              updateRow(row.tempId, {
                                quantity: Math.max(1, Number(e.target.value) || 1),
                              })
                            }
                            className="w-12 px-1 py-1 text-right font-mono tabular-nums rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </td>

                        <td className="px-2 py-1.5 font-mono tabular-nums text-[11px]">
                          <span
                            className={
                              split.wasSplit
                                ? 'text-blue-600 dark:text-blue-400 font-semibold'
                                : 'text-slate-500 dark:text-slate-400'
                            }
                          >
                            {split.summaryText}
                          </span>
                          {row.notes && (
                            <div className="font-sans text-[10px] text-slate-400 truncate max-w-44">
                              {row.notes}
                            </div>
                          )}
                        </td>

                        <td className="px-2 py-1.5 text-right">
                          <button
                            type="button"
                            onClick={() => removeRow(row.tempId)}
                            aria-label={`Remove ${row.tagSystem}`}
                            className="p-1 text-slate-400 hover:text-red-600"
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
          )}

          {/* Bottom Push to Cutting List Bar */}
          <div className="mt-auto px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2.5">
            {pushFeedback && (
              <div className="flex items-center justify-between text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                <span>{pushFeedback}</span>
                <button
                  type="button"
                  onClick={onGoToCuttingList}
                  className="inline-flex items-center gap-1 underline font-semibold"
                >
                  Open Cutting List
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Active Cutting List: {items.length} items
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={expandedPreview.length === 0}
                  onClick={() => handlePushToCuttingList('append')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-md transition-colors"
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  Append to Cutting List ({expandedPreview.length})
                </button>
                <button
                  type="button"
                  disabled={expandedPreview.length === 0}
                  onClick={() => handlePushToCuttingList('replace')}
                  className="px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors"
                >
                  Replace Cutting List
                </button>
                <button
                  type="button"
                  onClick={onGoToCuttingList}
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                >
                  View Cutting List
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

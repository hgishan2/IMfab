import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { DuctItem, FabricationSettings, ItemLibraryEntry } from '../types/duct';
import {
  DEFAULT_MANUFACTURER_BRANDING,
  getGaugeSpec,
  isRoundFittingType,
} from '../lib/constants';
import {
  SEED_ITEM_LIBRARY,
  formatCustomSpecsSummary,
  getReadinessLabel,
} from '../lib/itemLibrary';
import { unfoldDuctItem } from '../lib/unfolding';

interface QrStickerSheetProps {
  items: DuctItem[];
  settings: FabricationSettings;
  itemLibrary?: ItemLibraryEntry[];
}

export interface StickerRecord {
  key: string;
  partId: string;
  tagSystem: string;
  fittingType: string;
  partLabel: string;
  sizeText: string;
  flangeType: string;
  gaugeLabel: string;
  readinessNote?: string | null;
  qrPayload: string;
}

export const QrStickerSheet: React.FC<QrStickerSheetProps> = ({
  items,
  settings,
  itemLibrary = SEED_ITEM_LIBRARY,
}) => {
  const [granularity, setGranularity] = useState<'item' | 'blank'>('item');
  const [qrDataUrls, setQrDataUrls] = useState<Record<string, string>>({});

  const mfg = settings.manufacturer ?? DEFAULT_MANUFACTURER_BRANDING;
  const showMfgLogo = mfg.showLogoOnQrSticker;
  const showMfgName = mfg.showNameOnQrSticker && Boolean(mfg.name.trim());
  const showMfgHeader = showMfgLogo || showMfgName;

  const stickers: StickerRecord[] = useMemo(() => {
    const out: StickerRecord[] = [];

    for (const item of items) {
      const qty = Math.max(1, item.quantity);
      const libEntry = item.lib_id
        ? itemLibrary.find((l) => l.id === item.lib_id) ?? null
        : null;
      const readinessNote = getReadinessLabel(item, libEntry);
      const isRadiusElbow =
        item.fittingType === 'Radius Elbow' ||
        item.fittingType === 'Radius Elbow 90°' ||
        item.fittingType === 'Round Elbow';
      const dimPart = isRoundFittingType(item.fittingType)
        ? `Ø${item.width1}${item.width2 !== item.width1 ? ` → Ø${item.width2}` : ''}`
        : item.fittingType === 'Square-to-Round'
          ? `${item.width1}×${item.depth1} → Ø${item.width2}`
          : item.width2 !== item.width1 || item.depth2 !== item.depth1
            ? `${item.width1}×${item.depth1} → ${item.width2}×${item.depth2}`
            : `${item.width1}×${item.depth1}`;
      const fittingLabel = libEntry
        ? `${libEntry.code} — ${libEntry.name}`
        : item.fittingType === 'Custom DXF' && item.customData?.name
          ? `DXF: ${item.customData.name}`
          : item.fittingType;
      const customSummary = libEntry ? formatCustomSpecsSummary(item, libEntry) : '';
      const sizeBase = libEntry && customSummary
        ? customSummary
        : item.fittingType === 'Custom DXF'
          ? `${Math.round(item.width1)}×${Math.round(item.depth1)} (Depth ${item.lengthOrRadius})`
          : `${dimPart} · ${isRadiusElbow ? `R${item.lengthOrRadius}` : `L${item.lengthOrRadius}`}`;

      if (granularity === 'item') {
        for (let q = 1; q <= qty; q++) {
          const partId = `ITEM-${String(item.itemNo).padStart(2, '0')}-${q}/${qty}`;
          const payload = JSON.stringify({
            mfg: showMfgName ? mfg.name.trim() : undefined,
            job: settings.projectName,
            client: settings.clientName || undefined,
            id: partId,
            tag: item.tagSystem,
            type: fittingLabel,
            size: sizeBase,
            flange: item.flangeType,
            material: item.material ?? item.gauge,
            readiness: readinessNote ?? undefined,
          });
          out.push({
            key: `${item.id}-q${q}`,
            partId,
            tagSystem: item.tagSystem,
            fittingType: fittingLabel,
            partLabel: fittingLabel,
            sizeText: libEntry ? sizeBase : `${sizeBase} mm`,
            flangeType: item.flangeType,
            gaugeLabel: item.material ?? getGaugeSpec(item.gauge, settings).label,
            readinessNote,
            qrPayload: payload,
          });
        }
      } else {
        const parts = unfoldDuctItem(item, settings);
        for (const p of parts) {
          const totalBlanks = p.quantityPerFitting * qty;
          for (let b = 1; b <= totalBlanks; b++) {
            const partId = `P${String(item.itemNo).padStart(2, '0')}-${p.partId.split('-').slice(-1)[0].toUpperCase()}-${b}/${totalBlanks}`;
            const payload = JSON.stringify({
              mfg: showMfgName ? mfg.name.trim() : undefined,
              job: settings.projectName,
              client: settings.clientName || undefined,
              id: partId,
              tag: item.tagSystem,
              part: p.partName,
              blank: `${Math.round(p.bboxWidth)}x${Math.round(p.bboxHeight)}`,
              flange: item.flangeType,
              material: item.material ?? item.gauge,
            });
            out.push({
              key: `${p.partId}-b${b}`,
              partId,
              tagSystem: item.tagSystem,
              fittingType: fittingLabel,
              partLabel: p.partName,
              sizeText: `Blank ${Math.round(p.bboxWidth)}×${Math.round(p.bboxHeight)} mm`,
              flangeType: item.flangeType,
              gaugeLabel: item.material ?? getGaugeSpec(item.gauge, settings).label,
              readinessNote,
              qrPayload: payload,
            });
          }
        }
      }
    }

    return out;
  }, [items, settings, granularity, itemLibrary, showMfgName, mfg.name]);

  useEffect(() => {
    let cancelled = false;
    async function generateCodes() {
      const next: Record<string, string> = {};
      await Promise.all(
        stickers.map(async (st) => {
          try {
            next[st.key] = await QRCode.toDataURL(st.qrPayload, {
              width: 140,
              margin: 1,
              errorCorrectionLevel: 'M',
            });
          } catch {
            // ignore QR generation failure for an individual item
          }
        })
      );
      if (!cancelled) {
        setQrDataUrls(next);
      }
    }
    void generateCodes();
    return () => {
      cancelled = true;
    };
  }, [stickers]);

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            100 × 50 mm Thermal / Adhesive Fabrication Labels ({stickers.length} labels)
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Formatted to physical 100×50 mm dimensions with scannable QR codes for shop tracking.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md">
          <button
            type="button"
            onClick={() => setGranularity('item')}
            className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
              granularity === 'item'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Per Duct Assembly
          </button>
          <button
            type="button"
            onClick={() => setGranularity('blank')}
            className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
              granularity === 'blank'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Per Cut Blank Part
          </button>
        </div>
      </div>

      {stickers.length === 0 ? (
        <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
          No labels to generate. Add ductwork items to the Cutting List first.
        </div>
      ) : (
        <div className="flex flex-wrap gap-3 print:gap-[4mm] bg-slate-100 dark:bg-slate-950 print:bg-white p-4 print:p-0 rounded-lg border border-slate-200 dark:border-slate-800 print:border-0">
          {stickers.map((st) => (
            <div
              key={st.key}
              style={{ width: '100mm', height: '50mm' }}
              className="sticker-label bg-white text-slate-900 border border-dashed border-slate-400 print:border-slate-500 rounded-sm p-[3mm] flex items-center justify-between gap-[3mm] overflow-hidden shrink-0"
            >
              <div className="flex-1 min-w-0 h-full flex flex-col justify-between">
                <div className="min-w-0">
                  {showMfgHeader && (
                    <div className="flex items-center justify-between gap-1.5 border-b border-slate-200 pb-[0.8mm] mb-[0.8mm]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {showMfgLogo &&
                          (mfg.logoDataUrl ? (
                            <img
                              src={mfg.logoDataUrl}
                              alt={mfg.name || 'Manufacturer Logo'}
                              className="h-[4.6mm] max-w-[16mm] object-contain shrink-0"
                            />
                          ) : (
                            <svg
                              viewBox="0 0 24 24"
                              className="w-[4.2mm] h-[4.2mm] shrink-0 text-slate-900"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <polygon points="5,2 19,2 22,5 22,19 19,22 5,22 2,19 2,5" />
                              <line x1="6" y1="6" x2="18" y2="18" />
                              <line x1="6" y1="18" x2="18" y2="6" />
                            </svg>
                          ))}
                        {showMfgName && (
                          <span className="text-[8pt] font-extrabold tracking-tight uppercase text-slate-900 truncate">
                            {mfg.name}
                          </span>
                        )}
                      </div>
                      {settings.clientName && (
                        <span className="text-[6.8pt] font-medium text-slate-500 truncate max-w-[26mm] text-right">
                          {settings.clientName}
                        </span>
                      )}
                    </div>
                  )}

                  <div className="text-[8pt] font-semibold text-slate-600 truncate leading-tight">
                    {settings.projectName}
                    {!showMfgHeader && settings.clientName ? ` · ${settings.clientName}` : ''}
                  </div>
                  <div className="flex items-baseline justify-between gap-2 mt-0.5">
                    <span className="text-[10.5pt] font-bold font-mono tabular-nums text-slate-900 leading-tight">
                      {st.partId}
                    </span>
                    <span className="text-[8.5pt] font-semibold text-blue-700 truncate leading-tight">
                      {st.tagSystem}
                    </span>
                  </div>
                  <div className="text-[9pt] font-semibold text-slate-800 truncate mt-0.5 leading-tight">
                    {st.partLabel}
                  </div>
                  {st.readinessNote && (
                    <div className="mt-0.5 inline-block max-w-full px-1 py-px rounded border border-amber-500/60 bg-amber-50 text-amber-800 text-[6.8pt] font-semibold uppercase tracking-wide truncate">
                      {st.readinessNote}
                    </div>
                  )}
                </div>

                <div className="space-y-0.5 border-t border-slate-200 pt-1 text-[8.5pt] font-mono tabular-nums">
                  <div className="font-semibold text-slate-900 truncate">
                    {st.sizeText}
                  </div>
                  <div className="flex items-center justify-between text-slate-600">
                    <span className="truncate">Flange: {st.flangeType}</span>
                    <span className="shrink-0 ml-1">{st.gaugeLabel}</span>
                  </div>
                </div>
              </div>

              <div className="w-[32mm] h-[32mm] shrink-0 flex flex-col items-center justify-center border border-slate-200 rounded-sm bg-white p-1">
                {qrDataUrls[st.key] ? (
                  <img
                    src={qrDataUrls[st.key]}
                    alt={`QR ${st.partId}`}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <span className="text-[8px] font-mono text-slate-400">QR</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

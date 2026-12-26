import React, { useMemo } from 'react';
import { Download, Printer, Layers, Maximize2 } from 'lucide-react';
import {
  DuctItem,
  FabricationSettings,
  QuotationBasis,
  QuotationConfig,
} from '../types/duct';
import { getGaugeSpec } from '../lib/constants';
import { NestingResult, runSheetNesting } from '../lib/nesting';
import { computeCornerRequirements, summarizeDuctItem } from '../lib/unfolding';
import { triggerFileDownload } from '../lib/exporters';

interface QuotationPanelProps {
  items: DuctItem[];
  settings: FabricationSettings;
  quote: QuotationConfig;
  nesting?: NestingResult;
  onChangeQuote: (next: QuotationConfig) => void;
}

const CURRENCIES = ['$', '€', '£', 'AED ', 'AUD $', 'INR ₹', 'LKR '];

function defaultSqmRate(thicknessMm: number): number {
  return Number((16 + thicknessMm * 21).toFixed(2));
}

function defaultSheetRate(thicknessMm: number, sheetAreaSqM: number): number {
  return Number((defaultSqmRate(thicknessMm) * sheetAreaSqM * 0.96).toFixed(2));
}

export const QuotationPanel: React.FC<QuotationPanelProps> = ({
  items,
  settings,
  quote,
  nesting: externalNesting,
  onChangeQuote,
}) => {
  const fallbackNesting = useMemo(
    () => (externalNesting ? null : runSheetNesting(items, settings)),
    [externalNesting, items, settings]
  );
  const nesting = externalNesting ?? fallbackNesting!;
  const cornerSummary = useMemo(
    () => computeCornerRequirements(items, settings),
    [items, settings]
  );

  const sheetAreaSqM = (settings.sheetWidthMm * settings.sheetLengthMm) / 1_000_000;

  const updateQuote = <K extends keyof QuotationConfig>(
    key: K,
    value: QuotationConfig[K]
  ) => {
    onChangeQuote({ ...quote, [key]: value });
  };

  // Aggregate Fabricated Area (m²) and Sheets Required per gauge
  const gaugeRows = useMemo(() => {
    const map = new Map<
      string,
      {
        gaugeId: string;
        label: string;
        thicknessMm: number;
        fabricatedSqM: number;
        weightKg: number;
        sheetsRequired: number;
        sheetStockSqM: number;
        sqmRate: number;
        sheetRate: number;
      }
    >();

    const ensureRow = (gaugeId: string) => {
      const existing = map.get(gaugeId);
      if (existing) return existing;
      const spec = getGaugeSpec(gaugeId, settings);
      const sqmRate =
        quote.ratePerSqMByGauge[gaugeId] ?? defaultSqmRate(spec.thicknessMm);
      const sheetRate =
        quote.ratePerSheetByGauge[gaugeId] ??
        defaultSheetRate(spec.thicknessMm, sheetAreaSqM);
      const row = {
        gaugeId,
        label: spec.label,
        thicknessMm: spec.thicknessMm,
        fabricatedSqM: 0,
        weightKg: 0,
        sheetsRequired: 0,
        sheetStockSqM: 0,
        sqmRate,
        sheetRate,
      };
      map.set(gaugeId, row);
      return row;
    };

    for (const item of items) {
      const sum = summarizeDuctItem(item, settings);
      const r = ensureRow(item.gauge);
      r.fabricatedSqM += sum.grossAreaSqM;
      r.weightKg += sum.totalWeightKg;
    }

    for (const sh of nesting.sheets) {
      const gKey = sh.gauge === 'MIXED' ? settings.defaultGauge : sh.gauge;
      const r = ensureRow(gKey);
      r.sheetsRequired += 1;
      r.sheetStockSqM += sh.grossSheetAreaMm2 / 1_000_000;
    }

    return Array.from(map.values());
  }, [items, nesting.sheets, settings, quote.ratePerSqMByGauge, quote.ratePerSheetByGauge, sheetAreaSqM]);

  const totals = useMemo(() => {
    let totalFabricatedSqM = 0;
    let totalSheets = 0;
    let totalWeightKg = 0;
    let sqmMaterialSubtotal = 0;
    let sheetMaterialSubtotal = 0;

    for (const r of gaugeRows) {
      totalFabricatedSqM += r.fabricatedSqM;
      totalSheets += r.sheetsRequired;
      totalWeightKg += r.weightKg;
      sqmMaterialSubtotal +=
        r.fabricatedSqM * (r.sqmRate + quote.fabricationAddonPerSqM);
      sheetMaterialSubtotal +=
        r.sheetsRequired * r.sheetRate +
        r.fabricatedSqM * quote.fabricationAddonPerSqM;
    }

    const cornersTotal = quote.includeCornersLine
      ? cornerSummary.totalCorners * quote.cornerUnitPrice
      : 0;
    const effectiveDelivery =
      items.length > 0 ? Math.max(0, quote.deliveryFee) : 0;

    const activeMaterialSubtotal =
      quote.basis === 'sqm' ? sqmMaterialSubtotal : sheetMaterialSubtotal;
    const preDiscount =
      activeMaterialSubtotal + cornersTotal + effectiveDelivery;
    const discountAmount =
      preDiscount * (Math.min(100, Math.max(0, quote.discountPct)) / 100);
    const taxableSubtotal = preDiscount - discountAmount;
    const taxAmount = taxableSubtotal * (Math.max(0, quote.taxPct) / 100);
    const grandTotal = taxableSubtotal + taxAmount;

    // Reference alternative total (before tax/discount)
    const altTotal =
      (quote.basis === 'sqm' ? sheetMaterialSubtotal : sqmMaterialSubtotal) +
      cornersTotal +
      effectiveDelivery;

    return {
      totalFabricatedSqM,
      totalSheets,
      totalWeightKg,
      sqmMaterialSubtotal,
      sheetMaterialSubtotal,
      cornersTotal,
      activeMaterialSubtotal,
      discountAmount,
      taxableSubtotal,
      taxAmount,
      grandTotal,
      altTotal,
    };
  }, [gaugeRows, quote, cornerSummary.totalCorners]);

  const fmt = (val: number) =>
    `${quote.currencySymbol}${val.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const handleExportQuotationCsv = () => {
    const rows: string[] = [
      `IMfab Commercial Quotation,${quote.quoteNumber}`,
      `Project,"${settings.projectName.replace(/"/g, '""')}"`,
      `Client,"${quote.clientName.replace(/"/g, '""')}"`,
      `Pricing Basis,${quote.basis === 'sqm' ? 'Fabricated Area (m2)' : 'Nested Sheets Required'}`,
      ``,
      `Line Item,Material / Spec,Quantity,Unit,Unit Rate,Line Total`,
    ];

    for (const r of gaugeRows) {
      if (quote.basis === 'sqm') {
        rows.push(
          `"Ductwork Fabrication — ${r.label}",${r.gaugeId},${r.fabricatedSqM.toFixed(2)},m2,${r.sqmRate.toFixed(2)},${(r.fabricatedSqM * r.sqmRate).toFixed(2)}`
        );
      } else {
        rows.push(
          `"Sheet Stock (${settings.sheetLengthMm}x${settings.sheetWidthMm}mm) — ${r.label}",${r.gaugeId},${r.sheetsRequired},sheets,${r.sheetRate.toFixed(2)},${(r.sheetsRequired * r.sheetRate).toFixed(2)}`
        );
      }
    }

    if (quote.fabricationAddonPerSqM > 0 && totals.totalFabricatedSqM > 0) {
      rows.push(
        `"CNC Cutting & Folding Add-on",All gauges,${totals.totalFabricatedSqM.toFixed(2)},m2,${quote.fabricationAddonPerSqM.toFixed(2)},${(totals.totalFabricatedSqM * quote.fabricationAddonPerSqM).toFixed(2)}`
      );
    }

    if (quote.includeCornersLine) {
      rows.push(
        `"TDC / TDF Flange Corners & Clips",Hardware,${cornerSummary.totalCorners},pcs,${quote.cornerUnitPrice.toFixed(2)},${totals.cornersTotal.toFixed(2)}`
      );
    }
    if (items.length > 0 && quote.deliveryFee > 0) {
      rows.push(
        `"Site Delivery & Packaging",Logistics,1,lot,${quote.deliveryFee.toFixed(2)},${quote.deliveryFee.toFixed(2)}`
      );
    }
    rows.push(`,,,,,`);
    if (totals.discountAmount > 0) {
      rows.push(`Discount (${quote.discountPct}%),,,,,-${totals.discountAmount.toFixed(2)}`);
    }
    if (totals.taxAmount > 0) {
      rows.push(`Tax / VAT (${quote.taxPct}%),,,,,${totals.taxAmount.toFixed(2)}`);
    }
    rows.push(`Grand Total (${quote.currencySymbol.trim()}),,,,,${totals.grandTotal.toFixed(2)}`);

    const safeName = settings.projectName.replace(/[^a-zA-Z0-9_-]/g, '_');
    triggerFileDownload(
      `${safeName}_Quotation_${quote.quoteNumber}.csv`,
      rows.join('\n'),
      'text/csv;charset=utf-8'
    );
  };

  return (
    <div className="space-y-5">
      {/* Top Quotation Controls & Basis Selector (Hidden on Print) */}
      <div className="no-print bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Commercial Quotation Generator
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Switch seamlessly between Fabricated Area (m²) pricing and Nested Stock Sheets pricing, including exact TDC/TDF corner hardware counts.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={items.length === 0}
              onClick={handleExportQuotationCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 rounded-md transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export Quote (.csv)
            </button>
            <button
              type="button"
              disabled={items.length === 0}
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-40 rounded-md transition-colors whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Print / Save Quotation PDF
            </button>
          </div>
        </div>

        {/* Pricing Basis Selector + Comparison Summary */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch pt-1">
          <div className="lg:col-span-6 space-y-2">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Select Quotation Pricing Basis
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(
                [
                  {
                    id: 'sqm',
                    title: 'Fabricated Area (m² / Sqm)',
                    subtitle: `${totals.totalFabricatedSqM.toFixed(2)} m² unfolded blanks`,
                    icon: Maximize2,
                  },
                  {
                    id: 'sheets',
                    title: 'Sheets Required (Nested)',
                    subtitle: `${totals.totalSheets} sheets (${nesting.overallUtilizationPct}% util)`,
                    icon: Layers,
                  },
                ] as {
                  id: QuotationBasis;
                  title: string;
                  subtitle: string;
                  icon: React.FC<{ className?: string }>;
                }[]
              ).map((opt) => {
                const active = quote.basis === opt.id;
                const Icon = opt.icon;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateQuote('basis', opt.id)}
                    className={`text-left px-3.5 py-3 rounded-md border transition-colors ${
                      active
                        ? 'border-blue-600 bg-blue-50/75 dark:bg-blue-950/40'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                      <Icon
                        className={`w-3.5 h-3.5 shrink-0 ${
                          active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'
                        }`}
                      />
                      <span>{opt.title}</span>
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-1">
                      {opt.subtitle}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Client & Quote Metadata */}
          <div className="lg:col-span-6 grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Quote #
              </label>
              <input
                type="text"
                value={quote.quoteNumber}
                onChange={(e) => updateQuote('quoteNumber', e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div className="col-span-1 sm:col-span-2">
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Client / Mechanical Contractor
              </label>
              <input
                type="text"
                value={quote.clientName}
                onChange={(e) => updateQuote('clientName', e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Currency
              </label>
              <select
                value={quote.currencySymbol}
                onChange={(e) => updateQuote('currencySymbol', e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c.trim()}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Fab Add-on / m²
              </label>
              <input
                type="number"
                min={0}
                step={0.5}
                value={quote.fabricationAddonPerSqM}
                onChange={(e) =>
                  updateQuote(
                    'fabricationAddonPerSqM',
                    Math.max(0, Number(e.target.value) || 0)
                  )
                }
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Tax / VAT (%)
              </label>
              <input
                type="number"
                min={0}
                max={40}
                step={0.5}
                value={quote.taxPct}
                onChange={(e) =>
                  updateQuote('taxPct', Math.max(0, Number(e.target.value) || 0))
                }
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>
        </div>

        {/* Secondary Commercial Line Controls */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-center">
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={quote.includeCornersLine}
              onChange={(e) => updateQuote('includeCornersLine', e.target.checked)}
              className="w-4 h-4 accent-blue-600 rounded"
            />
            <span>
              Bill Required Corners ({cornerSummary.totalCorners} pcs)
            </span>
          </label>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
              Corner Unit Price:
            </span>
            <input
              type="number"
              min={0}
              step={0.05}
              disabled={!quote.includeCornersLine}
              value={quote.cornerUnitPrice}
              onChange={(e) =>
                updateQuote('cornerUnitPrice', Math.max(0, Number(e.target.value) || 0))
              }
              className="w-24 px-2 py-1 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-40"
            />
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
              Delivery / Packing:
            </span>
            <input
              type="number"
              min={0}
              step={10}
              value={quote.deliveryFee}
              onChange={(e) =>
                updateQuote('deliveryFee', Math.max(0, Number(e.target.value) || 0))
              }
              className="w-24 px-2 py-1 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
              Discount (%):
            </span>
            <input
              type="number"
              min={0}
              max={60}
              step={0.5}
              value={quote.discountPct}
              onChange={(e) =>
                updateQuote(
                  'discountPct',
                  Math.min(60, Math.max(0, Number(e.target.value) || 0))
                )
              }
              className="w-20 px-2 py-1 font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
        </div>
      </div>

      {/* Printable Formal Quotation Sheet */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 print:border-0 rounded-lg p-6 print:p-0 space-y-6">
        {/* Formal Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="flex items-start gap-3">
            {settings.manufacturer?.logoDataUrl && (
              <img
                src={settings.manufacturer.logoDataUrl}
                alt={settings.manufacturer?.name || 'Manufacturer Logo'}
                className="h-11 max-w-32 object-contain shrink-0 rounded bg-white p-1 border border-slate-200 dark:border-slate-700"
              />
            )}
            <div className="space-y-1">
              <div className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
                {settings.manufacturer?.name || 'IMfab'} — Commercial Ductwork Quotation
              </div>
              <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Project: {settings.projectName}
              </div>
              {settings.projectDescription && (
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {settings.projectDescription}
                </div>
              )}
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Client: {quote.clientName}
                {quote.clientContact ? ` · ${quote.clientContact}` : ''}
              </div>
            </div>
          </div>

          <div className="text-right font-mono tabular-nums text-xs space-y-0.5 text-slate-700 dark:text-slate-300">
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              Quote #: {quote.quoteNumber}
            </div>
            <div>Date: {new Date().toISOString().slice(0, 10)} · Valid: {quote.validityDays} days</div>
            <div>
              Basis: {quote.basis === 'sqm' ? 'Fabricated Area (m²)' : 'Nested Sheets Required'}
            </div>
          </div>
        </div>

        {/* KPI Comparison Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-md divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
          <div className="p-3.5">
            <div className="text-xs text-slate-500 dark:text-slate-400">Fabricated Blank Area</div>
            <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
              {totals.totalFabricatedSqM.toFixed(2)} m²
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {totals.totalWeightKg.toFixed(1)} kg net weight
            </div>
          </div>

          <div className="p-3.5">
            <div className="text-xs text-slate-500 dark:text-slate-400">Nested Sheets Required</div>
            <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
              {totals.totalSheets} sheets
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {nesting.overallUtilizationPct}% nest efficiency
            </div>
          </div>

          <div className="p-3.5">
            <div className="text-xs text-slate-500 dark:text-slate-400">Required Flange Corners</div>
            <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
              {cornerSummary.totalCorners} pcs
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {cornerSummary.totalFlangedEnds} flanged ends
            </div>
          </div>

          <div className="p-3.5 bg-blue-50/40 dark:bg-blue-950/25">
            <div className="text-xs text-blue-700 dark:text-blue-400 font-medium">
              Quoted Total ({quote.basis === 'sqm' ? 'Sqm Basis' : 'Sheets Basis'})
            </div>
            <div className="text-lg font-bold font-mono tabular-nums text-blue-700 dark:text-blue-300 mt-0.5">
              {fmt(totals.grandTotal)}
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              Alt ({quote.basis === 'sqm' ? 'Sheets' : 'Sqm'}): {fmt(totals.altTotal)}
            </div>
          </div>
        </div>

        {/* Itemized Schedule Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-3">Description / Material Grade</th>
                <th className="py-2.5 px-3 text-right">
                  {quote.basis === 'sqm' ? 'Fabricated Area' : 'Sheets Required'}
                </th>
                <th className="py-2.5 px-3 text-right">Reference Metric</th>
                <th className="py-2.5 px-3 text-right">
                  Unit Rate ({quote.basis === 'sqm' ? '/ m²' : '/ sheet'})
                </th>
                <th className="py-2.5 pl-3 text-right">Line Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {gaugeRows.map((r) => {
                const activeQty =
                  quote.basis === 'sqm' ? r.fabricatedSqM : r.sheetsRequired;
                const activeRate =
                  quote.basis === 'sqm' ? r.sqmRate : r.sheetRate;
                const lineAmount =
                  quote.basis === 'sqm'
                    ? r.fabricatedSqM * r.sqmRate
                    : r.sheetsRequired * r.sheetRate;

                return (
                  <tr key={r.gaugeId}>
                    <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100">
                      {quote.basis === 'sqm'
                        ? `HVAC Ductwork Fabrication — ${r.label}`
                        : `Sheet Stock Supply & Cutting (${settings.sheetLengthMm}×${settings.sheetWidthMm} mm) — ${r.label}`}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {quote.basis === 'sqm'
                        ? `${activeQty.toFixed(2)} m²`
                        : `${activeQty} sheets`}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {quote.basis === 'sqm'
                        ? `${r.sheetsRequired} sheets · ${r.weightKg.toFixed(1)} kg`
                        : `${r.fabricatedSqM.toFixed(2)} m² · ${r.weightKg.toFixed(1)} kg`}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <input
                        type="number"
                        min={0}
                        step={0.5}
                        aria-label={`Rate for ${r.label}`}
                        value={activeRate}
                        onChange={(e) => {
                          const val = Math.max(0, Number(e.target.value) || 0);
                          if (quote.basis === 'sqm') {
                            updateQuote('ratePerSqMByGauge', {
                              ...quote.ratePerSqMByGauge,
                              [r.gaugeId]: val,
                            });
                          } else {
                            updateQuote('ratePerSheetByGauge', {
                              ...quote.ratePerSheetByGauge,
                              [r.gaugeId]: val,
                            });
                          }
                        }}
                        className="no-print w-24 px-2 py-1 text-right font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <span className="hidden print:inline font-mono tabular-nums">
                        {fmt(activeRate)}
                      </span>
                    </td>
                    <td className="py-2.5 pl-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                      {fmt(lineAmount)}
                    </td>
                  </tr>
                );
              })}

              {quote.fabricationAddonPerSqM > 0 && totals.totalFabricatedSqM > 0 && (
                <tr>
                  <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100">
                    CNC Plasma / Fiber Cutting & Brake Folding Labor
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {totals.totalFabricatedSqM.toFixed(2)} m²
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    All gauges
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {fmt(quote.fabricationAddonPerSqM)}
                  </td>
                  <td className="py-2.5 pl-3 text-right font-mono tabular-nums font-semibold">
                    {fmt(totals.totalFabricatedSqM * quote.fabricationAddonPerSqM)}
                  </td>
                </tr>
              )}

              {quote.includeCornersLine && (
                <tr>
                  <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100">
                    TDC / TDF Stamped Flange Corners & Joint Hardware
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {cornerSummary.totalCorners} pcs
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {cornerSummary.totalFlangedEnds} flanged ends
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {fmt(quote.cornerUnitPrice)}
                  </td>
                  <td className="py-2.5 pl-3 text-right font-mono tabular-nums font-semibold">
                    {fmt(totals.cornersTotal)}
                  </td>
                </tr>
              )}

              {items.length > 0 && quote.deliveryFee > 0 && (
                <tr>
                  <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100">
                    Site Delivery, Bundling & Protection
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">1 lot</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    —
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {fmt(quote.deliveryFee)}
                  </td>
                  <td className="py-2.5 pl-3 text-right font-mono tabular-nums font-semibold">
                    {fmt(quote.deliveryFee)}
                  </td>
                </tr>
              )}
            </tbody>

            <tfoot className="border-t-2 border-slate-300 dark:border-slate-700 font-mono tabular-nums text-xs">
              {totals.discountAmount > 0 && (
                <tr>
                  <td colSpan={4} className="pt-2.5 text-right text-slate-500 dark:text-slate-400 font-sans">
                    Discount ({quote.discountPct}%):
                  </td>
                  <td className="pt-2.5 pl-3 text-right text-emerald-700 dark:text-emerald-400">
                    -{fmt(totals.discountAmount)}
                  </td>
                </tr>
              )}
              {totals.taxAmount > 0 && (
                <tr>
                  <td colSpan={4} className="pt-1.5 text-right text-slate-500 dark:text-slate-400 font-sans">
                    Tax / VAT ({quote.taxPct}%):
                  </td>
                  <td className="pt-1.5 pl-3 text-right">{fmt(totals.taxAmount)}</td>
                </tr>
              )}
              <tr>
                <td colSpan={4} className="pt-2.5 text-right font-sans font-bold text-sm text-slate-900 dark:text-slate-100">
                  Total Quotation Amount:
                </td>
                <td className="pt-2.5 pl-3 text-right font-bold text-sm text-blue-700 dark:text-blue-400">
                  {fmt(totals.grandTotal)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Terms & Notes */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Commercial Notes & Fabrication Terms
          </div>
          <textarea
            rows={2}
            value={quote.notes}
            onChange={(e) => updateQuote('notes', e.target.value)}
            className="no-print w-full px-3 py-2 text-xs rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300"
          />
          <p className="hidden print:block text-xs text-slate-600">{quote.notes}</p>
        </div>
      </div>
    </div>
  );
};

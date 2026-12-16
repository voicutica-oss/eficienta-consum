import React, { useMemo, useRef, useState } from 'react';
import { FileText, Minus, TrendingDown, TrendingUp } from 'lucide-react';
import { MonthlyTrendPoint } from '../types/fleet';
import { fmtRo } from '../utils/fleetEngine';
import { exportSingleElementToPdf } from '../utils/pdfExport';
import { useChartMinKm } from '../hooks/useChartMinKm';
import { ChartMinKmControl } from './ChartMinKmControl';

interface MonthlyTrendChartProps {
  data: MonthlyTrendPoint[];
  selectedMonths?: string[];
  activeMonthCount?: number;
  onSelectMonth?: (monthKey: string) => void;
}

export const MonthlyTrendChart: React.FC<MonthlyTrendChartProps> = ({
  data,
  selectedMonths = [],
  activeMonthCount,
  onSelectMonth,
}) => {
  const sectionRef = useRef<HTMLElement>(null);
  const [exportingPdf, setExportingPdf] = useState(false);

  const effectiveMonthsCount = activeMonthCount ?? Math.max(1, data.length);
  const minKmCtrl = useChartMinKm(effectiveMonthsCount);
  const perMonthMinKm = Math.round(minKmCtrl.value / Math.max(1, minKmCtrl.monthCount));

  const visibleData = useMemo(
    () => data.filter((m) => Math.max(m.totalKm, m.volvoKm ?? 0) >= perMonthMinKm),
    [data, perMonthMinKm]
  );

  if (data.length === 0) {
    return null;
  }

  const hasVolvoData = visibleData.some(
    (d) =>
      (d.volvoAvgPlin ?? 0) > 0 ||
      (d.volvoAvgGol ?? 0) > 0 ||
      (d.volvoKm ?? 0) > 0
  );

  const maxVal = Math.max(
    ...visibleData.map((d) =>
      Math.max(
        d.avgPlin ?? 0,
        d.avgGol ?? 0,
        d.volvoAvgPlin ?? 0,
        d.volvoAvgGol ?? 0
      )
    ),
    1
  );

  const last = visibleData[visibleData.length - 1];
  const lastDelta = last?.deltaGolPct;
  const isAll = selectedMonths.includes('ALL') || selectedMonths.length === 0;

  const handleExportPdf = async () => {
    if (!sectionRef.current || exportingPdf) return;
    setExportingPdf(true);
    try {
      await exportSingleElementToPdf({
        element: sectionRef.current,
        title: hasVolvoData ? 'Consum Lunar — Foi Parcurs vs. Telematică' : 'Consum Lunar (Foi Parcurs)',
        subtitle: `${visibleData.length} luni afișate · Min ${minKmCtrl.value.toLocaleString('ro-RO')} km (${minKmCtrl.monthCount} luni) · Plin vs. Gol (L/100 km)`,
        filename: `Consum_Lunar_Foi_Parcurs_Telematica_${new Date().toISOString().slice(0, 10)}.pdf`,
      });
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <section
      ref={sectionRef}
      data-pdf-block="true"
      className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.035)] overflow-hidden"
    >
      <div className="border-b border-slate-100 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-baseline gap-2.5 min-w-0">
          <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900 whitespace-nowrap">
            {hasVolvoData ? 'Consum Lunar (Foi Parcurs / Telematică)' : 'Consum Lunar'}
          </h3>
          <span className="hidden sm:inline text-[11px] text-slate-500 truncate">
            {hasVolvoData
              ? 'Foi Parcurs: Plin / Gol · Telematică: Plin / Gol (L/100)'
              : 'Plin vs. Gol (L/100)'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {last && lastDelta != null && (
            <div className="flex items-center gap-1.5 text-[11px] font-mono-num shrink-0">
              <span className="text-slate-500 font-sans">{last.shortLabel}:</span>
              {lastDelta > 0.05 ? (
                <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                  <TrendingUp className="h-3 w-3" />
                  +{fmtRo(lastDelta, 1)}% ({last.deltaGolL100 != null ? `+${fmtRo(last.deltaGolL100, 2)}` : ''} L/100)
                </span>
              ) : lastDelta < -0.05 ? (
                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                  <TrendingDown className="h-3 w-3" />
                  {fmtRo(lastDelta, 1)}% ({last.deltaGolL100 != null ? fmtRo(last.deltaGolL100, 2) : ''} L/100)
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 font-medium text-slate-600">
                  <Minus className="h-3 w-3" />
                  Stabil ({fmtRo(lastDelta, 1)}%)
                </span>
              )}
            </div>
          )}

          <div data-pdf-hide="true">
            <ChartMinKmControl
              value={minKmCtrl.value}
              autoValue={minKmCtrl.autoValue}
              monthCount={minKmCtrl.monthCount}
              isCustom={minKmCtrl.isCustom}
              onChange={minKmCtrl.setValue}
              onReset={minKmCtrl.reset}
            />
          </div>

          <button
            type="button"
            data-pdf-hide="true"
            onClick={() => void handleExportPdf()}
            disabled={exportingPdf}
            title="Exportă graficul Consum Lunar ca PDF"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200/90 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
          >
            <FileText className="h-3 w-3 text-red-700" />
            <span>{exportingPdf ? '...' : 'PDF'}</span>
          </button>
        </div>
      </div>

      <div className="p-3.5">
        {visibleData.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500">
            Nicio lună nu depășește pragul de {perMonthMinKm.toLocaleString('ro-RO')} km/lună.{' '}
            <button
              type="button"
              onClick={() => minKmCtrl.setValue(0)}
              className="font-semibold text-emerald-700 hover:underline"
            >
              Arată toate lunile
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-7">
            {visibleData.map((m) => {
              const isSelected = !isAll && selectedMonths.includes(m.monthKey);
              const plinH = Math.max(8, ((m.avgPlin ?? 0) / maxVal) * 100);
              const golH = Math.max(8, ((m.avgGol ?? 0) / maxVal) * 100);
              const vPlinH = Math.max(8, ((m.volvoAvgPlin ?? 0) / maxVal) * 100);
              const vGolH = Math.max(8, ((m.volvoAvgGol ?? 0) / maxVal) * 100);
              const hasMonthVolvo =
                m.volvoAvgPlin != null || m.volvoAvgGol != null || (m.volvoKm ?? 0) > 0;
              const deltaPct = m.deltaGolPct;
              const deltaL = m.deltaGolL100;

              return (
                <button
                  key={m.monthKey}
                  type="button"
                  onClick={() => onSelectMonth?.(m.monthKey)}
                  disabled={!onSelectMonth}
                  className={`flex flex-col justify-between rounded-xl border p-2.5 text-left transition-all ${
                    isSelected
                      ? 'border-emerald-700 bg-emerald-50/45 ring-1 ring-emerald-700/20 shadow-xs'
                      : 'border-slate-200/80 bg-slate-50/50 hover:border-slate-300 hover:bg-white'
                  } ${onSelectMonth ? 'cursor-pointer' : 'cursor-default'}`}
                >
                  <div className="flex items-center justify-between gap-1 w-full">
                    <span className="text-[11px] font-bold text-slate-900 truncate">
                      {m.shortLabel}
                    </span>
                    {deltaPct != null ? (
                      deltaPct > 0.05 ? (
                        <span className="inline-flex items-center gap-0.5 font-mono-num text-[10px] font-semibold text-red-700 shrink-0">
                          <TrendingUp className="h-2.5 w-2.5" />
                          +{fmtRo(deltaPct, 1)}%
                        </span>
                      ) : deltaPct < -0.05 ? (
                        <span className="inline-flex items-center gap-0.5 font-mono-num text-[10px] font-semibold text-emerald-700 shrink-0">
                          <TrendingDown className="h-2.5 w-2.5" />
                          {fmtRo(deltaPct, 1)}%
                        </span>
                      ) : (
                        <span className="font-mono-num text-[10px] text-slate-500">
                          0,0%
                        </span>
                      )
                    ) : (
                      <span className="text-[10px] text-slate-400">Bază</span>
                    )}
                  </div>

                  {/* Compact Mini Bar Pairs: Foi Parcurs vs Telematică */}
                  <div className="mt-2 flex h-14 items-end gap-1 border-b border-slate-200/80 pb-1 w-full">
                    <div className="flex flex-1 flex-col items-center justify-end h-full min-w-0">
                      <span className="font-mono-num text-[8.5px] font-semibold text-slate-700 leading-none mb-0.5 tabular-nums">
                        {fmtRo(m.avgPlin, 1)}
                      </span>
                      <div
                        className="w-full rounded-t-sm bg-slate-800 transition-all"
                        style={{ height: m.avgPlin != null ? `${plinH}%` : '4px' }}
                        title={`Foi Parcurs Plin: ${fmtRo(m.avgPlin, 2)} L/100`}
                      />
                    </div>
                    <div className="flex flex-1 flex-col items-center justify-end h-full min-w-0">
                      <span className="font-mono-num text-[8.5px] font-semibold text-sky-700 leading-none mb-0.5 tabular-nums">
                        {fmtRo(m.avgGol, 1)}
                      </span>
                      <div
                        className="w-full rounded-t-sm bg-sky-500 transition-all"
                        style={{ height: m.avgGol != null ? `${golH}%` : '4px' }}
                        title={`Foi Parcurs Gol: ${fmtRo(m.avgGol, 2)} L/100`}
                      />
                    </div>
                    {hasVolvoData && (
                      <>
                        <div className="flex flex-1 flex-col items-center justify-end h-full min-w-0">
                          <span className="font-mono-num text-[8.5px] font-semibold text-amber-800 leading-none mb-0.5 tabular-nums">
                            {m.volvoAvgPlin != null ? fmtRo(m.volvoAvgPlin, 1) : '—'}
                          </span>
                          <div
                            className="w-full rounded-t-sm bg-amber-800 transition-all"
                            style={{ height: m.volvoAvgPlin != null ? `${vPlinH}%` : '4px', opacity: m.volvoAvgPlin != null ? 1 : 0.2 }}
                            title={`Telematică Plin: ${fmtRo(m.volvoAvgPlin, 2)} L/100`}
                          />
                        </div>
                        <div className="flex flex-1 flex-col items-center justify-end h-full min-w-0">
                          <span className="font-mono-num text-[8.5px] font-semibold text-orange-600 leading-none mb-0.5 tabular-nums">
                            {m.volvoAvgGol != null ? fmtRo(m.volvoAvgGol, 1) : '—'}
                          </span>
                          <div
                            className="w-full rounded-t-sm bg-orange-500 transition-all"
                            style={{ height: m.volvoAvgGol != null ? `${vGolH}%` : '4px', opacity: m.volvoAvgGol != null ? 1 : 0.2 }}
                            title={`Telematică Gol: ${fmtRo(m.volvoAvgGol, 2)} L/100`}
                          />
                        </div>
                      </>
                    )}
                  </div>

                  <div className="mt-1.5 space-y-0.5 text-[10px] font-mono-num text-slate-600 w-full tabular-nums">
                    <div className="flex items-center justify-between gap-1 whitespace-nowrap">
                      <span>FP: {m.tripsCount} cur.</span>
                      <span className="truncate">{m.totalKm.toLocaleString('ro-RO')} km</span>
                    </div>
                    {hasMonthVolvo && (
                      <div className="flex items-center justify-between gap-1 text-orange-700 whitespace-nowrap">
                        <span>T:</span>
                        <span className="truncate">{(m.volvoKm ?? 0).toLocaleString('ro-RO')} km</span>
                      </div>
                    )}
                    {deltaL != null && (
                      <div
                        className={`font-semibold leading-tight whitespace-nowrap truncate ${
                          deltaL > 0.05
                            ? 'text-red-700'
                            : deltaL < -0.05
                              ? 'text-emerald-700'
                              : 'text-slate-500'
                        }`}
                      >
                        {deltaL > 0 ? `+${fmtRo(deltaL, 2)}` : fmtRo(deltaL, 2)} L gol
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};

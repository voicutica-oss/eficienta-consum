import React, { useMemo, useState } from 'react';
import { MonthlyTrendPoint } from '../types/fleet';
import { fmtRo } from '../utils/fleetEngine';

interface MonthlySummaryMetricsBarProps {
  data: MonthlyTrendPoint[];
  minKmPerMonth?: number;
}

export const MonthlySummaryMetricsBar: React.FC<MonthlySummaryMetricsBarProps> = ({
  data,
  minKmPerMonth = 10000,
}) => {
  const [includeAllMonths, setIncludeAllMonths] = useState(false);

  const summary = useMemo(() => {
    if (data.length === 0) return null;

    const aboveThreshold = data.filter(
      (m) => Math.max(m.totalKm, m.volvoKm ?? 0) >= minKmPerMonth
    );
    const used =
      includeAllMonths || aboveThreshold.length === 0 ? data : aboveThreshold;
    const skippedCount =
      aboveThreshold.length > 0 ? data.length - aboveThreshold.length : 0;

    const count = used.length;
    const sumActiveTrucks = used.reduce(
      (s, m) => s + (m.activeTruckCount ?? m.truckCount ?? 0),
      0
    );
    const sumTotalTrucks = used.reduce((s, m) => s + (m.truckCount ?? 0), 0);
    const sumActiveDrivers = used.reduce(
      (s, m) => s + (m.activeDriverCount ?? m.driverCount ?? 0),
      0
    );
    const sumTotalDrivers = used.reduce((s, m) => s + (m.driverCount ?? 0), 0);
    const sumKmGits = used.reduce((s, m) => s + m.totalKm, 0);
    const sumKmVolvo = used.reduce((s, m) => s + (m.volvoKm ?? 0), 0);
    const sumTrips = used.reduce((s, m) => s + m.tripsCount, 0);

    const gitsMonths = used
      .map((m) => ({
        point: m,
        val: m.avgGol != null && m.avgGol > 0 ? m.avgGol : m.avgPlin,
      }))
      .filter((x): x is { point: MonthlyTrendPoint; val: number } => x.val != null && x.val > 0);

    const volvoMonths = used
      .map((m) => ({
        point: m,
        val:
          m.volvoAvgGol != null && m.volvoAvgGol > 0
            ? m.volvoAvgGol
            : m.volvoAvgPlin ?? null,
      }))
      .filter((x): x is { point: MonthlyTrendPoint; val: number } => x.val != null && x.val > 0);

    let minGits: { point: MonthlyTrendPoint; val: number } | null = null;
    let maxGits: { point: MonthlyTrendPoint; val: number } | null = null;
    for (const item of gitsMonths) {
      if (!minGits || item.val < minGits.val) minGits = item;
      if (!maxGits || item.val > maxGits.val) maxGits = item;
    }

    let minVolvo: { point: MonthlyTrendPoint; val: number } | null = null;
    let maxVolvo: { point: MonthlyTrendPoint; val: number } | null = null;
    for (const item of volvoMonths) {
      if (!minVolvo || item.val < minVolvo.val) minVolvo = item;
      if (!maxVolvo || item.val > maxVolvo.val) maxVolvo = item;
    }

    return {
      monthsCount: count,
      skippedCount,
      avgActiveTrucks: sumActiveTrucks / count,
      avgTotalTrucks: sumTotalTrucks / count,
      avgActiveDrivers: sumActiveDrivers / count,
      avgTotalDrivers: sumTotalDrivers / count,
      avgKmGits: sumKmGits / count,
      avgKmVolvo: sumKmVolvo / count,
      avgTrips: sumTrips / count,
      hasVolvoKm: sumKmVolvo > 0,
      minGits,
      maxGits,
      minVolvo,
      maxVolvo,
    };
  }, [data, minKmPerMonth, includeAllMonths]);

  if (!summary) return null;

  return (
    <section
      data-pdf-block="true"
      className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.035)] overflow-hidden"
    >
      <div className="border-b border-slate-100 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <span className="font-semibold text-slate-700 whitespace-nowrap">
          Medii Lunare &amp; Extreme Consum
        </span>
        <div className="flex flex-wrap items-center gap-2 font-mono-num">
          <span>
            Calculat pe {summary.monthsCount}{' '}
            {summary.monthsCount === 1 ? 'lună' : 'luni'}
          </span>
          {summary.skippedCount > 0 && (
            <button
              type="button"
              data-pdf-hide="true"
              onClick={() => setIncludeAllMonths((v) => !v)}
              className="font-sans font-medium text-emerald-700 hover:underline whitespace-nowrap"
            >
              {includeAllMonths
                ? `Exclude ${summary.skippedCount} ${summary.skippedCount === 1 ? 'lună' : 'luni'} < ${minKmPerMonth.toLocaleString('ro-RO')} km`
                : `Include și ${summary.skippedCount} ${summary.skippedCount === 1 ? 'lună mică' : 'luni mici'}`}
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 md:grid-cols-3 xl:grid-cols-5">
        {/* 1. Media camioane */}
        <div className="min-w-0 p-3.5 sm:p-4">
          <div className="text-xs font-medium text-slate-500 whitespace-nowrap truncate">
            Media camioane / lună
          </div>
          <div className="mt-1 font-mono-num text-base xl:text-lg font-bold text-slate-900 whitespace-nowrap tabular-nums">
            {fmtRo(Math.round(summary.avgActiveTrucks), 0)}{' '}
            <span className="text-xs font-sans font-normal text-slate-500">active</span>
          </div>
          <div className="mt-0.5 text-[11px] font-mono-num text-slate-500 whitespace-nowrap truncate tabular-nums">
            {fmtRo(Math.round(summary.avgTotalTrucks), 0)} total · {summary.monthsCount}{' '}
            {summary.monthsCount === 1 ? 'lună' : 'luni'}
          </div>
        </div>

        {/* 2. Media soferi activi */}
        <div className="min-w-0 p-3.5 sm:p-4">
          <div className="text-xs font-medium text-slate-500 whitespace-nowrap truncate">
            Media șoferi activi / lună
          </div>
          <div className="mt-1 font-mono-num text-base xl:text-lg font-bold text-slate-900 whitespace-nowrap tabular-nums">
            {fmtRo(Math.round(summary.avgActiveDrivers), 0)}{' '}
            <span className="text-xs font-sans font-normal text-slate-500">șoferi</span>
          </div>
          <div className="mt-0.5 text-[11px] font-mono-num text-slate-500 whitespace-nowrap truncate tabular-nums">
            din {fmtRo(Math.round(summary.avgTotalDrivers), 0)} total / lună
          </div>
        </div>

        {/* 3. Media KM / luna */}
        <div className="min-w-0 p-3.5 sm:p-4">
          <div className="text-xs font-medium text-slate-500 whitespace-nowrap truncate">
            Media KM / lună
          </div>
          <div className="mt-1 font-mono-num text-base xl:text-lg font-bold text-slate-900 whitespace-nowrap tabular-nums">
            {Math.round(summary.avgKmGits).toLocaleString('ro-RO')}{' '}
            <span className="text-xs font-sans font-normal text-slate-500">
              km {summary.hasVolvoKm ? 'Foi Parcurs' : ''}
            </span>
          </div>
          <div className="mt-0.5 text-[11px] font-mono-num text-slate-500 whitespace-nowrap truncate tabular-nums">
            {summary.hasVolvoKm ? (
              <span className="text-orange-700 font-medium">
                Telematică: {Math.round(summary.avgKmVolvo).toLocaleString('ro-RO')} km / lună
              </span>
            ) : (
              <span>{fmtRo(summary.avgTrips, 0)} curse / lună</span>
            )}
          </div>
        </div>

        {/* 4. Luna cu cel mai mic consum */}
        <div className="min-w-0 p-3.5 sm:p-4">
          <div className="text-xs font-medium text-slate-500 whitespace-nowrap truncate">
            Luna cel mai mic consum
          </div>
          {summary.minGits ? (
            <>
              <div className="mt-1 font-mono-num text-base xl:text-lg font-bold text-emerald-700 whitespace-nowrap tabular-nums truncate">
                {summary.minGits.point.shortLabel} · {fmtRo(summary.minGits.val, 2)}{' '}
                <span className="text-[11px] font-sans font-normal text-slate-500">L/100</span>
              </div>
              <div className="mt-0.5 space-y-0.5 text-[11px] font-mono-num tabular-nums">
                <div className="text-slate-500 whitespace-nowrap truncate">
                  Foi Parcurs Plin: {fmtRo(summary.minGits.point.avgPlin, 2)} ·{' '}
                  {summary.minGits.point.totalKm.toLocaleString('ro-RO')} km
                </div>
                {summary.minVolvo && (
                  <div className="text-orange-700 font-medium whitespace-nowrap truncate">
                    Telematică: {summary.minVolvo.point.shortLabel} · {fmtRo(summary.minVolvo.val, 2)} L/100
                  </div>
                )}
              </div>
            </>
          ) : summary.minVolvo ? (
            <>
              <div className="mt-1 font-mono-num text-base xl:text-lg font-bold text-orange-700 whitespace-nowrap tabular-nums truncate">
                {summary.minVolvo.point.shortLabel} · {fmtRo(summary.minVolvo.val, 2)}{' '}
                <span className="text-[11px] font-sans font-normal text-slate-500">L/100</span>
              </div>
              <div className="mt-0.5 text-[11px] font-mono-num text-slate-500 whitespace-nowrap truncate tabular-nums">
                Telematică Gol · {(summary.minVolvo.point.volvoKm ?? 0).toLocaleString('ro-RO')} km
              </div>
            </>
          ) : (
            <div className="mt-1 font-mono-num text-base font-bold text-slate-400">—</div>
          )}
        </div>

        {/* 5. Luna cu cel mai mare consum */}
        <div className="min-w-0 p-3.5 sm:p-4 col-span-2 md:col-span-1">
          <div className="text-xs font-medium text-slate-500 whitespace-nowrap truncate">
            Luna cel mai mare consum
          </div>
          {summary.maxGits ? (
            <>
              <div className="mt-1 font-mono-num text-base xl:text-lg font-bold text-red-700 whitespace-nowrap tabular-nums truncate">
                {summary.maxGits.point.shortLabel} · {fmtRo(summary.maxGits.val, 2)}{' '}
                <span className="text-[11px] font-sans font-normal text-slate-500">L/100</span>
              </div>
              <div className="mt-0.5 space-y-0.5 text-[11px] font-mono-num tabular-nums">
                <div className="text-slate-500 whitespace-nowrap truncate">
                  Foi Parcurs Plin: {fmtRo(summary.maxGits.point.avgPlin, 2)} ·{' '}
                  {summary.maxGits.point.totalKm.toLocaleString('ro-RO')} km
                </div>
                {summary.maxVolvo && (
                  <div className="text-orange-700 font-medium whitespace-nowrap truncate">
                    Telematică: {summary.maxVolvo.point.shortLabel} · {fmtRo(summary.maxVolvo.val, 2)} L/100
                  </div>
                )}
              </div>
            </>
          ) : summary.maxVolvo ? (
            <>
              <div className="mt-1 font-mono-num text-base xl:text-lg font-bold text-orange-700 whitespace-nowrap tabular-nums truncate">
                {summary.maxVolvo.point.shortLabel} · {fmtRo(summary.maxVolvo.val, 2)}{' '}
                <span className="text-[11px] font-sans font-normal text-slate-500">L/100</span>
              </div>
              <div className="mt-0.5 text-[11px] font-mono-num text-slate-500 whitespace-nowrap truncate tabular-nums">
                Telematică Gol · {(summary.maxVolvo.point.volvoKm ?? 0).toLocaleString('ro-RO')} km
              </div>
            </>
          ) : (
            <div className="mt-1 font-mono-num text-base font-bold text-slate-400">—</div>
          )}
        </div>
      </div>
    </section>
  );
};

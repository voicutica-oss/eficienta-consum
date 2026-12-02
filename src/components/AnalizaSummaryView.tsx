import React, { useMemo, useRef, useState } from 'react';
import { Calendar, Download, Eye, EyeOff, FileText, Upload } from 'lucide-react';
import {
  AnalizaDeptRow,
  ComputedVolvoRow,
  DriverDeptMap,
  ExcludedDriverMap,
  FleetTruckMap,
  LiquidatedDriverMap,
  MonthlyTrendPoint,
} from '../types/fleet';
import { fmtRo, norm } from '../utils/fleetEngine';
import { exportSingleElementToPdf } from '../utils/pdfExport';
import { useResizableColumns } from '../hooks/useResizableColumns';
import { ColumnResizeHandle } from './ColumnResizeHandle';
import { AnalizaPivotTable } from './AnalizaPivotTable';
import { MonthlyTrendChart } from './MonthlyTrendChart';

interface AnalizaSummaryViewProps {
  rows: AnalizaDeptRow[];
  volvoRows: ComputedVolvoRow[];
  fleet: FleetTruckMap;
  dept?: DriverDeptMap;
  liquidatedDrivers: LiquidatedDriverMap;
  excludedDrivers?: ExcludedDriverMap;
  monthlyTrend: MonthlyTrendPoint[];
  availableMonths: { key: string; label: string }[];
  selectedMonth: string;
  onChangeMonth: (monthKey: string) => void;
  minKmScor: number;
  onChangeMinKmScor: (val: number) => void;
  comunitateMinDays: number;
  onChangeComunitateMinDays: (val: number) => void;
  hideCharts: boolean;
  onToggleHideCharts: () => void;
  onExportExcel: () => void;
  onExportPdf: (chartsContainer?: HTMLElement | null) => Promise<void> | void;
  onGoToImport: () => void;
}

const SUMMARY_COLS = [
  { key: 'dept', label: 'Departament', align: 'left' },
  { key: 'trucks', label: 'Camioane', align: 'right' },
  { key: 'drivers', label: 'Șoferi', align: 'right' },
  { key: 'kmGits', label: 'KM GITS', align: 'right' },
  { key: 'litriGits', label: 'Litri GITS', align: 'right' },
  { key: 'plin', label: 'Plin GITS', align: 'right' },
  { key: 'gol', label: 'Gol GITS', align: 'right' },
  { key: 'km', label: 'KM Volvo', align: 'right' },
  { key: 'litriVolvo', label: 'Litri Volvo', align: 'right' },
  { key: 'plinVolvo', label: 'Plin Volvo', align: 'right' },
  { key: 'golVolvo', label: 'Gol Volvo', align: 'right' },
  { key: 'tonaj', label: 'Tonaj', align: 'right' },
  { key: 'scor', label: 'Scor', align: 'right' },
] as const;

const DEFAULT_WIDTHS: Record<string, number> = {
  dept: 135,
  trucks: 88,
  drivers: 82,
  kmGits: 115,
  litriGits: 112,
  plin: 92,
  gol: 92,
  km: 115,
  litriVolvo: 112,
  plinVolvo: 95,
  golVolvo: 95,
  tonaj: 82,
  scor: 85,
};

export const AnalizaSummaryView: React.FC<AnalizaSummaryViewProps> = ({
  rows,
  volvoRows,
  fleet,
  dept,
  liquidatedDrivers,
  excludedDrivers,
  monthlyTrend,
  availableMonths,
  selectedMonth,
  onChangeMonth,
  minKmScor,
  onChangeMinKmScor,
  comunitateMinDays,
  onChangeComunitateMinDays,
  hideCharts,
  onToggleHideCharts,
  onExportExcel,
  onExportPdf,
  onGoToImport,
}) => {
  const [exportingKey, setExportingKey] = useState<'all' | 'cons' | 'km' | null>(null);
  const chartsRef = useRef<HTMLDivElement>(null);
  const chartDeptConsRef = useRef<HTMLElement>(null);
  const chartDeptKmRef = useRef<HTMLElement>(null);

  const { getWidth, startResize, resetWidth } = useResizableColumns(
    'cf_cols_analiza_summary_v2',
    DEFAULT_WIDTHS,
    68
  );

  const hasAnyData = useMemo(
    () => volvoRows.length > 0 || rows.some((r) => r.kmGits > 0 || r.condusVolvoKm > 0),
    [volvoRows.length, rows]
  );

  const totals = useMemo(() => {
    const trucksTotal = rows.reduce((s, r) => s + r.truckCount, 0);
    const driversTotal = rows.reduce((s, r) => s + r.driverCount, 0);
    const kmGitsTotal = rows.reduce((s, r) => s + r.kmGits, 0);
    const litriGitsTotal = rows.reduce((s, r) => s + r.litriGits, 0);
    const kmTotal = rows.reduce((s, r) => s + r.condusVolvoKm, 0);
    const litriVolvoTotal = rows.reduce((s, r) => s + r.litriVolvo, 0);

    const wAvg = (
      valGetter: (r: AnalizaDeptRow) => number,
      wGetter: (r: AnalizaDeptRow) => number
    ) => {
      let num = 0;
      let den = 0;
      for (const r of rows) {
        const v = valGetter(r);
        const w = wGetter(r);
        if (v > 0 && w > 0) {
          num += v * w;
          den += w;
        }
      }
      return den > 0 ? num / den : 0;
    };

    const avgPlinGits = wAvg((r) => r.condusPlinGits, (r) => r.kmGits || r.condusVolvoKm);
    const avgGolGits = wAvg((r) => r.condusGolGits, (r) => r.kmGits || r.condusVolvoKm);
    const avgPlinVolvo = wAvg((r) => r.consumPlinVolvo, (r) => r.condusVolvoKm);
    const avgGolVolvo = wAvg((r) => r.consumGolVolvo, (r) => r.condusVolvoKm);
    const avgTon = wAvg((r) => r.tonajMediu, (r) => r.kmGits || r.condusVolvoKm);

    return {
      trucksTotal,
      driversTotal,
      kmGitsTotal,
      litriGitsTotal,
      kmTotal,
      litriVolvoTotal,
      avgPlinGits,
      avgGolGits,
      avgPlinVolvo,
      avgGolVolvo,
      avgTon,
    };
  }, [rows]);

  const maxCons = useMemo(
    () =>
      Math.max(
        ...rows.map((r) =>
          Math.max(r.condusPlinGits, r.condusGolGits, r.consumPlinVolvo, r.consumGolVolvo)
        ),
        1
      ),
    [rows]
  );

  const maxKm = useMemo(
    () => Math.max(...rows.map((r) => Math.max(r.condusVolvoKm, r.kmGits)), 1),
    [rows]
  );

  const topScoredDrivers = useMemo(
    () =>
      [...volvoRows]
        .filter((x) => {
          const k = norm(x.c.name);
          if (!k) return false;
          if (liquidatedDrivers[k] || excludedDrivers?.[k]) return false;
          if (dept && !dept[k]) return false;
          return x.c.sc != null && (x.r.d ?? 0) >= minKmScor;
        })
        .sort((a, b) => (b.c.sc ?? 0) - (a.c.sc ?? 0))
        .slice(0, 6),
    [volvoRows, liquidatedDrivers, excludedDrivers, dept, minKmScor]
  );

  const maxScore = useMemo(
    () => Math.max(...topScoredDrivers.map((d) => d.c.sc ?? 0), 100),
    [topScoredDrivers]
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">
            ANALIZA
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Departamente (Extern, Intern, Comunitate &gt; {comunitateMinDays} zile scăzut din Extern)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5">
            <Calendar className="h-3.5 w-3.5 text-slate-600" />
            <select
              value={selectedMonth}
              onChange={(e) => onChangeMonth(e.target.value)}
              aria-label="Selectează luna pentru analiză"
              className="bg-transparent text-xs font-medium text-slate-800 focus:outline-none"
            >
              <option value="ALL">Toate lunile</option>
              {availableMonths.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs">
            <span className="text-slate-600 font-medium whitespace-nowrap">
              Comunitate &gt; (zile):
            </span>
            <input
              type="number"
              step="1"
              min="1"
              max="120"
              value={comunitateMinDays}
              onChange={(e) =>
                onChangeComunitateMinDays(Math.max(1, Math.round(Number(e.target.value) || 1)))
              }
              aria-label="Zile minime cursă comunitate"
              className="w-14 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-right font-mono-num font-semibold text-slate-900 focus:border-slate-600 focus:bg-white focus:outline-none"
            />
          </label>

          <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs">
            <span className="text-slate-600 font-medium whitespace-nowrap">Min KM Scor:</span>
            <input
              type="number"
              step="50"
              min="0"
              max="50000"
              value={minKmScor}
              onChange={(e) => onChangeMinKmScor(Math.max(0, Number(e.target.value) || 0))}
              className="w-16 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-right font-mono-num font-semibold text-slate-900 focus:border-slate-600 focus:bg-white focus:outline-none"
            />
          </label>

          <button
            type="button"
            onClick={onToggleHideCharts}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
          >
            {hideCharts ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            <span>{hideCharts ? 'Arată graficele' : 'Ascunde graficele'}</span>
          </button>

          <button
            type="button"
            onClick={onExportExcel}
            disabled={!hasAnyData}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 text-slate-700" />
            <span>Export Excel</span>
          </button>
          <button
            type="button"
            onClick={async () => {
              if (exportingKey) return;
              setExportingKey('all');
              try {
                await onExportPdf(chartsRef.current);
              } finally {
                setExportingKey(null);
              }
            }}
            disabled={!hasAnyData || exportingKey !== null}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5 text-red-700" />
            <span>{exportingKey === 'all' ? 'Se generează...' : 'Export PDF'}</span>
          </button>
        </div>
      </div>

      {!hasAnyData ? (
        <div className="space-y-4">
          {!hideCharts && monthlyTrend.length > 0 && (
            <MonthlyTrendChart
              data={monthlyTrend}
              selectedMonth={selectedMonth}
              onSelectMonth={onChangeMonth}
            />
          )}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-10 text-center shadow-[0_1px_3px_rgba(15,23,42,0.035)]">
            <p className="text-sm text-slate-600">
              Nu există date încărcate pentru <span className="font-semibold">ANALIZA</span>.
            </p>
            <button
              type="button"
              onClick={onGoToImport}
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-800 transition-colors"
            >
              <Upload className="h-3.5 w-3.5 text-emerald-300" />
              <span>Mergi la Import Excel</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Compact KPI Strip: GITS & Volvo Connect */}
          <div className="grid grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.035)] lg:grid-cols-4">
            <div className="p-3.5 sm:p-4">
              <div className="text-xs font-medium text-slate-500">KM &amp; Litri GITS</div>
              <div className="mt-1 font-mono-num text-lg font-bold text-slate-900">
                {totals.kmGitsTotal.toLocaleString('ro-RO')} km
              </div>
              <div className="text-xs font-mono-num text-slate-500">
                {totals.litriGitsTotal.toLocaleString('ro-RO')} L · {totals.trucksTotal} cam ·{' '}
                {totals.driversTotal} șof
              </div>
            </div>
            <div className="p-3.5 sm:p-4">
              <div className="text-xs font-medium text-slate-500">KM &amp; Litri Volvo</div>
              <div className="mt-1 font-mono-num text-lg font-bold text-slate-900">
                {totals.kmTotal.toLocaleString('ro-RO')} km
              </div>
              <div className="text-xs font-mono-num text-slate-500">
                {totals.litriVolvoTotal.toLocaleString('ro-RO')} L
              </div>
            </div>
            <div className="p-3.5 sm:p-4">
              <div className="text-xs font-medium text-slate-500">Plin / Gol GITS</div>
              <div className="mt-1 font-mono-num text-lg font-bold text-slate-900">
                {fmtRo(totals.avgPlinGits, 1)} / {fmtRo(totals.avgGolGits, 1)}{' '}
                <span className="text-xs font-normal text-slate-500">L/100</span>
              </div>
              <div className="text-xs font-mono-num text-slate-500">
                Tonaj mediu: {fmtRo(totals.avgTon, 1)} t
              </div>
            </div>
            <div className="p-3.5 sm:p-4">
              <div className="text-xs font-medium text-slate-500">Plin / Gol Volvo</div>
              <div className="mt-1 font-mono-num text-lg font-bold text-slate-900">
                {fmtRo(totals.avgPlinVolvo, 1)} / {fmtRo(totals.avgGolVolvo, 1)}{' '}
                <span className="text-xs font-normal text-slate-500">L/100</span>
              </div>
              <div className="text-xs text-slate-500">Comunitate &gt; {comunitateMinDays} zile</div>
            </div>
          </div>

          {/* Exact ANALIZA Table with EXTERN, INTERN, COMUNITATE */}
          <div className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.035)] overflow-hidden">
            <div className="bg-slate-900 px-4 py-2.5 text-xs sm:text-sm font-bold text-white tracking-wide flex items-center justify-between">
              <span>ANALIZĂ DEPARTAMENTE</span>
              <span className="text-[11px] font-normal text-slate-300">
                COMUNITATE (&gt; {comunitateMinDays} zile) scăzut din EXTERN
              </span>
            </div>
            <div className="overflow-x-auto max-h-[60vh] overflow-y-auto">
              <table className="w-max min-w-full table-fixed border-separate border-spacing-0 text-left text-xs">
                <thead className="sticky top-0 z-20 bg-slate-200 text-slate-900 font-bold">
                  <tr>
                    {SUMMARY_COLS.map((c, idx) => {
                      const w = getWidth(c.key);
                      const isFirst = idx === 0;
                      return (
                        <th
                          key={c.key}
                          style={{ width: `${w}px`, minWidth: `${w}px` }}
                          className={`relative border-b border-slate-300 bg-slate-200 px-3 py-2 whitespace-nowrap ${
                            isFirst ? 'sticky left-0 z-30 border-r border-slate-300' : ''
                          } ${c.align === 'right' ? 'text-right' : 'text-left'}`}
                        >
                          <span className="truncate block pr-2">{c.label}</span>
                          <ColumnResizeHandle
                            onStartResize={(x) => startResize(c.key, x)}
                            onReset={() => resetWidth(c.key)}
                          />
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.departament} className="group hover:bg-slate-50">
                      <td
                        style={{ width: `${getWidth('dept')}px`, minWidth: `${getWidth('dept')}px` }}
                        className="sticky left-0 z-10 border-b border-r border-slate-200 bg-slate-100 group-hover:bg-slate-200/70 px-3 py-2.5 font-bold text-slate-900 truncate"
                      >
                        {r.departament}
                      </td>
                      <td
                        style={{ width: `${getWidth('trucks')}px` }}
                        className="border-b border-slate-200 px-3 py-2.5 text-right font-mono-num font-semibold text-slate-800"
                      >
                        {r.truckCount}
                      </td>
                      <td
                        style={{ width: `${getWidth('drivers')}px` }}
                        className="border-b border-slate-200 px-3 py-2.5 text-right font-mono-num font-semibold text-slate-800"
                      >
                        {r.driverCount}
                      </td>
                      <td
                        style={{ width: `${getWidth('kmGits')}px` }}
                        className="border-b border-slate-200 px-3 py-2.5 text-right font-mono-num font-semibold text-slate-900"
                      >
                        {r.kmGits.toLocaleString('ro-RO')} km
                      </td>
                      <td
                        style={{ width: `${getWidth('litriGits')}px` }}
                        className="border-b border-slate-200 px-3 py-2.5 text-right font-mono-num text-slate-700"
                      >
                        {r.litriGits.toLocaleString('ro-RO')} L
                      </td>
                      <td
                        style={{ width: `${getWidth('plin')}px` }}
                        className="border-b border-slate-200 px-3 py-2.5 text-right font-mono-num font-semibold text-slate-900"
                      >
                        {fmtRo(r.condusPlinGits, 1)}
                      </td>
                      <td
                        style={{ width: `${getWidth('gol')}px` }}
                        className="border-b border-slate-200 px-3 py-2.5 text-right font-mono-num font-semibold text-slate-900"
                      >
                        {fmtRo(r.condusGolGits, 1)}
                      </td>
                      <td
                        style={{ width: `${getWidth('km')}px` }}
                        className="border-b border-slate-200 px-3 py-2.5 text-right font-mono-num font-semibold text-slate-900"
                      >
                        {r.condusVolvoKm.toLocaleString('ro-RO')} km
                      </td>
                      <td
                        style={{ width: `${getWidth('litriVolvo')}px` }}
                        className="border-b border-slate-200 px-3 py-2.5 text-right font-mono-num text-slate-700"
                      >
                        {r.litriVolvo.toLocaleString('ro-RO')} L
                      </td>
                      <td
                        style={{ width: `${getWidth('plinVolvo')}px` }}
                        className="border-b border-slate-200 px-3 py-2.5 text-right font-mono-num text-slate-800"
                      >
                        {fmtRo(r.consumPlinVolvo, 1)}
                      </td>
                      <td
                        style={{ width: `${getWidth('golVolvo')}px` }}
                        className="border-b border-slate-200 px-3 py-2.5 text-right font-mono-num text-slate-800"
                      >
                        {fmtRo(r.consumGolVolvo, 1)}
                      </td>
                      <td
                        style={{ width: `${getWidth('tonaj')}px` }}
                        className="border-b border-slate-200 px-3 py-2.5 text-right font-mono-num text-slate-800"
                      >
                        {fmtRo(r.tonajMediu, 1)}
                      </td>
                      <td
                        style={{ width: `${getWidth('scor')}px` }}
                        className={`border-b border-slate-200 px-3 py-2.5 text-right font-mono-num font-semibold ${
                          r.medieScor == null
                            ? 'text-slate-400'
                            : r.medieScor >= 100
                              ? 'text-emerald-700'
                              : r.medieScor < 70
                                ? 'text-red-700'
                                : 'text-slate-800'
                        }`}
                      >
                        {r.medieScor != null ? fmtRo(r.medieScor, 1) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Expandable Driver & Vehicle Parameters Table */}
          {volvoRows.length > 0 && (
            <AnalizaPivotTable
              volvoRows={volvoRows}
              fleet={fleet}
              liquidatedDrivers={liquidatedDrivers}
            />
          )}

          {/* Compact Charts (toggleable via Ascunde graficele) */}
          {!hideCharts && (
            <div ref={chartsRef} data-analiza-charts="true" className="space-y-4">
              <MonthlyTrendChart
                data={monthlyTrend}
                selectedMonth={selectedMonth}
                onSelectMonth={onChangeMonth}
              />

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {/* Chart 1: Consum Plin vs Gol pe Departament */}
                <section
                  ref={chartDeptConsRef}
                  data-pdf-block="true"
                  className="rounded-xl border border-slate-200 bg-white overflow-hidden"
                >
                  <div className="border-b border-slate-200 px-4 py-2.5 flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900">
                        Consum Departamente (Plin / Gol)
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Închis = Plin GITS · Albastru = Gol GITS (L/100 km)
                      </p>
                    </div>
                    <button
                      type="button"
                      data-pdf-hide="true"
                      onClick={async () => {
                        if (!chartDeptConsRef.current || exportingKey) return;
                        setExportingKey('cons');
                        try {
                          await exportSingleElementToPdf({
                            element: chartDeptConsRef.current,
                            title: 'Consum Departamente (Plin / Gol)',
                            filename: `ANALIZA_Consum_Departamente_${new Date().toISOString().slice(0, 10)}.pdf`,
                          });
                        } finally {
                          setExportingKey(null);
                        }
                      }}
                      disabled={exportingKey !== null}
                      title="Exportă graficul ca PDF"
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 shrink-0"
                    >
                      <FileText className="h-3 w-3 text-red-700" />
                      <span>{exportingKey === 'cons' ? '...' : 'PDF'}</span>
                    </button>
                  </div>
                  <div className="p-3.5 space-y-2.5">
                    {rows.map((r) => (
                      <div key={r.departament} className="space-y-1 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-slate-900">
                            {r.departament}{' '}
                            <span className="font-mono-num text-[11px] font-normal text-slate-500">
                              ({r.truckCount} cam · {r.driverCount} șof)
                            </span>
                          </span>
                          <span className="font-mono-num text-[11px] text-slate-700">
                            <span className="font-semibold text-slate-900">
                              {fmtRo(r.condusPlinGits, 1)}
                            </span>{' '}
                            / {fmtRo(r.condusGolGits, 1)} · {fmtRo(r.tonajMediu, 1)} t
                          </span>
                        </div>
                        <div className="space-y-1">
                          <div className="h-2 w-full rounded-xs bg-slate-100 overflow-hidden">
                            <div
                              className="h-full bg-slate-800"
                              style={{
                                width: `${Math.min(100, (r.condusPlinGits / maxCons) * 100)}%`,
                              }}
                            />
                          </div>
                          <div className="h-1.5 w-full rounded-xs bg-slate-100 overflow-hidden">
                            <div
                              className="h-full bg-sky-500"
                              style={{
                                width: `${Math.min(100, (r.condusGolGits / maxCons) * 100)}%`,
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                {/* Chart 2: KM Departamente + Top Scoruri Șoferi */}
                <section
                  ref={chartDeptKmRef}
                  data-pdf-block="true"
                  className="rounded-xl border border-slate-200 bg-white overflow-hidden"
                >
                  <div className="border-b border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900">
                        KM Departamente &amp; Top Scor
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        KM pe departamente și top șoferi activi
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <label className="inline-flex items-center gap-1 text-xs text-slate-600">
                        <span>&ge;</span>
                        <input
                          type="number"
                          step="50"
                          min="0"
                          max="50000"
                          value={minKmScor}
                          onChange={(e) => onChangeMinKmScor(Math.max(0, Number(e.target.value) || 0))}
                          className="w-16 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-right font-mono-num font-semibold text-slate-900 focus:border-slate-600 focus:bg-white focus:outline-none"
                        />
                        <span>km</span>
                      </label>
                      <button
                        type="button"
                        data-pdf-hide="true"
                        onClick={async () => {
                          if (!chartDeptKmRef.current || exportingKey) return;
                          setExportingKey('km');
                          try {
                            await exportSingleElementToPdf({
                              element: chartDeptKmRef.current,
                              title: 'KM Departamente & Top Scor',
                              filename: `ANALIZA_KM_TopScor_${new Date().toISOString().slice(0, 10)}.pdf`,
                            });
                          } finally {
                            setExportingKey(null);
                          }
                        }}
                        disabled={exportingKey !== null}
                        title="Exportă graficul ca PDF"
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <FileText className="h-3 w-3 text-red-700" />
                        <span>{exportingKey === 'km' ? '...' : 'PDF'}</span>
                      </button>
                    </div>
                  </div>
                  <div className="p-3.5 space-y-3">
                    <div className="space-y-2 pb-2.5 border-b border-slate-100">
                      {rows.map((r) => {
                        const kmVal = r.condusVolvoKm > 0 ? r.condusVolvoKm : r.kmGits;
                        return (
                          <div key={r.departament} className="grid grid-cols-12 items-center gap-2 text-xs">
                            <div className="col-span-3 font-semibold text-slate-800 truncate">
                              {r.departament}
                            </div>
                            <div className="col-span-6">
                              <div className="h-2.5 w-full rounded-xs bg-slate-100 overflow-hidden">
                                <div
                                  className="h-full bg-slate-600"
                                  style={{
                                    width: `${Math.max(4, (kmVal / maxKm) * 100)}%`,
                                  }}
                                />
                              </div>
                            </div>
                            <div className="col-span-3 text-right font-mono-num text-[11px] text-slate-700 whitespace-nowrap">
                              {kmVal.toLocaleString('ro-RO')} km
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {topScoredDrivers.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          Top Scor General
                        </div>
                        {topScoredDrivers.map((d) => (
                          <div
                            key={`${d.idx}-${d.c.pl}`}
                            className="grid grid-cols-12 items-center gap-2 text-xs"
                          >
                            <div className="col-span-5 truncate font-medium text-slate-800">
                              {d.c.name}{' '}
                              <span className="text-slate-400 font-mono-num">({d.c.pl})</span>
                            </div>
                            <div className="col-span-5">
                              <div className="h-2 w-full rounded-xs bg-slate-100 overflow-hidden">
                                <div
                                  className="h-full bg-slate-700"
                                  style={{
                                    width: `${Math.min(
                                      100,
                                      Math.max(4, ((d.c.sc ?? 0) / maxScore) * 100)
                                    )}%`,
                                  }}
                                />
                              </div>
                            </div>
                            <div className="col-span-2 text-right font-mono-num font-semibold text-slate-800">
                              {fmtRo(d.c.sc, 1)}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </section>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};

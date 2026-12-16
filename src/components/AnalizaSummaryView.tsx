import React, { useMemo, useRef, useState } from 'react';
import { Download, Eye, EyeOff, FileText, Upload } from 'lucide-react';
import { MonthMultiSelect } from './MonthMultiSelect';
import {
  AnalizaDeptRow,
  AppStorageState,
  ComputedVolvoRow,
  DriverDeptMap,
  ExcludedDriverMap,
  FleetTruckMap,
  GitsRecord,
  LiquidatedDriverMap,
  MonthlyTrendPoint,
} from '../types/fleet';
import {
  buildVolvoDeptWeightIndex,
  computeMonthlyConsumptionTrend,
  DEFAULT_SETTINGS,
  fmtRo,
  getDeptShareFromWeights,
  isAutoExclusionDept,
  isDeptIncludedInCharts,
  isNonOperationalDept,
  norm,
  normalizeDeptName,
  resolveGitsTripDept,
  resolveVolvoRowDeptWeights,
  toggleMonthSelection,
} from '../utils/fleetEngine';
import { exportSingleElementToPdf } from '../utils/pdfExport';
import { useResizableColumns } from '../hooks/useResizableColumns';
import { ColumnResizeHandle } from './ColumnResizeHandle';
import { AnalizaPivotTable } from './AnalizaPivotTable';
import { MonthlyTrendChart } from './MonthlyTrendChart';
import { MonthlySummaryMetricsBar } from './MonthlySummaryMetricsBar';
import { useChartMinKm } from '../hooks/useChartMinKm';
import { ChartMinKmControl } from './ChartMinKmControl';

interface AnalizaSummaryViewProps {
  rows: AnalizaDeptRow[];
  volvoRows: ComputedVolvoRow[];
  fleet: FleetTruckMap;
  dept?: DriverDeptMap;
  departments?: string[];
  gits?: GitsRecord[];
  fullState?: AppStorageState;
  liquidatedDrivers: LiquidatedDriverMap;
  excludedDrivers?: ExcludedDriverMap;
  monthlyTrend: MonthlyTrendPoint[];
  availableMonths: { key: string; label: string }[];
  selectedMonths: string[];
  onChangeMonths: (months: string[]) => void;
  include2025?: boolean;
  onToggleInclude2025?: (next: boolean) => void;
  activeMonthCount?: number;
  minKmScor: number;
  onChangeMinKmScor: (val: number) => void;
  comunitateMinDays: number;
  onChangeComunitateMinDays: (val: number) => void;
  disableComunitateDurationRule?: boolean;
  onChangeDisableComunitateDurationRule?: (val: boolean) => void;
  tonnageCoeff?: number;
  hideCharts: boolean;
  onToggleHideCharts: () => void;
  onExportExcel: (filteredRows?: AnalizaDeptRow[]) => void;
  onExportPdf: (
    chartsContainer?: HTMLElement | null,
    filteredRows?: AnalizaDeptRow[],
    filteredVolvo?: ComputedVolvoRow[]
  ) => Promise<void> | void;
  onGoToImport: () => void;
  chartDepts?: Record<string, boolean>;
  onToggleDeptInCharts?: (dept: string, included: boolean) => void;
}

const SUMMARY_COLS = [
  { key: 'dept', label: 'Departament', align: 'left' },
  { key: 'trucks', label: 'Camioane', align: 'right' },
  { key: 'drivers', label: 'Șoferi', align: 'right' },
  { key: 'kmGits', label: 'KM Foi Parcurs', align: 'right' },
  { key: 'litriGits', label: 'Litri Foi Parcurs', align: 'right' },
  { key: 'plin', label: 'Plin Foi Parcurs', align: 'right' },
  { key: 'gol', label: 'Gol Foi Parcurs', align: 'right' },
  { key: 'km', label: 'KM Telematică', align: 'right' },
  { key: 'litriVolvo', label: 'Litri Telematică', align: 'right' },
  { key: 'plinVolvo', label: 'Plin Telematică', align: 'right' },
  { key: 'golVolvo', label: 'Gol Telematică', align: 'right' },
  { key: 'tonaj', label: 'Tonaj', align: 'right' },
  { key: 'scor', label: 'Scor', align: 'right' },
] as const;

const DEFAULT_WIDTHS: Record<string, number> = {
  dept: 132,
  trucks: 88,
  drivers: 74,
  kmGits: 138,
  litriGits: 126,
  plin: 92,
  gol: 92,
  km: 138,
  litriVolvo: 126,
  plinVolvo: 96,
  golVolvo: 96,
  tonaj: 78,
  scor: 76,
};

export const AnalizaSummaryView: React.FC<AnalizaSummaryViewProps> = ({
  rows,
  volvoRows,
  fleet,
  dept,
  departments,
  gits,
  fullState,
  liquidatedDrivers,
  excludedDrivers,
  monthlyTrend,
  availableMonths,
  selectedMonths,
  onChangeMonths,
  include2025 = false,
  onToggleInclude2025,
  activeMonthCount,
  minKmScor,
  onChangeMinKmScor,
  comunitateMinDays,
  onChangeComunitateMinDays,
  disableComunitateDurationRule,
  onChangeDisableComunitateDurationRule,
  tonnageCoeff = DEFAULT_SETTINGS.tonnageCoeff,
  hideCharts,
  onToggleHideCharts,
  onExportExcel,
  onExportPdf,
  onGoToImport,
  chartDepts,
  onToggleDeptInCharts,
}) => {
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [exportingKey, setExportingKey] = useState<'all' | 'cons' | 'km' | null>(null);
  const chartsRef = useRef<HTMLDivElement>(null);
  const chartDeptConsRef = useRef<HTMLElement>(null);
  const chartDeptKmRef = useRef<HTMLElement>(null);

  const { getWidth, startResize, resetWidth } = useResizableColumns(
    'cf_cols_analiza_summary_v4',
    DEFAULT_WIDTHS,
    56
  );
  const totalSummaryTableWidth = SUMMARY_COLS.reduce((sum, c) => sum + getWidth(c.key), 0);

  const deptOptions = useMemo(() => {
    const set = new Set<string>(['EXTERN', 'INTERN', 'COMUNITATE']);
    if (departments) {
      for (const d of departments) {
        const clean = normalizeDeptName(d);
        if (clean && !isNonOperationalDept(clean)) set.add(clean);
      }
    }
    for (const r of rows) {
      const clean = normalizeDeptName(r.departament);
      if (clean && !isNonOperationalDept(clean)) set.add(clean);
    }
    return Array.from(set);
  }, [departments, rows]);

  const activeGits = useMemo(
    () => (gits !== undefined ? gits : fullState?.gits || []),
    [gits, fullState]
  );

  const stateForResolve = useMemo<AppStorageState>(
    () =>
      fullState
        ? { ...fullState, gits: activeGits }
        : {
            gits: activeGits,
            volvo: [],
            fleet,
            dept: dept || {},
          },
    [fullState, activeGits, fleet, dept]
  );

  const filteredRows = useMemo(() => {
    if (deptFilter === 'ALL') return rows;
    return rows.filter((r) => normalizeDeptName(r.departament) === deptFilter);
  }, [rows, deptFilter]);

  const volvoDeptWeightIndex = useMemo(
    () =>
      buildVolvoDeptWeightIndex(
        activeGits,
        stateForResolve,
        comunitateMinDays,
        disableComunitateDurationRule
      ),
    [activeGits, stateForResolve, comunitateMinDays, disableComunitateDurationRule]
  );

  const filteredVolvoEntries = useMemo(
    () =>
      volvoRows
        .map((row) => {
          const weights = resolveVolvoRowDeptWeights(
            row,
            volvoDeptWeightIndex,
            stateForResolve
          );
          const { share, dominantDept } = getDeptShareFromWeights(weights, deptFilter);
          return { row, share, dominantDept };
        })
        .filter((entry) => entry.share > 0),
    [volvoRows, volvoDeptWeightIndex, stateForResolve, deptFilter]
  );

  const filteredVolvoRows = useMemo(
    () => filteredVolvoEntries.map((entry) => entry.row),
    [filteredVolvoEntries]
  );

  const filteredScaledVolvoRaw = useMemo(
    () =>
      filteredVolvoEntries.map(({ row, share }) =>
        share >= 0.9999
          ? row.r
          : {
              ...row.r,
              d: row.r.d != null ? row.r.d * share : row.r.d,
              litriVolvoAbs:
                row.r.litriVolvoAbs != null ? row.r.litriVolvoAbs * share : row.r.litriVolvoAbs,
            }
      ),
    [filteredVolvoEntries]
  );

  const isAllMonths = selectedMonths.includes('ALL') || selectedMonths.length === 0;
  const monthLabel = isAllMonths
    ? include2025
      ? 'Tot anul (+ 2025)'
      : 'Tot anul (fără 2025)'
    : selectedMonths.length === 1
      ? availableMonths.find((m) => m.key === selectedMonths[0])?.label || selectedMonths[0]
      : `${selectedMonths.length} luni selectate`;

  const effectiveMonthsCount = activeMonthCount ?? Math.max(1, monthlyTrend.length);
  const chartConsMinKm = useChartMinKm(effectiveMonthsCount);
  const chartKmMinKm = useChartMinKm(effectiveMonthsCount);

  const filteredMonthlyTrend = useMemo(() => {
    if (deptFilter === 'ALL') return monthlyTrend;
    const deptGits = activeGits.filter(
      (g) =>
        resolveGitsTripDept(
          g,
          stateForResolve,
          comunitateMinDays,
          disableComunitateDurationRule
        ) === deptFilter
    );
    return computeMonthlyConsumptionTrend(deptGits, {
      fleet,
      dept,
      deptHistory: fullState?.deptHistory,
      tonnageCoeff,
      normRules: fullState?.normRules,
      volvo: filteredScaledVolvoRaw,
      liquidatedDrivers,
      excludedDrivers,
      comunitateMinDays,
      disableComunitateDurationRule,
    });
  }, [
    deptFilter,
    activeGits,
    stateForResolve,
    monthlyTrend,
    comunitateMinDays,
    disableComunitateDurationRule,
    fleet,
    dept,
    fullState?.deptHistory,
    tonnageCoeff,
    fullState?.normRules,
    filteredScaledVolvoRaw,
    liquidatedDrivers,
    excludedDrivers,
  ]);

  const hasAnyData = useMemo(
    () => volvoRows.length > 0 || rows.some((r) => r.kmGits > 0 || r.condusVolvoKm > 0),
    [volvoRows.length, rows]
  );

  const totals = useMemo(() => {
    const trucksTotal = filteredRows.reduce((s, r) => s + r.truckCount, 0);
    const driversTotal = filteredRows.reduce((s, r) => s + r.driverCount, 0);

    const activeTruckSet = new Set<string>();
    const totalTruckSet = new Set<string>();
    const activeDriverSet = new Set<string>();
    const totalDriverSet = new Set<string>();
    const cleanFilterDept = deptFilter === 'ALL' ? '' : normalizeDeptName(deptFilter);

    for (const g of activeGits) {
      if (cleanFilterDept) {
        const gDept = resolveGitsTripDept(g, stateForResolve, comunitateMinDays);
        if (gDept !== cleanFilterDept) continue;
      }
      const pl = g.a ? g.a.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
      if (pl) {
        totalTruckSet.add(pl);
        const fl = fleet[pl];
        if (!fl?.vanduta && !fl?.exclusDinCalcul && !isAutoExclusionDept(fl?.d)) {
          activeTruckSet.add(pl);
        }
      }
      for (const rawD of [g.b, g.c]) {
        const dk = norm(rawD);
        if (!dk) continue;
        totalDriverSet.add(dk);
        if (!liquidatedDrivers[dk] && !excludedDrivers?.[dk] && !isAutoExclusionDept(dept?.[dk])) {
          activeDriverSet.add(dk);
        }
      }
    }

    for (const row of filteredVolvoRows) {
      const pl = row.c.pl;
      if (pl) {
        totalTruckSet.add(pl);
        const fl = fleet[pl];
        if (!fl?.vanduta && !fl?.exclusDinCalcul && !isAutoExclusionDept(fl?.d)) {
          activeTruckSet.add(pl);
        }
      }
      const dk = norm(row.c.name);
      if (dk) {
        totalDriverSet.add(dk);
        if (!liquidatedDrivers[dk] && !excludedDrivers?.[dk] && !isAutoExclusionDept(dept?.[dk])) {
          activeDriverSet.add(dk);
        }
      }
    }

    const effectiveTrucksTotal = totalTruckSet.size > 0 ? totalTruckSet.size : trucksTotal;
    const activeTrucksTotal = totalTruckSet.size > 0 ? activeTruckSet.size : trucksTotal;
    const effectiveDriversTotal = totalDriverSet.size > 0 ? totalDriverSet.size : driversTotal;
    const activeDriversTotal = totalDriverSet.size > 0 ? activeDriverSet.size : driversTotal;

    const kmGitsTotal = filteredRows.reduce((s, r) => s + r.kmGits, 0);
    const litriGitsTotal = filteredRows.reduce((s, r) => s + r.litriGits, 0);
    const kmTotal = filteredRows.reduce((s, r) => s + r.condusVolvoKm, 0);
    const litriVolvoTotal = filteredRows.reduce((s, r) => s + r.litriVolvo, 0);

    const wAvg = (
      valGetter: (r: AnalizaDeptRow) => number,
      wGetter: (r: AnalizaDeptRow) => number
    ) => {
      let num = 0;
      let den = 0;
      for (const r of filteredRows) {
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
      trucksTotal: effectiveTrucksTotal,
      activeTrucksTotal,
      driversTotal: effectiveDriversTotal,
      activeDriversTotal,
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
  }, [
    filteredRows,
    activeGits,
    filteredVolvoRows,
    deptFilter,
    stateForResolve,
    comunitateMinDays,
    fleet,
    liquidatedDrivers,
    excludedDrivers,
    dept,
  ]);

  const chartEligibleRows = useMemo(() => {
    if (deptFilter !== 'ALL') return filteredRows;
    return filteredRows.filter((r) => isDeptIncludedInCharts(r.departament, chartDepts));
  }, [filteredRows, deptFilter, chartDepts]);

  const chartConsRows = useMemo(
    () =>
      chartEligibleRows.filter(
        (r) => Math.max(r.condusVolvoKm, r.kmGits) >= chartConsMinKm.value
      ),
    [chartEligibleRows, chartConsMinKm.value]
  );

  const chartKmRows = useMemo(
    () =>
      chartEligibleRows.filter(
        (r) => Math.max(r.condusVolvoKm, r.kmGits) >= chartKmMinKm.value
      ),
    [chartEligibleRows, chartKmMinKm.value]
  );

  const maxCons = useMemo(
    () =>
      Math.max(
        ...chartConsRows.map((r) =>
          Math.max(r.condusPlinGits, r.condusGolGits, r.consumPlinVolvo, r.consumGolVolvo)
        ),
        1
      ),
    [chartConsRows]
  );

  const maxKm = useMemo(
    () => Math.max(...chartKmRows.map((r) => Math.max(r.condusVolvoKm, r.kmGits)), 1),
    [chartKmRows]
  );

  const topScoredDrivers = useMemo(
    () =>
      [...filteredVolvoRows]
        .filter((x) => {
          const k = norm(x.c.name);
          if (!k) return false;
          if (liquidatedDrivers[k] || excludedDrivers?.[k]) return false;
          if (dept && !dept[k]) return false;
          if (isAutoExclusionDept(dept?.[k]) || isAutoExclusionDept(x.c.z)) return false;
          return x.c.sc != null && (x.r.d ?? 0) >= chartKmMinKm.value;
        })
        .sort((a, b) => (b.c.sc ?? 0) - (a.c.sc ?? 0))
        .slice(0, 6),
    [filteredVolvoRows, liquidatedDrivers, excludedDrivers, dept, chartKmMinKm.value]
  );

  const maxScore = useMemo(
    () => Math.max(...topScoredDrivers.map((d) => d.c.sc ?? 0), 100),
    [topScoredDrivers]
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-lg font-bold tracking-tight text-slate-900">
            ANALIZA
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {!isAllMonths ? `${monthLabel} · ` : ''}
            {deptFilter === 'ALL' ? 'Toate dept.' : deptFilter} · Comunitate &gt; {comunitateMinDays} zile
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex flex-wrap items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
            {['ALL', ...deptOptions].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDeptFilter(d)}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
                  deptFilter === d
                    ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {d === 'ALL' ? 'Toate' : d}
              </button>
            ))}
          </div>

          {availableMonths.length > 0 && (
            <MonthMultiSelect
              availableMonths={availableMonths}
              selectedMonths={selectedMonths}
              onChangeMonths={onChangeMonths}
              include2025={include2025}
              onToggleInclude2025={onToggleInclude2025}
            />
          )}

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

          <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(disableComunitateDurationRule)}
              onChange={(e) =>
                onChangeDisableComunitateDurationRule?.(e.target.checked)
              }
              className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900 focus:ring-slate-500 accent-slate-900"
            />
            <span className="text-slate-600 font-medium whitespace-nowrap">
              Dezactivează durată
            </span>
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
            onClick={() => onExportExcel(filteredRows)}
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
                await onExportPdf(chartsRef.current, filteredRows, filteredVolvoRows);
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
          {!hideCharts && filteredMonthlyTrend.length > 0 && (
            <MonthlyTrendChart
              data={filteredMonthlyTrend}
              selectedMonths={selectedMonths}
              activeMonthCount={activeMonthCount}
              onSelectMonth={(m) => onChangeMonths(toggleMonthSelection(selectedMonths, m))}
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
          {/* Compact KPI Strip: Foi Parcurs & Telematică */}
          <div className="grid grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.035)] lg:grid-cols-4">
            <div className="min-w-0 p-3.5 sm:p-4">
              <div className="text-xs font-medium text-slate-500 whitespace-nowrap truncate">KM &amp; Litri Foi Parcurs</div>
              <div className="mt-1 font-mono-num text-base xl:text-lg font-bold text-slate-900 whitespace-nowrap tabular-nums">
                {totals.kmGitsTotal.toLocaleString('ro-RO')} km
              </div>
              <div className="text-xs font-mono-num text-slate-500 whitespace-nowrap truncate tabular-nums">
                {totals.litriGitsTotal.toLocaleString('ro-RO')} L · {totals.trucksTotal}/{totals.activeTrucksTotal} cam ·{' '}
                {totals.driversTotal}/{totals.activeDriversTotal} șof
              </div>
            </div>
            <div className="min-w-0 p-3.5 sm:p-4">
              <div className="text-xs font-medium text-slate-500 whitespace-nowrap truncate">KM &amp; Litri Telematică</div>
              <div className="mt-1 font-mono-num text-base xl:text-lg font-bold text-slate-900 whitespace-nowrap tabular-nums">
                {totals.kmTotal.toLocaleString('ro-RO')} km
              </div>
              <div className="text-xs font-mono-num text-slate-500 whitespace-nowrap truncate tabular-nums">
                {totals.litriVolvoTotal.toLocaleString('ro-RO')} L
              </div>
            </div>
            <div className="min-w-0 p-3.5 sm:p-4">
              <div className="text-xs font-medium text-slate-500 whitespace-nowrap truncate">Plin / Gol Foi Parcurs</div>
              <div className="mt-1 font-mono-num text-base xl:text-lg font-bold text-slate-900 whitespace-nowrap tabular-nums">
                {fmtRo(totals.avgPlinGits, 1)} / {fmtRo(totals.avgGolGits, 1)}{' '}
                <span className="text-xs font-normal text-slate-500">L/100</span>
              </div>
              <div className="text-xs font-mono-num text-slate-500 whitespace-nowrap truncate tabular-nums">
                Tonaj mediu: {fmtRo(totals.avgTon, 1)} t
              </div>
            </div>
            <div className="min-w-0 p-3.5 sm:p-4">
              <div className="text-xs font-medium text-slate-500 whitespace-nowrap truncate">Plin / Gol Telematică</div>
              <div className="mt-1 font-mono-num text-base xl:text-lg font-bold text-slate-900 whitespace-nowrap tabular-nums">
                {fmtRo(totals.avgPlinVolvo, 1)} / {fmtRo(totals.avgGolVolvo, 1)}{' '}
                <span className="text-xs font-normal text-slate-500">L/100</span>
              </div>
              <div className="text-xs text-slate-500 whitespace-nowrap truncate">Comunitate &gt; {comunitateMinDays} zile</div>
            </div>
          </div>

          {filteredMonthlyTrend.length > 0 && (
            <MonthlySummaryMetricsBar
              data={filteredMonthlyTrend}
              minKmPerMonth={deptFilter === 'INTERN' ? 500 : 10000}
            />
          )}

          {/* Exact ANALIZA Table with EXTERN, INTERN, COMUNITATE */}
          <div className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.035)] overflow-hidden">
            <div className="bg-slate-900 px-4 py-2.5 text-xs sm:text-sm font-bold text-white tracking-wide flex items-center justify-between gap-3">
              <span className="whitespace-nowrap">ANALIZĂ DEPARTAMENTE</span>
              <span className="text-[11px] font-normal text-slate-300 truncate">
                COMUNITATE (&gt; {comunitateMinDays} zile) scăzut din EXTERN
              </span>
            </div>
            <div className="overflow-x-auto max-h-[60vh] overflow-y-auto">
              <table
                style={{
                  width: `${totalSummaryTableWidth}px`,
                  minWidth: `${totalSummaryTableWidth}px`,
                  maxWidth: `${totalSummaryTableWidth}px`,
                  tableLayout: 'fixed',
                }}
                className="border-separate border-spacing-0 text-left text-xs"
              >
                <colgroup>
                  {SUMMARY_COLS.map((c) => {
                    const w = getWidth(c.key);
                    return (
                      <col
                        key={c.key}
                        style={{ width: `${w}px`, minWidth: `${w}px`, maxWidth: `${w}px` }}
                      />
                    );
                  })}
                </colgroup>
                <thead className="sticky top-0 z-20 bg-slate-200 text-slate-900 font-bold">
                  <tr>
                    {SUMMARY_COLS.map((c, idx) => {
                      const w = getWidth(c.key);
                      const isFirst = idx === 0;
                      return (
                        <th
                          key={c.key}
                          style={{ width: `${w}px`, minWidth: `${w}px`, maxWidth: `${w}px` }}
                          className={`relative border-b border-slate-300 bg-slate-200 px-2.5 py-2 align-middle text-[11px] whitespace-nowrap ${
                            isFirst ? 'sticky left-0 z-30 border-r border-slate-300' : ''
                          } ${c.align === 'right' ? 'text-right' : 'text-left'}`}
                        >
                          <span className="block pr-2 truncate" title={c.label}>
                            {c.label}
                          </span>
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
                  {filteredRows.map((r) => {
                    const deptW = getWidth('dept');
                    const trucksW = getWidth('trucks');
                    const driversW = getWidth('drivers');
                    const kmGitsW = getWidth('kmGits');
                    const litriGitsW = getWidth('litriGits');
                    const plinW = getWidth('plin');
                    const golW = getWidth('gol');
                    const kmW = getWidth('km');
                    const litriVolvoW = getWidth('litriVolvo');
                    const plinVolvoW = getWidth('plinVolvo');
                    const golVolvoW = getWidth('golVolvo');
                    const tonajW = getWidth('tonaj');
                    const scorW = getWidth('scor');
                    return (
                    <tr key={r.departament} className="group hover:bg-slate-50">
                      <td
                        style={{ width: `${deptW}px`, minWidth: `${deptW}px`, maxWidth: `${deptW}px` }}
                        className="sticky left-0 z-10 border-b border-r border-slate-200 bg-slate-100 group-hover:bg-slate-200/70 px-2.5 py-2 font-bold text-slate-900 whitespace-nowrap truncate align-top"
                      >
                        {r.departament}
                      </td>
                      <td
                        style={{ width: `${trucksW}px`, minWidth: `${trucksW}px`, maxWidth: `${trucksW}px` }}
                        className="border-b border-slate-200 px-2.5 py-2 text-right font-mono-num tabular-nums font-semibold text-slate-800 whitespace-nowrap overflow-hidden align-top"
                      >
                        {r.truckCount}
                      </td>
                      <td
                        style={{ width: `${driversW}px`, minWidth: `${driversW}px`, maxWidth: `${driversW}px` }}
                        className="border-b border-slate-200 px-2.5 py-2 text-right font-mono-num tabular-nums font-semibold text-slate-800 whitespace-nowrap overflow-hidden align-top"
                      >
                        {r.driverCount}
                      </td>
                      <td
                        style={{ width: `${kmGitsW}px`, minWidth: `${kmGitsW}px`, maxWidth: `${kmGitsW}px` }}
                        className="border-b border-slate-200 px-2.5 py-2 text-right font-mono-num tabular-nums font-semibold text-slate-900 whitespace-nowrap overflow-hidden align-top"
                      >
                        {r.kmGits.toLocaleString('ro-RO')} km
                      </td>
                      <td
                        style={{ width: `${litriGitsW}px`, minWidth: `${litriGitsW}px`, maxWidth: `${litriGitsW}px` }}
                        className="border-b border-slate-200 px-2.5 py-2 text-right font-mono-num tabular-nums text-slate-700 whitespace-nowrap overflow-hidden align-top"
                      >
                        {r.litriGits.toLocaleString('ro-RO')} L
                      </td>
                      <td
                        style={{ width: `${plinW}px`, minWidth: `${plinW}px`, maxWidth: `${plinW}px` }}
                        className="border-b border-slate-200 px-2.5 py-2 text-right font-mono-num tabular-nums font-semibold text-slate-900 whitespace-nowrap overflow-hidden align-top"
                      >
                        {fmtRo(r.condusPlinGits, 1)}
                      </td>
                      <td
                        style={{ width: `${golW}px`, minWidth: `${golW}px`, maxWidth: `${golW}px` }}
                        className="border-b border-slate-200 px-2.5 py-2 text-right font-mono-num tabular-nums font-semibold text-slate-900 whitespace-nowrap overflow-hidden align-top"
                      >
                        {fmtRo(r.condusGolGits, 1)}
                      </td>
                      <td
                        style={{ width: `${kmW}px`, minWidth: `${kmW}px`, maxWidth: `${kmW}px` }}
                        className="border-b border-slate-200 px-2.5 py-2 text-right font-mono-num tabular-nums font-semibold text-slate-900 whitespace-nowrap overflow-hidden align-top"
                      >
                        {r.condusVolvoKm.toLocaleString('ro-RO')} km
                      </td>
                      <td
                        style={{ width: `${litriVolvoW}px`, minWidth: `${litriVolvoW}px`, maxWidth: `${litriVolvoW}px` }}
                        className="border-b border-slate-200 px-2.5 py-2 text-right font-mono-num tabular-nums text-slate-700 whitespace-nowrap overflow-hidden align-top"
                      >
                        {r.litriVolvo.toLocaleString('ro-RO')} L
                      </td>
                      <td
                        style={{ width: `${plinVolvoW}px`, minWidth: `${plinVolvoW}px`, maxWidth: `${plinVolvoW}px` }}
                        className="border-b border-slate-200 px-2.5 py-2 text-right font-mono-num tabular-nums text-slate-800 whitespace-nowrap overflow-hidden align-top"
                      >
                        {fmtRo(r.consumPlinVolvo, 1)}
                      </td>
                      <td
                        style={{ width: `${golVolvoW}px`, minWidth: `${golVolvoW}px`, maxWidth: `${golVolvoW}px` }}
                        className="border-b border-slate-200 px-2.5 py-2 text-right font-mono-num tabular-nums text-slate-800 whitespace-nowrap overflow-hidden align-top"
                      >
                        {fmtRo(r.consumGolVolvo, 1)}
                      </td>
                      <td
                        style={{ width: `${tonajW}px`, minWidth: `${tonajW}px`, maxWidth: `${tonajW}px` }}
                        className="border-b border-slate-200 px-2.5 py-2 text-right font-mono-num tabular-nums text-slate-800 whitespace-nowrap overflow-hidden align-top"
                      >
                        {fmtRo(r.tonajMediu, 1)}
                      </td>
                      <td
                        style={{ width: `${scorW}px`, minWidth: `${scorW}px`, maxWidth: `${scorW}px` }}
                        className={`border-b border-slate-200 px-2.5 py-2 text-right font-mono-num tabular-nums font-semibold whitespace-nowrap overflow-hidden align-top ${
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
                    );
                  })}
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
              departments={deptOptions}
              externalDeptFilter={deptFilter}
              gits={activeGits}
              dept={dept}
              deptHistory={fullState?.deptHistory}
              comunitateMinDays={comunitateMinDays}
              disableComunitateDurationRule={disableComunitateDurationRule}
              periodLabel={!isAllMonths ? monthLabel : undefined}
            />
          )}

          {/* Compact Charts (toggleable via Ascunde graficele) */}
          {!hideCharts && (
            <div ref={chartsRef} data-analiza-charts="true" className="space-y-4">
              <MonthlyTrendChart
                data={filteredMonthlyTrend}
                selectedMonths={selectedMonths}
                activeMonthCount={activeMonthCount}
                onSelectMonth={(m) => onChangeMonths(toggleMonthSelection(selectedMonths, m))}
              />

              {onToggleDeptInCharts && (
                <div
                  data-pdf-hide="true"
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 flex flex-wrap items-center gap-1.5 text-[11px]"
                >
                  <span className="font-semibold text-slate-700 mr-1">
                    Grupuri pe grafice:
                  </span>
                  {deptOptions
                    .filter((d) => !isNonOperationalDept(d))
                    .map((d) => {
                      const included = isDeptIncludedInCharts(d, chartDepts);
                      return (
                        <label
                          key={d}
                          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-0.5 transition-colors ${
                            included
                              ? 'border-emerald-200 bg-emerald-50/70 text-slate-900 font-semibold'
                              : 'border-slate-200 bg-slate-50 text-slate-500'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={included}
                            onChange={(e) => onToggleDeptInCharts(d, e.target.checked)}
                            className="h-3 w-3 rounded border-slate-300 accent-emerald-700"
                          />
                          <span>{d}</span>
                          <span
                            className={`text-[10px] ${
                              included ? 'text-emerald-700' : 'text-slate-400'
                            }`}
                          >
                            {included ? 'Inclus' : 'Exclus'}
                          </span>
                        </label>
                      );
                    })}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {/* Chart 1: Consum Plin vs Gol pe Departament */}
                <section
                  ref={chartDeptConsRef}
                  data-pdf-block="true"
                  className="rounded-xl border border-slate-200 bg-white overflow-hidden"
                >
                  <div className="border-b border-slate-200 px-4 py-2.5 flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900 whitespace-nowrap">
                        Consum Departamente (Plin / Gol)
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        {chartConsRows.some((r) => r.consumPlinVolvo > 0 || r.consumGolVolvo > 0)
                          ? 'Foi Parcurs: Plin (închis) / Gol (albastru) · Telematică: Plin (maro) / Gol (portocaliu) · L/100 km'
                          : 'Închis = Plin Foi Parcurs · Albastru = Gol Foi Parcurs (L/100 km)'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <div data-pdf-hide="true">
                        <ChartMinKmControl
                          value={chartConsMinKm.value}
                          autoValue={chartConsMinKm.autoValue}
                          monthCount={chartConsMinKm.monthCount}
                          isCustom={chartConsMinKm.isCustom}
                          onChange={chartConsMinKm.setValue}
                          onReset={chartConsMinKm.reset}
                        />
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
                  </div>
                  <div className="p-3.5 space-y-2.5">
                    {chartConsRows.length === 0 ? (
                      <div className="py-5 text-center text-xs text-slate-400">
                        Niciun departament cu &ge; {chartConsMinKm.value.toLocaleString('ro-RO')} km în perioada selectată.
                      </div>
                    ) : (
                      (() => {
                        const hasVolvoCons = chartConsRows.some(
                          (r) => r.consumPlinVolvo > 0 || r.consumGolVolvo > 0
                        );
                        return chartConsRows.map((r) => (
                          <div key={r.departament} className="space-y-1 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                              <span className="font-semibold text-slate-900 min-w-0 truncate">
                                {r.departament}{' '}
                                <span className="font-mono-num text-[11px] font-normal text-slate-500">
                                  ({r.truckCount} cam · {r.driverCount} șof)
                                </span>
                              </span>
                              <span className="font-mono-num tabular-nums text-[11px] text-slate-700 shrink-0 whitespace-nowrap">
                                <span className="text-slate-400">G: </span>
                                <span className="font-semibold text-slate-900">
                                  {fmtRo(r.condusPlinGits, 1)}
                                </span>
                                /{fmtRo(r.condusGolGits, 1)}
                                {hasVolvoCons && (
                                  <>
                                    <span className="text-slate-300"> · </span>
                                    <span className="text-orange-600">V: </span>
                                    <span className="font-semibold text-orange-700">
                                      {fmtRo(r.consumPlinVolvo, 1)}
                                    </span>
                                    /{fmtRo(r.consumGolVolvo, 1)}
                                  </>
                                )}
                                <span className="text-slate-400"> · {fmtRo(r.tonajMediu, 1)} t</span>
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
                              {hasVolvoCons && (
                                <>
                                  <div className="h-1.5 w-full rounded-xs bg-slate-100 overflow-hidden">
                                    <div
                                      className="h-full bg-amber-800"
                                      style={{
                                        width: `${Math.min(100, (r.consumPlinVolvo / maxCons) * 100)}%`,
                                      }}
                                    />
                                  </div>
                                  <div className="h-1.5 w-full rounded-xs bg-slate-100 overflow-hidden">
                                    <div
                                      className="h-full bg-orange-500"
                                      style={{
                                        width: `${Math.min(100, (r.consumGolVolvo / maxCons) * 100)}%`,
                                      }}
                                    />
                                  </div>
                                </>
                              )}
                            </div>
                          </div>
                        ));
                      })()
                    )}
                  </div>
                </section>

                {/* Chart 2: KM Departamente + Top Scoruri Șoferi */}
                <section
                  ref={chartDeptKmRef}
                  data-pdf-block="true"
                  className="rounded-xl border border-slate-200 bg-white overflow-hidden"
                >
                  <div className="border-b border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900 whitespace-nowrap">
                        KM Departamente &amp; Top Scor
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        {chartKmRows.some((r) => r.condusVolvoKm > 0)
                          ? 'KM Foi Parcurs (gri) vs. Telematică (portocaliu) pe departamente și top șoferi'
                          : 'KM pe departamente și top șoferi activi'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <div data-pdf-hide="true">
                        <ChartMinKmControl
                          value={chartKmMinKm.value}
                          autoValue={chartKmMinKm.autoValue}
                          monthCount={chartKmMinKm.monthCount}
                          isCustom={chartKmMinKm.isCustom}
                          onChange={chartKmMinKm.setValue}
                          onReset={chartKmMinKm.reset}
                        />
                      </div>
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
                    <div className="space-y-2.5 pb-2.5 border-b border-slate-100">
                      {chartKmRows.length === 0 ? (
                        <div className="py-3 text-center text-xs text-slate-400">
                          Niciun departament cu &ge; {chartKmMinKm.value.toLocaleString('ro-RO')} km în perioada selectată.
                        </div>
                      ) : (
                        (() => {
                          const hasVolvoKm = chartKmRows.some((r) => r.condusVolvoKm > 0);
                          return chartKmRows.map((r) => (
                            <div
                              key={r.departament}
                              className="grid grid-cols-[minmax(82px,108px)_minmax(0,1fr)_auto] items-center gap-3 text-xs"
                            >
                              <div className="font-semibold text-slate-800 truncate">
                                {r.departament}
                              </div>
                              <div className="min-w-0 space-y-1">
                                <div className="h-2 w-full rounded-xs bg-slate-100 overflow-hidden">
                                  <div
                                    className="h-full bg-slate-700"
                                    style={{
                                      width: `${
                                        r.kmGits > 0
                                          ? Math.min(100, Math.max(3, (r.kmGits / maxKm) * 100))
                                          : 0
                                      }%`,
                                    }}
                                  />
                                </div>
                                {hasVolvoKm && (
                                  <div className="h-2 w-full rounded-xs bg-slate-100 overflow-hidden">
                                    <div
                                      className="h-full bg-orange-500"
                                      style={{
                                        width: `${
                                          r.condusVolvoKm > 0
                                            ? Math.min(100, Math.max(3, (r.condusVolvoKm / maxKm) * 100))
                                            : 0
                                        }%`,
                                      }}
                                    />
                                  </div>
                                )}
                              </div>
                              <div className="text-right font-mono-num tabular-nums text-[11px] leading-tight whitespace-nowrap shrink-0">
                                <div className="font-medium text-slate-800">
                                  <span className="text-[10px] text-slate-400 mr-1">G</span>
                                  {Math.round(r.kmGits).toLocaleString('ro-RO')} km
                                </div>
                                {hasVolvoKm && (
                                  <div className="font-medium text-orange-700">
                                    <span className="text-[10px] text-orange-400 mr-1">V</span>
                                    {Math.round(r.condusVolvoKm).toLocaleString('ro-RO')} km
                                  </div>
                                )}
                              </div>
                            </div>
                          ));
                        })()
                      )}
                    </div>

                    {topScoredDrivers.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 whitespace-nowrap truncate">
                          Top Scor General (&ge; {chartKmMinKm.value.toLocaleString('ro-RO')} km)
                        </div>
                        {topScoredDrivers.map((d) => (
                          <div
                            key={`${d.idx}-${d.c.pl}`}
                            className="grid grid-cols-[minmax(120px,1.2fr)_minmax(0,1fr)_auto] items-center gap-2.5 text-xs"
                          >
                            <div className="truncate font-medium text-slate-800">
                              {d.c.name}{' '}
                              <span className="text-slate-400 font-mono-num">({d.c.pl})</span>
                            </div>
                            <div className="min-w-0">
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
                            <div className="text-right font-mono-num tabular-nums font-semibold text-slate-800 whitespace-nowrap shrink-0">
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
